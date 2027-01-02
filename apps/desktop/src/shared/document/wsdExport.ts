import {
  chalkLeeHeaderFooter, chalkLeeRunningLineFor, chalkLeeRunningLineVisible, chalkLeeRunningLook, chalkLeeRunningParts,
  chalkLeeQuestionLabelValue, chalkLeeAnswerLineRows, chalkLeeGraphicSvgFile, chalkLeeGroupContinuesNumbers, chalkLeePageSize, chalkLeeRedrawAtWidth,
  chalkLeeCssDeclarations, chalkLeeStaticGraphicSvg, chalkLeeSvgWithText, isChineseFontFamily, isLatinFontFamily,
  type ChalkLeeArchive, type ChalkLeeBlockNode, type ChalkLeeImageAttrs, type ChalkLeeInlineNode, type ChalkLeeQuestionGroupNode,
  type ChalkLeeParagraphAttrs, type ChalkLeeQuestionNode, type ChalkLeeTableNode
} from "@chalklee/format";
import { checkWsdImageSize, writeWsd, WsdOutputSizeError, type WsdInline, type WsdPaper, type WsdParagraph, type WsdTable, type WsdText } from "@chalklee/word";
import { studentAnswerSpace } from "./answerSpace";
import { ANSWER_ROW_PT, outputQuestionRoomView, savedQuestionRoomPt } from "./questionRoom";
import { chalkLeeBlanksWithOwnAnswers } from "./answersInStem";
import { startsChalkLeeColumn } from "./columnStart";
import { printedCitation, questionCitation } from "./citation";
import type { DocxImage } from "./docxExport";
import { chalkLeeDocumentBoxStyle, chalkLeeHeadingNumberer } from "./layouts";
import { standingFormulaAlign } from "./mathLatex";
import { questionNote } from "./note";
import { chalkLeeQuestionNumbers } from "./numbering";
import { outputSolutionEntries, outputSolutionHasContent, outputSolutionsTitle, type DocumentOutputOptions } from "./output";
import { printedDifficulty } from "./printedDifficulty";
import { chalkLeeAutoTableColumnWeights } from "./tableColumns";
import { chalkLeeTableLook, chalkLeeTableStyleShown } from "./tableLooks";
import { wsdMath } from "./wsdMath";

type Question = ChalkLeeQuestionNode | ChalkLeeQuestionGroupNode;
type ReadImage = (data: Uint8Array, mediaType: string) => Promise<DocxImage>;
// The first family in a document can be a macOS face. Use its Windows
// counterpart when the two are part of the same paper font selection.
const faces: Record<string, string> = { "Songti SC": "宋体", STSong: "宋体", SimSun: "宋体", "Kaiti SC": "楷体", STKaiti: "楷体",
  KaiTi: "楷体", STFangsong: "仿宋", FangSong: "仿宋", "Heiti SC": "黑体", SimHei: "黑体", "PingFang SC": "微软雅黑" };
function faceName(name?: string) {
  const family = name?.split(",")[0].trim().replace(/^["']|["']$/g, "").slice(0, 31);
  return family && Object.hasOwn(faces, family) ? faces[family] : family;
}
const words = (text: string, bold = false): WsdText => ({ text, bold });
const paragraph = (text: string, bold = false): WsdParagraph => ({ parts: [words(text, bold)] });

function paragraphLayout(attrs: ChalkLeeParagraphAttrs, defaultHeight: number) {
  const { indentLeftPt, indentRightPt, firstLineIndentPt, firstLineIndentChars, spaceBeforePt, spaceAfterPt, tabStops } = attrs;
  return { indentLeftPt, indentRightPt, firstLineIndentPt, firstLineIndentChars, spaceBeforePt, spaceAfterPt, tabStops,
    pitch: Math.round(100 * (attrs.lineHeight ?? defaultHeight)) };
}

type TableLook = ReturnType<typeof chalkLeeTableLook>;

function cellStyle(look: TableLook, x: number, y: number, right: number, bottom: number, columns: number, rows: number) {
  const head = look.headerRow && !y || look.headerColumn && !x;
  const band = look.stripeFill && (look.headerRow ? y > 0 && y % 2 === 0 : y % 2 === 1);
  const fill = (head ? look.headerFill : band ? look.stripeFill : null) ?? undefined;
  const pen = (width: number, color = look.line) => ({ color, widthPt: width * look.weight });
  const rule = (position: number, horizontal: boolean) => {
    const edge = !position || position === (horizontal ? rows : columns);
    const header = position === 1 && (horizontal ? look.headerRow : look.headerColumn);
    if (look.look === "threeLine") {
      if (edge) return horizontal ? pen(1.5) : undefined;
      if (header) return pen(.75);
      return horizontal && look.rowLine ? pen(.5, look.rowLine) : undefined;
    }
    if (look.look === "stripes") return horizontal && (edge || header) ? pen(.5) : undefined;
    if (look.look === "frame") return edge ? pen(2) : pen(.5, look.innerLine ?? look.line);
    return edge && look.open ? undefined : pen(.75);
  };
  return { fill, left: rule(x, false), top: rule(y, true), right: rule(right, false), bottom: rule(bottom, true) };
}

function cellContent(rows: WsdParagraph[], look: TableLook, head: boolean) {
  const header = head && look.headerWords;
  const center = look.centred === "all" || look.centred === "header" && head;
  const ink = header && header.color || (head && look.filled ? "#ffffff" : undefined);
  const style = (part: WsdInline) => {
    if ("text" in part) {
      part.color ??= ink;
      if (!part.math && head) {
        part.bold ??= header && header.fontWeight ? header.fontWeight === "bold" : look.bold;
        if (header) {
          part.size ??= header.fontSizePt;
          part.font ??= faceName(header.fontFamilies?.[0]);
        }
      }
    } else if ("template" in part && ink) {
      part.color = ink;
      for (const slot of part.slots) slot.forEach(style);
    } else if ("character" in part && ink) part.character.color = ink;
  };
  for (const row of rows) {
    if (center) row.align ??= "center";
    if (head) row.parts.forEach(style);
  }
}

/** Resolve visibility before collecting resources. A student's WSD must contain
 * neither hidden solutions nor their images, even when opened in editing mode. */
export async function createChalkLeeWsd(archive: ChalkLeeArchive, view: DocumentOutputOptions, readImage: ReadImage) {
  const options = view.version === "student" ? { ...view, answers: false, analysis: false, notes: false } : view;
  const { document } = studentAnswerSpace(archive.document, options);
  const { body, page } = document.appearance;
  const running = chalkLeeHeaderFooter(document.appearance);
  function runningPart(place: "header" | "footer") {
    const lines = (page.differentOddEven ? [1, 2] : [1]).map(i => chalkLeeRunningLineFor(running, place, i, page.differentOddEven));
    if (!lines.some(chalkLeeRunningLineVisible)) return;
    return lines.map((line, i) => {
      const look = chalkLeeRunningLook(running, line);
      const style = { text: "", color: look.color, size: look.fontSizePt, bold: look.fontWeight === "bold" };
      const cells = (["left", "center", "right"] as const).map(align => {
        const outer = align === (i ? "left" : "right") ? line?.outer : undefined;
        const value = [line?.[align], outer].filter(Boolean).join(" ");
        const parts = chalkLeeRunningParts(value).flatMap((part): WsdInline[] => {
          if (typeof part === "string") return [{ ...style, text: part }];
          if (part.field === "title") return [{ ...style, text: document.metadata.title }];
          if (part.field === "page" || part.field === "pages") return [{ field: part.field, style }];
          return [];
        });
        return { parts, align, pitch: 100 };
      });
      const filled = cells.filter(c => c.parts.length);
      return filled.length === 1 ? filled : cells;
    });
  }
  const paper: WsdPaper = {
    header: runningPart("header"), footer: runningPart("footer"), hideFirst: running.differentFirstPage,
    ...chalkLeePageSize(page), margins: page.marginsPt, columns: page.columnCount ?? 1, gap: page.columnGapPt ?? 24,
    size: body.fontSizePt, chinese: faceName(body.fontFamilies.find(isChineseFontFamily)) || "宋体",
    latin: faceName(body.fontFamilies.find(isLatinFontFamily)) || "Times New Roman"
  };
  const width = (paper.width - paper.margins.left - paper.margins.right - paper.gap * (paper.columns - 1)) / paper.columns;
  const { places, names, boxes } = chalkLeeQuestionNumbers(document.content.content, document.appearance);
  const headingNumber = chalkLeeHeadingNumberer(document.appearance.headingNumbering);
  const atEnd = options.solutionPlacement === "end";
  const blanks = new Map<unknown, ChalkLeeInlineNode[]>();
  if (options.answers !== false) chalkLeeBlanksWithOwnAnswers(document.content, (node, answer) => blanks.set(node, answer as ChalkLeeInlineNode[]));
  const images = new Map<string, DocxImage>();
  type Picture = Extract<WsdInline, { picture: Uint8Array }>;
  const drawings = new Map<string, Picture[]>();
  let bitmapBytes = 0;
  const primary = chalkLeeCssDeclarations(document.appearance.design?.css, [":root"]).get("--design-primary")?.trim();

  async function picture(attrs: ChalkLeeImageAttrs, available: number, drawing?: string): Promise<WsdInline> {
    const source = archive.assets[attrs.assetId];
    const svg = drawing ?? attrs.redraw?.svg ?? (attrs.svgText && source && chalkLeeSvgWithText(new TextDecoder().decode(source), attrs.svgText));
    let image = images.get(attrs.assetId);
    if (!svg && !image) {
      const asset = archive.manifest.assets.find(item => item.id === attrs.assetId);
      if (!asset || !source) throw new Error("图片缺失，请补齐后再导出 EE 文档。");
      image = await readImage(source, asset.mediaType);
      checkImage(image);
      bitmapBytes += image.data.length;
      checkWsdImageSize(image.data.length, bitmapBytes);
      images.set(attrs.assetId, image);
    }
    const size = svg ? chalkLeeRedrawAtWidth(svg) : image!;
    const w = attrs.widthPt ?? (attrs.heightPt ? attrs.heightPt * size.width / size.height : size.width * .75);
    const h = attrs.heightPt ?? w * size.height / size.width;
    const scale = Math.min(1, available / w, (paper.height - paper.margins.top - paper.margins.bottom) / h);
    const part = { picture: image?.data ?? new Uint8Array(), width: w * scale, height: h * scale };
    if (svg) {
      const uses = drawings.get(svg) ?? [];
      uses.push(part);
      drawings.set(svg, uses);
    }
    return part;
  }

  function checkImage(image: DocxImage) {
    if (!image.data.length || !image.width || !image.height) throw new Error("图片读取失败，请替换后再导出 EE 文档。");
  }

  // Reuse identical artwork at its largest printed size. The text in two
  // copies of one source image may have been edited independently.
  async function renderDrawings(density: number) {
    let total = bitmapBytes;
    for (const [svg, uses] of drawings) {
      const width = uses.reduce((large, part) => Math.max(large, part.width), 0);
      const file = chalkLeeGraphicSvgFile(chalkLeeRedrawAtWidth(svg, width * 96 / 72 * density).svg);
      const image = await readImage(new TextEncoder().encode(file), "image/svg+xml");
      checkImage(image);
      total += image.data.length;
      checkWsdImageSize(image.data.length, total);
      for (const part of uses) part.picture = image.data;
    }
  }

  async function inline(nodes: ChalkLeeInlineNode[] = [], available = width, base: Partial<WsdText> = {}) {
    const parts: WsdInline[] = [];
    for (const node of nodes) {
      switch (node.type) {
        case "text": {
          const run: WsdText = { ...base, text: node.text };
          let script = 0;
          for (const mark of node.marks ?? []) {
            if (mark.type === "bold" || mark.type === "italic" || mark.type === "underline") run[mark.type] = true;
            if (mark.type === "strike") run.strike = true;
            if (mark.type === "underline" && mark.attrs?.style === "wavy") run.wavy = true;
            if (mark.type === "superscript" || mark.type === "subscript") script = mark.type === "superscript" ? 0x41 : 0x81;
            if (mark.type === "textStyle") {
              if (mark.attrs.fontSizePt) run.size = mark.attrs.fontSizePt;
              if (mark.attrs.fontWeight === "normal") run.bold = false;
              if (mark.attrs.color) run.color = mark.attrs.color;
              if (mark.attrs.backgroundColor) run.background = mark.attrs.backgroundColor;
              if (mark.attrs.emphasis === "dot") run.emphasis = true;
              if (mark.attrs.fontFamily) run.font = faceName(mark.attrs.fontFamily);
            }
          }
          parts.push(script ? { template: 0x16, mode: script, slots: [[run]] } : run);
          break;
        }
        case "mathInline": parts.push(...wsdMath(node.attrs.latex)); break;
        case "imageInline": parts.push(await picture(node.attrs, available)); break;
        case "hardBreak": parts.push(words("\n")); break;
        case "blank": {
          if (node.attrs.label) parts.push(words(node.attrs.label));
          const answer = blanks.get(node);
          if (node.attrs.shape && !answer) parts.push(words(node.attrs.shape === "box" ? "□" : "○"));
          else parts.push({ template: 0x10, mode: Math.min(1023, Math.round(10 * (node.attrs.widthPt ?? 60) / paper.size)),
            slots: [answer ? await inline(answer, available) : []] });
          break;
        }
      }
    }
    return parts;
  }

  async function table(node: ChalkLeeTableNode, available: number): Promise<WsdTable> {
    const style = chalkLeeTableStyleShown(node.attrs.style, document.appearance.tableStyle);
    const look = chalkLeeTableLook(style, primary && /^#[\da-f]{6}$/i.test(primary) ? primary : undefined);
    const styled = !node.attrs.borderless && Object.keys(style).length > 0;
    const padding = styled && look.room ? { horizontal: look.room[1], vertical: look.room[0] } : undefined;
    const auto = chalkLeeAutoTableColumnWeights(node);
    const weights = node.attrs.columnWidthsPt?.length === auto.length ? node.attrs.columnWidthsPt : auto;
    const total = weights.reduce((sum, w) => sum + w, 0), size = Math.min(available, node.attrs.widthPt ?? available);
    const widths = weights.map(w => w * size / total), taken = widths.map(() => 0);
    const cells: WsdTable["cells"] = [];
    let header = 0;
    for (const [y, row] of node.content.entries()) {
      if (row.attrs.repeatAsHeader && header === y) header++;
      let x = 0;
      for (const cell of row.content) {
        while (taken[x] > y) x++;
        const right = x + (cell.attrs.colspan ?? 1), bottom = y + (cell.attrs.rowspan ?? 1);
        if (bottom > node.content.length || right > widths.length || taken.slice(x, right).some(end => end > y)) throw new Error("请检查表格的合并单元格。");
        taken.fill(bottom, x, right);
        const room = widths.slice(x, right).reduce((sum, w) => sum + w, 0);
        const paragraphs = await blocks(cell.content, Math.max(1, room - 2 * (padding?.horizontal ?? 6)));
        if (styled) cellContent(paragraphs, look, look.headerRow && !y || look.headerColumn && !x);
        cells.push({ x, y, right, bottom, paragraphs,
          style: styled ? cellStyle(look, x, y, right, bottom, widths.length, node.content.length) : undefined });
        x = right;
      }
      if (taken.some(end => end <= y)) throw new Error("表格缺少单元格，请检查后再导出。");
    }
    const align = node.attrs.align ?? document.appearance.tableAlign;
    return { widths, heights: node.content.map(row => row.attrs.heightPt ?? 0), cells,
      align: align === "left" ? undefined : align, borderless: node.attrs.borderless, padding, header: Math.min(header, 255) };
  }

  async function blocks(nodes: readonly ChalkLeeBlockNode[], available = width): Promise<WsdParagraph[]> {
    const rows: WsdParagraph[] = [];
    let nextPage = false, ordinal = 0;
    for (const node of nodes) {
      const start = rows.length;
      if (node.type !== "paragraph" || node.attrs.listType !== "ordered") ordinal = 0;
      switch (node.type) {
        case "paragraph": {
          const parts = await inline(node.content, available);
          if (node.attrs.listType === "bullet") parts.unshift(words("• "));
          if (node.attrs.listType === "ordered") {
            ordinal = node.attrs.listStart ?? ordinal + 1;
            parts.unshift(words(ordinal + ". "));
          }
          rows.push({ parts, align: node.attrs.textAlign, ...paragraphLayout(node.attrs, body.lineHeight) });
          break;
        }
        case "heading": {
          const role = node.attrs.level, label = headingNumber(role);
          const parts = await inline(node.content, available, { bold: true, size: Math.max(paper.size, 20 - role * 2) });
          if (label) parts.unshift(words(label + " ", true));
          rows.push({ parts, role, align: node.attrs.textAlign ?? (role === 1 ? "center" : "left"), ...paragraphLayout(node.attrs, 1.5) });
          break;
        }
        case "blockMath": rows.push({ parts: wsdMath(node.attrs.latex, true), align: standingFormulaAlign(node.attrs) }); break;
        case "image": case "graphic": {
          const image = node.type === "image" ? await picture(node.attrs, available) :
            await picture({ id: node.attrs.id, assetId: "", widthPt: available * (node.attrs.widthPercent ?? 100) / 100 },
              available, chalkLeeStaticGraphicSvg(node.attrs));
          rows.push({ parts: [image], align: node.type === "image" ? node.attrs.textAlign ?? "center" : "center" });
          if (node.attrs.caption) rows.push({ ...paragraph(node.attrs.caption), align: "center" });
          break;
        }
        case "table": rows.push({ parts: [{ table: await table(node, available) }] }); break;
        case "pageBreak": nextPage ||= !startsChalkLeeColumn(node); continue;
        case "divider": rows.push(paragraph("─".repeat(Math.max(1, Math.floor(available / paper.size) - 1)))); break;
        case "answerLines":
          for (const row of chalkLeeAnswerLineRows(node).content ?? []) {
            if (options.answerSpace === false && !outputSolutionHasContent(row)) continue;
            const parts = await inline(row.content, available);
            if (node.attrs.style !== "blank" && options.answerSpace !== false)
              parts.push({ text: "　".repeat(parts.length ? 4 : Math.max(1, Math.floor(available / paper.size) - 2)), underline: true });
            rows.push({ parts, pitch: Math.round(100 * (node.attrs.spacingPt ?? 24) / paper.size) });
          }
          break;
        case "box": {
          const style = chalkLeeDocumentBoxStyle(document.appearance, node.attrs.styleRef);
          const title = boxes.get(node.attrs.id)?.title ?? node.attrs.label ?? style.frame?.label;
          if (title) rows.push(paragraph(title, true));
          rows.push(...await blocks(node.content, available));
          const border = style.border?.style === "none" ? undefined : style.border;
          if (border || style.backgroundColor) {
            const frame = { fill: style.backgroundColor, ink: border?.color, width: border?.widthPt ?? 0,
              dash: border?.style === "dashed" ? 1 : border?.style === "dotted" ? 2 : 0, rounded: !!style.borderRadiusPt };
            for (let i = start; i < rows.length; i++) rows[i].frame = frame;
          }
          break;
        }
        case "question": case "questionGroup": rows.push(...await question(node, false)); break;
      }
      if (nextPage && rows[start]) { rows[start].pageBreak = true; nextPage = false; }
    }
    return rows;
  }

  function label(q: Question) {
    const { id, number } = q.attrs;
    return names.get(id) ?? (number.mode === "fixed" ? number.label : String(places.get(id) ?? ""));
  }

  async function solutions(q: Question): Promise<WsdParagraph[]> {
    const rows: WsdParagraph[] = [];
    for (const part of q.content) {
      if (part.type === "subQuestionList" && atEnd) {
        for (const child of part.content) {
          if (child.type !== "question") continue;
          const solved = await solutions(child), name = label(child);
          if (solved.length && name) solved[0].parts.unshift(words(/^\d+$/.test(name) ? "（" + name + "）" : name + " ", true));
          rows.push(...solved);
        }
      }
      if (part.type !== "questionAnswer" && part.type !== "questionAnalysis") continue;
      const answer = part.type === "questionAnswer";
      if ((answer ? options.answers : options.analysis) === false || !outputSolutionHasContent(part)) continue;
      const content = await blocks(part.content);
      const ai = part.attrs.origin === "ai" && options.aiMarks !== false;
      const title = answer ? "答案" : "解析";
      if (!content.length || content[0].parts.some(p => "table" in p)) content.unshift(paragraph(""));
      content[0].parts.unshift(words("【" + title + (ai ? "（AI）" : "") + "】", true));
      for (const row of content) row.role = answer ? 9 : 10;
      rows.push(...content);
    }
    return rows;
  }

  const roomView = outputQuestionRoomView(options);
  async function question(q: Question, sub: boolean): Promise<WsdParagraph[]> {
    const rows = await blocks(q.content[0].content);
    if (!rows.length || rows[0].parts.some(p => "table" in p)) rows.unshift(paragraph(""));
    for (const row of rows) row.role = 8;
    const first = rows[0], name = label(q);
    const citation = !sub && !document.appearance.hideCitations ? questionCitation(q.attrs.citation) : null;
    const look = document.appearance.difficultyStyle?.look;
    const difficulty = !sub && document.appearance.showDifficulty ? printedDifficulty(q.attrs.difficulty, look === "tag" ? "words" : look) : null;
    if (citation) first.parts.unshift(words(printedCitation(citation, document.appearance.citationStyle?.look === "bracket" ? "bracket" : undefined)));
    if (difficulty) first.parts.unshift(words(difficulty + " "));
    const index = chalkLeeQuestionLabelValue(name);
    if (index && index <= 32767) { first.number = index; first.sub = sub; }
    else if (name) first.parts.unshift(words(name + " ", true));

    for (const part of q.content) {
      if (part.type === "optionGroup") {
        const choices = await Promise.all(part.content.map(o => blocks(o.content)));
        const simple = choices.every((choice, i) => choice.length === 1 && !choice[0].parts.some(p => "table" in p) &&
          part.content[i].attrs.label === String.fromCharCode(65 + i));
        if (simple) {
          const parts: WsdInline[] = [];
          for (const [row] of choices) parts.push({ option: true }, ...row.parts);
          rows.push({ role: 8, parts });
        } else choices.forEach((choice, i) => {
          if (!choice.length) choice.push(paragraph(""));
          choice[0].parts.unshift(words(part.content[i].attrs.label + "．"));
          for (const row of choice) rows.push({ ...row, role: 8 });
        });
      } else if (part.type === "answerLines") rows.push(...await blocks([part]));
      else if (part.type === "subQuestionList") {
        for (const child of part.content) rows.push(...await (child.type === "questionMaterial" ? blocks(child.content) : question(child, !chalkLeeGroupContinuesNumbers(q))));
      }
    }
    if (!atEnd) rows.push(...await solutions(q));
    const note = options.notes !== false && questionNote(q.attrs.note);
    if (note) rows.push({ ...paragraph("【备注】" + note), role: 10 });
    // Room under the question, as empty lines.
    for (let line = Math.round(savedQuestionRoomPt(q as never, roomView) / ANSWER_ROW_PT); line > 0; line--)
      rows.push({ parts: [], pitch: Math.round(100 * ANSWER_ROW_PT / paper.size) });
    return rows;
  }

  const rows = await blocks(document.content.content);
  if (atEnd) {
    const entries = outputSolutionEntries(document, options);
    if (entries.length) rows.push({ ...paragraph(outputSolutionsTitle(options), true), role: 2, pageBreak: true });
    let sectionId: string | undefined;
    for (const entry of entries) {
      if (entry.section?.title && sectionId !== entry.section.id) {
        rows.push(paragraph(entry.section.title, true));
        sectionId = entry.section.id;
      }
      rows.push(paragraph(entry.label, true), ...await solutions(entry.question));
    }
  }
  // A multi-page vector original can expand substantially when rasterized.
  // Only retry generated drawings, keeping all page and picture dimensions.
  for (let density = 2; ; density /= 2) {
    try {
      await renderDrawings(density);
      return writeWsd(paper, rows);
    } catch (error) {
      if (!(error instanceof WsdOutputSizeError) || !drawings.size || density <= .5) throw error;
      for (const uses of drawings.values()) for (const part of uses) part.picture = new Uint8Array();
    }
  }
}
