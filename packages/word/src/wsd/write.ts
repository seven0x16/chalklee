import { checkWsdImageSize, maxWsdFileBytes, WsdOutputSizeError } from "./limits";

/** WSTUDIO 2.08 text documents. All dimensions at the public boundary are points. */
export interface WsdText {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  wavy?: boolean;
  strike?: boolean;
  emphasis?: boolean;
  font?: string;
  size?: number;
  color?: string;
  background?: string;
  math?: boolean;
}

export type WsdInline = WsdText
  | { character: WsdText; marks: number[] }
  | { template: number; mode: number; slots: WsdInline[][]; alignment?: number[]; rules?: number[]; baseCharacter?: string; color?: string }
  | { picture: Uint8Array; width: number; height: number }
  | { option: true }
  | { field: "page" | "pages"; style: WsdText }
  | { table: WsdTable };

interface CellRule { color: string; widthPt: number }
interface CellAppearance {
  fill?: string;
  left?: CellRule;
  top?: CellRule;
  right?: CellRule;
  bottom?: CellRule;
}
export interface WsdTable {
  widths: number[];
  heights: number[];
  align?: "center" | "right";
  borderless?: boolean;
  padding?: { horizontal: number; vertical: number };
  header: number;
  cells: { x: number; y: number; right: number; bottom: number; paragraphs: WsdParagraph[]; style?: CellAppearance }[];
}

export interface WsdParagraph {
  parts: WsdInline[];
  align?: "left" | "justify" | "center" | "right";
  role?: number;
  number?: number;
  sub?: boolean;
  pageBreak?: boolean;
  pitch?: number;
  indentLeftPt?: number;
  indentRightPt?: number;
  firstLineIndentPt?: number;
  firstLineIndentChars?: number;
  spaceBeforePt?: number;
  spaceAfterPt?: number;
  tabStops?: { positionPt: number; align?: "center" | "right" }[];
  frame?: { fill?: string; ink?: string; width: number; dash: number; rounded: boolean };
}

export interface WsdPaper {
  width: number;
  height: number;
  margins: { left: number; right: number; top: number; bottom: number };
  columns: number;
  gap: number;
  size: number;
  chinese: string;
  latin: string;
  header?: WsdParagraph[][];
  footer?: WsdParagraph[][];
  hideFirst?: boolean;
}

const units = (pt: number) => Math.round(pt * 10160 / 72);
const color = (ink?: string) => ink && /^#[\da-f]{6}$/i.test(ink) ? 0xff000000 + parseInt(ink.slice(1), 16) : 0;
const tooLarge = () => new Error("文档内容超出 EE 导出范围，请拆分后再导出。");

// EE paints a run with its assigned face, without substituting missing
// mathematical glyphs. In particular U+2212 can otherwise be invisible.
const mathFont = "Cambria Math";
const mathSymbols = /([\u2032-\u2037ℂℍℕℙℚℝℤ\u2190-\u22ff\u27c0-\u27ff\u2900-\u2aff]+)/;

// Distances use tenths of a millimetre or negative hundredths of an em.
// The hanging flag moves the following lines, not the first one.
function distances(p: WsdParagraph, size: number) {
  const fixed = (pt = 0) => Math.max(0, Math.round(pt * 254 / 72));
  const chars = p.firstLineIndentChars;
  const first = chars === undefined ? p.firstLineIndentPt ?? 0 : chars * size;
  const value = chars === undefined ? fixed(Math.abs(first)) : -Math.round(Math.abs(chars) * 100);
  const left = (p.indentLeftPt ?? 0) + Math.min(0, first);
  const values = [value, fixed(left), fixed(p.indentRightPt), fixed(p.spaceBeforePt), fixed(p.spaceAfterPt)];
  if (values.some(value => !Number.isFinite(value) || Math.abs(value) > 32767)) throw tooLarge();
  return values;
}

function tabPositions(stops: WsdParagraph["tabStops"] = []) {
  if (stops.length > 255) throw tooLarge();
  return stops.map(({ positionPt, align }) => {
    const position = units(positionPt);
    if (!(position >= 0 && position <= 0xffffff)) throw tooLarge();
    return position | (align === "center" ? 1 : align === "right" ? 2 : 0) << 28;
  });
}

class Stream {
  private bytes = new Uint8Array(4096);
  private pos = 0;
  private reserve(n: number) {
    const total = this.pos + n;
    if (total > maxWsdFileBytes) throw new WsdOutputSizeError();
    if (total > this.bytes.length) {
      const buffer = new Uint8Array(Math.min(maxWsdFileBytes, Math.max(total, this.bytes.length * 2)));
      buffer.set(this.bytes);
      this.bytes = buffer;
    }
  }
  byte(n: number) { this.reserve(1); this.bytes[this.pos++] = n; return this; }
  word(n: number) { return this.byte(n).byte(n >>> 8); }
  int(n: number) { return this.word(n).word(n >>> 16); }
  raw(bytes: Uint8Array) { this.reserve(bytes.length); this.bytes.set(bytes, this.pos); this.pos += bytes.length; return this; }
  utf16(text: string) {
    for (let i = 0; i < text.length; i++) this.word(text.charCodeAt(i));
    return this;
  }
  string(text: string) {
    if (text.length >= 255) throw tooLarge();
    return this.word(0xfeff).byte(255).byte(text.length).utf16(text);
  }
  list<T>(items: T[], write: (value: T) => void, high = items.length - 1) {
    this.word(items.length);
    if (items.length) this.word(high);
    items.forEach((item, i) => { this.word(i); write(item); });
  }
  data() { return this.bytes.subarray(0, this.pos); }
  finish() { return this.int(this.pos + 8).int(-1).data().slice(); }
}

/** Keys are local to each dictionary and assigned in first-use order. */
class Pool<T> {
  values: T[] = [];
  private keys = new Map<string, number>();
  key(value: T) {
    const name = JSON.stringify(value);
    const found = this.keys.get(name);
    if (found !== undefined) return found;
    if (this.values.length >= 4096) throw tooLarge();
    const key = this.values.push(value) - 1;
    this.keys.set(name, key);
    return key;
  }
}

function header(out: Stream, paper: WsdPaper) {
  out.raw(new TextEncoder().encode("\0WSTUDIO")).int(0x02000837).int(0x100).int(0);
  // Empty document properties, including the author and the homework record.
  for (let i = 0; i < 8; i++) out.string("");
  out.int(0).int(0).byte(25);
  const math = "fzletter";
  const faces = [paper.latin, paper.chinese, math, math, math, math, "PM Extra", math, math, paper.latin, math];
  faces.forEach((face, i) => out.byte(face.length).utf16(face).word([0,0,0,2,2,0,0,0,3,2,2][i]));
  // Normal and nested equation metrics, punctuation and CJK line breaking.
  for (const n of [200,130,60,60,60,80,40,200,100,50,180,120,65,65,65,90,60,100]) out.word(n);
  out.int(0x465).word(20).int(0).int(0).int(0).int(15).word(122).word(700);
  out.byte(0).int(0).int(0);
}

function canvas(out: Stream, count: number) {
  out.word(0x2020).word(0xffff).word(16).word(1).int(0).int(0).int(0).int(0x1000).int(0).int(count);
  if (!count) out.int(0).int(0).int(0).int(0).byte(0);
}

function picture(out: Stream, key: number, width: number, height: number) {
  const w = units(width), h = units(height);
  out.word(0x40).int(0);
  canvas(out, 1);
  // One inline image, no crop, identity transform, neutral contrast and brightness.
  out.word(0x3908).word(0x1007).word(0x400).word(0xffff).word(0xa010).byte(0).word(3);
  out.int(400).int(400).int(w + 400).int(h + 400).int(0).int(0);
  out.int(0).byte(0x41).word(0).byte(255).word(key).int(0x808000).int(0);
  out.int(0).int(0).int(80).int(0);
  out.int(w >> 1).int(h >> 1).int(w >> 1).int(h >> 1).byte(0).int(0);
}

function paperDirectory(out: Stream, paper: WsdPaper) {
  const m = paper.margins;
  out.word(0).word(1).word(0).word(0).word(0x2080);
  for (const n of [paper.width, paper.height, m.left, m.top, m.right, m.bottom]) out.int(units(n));
  out.word(1200).word(1200).word(1);
  canvas(out, 0);
  out.word(0).word(1).word(0).word(0);
  out.int(0).int(0).int(6000).word(0x300).int(0xff01).byte(0);
  out.word(1).word(0).word(1);
  canvas(out, 0);
  // Running tables carry any requested page counters. Disable the separate master counter.
  out.word(0).int(0).word(39).word(0).word(20).word(50).string("#n");
}

function pageStart(out: Stream) {
  // Question settings. The answer visibility is always "show" because omitted
  // regions are never serialized. Font references all use the default run.
  out.int(0x11430a00).int(0x0a0a0a05).int(0x0020001e).int(0);
  for (let i = 0; i < 5; i++) out.word(0);
  out.int(0xff01).int(0).int(0xff01).int(0xff01).word(0x2713).word(0x2717);
  for (const value of ["(", ")", "", "．", "", ""]) out.string(value);
  out.word(200).word(150);
  // Visibility map, page directory, then one flowing text page.
  for (let i = 0; i < 8; i++) out.int(0);
  out.word(0xffff).word(0x7f00).word(0).word(0).word(1);
}

function pageEnd(out: Stream, paper: WsdPaper) {
  out.word(0).word(0).word(0).word(1).word(1).word(0).word(3000);
  const { columns, gap, margins } = paper;
  if (columns > 1) {
    const total = Math.round(units(paper.width - margins.left - margins.right) / 40);
    const space = Math.round(units(gap) / 40);
    out.byte(columns).int(total).int(0).byte(0).int(0).byte(3)
      .int(Math.max(1, Math.floor((total - space * (columns - 1)) / columns))).int(space);
  } else out.byte(0);
  out.int(0).word(0).word(400).word(0).word(400).word(0).int(units(paper.width - margins.left - margins.right)).int(0);
  // Last print settings, page number format and empty bookmark list.
  out.word(20).word(36).int(9).word(Math.round(units(paper.width) / 40)).word(Math.round(units(paper.height) / 40));
  for (const n of [50,50,150,150,200,200]) out.word(n);
  out.word(39).word(0).word(50).word(50).string("#n").int(0);
}

export function writeWsd(paper: WsdPaper, paragraphs: WsdParagraph[]): Uint8Array {
  if (![paper.latin, paper.chinese].every(name => name.length > 0 && name.length <= 31) ||
      paper.width <= paper.margins.left + paper.margins.right + (paper.columns - 1) * paper.gap ||
      paper.height <= paper.margins.top + paper.margins.bottom) throw new Error("请检查 EE 文档的字体、纸张和页边距。");
  const names = new Pool<string>();
  const fonts = new Pool<{ base: number; latin: number; bits: number; size: number; ink: number; background: number }>();
  const markers = new Pool<{ start: number; sub: boolean }>();
  const frames = new Pool<WsdParagraph["frame"]>();
  frames.key(undefined);
  const indents = new Pool<number[]>(), tabs = new Pool<number[]>();
  const cells = new Pool<CellAppearance>();
  const grid = { color: "#000000", widthPt: .5 };
  cells.key({});
  cells.key({ left: grid, top: grid, right: grid, bottom: grid });
  const styles = new Pool<{ frame: number; role: number; layout: number; series: number; spacing: number;
    indent: number; tabs: number; bullet: number }>();
  const pictures = new Map<Uint8Array, number>();
  let pictureBytes = 0;
  const body = new Stream();
  const font = (run: WsdText) => fonts.key({
    base: names.key(run.font || paper.chinese), latin: names.key(run.font || paper.latin),
    bits: (run.bold ? 1 : 0) | (run.italic ? 2 : 0) | (run.strike ? 0x10 : 0) |
      (run.underline ? run.wavy ? 0x1e00 : 0x1000 : 0) | (run.emphasis ? 0x8000 : 0) | (run.math ? 0x40000 : 0),
    size: Math.round(100 * (run.size || paper.size)),
    ink: color(run.color), background: color(run.background)
  });
  const normal = font({ text: "" }), math = font({ text: "", math: true });
  markers.key({ start: -1, sub: false });
  const align = { left: 0, justify: 1, center: 2, right: 3 };
  let lastMain = 0, lastSub = 0;
  function marker(p: WsdParagraph) {
    if (!p.number) return 0;
    // A continuous run uses one automatic marker, so inserting a question in
    // EE can renumber the rest. Only explicit jumps start a fresh sequence.
    const previous = p.sub ? lastSub : lastMain;
    if (p.sub) lastSub = p.number;
    else { lastMain = p.number; lastSub = 0; }
    return markers.key({ start: previous + 1 === p.number && previous ? 0 : p.number, sub: !!p.sub });
  }
  const style = (p: WsdParagraph) => styles.key({
    frame: frames.key(p.frame), role: p.role ?? 0, layout: align[p.align ?? "justify"] << 2, series: p.number ? p.sub ? 2 : 1 : 0,
    spacing: 0xe4 | ((p.firstLineIndentChars ?? p.firstLineIndentPt ?? 0) < 0 ? 3 : 0) | (p.pageBreak ? 0x1000 : 0),
    indent: indents.key(distances(p, p.parts.find(part => "text" in part)?.size ?? paper.size)), tabs: tabs.key(tabPositions(p.tabStops)),
    bullet: marker(p)
  });
  style({ parts: [] });

  function table(t: WsdTable, running = false) {
    if (!t.cells.length || t.widths.length > 100 || t.widths.length * t.heights.length > 10000) throw tooLarge();
    body.word(running ? 0x180 : 0x50).int(t.cells.length).word(t.widths.length).word(t.heights.length);
    for (const cell of t.cells) {
      box(cell.paragraphs, true);
      const key = t.borderless ? 0 : cell.style ? cells.key(cell.style) : 1;
      body.word(0).word(cell.x).word(cell.y).word(cell.right).word(cell.bottom).word(key);
      if (running) body.word(3000).byte(0);
    }
    if (running) body.int(0).int(0).int(0).word(0);
    else {
      const x = t.padding ? units(t.padding.horizontal) : 800, y = t.padding ? units(t.padding.vertical) : 200;
      body.int(0).word(x).word(y).word(x).word(y).word(0);
    }
    for (const size of [...t.widths, ...t.heights]) body.int(units(size));
    if (running) return;
    body.int(0).int(0).byte(t.header).int(t.align === "center" ? 0xa000 : t.align === "right" ? 0xb000 : 0x9000)
      .word(800).word(400).word(800).word(400).word(0xffff);
  }

  function line(parts: WsdInline[], depth = 0) {
    if (depth > 16) throw tooLarge();
    const runs: { length: number; key: number }[] = [];
    let text = "";
    for (const part of parts) {
      if (!("text" in part)) { text += "table" in part ? "\x06" : "\x08"; continue; }
      const value = part.text.replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b-\x1f]/g, "");
      if (!value) continue;
      text += value;
      const chunks = part.math ? [value] : value.split(mathSymbols);
      for (const [index, chunk] of chunks.entries()) {
        if (!chunk) continue;
        const useMathFont = part.math ? !part.font && !/\p{Script=Han}/u.test(chunk) : index % 2 === 1;
        const key = font(useMathFont ? { ...part, font: mathFont } : part), previous = runs.at(-1);
        if (previous?.key === key) previous.length += chunk.length;
        else runs.push({ key, length: chunk.length });
      }
    }
    if (text.length > 65535) throw tooLarge();
    body.word(runs[0]?.key ?? (depth ? math : normal)).int(text.length).utf16(text);
    for (const run of runs) body.word(run.length).word(run.key);
    for (const part of parts) {
      if ("template" in part) {
        const ruled = part.template === 0x17 && !!part.rules?.length;
        const key = part.color ? font({ text: "", math: true, color: part.color }) : math;
        body.word(part.template).word(key).word(part.mode | (ruled ? 0x8000 : 0)).byte(part.slots.length);
        part.slots.forEach((slot, i) => {
          const script = part.template === 0x16 && (i > 0 || !(part.mode & 16)) || part.template === 0x19 || part.template === 0x12 && i === 0 && part.slots.length === 2;
          let flags = script ? 0x13 : 0x10;
          if (part.template === 0x17 && part.alignment?.length) flags = part.alignment[i % part.alignment.length] << 4;
          if (part.template === 0x1e) flags = 0x98;
          if (part.template === 0x1f) flags = 0x1d;
          if (part.template === 0x30) flags = 0x18;
          body.word(flags).int(1);
          line(slot, depth + 1);
          body.word(0).word(0xffff).word(0);
        });
        if (part.template === 0x10) body.word(0);
        if (part.template === 0x1e) {
          if (part.baseCharacter?.length !== 1) throw new Error("请检查 EE 文档中的拼音标注。");
          body.utf16(part.baseCharacter);
        }
        if (part.template === 0x30) body.word(0xffff);
        if (ruled) {
          if (part.rules!.length > 255) throw tooLarge();
          body.byte(part.rules!.length);
          for (const rule of part.rules!) body.byte(rule);
        }
      } else if ("character" in part) {
        if (part.character.text.length !== 1 || part.marks.length > 16) throw tooLarge();
        body.word(0x22).word(font({ ...part.character, font: mathFont })).word(part.marks.length).utf16(part.character.text);
        for (const mark of part.marks) body.word(mark);
      } else if ("option" in part) body.word(0x27).word(normal).word(0x8000);
      else if ("field" in part) body.word(0x24).word(font(part.style)).word(part.field === "page" ? 1 : 4).int(0x3f800000).byte(1).word(49);
      else if ("table" in part) table(part.table);
      else if ("picture" in part) {
        let key = pictures.get(part.picture);
        if (key === undefined) {
          if (pictures.size >= 4096) throw tooLarge();
          pictureBytes += part.picture.length;
          checkWsdImageSize(part.picture.length, pictureBytes);
          key = pictures.size;
          pictures.set(part.picture, key);
        }
        picture(body, key, part.width, part.height);
      }
    }
  }

  function box(rows: WsdParagraph[], cell: boolean) {
    if (rows.length > (cell ? 100 : 50000)) throw tooLarge();
    body.word(cell ? 16 : 0).int(rows.length || 1);
    for (const p of rows.length ? rows : [{ parts: [] }]) {
      line(p.parts);
      const pitch = p.pitch ?? 150;
      body.word(style(p)).word(Math.min(50, Math.max(0, pitch - 100))).word(pitch).int(0).byte(0);
    }
    body.word(0xffff).byte(cell ? 0 : 1);
  }

  // The page is serialized first so unused fonts, images and styles have no
  // record in the file. All dictionaries precede the page on disk.
  const mask = (paper.header ? 1 : 0) | (paper.footer ? 2 : 0);
  const flagsPage = 0x1c | (paper.header ? 0x100 : 0) | (paper.footer ? 0x800 : 0) | (paper.hideFirst ? 0x240 : 0);
  body.word(0x2001).int(flagsPage).int(0x1900).int(0).int(0).int(0).byte(0).byte(mask);
  for (const running of [paper.header, paper.footer]) {
    if (!running) continue;
    body.byte(running.length === 2 ? 3 : 1);
    for (const cells of running) {
      const width = (paper.width - paper.margins.left - paper.margins.right) / cells.length;
      table({ cells: cells.map((p, x) => ({ x, y: 0, right: x + 1, bottom: 1, paragraphs: [p] })),
        widths: cells.map(() => width), heights: [0], borderless: true, header: 0 }, true);
    }
  }
  body.word(0);
  canvas(body, 0);
  body.int(0).int(0).int(0).int(0).int(0);
  body.word(0x380).int(1).word(1).word(1);
  box(paragraphs, false);
  const out = new Stream();
  header(out, paper);
  // Font, palette, cell, paragraph, numbering and fill pools, paper directory,
  // exam settings and print visibility. Variable pools have independent bits.
  const flags = 0x1301131c | (indents.values.length > 1 ? 0x20 : 0) | (tabs.values.length > 1 ? 0x40 : 0) |
    (frames.values.length > 1 ? 0x80 : 0) | (pictures.size ? 0x800 : 0);
  out.int(flags).int(flags);
  if (pictures.size) out.list([...pictures.keys()], image => out.int(0).int(image.length).raw(image).int(0));
  out.word(fonts.values.length);
  // EE uses an exclusive upper bound for face names. Other dictionaries
  // store the last assigned key, including the font runs that follow.
  out.list(names.values, name => out.string(name).string(name === "宋体" ? "SimSun" : ""), names.values.length);
  out.word(fonts.values.length - 1);
  fonts.values.forEach(({ base, latin, bits, ink, background, size }, i) => {
    out.word(i).word(0x820 | (bits ? 2 : 0) | (ink ? 4 : 0) | (background ? 8 : 0)).word(base);
    if (bits) out.int(bits);
    if (ink) out.int(ink);
    if (background) out.int(background);
    out.int(size).word(0).word(latin);
  });
  out.list([0], () => {
    out.int(0);
    for (const rgb of [0,0xffffff,0xeeece1,0x1f497d,0x4f81bd,0xc0504d,0x9bbb59,0x8064a2,0x4bacc6,0xf79646,0x0000ff,0x800080]) out.int(0xff000000 + rgb);
  });
  out.list(cells.values, cell => {
    const fill = color(cell.fill);
    const rules = [cell.left, cell.top, cell.right, cell.bottom];
    // Each 1 field introduces a new pen. The four fields start at
    // bits 0, 1, 3 and 5. No diagonal pen is needed.
    const mask = rules.reduce((bits, pen, i) => pen ? bits | [1, 2, 8, 32][i] : bits, 0);
    out.word(mask | (fill ? 0x4000 : 0));
    if (fill) out.int(fill);
    for (const pen of rules) if (pen)
      out.byte(1).byte(Math.max(1, Math.min(255, Math.round(pen.widthPt * 254 / 72)))).int(color(pen.color) || 0xff01);
  });
  if (indents.values.length > 1) out.list(indents.values, values => {
    out.byte(values.reduce((mask, value, i) => value ? mask | 1 << i : mask, 0));
    for (const value of values) if (value) out.word(value);
  });
  if (tabs.values.length > 1) out.list(tabs.values, stops => {
    out.byte(stops.length);
    for (const stop of stops) out.int(stop);
  });
  if (frames.values.length > 1) out.list(frames.values, frame => {
    if (!frame) { out.word(0); return; }
    const fill = color(frame.fill), border = frame.width > 0;
    out.word((fill ? 1 : 0) | (border ? 0x1b0 : 0) | 0x600);
    if (fill) out.int(fill);
    if (border) out.byte(frame.rounded ? 33 : 1).word(frame.dash).word(Math.min(5000, units(frame.width))).int(color(frame.ink) || 0xff01);
    out.word(600).word(400);
  });
  out.list(markers.values, ({ start, sub }) => {
    if (start < 0) out.byte(4).byte(2);
    else {
      out.byte((sub ? 0x67 : 0x47) | (start ? 8 : 0)).word(normal).word(0).byte(sub ? 2 : 0x80);
      if (start) out.word(start);
      if (sub) out.string("（");
      out.string(sub ? "）" : "．");
    }
  });
  out.list(styles.values, ({ role, layout, series, spacing, indent, tabs, bullet, frame }) => {
    out.byte(1 | (indent ? 2 : 0) | (tabs ? 4 : 0) | (bullet ? 8 : 0) | (frame ? 16 : 0))
      .byte(role).byte(layout).word(series).word(spacing);
    if (indent) out.word(indent);
    if (tabs) out.word(tabs);
    if (bullet) out.word(bullet);
    if (frame) out.word(frame);
  });
  out.list([0], () => out.byte(0));
  paperDirectory(out, paper);
  pageStart(out);
  out.raw(body.data());
  pageEnd(out, paper);
  return out.finish();
}
