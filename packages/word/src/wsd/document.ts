import { rowRule } from "./rowRules";
import { pictures } from "./pictures";
import { defaultPage, paragraph, type TextStyle, type WordCanvasAnchor, type WordDocument, type WordInline, type WordParagraph, type WordBlock, type WordPrintMathRun } from "../model";
import { WsdAssets } from "./assets";
import { checkWsdSize, WsdAssetLimitError } from "./limits";
import { characterStyles, paperSettings, printColor, printTypography } from "./styles";
import { readFootnote } from "./notes";
import { Numbering } from "./numbering";
import { boundMaster, decorateSections, formSections, sectionMasters, textSections } from "./paper";
import { mainTableInset, pageArtwork, pageRecords, readPageRecord, readPaperDirectory, type PageRecord } from "./pageRecords";
import { readPaperGroups } from "./legacyPages";
import { hasDocumentEnd, hasLegacyPrintRecord, readPageList } from "./pageList";
import { StyleReader } from "./styleReader";
import { slideLayout } from "./slides";
import { lineWriter } from "./runs";
import { findParagraphStyles, readPageFills, readStyleSheet, type Style } from "./styleSheet";
import { ChoiceFields, choiceStyle, detachOptions, printVisibility, QuestionLayout, setVisibility } from "./choices";
import { readColumns } from "./columns";
import { canvasTable, compactCell, dataTableEnd, finishTableText, framedTableEnd, isTableAnchor, positionTable, readTable, setCellTabs, type TableTextPart } from "./table";
import { Binary, bookmarkEnd, frameEnd, isCanvas, nextDrawing, readBoxHeader, readCanvasAnchor, readLine } from "./binary";
import { answerPitch, answerSpaces, applyParagraphIndent, blankPitch, defaultTextSize, paperScale, paragraphLength, paragraphMetrics, printTabs, questionBefore, type AnswerSpace } from "./metrics";
import { draw, drawingTheme, masterLayers, type DrawingStyles, type PictureCache, type Thumbnail } from "./drawing";
import { appendEquation, readEquation } from "./formula";

const invalid = "这份 EE 文档的格式暂不支持或文件不完整。可以在 EE 中导出为 PDF 后再转换。";

function sectionStarts(data: Binary, pages: boolean, from = 20) {
  const starts: number[] = [];
  for (let p = from; p < data.byteLength - 32; p++) {
    if (data.firstSlides && pages) {
      if (data.word(p) === 0x2020 && data.word(p + 2) !== 0xffff && data.byte(p + 14) === 5 &&
          !(data.byte(p + 15) & ~16) && data.int(p + 16) > 0 && data.int(p + 16) <= 5000 &&
          data.byte(p + 20) >= 8 && data.byte(p + 20) <= 15 && data.byte(p + 21) >= 0x30 && data.byte(p + 21) <= 0x3a) starts.push(p);
    } else if (pages) {
      if (data.word(p - 4) === 0x2011 && data.word(p - 2) >= 1 && data.word(p - 2) <= 64 && isCanvas(data, p)) starts.push(p);
    } else if (data.word(p) === 0x380) {
      const cells = data.int(p + 2), columns = data.word(p + 6), rows = data.word(p + 8);
      if (cells > 0 && cells <= 10000 && columns > 0 && columns <= 100 && rows > 0 && cells <= columns * rows
        && (columns === 1 ? cells === rows && data.word(p + 10) === 0 : data.word(p + 10) === 16)) starts.push(p);
    }
    if (starts.length > 5000) throw new RangeError();
  }
  return starts;
}

function separatePrintedOptions(inlines: WordInline[], mathRuns: WordPrintMathRun[]) {
  const text = inlines.map(item => item.kind === "text" ? item.text : "\ufffc").join("");
  const opening = text.match(/^\s*([A-G])[.．、]\s/);
  if (!opening) return;
  const next = String.fromCharCode(opening[1].charCodeAt(0) + 1);
  const match = new RegExp("[\\u3400-\\u9fff]" + next + "[.．、]\\s").exec(text);
  if (!match) return;
  let offset = match.index + 1;
  for (const [index, item] of inlines.entries()) {
    if (item.kind === "text" && offset <= item.text.length) {
      item.text = item.text.slice(0, offset) + "　" + item.text.slice(offset);
      for (const run of mathRuns) if (run.inline === index) {
        if (run.start >= offset) run.start++;
        if (run.end > offset) run.end++;
      }
      return;
    }
    offset -= item.kind === "text" ? item.text.length : 1;
  }
}

type Directory = ReturnType<typeof readStyleSheet>;

/** A complete directory provides both the first page offset and the
 * exact number of pages. The document kind alone does not specify the
 * type of each item in the list. */
function pageSequence(data: Binary, directory: Directory) {
  if (data.legacyPages) {
    if (!directory?.images) throw new RangeError();
    return readPaperGroups(data, directory.after, directory.images, directory.legacyPaper);
  }
  if (!directory?.paperDirectory || !directory.images) return;
  const { sheetStyles: { palettes, fonts, inks, backgrounds }, images, fills, paperDirectory } = directory;
  const library = readPaperDirectory(data, paperDirectory, images, fills ?? new Map(), palettes,
    { theme: "#185ca8", inks, backgrounds, fonts, paragraphs: directory.table, rowRules: directory.details?.rowRules, boxes: directory.boxes, dimensions: directory.dimensions, palette: palettes.get(0) ?? [] });
  if (!library) return;
  try {
    const list = readPageList(data, library.end, paperDirectory.flags, directory.markers, directory.table);
    return { ...list, library, group: undefined };
  } catch { return; }
}

function readDocument(data: Binary): WordDocument {
  const directory = readStyleSheet(data);
  const sequence = pageSequence(data, directory);
  if (sequence?.group) return readContent(data, directory, sequence);
  if (data.extendedPictures) {
    // This layout requires positive identification of all dictionaries.
    // Scanning for picture signatures would infer the wrong resource IDs.
    if (!sequence || !directory?.images) throw new RangeError();
    return readContent(data, directory, sequence);
  }
  if (sequence) {
    try { return readContent(data, directory, sequence); }
    catch (error) {
      // Retrying the same artwork at another record boundary cannot
      // recover memory and can incorrectly drop parts of a valid page.
      if (error instanceof WsdAssetLimitError) throw error;
    }
  }
  // Two layouts share this version tag. The older writer omitted the
  // answer space directory and the extra byte on marked paragraphs.
  // Require an entire page chain and print record before accepting it.
  if (data.int(8) === 0x01070614) {
    const bytes = Uint8Array.from(data.bytes(0, data.byteLength));
    bytes[8] = 0x13;
    const previous = new Binary(bytes), sheet = readStyleSheet(previous);
    const pages = pageSequence(previous, sheet);
    if (pages) {
      try { return readContent(previous, sheet, pages); }
      catch (error) { if (error instanceof WsdAssetLimitError) throw error; }
    }
  }
  if (data.byte(11) === 1 && !hasLegacyPrintRecord(data)) throw new RangeError();
  const recovered = readContent(data, directory);
  if (sequence) recovered.warnings.push("部分 EE 页面记录无法连续读取，请核对页序和内容。");
  return recovered;
}

function readContent(data: Binary, directory: Directory, sequence?: ReturnType<typeof pageSequence>): WordDocument {
  let pages = !sequence && (data.firstSlides || (data.int(12) & 0x300) === 0x200);
  let starts = sequence ? [] : sectionStarts(data, pages, directory?.after);
  if (!sequence && !starts.length && !data.firstSlides) {
    pages = !pages;
    starts = sectionStarts(data, pages, directory?.after);
  }
  if (!sequence && !starts.length) throw new RangeError();
  const first = sequence?.start ?? starts[0];
  const legacy = !sequence && data.firstSlides ? slideLayout(data, starts, sectionStarts(data, false, directory?.after)) : undefined;
  const { table, cells, details, boundary: fontBoundary } = pages ? { table: new Map<number, Style>() }
    : directory ?? findParagraphStyles(data, first);
  const pool = { end: 0 };
  const images = directory?.images ?? pictures(data, first, pool);
  let fills = directory?.fills;
  if (!fills && pool.end && data.int(pool.end - 4) === -1) {
    // Before the style mask, the brush list directly followed the image pool.
    try { fills = readPageFills(new StyleReader(data, pool.end, first)); } catch { /* No complete brush list. */ }
  }
  const theme = drawingTheme(data, first);
  const sheetStyles = directory?.sheetStyles ?? characterStyles(data, fontBoundary || first);
  const { runs, fonts: faces, palettes } = sheetStyles;
  const styled = !!fontBoundary && (!!directory || data.byte(8) >= 0x32);
  const fonts = styled ? runs : new Map<number, TextStyle>();
  const exam = sequence ? sequence.exam : !pages ? choiceStyle(data, first) : undefined;
  const getString = (sequence?.library && sequence.getString) ?? directory?.getString;
  const tableFormat = styled ? { cells, paragraphs: table, runs: fonts, math: sheetStyles.math } : undefined;
  const warnings = new Set<string>();
  const typography = directory?.typography ?? printTypography(data);
  const defaults: DrawingStyles = { warnings, typography, getString, getAutoText: directory?.getAutoText, theme, fonts: faces, tableFormat, math: styled ? sheetStyles.math : undefined,
    symbolFaces: sheetStyles.symbolFaces, latinFaces: styled ? sheetStyles.latinFaces : undefined, inks: sheetStyles.inks,
    backgrounds: sheetStyles.backgrounds, tabs: sheetStyles.tabs, tabStops: details?.tabs, rowRules: details?.rowRules, paragraphs: table, exam, hidden: sequence?.hidden, boxes: directory?.boxes, dimensions: directory?.dimensions,
    palette: palettes.get(0) ?? (palettes.size === 1 ? palettes.values().next().value : undefined) ?? [] };
  const brushes = fills ?? new Map();
  const library = sequence?.library;
  const paper = legacy || sequence?.group ? [] : library?.papers ?? paperSettings(data, directory?.after ?? 20, first);
  const hasMasters = (!!sequence || !!paper.length) && !pages;
  const baseStyles = { colors: defaults, paragraphs: table, cells, runs: fonts, math: sheetStyles.math };
  const records: PageRecord[] | undefined = sequence ? [] :
    pageRecords(data, paper, starts, pages, palettes, baseStyles, images, brushes);
  const masters = sequence ? [] : hasMasters ? sectionMasters(data, paper, starts, palettes, defaults, directory?.after, records) : undefined;
  let graphic = pages;
  let drawingStyles = defaults;
  let drawingPage = masters?.[0]?.page;
  const centered = new Set([...table].flatMap(([key, style]) => style.align === "center" ? [key] : []));
  const thumbnails: { drawing: NonNullable<ReturnType<typeof draw>>; page: PageRecord["page"]; name?: string }[] = [];
  // A slide inside a navigation diagram also has its own paper and
  // palette. An inline slide remains an illustration in the text flow.
  const slide = sequence?.library && data.firstSlides ? (start: number, end: number): Thumbnail => {
    const reader = new StyleReader(data, start, end);
    const child = readPageRecord(reader, 0, sequence.library.entries, baseStyles, images, brushes);
    if (!child.graphic) throw new RangeError();
    if (child.canvasPage) {
      const { drawing, end } = child.canvasPage;
      if (graphic) thumbnails.push({ page: child.page, drawing, name: child.identity?.name });
      return { resume: end, asset: drawing.asset };
    }
    const artwork = pageArtwork(child, child.primary, { start: child.body, end, count: child.layers });
    const master = { page: child.page, number: child.firstNumber || 1, last: child.firstNumber || 1, centered };
    const cursor = { end: 0 };
    const drawing = draw(data, child.body, end, images, child.styles, { master, artwork, cursor, keepFrame: true });
    if (!drawing || drawing.incomplete || cursor.end <= child.start) throw new RangeError();
    if (graphic) thumbnails.push({ page: child.page, drawing, name: child.identity?.name });
    return { resume: cursor.end, asset: drawing.asset };
  } : undefined;
  const dimensions = { width: data.word(data.byteLength - 48) * 40, height: data.word(data.byteLength - 46) * 40 };
  const backgrounds = pages && !records && !data.firstSlides ? masterLayers(data, starts[0], directory?.after) : [];
  const sheet = pages && !backgrounds.length && data.int(data.byteLength - 56) === 0x240014 && dimensions.width >= 4000 && dimensions.height >= 4000 ? dimensions : undefined;
  const frame = sheet && paper.find(m =>
    Math.abs(m.page.width - sheet.width * paperScale) < 1 && Math.abs(m.page.height - sheet.height * paperScale) < 1);
  const canvasSize = sheet && frame ? { ...sheet, left: frame.page.left / paperScale, top: frame.page.top / paperScale } : sheet;
  const blocks: WordBlock[] = [], store = new WsdAssets(), assets = store.items;
  const numbering = new Numbering();
  let noteNumber = 0;
  let guide = false, topic = false;
  let slideNumber = 0, previousType = 0;
  let pendingChoice: { mark: Extract<WordInline, { kind: "text" }>; answer: string } | undefined;
  const flushChoice = (hasAnswer = false) => {
    if (!pendingChoice) return;
    const { mark, answer } = pendingChoice;
    pendingChoice = undefined;
    // The editable answer has a separate role. In print the mark
    // stays in the original field, including its visibility and any
    // following punctuation. Never add a second answer line to the page.
    if (!mark.printChoice) return;
    const blank = "（　　）";
    mark.text = blank + mark.text.slice(mark.printChoice.length);
    mark.printChoice.length = blank.length;
    if (hasAnswer) return;
    add({ ...paragraph(""), styleId: "ee-answer", marker: "【答案】", markerStyle: { bold: true }, printHidden: true,
      inlines: [{ kind: "text", text: answer, style: {} }] });
  };
  const add = (block: WordBlock) => {
    if (blocks.length >= 50_000) throw new RangeError();
    // A chapter break replaces the preceding paragraph gap. Otherwise the
    // gap alone can spill onto a blank page before the next chapter.
    const previous = blocks.at(-1);
    if (block.kind === "paragraph" && block.pageBreakBefore && previous?.kind === "paragraph") previous.style.after = 0;
    block.id = "ee-" + (blocks.length + 1);
    blocks.push(block);
  };
  const pictureCache: PictureCache = new WeakMap();
  const embedded = (start: number, limit: number, stream: "inline" | "floating") => {
    if (!isCanvas(data, start)) return;
    try {
      const art = draw(data, start, limit, images, drawingStyles, { stream, slide, pictureCache });
      if (art && !art.incomplete) return { end: art.end, origin: art.origin, contour: art.contour, inlines: () => addDrawing(art) };
    } catch { /* Fall back to bounded records for unsupported drawing families. */ }
  };
  const figure = (start: number, end: number, thumbnails?: Map<number, Thumbnail>): WordInline[] => {
    return addDrawing(draw(data, start, end, images, drawingStyles, { sheet: canvasSize, thumbnails }));
  };
  const addDrawing = (drawing: ReturnType<typeof draw>): WordInline[] => {
    const result: WordInline[] = [];
    if (!graphic && drawing?.glyph && !drawing.incomplete) {
      const { baseline, paperWidth, paperHeight, glyphStyle } = drawing;
      const printGlyph = baseline !== undefined && baseline < 0 ? {
        width: paperWidth, height: paperHeight, descent: (-baseline - 1) * paperScale, style: glyphStyle
      } : undefined;
      return [{ kind: "text", text: drawing.glyph, style: {}, printGlyph }];
    }
    if (drawing) {
      const { asset, paperWidth, paperHeight } = drawing;
      // Embedded canvases and separate illustrations use the same paper
      // coordinates. Only thumbnails and legacy slides use the raster size.
      const scale = drawingPage ? Math.min(1, drawingPage.width / paperWidth,
        (drawingPage.height - drawingPage.top - drawingPage.bottom) / paperHeight) : 1;
      const width = drawingPage ? paperWidth * scale : drawing.width;
      const height = drawingPage ? paperHeight * scale : drawing.height;
      const frameInset = drawingPage && drawing.frameInset ? drawing.frameInset * scale : undefined;
      const index = store.add(asset);
      // Only cache accepted renderings, using the document's shared bytes.
      if (drawing.picture) {
        const { bitmap, frame } = drawing.picture;
        let frames = pictureCache.get(bitmap);
        if (!frames) pictureCache.set(bitmap, frames = new Map());
        frames.set(frame, assets[index]);
      }
      result.push({ kind: "image", asset: index, width, height, frameInset,
        printBaseline: drawing.baseline, alt: graphic ? "EE 图形页" : "EE 插图" });
    }
    if (!drawing || drawing.incomplete) {
      warnings.add("部分 EE 图形无法完整显示，请核对标记处。");
      result.push({ kind: "text", text: "[待核对]（图形" + (drawing ? "可能不完整" : "未显示") + "）", style: {} });
    }
    return result;
  };

  if (legacy) {
    const thumbnails = new Map<number, Thumbnail>();
    for (const item of legacy.items) {
      if ("text" in item) {
        add({ ...paragraph(""), styleId: "ee-prose", inlines: [{ kind: "text", text: item.text, style: {} }] });
        continue;
      }
      const inlines = figure(item.start, item.end);
      const image = inlines.find(inline => inline.kind === "image");
      if (item.frame && item.resume && image) thumbnails.set(item.frame, { resume: item.resume, asset: assets[image.asset] });
      add({ ...paragraph(""), inlines, styleId: "ee-page", style: { align: "center" }, pageBreakBefore: blocks.length > 0 });
    }
    if (legacy.overview) {
      const inlines = figure(legacy.overview.start, legacy.overview.end, thumbnails);
      blocks.unshift({ ...paragraph("ee-overview"), inlines, styleId: "ee-page", style: { align: "center" } });
      const first = blocks[1];
      if (first?.kind === "paragraph") first.pageBreakBefore = true;
    }
  }
  const sections = legacy ? [] : starts;
  const offsets: number[] = [];
  const spaces = hasMasters && fontBoundary ? directory?.spaces ?? answerSpaces(data, sheetStyles.questionEnd || fontBoundary) : undefined;
  let nextPage = first;
  const count = sequence?.count ?? sections.length;
  for (let index = 0; sequence?.group ? sequence.group.hasNext() : index < count; index++) {
    if (sequence && masters && records) {
      const reader = new StyleReader(data, nextPage, data.byteLength - 8);
      const record = sequence.group ? sequence.group.next(nextPage, { ...baseStyles, embedded }, figure)
        : readPageRecord(reader, index, sequence.library.entries, { ...baseStyles, embedded }, images, brushes, figure);
      sections.push(record.body);
      records.push(record);
      masters.push(boundMaster(data, record));
    }
    const start = sections[index];
    graphic = records?.[index]?.graphic ?? pages;
    drawingStyles = masters?.[index]?.styles ?? defaults;
    drawingPage = graphic ? undefined : masters?.[index]?.page;
    const tableStyles = { colors: drawingStyles, embedded, ...tableFormat };
    const limit = sequence?.group?.limit ?? records?.[index + 1]?.start ?? sections[index + 1] ?? data.byteLength - 8;
    const before = blocks.length;
    offsets.push(before);
    const master = masters?.[index];
    let blankLines = 0, blankHeight = 0, blankLeading = 0, blankTrailing = 0;
    let space: AnswerSpace | undefined, answerHeight = 0, answerMinimum = 0, answerLocked = false, writtenHeight = 0;
    let answerExpand = false, answerWritten = 0;
    if (graphic) {
      const block = paragraph("");
      const record = records?.[index], body = { start, end: limit, count: record?.layers };
      if (record?.canvasPage) {
        thumbnails.length = 0;
        block.inlines = addDrawing(record.canvasPage.drawing);
        nextPage = record.canvasPage.end;
      } else if (record) {
        const paper = (index === 0 && record.cover || index % 2 && record.facing) || record.primary;
        const artwork = pageArtwork(record, paper, body);
        const number = record.firstNumber || index + 1;
        const master = { page: record.page, number, last: number + Math.max(0, count - index - 1), centered };
        const cursor = { end: 0 };
        thumbnails.length = 0;
        block.inlines = addDrawing(draw(data, start, limit, images, record.styles, { artwork, master, cursor, slide, keepFrame: true }));
        nextPage = cursor.end;
        if (sequence && index + 1 < count && nextPage <= record.start) throw new RangeError();
        block.style.after = 0;
      } else {
        const background = backgrounds.find(layer => data.word(layer.start - 4) === data.word(start - 16));
        const artwork = background ? { layers: [background, body], fills: [] } : undefined;
        block.inlines = addDrawing(draw(data, start, limit, images, drawingStyles, { sheet: canvasSize, artwork }));
      }
      block.styleId = "ee-page";
      if (record?.identity?.name) block.printPageName = record.identity.name;
      block.style.align = "center"; block.pageBreakBefore = index > 0;
      add(block);
      if (master && thumbnails.length) {
        master.slides = thumbnails.map(({ drawing, page, name }) => {
          const { width, height } = page;
          return { blocks: [{ ...paragraph("ee-slide-" + ++slideNumber), styleId: "ee-page", printPageName: name, inlines: addDrawing(drawing), style: { after: 0 } }],
            page: { width, height, left: 0, right: 0, top: 0, bottom: 0 }, header: [], footer: [], fullPageImages: true };
        });
      }
      continue;
    }
    // The document body is a grid. Single-column cells carry consecutive text
    // streams, multi-column forms use the same spans as an embedded table.
    if (data.word(start + 6) > 1) {
      const grid = readTable(data, start, "ee-" + (blocks.length + 1), figure, limit, tableStyles);
      nextPage = grid.geometryEnd;
      add(grid.table);
      continue;
    }
    let cell = start + 10, emptyFrame = true;
    const regions: { start: number; at: number; columns?: PageRecord["columns"] }[] = [];
    const blankCells = new Map<number, number>();
    for (let part = 0; part < data.int(start + 2); part++) {
      const frameStart = blocks.length, startingBlanks = blankLines;
      let pendingBookmarks: string[] | undefined;
      let explicitAnalysis = false;
      const questionLayout = new QuestionLayout(data.int(8));
      let previousAfter = 0;
      const { count, start: firstLine } = readBoxHeader(data, cell);
      if (count <= 0 || count > 50_000) throw new RangeError();
      let p = firstLine;
      for (let row = 0; row < count; row++) {
        const rowStart = blocks.length;
        const fontKey = data.word(p);
        const printFont = hasMasters ? drawingStyles.fonts.get(fontKey) : undefined;
        const line = readLine(data, p);
        if (/[^\x04]/.test(line.text)) emptyFrame = false;
        const run = p + 6 + line.text.length * 2;
        p = line.end;
        const block = paragraph(""), floating: WordInline[] = [];
        if (pendingBookmarks) { block.bookmarks = pendingBookmarks; pendingBookmarks = undefined; }
        const tableParts: TableTextPart[] = [];
        const anchoredTables: { grid: ReturnType<typeof readTable>; first: boolean }[] = [];
        let framedTable: ReturnType<typeof readTable>["table"] | undefined;
        const anchors: WordCanvasAnchor[] = [];
        const marks = new ChoiceFields();
        const { starts: optionStarts, fields } = marks;
        const notes: ReturnType<typeof paragraph>[] = [];
        const mathRuns: WordPrintMathRun[] = [];
        const math = styled && hasMasters ? sheetStyles.math : undefined;
        const choices: { index: number; answer: string }[] = [];
        const tabKeys = hasMasters && line.text.includes("\t") ? new Set<number>() : undefined;
        const { text, writeRun, tabs, split } = lineWriter(data, run, block.inlines, fonts, math, mathRuns,
          styled ? drawingStyles : undefined, tabKeys);
        // Each line ends with the paragraph style, spacing and an optional question reference.
        // Only search for a boundary when skipping a drawing or an unknown inline record.
        const boundary = (from: number, afterGrid = false) => {
          for (let q = from; q + 13 <= limit && q - from <= (afterGrid ? 65536 : 8 * 1024 * 1024); q++) {
            if (data.word(q) === 0x3908 && data.word(q + 6) === 0xffff && [0xa004, 0xa008].includes(data.word(q + 8))) {
              const end = frameEnd(data, q + 10, Math.min(from + 8 * 1024 * 1024, limit));
              if (end) { q = end - 1; continue; }
            }
            const spacing = data.word(q + 2);
            const fixedSpacing = spacing === 0 && data.word(q + 4) > 0x8000 && table.has(data.word(q));
            if (afterGrid ? data.word(q - 2) !== 0xffff : spacing !== 50 && !fixedSpacing && !(data.byte(8) === 0x2e && !data.word(q) && !spacing && !data.word(q + 4))) continue;
            if (data.word(q + 4) > 65000 || data.word(q) > 4096) continue;
            if (data.trailerLength === 10 && data.word(q + 6) !== 0xffff) continue;
            if (data.trailerLength === 11 && data.int(q + 6) !== 0 && data.int(q + 6) !== 0x8000) continue;
            if ((data.trailerLength & 1) && data.byte(q + data.trailerLength - 1) > 7) continue;
            if (table.size > 1 && !table.has(data.word(q))) continue;
            let next: number;
            try { next = data.paragraphEnd(q); } catch { continue; }
            if (next + 2 > limit) continue;
            if (row + 1 === count) {
              if (data.word(next) === 0xffff) return q;
            } else if (next + 6 <= limit && data.word(next) <= 4096) {
              try {
                const line = readLine(data, next);
                if (line.end + 10 > limit) continue;
                if (!line.text && (!spacing && !fixedSpacing || data.word(line.end) > 4096 || data.word(line.end + 2) > 1000)) continue;
                return q;
              } catch { /* Still inside the object. */ }
            }
          }
          throw new RangeError();
        };
        const chunks = line.text.split(/([\x04-\x08])/);
        let tabsInTrailer = false, drawingTrailer: number | undefined;
        let skipped = false;
        const resumesAt = (q: number, following: boolean) => {
          if (q + 6 > limit) return false;
          if (following) return data.word(q) >= 0x10 && data.word(q) <= 0xc0;
          if (q + data.trailerLength + 2 > limit || data.word(q) > 4096 ||
              table.size > 1 && !table.has(data.word(q))) return false;
          try {
            const next = data.paragraphEnd(q);
            if (next + 2 > limit) return false;
            return row + 1 === count ? data.word(next) === 0xffff : readLine(data, next).end < limit;
          } catch { return false; }
        };
        for (let i = 0; i < chunks.length; i++) {
          if (i % 2 === 0) {
            writeRun(chunks[i], tabsInTrailer ? undefined : p);
            if (!tabsInTrailer) p += data.controlBytes(chunks[i]);
            continue;
          }
          if (skipped) { text("[待核对]"); continue; }
          const type = data.word(p);
          if (chunks[i] === "\x04") {
            p = bookmarkEnd(data, p, block, getString);
          } else if (chunks[i] === "\x07") {
            const note = readFootnote(data, p, limit, ++noteNumber, tableStyles);
            block.inlines.push(note.ref);
            notes.push(...note.rows);
            p = note.end;
          } else if (chunks[i] === "\x06") {
            if (block.inlines.length > (tableParts.at(-1)?.inlines ?? 0)) {
              const target = paragraph("");
              add(target);
              tableParts.push({ target, inlines: block.inlines.length, runs: mathRuns.length, fields: fields.length, tabs: tabs.length });
              split();
            }
            const grid = readTable(data, p, "ee-" + (blocks.length + 1), figure, limit, tableStyles);
            add(grid.table);
            const next = dataTableEnd(data, grid.geometryEnd);
            if (resumesAt(next + data.controlBytes(chunks[i + 1]), i + 2 < chunks.length)) {
              anchoredTables.push({ grid, first: i === 1 && !chunks[0] });
              p = next;
            } else if (i + 2 === chunks.length) {
              p = boundary(grid.end, true);
              tabsInTrailer = true;
            } else {
              p = grid.end;
              while (p + 10 < limit && p - grid.end < 65536 && (data.word(p - 2) !== 0xffff || !isTableAnchor(data.word(p)))) p++;
              if (p + 10 >= limit || data.word(p - 2) !== 0xffff || !isTableAnchor(data.word(p))) throw new RangeError();
            }
          } else if (type === 0x27) {
            marks.option(data, p, block, text, !chunks[i - 1]);
            p += 6;
          } else if (type === 0x40 || type === 0x81) {
            const canvas = p + (type === 0x40 ? 6 : 10);
            if (!isCanvas(data, canvas)) throw new RangeError();
            const frame = type === 0x40 && line.text === "\x08" && canvasTable(data, canvas, limit);
            if (frame) {
              const grid = readTable(data, frame.at, "ee-" + (blocks.length + 1), figure, limit, tableStyles);
              const table = grid.table;
              // Cell widths in a frame are relative to its drawing rectangle.
              if (table.width && frame.width > 0 && frame.width <= 1800) {
                const scale = frame.width / table.width;
                table.widths = table.widths.map(w => w * scale);
                table.width = frame.width;
              }
              const next = framedTableEnd(data, canvas, grid.geometryEnd, limit);
              p = next !== undefined && resumesAt(next, false) ? next : boundary(grid.end);
              add(table);
              framedTable = table;
              tabsInTrailer = true;
              continue;
            }
            const following = (chunks.length - i - 2) / 2;
            const parsed = embedded(canvas, limit, type === 0x40 ? "inline" : "floating");
            const direct = parsed && resumesAt(parsed.end + data.controlBytes(chunks[i + 1]), following > 0) ? parsed : undefined;
            if (direct) {
              p = direct.end;
              tabsInTrailer = false;
            } else {
              const trailer: number = drawingTrailer ??= boundary(canvas + 32);
              let adjacent = following > 0 && chunks[i + 2] !== "\x06" ? nextDrawing(data, canvas + 32, trailer) : undefined;
              if (chunks[i + 2] === "\x06") {
                for (let q = canvas + 32; q + 16 < trailer; q++) {
                  if (!isTableAnchor(data.word(q))) continue;
                  const cells = data.int(q + 2), columns = data.word(q + 6), rows = data.word(q + 8);
                  if (cells > 0 && cells <= columns * rows && columns * rows <= 10_000 && columns <= 100
                    && data.int(q + 12) > 0 && data.int(q + 12) <= 100) {
                    adjacent = q;
                    break;
                  }
                }
              }
              // An option marker is stored before each illustration, including
              // those after the first one on the same line.
              p = adjacent && data.word(adjacent - 6) === 0x27 && data.word(adjacent - 2) === 0x8000
                ? adjacent - 6 : adjacent ? adjacent - data.controlBytes(chunks[i + 1]) : trailer;
              tabsInTrailer = !adjacent;
              // A floating drawing ends in a transform. Subsequent scripts and fractions
              // still belong to the text. Accept a suffix only if it consumes every object.
              if (!adjacent && following > 0 && following <= 512) {
                let attempts = 0;
                for (let candidate = trailer - 6; candidate >= canvas + 32 && attempts < 512; candidate--) {
                  const record = data.word(candidate);
                  if (record < 0x10 || record > 0x30) continue;
                  attempts++;
                  try {
                    let q = candidate;
                    for (let n = 0; n < following; n++) {
                      q = data.word(q) === 0x27 && !data.word(q + 4) ? q + 6 : readEquation(data, q).end;
                      q += data.controlBytes(chunks[i + 3 + n * 2]);
                    }
                    if (q === trailer) {
                      p = candidate - data.controlBytes(chunks[i + 1]);
                      tabsInTrailer = false;
                      break;
                    }
                  } catch { /* Still inside the drawing. */ }
                }
              }
            }
            let placement: WordCanvasAnchor | undefined;
            if (type === 0x81 && hasMasters) {
              placement = { ...readCanvasAnchor(data, canvas), origin: direct?.origin, contour: direct?.contour, ownLine: line.text === "\x05" };
            }
            const result = direct ? direct.inlines() : figure(canvas, p);
            if (result.length === 1 && result[0].kind === "text" && !result[0].printGlyph && Array.from(result[0].text).length === 1) text(result[0].text);
            else if (type === 0x81) {
              if (placement && result.length === 1 && result[0].kind === "image") {
                // A canvas can be attached in the middle of a text run.
                // Keep the boundary even if the next run has the same font.
                if (block.inlines.length && (placement.horizontal & 8)) {
                  placement.afterInlines = block.inlines.length;
                  split();
                }
                anchors.push(placement);
              }
              floating.push(...result);
            } else block.inlines.push(...result);
          } else {
            try {
              const eq = readEquation(data, p, 0, drawingStyles, block);
              if (type === 0x26) marks.field(data, p, block.inlines.length, drawingStyles);
              if (eq.choice) choices.push({ index: block.inlines.length, answer: eq.choice });
              appendEquation(block.inlines, eq, mathRuns);
              p = eq.end;
            } catch {
              text("[待核对]（对象未显示）");
              warnings.add("有 EE 公式或对象未能读取，请核对标记处。");
              skipped = true; p = boundary(p); tabsInTrailer = true;
            }
          }
        }
        const { end, question, header: localHeader } = data.paragraphTrailer(p);
        const flow = questionLayout.next(table.get(data.paragraphStyle(p)), exam?.questionGap ?? 0, !!optionStarts.length);
        const { style } = flow;
        const size = printFont?.size ?? defaultTextSize, leading = data.signedWord(p + 2);
        const metrics = hasMasters ? paragraphMetrics(size, data.paragraphPitch(p), style?.indents, leading, style?.align) : undefined;
        const visibility = hasMasters ? printVisibility(flow.feature, sequence?.hidden, exam) : "show";
        if (visibility !== "show") {
          setVisibility(block, visibility);
          // A table is emitted before the paragraph trailer supplies its role.
          for (let j = rowStart; j < blocks.length; j++) setVisibility(blocks[j], visibility);
        }
        // The paragraph trailer also supplies the role of an embedded
        // table. It may be the only material before the first subquestion.
        const ownerRole = (style?.type ?? 0) & 15;
        // A table in the middle of one answer does not start another
        // answer. Wait for the owning paragraph's role before closing it.
        if (blocks.length > rowStart && previousType !== ownerRole) previousType = 0;
        if (ownerRole >= 8 && ownerRole <= 10) {
          for (let j = rowStart; j < blocks.length; j++) {
            blocks[j].exerciseRole = ownerRole === 8 ? "ee-continuation" : ownerRole === 9 ? "ee-answer" : "ee-analysis";
          }
        }
        const headerKey = (localHeader ?? style?.header) || (flow.header === undefined ? undefined : sequence?.headers.get(flow.header));
        const header = headerKey ? directory?.markers.get(headerKey) : undefined;
        const caption = header && header.prefix + header.suffix;
        // Keep the author's distance separate from the minimum gap
        // inserted between questions for print.
        const paragraphBefore = metrics?.before;
        if (metrics && !block.printHidden) {
          if (flow.before && !style?.pageBreak) metrics.before = questionBefore(flow.before, metrics.before, previousAfter);
          previousAfter = metrics.after ?? 0;
        }
        if (metrics && style?.pagination) {
          if (style.pagination & 1) metrics.widowControl = true;
          if (style.pagination & 2) metrics.keepLines = true;
          if (style.pagination & 4) metrics.keepNext = true;
        }
        const box = style?.frame && details?.frames.get(style.frame);
        const frame = style?.frame && details?.frames.has(style.frame) && !box ? undefined : style?.frame;
        const framed = hasMasters && !!box;
        let outline: NonNullable<WordParagraph["print"]>["box"];
        if (box) {
          const { fill, ink, ...pen } = box;
          outline = { ...pen, color: ink === undefined ? undefined : printColor(ink, drawingStyles),
            fill: fill === undefined ? undefined : printColor(fill, drawingStyles) };
        }
        const tableFrame = framed && metrics && outline
          ? { box: outline, frame, left: metrics.left, right: metrics.right } : undefined;
        for (const { grid, first } of anchoredTables) {
          if (tableFrame) grid.table.printFrame = { ...tableFrame, blankLines: first ? blankLines : 0 };
          positionTable(data, grid.table, grid.geometryEnd, { metrics, first, style });
          if (metrics && tableParts.length) {
            grid.table.printSpacing = {
              before: data.word(grid.geometryEnd + 15) * paperScale,
              after: data.word(grid.geometryEnd + 19) * paperScale
            };
          }
        }
        if (metrics && style?.tabs !== undefined && line.text.includes("\t")) metrics.tabStops = details?.tabs.get(style.tabs);
        p = end;
        if (p > limit) throw new RangeError();
        if (ownerRole === 8 && style?.series) {
          space = question === undefined ? undefined : spaces?.get(question);
        }
        const plain = line.text.replace(/[\x04-\x08]/g, "").trim();
        // A paragraph containing just a table represents its position.
        // Do not count the anchor as an additional empty writing line.
        const dataGrid = line.text === "\x06" ? anchoredTables[0]?.grid : undefined;
        const tableBlock = framedTable ?? dataGrid?.table;
        if (metrics && tableBlock) {
          if (tableFrame) tableBlock.printFrame = { ...tableFrame, blankLines };
          const half = paragraphLength(size, leading) / 2;
          const top = dataGrid ? data.word(dataGrid.geometryEnd + 15) * paperScale : half;
          const bottom = dataGrid ? data.word(dataGrid.geometryEnd + 19) * paperScale : half;
          tableBlock.printSpacing = {
            keepPrevious: flow.keepPrevious,
            before: Math.min(blankHeight, 40 * (metrics.linePixels ?? size)) + (metrics.before ?? 0) + top,
            after: (metrics.after ?? 0) + bottom,
            pageBreakBefore: blocks.length > before + 1 && !!style?.pageBreak, columnBreakBefore: style?.columnBreak
          };
          if (block.printHidden) continue;
          blankLines = blankHeight = 0;
          writtenHeight = answerHeight = answerMinimum = 0;
          continue;
        }
        // Blank lines in a frame still carry the side borders. A margin
        // on the next paragraph would put this space outside the box.
        // A break on an empty paragraph starts the new column or page
        // with that line. Merging it into a gap loses the break itself.
        // The last empty row of a cell determines its height independently
        // of the tallest neighbouring column. Carrying it to the next cell
        // would count that height a second time.
        const cellEnd = row === count - 1 && part + 1 < data.int(start + 2);
        const breakLine = hasMasters && (style?.pageBreak || cellEnd) && blocks.length > frameStart && !block.printHidden;
        const blankRow = !plain && !caption && !floating.length && !block.inlines.some(node => node.kind !== "text" || node.text.trim());
        if (blankRow && framed && metrics?.linePixels && !block.inlines.length) {
          // Keep the visible side borders, but measure the empty row on
          // the same baseline grid as a blank outside the frame.
          metrics.linePixels = blankPitch(size, metrics.linePixels, paragraphLength(size, leading),
            sheetStyles.baseFaces.get(fontKey) ?? printFont?.font);
        }
        if (blankRow && !framed && !breakLine) {
          // A named blank line still participates in spacing. Its location
          // follows the next printable paragraph of the same text frame.
          pendingBookmarks = block.bookmarks;
          if (block.printHidden) continue;
          blankLines++;
          if (metrics) {
            const previousHeight = blankHeight;
            const spacing = paragraphLength(size, leading);
            if (blankLines === 1) blankLeading = spacing;
            // A minimum baseline interval can be wider than the line
            // box itself. At the bottom edge only the box must fit.
            const face = sheetStyles.baseFaces.get(fontKey) ?? printFont?.font;
            const height = blankPitch(size, metrics.linePixels ?? 0, spacing, face);
            blankTrailing = ownerRole === 11 ? 0 : Math.max(0, height - size - spacing);
            blankHeight += (metrics.before ?? 0) + (metrics.after ?? 0);
            if (ownerRole === 11 && space) {
              // Consecutive blank paragraphs already occupy their own lines.
              // Only the remainder of the requested writing area is extra.
              const pitch = answerPitch(size, metrics.linePixels ?? 0, printFont?.font);
              if (writtenHeight > 0) blankHeight -= answerHeight - (writtenHeight - answerWritten);
              answerWritten = writtenHeight;
              answerExpand = !!space.expand;
              answerHeight = Math.max(pitch, pitch * space.height - writtenHeight);
              answerMinimum = Math.max(pitch, pitch * space.minimum - writtenHeight);
              blankHeight += answerHeight;
              writtenHeight += pitch;
              answerLocked = space.locked;
            } else blankHeight += height;
            if (master?.record && (blocks.length === before || blocks.length === before + 1)) {
              (master.formRows ??= []).push({ height: blankHeight - previousHeight, pageBreak: !!style?.pageBreak, columnBreak: style?.columnBreak });
            }
          }
          continue;
        }
        if (master) master.formRows = undefined;
        if (hasMasters) block.print = { blankLines, blankHeight, blankLeading: blankLines ? blankLeading : undefined,
          ...(blankLines && blankTrailing ? { blankTrailing } : {}),
          tabs: printTabs(tabs),
          ...(tabKeys && tabKeys.size > 1 && {
            tabTextFaces: Array.from(tabKeys, key => sheetStyles.baseFaces.get(key)).filter((name): name is string => !!name)
          }),
          keepPrevious: flow.keepPrevious, questionGap: flow.before || undefined,
          answerHeight, ...(answerHeight ? { answerMinimum, answerLocked, answerExpand, answerWritten } : {}),
          metrics, font: printFont, frame, spacing: style?.spacing, vertical: style?.vertical,
          mathRuns: mathRuns.length ? mathRuns : undefined, leading: paragraphLength(size, leading),
          // A caption can carry its own frame even without a numbered paragraph style.
          role: style?.type ?? 0, illustrated: header?.illustrated || style?.illustrated, edge: style?.edge ?? header?.edge };
        const cap = style?.dropCap && details?.dropCaps.get(style.dropCap);
        if (block.print && cap) {
          const font = cap.font === undefined ? undefined : drawingStyles.fonts.get(cap.font);
          const ink = cap.font === undefined ? undefined : drawingStyles.inks?.get(cap.font);
          block.print.dropCap = { ...cap, font: ink === undefined ? font : { ...font, color: printColor(ink, drawingStyles) } };
        }
        if (block.print && outline) block.print.box = outline;
        const rule = rowRule(drawingStyles, style?.frame);
        if (block.print && rule) block.print.rowRule = rule;
        if (!block.printHidden) {
          blankLines = 0; blankHeight = 0;
          writtenHeight = answerHeight = answerMinimum = 0;
        }
        block.style = metrics ? { lineHeight: (metrics.linePixels ?? size * 1.5) / size, after: metrics.after ?? 0,
          before: paragraphBefore, left: metrics.left, right: metrics.right, indent: metrics.indent } : { lineHeight: 1.55, after: 6 };
        applyParagraphIndent(block.style, style?.spacing, style?.indents?.[0]);
        if (style?.tabs !== undefined) block.style.tabStops = details?.tabs.get(style.tabs);
        block.textStyle = { size: 16 };
        const firstBlock = tableParts.length ? rowStart : blocks.length;
        block.pageBreakBefore = !!firstBlock && (firstBlock === before || !!style?.pageBreak);
        if (style?.columnBreak) block.columnBreakBefore = true;
        let type = style?.type ?? 0;
        if (style?.align) block.style.align = style.align;
        if (block.print && style?.distributed) block.print.distributed = true;
        const { value, label } = numbering.read(type, style?.series ?? 0, style?.numbering);
        // The high nibble stores the indent level, independently of the role.
        if ((type & 15) >= 1 && (type & 15) <= 12) type &= 15;
        const title = type >= 1 && type <= 6;
        if (title) {
          topic = false;
          if (type === 1) guide = /教程|使用手册|操作指南|入门/.test(plain);
        }
        // Illustrated topic badges in a guide introduce sections of prose.
        // Keep native options and explicitly numbered exercises independent.
        if (type === 8 && style?.series) topic = guide && !!style.topic;
        if (topic && type === 8 && style?.series) {
          type = 3;
          block.marker = value + "．";
        } else if (topic && (type === 8 || type === 9 || type === 10)) type = 0;
        if (style?.ordinal && type === 16) type = 6;
        if (style && (type === 0 || type > 12)) block.styleId = "ee-prose";
        if (type === 8) {
          block.styleId = style?.series ? "ee-question" : "ee-continuation";
          // A font change can split the option letter from its punctuation.
          // Locate the printed separator in the combined run, then insert only
          // the missing space, keeping each styled piece intact.
          if (!style?.series && !optionStarts.length) separatePrintedOptions(block.inlines, mathRuns);
        }
        if (type === 9) block.styleId = "ee-answer";
        if (type === 10) block.styleId = "ee-analysis";
        // Some authors use the same paragraph style for answers and
        // explanations. An explicit heading identifies the role of this line.
        if (type === 9 || type === 10 || block.styleId === "ee-continuation") {
          if (/^【(?:参考)?答案】/.test(plain)) block.styleId = "ee-answer";
          if (/^【(?:解析|解答|详解)】/.test(plain)) block.styleId = "ee-analysis";
        }
        if (block.styleId === "ee-analysis") explicitAnalysis ||= /^【(?:解析|解答|详解)】/.test(plain);
        else if (explicitAnalysis && block.styleId === "ee-continuation" && !optionStarts.length) block.styleId = "ee-analysis";
        else explicitAnalysis = false;
        if (type >= 1 && type <= 6) {
          block.heading = type;
          block.textStyle = { size: type === 1 ? 24 : type === 6 ? 16 : 19, bold: true };
          block.style.keepNext = true;
          if (block.print && label) block.print.label = label;
          if (label && !block.marker && !plain.startsWith(label)) {
            block.marker = label;
            if (/[、.．:]$/.test(label)) block.markerFollow = "nothing";
          }
        } else if (type === 8 && style?.series) {
          block.marker = style.example && label ? label : value + "．";
          if (block.print && label) block.print.label = label;
          block.markerStyle = { bold: true };
        } else if (label && !plain.startsWith(label)) {
          block.marker = label;
          block.markerFollow = "nothing";
        } else if (caption && !plain.startsWith(caption)) {
          block.marker = caption;
          block.markerFollow = "nothing";
        } else if (!caption && (type === 10 || type === 9) && previousType !== type && !/^【(?:答案|解析|解答|详解|参考答案|备注)(?:（AI）)?】/.test(plain)) {
          block.marker = type === 10 ? "【解析】" : "【答案】";
          block.markerStyle = { bold: true };
        }
        previousType = type;
        if (block.print && block.marker && style?.numbering) {
          const align = style.numbering.attributes & 3;
          block.print.labelLayout = { align: !align ? "left" : align === 1 ? "center" : "right", gap: style.numbering.gap };
        }
        if (block.print && caption && header && block.marker === caption) {
          const fixed = (header.format === 31 || header.format === 127) && header.attributes & 16
            ? header.start * (header.attributes & 32 ? 4 * paperScale : size / 100) : undefined;
          block.print.caption = { gap: header.gap * size, fixed };
        }
        const markerFont = block.marker === caption && header ? header.font : style?.numbering?.font;
        if (block.print && block.marker && markerFont !== undefined && drawingStyles.fonts.has(markerFont)) {
          block.markerStyle = { bold: false, ...drawingStyles.fonts.get(markerFont) };
        }
        if (block.inlines.length === 1 && block.inlines[0].kind === "image") {
          // Keep isolated illustrations at their author's paragraph
          // indent. The editable layout can center an unstyled picture.
          block.style.align = hasMasters && style ? style.align ?? "left" : "center";
          block.style.keepNext = block.inlines[0].height! < 80;
        }
        if (block.styleId !== "ee-continuation") flushChoice(block.styleId === "ee-answer" &&
          (!!plain.replace(/^【(?:参考)?答案】/, "").trim() || block.inlines.some(i => i.kind !== "text")));
        if (type === 8 && choices.length === 1) {
          const { index, answer } = choices[0];
          const mark = block.inlines[index];
          if (mark?.kind === "text") pendingChoice = { mark, answer };
        }
        if (optionStarts.length >= 2 && !line.text.includes("\x06") &&
            (optionStarts[0] === 0 ? !block.marker : type === 8 && block.print)) {
          block.optionStarts = optionStarts;
        }
        if (block.print) marks.apply(block, drawingStyles, size, style?.columns);
        const optionRow = detachOptions(block);
        const anchor = anchors.length === floating.length ? anchors[0] : undefined;
        // A numbered or labelled row already has an anchor paragraph.
        // Keep its leading and marker together even if its only item is a canvas.
        if (anchor?.ownLine && block.marker) anchor.ownLine = false;
        // An own-line canvas carries this paragraph's frame and pitch.
        // Emitting an empty frame as well would reserve the line twice.
        const tail = tableParts.length ? finishTableText(block, tableParts) : block;
        if (tail && (tail.inlines.length || tail.marker || ((framed || breakLine) && !anchor?.ownLine))) {
          add(tail);
          if (anchor && !anchor.ownLine) anchor.ownerId = tail.id;
        }
        for (const note of notes) {
          setVisibility(note, visibility);
          add(note);
        }
        // The floating drawing is still part of its originating prompt or
        // solution. Keep its role without introducing another question number.
        if (floating.length) add({
          ...paragraph(""), inlines: floating, printHidden: block.printHidden, printSpaceOnly: block.printSpaceOnly,
          ...(anchor ? { print: { blankLines: 0, role: 0,
            ...anchor.ownLine ? block.print : undefined, anchor,
            ...(anchors.length > 1 && { additionalAnchors: anchors.slice(1) }) }, pageBreakBefore: anchor.ownLine && block.pageBreakBefore,
            columnBreakBefore: anchor.ownLine && block.columnBreakBefore } : {}),
          style: { align: "center", after: 6 },
          ...(block.styleId === "ee-prose" ? { styleId: block.styleId } : {}),
          exerciseRole: block.styleId === "ee-question" || block.styleId === "ee-continuation" ? "ee-continuation"
            : block.styleId === "ee-answer" || block.styleId === "ee-analysis" ? block.styleId : undefined
        });
        if (optionRow) add(optionRow);
      }
      if (pendingBookmarks && blocks.length > frameStart) {
        const last = blocks.at(-1)!;
        if (last.kind === "paragraph") last.bookmarks = [...last.bookmarks ?? [], ...pendingBookmarks];
      }
      flushChoice();
      const record = records?.[index];
      let columns: number, expectedGrid = true;
      if (data.singlePaper) {
        const span = compactCell(data, p, 0, part, true);
        if (span.right !== 1 || span.bottom !== part + 1) throw new RangeError();
        columns = span.end + 2;
      } else {
        const grid = data.paragraphBoxEnd(p) + 2;
        if ((data.legacyPages || part + 1 < data.int(start + 2)) &&
            (data.word(grid) || data.word(grid + 2) !== part || data.word(grid + 4) !== 1 || data.word(grid + 6) !== part + 1)) throw new RangeError();
        expectedGrid = data.word(grid + 4) === 1 && data.word(grid + 6) === part + 1;
        columns = grid + 12;
      }
      setCellTabs(blocks, record && expectedGrid && columns < limit ? data.word(columns - 2) : 3000, frameStart);
      let nextCell = columns + 1;
      if (record && expectedGrid && nextCell <= limit) {
        const reader = new StyleReader(data, columns, limit);
        const { width, left, right } = record.page;
        const info = readColumns(reader, width - left - right, drawingStyles);
        nextCell = reader.pos;
        if (blocks.length > frameStart) {
          regions.push({ start: frameStart - before, at: columns, columns: info });
        } else if (blankLines > startingBlanks) {
          blankCells.set(frameStart, (blankCells.get(frameStart) ?? 0) + 1);
        }
        // A blank form has no body blocks but still uses its column tracks.
        record.columns ??= info;
      }
      if (part + 1 < data.int(start + 2)) {
        cell = nextCell;
      } else {
        // Cell data is followed by the table settings and all track sizes.
        nextPage = nextCell + 14 + 4 * (1 + data.word(start + 8));
        if (record && expectedGrid && nextPage <= limit) {
          record.inset = mainTableInset(data, record, nextCell);
          if (record.inset && (record.inset.left || record.inset.right)) {
            const { width, left, right } = record.page;
            const available = width - left - right - record.inset.left - record.inset.right;
            for (const region of regions) if (region.columns) {
              region.columns = readColumns(new StyleReader(data, region.at, nextCell), available, drawingStyles);
            }
          }
          if (regions.length) record.columns = regions[0].columns;
          const spacing = (data.word(nextCell + 6) + data.word(nextCell + 10) + data.word(nextCell + 12)) * paperScale;
          // Empty cells carry their lines over to the next printed block.
          // No column range is emitted for them, so keep their gaps here.
          if (spacing) for (const [index, cells] of blankCells) {
            const next = blocks[index];
            if (next?.kind === "paragraph" && next.print?.blankLines) {
              next.print.blankHeight = (next.print.blankHeight ?? 0) + cells * spacing;
            } else if (next?.kind === "table" && next.printSpacing) next.printSpacing.before += cells * spacing;
          }
          if (regions.length > 1) {
            // Even two full-width cells have an intervening top and
            // bottom inset. Merge plain text only when that gap is zero.
            const ranges = spacing ? regions : regions.filter((r, i) => !i || r.columns || regions[i - 1].columns);
            if (ranges.length > 1) {
              record.columnRanges = ranges.map(({ start, columns }) => ({ start, columns, ...(start && spacing ? { spacing } : {}) }));
            }
          }
        }
        // A validated text page may intentionally contain only empty rows.
        // Recovered offsets or unrecognized objects cannot prove a blank page.
        if (sequence && master && emptyFrame && nextPage <= limit) master.empty = true;
      }
    }
  }
  if (sequence?.group) {
    const record = records!.at(-1)!;
    sequence.group.finish(nextPage, record);
    masters!.at(-1)!.primary = record.primary.layer;
  } else if (sequence && !hasDocumentEnd(data, nextPage)) {
    if (data.byte(11) === 1 || data.extendedPictures) throw new RangeError();
    warnings.add("未能完整读取 EE 末尾的打印设置，请核对最后一页。");
  }
  const allGraphic = sequence ? records!.every(record => record.graphic) : pages;
  // A form or template can consist entirely of master pages. A short title
  // illustration in the first paragraph is common on otherwise empty forms.
  if (!allGraphic && !records?.some(record => record.graphic) && (!blocks.length || (blocks.length === 1 && blocks[0].kind !== "table" &&
    blocks[0].inlines.every(item => item.kind === "image" || item.kind === "text" && item.text.startsWith("[待核对]"))))) {
    const layers = records ? [] : masterLayers(data, starts[0], directory?.after);
    if (masters && (!blocks.length || records && assets.length === 1)) {
      // Render into a separate pool: the optional title becomes part of
      // the first sheet, and a failed form keeps the original body intact.
      const sheets = new WsdAssets();
      const forms = formSections(data, masters, layers, images, sheets,
        (records?.[0].firstNumber ?? data.word(starts[0] - 71)) || 1, centered,
        blocks[0]?.kind === "paragraph" ? { block: blocks[0], asset: assets[0] } : undefined);
      if (forms) {
        warnings.add("EE 图形页按原稿纸张显示，字体和图形位置可能与原稿不同。");
        return { format: "wsd", sections: forms, assets: sheets.items, warnings: [...warnings] };
      }
    }
    for (const [index, { start, end }] of layers.entries()) {
      const inlines = figure(start, end);
      if (inlines.some(item => item.kind === "image")) {
        add({ ...paragraph(""), inlines, styleId: "ee-page", style: { align: "center" }, pageBreakBefore: index > 0 });
      }
    }
  }
  // A verified empty text frame can still have paragraphs for captions
  // or borders. Keep them with their master without accepting placeholder text.
  const blank = masters?.length && masters.every(master => master.empty) &&
    blocks.every(block => block.kind === "paragraph" && !block.inlines.length);
  if (!blank && !blocks.some(block => block.kind === "table" || block.inlines.some(i => i.kind !== "text" || !i.text.startsWith("[待核对]")))) throw new RangeError();
  // A trailing paragraph gap has no following content to separate.
  // Do not let the fallback line spacing create a blank final sheet.
  const last = blocks.at(-1);
  if (last?.kind === "paragraph" && !last.pageBreakAfter && !last.print?.metrics) last.style.after = 0;
  if (masters && (!allGraphic || masters.some(master => master.slides))) {
    const printed = textSections(data, masters, starts, offsets, blocks, images, store);
    if (printed) {
      decorateSections(data, printed.sections, store, sheetStyles, fontBoundary ?? 0, defaults, images, printed.masters);
      warnings.add("EE 原稿的字体、分页和插图位置可能与原稿不同。");
      return { format: "wsd", sections: printed.sections, assets, printTypography: typography, warnings: [...warnings] };
    }
  }
  if (allGraphic && records?.length === blocks.length && blocks.every(block => block.kind === "paragraph" &&
      block.inlines.length === 1 && block.inlines[0].kind === "image")) {
    const sections: WordDocument["sections"] = [];
    for (const [index, block] of blocks.entries()) {
      const { width, height } = records[index].page;
      let section = sections.at(-1);
      if (!section || section.page.width !== width || section.page.height !== height) {
        section = { blocks: [], page: { width, height, left: 0, right: 0, top: 0, bottom: 0 }, header: [], footer: [], fullPageImages: true };
        sections.push(section);
        if (block.kind === "paragraph") block.pageBreakBefore = false;
      }
      section.blocks.push(block);
    }
    warnings.add("EE 图形页按原稿纸张显示，字体和图形位置可能与原稿不同。");
    return { format: "wsd", assets, warnings: [...warnings], sections };
  }
  if (frame && blocks.every(block => block.kind === "paragraph" && block.inlines.length === 1 && block.inlines[0].kind === "image")) {
    warnings.add("EE 图形页按原稿纸张显示，字体和图形位置可能与原稿不同。");
    const { width, height } = frame.page;
    return { format: "wsd", assets, warnings: [...warnings], sections: [{ fullPageImages: true,
      blocks, page: { width, height, left: 0, right: 0, top: 0, bottom: 0 }, header: [], footer: [] }] };
  }
  warnings.add("EE 原稿按内容重新排版，页眉、页脚、装饰和图形位置可能与原稿不同。");
  const page = paper?.length === 1 ? paper[0].page : defaultPage();
  if (sheet) {
    const scale = Math.min(600 / sheet.width, 780 / sheet.height);
    Object.assign(page, { width: Math.round(sheet.width * scale), height: Math.round(sheet.height * scale), left: 0, right: 0, top: 0, bottom: 0 });
  }
  const fallbackSections = [{ blocks, page, header: [], footer: [] }];
  if (hasMasters && fontBoundary) decorateSections(data, fallbackSections, store, sheetStyles, fontBoundary, defaults, images);
  return { format: "wsd", sections: fallbackSections, assets, warnings: [...warnings] };
}

export function parseWsd(bytes: Uint8Array): WordDocument {
  checkWsdSize(bytes.length);
  const data = new Binary(bytes);
  if (bytes.length < 64 || bytes[0] !== 0 || String.fromCharCode(...bytes.subarray(1, 8)) !== "WSTUDIO") throw new Error(invalid);
  // A 32-bit version is followed by independent document options. The
  // low byte of those options is not part of the major version.
  const kind = data.int(12) & 0x300;
  if (data.int(16) || (data.singlePaper ? (data.int(12) & 15) > 1 :
    data.legacyPages || data.firstSlides ? kind !== 0 : kind !== 0x100 && kind !== 0x200)) throw new Error(invalid);
  if (bytes[11] === 1) {
    if (!data.legacyPages && !data.firstSlides && (data.int(8) < 0x0107000d || bytes[8] < 0x0d || bytes[8] > 0x2d)) throw new Error(invalid);
  } else if (bytes[11] !== 2 || bytes[8] < 0x2e || (bytes[8] > 0x37 && !data.extendedPictures)
    || data.int(bytes.length - 8) !== bytes.length || data.int(bytes.length - 4) !== -1) throw new Error(invalid);
  try { return readDocument(data); } catch (error) {
    if (error instanceof WsdAssetLimitError) throw error;
    throw new Error(invalid);
  }
}
