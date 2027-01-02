import type { ParagraphStyle, WordTabStop } from "../model";
import type { Binary } from "./binary";
import { StyleReader } from "./styleReader";

export const paperScale = 96 / 10160;

export function paragraphBreak(spacing: number) {
  const flags = spacing & 0x3000;
  return { pageBreak: flags === 0x1000 || flags === 0x2000, columnBreak: flags === 0x2000 || undefined };
}
export const defaultTextSize = 10.5 * 96 / 72;
export const songAscent = .859;
export const symbolAscent = 1005 / (1005 + 216);

/** The picture and the paragraph contribute separate upper and lower
 * limits. A large picture aligned to the bottom of the text leaves the
 * normal descender and line spacing underneath it. */
export function canvasMetrics(mode: number, height: number, size: number, pitch: number, leading: number,
  { baseline = false, borrow = false }: { baseline?: boolean; borrow?: boolean } = {}) {
  const em = Math.floor(size / paperScale), h = Math.round(height / paperScale);
  const ascent = Math.floor(em * songAscent), normal = em - ascent;
  const below = mode < 0 ? -1 - mode : mode === 1 ? h - ascent :
    mode === 2 ? Math.floor(h / 2) - Math.floor(.3 * em) : mode === 3 ? 0 : normal;
  const descent = Math.min(h, Math.max(0, below));
  const half = Math.floor(leading / paperScale / 2);
  const pad = Math.max(half, Math.floor((pitch / paperScale - em) / 2));
  const snap = (units: number) => Math.floor(units / 64) * 64;
  // On a shared baseline only the surrounding text is grid-aligned.
  // Images that may use the interline space still reserve their full ink.
  const space = (actual: number, nominal: number) => {
    const ink = actual + (borrow ? 0 : half);
    return Math.max(0, snap(nominal + pad) - actual, (baseline ? ink : snap(ink)) - actual);
  };
  const top = space(h - descent, ascent);
  const bottom = space(descent, normal);
  return { top: top * paperScale, bottom: bottom * paperScale, descent: descent * paperScale };
}

/** Paragraph edges use signed multiples of 16 paper units. Keep an
 * exact multiple on its own grid line after converting to CSS pixels. */
export function paragraphEdge(px: number) {
  const step = 16 * paperScale;
  return Math.floor(px / step + 1e-8) * step;
}

/** The inter-question distance is a minimum between two visible
 * paragraphs. Their own margins count towards it, even on empty rows. */
export function questionBefore(gap: number, before = 0, previousAfter = 0) {
  return Math.max(paragraphEdge(before), paragraphEdge(gap) - paragraphEdge(previousAfter));
}

export function readIndents(reader: StyleReader) {
  const legacy = reader.data.int(8) < 0x01080319;
  return reader.list(() => {
    const mask = reader.byte();
    if (mask > 63) throw new RangeError();
    return [1, 2, 4, 8, 16, 32].map(bit => {
      if (!(mask & bit)) return 0;
      const value = reader.data.signedWord(reader.take(2));
      // Before relative units, negative distances were invalid and
      // the final slot was reserved even when present on disk.
      return legacy && (value < 0 || bit === 32) ? 0 : value;
    });
  });
}

/** When searching an older stream, require the empty default, all
 * referenced keys and an independent boundary for single-entry lists. */
export function indentStyles(data: Binary, end: number, references: Set<number>) {
  const empty = { table: new Map<number, number[]>(), start: 0, end: 0 };
  if (data.byte(8) < 0x2d) return empty;
  let budget = 16384;
  for (let start = end - 7; start >= Math.max(20, end - 65536) && budget > 0; start--) {
    if (data.word(start + 4) || data.byte(start + 6)) continue;
    const count = data.word(start), last = data.word(start + 2);
    if (!count || count < references.size || count > last + 1 || last > 4096 || start + 4 + count * 3 > end) continue;
    const reader = new StyleReader(data, start, end);
    try {
      const table = readIndents(reader);
      if (table.has(last) && [...references].every(key => table.has(key)) &&
          (references.size || paragraphDetails(data, reader.pos, end))) return { table, start, end: reader.pos };
    } catch { /* Not a complete dictionary. */ }
    budget -= Math.max(1, (reader.pos - start) / 3);
  }
  return empty;
}

/** Leading and minimum pitch accept negative absolute distances. */
export function paragraphLength(size: number, value: number) {
  return value < 0 ? -value * paperScale : size * value / 100;
}

/** Both modes reserve a column on continuation lines. Only mode 3
 * lets the first line occupy that column. */
export function applyParagraphIndent(style: ParagraphStyle, spacing = 0, relative?: number) {
  if (!style.indent) return;
  if (relative && relative < 0) style.indentChars = -relative / 100;
  if (!(spacing & 2)) return;
  style.left = (style.left ?? 0) + style.indent;
  style.indent = spacing & 1 ? -style.indent : 0;
  if (style.indentChars) style.indentChars = spacing & 1 ? -style.indentChars : 0;
}

/** Extra leading is split above and below the text. Indents use
 * tenths of a millimetre or hundredths of an em. */
export function paragraphMetrics(size: number, pitch: number, indents?: number[], leading?: number, align?: ParagraphStyle["align"]): ParagraphStyle {
  const length = (value: number) => paragraphLength(size, value);
  const linePixels = Math.max(length(pitch), leading === undefined ? 0 : size + length(leading));
  const line = linePixels >= 4 && linePixels <= 600 ? linePixels : size * 1.5;
  if (!indents) return { linePixels: line };
  const [indent, left, right, before, after] = indents.map(v => v < 0 ? -v * size / 100 : v * 40 * paperScale);
  // Centre and right alignment use the full space between paragraph
  // margins, including on rows that inherit a hanging label indent.
  return { linePixels: line, left, right, indent: align === "center" || align === "right" ? 0 : indent, before, after };
}

/** EE aligns faces by their baselines, taking the largest ascent and
 * descent separately after truncating each to a 64-unit grid. The symbol
 * face for leaders and inline math uses a 1005:216 ascent/descent ratio. */
export function mixedLineHeight(size: number, pitch: number, ascent: number, descent: number, leading = pitch - size) {
  if (!(ascent > 0 && descent > 0 && pitch >= size && Number.isFinite(ascent + descent))) return pitch;
  const em = Math.floor(size / paperScale), pad = Math.floor(Math.min(pitch - size, leading) / paperScale / 2);
  const snap = (fraction: number) => Math.floor((fraction * em + pad) / 64) * 64;
  const text = ascent / (ascent + descent);
  const above = Math.max(snap(text), snap(symbolAscent)), below = Math.max(snap(1 - text), snap(1 - symbolAscent));
  return Math.max(pitch, (above + below) * paperScale);
}

/** Only the equation can borrow space from the row. Its surrounding
 * text still sets the minimum pitch and keeps its normal leading. */
export function formulaLeading(print: { spacing?: number; leading?: number }) {
  return (print.spacing ?? 0) & 0x100 ? 0 : print.leading ?? 0;
}

/** Two neighbouring lines must fit both the normal baseline interval
 * and the space needed by their actual content. When only one contains
 * a tall fraction it may use unused leading on the other line. */
export function fractionClearance(size: number, leading: number, pitch: number, ink: number,
  plainNeighbours: number, extent = (.7 + .05 + .12) * 2) {
  // Without a surrounding fence the minimum is .7 em above the
  // baseline, .05 below it, and .12 to the bar on each side.
  const height = Math.max(ink, extent * size + leading);
  const spare = Math.min(Math.max(0, pitch - size - leading), Math.max(0, height - pitch));
  return Math.max(0, height - ink - plainNeighbours * spare / 2) / 2;
}

/** A numbered frame already includes its own leading. Match the
 * ascent and descent independently, using the same baseline for the
 * number and the title. Only the uncovered text strut needs padding. */
export function framePadding(height: number, baseline: number, size: number, pitch: number, ascent: number, leading?: number) {
  const above = size * ascent + (pitch - size) / 2;
  if (leading && size > 0 && height > pitch) {
    // A large decoration can set the line metrics itself. First remove
    // the marker's built-in leading, then recompute relative leading on
    // the resulting ascent and descent and snap them independently.
    const a = Math.max(size * ascent, baseline - leading / 2);
    const d = Math.max(size * (1 - ascent), height - baseline - leading / 2);
    const extra = leading / size * (a + d) / 2;
    const grid = 64 * paperScale;
    return { top: Math.max(0, Math.floor((a + extra) / grid) * grid - baseline),
      bottom: Math.max(0, Math.floor((d + extra) / grid) * grid - (height - baseline)) };
  }
  return { top: Math.max(0, above - baseline), bottom: Math.max(0, pitch - above - (height - baseline)) };
}

function faceAscent(font?: string) {
  return !font ? 0 :
    /^(?:新?宋体|仿宋|黑体|楷体|SimSun|NSimSun|SimHei|KaiTi|FangSong)(?:_GB2312)?$/i.test(font) ? songAscent :
    /^(?:Times New Roman|FZLetter)$/i.test(font) ? 891 / 1107 :
    font === "华文中宋" ? 912 / 1137 : font === "华文新魏" ? 781 / 1017 : 0;
}

/** Grid cells and choice labels have one common baseline. Each face
 * contributes its own limits above and below it. The extra line space
 * is divided before snapping each half to the paper grid. */
export function rowPitch(size: number, pitch: number, leading: number, font: string | undefined,
  mixed = false, borrow = false) {
  const ascent = faceAscent(font);
  if (!ascent || size <= 0 || pitch <= size + leading) return pitch;
  return gridInterval(size, pitch, leading, mixed ? Math.max(symbolAscent, ascent) : ascent,
    mixed ? Math.min(symbolAscent, ascent) : ascent, borrow);
}

function gridInterval(size: number, pitch: number, leading: number, above: number, below: number, borrow: boolean) {
  const em = Math.floor(size / paperScale);
  const half = Math.floor(leading / paperScale / 2);
  const pad = Math.max(half, Math.floor((pitch / paperScale - em) / 2));
  const extent = (fraction: number) => {
    const ink = Math.floor(fraction * em);
    return Math.max(Math.floor((ink + pad) / 64) * 64, ink + (borrow ? 0 : half));
  };
  const high = extent(above);
  const low = extent(1 - below);
  return (high + low) * paperScale;
}

/** An empty paragraph uses its own font. A minimum pitch can widen
 * the grid, but cannot remove either half of the normal leading. */
export function blankPitch(size: number, pitch: number, leading: number, font?: string) {
  const ascent = font === "FS Math Type" || font === "PM Extra" ? symbolAscent : bodyAscent(font);
  if (!ascent || size <= 0 || pitch < size + leading) return pitch;
  return pitch === size + leading ? faceInterval(size, leading, ascent, ascent)
    : gridInterval(size, pitch, leading, ascent, ascent, false);
}

/** At a fixed-height blank, the preceding descent already clears the
 * first line's ink. Use the grid ascent as long as both lines fit. */
export function blankOverlap(size: number, pitch: number, leading: number, font?: string) {
  const ascent = bodyAscent(font);
  if (!ascent || size <= 0 || pitch > size + leading) return 0;
  const ink = Math.floor(Math.floor(size / paperScale) * ascent);
  const top = ink + Math.floor(leading / paperScale / 2);
  return (top % 64) * paperScale;
}

/** Only the faces used for characters surrounding a tab contribute
 * to the baseline. A tab's own font is reserved for the leader. */
export function tabTextPitch(size: number, pitch: number, font?: string, latin?: string, leading?: number,
  faces?: readonly string[]) {
  if (faces && leading !== undefined && pitch >= size + leading) {
    const ascents = faces.map(bodyAscent).filter(n => n > 0);
    if (ascents.length > 1) {
      const high = Math.max(...ascents), low = Math.min(...ascents);
      if (high !== low) return pitch > size + leading ? gridInterval(size, pitch, leading, high, low, false)
        : faceInterval(size, leading, high, low);
    }
  }
  const text = faceAscent(font), digits = faceAscent(latin ?? font);
  if (!text || !digits) return pitch;
  if (text === digits && leading !== undefined && pitch === size + leading) {
    return faceInterval(size, leading, text, text);
  }
  return Math.max(pitch, size * (1 + Math.abs(text - digits)) + (leading ?? 0));
}

export function bodyAscent(font?: string) {
  if (font === "微软雅黑") return 1058 / 1320;
  return /^(楷体|KaiTi)$/i.test(font ?? "") ? .864 : faceAscent(font);
}

function faceInterval(size: number, leading: number, high: number, low: number) {
  const em = Math.floor(size / paperScale);
  const above = Math.floor(em * high), below = Math.floor(em * (1 - low));
  return (above + below + 2 * Math.floor(leading / paperScale / 2)) * paperScale;
}

/** For known faces the printed baseline is independent of the local
 * fallback font. Both limits are truncated in paper units before the
 * paragraph's half-leading is added on each side. */
export function runPitch(size: number, pitch: number, leading: number | undefined, font: string, latin: boolean, symbols: boolean) {
  const text = bodyAscent(font);
  if (!text || leading === undefined || size <= 0) return;
  const other = latin ? faceAscent("Times New Roman") : text;
  const extra = symbols ? symbolAscent : text;
  const high = Math.max(text, other, extra), low = Math.min(text, other, extra);
  return pitch > size + leading ? gridInterval(size, pitch, leading, high, low, false)
    : Math.max(pitch, faceInterval(size, leading, high, low));
}

/** At the end of a column there is no next baseline to align. The
 * real descent (including the normal half-leading) must still fit.
 * Only the excess of the snapped descent can be left outside. */
export function trailingSpace(size: number, pitch: number, leading: number, font?: string) {
  if (pitch <= size + leading) return 0;
  const ascent = bodyAscent(font);
  if (!ascent || size <= 0) return (pitch - size - leading) / 2;
  const em = Math.floor(size / paperScale);
  const descent = Math.floor((1 - ascent) * em);
  const free = Math.floor((pitch / paperScale - em) / 2);
  const best = Math.floor((descent + free) / 64) * 64;
  return Math.max(0, best - descent - Math.floor(leading / paperScale / 2)) * paperScale;
}

/** A tab leader has its own face. Keep the actual (unsnapped) ink
 * limits in addition to the grid interval. Using a substitute font's
 * line box here accumulates an error on every line of a contents list. */
export function leaderPitch(size: number, pitch: number, font: string | undefined, leading: number | undefined,
  fallback: number, borrow = false) {
  const ascent = font === "微软雅黑" ? 1058 / 1320 : faceAscent(font);
  if (!ascent || !Number.isFinite(size) || size <= 0 || pitch < size) return fallback;
  const grid = mixedLineHeight(size, pitch, ascent, 1 - ascent, leading);
  const em = Math.floor(size / paperScale), pad = borrow ? 0 : Math.floor((leading ?? pitch - size) / paperScale / 2);
  const above = Math.floor(em * Math.max(ascent, symbolAscent));
  const below = Math.floor(em * (1 - Math.min(ascent, symbolAscent)));
  return Math.max(grid, (above + below + 2 * pad) * paperScale);
}

/** A writing line uses a single face. Align the two halves to the
 * paper grid before multiplying by the (possibly fractional) line count.
 * Unknown faces retain the requested pitch. */
export function answerPitch(size: number, pitch: number, font?: string) {
  const ascent = faceAscent(font);
  if (!ascent || pitch < size) return pitch;
  const em = Math.floor(size / paperScale);
  const above = Math.floor(em * ascent), below = Math.floor(em * (1 - ascent));
  const half = Math.floor((pitch / paperScale - above - below) / 2);
  const steps = Math.floor((above + half) / 64) + Math.floor((below + half) / 64);
  return steps > 0 ? steps * 64 * paperScale : pitch;
}

export interface AnswerSpace { height: number; minimum: number; locked: boolean; expand?: boolean }
/** Question records contain an ID, an option mask, a 16-byte identifier
 * and up to three words. The last two are preferred and minimum answer
 * space in hundredths of a line. IDs may have gaps after editing. */
export function readAnswerSpaces(reader: StyleReader) {
  return reader.list((): AnswerSpace => {
    const mask = reader.byte();
    if (mask > 7) throw new RangeError();
    reader.take(16);
    const flags = mask & 1 ? reader.word() : 0;
    const height = mask & 2 ? reader.word() : 1;
    const minimum = mask & 4 ? reader.word() : 1;
    if (height > 10000 || minimum > 10000) throw new RangeError();
    return { height: height / 100, minimum: Math.min(minimum, height) / 100, locked: !!(flags & 2),
      ...(flags & 1 ? { expand: true } : {}) };
  }, 8192);
}

export function answerSpaces(data: Binary, end: number) {
  const empty = new Map<number, AnswerSpace>();
  if (data.int(8) < 0x02000836) return empty;
  let budget = 32768;
  for (let p = Math.max(20, end - 4 - 8192 * 25); p + 23 <= end && budget > 0; p++) {
    const count = data.word(p), last = data.word(p + 2);
    if (!count || count > 8192 || count > last + 1 || p + 4 + count * 19 > end || p + 4 + count * 25 < end) continue;
    const reader = new StyleReader(data, p, end);
    try {
      const result = readAnswerSpaces(reader);
      if (reader.pos === end && result.has(last)) return result;
    } catch { /* Not a complete dictionary. */ }
    budget -= Math.max(1, (reader.pos - p) / 19);
  }
  return empty;
}

interface Frame {
  fill?: number; ink?: number; width: number; dash: number; rounded: boolean; withIndent: boolean;
  openTop?: boolean; openBottom?: boolean;
  horizontal: number; vertical: number; before: number; after: number;
}

/** A tab character may supply its own leader, including at a
 * default stop. The paragraph's leader is used only as a fallback. */
export function tabLeader(code: number): WordTabStop["leader"] {
  switch (code) {
    case 1: return "dot";
    case 2: return "hyphen";
    case 3: return "underscore";
    case 4: return "middleDot";
    case 15: return "line";
  }
}

export function printTabs(masks: number[]) {
  if (masks.some(mask => mask & 0x8000 || tabLeader(mask & 15))) {
    return masks.map(mask => ({ right: !!(mask & 0x8000), leader: tabLeader(mask & 15) }));
  }
}

/** The dictionaries between the indents and bullet styles contain tab
 * stops, drop caps and paragraph boxes, in that order. Check both ends
 * so a damaged optional field cannot shift the rest of the style sheet. */
export function paragraphDetails(data: Binary, start: number, end: number) {
  if (!start || start >= end) return;
  const reader = new StyleReader(data, start, end);
  try {
    const details = readParagraphDetails(reader, 0x20c0);
    if (reader.pos === end) return details;
  } catch { return; }
}

export function readParagraphDetails(reader: StyleReader, sheets: number) {
  const tabs = sheets & 0x40 ? reader.list(() => {
    const count = reader.byte(), stops: WordTabStop[] = [];
    for (let i = 0; i < count; i++) {
      const value = reader.int(), position = (value & 0xffffff) * paperScale, flags = value >>> 24;
      // The upper nibble selects the anchor. The low nibble selects
      // the leader independently, e.g. 0x21 is a right tab with dots.
      const align = flags >> 4 & 7;
      if (align > 2 || position > 5000) continue;
      stops.push({ position, align: align === 1 ? "center" : align ? "right" : "left",
        leader: tabLeader(flags & 15) });
    }
    return stops;
  }) : new Map<number, WordTabStop[]>();
  const version = reader.limit >= 12 ? reader.data.int(8) : 0;
  const combined = version >= 0x01000202 && version < 0x0109082b;
  const dropCaps = new Map<number, { lines: number; font?: number; gap: number; ignoreIndent: boolean; separate: boolean }>();
  const dropCap = (key: number, flags = 0, font = 0, gap = 0) => {
    const lines = (flags & 7) + 1;
    if (key && lines >= 2 && lines <= 5) dropCaps.set(key, {
      lines, font: flags & 16 ? font : undefined, gap: Math.min(8000, gap) * paperScale,
      ignoreIndent: !!(flags & 32), separate: !!(flags & 64),
    });
  };
  if (!combined && sheets & 0x2000) reader.list(key => dropCap(key, reader.word(), reader.word(), reader.word()));
  const rowRules = new Map<number, { ink: number; dash: number }>();
  const frames = sheets & 0x80 ? reader.list((key): Frame | undefined => {
    const mask = reader.word();
    if (mask & 0xc000) throw new RangeError();
    // The three drop-cap fields used to precede the frame properties
    // in a shared presence mask. The last three fields did not exist.
    const sizes = combined ? [2, 2, 2, 4, 4, 1, 4, 1, 2, 2, 2, 4, 2, 2] : [4, 4, 1, 4, 1, 2, 2, 2, 4, 2, 2, 1, 2, 2];
    const values = sizes.map((size, index) => {
      if (!(mask & (1 << index))) return;
      const field = combined ? index - 3 : index;
      if (field === 0 || field === 1 || field === 8) return reader.ink();
      return size === 4 ? reader.int() : size === 2 ? reader.word() : reader.byte();
    });
    if (combined) dropCap(key, values[0], values[1], values[2]);
    const [background, rule, , , flags = 0, pen = 0, , weight = 20, ink = 0xff01,
      horizontal = combined ? 0 : 400, vertical = 0, ruleDash = 0, before = 0, after = 0] = combined ? values.slice(3) : values;
    // The ruled-paper stroke is independent of the paragraph fill
    // and frame. It does not reserve any space at the edges.
    if (rule) rowRules.set(key, { ink: rule, dash: ruleDash });
    const fill = background;
    const spacing = { horizontal: horizontal * paperScale, vertical: vertical * paperScale,
      before: before * paperScale, after: after * paperScale };
    // Turning off both the border and fill can leave a reference to a
    // style with its old insets. These no longer reserve any space.
    if (!(flags & 3)) return fill ? { ...spacing, fill, width: 0, dash: 0, rounded: false, withIndent: false } : undefined;
    if ((flags & 3) !== 1 || weight > 5000) return;
    // Compound borders reserve the strokes and the gaps between them.
    const dash = pen & 15;
    const units = [3, 5, 5, 5, 6, 8, 8, 11, 7, 7][dash - 5] ?? 1;
    return { ...spacing, fill, ink, width: weight * units * paperScale, dash, rounded: !!(flags & 32), withIndent: !!(flags & 64),
      openTop: !!(flags & 4), openBottom: !!(flags & 8) };
  }) : new Map<number, Frame | undefined>();
  return { tabs, frames, dropCaps, rowRules };
}
