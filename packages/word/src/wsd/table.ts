import { paragraph, type ParagraphStyle, type TextStyle, type WordBlock, type WordInline, type WordParagraph, type WordPrintMathRun, type WordTable } from "../model";
import { type Binary, bookmarkEnd, canvasFlags, canvasTail, holderEnd, isCanvas, nextDrawing, readBoxHeader, readLine } from "./binary";
import { ChoiceFields, QuestionLayout, setVisibility, type RoleStyle } from "./choices";
import { appendEquation, readEquation } from "./formula";
import { applyParagraphIndent, defaultTextSize, paperScale, paragraphBreak, paragraphEdge, paragraphLength, paragraphMetrics, printTabs, rowPitch } from "./metrics";
import { cellAppearance, type cellStyles, tableColor } from "./cellStyles";
import type { DrawingStyles } from "./drawing";
import { lineWriter } from "./runs";
import type { Style } from "./styleSheet";
import { columnLayout, readColumnSettings } from "./columns";
import { StyleReader } from "./styleReader";
import { rowRule } from "./rowRules";
import { readFootnote } from "./notes";

export interface TableTextPart {
  target: WordParagraph;
  inlines: number;
  runs: number;
  fields: number;
  tabs: number;
}

/** A table can interrupt a single paragraph. Its text style, question
 * number and answer visibility are only known at the end of the record.
 * Apply them to the first text fragment and continue after each table
 * without emitting an extra marker or an empty line. */
export function finishTableText(source: WordParagraph, parts: TableTextPart[]) {
  const { inlines, print, style, styleId, textStyle, printHidden, printSpaceOnly } = source;
  const { mathRuns, choices, tabs, metrics } = print ?? {};
  let from = 0, run = 0, field = 0, tab = 0;
  const continuation = styleId === "ee-question" ? "ee-continuation" : styleId;
  for (let i = 0; i <= parts.length; i++) {
    const part = parts[i], last = !part;
    if (last && from >= inlines.length) return;
    const item: WordParagraph = i === 0 ? { ...source } : {
      ...paragraph(""), styleId: continuation, textStyle, printHidden, printSpaceOnly,
      print: print && { blankLines: 0, role: print.role, spacing: print.spacing, font: print.font,
        leading: print.leading, rowRule: print.rowRule, frame: print.frame, box: print.box, vertical: print.vertical }
    };
    item.inlines = inlines.slice(from, part?.inlines);
    item.style = { ...style, ...i && { before: 0, indent: 0 }, ...!last && { after: 0 } };
    item.pageBreakAfter = last && source.pageBreakAfter;
    if (item.print) {
      const runs = mathRuns?.slice(run, part?.runs).map(r => ({ ...r, inline: r.inline - from }));
      const fields = choices?.fields.slice(field, part?.fields).map(f => ({ ...f, inline: f.inline - from }));
      const stops = tabs?.slice(tab, part?.tabs);
      item.print = { ...item.print, mathRuns: runs?.length ? runs : undefined, tabs: stops?.length ? stops : undefined,
        choices: choices && fields?.length ? { ...choices, fields } : undefined,
        metrics: metrics && { ...metrics, ...i && { before: 0, indent: 0 }, ...!last && { after: 0 } } };
    }
    if (last) return item;
    Object.assign(part.target, item, { id: part.target.id });
    from = part.inlines;
    run = part.runs;
    field = part.fields;
    tab = part.tabs;
  }
}

/** The extended cell carries the interval between implicit tab stops in
 * paper units. A tab without a parent cell has a 7.5 mm interval. */
export function setCellTabs(blocks: WordBlock[], step: number, start = 0) {
  for (let i = start; i < blocks.length; i++) {
    const block = blocks[i];
    if (block.kind === "paragraph" && block.inlines.some(t => t.kind === "text" && t.text.includes("\t"))) {
      block.style.defaultTab = (step || 3000) * paperScale;
    }
  }
}

export interface TableStyles {
  embedded?: (start: number, limit: number, stream: "inline" | "floating") => { end: number; inlines: () => WordInline[] } | undefined;
  cells?: ReturnType<typeof cellStyles>;
  paragraphs?: ReadonlyMap<number, Pick<Style, "align" | "columns" | "indents" | "spacing" | "vertical" | "tabs" | "frame"> & RoleStyle>;
  colors: DrawingStyles;
  runs?: ReadonlyMap<number, TextStyle>;
  math?: ReadonlyMap<number, WordPrintMathRun["face"]>;
}

/** A single table can be embedded as a drawing. Its cells contain full
 * paragraphs, including their own trailers and sometimes other drawings.
 * Read the grid before looking for the enclosing paragraph's trailer. */
export function canvasTable(data: Binary, canvas: number, limit: number) {
  const at = canvasFlags(data, canvas) + 12;
  if (data.byte(8) <= 0x32 || at + 50 > limit || data.int(at - 4) !== 1 ||
      data.word(at) !== 0x3908 || data.word(at + 8) !== 0xa001) return;
  const mask = data.byte(at + 10);
  if (mask & ~0x30) return;
  const points = at + 11 + (mask & 16 ? 4 : 0) + (mask & 32 ? 4 : 0);
  if (points + 39 > limit || data.word(points) !== 2 || data.word(points + 29) !== 0x180) return;
  const width = (data.int(points + 10) - data.int(points + 2)) * paperScale;
  return { at: points + 29, width };
}

export function framedTableEnd(data: Binary, canvas: number, geometryEnd: number, limit: number) {
  try {
    return canvasTail(data, canvasFlags(data, canvas), holderEnd(data, geometryEnd), limit, true).end;
  } catch { return; }
}

// A data table stores two offsets, a header row count, flags, four
// margins and a role reference. The reference need not be the null index.
export function dataTableEnd(data: Binary, geometryEnd: number) {
  return geometryEnd + 21 + (data.int(8) >= 0x0106070b ? 2 : 0);
}

interface TableParagraph {
  metrics?: ParagraphStyle;
  first: boolean;
  style?: { spacing?: number; align?: ParagraphStyle["align"] };
}

export function positionTable(data: Binary, table: WordTable, geometryEnd: number, paragraph?: TableParagraph) {
  // Only a top-level data table repeats its leading rows. A merged cell
  // crossing the requested boundary shortens the header to a whole row.
  const requested = data.byte(geometryEnd + 8);
  let header = paragraph && requested < table.rows.length ? requested : 0;
  while (header && table.rows[header].some(cell => cell.merge === "continue")) header--;
  table.headerRows = header;
  const flags = data.int(geometryEnd + 9);
  const align = flags & 0x20000 ? 2 : flags >> 12 & 3;
  table.align = align === 1 ? "left" : align === 2 ? "center" : align === 3 ? "right" : undefined;
  // At the start of the paragraph the anchor adds the absolute first-line
  // position to the left edge. A following table only uses the left edge.
  const { metrics, first, style } = paragraph ?? {};
  const left = metrics?.left ?? 0;
  const flush = style?.align === "center" || style?.align === "right" || ((style?.spacing ?? 0) & 3) === 3;
  const start = first && !(flags & 0x4400) ? paragraphEdge(left + (flush ? 0 : metrics?.indent ?? 0)) : 0;
  // Earlier records stored an absolute offset. Their two low bits are
  // discarded before they can be mistaken for a paragraph reference.
  const offset = data.int(geometryEnd);
  const x = data.int(8) < 0x01070210 ? offset & ~3 : offset;
  table.printAnchor = { x, flags, left: paragraphEdge(left) + start, right: paragraphEdge(metrics?.right ?? 0) };
  if (paragraph && flags & 0x4000) {
    const gap = (offset: number) => data.word(geometryEnd + offset) * paperScale;
    table.printAnchor.floating = {
      y: data.int(geometryEnd + 4) * paperScale, left: gap(13), top: gap(15), right: gap(17), bottom: gap(19)
    };
  }
}

/** Both identifiers instantiate a table anchor, including when an old
 * table has been pasted into a document with a newer file version. */
export const isTableAnchor = (type: number) => type === 0x50 || type === 0x80;

/** Old tables store the span relative to the next unoccupied cell. */
export function compactCell(data: Binary, at: number, x: number, y: number, extended = false) {
  const mask = data.byte(at);
  if (mask & ~0x33) throw new RangeError();
  let p = at + 1;
  const word = () => { p += 2; return data.word(p - 2); };
  const right = x + (mask & 1 ? word() : 1), bottom = y + (mask & 2 ? word() : 1);
  if (mask & 16) word();
  const style = mask & 32 ? word() : extended ? 0 : 1;
  if (right <= x || bottom <= y) throw new RangeError();
  return { right, bottom, style, end: p };
}

/** The table record stores cells in reading order. The rectangle after each cell
 * gives the grid edges. Map vertical spans onto the row-based preview model. */
export function readTable(data: Binary, at: number, id: string, figure: (start: number, end: number) => WordInline[],
  limit: number, styles?: TableStyles, depth = 0): { table: WordTable; end: number; geometryEnd: number } {
  const count = data.int(at + 2), columns = data.word(at + 6), rows = data.word(at + 8);
  const type = data.word(at), outer = !depth && type === 0x380, framed = !depth && type === 0x180;
  const embedded = isTableAnchor(type);
  if (depth > 4 || (!outer && !framed && !embedded) || count <= 0 || columns * rows > 10_000 ||
      columns > 100 || count > columns * rows) throw new RangeError();
  const table: WordTable = { kind: "table", id, rows: [], widths: [], headerRows: 0 };
  const grid: WordTable["rows"] = Array.from({ length: rows }, () => []);
  const covered = new Uint8Array(columns * rows);
  const baseAddress = data.legacyPages ? 2 : data.int(8) < 0x02000331 ? 4 : 5;

  const extended = outer || framed;
  const pending: { x: number; y: number; settings: NonNullable<ReturnType<typeof readColumnSettings>> }[] = [];
  const rest = extended ? 13 : 10;
  const footer = data.singlePaper ? (extended ? 4 : 1) : baseAddress + rest;
  let p = at + 10, next = 0;
  for (let i = 0; i < count; i++) {
    while (covered[next]) next++;
    const x = next % columns, y = Math.floor(next / columns);
    const endsCell = (q: number) => {
      if (q + footer > limit) return false;
      if (data.singlePaper) {
        const cell = compactCell(data, q, x, y, extended);
        return cell.right <= columns && cell.bottom <= rows && cell.end + (extended ? 3 : 0) <= limit;
      }
      const grid = data.paragraphBoxEnd(q) + 2;
      return grid + rest <= limit && data.word(grid) === x && data.word(grid + 2) === y
        && data.word(grid + 4) > x && data.word(grid + 4) <= columns && data.word(grid + 6) > y && data.word(grid + 6) <= rows;
    };
    // Recovery scans can cross opaque picture bytes. Require the null
    // role there to avoid treating image data as an end-of-cell marker.
    const scanEnd = (q: number) => !data.singlePaper && (data.legacyPages || data.word(q) === 0xffff) && endsCell(q);
    const { alignment, count: n, start } = readBoxHeader(data, p);
    const vertical = alignment === 0x10 ? "center" : alignment === 0x20 ? "bottom" : "top";
    if (n < 1 || n > 100) throw new RangeError();
    p = start;
    const blocks: WordBlock[] = [];
    const questions = new QuestionLayout(data.int(8));
    for (let j = 0; j < n; j++) {
      const rowStart = blocks.length;
      const block = paragraph(id + "-" + i + "-" + j);
      const line = readLine(data, p);
      const base = styles?.colors.fonts.get(data.word(p));
      // The line font is also the insertion font of an empty cell. A
      // populated cell takes its size from the actual first run or object.
      const first = line.text.startsWith("\x08") ? line.end + 2 : p + 8 + 2 * line.text.length;
      const face = line.text && first + 2 <= limit && (line.text.startsWith("\x08") || first < line.end)
        ? styles?.colors.fonts.get(data.word(first)) : undefined;
      const font = face ? { ...base, size: face.size ?? defaultTextSize } : base;
      const mathRuns: WordPrintMathRun[] = [];
      let marks = new ChoiceFields();
      const { writeRun, text: write, tabs } = lineWriter(data, p + 6 + line.text.length * 2, block.inlines, styles?.runs, styles?.math, mathRuns,
        styles?.runs ? styles.colors : undefined);
      // The same source paragraph can produce several pieces and
      // embedded grids. Apply its trailer to all of them just once.
      const applyVisibility = (trailer: number, notes: WordBlock[] = []) => {
        if (!styles) return;
        const style = styles.paragraphs?.get(data.paragraphStyle(trailer));
        const mode = questions.visibility(style, styles.colors, !!marks.starts.length);
        if (mode === "show") return;
        setVisibility(block, mode);
        for (let i = rowStart; i < blocks.length; i++) setVisibility(blocks[i], mode);
        for (const item of notes) setVisibility(item, mode);
      };
      const format = (trailer: number, target = block, segments = mathRuns, fields = marks, masks = tabs) => {
        const style = styles?.paragraphs?.get(data.paragraphStyle(trailer));
        if (style) {
          if (extended && j && target === block) {
            const breaks = paragraphBreak(style.spacing ?? 0);
            if (breaks.pageBreak) target.pageBreakBefore = true;
            if (breaks.columnBreak) target.columnBreakBefore = true;
          }
          const size = font?.size ?? defaultTextSize;
          target.textStyle = { ...font, size };
          const leading = data.signedWord(trailer + 2);
          target.style = paragraphMetrics(size, data.paragraphPitch(trailer), style.indents, leading, style.align);
          applyParagraphIndent(target.style, style.spacing, style.indents?.[0]);
          const gap = paragraphLength(size, leading);
          if (target.style.linePixels && !target.inlines.some(i => i.kind === "text" &&
            (i.style.vertical || i.style.size && i.style.size !== size))) {
            const mixed = segments.some(run => run.face === "PM Extra" || run.face === "FS Math Type") ||
              segments.length > 0 && target.inlines.some(i => i.kind === "text" && /\p{Script=Han}/u.test(i.text));
            target.style.linePixels = rowPitch(size, target.style.linePixels, gap, font?.font, mixed, !!((style.spacing ?? 0) & 0x100));
          }
          // A picture-only line uses the same ascent and descent allowance
          // as a text or equation line in the neighbouring cells.
          target.print = { role: 0, blankLines: 0, rowRule: rowRule(styles?.colors, style.frame),
            leading: gap, spacing: style.spacing, vertical: style.vertical };
        }
        if (fields.starts.length >= 2 && !fields.starts[0]) target.optionStarts = fields.starts;
        if (styles) fields.apply(target, styles.colors, font?.size ?? defaultTextSize, style?.columns);
        const hints = printTabs(masks);
        if (segments.length || hints) {
          target.print ??= { role: 0, blankLines: 0 };
          if (segments.length) target.print.mathRuns = segments;
          if (hints) target.print.tabs = hints;
        }
        if (style?.tabs !== undefined) target.style.tabStops = styles?.colors.tabStops?.get(style.tabs);
        target.style.align = style?.align ?? (framed && n === 1 ? "center" : undefined);
      };
      p = line.end;
      const canvas = /^\x08+$/.test(line.text) && data.word(p) === 0x40 ? p + 6
        : line.text === "\x05" && data.word(p) === 0x81 ? p + 10 : 0;
      if (canvas && styles?.embedded) {
        const items = [];
        let q = p;
        for (const c of line.text) {
          const inline = c === "\x08";
          if (data.word(q) !== (inline ? 0x40 : 0x81)) break;
          const drawing = styles.embedded(q + (inline ? 6 : 10), limit, inline ? "inline" : "floating");
          if (!drawing) break;
          items.push(drawing);
          q = drawing.end;
        }
        if (items.length === line.text.length && q + data.trailerLength <= limit
            && (j + 1 < n || endsCell(data.paragraphEnd(q)))) {
          for (const drawing of items) block.inlines.push(...drawing.inlines());
          applyVisibility(q);
          format(q);
          block.style.align ??= "center";
          blocks.push(block);
          p = data.paragraphEnd(q);
          continue;
        }
      }
      if ((line.text === "\x06" || (canvas && isCanvas(data, canvas))) && j + 1 === n) {
        // A final drawing or nested table is bounded by the outer grid address.
        const nested = canvas ? null : readTable(data, p, block.id, figure, limit, styles, depth + 1);
        p = nested?.end ?? canvas + 32;
        const trailer = data.trailerLength;
        if (nested) {
          const direct = dataTableEnd(data, nested.geometryEnd);
          if (direct + trailer + footer <= limit && endsCell(data.paragraphEnd(direct))) {
            positionTable(data, nested.table, nested.geometryEnd);
            blocks.push(nested.table);
            applyVisibility(direct);
            p = data.paragraphEnd(direct);
            continue;
          }
        }
        while (p + trailer + footer <= limit && !scanEnd(p + trailer)) p++;
        if (p + trailer + footer > limit) throw new RangeError();
        if (nested) blocks.push(nested.table);
        else {
          let start = canvas;
          for (let k = 1; k < line.text.length; k++) {
            const next = nextDrawing(data, start + 32, p);
            if (!next) throw new RangeError();
            block.inlines.push(...figure(start, next));
            start = next + (data.word(next) === 0x40 ? 6 : 10);
          }
          block.inlines.push(...figure(start, p));
          format(p);
          block.style.align ??= "center";
          blocks.push(block);
        }
        applyVisibility(p);
        p += trailer;
        break;
      }
      const parts = line.text.split(/([\x04-\x08])/);
      const fragments: { before: typeof block; runs: WordPrintMathRun[]; fields: ChoiceFields; masks: number[] }[] = [];
      let nestedCount = 0, noteNumber = 0;
      const notes: WordBlock[] = [];
      for (const [index, text] of parts.entries()) {
        if (!(index % 2)) {
          writeRun(text, p);
          p += data.controlBytes(text);
        } else if (text === "\x04") {
          p = bookmarkEnd(data, p, block, styles?.colors.getString);
        } else if (text === "\x07") {
          const note = readFootnote(data, p, limit, ++noteNumber, styles);
          block.inlines.push(note.ref);
          notes.push(...note.rows);
          p = note.end;
        } else if (text === "\x06") {
          // An anchored grid can interrupt a formatted line inside a cell.
          // Keep the run cursor, splitting the paragraph at the anchor.
          if (block.inlines.length) {
            const before = paragraph(block.id + "-part-" + index);
            before.inlines = block.inlines.splice(0);
            if (block.bookmarks) {
              before.bookmarks = block.bookmarks;
              delete block.bookmarks;
            }
            fragments.push({ before, runs: mathRuns.splice(0), fields: marks, masks: tabs.splice(0) });
            marks = new ChoiceFields();
            blocks.push(before);
          }
          const nested = readTable(data, p, block.id + "-table-" + nestedCount++, figure, limit, styles, depth + 1);
          p = dataTableEnd(data, nested.geometryEnd);
          if (p + data.trailerLength > limit) throw new RangeError();
          positionTable(data, nested.table, nested.geometryEnd);
          blocks.push(nested.table);
        } else if (text === "\x05" || data.word(p) === 0x40) {
          const inline = text === "\x08", start = p + (inline ? 6 : 10);
          if (data.word(p) !== (inline ? 0x40 : 0x81) || !isCanvas(data, start)) throw new RangeError();
          const art = styles?.embedded?.(start, limit, inline ? "inline" : "floating");
          if (art) {
            block.inlines.push(...art.inlines());
            p = art.end;
          } else {
            if (index !== parts.length - 2 || j + 1 !== n) throw new RangeError();
            p = start + 32;
            while (p + data.trailerLength + footer <= limit && !scanEnd(p + data.trailerLength)) p++;
            if (p + data.trailerLength + footer > limit) throw new RangeError();
            block.inlines.push(...figure(start, p));
          }
        } else if (data.word(p) === 0x27) {
          marks.option(data, p, block, write, !parts[index - 1]);
          p += 6;
        } else {
          const eq = readEquation(data, p, 0, styles?.colors, block);
          if (data.word(p) === 0x26) marks.field(data, p, block.inlines.length, styles?.colors);
          appendEquation(block.inlines, eq, mathRuns);
          p = eq.end;
        }
      }
      applyVisibility(p, notes);
      for (const { before, runs, fields, masks } of fragments) format(p, before, runs, fields, masks);
      format(p);
      p = data.paragraphEnd(p);
      if (!nestedCount || block.inlines.length) blocks.push(block);
      blocks.push(...notes);
    }
    if (!endsCell(p)) throw new RangeError();
    const cell = data.singlePaper ? compactCell(data, p, x, y, extended) : undefined;
    const address = cell ? 0 : data.paragraphBoxEnd(p) + 2;
    const reader = new StyleReader(data, cell?.end ?? address + 10, limit);
    setCellTabs(blocks, extended ? reader.word() : 3000);
    const settings = extended && readColumnSettings(reader);
    if (settings) pending.push({ x, y, settings });
    const right = cell?.right ?? data.word(address + 4), bottom = cell?.bottom ?? data.word(address + 6), span = right - x;
    const appearance = styles && !outer ? cellAppearance(styles.cells?.get(cell?.style ?? data.word(address + 8)), styles.colors) : {};
    for (let row = y; row < bottom; row++) {
      for (let col = x; col < right; col++) {
        const index = row * columns + col;
        if (covered[index]) throw new RangeError();
        covered[index] = 1;
      }
      grid[row][x] = row === y ? { span, blocks, vertical, ...appearance, ...(bottom > y + 1 ? { merge: "start" } : {}) }
        : { span, blocks: [], borders: appearance.borders, merge: "continue" };
    }
    p = reader.pos;
  }
  if (covered.includes(0)) throw new RangeError();
  table.rows = grid.map(row => row.filter(Boolean));
  // The grid geometry follows the last cell, before the enclosing frame.
  // Outer multicolumn text is a page layout, not an outlined answer grid.
  const sizes = p + 14;
  if (sizes + 4 * (columns + rows) <= limit) {
    const background = data.ink(p) >>> 0;
    if (!outer && styles && background) table.background = tableColor(background, styles.colors);
    const widths = Array.from({ length: columns }, (_, i) => data.int(sizes + i * 4) * paperScale);
    const width = widths.reduce((sum, value) => sum + value, 0);
    const gap = data.word(p + 12) / 2;
    const [left, top, right, bottom] = [4, 6, 8, 10].map(d => (data.word(p + d) + gap) * paperScale);
    if (widths.every(value => value >= 8) && width <= 1800 && Math.max(left, top, right, bottom) <= 200) {
      table.padding = { left, top, right, bottom };
      table.widths = widths;
      table.width = width;
      if (styles) for (const { x, y, settings } of pending) {
        const cell = grid[y][x];
        const span = widths.slice(x, x + cell.span).reduce((sum, value) => sum + value, 0);
        const available = span - (cell.padding?.left ?? left) - (cell.padding?.right ?? right);
        const layout = columnLayout(settings, available, styles.colors);
        if (layout && (layout.count > 1 || layout.background)) cell.printColumns = layout;
      }
      if (!outer) table.align = "center";
      const rule = { style: "solid" as const, width: 1, color: "var(--cm-document-paper-rule)", space: 0 };
      if (!outer) table.borders = { left: rule, right: rule, top: rule, bottom: rule, insideH: rule, insideV: rule };
      table.rowProperties = table.rows.map((_, i) => {
        const height = data.int(sizes + 4 * (columns + i)) * paperScale;
        return height > 0 && height <= 400 ? { height, heightRule: "atLeast" } : {};
      });
    }
  }
  return { table, end: p, geometryEnd: sizes + 4 * (columns + rows) };
}
