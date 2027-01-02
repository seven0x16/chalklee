import { isPlausibleImportFormula } from "./importDocument";
import { chalkLeeWriteBlankAnswer } from "../document/answersInStem";
import { importPdfPageSize } from "./pdfPage";
import { chalkLeeSvgText } from "@chalklee/format";
import type { ChalkLeeBlockNode, ChalkLeeCellContentBlock, ChalkLeeInlineNode, ChalkLeeMark, ChalkLeeParagraphAttrs, ChalkLeeTableNode, ChalkLeeTableStyle } from "@chalklee/format";
import { framedRunTable, framedWordsKey } from "./framedRuns";
import type { ImportFrameLook, ImportImage, PreparedImport } from "./types";
import { wordSourceText, chunkWordSourceBlocks, joinWrappedLines, normalizeNumberedBlanks, preserveWordColumns, separateGluedQuestionNumbers, sliceInlineContent, splitWordSourceBlocks, tidyWordInlines, wordAiSolutionLabel, wordAnalysisLabel, wordAnswerLabel, wordAnswerLineCount, wordAnswerLineSuffix, wordSourceEntries } from "./wordSource";
import { expandWordAnswerSources } from "./answerText";
import { eeCollectedSolutions, eeInterleavedParts, eeNoteRefs, eePromptPrefix, eeResponseSheets, eeTypedPrompts, eeWrittenExercises } from "./eeParagraphs";
import { compileOptionalSplitRules, questionStartAt } from "./splitRules";
import { editableWsdInlines, parseWord, type WordAsset, type WordBlock, type WordCell, type WordDocument, type WordInline, type WordParagraph, type WordTable } from "@chalklee/word";

const answerLabelLine = (content: ChalkLeeInlineNode[]) => {
  const text = content.map(node => node.type === "text" ? node.text : "").join("").replace(/^\s*\d{1,3}\s*[.．、]\s*/, "");
  return wordAnswerLabel.test(text) || wordAnalysisLabel.test(text);
};

function eeParagraphLayout({ indentChars, tabStops }: WordParagraph["style"]) {
  const stops: NonNullable<ChalkLeeParagraphAttrs["tabStops"]> = [];
  for (const { position, align } of [...tabStops ?? []].sort((a, b) => a.position - b.position)) {
    const positionPt = Math.round(position * 75) / 100;
    if (positionPt <= 0 || positionPt > 2000 || stops.at(-1)?.positionPt === positionPt) continue;
    stops.push(align === "left" ? { positionPt } : { positionPt, align });
    if (stops.length === 32) break;
  }
  return {
    ...(indentChars && Math.abs(indentChars) <= 20 ? { firstLineIndentChars: indentChars } : {}),
    ...(stops.length ? { tabStops: stops } : {})
  };
}

// Map only patterns the editor can represent. The original preview keeps
// each cell's individual pens, backgrounds and diagonal strokes.
function eeTableLayout({ rows, align, padding }: WordTable): Partial<ChalkLeeTableNode["attrs"]> {
  const attrs: Partial<ChalkLeeTableNode["attrs"]> = {};
  if (align === "center" || align === "right") attrs.align = align;
  const corner = rows[0]?.[0];
  if (!corner?.borders) return attrs;
  const style: ChalkLeeTableStyle = {};
  const fill = corner.background;
  if (fill && /^#[\da-f]{6}$/i.test(fill)) {
    const row = rows[0].every(c => c.background === fill);
    const column = rows.every(r => r[0]?.background === fill || r[0]?.merge === "continue");
    if (row || column) {
      style.headerFill = fill;
      style.header = row ? column && rows.length > 1 && rows[0].length > 1 ? "both" : "row" : "column";
    }
  }
  const cells = rows.flat().filter(c => c.merge !== "continue");
  const horizontal = cells.find(c => c.borders?.top?.width || c.borders?.bottom?.width);
  const vertical = cells.find(c => c.borders?.left?.width || c.borders?.right?.width);
  const { top, left, bottom, right } = corner.borders;
  if (!horizontal && !vertical && cells.every(cell => cell.borders)) {
    if (!style.headerFill) return { ...attrs, borderless: true };
    style.outline = false;
  }
  if (!vertical && top?.width) {
    const stripe = rows[2]?.[0]?.background;
    if (stripe && stripe !== fill && !rows[1]?.[0]?.background) style.look = "stripes";
    else {
      style.look = "threeLine";
      if (rows.length > 2 && rows[1][0]?.borders?.bottom?.width) style.ruled = true;
      if (!bottom?.width && !fill) style.header = "none";
    }
  } else if (top?.width && left?.width && right?.width && top.width > right.width * 1.5) style.look = "frame";
  else if (!top?.width && !left?.width && (right?.width || bottom?.width)) style.outline = false;
  const edge = [top, left, right, bottom].find(pen => pen?.width);
  if (edge && /^#[\da-f]{6}$/i.test(edge.color)) {
    // The striped look uses a 35% tint for its horizontal rules.
    style.color = style.look === "stripes" ? edge.color.replace(/[\da-f]{2}/gi, pair =>
      Math.max(0, Math.round(255 - (255 - parseInt(pair, 16)) / .35)).toString(16).padStart(2, "0")) : edge.color;
    const factor = style.look === "frame" ? 2 / .75 : style.look === "threeLine" ? 2 : style.look === "stripes" ? .5 / .75 : 1;
    style.lineWidthPt = Math.max(.25, Math.min(6, Math.round(edge.width * 75 / factor) / 100));
  }
  if (padding && padding.top === padding.bottom && padding.left === padding.right &&
      Math.abs((padding.left - padding.top) * .75 - 1.5) < .02 && padding.top * .75 <= 24)
    style.cellPaddingPt = Math.round(padding.top * 75) / 100;
  return Object.keys(style).length ? { ...attrs, style } : attrs;
}

export type ImportWordImage = (asset: WordAsset, width?: number, height?: number, role?: ImportImage["role"],
  sheet?: { widthPt: number; heightPt: number }, hasLabels?: boolean) => Promise<Omit<ImportImage, "id"> | null>;

/** Convert the read-only Word model into content references, preserving the original bytes. */
export async function prepareWordImport(result: PreparedImport, data: ArrayBuffer, signal: AbortSignal, readImage: ImportWordImage, joined: readonly ArrayBuffer[] = []): Promise<PreparedImport> {
  signal.throwIfAborted();
  const document = await parseWord(new Uint8Array(data), { includeEquations: true });
  for (const more of joined) {
    signal.throwIfAborted();
    joinWordDocument(document, await parseWord(new Uint8Array(more), { includeEquations: true }));
  }
  return prepareStructuredImport(result, document, signal, readImage);
}

/**
 * The answers printed in a Word file of their own go on after the paper, as if printed at its end: read together, they
 * are told apart and put with their questions as answers at the end of a paper are. Its pictures are numbered on.
 */
export function joinWordDocument(document: WordDocument, more: WordDocument): void {
  const offset = document.assets.length;
  const renumber = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) { value.forEach(renumber); return; }
    const node = value as Record<string, unknown>;
    if ((node.kind === "image") && typeof node.asset === "number") node.asset += offset;
    if (typeof node.decoration === "number") node.decoration += offset;
    for (const [key, child] of Object.entries(node)) if (key !== "asset" && key !== "decoration") renumber(child);
  };
  renumber(more.sections);
  document.assets.push(...more.assets);
  document.sections.push(...more.sections);
  document.warnings.push(...more.warnings.filter(warning => !document.warnings.includes(warning)));
}

/** Share native content references between Word, EE, Markdown and LaTeX. */
export async function prepareStructuredImport(result: PreparedImport, document: WordDocument, signal: AbortSignal, readImage: ImportWordImage,
  pageNumbers?: ReadonlyMap<WordInline, string>): Promise<PreparedImport> {
  signal.throwIfAborted();
  const markdown = document.format === "markdown", latex = document.format === "latex";
  // Text sources carry no Word layout residue to tidy: their paragraphs and spaces are already meant.
  const textSource = markdown || latex || document.format === "wsd";
  let sequence = 0, nativeMathType = 0, formulaPreviews = 0;
  const id = () => "source_" + ++sequence;
  const images: ImportImage[] = [];
  const labels = new Map<string, ReturnType<typeof chalkLeeSvgText>>();
  const imageIds = new Map<string, string | null>();
  const warnings = new Set(result.warnings);
  // A full-page form includes the margins in its artwork. A ChalkLee
  // document has one paper size, so mixed sections keep the usual flow.
  const first = document.sections[0];
  const responseSheets = document.format === "wsd" ? eeResponseSheets(document.sections) : undefined;
  const form = document.format === "wsd" && first?.fullPageImages && document.sections.every(s =>
    s.fullPageImages && s.page.width === first.page.width && s.page.height === first.page.height)
    ? importPdfPageSize(first.page.width * .75, first.page.height * .75) : undefined;
  if (form) {
    result.page = { ...result.page, size: form.size, orientation: form.orientation,
      ...(form.size === "custom" ? { widthPt: form.widthPt, heightPt: form.heightPt } : {}),
      marginsPt: { top: 0, bottom: 0, left: 0, right: 0 } };
  }
  const contentWidthPt = (form?.widthPt ?? 595.28) - result.page.marginsPt.left - result.page.marginsPt.right;
  const decorative = (image: { width?: number; height?: number }) => (image.width ?? 8) < 4 || (image.height ?? 8) < 4;
  const addImage = async (image: Extract<WordInline, { kind: "image" }>): Promise<string | null> => {
    const key = image.asset + ":" + Boolean(image.mathType), known = imageIds.get(key);
    if (imageIds.has(key)) return known!;
    const asset = document.assets[image.asset];
    if (!asset) throw new Error("原稿配图数据缺失。");
    const svg = document.format === "wsd" && asset.mime === "image/svg+xml" ? new TextDecoder().decode(asset.bytes) : undefined;
    const text = svg ? chalkLeeSvgText(svg) : [];
    let decoded = form
      ? await readImage(asset, form.widthPt / .75, form.heightPt / .75, "inline-image", form, !!text.length)
      : await readImage(asset, image.width, image.height, image.mathType ? "formula-preview" : "inline-image", undefined, !!text.length);
    signal.throwIfAborted();
    if (decoded === null) { imageIds.set(key, null); return null; }
    const assetId = "source_image_" + (images.length + 1);
    if (svg && text.length) {
      decoded = { ...decoded, sourceSvg: svg };
      labels.set(assetId, text);
    } else if (svg?.includes("<text")) warnings.add("有些图中文字只能随原图保留。");
    images.push({ ...decoded, id: assetId });
    imageIds.set(key, assetId);
    return assetId;
  };
  async function inlines(input: WordInline[], sizePt = 12): Promise<ChalkLeeInlineNode[]> {
    const output: ChalkLeeInlineNode[] = [];
    for (const source of input) {
      signal.throwIfAborted();
      let inline = source;
      if (document.format === "wsd" && source.kind === "page-number" && !source.style?.hidden) {
        const value = pageNumbers?.get(source);
        if (!value) warnings.add("有一处 EE 正文页码未能确定，请对照原稿核对。");
        inline = { kind: "text", text: value || "[页码待核对]", style: source.style ?? {} };
      }
      if (inline.kind === "math") {
        // Only a native answer field owns an answer. An ordinary underline
        // is still part of the printed formula on a student's paper.
        if (document.format === "wsd" && inline.printBlank) {
          const { prefix, suffix, width } = inline.printBlank;
          const value = inline.latex?.replace(/^\\underline\{(.*)\}$/s, "$1");
          const answer = value && (chalkLeeWriteBlankAnswer([/[\\{}_^]/.test(value) ? { latex: value } : value]) ?? chalkLeeWriteBlankAnswer([value]));
          const widthPt = Math.round((width || 3) * (inline.printSize ? inline.printSize * .75 : sizePt) * 100) / 100;
          if (prefix) output.push({ type: "text", text: prefix });
          output.push({ type: "blank", attrs: { id: id(), widthPt, ...(answer ? { answer } : {}) } });
          if (suffix) output.push({ type: "text", text: suffix });
          continue;
        }
        if (document.format === "wsd" && inline.mathml.includes("data-ee-field="))
          warnings.add("有填空框嵌在公式内部，答案随公式保留。导出学生版前请核对这些公式。");
        if (inline.source === "mathtype") {
          if (inline.latex && isPlausibleImportFormula(inline.latex)) nativeMathType++;
          else formulaPreviews++;
        }
        if (inline.latex && isPlausibleImportFormula(inline.latex)) output.push({ type: "mathInline", attrs: { latex: inline.latex } });
        else {
          output.push({ type: "text", text: "[公式待核对]" });
          warnings.add("有一个原稿公式未能可靠提取，请对照原稿校对。");
        }
        continue;
      }
      if (inline.kind === "image" || inline.kind === "image-placeholder") {
        if (inline.mathType) formulaPreviews++;
        // An EE canvas can be a fine rule or a tiny symbol. Let the decoder examine the pixels.
        if (document.format !== "wsd" && !inline.mathType && decorative(inline)) continue;
        if (inline.kind === "image") {
          // A picture written as a web address that could not be downloaded keeps its address visible, as before;
          // the conversion reported the download failures in one place, with their count.
          const asset = document.assets[inline.asset];
          if (asset?.remote && !asset.bytes.length) {
            output.push({ type: "text", text: `[图片：${inline.alt || "图片"}] (${asset.remote})` });
            continue;
          }
          try {
            const assetId = await addImage(inline);
            if (assetId === null) {
              if (!inline.mathType) continue;
              throw new Error("公式原图不可用。");
            }
            // A Markdown picture names no size: it keeps its own, at most the width of the text, as the note shows it.
            const own = markdown && inline.width === undefined ? images.find(image => image.id === assetId)?.widthPt : undefined;
            output.push({ type: "imageInline", attrs: {
              id: id(), assetId, widthPt: own ? Math.min(own, contentWidthPt) : (inline.width ?? 160) * .75,
              ...(labels.has(assetId) ? { svgText: labels.get(assetId)!.slice() } : {}),
              ...(inline.mathType ? { alt: "公式原图（尚不可编辑）" } : {})
            } });
            continue;
          } catch {
            signal.throwIfAborted();
            warnings.add("有一张原稿内嵌图片无法解码，请对照原稿检查。");
          }
        }
        output.push({ type: "text", text: inline.mathType ? "[公式待核对]" : "[配图待核对]" });
        warnings.add(inline.mathType ? "有一个旧版公式暂不能转换，请对照原稿核对。" : "有一张原稿配图暂不能转换，请对照原稿核对。");
        continue;
      }
      if (inline.kind !== "text" || inline.style.hidden || !inline.text) continue;
      // Unnumbered fields and multiple choice fields on one line have no
      // single native answer paragraph to carry the selected values.
      if (document.format === "wsd" && inline.printChoice) {
        const field = inline.text.slice(0, inline.printChoice.length).match(/^（(.+)）$/)?.[1].trim();
        if (field) {
          const answer = chalkLeeWriteBlankAnswer([field])!;
          output.push({ type: "text", text: "（" }, { type: "blank", attrs: { id: id(), widthPt: sizePt * 2, answer } },
            { type: "text", text: "）" });
          const tail = inline.text.slice(inline.printChoice.length);
          if (!tail) continue;
          inline = { ...inline, text: tail };
        }
      }
      const blank = !markdown && inline.text.match(/^\s*_{2,}\s*(\d{1,3})\s*_{2,}\s*$/);
      if (blank) { output.push({ type: "blank", attrs: { id: id(), label: blank[1], widthPt: Math.max(40, inline.text.trim().length * 5) } }); continue; }
      const marks: ChalkLeeMark[] = [];
      for (const key of ["bold", "italic", "underline", "strike"] as const) if (inline.style[key]) marks.push(key === "underline" && inline.style.wavy ? { type: key, attrs: { style: "wavy" } } : { type: key });
      if (inline.style.vertical) marks.push({ type: inline.style.vertical === "sub" ? "subscript" : "superscript" });
      const style = {
        ...(inline.style.font ? { fontFamily: inline.style.font } : {}),
        ...(inline.style.size ? { fontSizePt: inline.style.size * .75 } : {}),
        ...(/^#[\da-f]{6}$/i.test(inline.style.color ?? "") ? { color: inline.style.color } : {}),
        ...(document.format === "wsd" && /^#[\da-f]{6}$/i.test(inline.style.background ?? "") ? { backgroundColor: inline.style.background } : {}),
        ...(inline.style.emphasis && inline.text.trim() ? { emphasis: "dot" as const } : {})
      };
      if (Object.keys(style).length) marks.push({ type: "textStyle", attrs: style });
      const text = (document.format === "doc" ? inline.text.replaceAll("〔配图或嵌入对象未显示〕", "[待核对]（配图或嵌入对象未提取）") : inline.text)
        .replace(wordAiSolutionLabel, "【$1】（AI）");
      text.split(/\r?\n/).forEach((piece, index) => {
        if (index) output.push({ type: "hardBreak" });
        if (piece) output.push({ type: "text", text: piece, ...(marks.length ? { marks } : {}) });
      });
    }
    return markdown ? output : textSource ? normalizeNumberedBlanks(output, id, true) : tidyWordInlines(normalizeNumberedBlanks(output, id, true), true);
  }
  const prose = new Set<string>();
  const eeStyles = new Map<string, string>();
  // The frame each paragraph of an EE original is drawn in, the same for those in one frame.
  const eeFrames = new Map<string, { frame: string; look: ImportFrameLook }>();
  const frameLooks: Record<string, ImportFrameLook> = {};
  const paragraphAttrs = (paragraph: WordParagraph): ChalkLeeParagraphAttrs => ({
    id: id(),
    ...(document.format === "wsd" ? eeParagraphLayout(paragraph.style) : {}),
    ...(paragraph.style.align ? { textAlign: paragraph.style.align }
      : (paragraph.style.left ?? 0) * .75 > contentWidthPt * .45 ? { textAlign: "right" as const } : {}),
    ...(paragraph.style.lineHeight ? { lineHeight: paragraph.style.lineHeight } : {}),
    ...(paragraph.style.left !== undefined ? { indentLeftPt: Math.max(0, paragraph.style.left * .75) } : {}),
    ...(paragraph.style.right !== undefined ? { indentRightPt: Math.max(0, paragraph.style.right * .75) } : {}),
    ...(paragraph.style.indent !== undefined ? { firstLineIndentPt: paragraph.style.indent * .75 } : {}),
    ...(paragraph.style.before !== undefined ? { spaceBeforePt: Math.max(0, paragraph.style.before * .75) } : {}),
    ...(paragraph.style.after !== undefined ? { spaceAfterPt: Math.max(0, paragraph.style.after * .75) } : {})
  });
  const cellAt = (row: WordCell[], column: number) => {
    let start = 0;
    for (const cell of row) { if (start === column) return cell; start += cell.span; }
  };
  async function table(model: WordTable, availableWidthPt: number): Promise<ChalkLeeTableNode> {
    const width = document.format === "wsd" && model.widths.length ? model.width : undefined;
    const widthPt = width ? Math.min(availableWidthPt, width * .75) : undefined;
    const columnWidthsPt = widthPt && width ? model.widths.map(value => value * widthPt / width) : undefined;
    const rows: ChalkLeeTableNode["content"] = [];
    for (const [rowIndex, row] of model.rows.entries()) {
      const cells: ChalkLeeTableNode["content"][number]["content"] = [];
      let column = 0;
      for (const cell of row) {
        const start = column; column += cell.span;
        if (cell.merge === "continue") continue;
        let rowspan = 1;
        if (cell.merge === "start") {
          while (rowIndex + rowspan < model.rows.length) {
            const next = cellAt(model.rows[rowIndex + rowspan]!, start);
            if (next?.merge !== "continue" || next.span !== cell.span) break;
            rowspan++;
          }
        }
        const cellWidthPt = columnWidthsPt?.slice(start, column).reduce((sum, value) => sum + value, 0);
        const content = (await blocks(cell.blocks, cellWidthPt || availableWidthPt)).flatMap(cellContent);
        cells.push({ type: "tableCell", attrs: { id: id(), ...(cell.span > 1 ? { colspan: cell.span } : {}), ...(rowspan > 1 ? { rowspan } : {}) },
          content: content.length ? content : [{ type: "paragraph", attrs: { id: id() }, content: [] }] });
      }
      const height = document.format === "wsd" && model.rowProperties?.[rowIndex]?.height;
      const repeated = document.format === "wsd" && rowIndex < model.headerRows;
      rows.push({ type: "tableRow", attrs: { id: id(), ...(height ? { heightPt: height * .75 } : {}),
        ...(repeated ? { repeatAsHeader: true } : {}) }, content: cells });
    }
    return { type: "table", attrs: { id: id(), ...(widthPt && columnWidthsPt ? { widthPt, columnWidthsPt } : {}),
      ...(document.format === "wsd" ? eeTableLayout(model) : {}) }, content: rows };
  }
  function cellContent(block: ChalkLeeBlockNode): ChalkLeeCellContentBlock[] {
    if (block.type === "paragraph" || block.type === "image" || block.type === "blockMath") return [block];
    if (block.type === "heading") {
      const { level: _level, ...attrs } = block.attrs;
      return [{ type: "paragraph", attrs, content: block.content }];
    }
    if (block.type === "table") {
      if (document.format === "wsd") return [block];
      warnings.add("表格内的嵌套表格已按单元格顺序保留内容，请对照原稿检查。");
      return block.content.flatMap(row => row.content.flatMap(cell => cell.content));
    }
    if (block.type === "answerLines") return (block.content ?? []).map(line => ({
      type: "paragraph", attrs: { id: id() }, content: line.content?.length ? line.content : [{ type: "blank", attrs: { id: id(), widthPt: 100 } }]
    }));
    throw new Error("表格中有无法转换的内容，请对照原稿检查。");
  }
  const emptyCell = (cell: WordCell): boolean => cell.blocks.every(b => b.kind === "paragraph" && !b.drawings?.length && !b.marker && b.inlines.every(i => i.kind === "text" && !i.text.trim()));
  async function blocks(input: WordBlock[], availableWidthPt = contentWidthPt): Promise<ChalkLeeBlockNode[]> {
    const output: ChalkLeeBlockNode[] = [];
    for (const block of input) {
      signal.throwIfAborted();
      if (block.kind === "table") {
        const preserve = block.preserveAsTable || responseSheets?.has(block);
        if (!textSource && !preserve && block.rows.length && block.rows.length <= 40 && block.rows.every(row => row.every(emptyCell)))
          output.push({ type: "answerLines", attrs: { id: id() }, content: block.rows.map(() => ({ type: "answerLine", attrs: { id: id() } })) });
        else {
          const result = await table(block, availableWidthPt);
          if (preserve) prose.add(result.attrs.id);
          else if (document.format === "wsd" && block.exerciseRole) eeStyles.set(result.attrs.id, block.exerciseRole);
          output.push(result);
        }
        continue;
      }
      if (form && block.styleId === "ee-page" && block.inlines.length === 1 && block.inlines[0].kind === "image") {
        // Each full-size block already fills its sheet. A separate break
        // marker needs space of its own and can create a blank reverse.
        // A missing image would discard the entire page.
        const assetId = await addImage(block.inlines[0]);
        if (!assetId) throw new Error("有一页 EE 原稿无法读取，请检查原稿。");
        const ref = id();
        prose.add(ref);
        output.push({ type: "image", attrs: { id: ref, assetId, layout: "block",
          ...(labels.has(assetId) ? { svgText: labels.get(assetId)!.slice() } : {}),
          widthPt: form.widthPt, heightPt: form.heightPt, spaceBeforePt: 0, spaceAfterPt: 0 } });
        continue;
      }
      if (document.format === "wsd" && block.styleId === "ee-page" && block.pageBreakBefore && output.length) {
        const ref = id();
        output.push({ type: "pageBreak", attrs: { id: ref } });
        prose.add(ref);
      }
      const lineRuns = block.inlines.map(i => i.kind === "text"
        ? { text: i.text, underline: i.style.underline && !i.style.wavy, sizeHalfPoints: i.style.size ? i.style.size * 1.5 : undefined }
        : { math: true });
      const defaultSizePt = (block.textStyle.size ?? 14) * .75;
      const canHaveLines = !textSource && !block.heading && !block.marker && !block.drawings?.length;
      const suffix = canHaveLines ? wordAnswerLineSuffix(lineRuns, defaultSizePt, contentWidthPt) : undefined;
      const lineCount = canHaveLines ? suffix?.lineCount ?? wordAnswerLineCount(lineRuns, defaultSizePt, contentWidthPt) : 0;
      if (lineCount) {
        if (suffix) {
          let remaining = suffix.prefixLength;
          const prefix: WordInline[] = [];
          for (const inline of block.inlines) {
            if (inline.kind !== "text") continue;
            const text = inline.text.slice(0, remaining);
            if (text) prefix.push({ ...inline, text });
            remaining = Math.max(0, remaining - inline.text.length);
          }
          output.push({ type: "paragraph", attrs: paragraphAttrs(block), content: await inlines(prefix) });
        }
        const rows = Array.from({ length: lineCount }, () => ({ type: "answerLine" as const, attrs: { id: id() } }));
        const previous = output.at(-1);
        if (previous?.type === "answerLines") previous.content = [...previous.content ?? [], ...rows];
        else output.push({ type: "answerLines", attrs: { id: id() }, content: rows });
        continue;
      }
      const content = await inlines(document.format === "wsd" ? editableWsdInlines(block) : block.inlines, defaultSizePt);
      if (block.marker) content.unshift({ type: "text", text: block.marker + (block.markerFollow === "nothing" ? "" : " ") });
      const attrs = paragraphAttrs(block);
      if (document.format === "wsd") {
        if (block.bookmarks?.length) (result.sourceBookmarks ??= {})[attrs.id] = block.bookmarks;
        const role = responseSheets?.has(block) ? "ee-prose" : block.exerciseRole ?? block.styleId;
        if (role === "ee-prose") prose.add(attrs.id);
        if (role) eeStyles.set(attrs.id, role);
        const { box, frame, blankLines } = block.print ?? {};
        if (box && (box.color || box.fill)) {
          const before = eeFrames.get(output.at(-1)?.attrs.id ?? "");
          eeFrames.set(attrs.id, { frame: before && !blankLines && !block.pageBreakBefore && before.frame.startsWith(`${frame}:`) ? before.frame : `${frame}:${attrs.id}`,
            look: { ...(box.color ? { color: box.color, widthPt: Math.round(box.width * 75) / 100, ...(box.dash ? { dashed: true } : {}) } : {}), ...(box.fill ? { fill: box.fill } : {}), ...(box.rounded ? { rounded: true } : {}) } });
        }
      }
      if (content.length === 1 && content[0]?.type === "mathInline" && !block.marker && !block.heading)
        output.push({ type: "blockMath", attrs: { id: attrs.id, latex: content[0].attrs.latex } });
      else if (content.length || !block.inlines.some(inline => inline.kind === "image"))
        // A Word copy may style an answer line as a heading ("【参考答案】D", "1. 【参考答案】C" in Heading 2); it is still an answer.
        output.push(block.heading && !answerLabelLine(content) ? { type: "heading", attrs: { ...attrs, level: Math.min(6, block.heading) as 1 | 2 | 3 | 4 | 5 | 6 }, content }
          : { type: "paragraph", attrs, content });
      for (const drawing of block.drawings ?? []) {
        if (drawing.content.kind === "textbox") output.push(...await blocks(drawing.content.blocks, availableWidthPt));
        else {
          const content = await inlines([{ ...drawing.content, width: drawing.width, height: drawing.height }]);
          if (content.length) output.push({ type: "paragraph", attrs: { id: id() }, content });
        }
      }
    }
    return output;
  }
  /** An EE frame round prose, kept as one framed passage in its colours; a line framed on its own is a title drawn so. */
  function frameEeProse(input: ChalkLeeBlockNode[]): ChalkLeeBlockNode[] {
    const output: ChalkLeeBlockNode[] = [];
    for (let index = 0; index < input.length;) {
      const own = eeFrames.get(input[index].attrs.id);
      let end = index + 1;
      while (own && end < input.length && eeFrames.get(input[end].attrs.id)?.frame === own.frame) end++;
      const run = input.slice(index, end);
      const words = run.map(wordSourceText).join("").trim();
      const framed = own && run.every(block => prose.has(block.attrs.id)) && (run.length > 1 || words.length > 20) ? framedRunTable(run) : null;
      if (framed) {
        prose.add(framed.attrs.id);
        frameLooks[framedWordsKey(framed)] = own!.look;
        output.push(framed);
      } else output.push(...run);
      index = end;
    }
    return output;
  }
  const content = frameEeProse(await blocks(document.sections.flatMap(section =>
    document.format === "wsd" ? eeCollectedSolutions(section.blocks, warnings) : section.blocks)));
  if (!content.length) throw new Error("没有提取到可转换的正文，请检查原文件。");
  if (document.sections.some(section => section.paperArt?.odd || section.paperArt?.even || section.paperArt?.first))
    warnings.add("母版底图、页眉和页脚保留在 EE 原稿预览中，转换后可编辑正文和题图。");
  else if (document.sections.some(section => section.header.length || section.footer.length || section.firstHeader?.length || section.firstFooter?.length))
    warnings.add("页眉、页脚保留在原稿中，转换后的正文请按需添加。");
  // Keep legacy DOC warnings as they also report content the reader could not recover.
  for (const warning of document.warnings) if (textSource || document.format === "doc" || /缺失|外链|公式|外部文档|脚注|尾注|图片格式|矢量图形|列表编号|中文编号|编号样式/.test(warning)) warnings.add(warning);
  const originalBlocks = separateGluedQuestionNumbers(textSource ? content : joinWrappedLines(splitWordSourceBlocks(preserveWordColumns(content))));
  const rules = compileOptionalSplitRules(result.splitRules);
  const originalEntries = wordSourceEntries(originalBlocks, undefined, undefined, new Set(), rules);
  // One answer style can span a short answer and several paragraphs
  // of explanation. A printed heading changes the role for the rest of
  // that run, including diagrams. Preserve the original print styling.
  let explaining = false;
  if (eeStyles.size) for (const { ref, text } of originalEntries) {
    const role = eeStyles.get(ref);
    if (role !== "ee-answer" && role !== "ee-analysis" || wordAnswerLabel.test(text)) explaining = false;
    else if (/^\s*【/.test(text) && (wordAnalysisLabel.test(text) || /^\s*【小问\s*\d+\s*详解】/.test(text))) explaining = true;
    if (explaining && role === "ee-answer") eeStyles.set(ref, "ee-analysis");
  }
  if (eeStyles.size) eeTypedPrompts(originalEntries, eeStyles, rules);
  const parts = document.format === "wsd" ? eeInterleavedParts(originalEntries, eeStyles) : undefined;
  const written = document.format === "wsd" ? eeWrittenExercises(originalEntries, eeStyles) : undefined;
  const sourceRoles = Object.fromEntries(originalEntries.map(entry => [entry.ref, entry.role]));
  const sourceNumbers = Object.fromEntries(originalEntries.filter(entry => entry.questionNumber).map(entry => [entry.ref, entry.questionNumber!]));
  // Some teaching notes reuse one numbered style for several alternating
  // prompts and worked lines. Keep their order instead of collecting all the
  // worked lines at the end as a single question's answer.
  if (eeStyles.size) {
    for (const ref of eeNoteRefs(originalEntries, eeStyles)) prose.add(ref);
    let start = -1, solved = false, resumed = false;
    originalEntries.forEach(({ ref }, index) => {
      const style = eeStyles.get(ref);
      if (style === "ee-question" || style === "ee-prose") {
        start = style === "ee-question" ? index : -1;
        solved = resumed = false;
      } else if (start >= 0) {
        if (style === "ee-continuation" && solved && !parts?.has(ref)) {
          const line = originalBlocks[index];
          // A spacer after a worked solution has no prompt of its own.
          // A figure or a formula can resume the exercise without any text.
          if (line.type === "paragraph" && !line.content?.some(run => run.type !== "text" || run.text.trim())) {
            eeStyles.delete(ref);
            return;
          }
          resumed = true;
        }
        if (style === "ee-answer") solved = true;
        if (resumed) {
          for (; start <= index; start++) prose.add(originalEntries[start].ref);
        }
      }
    });
  }
  // A native answer may start with a number and spaces for a second blank.
  // It belongs to the current question even if it looks like a separate key.
  const attached = new Set<string>();
  const prompts = new Set<string>();
  let owner: string | undefined;
  for (const entry of document.format === "wsd" ? originalEntries : []) {
    const { ref } = entry;
    const style = eeStyles.get(ref);
    const exercise = written?.get(ref);
    if (exercise) {
      prose.delete(ref);
      attached.add(ref);
      sourceNumbers[ref] = exercise.number;
      sourceRoles[ref] = exercise.solutionFor ? "analysis" : "body";
      owner = undefined;
      continue;
    }
    if (prose.has(ref)) {
      sourceRoles[ref] = "body";
      delete sourceNumbers[ref];
      attached.add(ref);
      owner = undefined;
      continue;
    }
    // A list of notes can use the same numbers as the exercises below it.
    // Native prompt and continuation roles end any preceding worked solution.
    if (style === "ee-question") {
      // A native prompt starts a new owner, including a repeated printed name such as 例题1.
      // The generic text reader deliberately leaves ambiguous repeated numbers unassigned.
      owner = entry.text.match(/^\s*(\d{1,5})[．.、]/)?.[1] ?? (rules && questionStartAt(entry.text, rules)) ?? entry.questionNumber;
      if (owner) prompts.add(ref);
      sourceRoles[ref] = "body";
    } else if (entry.type === "heading") owner = undefined;
    if (owner && (style === "ee-question" || style === "ee-continuation")) {
      sourceNumbers[ref] = owner;
      sourceRoles[ref] = "body";
      attached.add(ref);
      continue;
    }
    if (!owner || (style !== "ee-answer" && style !== "ee-analysis")) continue;
    attached.add(ref);
    sourceNumbers[ref] = owner;
    sourceRoles[ref] = style === "ee-analysis" ? "analysis" : "answer";
  }
  // When "7. (1) …" starts a group without shared material, give the
  // printed parent number its own reference. Its paragraph is the group's
  // editable material. The first prompt keeps its own number and styling.
  const separated = parts?.size ? originalBlocks.flatMap((block): ChalkLeeBlockNode[] => {
    const ref = block.attrs.id;
    const part = parts.get(ref);
    if (part?.prompt !== ref || block.type !== "paragraph" || !block.content?.length) return [block];
    const plain = block.content.map(x => x.type === "text" ? x.text : "\uFFFC").join("");
    const prefix = eePromptPrefix(plain);
    if (!prefix || prefix.length === plain.length) return [block];
    const id = ref + "_part";
    parts.delete(ref);
    parts.set(id, part);
    attached.add(id);
    sourceRoles[id] = "body";
    sourceNumbers[id] = sourceNumbers[ref];
    return [{ ...block, content: sliceInlineContent(block.content, 0, prefix.length) },
      { ...block, attrs: { ...block.attrs, id }, content: sliceInlineContent(block.content, prefix.length, plain.length) }];
  }) : originalBlocks;
  const sourceBlocks = expandWordAnswerSources(separated, (ref, number, kind) => {
    sourceRoles[ref] = number ? "answer" : kind === "unsure" ? "body" : "heading";
    if (number) sourceNumbers[ref] = number; else delete sourceNumbers[ref];
  }, new Set(), attached);
  const entries = wordSourceEntries(sourceBlocks, sourceRoles, sourceNumbers, new Set(), rules);
  const roles = new Map(entries.map(entry => [entry.ref, entry.role]));
  const numbers = new Map(entries.filter(entry => entry.questionNumber).map(entry => [entry.ref, entry.questionNumber!]));
  for (const pending of chunkWordSourceBlocks(sourceBlocks)) {
    const serialized = JSON.stringify(pending), number = result.units.length + 1;
    const solutions = written?.size ? pending.flatMap(({ attrs: { id } }) => {
      const ref = written.get(id)?.solutionFor;
      return ref ? [[id, ref]] : [];
    }) : [];
    const exerciseParts = parts?.size ? pending.flatMap(({ attrs: { id } }) => {
      const part = parts.get(id);
      return part ? [[id, part]] : [];
    }) : [];
    result.units.push({ id: "part_" + number, label: "第 " + number + " 部分", blocks: pending, nativeReferences: true,
      ...(document.format === "wsd" ? { wsd: true } : {}),
      ...(prompts.size ? { promptRefs: pending.map(block => block.attrs.id).filter(ref => prompts.has(ref)) } : {}),
      ...(prose.size ? { proseRefs: pending.map(block => block.attrs.id).filter(ref => prose.has(ref)) } : {}),
      ...(exerciseParts.length ? { exerciseParts: Object.fromEntries(exerciseParts) } : {}),
      ...(solutions.length ? { solutionOwners: Object.fromEntries(solutions) } : {}),
      sourceRoles: Object.fromEntries(pending.map(block => [block.attrs.id, roles.get(block.attrs.id)!])),
      sourceQuestionNumbers: Object.fromEntries(pending.filter(block => numbers.has(block.attrs.id)).map(block => [block.attrs.id, numbers.get(block.attrs.id)!])),
      images: images.filter(image => serialized.includes('"' + image.id + '"')) });
  }
  if (result.units.length > 150) throw new Error("这份原稿需要 " + result.units.length + " 个转换部分，超过单篇 150 部分的上限，请按章节拆分后转换。");
  if (Object.keys(frameLooks).length) result.frameLooks = frameLooks;
  if (nativeMathType || formulaPreviews) result.mathType = { total: nativeMathType + formulaPreviews, native: nativeMathType };
  result.warnings = [...warnings];
  return result;
}
