import type { TextStyle, WordPageSettings, WordPrintMathRun, WordPrintTypography } from "../model";
import { symbolFontText } from "../wmf";
import type { Binary } from "./binary";
import { paperScale } from "./metrics";
import { StyleReader } from "./styleReader";

export interface Bullet {
  format?: number;
  attributes: number;
  gap: number;
  start: number;
  prefix: string;
  suffix: string;
  illustrated: boolean;
  edge?: number;
  font?: number;
}

export function readBullets(reader: StyleReader) {
  const { data } = reader;
  const version = data.byteLength >= 12 ? data.int(8) : 0;
  let legacyQuestions = false;
  const markers = reader.list((): Bullet => {
    const flags = reader.byte();
    const font = flags & 1 ? reader.word() : undefined;
    let format = flags & 2 ? reader.word() : undefined;
    let attributes = flags & 4 ? reader.byte() : version && version < 0x0109092d ? 1 : 0;
    const early = version && version < 0x01050206;
    let first = !(flags & 8) ? 0 : !early && version && version < 0x0107010e ? reader.byte() : reader.word();
    // The marker's trailing space counts towards its minimum width.
    // Early files have a reserved word in place of the percentage.
    if (early && (flags & 16)) reader.word();
    const gap = !early && (flags & 16) ? reader.byte() / 100 : .2;
    const prefix = flags & 32 ? reader.string(1024) : "";
    const suffix = flags & 64 ? reader.string(1024) : "";
    let edge = flags & 128 ? reader.word() : 65535;
    // Older streams stored the continuation bits in the start value.
    // Migrate the old sentinels before unpacking those bits.
    if (version && version < 0x0109092d) {
      if (format === 127) first = 4;
      else if ((format ?? 32) >= 32) first = 0;
      else if (version < 0x0109072a) first = first === 65535 ? 0 : first === 0 ? 0x8000 : first & 0xbfff;
    }
    if (version && version < 0x0200012f) {
      // The old last word signalled exam numbering for the remainder
      // of the dictionary. It was not an edge style reference.
      if (flags & 128) {
        legacyQuestions = true;
        edge = 65535;
      }
      if (legacyQuestions && (attributes & 128)) attributes |= 8;
      if (format === 127 && !(attributes & 0xc0)) format = 31;
      attributes = (attributes & 15) | (first & 0xf000) >> 8;
      first &= 0xfff;
    } else if (version && version < 0x02000735) first &= 0x7fff;
    return { font, format, attributes, gap, start: first, prefix, suffix,
      illustrated: edge !== 65535, edge: edge === 65535 ? undefined : edge };
  });
  return { markers, legacyQuestions };
}

/** Older streams can lack a sheet directory. In that case accept only
 * a complete marker dictionary ending at the paragraph styles. */
export function bullets(data: Binary, end: number) {
  let budget = 16384;
  for (let start = end - 7; start >= Math.max(0, end - 65536) && budget > 0; start--) {
    if (data.word(start + 4) !== 0) continue;
    const count = data.word(start), last = data.word(start + 2);
    if (!count || count > last + 1 || last > 4096 || start + 4 + count * 3 > end) continue;
    const reader = new StyleReader(data, start, end);
    try {
      const result = readBullets(reader);
      if (reader.pos === end && result.markers.has(last)) return { ...result, start };
    } catch { /* Not a complete dictionary. */ }
    budget -= Math.max(1, (reader.pos - start) / 3);
  }
  return { markers: new Map<number, Bullet>(), legacyQuestions: false, start: 0 };
}

/** The document-wide type settings follow the document properties. */
export function printTypography(data: Binary): WordPrintTypography | undefined {
  try {
    if (data.legacyPages) return;
    const reader = new StyleReader(data, 20, data.byteLength);
    readDocumentFields(reader);
    return readFontSettings(reader);
  } catch { return; }
}

/** Keep offsets rather than copying document or homework properties
 * into the model. Only a visible field requests its corresponding text. */
export function readDocumentFields(reader: StyleReader) {
  const { data } = reader, version = data.int(8);
  const properties = new Map<number, { at: number; length: number }>();
  function entry(key?: number) {
    const length = reader.skipString();
    if (key && length) properties.set(key, { at: reader.pos - 2 * length, length });
  }
  if (!data.legacyPages) entry();
  // Title, subject, two unused properties, author, unused, department.
  for (const key of [0x20, 0x40, 0, 0, 0x10, 0, 0x80]) entry(key);
  let student = 0;
  if (version >= 0x01090125 && reader.int() & 32) {
    reader.take(16);
    student = reader.int();
    entry(0x101);
  }
  if (!data.legacyPages) reader.take(5);
  return (field: number) => {
    const value = properties.get(field);
    if (value && value.length <= 65535) {
      const text = data.text(value.at, value.length).split("\0", 1)[0];
      if (text) return text;
    }
    switch (field) {
      case 0x10: return "作者(未填写)";
      case 0x20: return "文档标题(未命名)";
      case 0x40: return "文档主题(未填写)";
      case 0x80: return "部分(未填写)";
      case 0x101: return "张三李四";
      case 0x102: {
        const grade = student >> 16 & 15, group = student >> 12 & 15;
        return grade && group ? ` ${grade} 年 ${group} 班` : " X 年 X 班";
      }
      case 0x103: return student & 4095 ? ` ${student & 4095} ` : " XX  ";
    }
  };
}

export function mathFace(text: string, settings?: WordPrintTypography) {
  if (!settings || !text) return;
  if (/^[a-zA-Z]{2,}$/.test(text)) return settings.functionFace;
  if (/^[A-Z]$/.test(text)) return settings.capitalFace ?? settings.variableFace;
  if (/^[a-z]$/.test(text)) return settings.variableFace;
  if (/^[α-ω]$/.test(text)) return settings.greekFace;
  if (/^[Α-Ω]$/.test(text)) return settings.greekCapitalFace;
  if (/^[0-9]$/.test(text)) return settings.numberFace;
}

export function readFontSettings(reader: StyleReader): WordPrintTypography {
  const { data } = reader, version = data.int(8);
  let p = reader.pos;
  const faces: WordPrintMathRun["face"][] = [];
  for (let i = 0; i < 11; i++) {
    const n = data.byte(p);
    if (n > 32) throw new RangeError();
    const name = data.text(p + 1, n);
    if (name === "FS Math Type" || name === "fzletter" || name === "Times New Roman") faces[i] = name;
    p += 3 + 2 * n;
  }
  // All revisions store eleven entries. The older capital slot was
  // reserved and is populated from the lowercase Greek style on load.
  if (version < 0x02000735) faces[10] = faces[4];
  // The second size list applies inside an equation box.
  const script = data.word(p + 6), nested = data.word(p + 26);
  const side = data.word(p + 8), nestedSide = data.word(p + 28);
  const small = data.word(p + 10), boxed = data.word(p + 30);
  const arrow = data.word(p + 14);
  const columns = data.word(p + 16), rows = data.word(p + 18);
  p += 36 + (version < 0x01090528 ? data.legacyPages ? 4 : 8 : 0);
  const flags = data.int(p), tolerance = data.word(p + 4);
  p += 18 + (version >= 0x02000735 ? 4 : 0);
  const wide = (flags & 0x8000) || (version <= 0x0200002e && (data.int(p - 4) & 16));
  const punctuation = version >= 0x01060208;
  const mode = punctuation ? data.word(p) & 3 : 0, minimum = punctuation ? data.word(p + 2) : 1000;
  if (minimum > 1000 || script < 10 || script > 200 || nested < 10 || nested > 200) throw new RangeError();
  reader.take(p + (punctuation ? 4 : 0) - reader.pos);
  return { punctuation: (["full", "compact", "mixed", "center"] as const)[mode],
    minimumWidth: minimum / 1000, functionFace: faces[2], variableFace: faces[3], capitalFace: faces[10],
    greekFace: faces[4], greekCapitalFace: faces[5], numberFace: faces[7], script: script / 100, nestedScript: nested / 100,
    sideLimit: side >= 10 && side <= 200 ? side / 100 : undefined,
    nestedSideLimit: nestedSide >= 10 && nestedSide <= 200 ? nestedSide / 100 : undefined,
    arrowWidth: arrow >= 10 && arrow <= 2000 ? arrow / 100 : undefined,
    smallFraction: small >= 10 && small <= 200 ? small / 100 : undefined,
    boxFraction: boxed >= 10 && boxed <= 200 ? boxed / 100 : undefined,
    denominatorGap: wide ? .2 : .125, fenceTolerance: tolerance <= 1000 ? tolerance / 100 : undefined,
    fenceModes: flags & 255,
    matrixColumnGap: columns <= 1000 ? columns / 100 : undefined,
    matrixRowGap: rows <= 1000 ? rows / 100 : undefined };
}

interface FontFaces { base: number; cjk?: number; latin?: number }
/** Each font has a mask of optional properties. Size and offset share
 * the final offset field. When the directory is unavailable the palette
 * following the last key provides an independent boundary check. */
export function characterStyles(data: Binary, end: number, reader?: StyleReader, withPalette = true, withFonts = true) {
  const empty = { symbolFaces: new Map<number, string>(), baseFaces: new Map<number, string>(), latinFaces: new Map<number, WordPrintMathRun["face"]>(), tabs: new Map<number, number>(), math: new Map<number, WordPrintMathRun["face"]>(), runs: new Map<number, TextStyle>(), fonts: new Map<number, TextStyle>(), palettes: new Map<number, string[]>(), edgeStart: 0, inks: new Map<number, number>(), backgrounds: new Map<number, number>(), questionEnd: 0 };
  if (!reader && data.byte(8) < 0x30) return empty;
  const count = withFonts ? reader?.word() : 0;
  if (reader && !count) {
    if (withPalette) empty.palettes = readPalettes(reader);
    return empty;
  }
  const names = reader && readFaceNames(reader);
  let budget = 16384;
  const floor = reader?.pos ?? Math.max(20, end - 131072);
  for (let start = reader?.pos ?? end - 24; start >= floor && budget > 0; start--) {
    if (!reader && (data.word(start + 2) !== 0 || (data.word(start + 4) & ~0x1000) !== 0x800)) continue;
    const last = data.word(start);
    if (count === undefined ? !last || last > 4096 : count > last + 1 || count > 8192) continue;
    const runs = new Map<number, TextStyle>();
    const math = new Map<number, WordPrintMathRun["face"]>();
    const symbols = new Set<number>();
    const fonts = new Map<number, TextStyle>();
    const faces = new Map<number, FontFaces>();
    const inks = new Map<number, number>();
    const backgrounds = new Map<number, number>();
    const tabs = new Map<number, number>();
    let p = start + 2, previous = -1;
    while (p + 6 <= end && previous < last && (count === undefined || fonts.size < count) && --budget >= 0) {
      const key = data.word(p), flags = data.word(p + 2);
      if (key <= previous || key > last || (flags & ~0x7f7e)) break;
      previous = key;
      const face: FontFaces = { base: data.word(p + 4) };
      faces.set(key, face);
      p += 6;
      const style: TextStyle = {}, print: TextStyle = {};
      if (flags & 2) {
        if (p + 4 > end) break;
        const emphasis = data.int(p);
        const mode = emphasis & 0x1c0000;
        if (mode === 0x40000) math.set(key, undefined);
        if (mode === 0x80000) symbols.add(key);
        if (emphasis & 1) style.bold = true;
        if (emphasis & 2) style.italic = true;
        if (emphasis & 0x30) style.strike = true;
        if (emphasis & 0x1000) style.underline = true;
        if ((emphasis & 0x1e00) === 0x1e00) style.wavy = true;
        if (emphasis & 0x8000) style.emphasis = true;
        // The high word also specifies inherited emphasis. A math
        // character can explicitly override an italic paragraph font.
        if (emphasis & 0x10000) print.bold = true;
        if (!(emphasis & 0x1c0000) && (emphasis & 0x20000)) print.italic = true;
        p += 4;
      }
      if (flags & 4) {
        if (p + 4 > end) break;
        const color = data.ink(p) >>> 0;
        inks.set(key, color);
        if (color === 0xff02) print.color = "#ffffff";
        else if (color > 0xff000000 && color < 0xffffffff) style.color = "#" + color.toString(16).slice(2);
        p += 4;
      }
      if (flags & 8) {
        if (p + 4 > end) break;
        backgrounds.set(key, data.ink(p));
        p += 4;
      }
      if (flags & 16) p += 4;
      if (flags & 32) {
        if (p + 4 > end) break;
        const size = data.int(p);
        if (size >= 500 && size <= 7200) style.size = size / 75;
        p += 4;
      }
      if (flags & 48) p += 2;
      if (flags & 64) {
        tabs.set(key, data.word(p));
        p += 2;
      }
      for (let mask = 256; mask <= 2048; mask *= 2) if (flags & mask) {
        if (mask === 1024 && p + 2 <= end) face.cjk = data.word(p);
        if (mask === 2048 && p + 2 <= end) face.latin = data.word(p);
        p += 2;
      }
      if (flags & 4096) p += 4;
      if (flags & 8192) p += 2;
      if (flags & 16384) p += 2;
      if (Object.keys(style).length) runs.set(key, style);
      fonts.set(key, { ...style, ...print });
    }
    if (reader ? fonts.size === count && p <= end :
        previous === last && p + 17 <= end && data.word(p) > 0 && data.int(p + 9) === 0 && data.int(p + 13) === -1) {
      // Preserve direct text formatting for editable runs. Local font
      // substitutions and inherited defaults are specific to rendering.
      const { names: families, mathFaces, encoded, questionEnd } = names ?? faceNames(data, start);
      const baseFaces = new Map<number, string>(), symbolFaces = new Map<number, string>();
      const latinFaces = new Map<number, WordPrintMathRun["face"]>();
      for (const [key, face] of faces) {
        // An empty line has no character to select a fallback alphabet.
        const symbol = encoded.get(face.base);
        if (symbol) symbolFaces.set(key, symbol);
        const primary = families.get(face.base) ?? mathFaces.get(face.base);
        if (primary) baseFaces.set(key, primary);
        const alphabet = mathFaces.get(face.latin ?? face.base);
        if (alphabet) latinFaces.set(key, alphabet);
        // An explicit symbol run uses its own base face. Its CJK and
        // Latin slots describe the surrounding prose, even for digits.
        const base = families.get(face.base) === "Times New Roman" ? "Times New Roman" : mathFaces.get(face.base);
        if (math.has(key) || (symbols.has(key) && base)) math.set(key, base);
        const latin = families.get(face.latin === 0xffff ? face.base : face.latin ?? face.base);
        // A separate CJK face can be unavailable while the Latin one
        // exists. Retain a Chinese fallback for both text and line metrics.
        const cjk = face.cjk === 0xffff ? undefined : face.cjk;
        const font = families.get(cjk ?? face.base) ?? (cjk !== undefined && latin ? "宋体" : undefined);
        const style = fonts.get(key)!;
        if (font) style.font = font;
        if (latin !== font && (latin === "Times New Roman" || latin === "Arial")) style.latinFont = latin;
        if (!Object.keys(style).length && !inks.has(key)) fonts.delete(key);
      }
      reader?.take(p - start);
      const palettes = !withPalette ? new Map<number, string[]>() :
        reader ? readPalettes(reader) : colorPalettes(data, p, end);
      return { runs, fonts, palettes, inks, backgrounds, tabs, baseFaces, latinFaces, symbolFaces, math, questionEnd, edgeStart: palettes.size ? p + 4 + palettes.size * 54 : 0 };
    }
  }
  if (reader) throw new RangeError();
  return empty;
}

export function paperRectangle(data: Binary, p: number): WordPageSettings | undefined {
  const [width, height, left, top, right, bottom] = Array.from({ length: 6 }, (_, i) => data.int(p + 4 * i) * paperScale);
  if (width < 96 || height < 96 || width > 2200 || height > 2200 || Math.min(left, top, right, bottom) < 0 ||
      left + right >= width || top + bottom >= height) return;
  return { width, height, left, top, right, bottom };
}

/** A text master records its paper rectangle in 1/400 mm, immediately
 * followed by the drawing canvas. Keys need not follow section order. */
export function paperSettings(data: Binary, from: number, end: number) {
  const result: { key: number; start: number; page: WordPageSettings }[] = [];
  if (!from) return result;
  for (let p = Math.max(4, from + 2); p + 36 <= end; p++) {
    if (data.word(p - 2) !== 0x2080 || data.word(p + 30) !== 0x2020 || data.word(p + 32) !== 65535) continue;
    const page = paperRectangle(data, p);
    if (!page || page.left + page.right > page.width * 0.6 || page.top + page.bottom > page.height * 0.6) continue;
    if (result.length >= 256) return [];
    result.push({ key: data.word(p - 4), start: p + 30, page });
  }
  return result;
}

// These faces have their own family names. Substituting a differently
// encoded edition by name would bypass the document's CJK fallback.
export const legacyCjkFaces: ReadonlyMap<string, string> = new Map([
  ["仿宋_GB2312", "FangSong_GB2312"], ["楷体_GB2312", "KaiTi_GB2312"],
  ["方正兰亭粗黑_GBK", "FZLanTingHei-B-GBK"], ["方正大黑简体", "FZDaHei-B02S"]
]);

// The font table ends in a sequence of paired localized and Latin names.
// Only use known local font families. Never load a font from the document.
const familyNames: Record<string, string> = {
  "宋体": "宋体", "SimSun": "宋体", "黑体": "黑体", "SimHei": "黑体",
  "新宋体": "宋体", "NSimSun": "宋体",
  "仿宋": "仿宋", "华文仿宋": "仿宋", "FangSong": "仿宋",
  "楷体": "楷体", "华文楷体": "楷体", "KaiTi": "楷体",
  "华文中宋": "华文中宋", "STZhongsong": "华文中宋", "华文新魏": "华文新魏", "STXinwei": "华文新魏",
  "微软雅黑": "微软雅黑", "微软雅黑 Light": "微软雅黑", "Microsoft YaHei": "微软雅黑",
  "Times New Roman": "Times New Roman", "Arial": "Arial", "Cambria Math": "Cambria Math"
};
for (const [local, latin] of legacyCjkFaces) familyNames[local] = familyNames[latin] = local;

// Only the original base face identifies a legacy symbol byte. The
// CJK/Latin fallback faces can be ordinary text fonts in the same run.
export function decodeSymbolRun(value: string, symbolFace?: string) {
  if (!symbolFace || !/[\uf000-\uf0ff]/.test(value)) return value;
  const decode = symbolFontText(symbolFace);
  return decode ? value.replace(/[\uf000-\uf0ff]/g, c => decode(Uint8Array.of(c.charCodeAt(0) & 255)) ?? c) : value;
}

function faceTable() {
  const encoded = new Map<number, string>();
  const names = new Map<number, string>();
  const mathFaces = new Map<number, WordPrintMathRun["face"]>();
  const add = (id: number, local: string, latin: string) => {
    for (const name of [local, latin]) {
      if (symbolFontText(name)) encoded.set(id, name);
      if (name === "FS Math Type" || name === "fzletter" || name === "PM Extra") mathFaces.set(id, name);
    }
    const font = [local, latin].find(n => Object.hasOwn(familyNames, n));
    if (font) names.set(id, familyNames[font]);
  };
  return { names, mathFaces, encoded, add };
}

function readFaceNames(reader: StyleReader) {
  const { names, mathFaces, encoded, add } = faceTable();
  const questionEnd = reader.pos - 2;
  const paired = reader.limit < 12 || !reader.data.legacyPages;
  reader.list(id => add(id, reader.string(512), paired ? reader.string(512) : ""), 4096, true);
  return { names, mathFaces, encoded, questionEnd };
}

function faceNames(data: Binary, end: number) {
  const { names, mathFaces, encoded, add } = faceTable();
  let p = end, questionEnd = 0;
  const prev = () => {
    for (let n = 0; n <= 100 && p >= n * 2 + 4; n++) {
      const at = p - 4 - n * 2;
      if (data.word(at) !== 0xfeff || data.byte(at + 2) !== 255 || data.byte(at + 3) !== n) continue;
      p = at;
      return data.text(at + 4, n);
    }
  };
  try {
    for (let i = 0; i < 512 && p > 10; i++) {
      const latin = prev(), local = prev();
      if (latin === undefined || local === undefined || p < 2) break;
      p -= 2;
      const id = data.word(p);
      // The preceding question list ends before the three font list words.
      if (!id && p >= 6 && data.word(p - 4) === i + 1) questionEnd = p - 6;
      add(id, local, latin);
    }
  } catch { /* The optional name list is independent of run formatting. */ }
  return { names, mathFaces, encoded, questionEnd };
}

export function readPalettes(reader: StyleReader) {
  return reader.list(() => {
    reader.int();
    const colors: string[] = [];
    for (let j = 0; j < 12; j++) {
      const value = reader.int() >>> 0;
      if (value >>> 24 !== 255) throw new RangeError();
      colors.push("#" + value.toString(16).slice(2));
    }
    return colors;
  }, 256);
}

function colorPalettes(data: Binary, p: number, end: number) {
  try {
    const palettes = readPalettes(new StyleReader(data, p, end));
    if (palettes.size && palettes.has(data.word(p + 2))) return palettes;
  } catch { /* Unconfirmed dictionary in a stream without a directory. */ }
  return new Map<number, string[]>();
}

export function schemeColor(base: string, adjustment: number) {
  const amount = Math.min(100, adjustment & 127);
  return base.replace(/[0-9a-f]{2}/gi, channel => {
    const value = parseInt(channel, 16);
    const adjusted = adjustment & 128 ? value * (100 - amount) / 100 : value + (255 - value) * amount / 100;
    return Math.floor(adjusted).toString(16).padStart(2, "0");
  });
}

/** A nonzero high byte denotes an explicit ARGB value. Only palette
 * references move opacity to byte one and use byte two for shading. */
export function inkOpacity(ink: number) {
  return ((ink >>> 24) || ((ink >>> 8) & 255)) / 255;
}

export function printColor(ink: number, { palette, theme }: { palette: string[]; theme: string }) {
  if (ink >>> 24) return "#" + (ink & 0xffffff).toString(16).padStart(6, "0");
  const slot = ink & 15;
  if (!(ink & 0xff00) || slot < 1 || slot > 12) return "#171717";
  const base = palette[slot - 1] ?? (slot === 1 ? "#000000" : slot === 2 ? "#ffffff" : slot === 10 ? theme : "#171717");
  return schemeColor(base, (ink >>> 16) & 255);
}
