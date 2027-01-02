import { assetUrl, type WordAssetUrls } from "./assetUrls";
import { createPreviewCrops, setPreviewCrop } from "./previewCrops";
import type { WordInline, WordParagraph } from "./model";
import { paragraphText, type TextStyle, type WordAnchorAxis, type WordBlock, type WordDocument, type WordDrawing, type WordPageSettings, type WordTabStop, type WordNumberFormat } from "./model";
import { createWordBandWindow, paragraphLines, paragraphPageCut, type LineBand, type ParagraphBox, type WordBandWindow } from "./pagination";
import { nextTabStop, tabSpacing } from "./tabs";
import { createLineSpacingResolver } from "./lineSpacing";
import { borderCss, borderSides, setBorders } from "./borders";
import { measureTableRows, measureWordTables, repeatedTableHeader, tablePageFragment, tableRowPageCut } from "./tableLayout";
import { createTableCellPageCut, measureTableFragments } from "./tableFragments";
import { createLayoutCheckpoint } from "./layoutScheduler";
import { customLineBreaks } from "./wsd/lineBreaks";
import { placeDropCap } from "./wsd/dropCap";
import { composeMath, printPiece, sizeMathOperators, sizeMatrices, sizePrintCharacters, sizePrintedIndex } from "./wsd/composition";
import { legacyCjkFaces } from "./wsd/styles";
import { measureReservedCells, reserveNestedSpace } from "./wsd/reserved";
import { leafArtwork, pairPages } from "./wsd/pairedPages";
import { leafBounds, reverseMargins, runningMargins } from "./wsd/paperGeometry";
import { keepMathPunctuation, keepOperands, releaseWideOperands } from "./wsd/mathFlow";
import { sizeCircles } from "./wsd/circled";
import { sizeEquationBlanks } from "./wsd/equationBlank";
import { columnOffset, printedAnswers, printChoiceField, ruleField, sizeFilledBlanks, sizeOptions, wrapOptions } from "./wsd/choices";
import { sizeEquationArrows } from "./wsd/equationArrows";
import { layoutTrees } from "./wsd/treeLayout";
import { layoutChemistry } from "./wsd/chemistryLayout";
import { frameCss } from "./wsd/equationBox";
import { canvasMetrics, defaultTextSize, paperScale, trailingSpace } from "./wsd/metrics";
import { canvasPosition, canvasTop, createCanvasFlow } from "./wsd/anchors";
import { deferredTableRows, discardPrinted, previewBatchEnd } from "./wsd/previewFlow";
import { noteLimit, numberedNotes, placeNotes, prepareFootnotes } from "./wsd/noteLayout";
import { columnBackground, columnFragment, columnTrack, printRanges } from "./wsd/columns";
import { balancedHeight, columnStart, constrainTables, flowCellColumns, prepareCellColumns, splitParagraph, type ColumnStart } from "./wsd/columnFlow";
import { spaceFractions } from "./wsd/equationFractions";
import { answerAreaCut, answerOffsets, blankRowCut, clearQuestionFigures, continuationInset, fitSectionStart, folioPosition, paperBackground, paintTableFrame, paintRowRules, printBlocks, printedRows, stylePrintNode } from "./wsd/print";
import { pageNumberValue, resolveFieldHtml } from "./pageFields";
import { formatWordNumber } from "./format";

/**
 * Where a block of the body is printed on a page, down from the top of the page's body; a block over two pages is on both.
 * `text`: on the page it starts on, its words as printed, with U+FFFC where a formula or picture stands among them.
 */
export interface WordPageBlock { id: string; top: number; bottom: number; text?: string }
export interface ChalkWordPage { page: WordPageSettings; bodyTop?: number; bodyHeight?: number; trailingSpace?: number; html: string; blocks?: WordPageBlock[]; header: string; footer: string; drawings?: string; background?: string; sheetBackground?: string; sheetFill?: string; contentHeight: number; sectionIndex?: number; sectionIndices?: number[]; number?: number; numberFormat?: WordNumberFormat; restartsNumbering?: boolean; endsWithBreak?: boolean }
/** A heading in reading order and the page it starts on. */
export interface WordOutlineItem { id: string; label: string; level: number; target: { page: number } }
export interface ChalkWordLayout { pages: ChalkWordPage[]; outline: WordOutlineItem[]; warnings: string[] }
export interface WordLayoutOptions {
  onProgress?(layout: ChalkWordLayout): void;
  /** Capture the printed value of each source page number in the body, including table cells. */
  onBodyPageNumber?(field: WordInline, value: string): void;
}
type BodyPageNumber = Extract<WordInline, { kind: "page-number" | "page-count" | "section-page-count" }>;
const fontFallbacks: Record<string, string[]> = {
  "宋体": ["Songti SC", "SimSun"], "SimSun": ["Songti SC"],
  "黑体": ["Heiti SC", "SimHei", "PingFang SC"], "SimHei": ["Heiti SC", "PingFang SC"],
  "楷体": ["Kaiti SC", "KaiTi"], "楷体_GB2312": ["Kaiti SC", "KaiTi"],
  "华文中宋": ["STZhongsong", "Songti SC"], "华文新魏": ["STXinwei", "Kaiti SC", "Songti SC"],
  "仿宋": ["STFangsong", "FangSong", "Songti SC"], "微软雅黑": ["Microsoft YaHei", "PingFang SC"],
};
function setTextStyle(el: HTMLElement, style: TextStyle, print = false) {
  if (style.font || style.latinFont) {
    const alias = print && style.font && legacyCjkFaces.get(style.font);
    let fallbacks = fontFallbacks[style.font ?? ""];
    if (alias) fallbacks = [alias, "SimSun", "Songti SC"];
    // Some substitute FangSong faces have a single light weight even
    // when bold is requested. Prefer a family with a bold face there.
    else if (print && style.bold && style.font === "仿宋") fallbacks = ["FangSong", "SimSun", "Songti SC", "STFangsong"];
    const fonts = [style.latinFont, style.font, ...(fallbacks ?? [])].filter((f): f is string => !!f);
    el.style.fontFamily = `${[...new Set(fonts)].map(f => JSON.stringify(f)).join(", ")}, serif`;
  }
  if (style.size) {
    // EE truncates the requested height to whole paper units before
    // measuring the run. Keep editable point sizes at full precision.
    const size = print ? Math.floor(style.size / paperScale + 1e-8) * paperScale : style.size;
    el.style.fontSize = Math.max(1, Math.min(1000, size)) + "px";
  }
  if (style.bold !== undefined) el.style.fontWeight = style.bold ? "bold" : "normal";
  if (style.italic !== undefined) el.style.fontStyle = style.italic ? "italic" : "normal";
  el.style.textDecoration = [style.underline ? "underline" : "", style.strike ? "line-through" : ""].join(" ").trim();
  if (style.underline && style.wavy) { el.style.textDecorationStyle = "wavy"; el.style.textDecorationThickness = ".06em"; el.style.textUnderlineOffset = ".16em"; }
  if (style.emphasis) { el.style.setProperty("text-emphasis", "filled dot"); el.style.setProperty("text-emphasis-position", "under right"); }
  if (style.color) el.style.color = style.color;
  // Highlight belongs to run glyphs, not to the full-width paragraph strut.
  const background = el.tagName !== "P" && style.highlight && style.highlight !== "none" ? style.highlight : style.background;
  if (background) el.style.backgroundColor = background;
  if (style.vertical) { el.style.verticalAlign = style.vertical; el.style.fontSize = "75%"; }
  if (style.offset) { el.style.position = "relative"; el.style.top = `${-style.offset}px`; }
  if (style.spacing !== undefined) el.style.letterSpacing = `${style.spacing}px`;
}
function renderImage(inline: Extract<WordInline, { kind: "image" | "image-placeholder" }>, urls: WordAssetUrls, maxHeight?: number): HTMLElement {
  const el = document.createElement(inline.kind === "image" ? "img" : "span");
  if (inline.kind === "image") {
    (el as HTMLImageElement).src = assetUrl(urls, inline.asset) ?? "";
    (el as HTMLImageElement).alt = inline.alt;
    if (inline.crop) setPreviewCrop(el as HTMLImageElement, inline.asset, inline.crop);
  } else {
    el.className = "chalk-word-image-placeholder"; el.setAttribute("role", "img");
    el.setAttribute("aria-label", `${inline.alt}未显示`); el.title = `${inline.alt}未显示`;
    const label = document.createElement("span"); label.textContent = "配图未显示"; el.append(label);
  }
  if (inline.width) el.style.width = `${inline.width}px`;
  if (inline.height) el.style.height = `${inline.height}px`;
  if (maxHeight !== undefined) el.style.maxHeight = `${maxHeight}px`;
  return el;
}
/** The words printed in a block, with U+FFFC for each formula or picture, so that the words either side stay apart. */
function printedText(node: Node): string {
  if (node.nodeType === 3) return (node as Text).data;
  if (node.nodeType !== 1) return "";
  const el = node as Element;
  if (/^(math|img|svg)$/i.test(el.tagName) || el.getAttribute("role") === "img") return "\uFFFC";
  let text = "";
  for (const child of Array.from(el.childNodes)) text += printedText(child);
  return text;
}
function* wordBlockNodes(blocks: WordBlock[], urls: WordAssetUrls, maxImageHeight: number, signal?: AbortSignal,
  printTheme?: string, typography?: WordDocument["printTypography"], pageNumbers?: Map<HTMLElement, BodyPageNumber>, mainFlow = false): Generator<HTMLElement | null, void> {
  const printMath = !!printTheme;
  if (!mainFlow && blocks.some(b => b.kind === "paragraph" && b.noteId && b.printHidden)) blocks = numberedNotes(blocks);
  for (const [index, block] of blocks.entries()) {
    signal?.throwIfAborted();
    if (!mainFlow && block.printHidden) continue;
    if (block.kind === "paragraph") {
      const el = document.createElement("p"); el.dataset.wordBlock = block.id;
      if (block.pageBreakBefore) el.dataset.breakBefore = block.columnBreakBefore ? "column" : "true";
      if (block.pageBreakAfter) el.dataset.breakAfter = "true";
      if (block.style.keepNext) el.dataset.keepNext = "true";
      if (block.style.keepLines) el.dataset.keepLines = "true";
      if (block.style.widowControl) el.dataset.widowControl = "true";
      const base = block.inlines.length ? block.textStyle : block.markStyle ?? block.textStyle;
      // The paragraph mark supplies the line strut size, without applying its
      // colour/bold formatting to the text runs before it.
      // A separate Arial alphabet supplies Latin glyphs and quotation
      // marks in the runs. Keep the CJK paragraph's own baseline for
      // inline labels even when none of those glyphs occur on the row.
      const strut = printMath && base.font && base.latinFont === "Arial" ? { ...base, latinFont: undefined } : base;
      setTextStyle(el, { ...strut, size: block.markStyle?.size ?? base.size }, printMath);
      const s = block.style;
      if (s.lineRule === "exact") {
        const largest = block.inlines.filter((i): i is Extract<typeof i, { style?: TextStyle }> => "style" in i)
          .reduce<TextStyle>((result, i) => (i.style?.size ?? block.textStyle.size ?? 16) > (result.size ?? 0) ? { ...block.textStyle, ...i.style } : result, { ...base, size: block.markStyle?.size ?? base.size });
        // A smaller paragraph strut otherwise adds extra leading above an exact
        // line containing larger runs, despite the fixed line-height value.
        setTextStyle(el, { ...base, size: largest.size, font: largest.font ?? base.font, latinFont: largest.latinFont ?? base.latinFont }, printMath);
      }
      let hasTabs = !!block.marker && block.markerFollow === "tab";
      if (s.align) el.style.textAlign = s.align;
      const sameStyle = (other: WordBlock | undefined) => other?.kind === "paragraph" && other.styleId === block.styleId;
      const suppressBefore = s.contextualSpacing && sameStyle(blocks[index - 1]), suppressAfter = s.contextualSpacing && sameStyle(blocks[index + 1]);
      el.style.marginTop = `${suppressBefore ? 0 : s.before ?? 0}px`; el.style.marginBottom = `${suppressAfter ? 0 : s.after ?? 0}px`;
      if (!suppressBefore && s.beforeLines !== undefined) el.dataset.wordBeforeLines = String(s.beforeLines);
      if (!suppressAfter && s.afterLines !== undefined) el.dataset.wordAfterLines = String(s.afterLines);
      if (s.snapToGrid === false) el.dataset.wordSnapToGrid = "false";
      if (s.lineRule) el.dataset.wordLineRule = s.lineRule;
      if (s.linePixels !== undefined) el.dataset.wordLinePixels = String(s.linePixels);
      el.style.paddingLeft = `${s.left ?? 0}px`; el.style.paddingRight = `${s.right ?? 0}px`;
      if (s.borders) {
        const joins = (other: WordBlock | undefined, before: boolean) => other?.kind === "paragraph" && !other.drawings?.length
          && !(before ? block.pageBreakBefore || other.pageBreakAfter : block.pageBreakAfter || other.pageBreakBefore)
          && [...borderSides, "between" as const].every(side => JSON.stringify(other.style.borders?.[side]) === JSON.stringify(s.borders?.[side]));
        const previous = joins(blocks[index - 1], true), next = joins(blocks[index + 1], false);
        const edges = { ...s.borders, top: previous ? s.borders.between : s.borders.top, bottom: next ? undefined : s.borders.bottom };
        setBorders(el, edges);
        for (const side of borderSides) {
          const edge = edges[side];
          if (edge && edge.style !== "none") {
            el.style.setProperty(`padding-${side}`, `${edge.space + (side === "left" ? s.left ?? 0 : side === "right" ? s.right ?? 0 : 0)}px`);
          }
        }
      }
      if (s.indent) el.style.textIndent = `${s.indent}px`;
      if (s.linePixels) el.style.lineHeight = `${s.linePixels}px`; else if (s.lineHeight) el.style.lineHeight = String(s.lineHeight);
      if (s.lineHeight) el.dataset.wordLineMultiple = String(s.lineHeight);
      if (s.linePixels || s.lineHeight) el.style.minHeight = "0";
      if (block.marker) {
        const marker = document.createElement("span"); marker.className = "chalk-word-marker"; setTextStyle(marker, block.markerStyle ?? block.textStyle, printMath);
        marker.textContent = block.marker + (block.markerFollow === "tab" || block.markerFollow === "nothing" ? "" : "\u00a0"); el.append(marker);
        if (block.markerFollow === "tab") { const tab = document.createElement("span"); tab.className = "chalk-word-tab"; tab.dataset.wordTab = "true"; el.append(tab); }
      }
      const inlines = printedAnswers(block.inlines);
      const pieces = printMath && (block.print?.mathRuns || typography || block.print?.font)
        ? composeMath(inlines, block.print?.mathRuns ?? [], typography, block.print, block.optionStarts) : undefined;
      const choices = printMath ? block.print?.choices : undefined;
      const lineBreaks = pieces && customLineBreaks(typography?.lineBreaks, block.print?.spacing);
      const firstInline = block.drawings?.length ? el.children.length : 0;
      let fieldIndex = 0, tabIndex = 0;
      for (const [inlineIndex, inline] of inlines.entries()) {
        if (lineBreaks && inline.kind !== "text") lineBreaks();
        if (inline.kind === "text") {
          const span = document.createElement("span"); setTextStyle(span, { ...block.textStyle, ...inline.style }, printMath);
          if (inline.noteRef) span.dataset.wordNoteRef = inline.noteRef;
          if (inline.noteLabel && block.printSpaceOnly && !mainFlow) span.dataset.wordNoteNumber = "";
          if (s.lineRule === "atLeast") span.style.lineHeight = "normal";
          if (printMath && inline.printGlyph) {
            const { width, height, descent, style } = inline.printGlyph;
            const em = block.textStyle.size ?? defaultTextSize;
            const mode = -Math.round(descent / paperScale) - 1;
            const box = canvasMetrics(mode, height, em, s.linePixels ?? em, block.print?.leading ?? 0,
              { baseline: true, borrow: !!((block.print?.spacing ?? 0) & 0x100) });
            // Use a zero-width baseline marker. A selectable character
            // occupies the original picture box without adding a second
            // copy to the editable document.
            const pin = document.createElement("span");
            Object.assign(pin.style, { display: "inline-block", width: "0", height: (height - box.descent) + "px" });
            span.append(pin);
            if (style) setTextStyle(span, style, true);
            Object.assign(span.style, { display: "inline-block", textIndent: "0", lineHeight: "0", whiteSpace: "pre",
              width: width + "px", height: height + "px", textAlign: "center", letterSpacing: "normal",
              marginInline: .05 * em + "px", marginBlock: box.top + "px " + box.bottom + "px" });
          } else if (inline.printFrame) {
            span.style.cssText += ";display:inline-block;text-indent:0;line-height:1.1;white-space:pre;" + frameCss(inline.printFrame);
          }
          for (const part of pieces?.get(inlineIndex) ?? inline.text.split(/(\t)/)) {
            const value = typeof part === "string" ? part : part.text;
            if (value === "\t") {
              lineBreaks?.();
              const tab = document.createElement("span");
              // A tab can have its own font and colour for the leader.
              // Only the characters beside it participate in line height.
              if (printMath && /^\t+$/.test(inline.text)) span.style.lineHeight = "0";
              const hint = printMath && block.print?.tabs?.[tabIndex++];
              if (hint && hint.right) tab.dataset.wordRightTab = hint.leader ?? "";
              if (hint && hint.leader) tab.dataset.wordTabLeader = hint.leader;
              tab.dataset.wordTab = "true"; tab.className = "chalk-word-tab"; span.append(tab); hasTabs = true;
            } else if (value) {
              const node = typeof part === "string" ? document.createTextNode(part) : printPiece(part, !!span.style.textDecoration);
              const prose = typeof part === "string" || !part.math && !part.blank;
              span.append(lineBreaks?.(node, prose ? value : undefined) ?? node);
            }
          }
          if (choices?.fields[fieldIndex]?.inline === inlineIndex) {
            printChoiceField(span, choices, choices.fields[fieldIndex++]);
          }
          el.append(span);
        } else if (inline.kind === "image" || inline.kind === "image-placeholder") {
          el.append(renderImage(inline, urls, maxImageHeight));
        } else if (inline.kind === "math") {
          // This is generated from an explicit allowlist in math.ts, never source HTML.
          const span = document.createElement("span");
          // EE uses a separate mathematical face. Applying the interface's
          // Chinese fallback to operators changes the formula's line box.
          if (printMath) {
            span.lang = "zxx";
            if (inline.printSize) span.style.fontSize = inline.printSize + "px";
          }
          span.innerHTML = inline.mathml;
          if (printMath && inline.printBlank) ruleField(span, inline.printBlank, true);
          if (printMath && typography) sizePrintedIndex(span, typography, inline.printFace);
          el.append(span);
        } else {
          const field = document.createElement("span");
          field.dataset[inline.kind === "page-count" ? "wordPageCount" : inline.kind === "section-page-count" ? "wordSectionPageCount" : "wordPageNumber"] = inline.reference ?? "true";
          if (inline.format) field.dataset.wordNumberFormat = inline.format;
          field.textContent = "1"; setTextStyle(field, { ...block.textStyle, ...inline.style }, printMath);
          if (s.lineRule === "atLeast") field.style.lineHeight = "normal";
          if (inline.kind === "page-number") pageNumbers?.set(field, inline);
          el.append(field);
        }
      }
      for (const { canvasAfter } of block.drawings ?? []) {
        if (!canvasAfter) continue;
        el.children[firstInline + canvasAfter - 1]?.setAttribute("data-ee-anchor-end", String(canvasAfter));
      }
      if (block.optionStarts && el.children.length === block.inlines.length) {
        wrapOptions(el, block.optionStarts, choices);
      }
      if (!el.childNodes.length) el.append(document.createElement("br"));
      if (hasTabs) {
        el.dataset.wordTabs = JSON.stringify(s.tabs ?? []); el.dataset.wordDefaultTab = String(s.defaultTab ?? 48);
        if (s.tabStops) el.dataset.wordTabStops = JSON.stringify(s.tabStops);
        if (printMath) {
          const grid = !s.tabStops?.length && block.print?.tabGrid;
          el.dataset.eeTabs = grid ? JSON.stringify(grid) : "";
          // A terminal separator has no field to align. It must
          // not add an empty row when the first item spans the grid.
          const tail = el.lastElementChild?.lastChild;
          if (grid && tail instanceof HTMLElement && tail.dataset.wordTab &&
              !tail.dataset.wordTabLeader && tail.dataset.wordRightTab === undefined) tail.remove();
        }
      }
      for (const drawing of block.drawings ?? []) {
        const floating = document.createElement("span"); floating.className = "chalk-word-drawing";
        const { content, ...anchor } = drawing; floating.dataset.wordDrawing = JSON.stringify(anchor);
        floating.style.width = `${drawing.width}px`; floating.style.height = `${drawing.height}px`;
        if (content.kind === "image" || content.kind === "image-placeholder") {
          const image = renderImage(content, urls);
          image.style.width = "100%"; image.style.height = "100%"; floating.append(image);
        } else {
          const box = document.createElement("div"); box.className = "chalk-word-textbox";
          if (content.fitToText) {
            floating.dataset.wordFitToText = "true"; floating.style.width = "max-content"; floating.style.height = "max-content";
            box.classList.add("chalk-word-textbox-fit"); box.style.width = "max-content"; box.style.height = "auto";
          }
          const decoration = content.decoration !== undefined && assetUrl(urls, content.decoration);
          if (decoration) {
            box.style.backgroundImage = `url("${decoration}")`; box.style.backgroundSize = "100% 100%"; box.style.backgroundRepeat = "no-repeat";
          }
          box.style.padding = `${content.inset.top}px ${content.inset.right}px ${content.inset.bottom}px ${content.inset.left}px`;
          box.style.justifyContent = content.vertical === "center" ? "center" : content.vertical === "bottom" ? "flex-end" : "flex-start";
          const text = document.createElement("div"); text.append(renderWordBlocks(content.blocks, urls, drawing.height, signal)); box.append(text); floating.append(box);
        }
        el.append(floating);
      }
      // Cell paragraphs use the same print settings as the body, including
      // the size of a stacked fraction and the advance of its subscripts.
      if (printTheme) {
        stylePrintNode(el, block, printTheme, urls, typography);
        if (block.print?.dropCap) placeDropCap(el, block, inlines, setTextStyle);
      }
      if (!mainFlow && block.printSpaceOnly) el.dataset.wordReserved = "";
      yield el;
    } else {
      const table = document.createElement("table"); table.dataset.wordBlock = block.id;
      table.dataset.wordHeaderRows = String(block.headerRows);
      if (block.background) table.style.backgroundColor = block.background;
      if (block.legacyGrid) table.dataset.wordLegacyGrid = "true";
      if (block.width) table.style.width = `${block.width}px`;
      if (block.align === "center" || block.align === "right") table.style.marginLeft = "auto";
      if (block.align === "center") table.style.marginRight = "auto";
      if (block.indent !== undefined) table.style.marginLeft = block.indent + "px";
      if (block.printSpacing) {
        table.style.marginTop = block.printSpacing.before + "px";
        table.style.marginBottom = block.printSpacing.after + "px";
        if (block.printSpacing.pageBreakBefore) table.dataset.breakBefore = block.printSpacing.columnBreakBefore ? "column" : "true";
      }
      if (block.widths.length) {
        table.style.tableLayout = "fixed";
        const grid = document.createElement("colgroup");
        for (const width of block.widths) { const col = document.createElement("col"); col.style.width = `${width}px`; grid.append(col); } table.append(grid);
      }
      const body = document.createElement("tbody"); table.append(body);
      const active = new Map<number, HTMLTableCellElement>();
      const columns = block.rows.reduce((max, row) => Math.max(max, row.reduce((sum, cell) => sum + cell.span, 0)), block.widths.length);
      for (const [rowIndex, row] of block.rows.entries()) {
        const tr = document.createElement("tr"); let column = 0;
        tr.dataset.wordTableRow = String(rowIndex);
        const settings = block.rowProperties?.[rowIndex];
        if (settings?.cantSplit || block.legacyGrid) tr.dataset.wordCantSplit = "true";
        if (settings?.height !== undefined && settings.heightRule !== "auto") tr.style.height = `${Math.max(0, settings.height)}px`;
        const exact = settings?.heightRule === "exact" && settings.height !== undefined;
        if (exact) tr.dataset.wordExactHeight = "true";
        const mergedRow = row.some(cell => cell.merge);
        if (exact && mergedRow) table.dataset.wordExactMerge = "true";
        for (const cell of row) {
          const borders = { top: rowIndex === 0 ? block.borders?.top : block.borders?.insideH,
            bottom: rowIndex === block.rows.length - 1 ? block.borders?.bottom : block.borders?.insideH,
            left: column === 0 ? block.borders?.left : block.borders?.insideV,
            right: column + cell.span >= columns ? block.borders?.right : block.borders?.insideV, ...cell.borders };
          // Collapsed table borders render at least one CSS pixel. Retain
          // the ink coverage of a finer print rule, including merged cells.
          if (printTheme) for (const side of borderSides) {
            const border = borders[side];
            if (border && border.style !== "none" && border.width < 1) {
              const coverage = Math.max(50, border.width * 100);
              borders[side] = { ...border, color: `color-mix(in srgb, ${border.color} ${coverage}%, transparent)` };
            }
          }
          const existing = active.get(column);
          if (cell.merge === "continue" && existing) {
            existing.rowSpan++; if (!block.legacyGrid) existing.style.borderBottom = borderCss(borders.bottom);
            column += cell.span; continue;
          }
          for (let i = column; i < column + cell.span; i++) active.delete(i);
          const td = document.createElement("td"); td.colSpan = cell.span; td.rowSpan = 1;
          td.dataset.wordColumn = String(column);
          if (block.legacyGrid) td.style.border = "1px solid var(--cm-document-paper-rule)";
          else setBorders(td, borders);
          const padding = { top: 3, right: 5, bottom: 3, left: 5, ...block.padding, ...cell.padding };
          if (printTheme) {
            // EE measures insets from the grid lines. CSS measures from
            // the inside of the collapsed border, which also takes space.
            for (const side of borderSides) {
              const border = borders[side];
              if (border && border.style !== "none" && border.width > 0) {
                padding[side] = Math.max(0, padding[side] - Math.max(1, border.width) / 2);
              }
            }
          }
          td.style.padding = `${padding.top}px ${padding.right}px ${padding.bottom}px ${padding.left}px`;
          td.style.verticalAlign = cell.vertical === "center" ? "middle" : cell.vertical ?? "top";
          if (cell.width) td.style.width = `${cell.width}px`;
          if (cell.background) td.style.backgroundColor = cell.background;
          if (cell.diagonalDown || cell.diagonalUp) {
            td.style.backgroundImage = [cell.diagonalDown, cell.diagonalUp].flatMap((pen, i) => {
              if (!pen) return [];
              const half = Math.max(.35, pen.width / 2);
              const start = `calc(50% - ${half}px)`, end = `calc(50% + ${half}px)`;
              return [`linear-gradient(to ${i ? "bottom" : "top"} right, transparent ${start}, ${pen.color} ${start} ${end}, transparent ${end})`];
            }).join(",");
          }
          const cellContent = document.createElement("div"); cellContent.className = "chalk-word-cell-content";
          for (const node of wordBlockNodes(cell.blocks, urls, maxImageHeight, signal, printTheme, typography, pageNumbers)) if (node) cellContent.append(node);
          if (printTheme && padding.right > 0) {
            // An isolated illustration can use the trailing text inset up
            // to the grid line. Keep its printed proportions in a narrow cell.
            for (const image of cellContent.querySelectorAll<HTMLImageElement>(
              ":scope > p > span:only-child > img:only-child, :scope > p > img:only-child")) {
              if (image.closest("p")?.textContent?.trim()) continue;
              image.style.marginInline = "0";
              image.style.maxWidth = `calc(100% + ${Math.max(0, padding.right - .5)}px)`;
            }
          }
          if (printTheme && cell.printColumns) {
            const height = (settings?.height || maxImageHeight) - padding.top - padding.bottom;
            prepareCellColumns(cellContent, cell.printColumns, Math.max(1, height));
          }
          if (exact && !mergedRow) {
            const frame = document.createElement("div"); frame.className = "chalk-word-cell-frame";
            const borderHeight = block.legacyGrid ? 1 : ((borders.top?.width ?? 0) + (borders.bottom?.width ?? 0)) / 2;
            const frameHeight = Math.max(0, settings!.height! - borderHeight), verticalPadding = Math.max(0, padding.top) + Math.max(0, padding.bottom);
            const paddingScale = verticalPadding > frameHeight ? frameHeight / verticalPadding : 1;
            frame.style.height = `${frameHeight}px`;
            frame.style.padding = `${Math.max(0, padding.top) * paddingScale}px ${padding.right}px ${Math.max(0, padding.bottom) * paddingScale}px ${padding.left}px`; td.style.padding = "0";
            frame.style.justifyContent = cell.vertical === "center" ? "safe center" : cell.vertical === "bottom" ? "safe flex-end" : "flex-start";
            frame.append(cellContent); td.append(frame);
          } else td.append(cellContent);
          tr.append(td);
          if (cell.merge === "start") active.set(column, td);
          column += cell.span;
        }
        body.append(tr);
        // Let a reader close or scroll while a single large grid is built.
        if (mainFlow && (rowIndex + 1) % 32 === 0) yield null;
      }
      if (!mainFlow && block.printSpaceOnly) table.dataset.wordReserved = "";
      yield table;
    }
  }
}

export function renderWordBlocks(blocks: WordBlock[], urls: WordAssetUrls, maxImageHeight: number, signal?: AbortSignal): DocumentFragment {
  const fragment = document.createDocumentFragment();
  for (const node of wordBlockNodes(blocks, urls, maxImageHeight, signal)) if (node) fragment.append(node);
  return fragment;
}

/** Retreat a page cut until it no longer cuts through a rendered line or an image. */
export function safePageCut(start: number, target: number, bands: LineBand[], window?: WordBandWindow, tolerance = .5): number {
  let cut = target;
  for (let i = 0; i <= bands.length; i++) {
    const { first, end } = window?.(cut + tolerance, cut - tolerance) ?? { first: 0, end: bands.length };
    let next = cut;
    for (let index = first; index < end; index++) {
      const band = bands[index]!;
      if (band.top < cut - tolerance && band.bottom > cut + tolerance && band.bottom - band.top <= target - start) next = Math.min(next, band.top);
    }
    if (next <= start + 0.5 || next >= cut) break;
    cut = next;
  }
  return cut > start + 0.5 ? cut : target;
}

export function resolvePageFields(pages: ChalkWordPage[], pending = false, onNumber?: (index: number, number: number, last: number) => void): void {
  const sectionCounts = new Map<number, number>();
  for (const page of pages) for (const key of page.sectionIndices ?? [page.sectionIndex ?? 0]) sectionCounts.set(key, (sectionCounts.get(key) ?? 0) + 1);
  let last = pages.length;
  for (let index = pages.length - 1; index >= 0; index--) {
    const page = pages[index]!;
    if (index === pages.length - 1 || pages[index + 1]?.restartsNumbering) last = page.number ?? index + 1;
    onNumber?.(index, page.number ?? index + 1, last);
    for (const part of ["html", "header", "footer", "drawings", "background", "sheetBackground"] as const) {
      if (page[part]) page[part] = resolveFieldHtml(page[part]!, { number: page.number ?? index + 1, last, total: pages.length, section: page.sectionIndex ?? 0, sections: sectionCounts, format: page.numberFormat, pending });
    }
  }
}

/** Drawing offsets use the reference area from the file, independently of text flow. */
export function drawingPosition(axis: WordAnchorAxis, size: number, page: WordPageSettings, vertical: boolean, paragraph: number): number {
  const full = vertical ? page.height : page.width, before = vertical ? page.top : page.left, after = vertical ? page.bottom : page.right;
  let start = before, length = full - before - after;
  if (axis.relative === "page") { start = 0; length = full; }
  else if (axis.relative === "paragraph" || axis.relative === "line" || axis.relative === "character") { start = paragraph; length = 0; }
  else if (axis.relative === "leftMargin" || axis.relative === "topMargin") { start = 0; length = before; }
  else if (axis.relative === "rightMargin" || axis.relative === "bottomMargin") { start = full - after; length = after; }
  if (axis.align === "center") return start + (length - size) / 2;
  if (axis.align === "right" || axis.align === "bottom" || axis.align === "outside") return start + length - size;
  return start + axis.offset;
}

interface MeasuredDrawing { owner: HTMLElement; el: HTMLElement; anchor: Omit<WordDrawing, "content">; top: number; left: number }
function takeDrawings(flow: HTMLElement): MeasuredDrawing[] {
  const rect = flow.getBoundingClientRect();
  // Floating drawings are out of flow. Read all anchor positions before
  // detaching any drawing so the browser lays out the body only once.
  const drawings = Array.from(flow.querySelectorAll<HTMLElement>("[data-word-drawing]")).map(el => {
    const parent = el.parentElement!.getBoundingClientRect();
    return { el, owner: el.parentElement!, anchor: JSON.parse(el.dataset.wordDrawing!) as MeasuredDrawing["anchor"], top: parent.top - rect.top, left: parent.left - rect.left };
  });
  for (const { el } of drawings) el.remove();
  return drawings;
}

function placeDrawings(drawings: MeasuredDrawing[], page: WordPageSettings, y: number, origin: number): { drawings: string; background: string } {
  const front = document.createElement("div"), back = document.createElement("div");
  for (const item of [...drawings].sort((a, b) => a.anchor.order - b.anchor.order)) {
    const { anchor } = item, el = item.el.cloneNode(true) as HTMLElement;
    el.removeAttribute("data-word-drawing");
    const frame = anchor.group;
    const fit = el.dataset.wordFitToText === "true" && (!frame || frame.left === 0 && frame.top === 0 && frame.width === anchor.width && frame.height === anchor.height);
    // Intrinsic boxes align their live size to the reference point. Percentage
    // translation stays correct when PAGE/NUMPAGES grows or pending fields resolve.
    const left = drawingPosition(anchor.x, fit ? 0 : frame?.width ?? anchor.width, page, false, page.left + item.left) + (frame?.left ?? 0);
    const top = drawingPosition(anchor.y, fit ? 0 : frame?.height ?? anchor.height, page, true, origin + item.top - y) + (frame?.top ?? 0);
    const grid = anchor.canvasOrigin;
    el.style.left = (grid ? canvasPosition(left, page.left, grid.x) : left) + "px";
    el.style.top = (grid ? canvasPosition(top, page.top, grid.y) : top) + "px";
    if (fit) {
      const x = anchor.x.align === "center" ? -50 : ["right", "outside"].includes(anchor.x.align ?? "") ? -100 : 0;
      const y = anchor.y.align === "center" ? -50 : ["bottom", "outside"].includes(anchor.y.align ?? "") ? -100 : 0;
      el.style.transform = `translate(${x}%, ${y}%)`;
    }
    (anchor.behind ? back : front).append(el);
  }
  return { drawings: front.innerHTML, background: back.innerHTML };
}

export { tabSpacing };

/** Tab positions are measured from the paragraph's left edge, including preceding equation images. */
export function alignTabs(flow: HTMLElement): void {
  const pending: { tab: HTMLElement; width: number; leader?: WordTabStop["leader"] }[] = [];
  const apply = ({ tab, width, leader }: typeof pending[number]) => {
    tab.style.width = `${width}px`;
    if (leader) tab.dataset.wordLeader = leader; else delete tab.dataset.wordLeader;
  };
  for (const p of flow.querySelectorAll<HTMLElement>("p[data-word-tabs]")) {
    const tabs = Array.from(p.querySelectorAll<HTMLElement>("[data-word-tab]")); if (!tabs.length) continue;
    const stops = p.dataset.wordTabStops ? JSON.parse(p.dataset.wordTabStops) as WordTabStop[]
      : (JSON.parse(p.dataset.wordTabs ?? "[]") as number[]).map(position => ({ position, align: "left" as const }));
    const defaultTab = Math.max(1, Number(p.dataset.wordDefaultTab) || 48);
    const bounds = p.getBoundingClientRect();
    // A print frame can project past the text origin. Tab positions
    // stay relative to the paragraph, independent of the painted edge.
    const left = bounds.left - Math.min(0, parseFloat(p.style.marginLeft) || 0);
    const grid: NonNullable<WordParagraph["print"]>["tabGrid"] =
      !stops.length && p.dataset.eeTabs ? JSON.parse(p.dataset.eeTabs) : undefined;
    let column = 0;
    for (const [index, tab] of tabs.entries()) {
      const tabBox = tab.getBoundingClientRect();
      let position = tabBox.left - left;
      const right = tab.dataset.wordRightTab;
      if (grid && right === undefined) {
        // Measure in the paragraph's own content rectangle. A frame
        // can extend beyond the text column on either side.
        const origin = (parseFloat(p.style.paddingLeft) || 0) + (parseFloat(p.style.textIndent) || 0);
        const width = bounds.width - origin - (parseFloat(p.style.paddingRight) || 0);
        const used = tabBox.left - bounds.left - origin;
        const offset = columnOffset(grid, width, used, ++column);
        if (!offset) {
          column = 0;
          tab.replaceWith(document.createElement("br"));
        } else {
          const update = { tab, width: Math.max(0, offset - used), leader: tab.dataset.wordTabLeader as WordTabStop["leader"] };
          if (tabs.length === 1) pending.push(update); else apply(update);
        }
        continue;
      }
      const stop = nextTabStop(position, stops, defaultTab, right !== undefined
        ? bounds.width - (parseFloat(p.style.paddingRight) || 0) - .5 : undefined);
      let followingWidth = 0;
      if (stop.align !== "left") {
        // One range per aligned tab, across all following formatting runs. No
        // character-by-character measurement or whole-document extra pass.
        const range = document.createRange(); range.setStartAfter(tab);
        const next = tabs[index + 1];
        // Floating drawings are appended after the paragraph's text.
        // Their rectangles do not count towards the trailing tab field.
        const end = next ?? p.querySelector("[data-word-drawing], [data-ee-rule]");
        if (end) range.setEndBefore(end); else range.setEnd(p, p.childNodes.length);
        const rects = Array.from(range.getClientRects());
        if (rects.length) {
          const first = rects[0]!;
          const line = rects.filter(r => Math.abs(r.top - first.top) < Math.max(r.height, first.height) * .6);
          let start = Math.min(...line.map(r => r.left));
          let finish = Math.max(...line.map(r => r.right));
          // A range around a single inline picture excludes both margins.
          // Align its full advance so the last margin cannot force a wrap.
          const picture = rects.length === 1 && !tab.nextSibling ? tab.parentElement?.nextElementSibling : null;
          if (picture?.tagName === "IMG") {
            const style = getComputedStyle(picture);
            start -= parseFloat(style.marginLeft) || 0;
            finish += parseFloat(style.marginRight) || 0;
          }
          followingWidth = finish - start;
          // A zero-width tab can remain at the end of the preceding
          // line when the trailing field wraps. Let the tab move with
          // its field and use that line's actual indent.
          if (right !== undefined && !stops.length && !next && first.top > tabBox.bottom && start < tabBox.left) {
            position = start - left;
          }
        }
      }
      const preferred = tab.dataset.wordTabLeader ?? (!stops.length && right ? right : undefined);
      const leader = (preferred as WordTabStop["leader"]) ?? stop.leader;
      const update = { tab, width: tabSpacing(position, stop, followingWidth), leader };
      // TOCs normally contain one tab per paragraph: read all rows before writing
      // widths, so each page does not incur a layout pass for every entry. Multiple
      // tabs in one row still need preceding widths applied before measuring.
      if (tabs.length === 1) pending.push(update); else apply(update);
    }
  }
  pending.forEach(apply);
}

export async function layoutWord(model: WordDocument, host: HTMLElement, urls: WordAssetUrls, signal: AbortSignal, options: WordLayoutOptions = {}): Promise<ChalkWordLayout> {
  const pages: ChalkWordPage[] = [], outline: WordOutlineItem[] = [], warnings = new Set(model.warnings);
  const checkpoint = createLayoutCheckpoint(signal);
  const published: ChalkWordPage[] = [];
  const bodyNumbers = options.onBodyPageNumber ? new Map<number, BodyPageNumber[]>() : undefined;
  let lastProgress = 0;
  async function publish(stableCount: number) {
    if (!options.onProgress || stableCount <= published.length) return;
    if (published.length && performance.now() - lastProgress < 100) return;
    const added = pages.slice(published.length, stableCount).map(page => ({ ...page }));
    resolvePageFields(added, true);
    published.push(...added);
    options.onProgress(pairPages({ pages: published.slice(), outline: outline.filter(item => item.target.page <= stableCount),
      warnings: [...warnings] }, model.sections));
    lastProgress = performance.now();
    // Give React and the browser a chance to commit and paint the first pages.
    await checkpoint(true);
  }
  type MeasuredPart = { html: string; height: number; drawings: MeasuredDrawing[];
    folio?: { block: WordParagraph; html: string } };
  function placeFolio(folio: MeasuredPart["folio"], page: WordPageSettings) {
    if (!folio) return "";
    const point = folioPosition(folio.block, page);
    if (!point) return "";
    return `<div class="chalk-word-body" style="position:absolute;top:${point.top}px;left:${point.left}px;width:${point.width}px">${folio.html}</div>`;
  }
  const partCache = new WeakMap<WordBlock[], Map<string, MeasuredPart>>();
  const empty: WordBlock[] = [];
  const prepareLineSpacing = createLineSpacingResolver();
  const prepareCrops = model.format === "docx" ? createPreviewCrops(model.assets, signal) : undefined;
  async function mountFlow(flow: HTMLElement, grid?: WordPageSettings["grid"], append = false) {
    const groups = model.format === "wsd" && options.onProgress ? deferredTableRows(flow) : [];
    await sizeFlow(flow, grid, () => append ? host.append(flow) : host.replaceChildren(flow));
    for (const { table, group } of groups) await sizeFlow(group, grid, () => table.append(group));
  }
  async function sizeFlow(flow: HTMLElement, grid: WordPageSettings["grid"] | undefined, mount: () => void) {
    const images = Array.from(flow.querySelectorAll("img"));
    await Promise.all(images.map(img => img.decode().catch(() => { warnings.add("有配图未能显示"); })));
    signal.throwIfAborted();
    if (prepareCrops) await prepareCrops(images);
    signal.throwIfAborted();
    // Prepare line spacing before the first layout for fonts already available.
    const resolvePendingSpacing = prepareLineSpacing(flow, grid);
    if (model.format === "wsd") {
      keepMathPunctuation(flow);
      keepOperands(flow);
    }
    await checkpoint();
    mount();
    await document.fonts.ready;
    signal.throwIfAborted();
    resolvePendingSpacing();
    if (model.format === "wsd") {
      sizePrintCharacters(flow);
      await checkpoint();
      sizeMathOperators(flow, model.printTypography);
      await checkpoint();
      sizeEquationArrows(flow, model.printTypography);
      sizeCircles(flow);
      sizeEquationBlanks(flow);
      sizeMatrices(flow);
      releaseWideOperands(flow);
      layoutChemistry(flow);
      layoutTrees(flow);
      sizeFilledBlanks(flow);
      sizeOptions(flow);
    }
    await checkpoint();
    alignTabs(flow);
    if (model.format === "wsd") {
      await checkpoint();
      reserveNestedSpace(flow);
      flowCellColumns(flow);
    }
  }
  function runningBlocks(blocks: WordBlock[], height: number, theme?: string) {
    const result = document.createDocumentFragment();
    for (const el of wordBlockNodes(blocks, urls, height, signal, theme, model.printTypography)) if (el) result.append(el);
    return result;
  }
  async function measurePart(blocks: WordBlock[], width: number, height: number, theme?: string): Promise<MeasuredPart> {
    if (!blocks.length) return { html: "", height: 0, drawings: [] };
    const key = `${width}/${height}/${theme ?? ""}`, cached = partCache.get(blocks)?.get(key);
    if (cached) return cached;
    const el = document.createElement("div"); el.className = "chalk-word-body"; el.style.width = `${width}px`;
    const last = blocks.at(-1);
    let folio: MeasuredPart["folio"];
    if (last?.kind === "paragraph" && last.printFolio) {
      const field = document.createElement("div");
      const style = { ...last.style, left: 0, right: 0 };
      if (last.printFolio.edge === "middle" && style.align !== "center") style.align = style.align === "left" ? "right" : "left";
      field.append(runningBlocks([{ ...last, style }], height, theme));
      for (const span of field.querySelectorAll<HTMLElement>("[data-word-page-number]")) {
        span.dataset.eeNumberFormat = String(last.printFolio.format);
      }
      folio = { block: last, html: field.innerHTML };
    }
    const content = folio ? blocks.slice(0, -1) : blocks;
    // A running table can be inherited from a master of a different
    // width, or saved with the default size of an empty cell.
    el.append(runningBlocks(model.format !== "wsd" ? content : content.map(block => {
      if (block.kind !== "table" || !block.width || block.width === width) return block;
      const scale = width / block.width;
      return { ...block, width, widths: block.widths.map(w => w * scale) };
    }), height, theme));
    await mountFlow(el);
    if (model.format === "wsd") paintRowRules(el);
    const drawings = takeDrawings(el);
    const result = { html: el.innerHTML, height: el.getBoundingClientRect().height, drawings, folio };
    if (!partCache.has(blocks)) partCache.set(blocks, new Map());
    partCache.get(blocks)!.set(key, result); return result;
  }
  let nextNumber = 1;
  await document.fonts.ready; signal.throwIfAborted();
  for (const { sectionIndex, section, continued, lastRange, spacing: cellSpacing } of printRanges(model.sections)) {
    await checkpoint();
    const { page } = section;
    if (pages.length && (section.breakType === "evenPage" || section.breakType === "oddPage")) {
      const parity = section.breakType === "evenPage" ? 0 : 1;
      if ((pages.length + 1) % 2 !== parity) {
        const previous = pages.at(-1)!;
        pages.push({ page: previous.page, html: "", header: "", footer: "", contentHeight: 0, endsWithBreak: true,
          sectionIndex: previous.sectionIndex, number: nextNumber++, numberFormat: previous.numberFormat });
      }
    }
    if (section.pageNumberStart !== undefined) nextNumber = section.pageNumberStart;
    if (!continued && section.printPageParity && nextNumber % 2 !== (section.printPageParity === "odd" ? 1 : 0)) nextNumber++;
    const fullWidth = page.width - page.left - page.right;
    const frame = section.printInset;
    const textWidth = fullWidth - (frame?.left ?? 0) - (frame?.right ?? 0);
    const columns = section.printColumns;
    let width = columns?.width ?? textWidth;
    const reflow = columns?.tracks?.some(track => track.width !== width);
    const narrow = reflow ? Math.min(...columns!.tracks!.map(t => t.width)) : width;
    if (!Number.isFinite(width) || !Number.isFinite(page.height - page.top - page.bottom) || width < 16 || page.height - page.top - page.bottom < 16 || page.width > 10000 || page.height > 10000) throw new Error("原稿纸张尺寸或页边距无效。");
    const variants = new Map<string, { header: MeasuredPart; footer: MeasuredPart; bodyTop: number; height: number }>();
    const firstEven = section.printEvenFirst && nextNumber % 2 === 0 ? section.printEvenFirst : undefined;
    for (const variant of ["default", ...(section.titlePage ? ["first"] : []), ...(section.evenAndOddHeaders ? ["even"] : [])]) {
      const headerBlocks = variant === "first" ? firstEven?.header ?? section.firstHeader ?? empty : variant === "even" ? section.evenHeader ?? empty : section.header;
      const footerBlocks = variant === "first" ? firstEven?.footer ?? section.firstFooter ?? empty : variant === "even" ? section.evenFooter ?? empty : section.footer;
      const header = await measurePart(headerBlocks, fullWidth, page.height, section.paperArt?.theme);
      const footer = await measurePart(footerBlocks, fullWidth, page.height, section.paperArt?.theme);
      // Negative Word margins are fixed even when the header/footer overlaps.
      // Print masters reserve the text rectangle independently of the
      // running tables, even if those extend beyond the paper.
      const bodyTop = page.fixedTop || section.printRunningGap ? page.top : Math.max(page.top, header.html ? (page.header ?? 16) + header.height : page.top);
      const bodyBottom = page.fixedBottom || section.printRunningGap ? page.bottom : Math.max(page.bottom, footer.html ? (page.footer ?? 16) + footer.height : page.bottom);
      const height = page.height - bodyTop - bodyBottom - (frame?.top ?? 0) - (frame?.bottom ?? 0);
      if (!Number.isFinite(height) || height < 16) throw new Error("页眉页脚占用的空间过大，无法排版正文。");
      variants.set(variant, { header, footer, bodyTop: bodyTop + (frame?.top ?? 0), height });
    }
    // An empty section-end paragraph must not push its invisible paragraph mark
    // onto another page when the next section already starts a new page. Preserve
    // ordinary blank paragraphs, drawings and explicit page breaks.
    const last = section.blocks.at(-1);
    const emptySectionEnd = last?.kind === "paragraph" && last.sectionBreakAfter && !last.marker
      && !last.drawings?.length && !last.pageBreakBefore && !last.pageBreakAfter
      && last.inlines.every(i => i.kind === "text" && !i.text.length);
    const sourceBlocks = emptySectionEnd ? section.blocks.slice(0, -1) : section.blocks;
    const minHeight = Math.min(...[...variants.values()].map(v => v.height));
    const indexes = reflow ? new Map(sourceBlocks.map((block, i) => [block.id, i])) : undefined;
    // Equal columns share one measured flow. For unequal widths, remeasure
    // a bounded window starting at the first unprinted block or line.
    const renderBody = async (start?: ColumnStart, length = sourceBlocks.length) => {
      const first = start?.index ?? 0, next = first + length;
      const portion = reflow ? sourceBlocks.slice(first, next) : sourceBlocks;
      const flow = document.createElement("div"); flow.className = "chalk-word-body"; flow.style.width = `${width}px`;
      const footnotes = model.format === "wsd" && portion.some(b => b.kind === "paragraph" && b.noteId)
        ? await prepareFootnotes(portion, width, minHeight, rows => runningBlocks(rows, minHeight, section.paperArt?.theme),
          mountFlow, printedText, warnings) : undefined;
      const original = footnotes?.blocks ?? portion;
      const paperTheme = section.paperArt?.theme ?? section.paragraphTheme;
      const projected = paperTheme ? printBlocks(original, width, page.height - page.top - page.bottom,
        { localOnly: !section.paperArt, columns: !!columns, inset: !!frame, margins: columns ? undefined : page })
        : model.format === "wsd" ? original.filter(b => !b.printHidden) : original;
      const bodyBlocks = reflow ? constrainTables(projected, narrow) : projected;
      const tail = bodyBlocks.at(-1), nextSection = model.sections[sectionIndex + 1];
      // The plain paragraph that terminates a table before a next-page section
      // can hang at the page bottom; splitting its invisible strut would create a
      // spurious blank page. Keep deliberate blank lines, spacing and decoration.
      const hangingTail = !reflow && emptySectionEnd && nextSection && nextSection.breakType !== "continuous"
        && bodyBlocks.at(-2)?.kind === "table" && tail?.kind === "paragraph" && !tail.marker && !tail.drawings?.length
        && !tail.pageBreakBefore && !tail.pageBreakAfter && tail.heading === undefined
        && tail.inlines.every(i => i.kind === "text" && i.text.length === 0)
        && !tail.style.keepLines && !tail.style.keepNext && !tail.style.before && !tail.style.after && !tail.style.beforeLines && !tail.style.afterLines
        && (tail.style.lineRule === undefined || tail.style.lineRule === "auto") && (tail.style.lineHeight ?? 1) <= 1
        && (tail.markStyle?.size ?? tail.textStyle.size ?? 16) <= (tail.textStyle.size ?? 16)
        && !tail.markStyle?.background && !tail.textStyle.background && !Object.values(tail.style.borders ?? {}).some(b => b?.style !== "none") ? tail : undefined;
      const pageNumbers = bodyNumbers ? new Map<HTMLElement, BodyPageNumber>() : undefined;
      // Keep a single projection and iterator so adjacent paragraphs, hidden
      // content and figures retain their original neighbours across batches.
      const sheets = !!section.fullPageImages;
      const incremental = options.onProgress && model.format === "wsd" && !reflow && !footnotes
        && bodyBlocks.length > previewBatchEnd(bodyBlocks, 0, sheets);
      const nodes = wordBlockNodes(bodyBlocks, urls, minHeight, signal,
        section.paperArt?.theme, model.printTypography, pageNumbers, true);
      const blockMap = new Map(bodyBlocks.map(b => [b.id, b]));
      const drawings: MeasuredDrawing[] = [];
      const wrapped = section.paperArt ? createCanvasFlow(flow, width, minHeight) : undefined;
      // A clamped picture can reflow paragraphs on either side of its
      // anchor. Cache rows relative to their paragraph across remeasurement.
      const rowCache = wrapped ? new WeakMap<HTMLElement, { top: number; bottom: number; inkBottom: number; rows: LineBand[] }>() : undefined;
      let rendered = 0, discarded = 0;

      const extend = async (boxes?: (LineBand & { el: HTMLElement })[], y = 0) => {
        if (boxes) {
          const count = discardPrinted(flow, boxes, y, wrapped);
          if (count) {
            discarded += count;
            for (let i = drawings.length - 1; i >= 0; i--) {
              if (drawings[i].top < y - .5 && !flow.contains(drawings[i].owner)) drawings.splice(i, 1);
            }
            if (pageNumbers) for (const el of pageNumbers.keys()) if (!flow.contains(el)) pageNumbers.delete(el);
          }
        }
        const first = rendered;
        const end = incremental ? previewBatchEnd(bodyBlocks, first, sheets) : bodyBlocks.length;
        // Size inline math, pictures and tabs in isolation. Joining the rows
        // before these steps would force relayout of all prior formulas.
        const batch = first ? document.createElement("div") : flow;
        if (first) {
          batch.className = flow.className;
          Object.assign(batch.style, { width: flow.style.width, position: "absolute", left: "0", top: "0" });
        }
        while (rendered < end) {
          const item = nodes.next();
          if (item.done) throw new Error("原稿正文未能完整排版。");
          const node = item.value;
          if (!node) { await checkpoint(); continue; }
          const block = bodyBlocks[rendered];
          // Keep shielded content in the measurement tree through pagination.
          // Never copy its text or media into a printed page or search result.
          if (block.printSpaceOnly) node.dataset.wordSpaceOnly = "true";
          if (section.fullPageImages && node.childElementCount === 1 && node.firstElementChild?.tagName === "IMG") {
            // A complete sheet has no paragraph baseline or extra line height.
            Object.assign((node.firstElementChild as HTMLImageElement).style, {
              display: "block", width: "100%", height: page.height + "px"
            });
          }
          if (!section.paperArt && paperTheme && block.kind === "paragraph" &&
              (block.print?.decoration || block.print?.box?.color || block.print?.box?.fill)) {
            stylePrintNode(node, block, paperTheme, urls, model.printTypography);
          }
          const current = !rendered && start?.tail || node;
          if (!rendered && start) {
            current.style.marginTop = start.gap + "px";
            delete current.dataset.breakBefore;
          }
          batch.append(current);
          if (++rendered % (incremental ? 12 : 32) === 0) await checkpoint();
        }
        await mountFlow(batch, page.grid, first > 0);
        if (section.paperArt) spaceFractions(batch, incremental ? bodyBlocks.slice(first, end) : bodyBlocks, model.printTypography);
        for (const field of batch.querySelectorAll<HTMLElement>("[data-word-section-page-count]")) field.dataset.wordSectionIndex = String(sectionIndex);
        if (section.pageNumberFormat) for (const field of batch.querySelectorAll<HTMLElement>("[data-word-page-number]:not([data-word-number-format])")) field.dataset.wordNumberFormat = section.pageNumberFormat;
        if (incremental) await checkpoint();
        if (first) {
          flow.append(...Array.from(batch.children));
          batch.remove();
        }
        if (wrapped) {
          const live = incremental ? bodyBlocks.slice(discarded, end) : bodyBlocks;
          wrapped.append(live, first - discarded);
          if (!start && !incremental && original[0]?.kind === "paragraph" && original[0].pageBreakBefore) {
            const variant = section.titlePage ? "first" : section.evenAndOddHeaders && nextNumber % 2 === 0 ? "even" : "default";
            fitSectionStart(flow, bodyBlocks, variants.get(variant)!.height);
          }
          clearQuestionFigures(flow, live, first - discarded);
        }
        await checkpoint();
        for (const drawing of takeDrawings(flow)) drawings.push(drawing);
        if (incremental) await checkpoint();
        return first - discarded;
      };
      await extend();
      return { flow, pageNumbers, footnotes, bodyBlocks, blockMap, hangingTail, drawings, wrapped, rowCache, next, extend,
        get more() { return rendered < bodyBlocks.length; } };
    };
    const measureBody = async (view: Awaited<ReturnType<typeof renderBody>>, changed?: { first: number; end: number }) => {
      const { flow, footnotes, blockMap, hangingTail, drawings, wrapped, rowCache } = view;
      const top = flow.getBoundingClientRect().top;
      const boxes = Array.from(flow.children).map(el => { const rect = el.getBoundingClientRect(); return { el: el as HTMLElement, top: rect.top - top, bottom: rect.bottom - top, inkBottom: rect.bottom - top }; });
      let end = Math.max(flow.getBoundingClientRect().height, ...boxes.map(b => b.bottom), 1);
      const hangingTailTop = hangingTail ? boxes.find(b => b.el.dataset.wordBlock === hangingTail.id)?.top : undefined;
      const bands: { top: number; bottom: number }[] = [];
      const exclusions = wrapped?.exclusions(top, bands);
      const printBoxes = section.paperArt ? new Map(boxes.map(b => [b.el, b])) : undefined;
      const paragraphBands = new Map<HTMLElement, LineBand[]>();
      const recordBand = (element: HTMLElement | null, rect: LineBand, paragraph?: HTMLElement | null) => {
        let first = rect.top, last = rect.bottom;
        for (let clip = element?.closest<HTMLElement>(".chalk-word-cell-frame"); clip; clip = clip.parentElement?.closest<HTMLElement>(".chalk-word-cell-frame")) {
          const box = clip.getBoundingClientRect(); first = Math.max(first, box.top); last = Math.min(last, box.bottom);
        }
        const owner = paragraph && printBoxes?.get(paragraph);
        if (owner) {
          first = Math.max(first, top + owner.top);
          last = Math.min(last, top + owner.bottom);
        }
        if (last <= first) return;
        const band = { top: first - top, bottom: last - top };
        if (!owner) bands.push(band);
        if (paragraph) {
          if (!paragraphBands.has(paragraph)) paragraphBands.set(paragraph, []);
          paragraphBands.get(paragraph)!.push(band);
        }
      };
      let measured = 0;
      const measureInk = async (root: HTMLElement) => {
        if (model.format === "wsd") measureReservedCells(root, recordBand);
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (++measured % 64 === 0) await checkpoint();
          if (n.parentElement?.closest(printBoxes ? ".chalk-word-image-placeholder, math" : ".chalk-word-image-placeholder")) continue;
          range.selectNodeContents(n);
          const p = n.parentElement?.closest<HTMLElement>("p[data-word-block]");
          for (const rect of range.getClientRects()) if (rect.height > 0) recordBand(n.parentElement, rect, p);
        }
        for (const el of root.querySelectorAll<HTMLElement>("img, math, .chalk-word-image-placeholder")) {
          const owner = printBoxes && el.closest<HTMLElement>("p[data-word-block]");
          recordBand(el, el.getBoundingClientRect(), owner);
        }
      };
      if (!changed) await measureInk(flow);
      if (printBoxes) for (const [index, box] of boxes.entries()) {
        const { el } = box;
        const saved = changed && (index < changed.first || index >= changed.end) ? rowCache?.get(el) : undefined;
        if (saved && saved.bottom - saved.top === box.bottom - box.top) {
          const dy = box.top - saved.top;
          box.inkBottom = saved.inkBottom + dy;
          const rows = dy ? saved.rows.map(row => ({ top: row.top + dy, bottom: row.bottom + dy })) : saved.rows;
          paragraphBands.set(el, rows);
          for (const row of rows) bands.push(row);
          continue;
        }
        if (changed) await measureInk(el);
        if (el.tagName !== "P") continue;
        const pitch = parseFloat(el.style.lineHeight) || parseFloat(el.dataset.wordLinePixels ?? "");
        const ink = paragraphBands.get(el) ?? [];
        if (ink.length) box.inkBottom = ink.reduce((end, band) => Math.max(end, band.bottom), box.top);
        const rows = printedRows(box, ink, pitch);
        rowCache?.set(el, { top: box.top, bottom: box.bottom, inkBottom: box.inkBottom, rows });
        paragraphBands.set(el, rows);
        for (const row of rows) bands.push(row);
      }
      if (model.format === "wsd") paintRowRules(flow);
      const floatingBands: LineBand[] = [];
      // A following illustration can slide up within the column. Fixed
      // illustrations need room for their entire height beside the text.
      if (section.paperArt) for (const drawing of drawings) {
        const { anchor, owner } = drawing;
        if (anchor.y.relative !== "paragraph" || (anchor.y.offset < 0 && !anchor.overlay && !anchor.canvasAfter)) continue;
        const figure = wrapped?.find(owner, anchor.order);
        const link = printBoxes?.get(owner);
        if (link) drawing.top = link.top + (wrapped?.lineOffset(owner, anchor.order) ?? 0);
        if (figure?.placed !== undefined) {
          drawing.top = figure.placed;
          anchor.y.offset = 0;
          end = Math.max(end, drawing.top + anchor.height);
          continue;
        }
        const bottom = drawing.top + anchor.y.offset + anchor.height * (figure || anchor.overlay ? .5 : 1);
        end = Math.max(end, bottom);
        if (!figure && !anchor.overlay) floatingBands.push({ top: drawing.top, bottom });
      }
      const tableRows = measureTableRows(flow, top, bands);
      const tables = measureWordTables(flow, top, bands, message => warnings.add(message));
      if (tables.length) await checkpoint();
      const tableFragments = await measureTableFragments(flow, top, paragraphBands, { allowNested: model.format === "wsd", checkpoint });
      if (tableFragments.size) await checkpoint();
      const tableCellPageCut = createTableCellPageCut(tableFragments);
      const bandWindow = createWordBandWindow(bands.sort((a, b) => a.top - b.top));
      const boxWindow = createWordBandWindow(boxes);
      const floatingWindow = createWordBandWindow(floatingBands.sort((a, b) => a.top - b.top));
      const legacyGridBoxes = boxes.filter(box => box.el.dataset.wordLegacyGrid);
      const breaks = boxes.flatMap(b => [
        ...(b.el.dataset.breakBefore ? [b.top] : []), ...(b.el.dataset.breakAfter ? [b.bottom] : [])
      ]).sort((a, b) => a - b);
      const columnBreaks = new Set(columns ? boxes.filter(b => b.el.dataset.breakBefore === "column").map(b => b.top) : []);
      const blankBreaks = new Map<number, { count: number; gap: number; trailing: number }>();
      if (section.paperArt) for (const [index, box] of boxes.entries()) {
        if (!index || !box.el.dataset.breakBefore) continue;
        const block = blockMap.get(box.el.dataset.wordBlock!);
        // A table's bottom clearance may extend past the last printable
        // line. At a forced break that clearance alone cannot fill a page.
        if (block?.kind !== "paragraph" || !block.print?.blankLines) {
          const previous = blockMap.get(boxes[index - 1].el.dataset.wordBlock!);
          const after = previous?.kind === "table" && previous.printSpacing?.after;
          if (after) {
            const trailing = Math.min(after, box.top - boxes[index - 1].bottom);
            if (trailing > 0) blankBreaks.set(box.top, { count: 0, gap: 0, trailing });
          }
          continue;
        }
        const gap = Math.min(box.top - boxes[index - 1].bottom, block.print.blankHeight ?? 0);
        if (gap > 0) blankBreaks.set(box.top, { count: block.print.blankLines, gap, trailing: Math.min(gap, block.print.blankTrailing ?? 0) });
      }
      const paragraphBoxes: ParagraphBox[] = boxes.map(b => {
        const block = blockMap.get(b.el.dataset.wordBlock!);
        return { top: b.top, bottom: b.bottom, lines: paragraphLines(paragraphBands.get(b.el) ?? []),
          ...(block?.kind === "paragraph" ? block.style : {}), breakBefore: !!b.el.dataset.breakBefore };
      });
      // The whole-question flag applies once at the head, including
      // linked tables and omitting anchors removed from the print flow.
      if (model.format === "wsd") {
        let head = 0;
        for (let i = 1; i < boxes.length; i++) {
          const block = blockMap.get(boxes[i].el.dataset.wordBlock!);
          const join = block?.kind === "paragraph" ? block.print?.keepPrevious : block?.printSpacing?.keepPrevious;
          if (!join || paragraphBoxes[i].breakBefore || boxes[i - 1].el.dataset.breakAfter) head = i;
          else paragraphBoxes[head].questionBottom = boxes[i].bottom;
        }
      }
      const notes = footnotes?.references(flow, top);
      // A paragraph or a table can span several columns or sheets. Locate
      // the actual field after wrapping, not the start of its parent block.
      const fields = view.pageNumbers && Array.from(view.pageNumbers, ([el, field]) => {
        const box = el.getBoundingClientRect();
        return { field, y: (box.top + box.bottom) / 2 - top };
      }).sort((a, b) => a.y - b.y);
      return { fields, nextField: 0, notes, columnBreaks, boxes, end, hangingTailTop, bands, floatingBands, tableRows, tables, tableFragments, tableCellPageCut,
        bandWindow, boxWindow, floatingWindow, legacyGridBoxes, breaks, blankBreaks, paragraphBoxes, exclusions };
    };
    const beginColumn = async (start?: ColumnStart) => {
      const maxHeight = Math.max(...[...variants.values()].map(v => v.height));
      let length = reflow ? Math.max(32, Math.ceil(maxHeight / 12)) : sourceBlocks.length;
      for (;;) {
        const view = await renderBody(start, length);
        const body = await measureBody(view);
        if (view.next >= sourceBlocks.length || body.end - (start?.consumed ?? 0) > maxHeight * 1.5) return { view, body };
        length *= 2;
      }
    };
    let { view, body } = await beginColumn();
    const carried: MeasuredDrawing[] = [];
    let y = 0, sectionPage = continued ? 1 : 0, column = 0;
    // When columns start below a full-width region, sibling columns
    // share its baseline. Their own heights can differ.
    let topOfColumns = 0;
    const previous = pages.at(-1);
    const samePage = previous && (continued || (["width", "height", "left", "right", "top", "bottom"] as const).every(key => Math.abs(previous.page[key] - page[key]) < .1));
    const firstBlock = continued ? section.blocks.find(b => !b.printHidden) : view.bodyBlocks[0];
    let continuation = (continued || !columns) && section.breakType === "continuous" && previous && samePage && !previous.endsWithBreak
      && section.pageNumberStart === undefined && previous.bodyHeight !== undefined && previous.bodyHeight - previous.contentHeight > cellSpacing + .5
      && !(firstBlock?.kind === "paragraph" && firstBlock.pageBreakBefore) ? previous : undefined;
    if (section.breakType === "continuous" && previous && !samePage) warnings.add("连续分节的纸张或页边距不同，暂从新页显示");
    const maxHeight = Math.max(...[...variants.values()].map(v => v.height));
    while (view.more || y < body.end - .5 || (y === 0 && !body.boxes.length)) {
      // Measure past the next cut before committing it. Balanced columns
      // also need to know whether the last sheet can fit all remaining text.
      const lookahead = maxHeight * (columns?.balance ? columns.count - column : 1);
      if (view.more && (body.boxes.at(-1)?.top ?? 0) <= y + lookahead + .5) {
        const first = await view.extend(body.boxes, y);
        body = await measureBody(view, view.wrapped ? { first, end: Infinity } : undefined);
        continue;
      }
      const { blockMap, wrapped, drawings } = view;
      const { boxes, end, hangingTailTop, bands, floatingBands, tableRows, tables, tableFragments, tableCellPageCut,
        bandWindow, boxWindow, floatingWindow, legacyGridBoxes, breaks, blankBreaks, paragraphBoxes, exclusions } = body;
      signal.throwIfAborted();
      if (!continuation && !column && pages.length >= 2000) throw new Error("预览页数超过 2000 页，暂时无法打开。");
      const number = column || (continued && continuation) ? nextNumber - 1 : nextNumber;
      const even = number % 2 === 0;
      const paper = section.paperArt, pair = section.printPair;
      const leaf = pair ? { ...page, ...leafBounds(pair, number) }
        : even && paper?.mirror ? reverseMargins(page, paper.mirrorVertical) : page;
      const variant = variants.get(section.titlePage && sectionPage === 0 ? "first" : section.evenAndOddHeaders && even ? "even" : "default")!;
      const { header, footer } = variant;
      const bounds = section.printRunningGap ? runningMargins(leaf, section.printRunningGap, header.height, footer.height) : leaf;
      let inset = 0;
      if (section.paperArt && !columns && !continuation && y > 0) {
        const start = boxWindow(y + .5, y + .51);
        for (let index = start.first; index < start.end; index++) {
          const { top, bottom, el } = boxes[index];
          if (bottom <= y + .5 || top > y + .5) continue;
          inset = Math.min(variant.height - 1, continuationInset(blockMap.get(el.dataset.wordBlock!), frame?.top));
          break;
        }
      }
      const bodyTop = variant.bodyTop + inset + (bounds.top - page.top), height = variant.height - inset;
      const boundarySpace = continuation && continued ? -cellSpacing : continuation ? Math.min(continuation.trailingSpace ?? 0, Math.max(0, boxes[0]?.top ?? 0)) : 0;
      const prefix = column ? topOfColumns : (continuation?.contentHeight ?? 0) - boundarySpace;
      const shared = column && prefix ? pages.at(-1) : continuation;
      const capacity = shared?.bodyHeight ?? height;
      const repeated = repeatedTableHeader(tables, y, capacity - prefix);
      if (!repeated && tables.some(t => y >= t.headerEnd - .5 && y < t.bottom - .5 && t.headerHeight >= capacity - prefix - 1)) warnings.add("表头高度超出可用空间时暂不重复表头");
      const repeatHeight = repeated?.headerHeight ?? 0;
      const nextBreak = breaks.find(b => b > y + .5);
      const space = capacity - prefix - repeatHeight;
      const room = columns?.balance && !view.more && view.next >= sourceBlocks.length && !body.columnBreaks.size &&
          !nextBreak && !body.notes && !tables.length && !drawings.length
        ? balancedHeight(columns, column, y, end, space, bands) : space;
      const available = body.notes ? noteLimit(body.notes, y, y + room, nextBreak) - y : room;
      const pageStart = y - prefix;
      const headerPlaced = placeDrawings(header.drawings, bounds, 0, bounds.header ?? 16);
      const footerPlaced = placeDrawings(footer.drawings, bounds, 0, bounds.height - (bounds.footer ?? 16) - footer.height);
      const rows = nextBreak !== undefined && blankBreaks.get(nextBreak);
      const limit = y + available + (rows ? rows.trailing : 0);
      const forced = nextBreak !== undefined && nextBreak <= limit + .5 ? nextBreak : undefined;
      const blank = forced === undefined && rows && nextBreak !== undefined
        ? blankRowCut(y, y + available, nextBreak, rows.count, rows.gap) : undefined;
      let cut = blank ?? forced ?? Math.min(end, y + available);
      if (frame && !body.notes && blank === undefined && forced === undefined && cut < end) {
        const at = boxWindow(cut, cut);
        for (let index = at.first; index < at.end; index++) {
          const { el, top, bottom, inkBottom } = boxes[index];
          if (inkBottom > cut + .5 || top >= cut || bottom <= cut || bottom > (nextBreak ?? Infinity)) continue;
          const block = blockMap.get(el.dataset.wordBlock!);
          if (block?.kind !== "paragraph" || !block.print) continue;
          const { choices, box, joinBelow } = block.print;
          const gap = block.optionStarts && choices?.gapBelow && (!box || joinBelow) ? choices.verticalGap ?? 0 : 0;
          // The lower half of the normal leading belongs to the row.
          // Only a fixed interval's surplus, or expressly borrowed
          // leading, is available when fitting the last printed row.
          const leading = (block.print.spacing ?? 0) & 0x100 ? 0 : block.print.leading ?? 0;
          const size = block.textStyle.size ?? defaultTextSize;
          const decoration = block.heading && block.print.decoration;
          let extra = trailingSpace(size, block.style.linePixels ?? 0, leading, block.textStyle.font);
          if (decoration) {
            // A tall strip sets the line's height itself. Its artwork
            // must fit, even when the paragraph borrows its leading.
            const pad = parseFloat(el.style.paddingBottom) || 0;
            extra = decoration.height > size + leading ? pad : Math.min(pad, extra);
          }
          if (box && !joinBelow) extra = 0;
          if (bottom - cut <= Math.max(gap, extra) + .02) cut = bottom;
        }
      }
      if (forced === undefined && cut < end) {
        if (floatingBands.length) cut = safePageCut(pageStart, cut, floatingBands, floatingWindow);
        const nextBlock = legacyGridBoxes.find(b => b.top < cut && b.bottom > cut && b.top > pageStart + 0.5 && b.bottom - b.top <= capacity);
        if (nextBlock) cut = nextBlock.top;
        for (let pass = 0; pass <= tableRows.length + paragraphBoxes.length; pass++) {
          const previousCut = cut;
          // Physical EE pitches often miss a boundary by a fraction of
          // a pixel. Do not split ink across adjacent page fragments.
          cut = safePageCut(pageStart, cut, bands, bandWindow, section.paperArt ? .02 : .5);
          cut = paragraphPageCut(pageStart, cut, capacity - repeatHeight, paragraphBoxes, boxWindow);
          cut = tableCellPageCut(pageStart, cut, capacity - repeatHeight);
          cut = tableRowPageCut(pageStart, cut, capacity - repeatHeight, tableRows);
          if (cut === previousCut) break;
        }
      }
      const changed = wrapped?.fit(boxes, y, cut, y + available);
      if (changed) {
        body = await measureBody(view, changed);
        continue;
      }
      if (continuation && cut <= y + .5) { continuation = undefined; continue; }
      const content = document.createElement("div");
      if (repeated?.headerHtml) {
        const head = document.createElement("div"); head.className = "chalk-word-fragment chalk-word-repeated-header";
        head.style.top = `${prefix}px`; head.style.height = `${repeatHeight}px`; head.style.width = "100%"; head.style.overflow = "visible clip";
        head.innerHTML = repeated.headerHtml; content.append(head);
      }
      const { first, end: lastBox } = boxWindow(y + .25, cut - .25);
      const writing = section.paperArt && forced === undefined && blank === undefined && cut < end - .5
        ? answerOffsets(boxes, blockMap, first, lastBox, y, cut, y + available) : undefined;
      const crossing = reflow && boxes[lastBox - 1];
      const split = crossing ? splitParagraph(crossing, cut) : undefined;
      const placed: WordPageBlock[] = [];
      for (let index = first; index < lastBox; index++) {
        const box = boxes[index]!;
        if (box.el.dataset.wordSpaceOnly || !(box.bottom > y + .25 && box.top < cut - .25)) continue;
        const shift = prefix + repeatHeight + (writing?.offsets.get(box.el) ?? 0);
        const visible = box === crossing && split ? split.head : box.el;
        if (box.el.dataset.wordBlock) placed.push({ id: box.el.dataset.wordBlock, top: shift + Math.max(box.top, y) - y, bottom: shift + Math.min(box.bottom, cut) - y,
          ...box.top >= y - .25 ? { text: printedText(visible) } : {} });
        const block = blockMap.get(box.el.dataset.wordBlock!);
        if (box.el.tagName === "TABLE") {
          if (section.paperArt && block?.kind === "table" && block.printFrame) {
            paintTableFrame(content, block, section.paperArt.theme, box, y, cut, shift);
          }
          content.append(tablePageFragment(box.el, box.top, box.bottom, y, cut, shift, tableFragments.get(box.el)));
        } else {
          const wrapper = document.createElement("div"); wrapper.className = "chalk-word-fragment"; wrapper.style.top = `${shift + box.top - y}px`; wrapper.style.width = "100%";
          const clone = visible.cloneNode(true) as HTMLElement;
          const exclusion = exclusions?.get(box.el);
          if (exclusion) clone.prepend(...exclusion.map(el => el.cloneNode(true)));
          clone.style.marginTop = "0"; clone.style.marginBottom = "0"; wrapper.append(clone); content.append(wrapper);
        }
        if (block?.kind === "paragraph" && (block.heading || block.printPageName) &&
            !box.el.dataset.wordContinuation && box.top >= y - 0.5) {
          const label = block.printPageName ?? paragraphText({ ...block, inlines: printedAnswers(block.inlines) });
          outline.push({ id: block.id, label, level: block.heading || 1,
            target: { page: continuation || column ? pages.length : pages.length + 1 } });
        }
      }
      const offset = (frame?.left ?? 0) + (columns ? columnTrack(columns, column).left : 0);
      const within = columns || frame?.left || frame?.right ? { ...bounds, left: bounds.left + offset, right: bounds.right + fullWidth - width - offset } : bounds;
      const localDrawings = carried.splice(0).map(d => ({ ...d, top: y }));
      for (const drawing of drawings) {
        if (drawing.top < y - .5 || drawing.top >= cut - .25 || drawing.owner.closest("[data-word-space-only]")) continue;
        const { anchor } = drawing;
        const shift = writing?.offsets.get(drawing.owner) ?? 0;
        if (paper && anchor.overlay && anchor.y.relative === "paragraph" && anchor.y.offset >= 0 &&
            anchor.x.offset < width && anchor.x.offset + anchor.width > 0) {
          // An overlay can follow the text to a different
          // column without carrying its anchor paragraph along.
          const requested = drawing.top + shift + anchor.y.offset;
          const top = canvasTop(requested, anchor.height, y, y + available);
          const offset = top === undefined ? Math.max(0, requested - y - available) : top - y;
          const target = top === undefined && cut < end - .5 ? carried : localDrawings;
          target.push({ ...drawing, top: y, anchor: { ...anchor, y: { ...anchor.y, offset } } });
        } else localDrawings.push(shift ? { ...drawing, top: drawing.top + shift } : drawing);
      }
      const floating = placeDrawings(localDrawings, within, y, (shared?.bodyTop ?? bodyTop) + prefix + repeatHeight);
      const textHeight = repeatHeight + cut - y + (writing?.extra ?? 0);
      const hasNotes = body.notes && placeNotes(body.notes, y, cut, capacity, content, prefix + textHeight, placed);
      const contentHeight = hasNotes ? capacity - prefix : textHeight;
      if (!column) topOfColumns = prefix;
      if (prefix && (columns || frame?.left || frame?.right)) content.style.clipPath = `inset(${prefix}px 0 0)`;
      const html = columns || frame?.left || frame?.right
        ? columnFragment(content, columns ?? { count: 1, width, gap: 0 }, column, prefix + contentHeight, frame?.left)
        : content.innerHTML;
      if (column) {
        const sheet = pages.at(-1)!;
        sheet.html += html;
        sheet.blocks!.push(...placed);
        sheet.drawings += floating.drawings;
        sheet.background += floating.background;
        sheet.contentHeight = Math.max(sheet.contentHeight, prefix + contentHeight);
        sheet.endsWithBreak = forced !== undefined;
      } else if (continuation) {
        continuation.html += html;
        continuation.blocks = [...continuation.blocks ?? [], ...placed];
        continuation.drawings = (continuation.drawings ?? "") + floating.drawings;
        continuation.background = (continuation.background ?? "") + floating.background;
        continuation.contentHeight = prefix + contentHeight;
        continuation.trailingSpace = cut >= end - .5 ? Math.max(0, end - (boxes.at(-1)?.bottom ?? end)) : 0;
        continuation.sectionIndices = [...new Set([...(continuation.sectionIndices ?? [continuation.sectionIndex!]), sectionIndex])];
        continuation.endsWithBreak = forced !== undefined;
        continuation = undefined;
      } else {
        const verso = pair ? !!((number - 1) & 2) : even;
        const art = paper ? paperBackground(paper, urls, verso, number, sectionPage === 0) : "";
        const backdrop = (pair ? leafArtwork(pair, bounds, urls, number) : art) +
          (columns && !section.printColumnRanges ? columnBackground(columns, bounds.left + (frame?.left ?? 0), bodyTop, height) : "");
        pages.push({ page: bounds, bodyTop, bodyHeight: height, html, blocks: placed, header: header.html, footer: footer.html, sectionIndex, number: nextNumber++, numberFormat: section.pageNumberFormat,
          restartsNumbering: sectionPage === 0 && section.pageNumberStart !== undefined,
          drawings: headerPlaced.drawings + footerPlaced.drawings + floating.drawings + placeFolio(footer.folio, bounds),
          ...(pair && { sheetBackground: art,
            sheetFill: pair.fills && paperBackground(pair.fills, urls, verso, number, sectionPage === 0) }),
          background: backdrop + headerPlaced.background + footerPlaced.background + floating.background, contentHeight, endsWithBreak: forced !== undefined,
          trailingSpace: cut >= end - .5 ? Math.max(0, end - (boxes.at(-1)?.bottom ?? end)) : 0 });
      }
      if (columns && section.printColumnRanges &&
          (column + 1 === columns.count || forced !== undefined && !body.columnBreaks.has(forced) ||
           cut >= end - .5 && view.next >= sourceBlocks.length)) {
        const sheet = pages.at(-1)!;
        sheet.background += columnBackground(columns, bounds.left + (frame?.left ?? 0),
          (sheet.bodyTop ?? bodyTop) + prefix, sheet.contentHeight - prefix);
      }
      if (bodyNumbers && body.fields) {
        while (body.nextField < body.fields.length && body.fields[body.nextField]!.y < cut) {
          const entry = body.fields[body.nextField++]!;
          if (entry.y < y) continue;
          const index = pages.length - 1;
          const values = bodyNumbers.get(index) ?? [];
          values.push(entry.field);
          bodyNumbers.set(index, values);
        }
      }
      column = columns && (forced === undefined || body.columnBreaks.has(forced)) ? (column + 1) % columns.count : 0;
      if (!column) sectionPage++;
      if (cut <= y) throw new Error("原稿分页未能完成。");
      y = cut;
      if (section.paperArt && forced === undefined) {
        const next = boxes[lastBox];
        const block = next && blockMap.get(next.el.dataset.wordBlock!);
        if (next && block?.kind === "paragraph" && block.print && !block.pageBreakBefore) {
          y = answerAreaCut(pageStart, cut, next.top, block.print);
        }
      }
      // A full page can be read immediately once more body text is known
      // to follow. Hold back open columns, paired leaves and section ends.
      const complete = model.format === "wsd" && !column && !pair && !reflow && y < end - .5
        && (hangingTailTop === undefined || y < hangingTailTop - .5);
      await publish(complete ? pages.length : pages.length - 1);
      await checkpoint();
      if ((!view.more && y >= end - .5 && view.next >= sourceBlocks.length) || hangingTailTop !== undefined && y >= hangingTailTop - .5) break;
      if (columns && indexes) {
        const start = columnStart(boxes, indexes, view.next, lastBox, y, split);
        if (start.index >= sourceBlocks.length) break;
        width = columnTrack(columns, column).width;
        ({ view, body } = await beginColumn(start));
        y = start.consumed;
      }
    }
    host.replaceChildren();
    const next = model.sections[sectionIndex + 1];
    if (lastRange && next && (next.breakType !== "continuous" || next.pageNumberStart !== undefined || pages.at(-1)?.endsWithBreak)) await publish(pages.length);
  }
  // NUMPAGES must use the completed layout, rather than the last value cached by Word.
  resolvePageFields(pages, false, bodyNumbers && ((index, number, last) => {
    for (const field of bodyNumbers.get(index) ?? []) {
      const value = pageNumberValue(field.reference, number, last);
      options.onBodyPageNumber?.(field, formatWordNumber(value, field.format ?? pages[index]!.numberFormat));
    }
  }));
  return pairPages({ pages, outline, warnings: [...warnings] }, model.sections);
}
