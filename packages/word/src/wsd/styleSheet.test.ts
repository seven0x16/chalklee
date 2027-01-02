import { describe, expect, it } from "vitest";
import { Binary } from "./binary";
import { parseWsd } from "./document";
import { hasDocumentEnd, hasLegacyPrintRecord } from "./pageList";
import { readGuideGrid, readPageRecord } from "./pageRecords";
import { readPictures } from "./pictures";
import { readCellStyles } from "./cellStyles";
import { readDimensionStyles } from "./dimensionStyles";
import { paperScale, readIndents, readParagraphDetails } from "./metrics";
import { readLineBreaks } from "./lineBreaks";
import { readColumns } from "./columns";
import { columnOffset } from "./choices";
import { StyleReader } from "./styleReader";
import { readStyleSheet } from "./styleSheet";
import { characterStyles, readBullets, readDocumentFields, readFontSettings } from "./styles";
import { writeWsd } from "./write";

const word = (v: number) => [v & 255, v >>> 8 & 255];
const int = (v: number) => [...word(v), ...word(v >>> 16)];
const zero = (n: number) => Array(n).fill(0);
const str = (s: string) => [255, 254, 255, s.length, ...Buffer.from(s, "utf16le")];
const line = (s: string, objects: number[] = []) => {
  const length = s.replace(/[\x04-\x08]/g, "").length;
  return [...word(5), ...int(s.length), ...Buffer.from(s, "utf16le"), ...(length ? [...word(length), ...word(5)] : []), ...objects];
};
const section = (row: number[]) => [...word(0x380), ...int(1), ...word(1), ...word(1), ...word(0),
  ...int(1), ...row, ...word(29), ...word(50), ...word(150), ...zero(5), ...word(65535), ...int(0)];
const pool = (bytes: number[]) => [...word(1), ...word(30), ...word(7), ...int(-1), ...int(bytes.length), ...bytes, ...int(0)];

function documentWithSheet(row: number[], pageStream?: number[], alignment = 2, spacing = 0x1e4, caps?: number[], vertical = 0, strings?: number[]) {
  const flags = (strings ? 2 : 0) | (caps ? 0x2080 : 0) | 0x4000 | 0x800 | 512 | 4 | (pageStream ? 0x03001000 : 0);
  const header = [0, ...Buffer.from("WSTUDIO"), ...int(0x02000837), ...int(0x120), ...int(0),
    ...Array(8).fill(str("")).flat(), ...int(0), ...zero(5 + 11*3), ...Array(18).fill(word(100)).flat(),
    ...zero(22), ...word(0x7a), ...word(500), 0, ...word(2), ...word(1), ...word(2), ...zero(6), ...zero(6)];
  const fonts = [...word(1), ...word(1), ...word(496), ...word(3), ...str("宋体"), ...str("SimSun"),
    ...word(5), ...word(5), ...word(32), ...word(3), ...int(1200), ...word(0)];
  const box = [...word(1), ...word(7), ...word(7), ...word(2 | (20 << 8)), ...word(80), ...[100, 120, 60, 40].flatMap(word),
    ...int(0xff01), ...int(0xffff0000)];
  const paragraphs = [...word(2), ...word(29), ...word(2), 0, 0, 0, 0, 0,
    ...word(29), caps ? 49 : 1, 0, alignment << 2 | vertical, 0, 0, ...word(spacing), ...caps ? [...word(7), ...word(9)] : []];
  const bytes = [...header, ...int(flags), ...int(flags), ...pool(section(line("资源"))),
    ...strings ?? [], ...fonts, ...box, ...caps ?? [], ...paragraphs, ...pageStream ?? section(row)];
  return { bytes: Uint8Array.from([...bytes, ...int(bytes.length + 8), ...int(-1)]), mask: header.length };
}

const canvas = [...word(0x2020), ...word(65535), ...word(16), ...zero(22), ...int(0), ...zero(9)];
const background = (fill: number) => [...word(1), ...canvas, ...word(fill)];
const cell = (rows: (string | number[])[], columns: number[] = [0]) => [...word(0), ...int(rows.length),
  ...rows.flatMap(s => [...typeof s === "string" ? line(s) : s, ...word(29), ...word(50), ...word(150), ...zero(5)]),
  ...word(65535), 1, ...word(0), ...[0, 0, 1, 1, 0, 3000].flatMap(word), ...columns, ...zero(14), ...int(50000), ...int(2000)];
const body = (rows: (string | number[])[], options: { flags?: number; fill?: number; columns?: number[]; header?: string; parts?: number[]; number?: number } = {}) => [
  ...word(0x2001), ...int((options.flags ?? 24) | (options.header ? 0x100 : 0)), ...word(42), ...word(options.fill ?? 0), ...zero(4), 1, ...word(0x7532),
  ...options.parts ?? (options.header ? [1, 1, ...word(0x180), ...int(1), ...word(1), ...word(1), ...cell([options.header])] : [0]),
  ...word(options.number ?? 1), ...canvas, ...zero(20), ...word(0x380), ...int(1), ...word(1), ...word(1), ...cell(rows, options.columns)
];
function bound(...bodies: number[][]) { return boundWithSpacing(0x1e4, ...bodies); }
function boundWithSpacing(spacing: number, ...bodies: number[][]) {
  return boundPaper(1, spacing, bodies);
}
function boundPaper(backgroundKey: number, spacing: number, bodies: number[][], caps?: number[], vertical = 0, strings?: number[], settings = zero(18)) {
  const fills = [0xff113355, 0xff22bb66, 0xffaa5500, 0xff445566];
  const format = (key: number, fill: number) => [...word(key), ...background(fill), ...int(0), ...word(0x26), ...word(5), ...zero(4), ...str("第#n页")];
  return documentWithSheet([], [
    ...word(5), ...word(4), ...word(0), 0, ...fills.flatMap((c, i) => [...word(i + 1), 1, 255, ...int(c)]),
    ...word(42), ...word(1), ...word(6), ...word(6), ...word(0x2080),
    ...[60000, 40000, 5000, 4000, 5000, 4000].flatMap(int),
    ...word(-200), ...word(600), ...background(backgroundKey), ...word(0), ...word(0), ...settings,
    3, ...background(2), ...background(0), ...word(2), ...format(11, 3), ...format(42, 0),
    ...zero(8), ...word(bodies.length), ...bodies.flat(), ...zero(32), ...str("·#n·"), ...int(0)
  ], 2, spacing, caps, vertical, strings).bytes;
}

describe("EE style directory", () => {
  it("reads the tab anchor independently of the leader", () => {
    const bytes = Uint8Array.from([...word(1), ...word(3), ...word(3), 3, ...int(1500 | 2 << 24),
      ...int(2000 | 0x10 << 24), ...int(3000 | 0x21 << 24)]);
    const input = new StyleReader(new Binary(bytes), 0, bytes.length);
    expect(readParagraphDetails(input, 0x40).tabs.get(3)).toEqual([
      { position: 1500 * paperScale, align: "left", leader: "hyphen" },
      { position: 2000 * paperScale, align: "center", leader: undefined },
      { position: 3000 * paperScale, align: "right", leader: "dot" }
    ]);
  });

  it("assigns mathematical glyphs a face with a minus sign, including in mixed prose", () => {
    const bytes = writeWsd({
      width: 595, height: 842, margins: { left: 36, top: 36, right: 36, bottom: 36 },
      columns: 1, gap: 0, size: 12, chinese: "宋体", latin: "Times New Roman"
    }, [{ parts: [{ text: "若−1" }, { text: "x∉ℚ", math: true }] }]);
    const { sheetStyles } = readStyleSheet(new Binary(bytes))!;
    const offset = Buffer.from(bytes).indexOf(Buffer.from("若−1x∉ℚ", "utf16le"));
    expect(offset).toBeGreaterThan(0);
    const reader = new StyleReader(new Binary(bytes), offset + 12, bytes.length);
    const runs = Array.from({ length: 4 }, () => [reader.word(), sheetStyles.baseFaces.get(reader.word())]);
    expect(runs).toEqual([[1, "宋体"], [1, "Cambria Math"], [1, "宋体"], [3, "Cambria Math"]]);
  });

  it("exports a face-name bound above every key, even when fonts share a family", () => {
    const bytes = writeWsd({
      width: 595, height: 842, margins: { left: 36, top: 36, right: 36, bottom: 36 },
      columns: 1, gap: 0, size: 12, chinese: "宋体", latin: "Times New Roman"
    }, [{ parts: [{ text: "题目" }, { text: "正文", font: "楷体" }, { text: "重点", font: "楷体", bold: true }] }]);
    // The import reader tolerates an inclusive bound, but EE rejects it.
    // Check the serialized directory before any fallback or normalization.
    const reader = new StyleReader(new Binary(bytes), 20, bytes.length - 8);
    readDocumentFields(reader);
    readFontSettings(reader);
    readLineBreaks(reader);
    reader.take(8); // two directory masks, no pictures or string resources
    const runs = reader.word(), count = reader.word(), bound = reader.word();
    const names = [];
    for (let i = 0; i < count; i++) {
      expect(reader.word()).toBeLessThan(bound);
      names.push(reader.string());
      reader.skipString();
    }
    expect(names.sort()).toEqual(["宋体", "Times New Roman", "楷体"].sort());
    expect(reader.word()).toBe(runs - 1);
  });

  it("distinguishes RGB cell colors from unset style inks in the same early directory", () => {
    const bytes = Uint8Array.from([...zero(8), ...int(0x01050005), ...word(1), ...word(0), ...word(0),
      ...word(0x4001), ...int(0), 1, 3, ...int(0x207070), ...int(0x207070), ...int(0x01b201), ...word(77)]);
    const reader = new StyleReader(new Binary(bytes), 12, bytes.length);
    const cell = readCellStyles(reader).get(0)!;
    expect(cell.fill).toBe(0xff01);
    expect(cell.rules[0]).toMatchObject({ type: 1, width: 3, ink: 0xff207070 });
    expect(reader.ink()).toBe(0);
    expect(reader.ink()).toBe(0xb201);
    expect(reader.word()).toBe(77);
  });
  it("resolves document and homework properties only at the corresponding automatic fields", () => {
    const keys = [0x10, 0x20, 0x40, 0x80, 0x101, 0x102, 0x103];
    const fields = keys.flatMap(k => [...word(0x24), ...word(5), ...word(k), ...int(0x3f800000), 1, ...word(65)]);
    const { bytes } = documentWithSheet(line("\x08".repeat(keys.length) + "末", fields));
    const properties = ["保留", "单元练习", "几何", "无关", "", "甲", "", "备课组"].flatMap(str);
    const header = [...bytes.slice(0, 20), ...properties, ...int(32), ...zero(16), ...int(8 << 16 | 3 << 12 | 123),
      ...str("乙"), ...bytes.slice(20 + 8 * 4 + 4, -8)];
    const doc = parseWsd(Uint8Array.from([...header, ...int(header.length + 8), ...int(-1)]));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      { text: "甲" }, { text: "单元练习" }, { text: "几何" }, { text: "备课组" },
      { text: "乙" }, { text: " 8 年 3 班" }, { text: " 123 " }, { text: "末" }
    ] });
    expect(JSON.stringify(doc)).not.toContain("无关");
  });

  it("resolves sparse bookmark keys without displaying the string pool or interrupting a run", () => {
    const entry = (key: number, name: string) => [...int(name.length), ...word(key), ...Buffer.from(name, "utf16le")];
    const strings = [...int(3), ...int(802), ...entry(1, "未使用"), ...entry(5, "起点"), ...entry(801, "终点𝑥\0")];
    const row = line("前\x04文\x04后\x04", [5, 92, 801].flatMap(id => [...word(0x82), ...word(id)]));
    const { bytes } = documentWithSheet(row, undefined, 2, 0x1e4, undefined, 0, strings);
    expect(parseWsd(bytes).sections[0].blocks).toMatchObject([
      { bookmarks: ["起点", "终点𝑥"], inlines: [{ text: "前文后" }] }
    ]);
  });

  it("keeps a header cell's column settings separate from the next cell, footer and document body", () => {
    const columns = [2, ...int(600), ...int(0), 1, ...int(0xff01), 2, ...int(200), ...int(360), ...int(40)];
    const first = cell(["甲", "乙"], columns).slice(0, -22);
    const second = cell(["丙"]).slice(0, -22);
    second.splice(-13, 6, ...word(1), ...word(0), ...word(2));
    const header = [...word(0x180), ...int(2), ...word(2), ...word(1), ...first, ...second,
      ...zero(14), ...int(24000), ...int(26000), ...int(2000)];
    const footer = [...word(0x180), ...int(1), ...word(1), ...word(1), ...cell(["丁"])];
    const parts = [3, 1, ...header, 1, ...footer];
    const [section] = parseWsd(bound(body(["正文"], { flags: 0x900, parts }))).sections;
    const text = (value: string) => ({ inlines: [{ text: value }] });
    expect(section.header[0]).toMatchObject({ kind: "table", rows: [[
      { blocks: [text("甲"), text("乙")], printColumns: { count: 2, balance: true,
        tracks: [{ width: 200 * (40 * paperScale), gap: 40 * (40 * paperScale) }, { width: 360 * (40 * paperScale) }] } },
      { blocks: [text("丙")] }
    ]] });
    expect(section.footer[0]).toMatchObject(text("丁"));
    expect(section.blocks[0]).toMatchObject(text("正文"));
  });

  it("keeps bookmarks in blank lines and equation slots on their own text page", () => {
    const strings = [...int(3), ...int(3), ...["页首", "根式", "页尾"].flatMap((s, i) => [...int(s.length), ...word(i + 1), ...Buffer.from(s, "utf16le")])];
    const bookmark = (index: number) => [...word(0x82), ...word(index)];
    const root = [...word(0x12), ...word(1), 1, 0, 1, ...word(16), ...int(1), ...line("x\x04y", bookmark(2)),
      ...word(0), ...word(65535), ...word(0)];
    const first = body([line("\x04", bookmark(1)), line("结果\x08", root), line("\x04", bookmark(3))]);
    const bytes = boundPaper(1, 0x1e4, [first, body(["下页"])], undefined, 0, strings);
    const doc = parseWsd(bytes);
    expect(doc.sections[0].blocks).toMatchObject([{ bookmarks: ["页首", "根式", "页尾"], print: { blankLines: 1 },
      inlines: [{ text: "结果" }, { latex: "\\sqrt{xy}" }] }]);
    expect(doc.sections[1].blocks[0]).not.toHaveProperty("bookmarks");
  });

  it("preserves custom line-start and line-end sets independently of the active editing language", () => {
    const bytes = Uint8Array.from([...zero(8), ...int(0x02000837), 2,
      ...word(2), ...word(2), ...word(1), ...Buffer.from("甲乙丙", "utf16le"), ...word(0),
      ...word(1), ...word(2), ...word(0), ...word(2), ...Buffer.from("丁戊", "utf16le"), ...word(77)]);
    const reader = new StyleReader(new Binary(bytes), 12, bytes.length);
    const rules = readLineBreaks(reader)!;
    expect(rules[0]).toEqual({ noEnd: "甲乙", noStart: "丙" });
    expect(rules[1]).toBeUndefined();
    expect(rules[3]).toEqual({ noEnd: "", noStart: "丁戊" });
    expect(reader.word()).toBe(77);
    expect(() => readLineBreaks(new StyleReader(new Binary(bytes), 12, bytes.length - 3))).toThrow(RangeError);
  });

  it("resolves the drop-cap font independently of the frame without splitting the editable text", () => {
    const cap = [1, 9, 9, 0x72, 5, 400].flatMap(word);
    const frame = [...word(1), ...word(7), ...word(7), ...word(1), ...int(0xff112233)];
    const paper = boundPaper(0, 0x1e4, [body(["中文"])], [...cap, ...frame]);
    const before = paper.slice(), doc = parseWsd(paper);
    expect(paper).toEqual(before);
    expect(doc.sections[0].blocks).toMatchObject([{
      inlines: [{ text: "中文" }], print: {
        box: { fill: "#112233" },
        dropCap: { lines: 3, gap: 400 * (96 / 10160), ignoreIndent: true, separate: true, font: { font: "宋体" } }
      }
    }]);
  });

  it("keeps the combined and sparse drop-cap records aligned across versions", () => {
    const old = Uint8Array.from([...zero(8), ...int(0x0109082a), ...[1, 6, 6, 13, 4, 200].flatMap(word), ...int(0xffaabbcc), 77]);
    const input = new StyleReader(new Binary(old), 12, old.length);
    const { frames, dropCaps } = readParagraphDetails(input, 0x80);
    expect(input.byte()).toBe(77);
    expect(frames.get(6)!.fill! >>> 0).toBe(0xffaabbcc);
    expect(dropCaps.get(6)).toEqual({ lines: 5, gap: 200 * (96 / 10160), ignoreIndent: false, separate: false, font: undefined });
    const modern = Uint8Array.from([...zero(8), ...int(0x0109082b), ...[3, 6, 1, 0, 0, 0, 4, 7, 0, 0, 6, 9, 5, 0].flatMap(word)]);
    const read = (end: number) => readParagraphDetails(new StyleReader(new Binary(modern), 12, end), 0x2000);
    expect([...read(modern.length).dropCaps]).toMatchObject([[6, { lines: 2, font: undefined }]]);
    expect(() => read(modern.length - 1)).toThrow(RangeError);
  });

  it.each([0x01070613, 0x01070614, 0x0109072a, 0x0109082b, 0x0109082c, 0x0109092d, 0x0200002e, 0x0200012f, 0x02000230, 0x02000432, 0x02000837, 0x02000938])(
    "reaches the bound page and the last paragraph across resource dictionaries in version %i", version => {
      const item = (key: number, ...data: number[]) => [...word(1), ...word(key + 1), ...word(key), ...data];
      const combined = version < 0x0109082b, early = version < 0x0200012f;
      const old = version < 0x01080317;
      // A later writer can leave reserved bits set in both mask words.
      const flags = 0xf311ffff;
      const separateTemplates = version >= 0x0109082c;
      const earlyPaperNumber = version < 0x0109092d;
      const header = [0, ...Buffer.from("WSTUDIO"), ...int(version), ...int(0x100), ...int(0),
        ...Array(8).fill(str("")).flat(), ...old ? [] : [...int(32), ...zero(20), ...str("作业")], ...zero(5 + 11*3),
        ...Array(18).fill(word(100)).flat(), ...zero(old ? 26 : version >= 0x02000735 ? 22 : 18),
        ...word(0x7a), ...word(500), ...zero(9), ...old ? [] : [...int(flags), ...int(flags)]];
      const graphic = [...Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64")];
      const image = pool(graphic);
      if (version === 0x02000938) image.splice(6, 4, ...int(1), ...zero(16), ...int(1), ...int(1), ...zero(24));
      const role = [...word(3), ...word(6), ...zero(6), 1, ...word(0x7532), ...word(0), 0];
      const paragraph = combined ? [33, ...word(0x1e4), ...word(7)]
        : [49, 0, 0, 0, 0, ...word(0x1e4), ...word(7), ...word(6)];
      const resources = [
        ...version >= 0x02000230 ? image : [],
        ...version < 0x01070614 ? [] : item(4, 2, ...zero(16), ...word(120)), ...int(1), ...int(3), ...int(1), ...word(2), ...word(0x5b57),
        ...word(1), ...word(1), ...word(6), ...word(6), ...str("宋体"), ...str("SimSun"), ...word(5), ...word(5), ...word(0), ...word(6),
        ...item(0, ...int(0), ...Array(12).fill(int(0xff123456)).flat()),
        ...early ? [] : [...item(3, ...zero(20)), ...word(0)],
        ...item(3, ...word(0x4000), ...int(0xffffeeee)), ...item(3, 1, ...word(200)), ...item(2, 1, ...int(900)),
        ...combined ? item(7, ...word(13), ...word(2), ...word(200), ...int(0xffddffee))
          : [...item(6, ...word(2), ...word(0), ...word(200)), ...item(7, ...word(1), ...int(0xffddffee))],
        ...item(5, 32, ...str("第")),
        ...combined ? [...word(2), ...word(31), ...word(29), ...paragraph, ...word(30),
          0xc8, ...word(2), 2, 0xb8, ...word(1)] : item(29, ...paragraph),
        ...item(9, 11, ...word(4), ...word(65)),
        ...version < 0x02000230 ? image : [], ...item(3, 1, 255, ...int(0xff445566)), ...int(1), ...int(6), ...role,
      ];
      const number = [...word(0x26), ...word(5), ...zero(4), ...str("第#n页")];
      const layer = old ? [...word(0x2020), ...word(65535), ...zero(31)] : canvas;
      const backdrop = [...word(1), ...layer, ...word(0)];
      const paper = [...word(42), ...word(1), ...word(6), ...word(6), ...word(0x2081),
        ...[61000, 44000, 5000, 4000, 5000, 4000].flatMap(int), ...word(1200), ...word(1200),
        ...backdrop, ...word(0), ...word(0), ...earlyPaperNumber ? number : [], ...word(1), ...word(42), ...backdrop,
        ...int(0), ...earlyPaperNumber ? [] : number];
      const settings = old ? [...zero(14), ...word(1)] : [
        ...!separateTemplates ? [] : early ? item(2, ...zero(12)) : [...word(1), ...zero(version < 0x02000432 ? 12 : 14)],
        ...early ? [] : [...int(1), ...word(1), ...role, ...int(0), ...str("角色"), ...word(5), ...word(1), ...word(0)],
        ...zero(version < 0x0109092d ? 36 : version >= 0x02000432 ? 46 : 50), ...["（", "）", "", ".", "[", "]"].flatMap(str),
        ...combined ? Array(11).fill([...zero(6), ...str("样式"), ...zero(4)]).flat() : separateTemplates ? int(0) : [],
        ...early ? [] : zero(32), ...zero(8), ...word(1),
      ];
      const page = [...word(0x2001), ...int(0), ...word(42), ...word(0), ...zero(6), ...word(1), ...layer, ...zero(20),
        ...word(0x380), ...int(1), ...word(1), ...word(1), ...word(0), ...int(1), ...line("首段正文"),
        ...old ? [...word(0x801d), ...version === 0x01070614 ? [1] : [], ...word(50), ...zero(2)]
          : [...word(29), ...word(50), ...word(150), ...zero(combined ? 2 : early ? 4 : version < 0x02000432 ? 1 : 5)],
        ...word(65535), 1, ...version <= 0x02000230 ? [0] : [0, 0], ...[0, 0, 1, 1, 0, 3000].flatMap(word), 0, ...zero(22)];
      const bytes = [...header, ...resources, ...paper, ...settings, ...page, ...zero(old ? 36 : 32), ...str("页码 #n"),
        ...version === 0x02000837 ? int(0) : []];
      const input = Uint8Array.from([...bytes, ...version >= 0x02000000 ? [...int(bytes.length + 8), ...int(-1)] : []]);
      const before = input.slice(), sheet = readStyleSheet(new Binary(input));
      if (combined) expect(sheet?.table.get(30)).toMatchObject({ type: 0x28, series: 3, columns: 0, tabs: 2 });
      expect(sheet?.images?.get(7)).toMatchObject({ mime: "image/gif", bytes: Uint8Array.from(graphic) });
      if (version === 0x02000938) {
        const broken = Uint8Array.from([...header, ...resources.slice(0, 12), ...resources.slice(13),
          ...input.slice(header.length + resources.length)]);
        broken.set(int(broken.length), broken.length - 8);
        expect(() => parseWsd(broken)).toThrow();
      }
      expect(sheet?.dimensions?.get(9)).toMatchObject({ type: 11, width: 65 });
      expect(sheet?.paperDirectory?.start).toBe(header.length + resources.length);
      const doc = parseWsd(input);
      expect(input).toEqual(before);
      expect(doc.sections).toHaveLength(1);
      expect(doc.sections[0].page.width).toBeCloseTo(61000 * 96 / 10160);
      expect(doc.sections[0].blocks).toMatchObject([{
        inlines: [{ text: "首段正文" }], print: { dropCap: { lines: 3 }, box: { fill: "#ddffee" } }
      }]);
      expect(doc.warnings.some(w => w.includes("末尾") || w.includes("连续读取"))).toBe(false);
      if (version === 0x01070613) {
        const shared = Buffer.from([17, ...input, 25]).subarray(1, input.length + 1);
        shared[8] = 0x14;
        const snapshot = Buffer.from(shared);
        expect(parseWsd(shared)).toEqual(doc);
        expect(shared).toEqual(snapshot);
        expect(() => parseWsd(shared.subarray(0, shared.length - 1))).toThrow();
      }
    });

  it("checks print and numbering records at the page boundary, independently of the format string", () => {
    const tail = (version: number, fields: number[], ext: number[] = [], trim = 0) => {
      const bytes = Uint8Array.from([...zero(8), ...int(version), ...zero(8), ...fields, ...ext]);
      return new Binary(bytes.subarray(0, bytes.length - trim));
    };
    const early = tail(0x01090326, [...zero(36), ...str("第#n页")], int(0));
    expect(hasDocumentEnd(early, 20)).toBe(true);
    expect(hasDocumentEnd(early, 21)).toBe(false);
    const long = [255, 254, 255, 255, ...word(300), ...zero(600)];
    const empty = tail(0x01090528, [...zero(32), ...str("")]);
    expect(hasDocumentEnd(empty, 20)).toBe(true);
    expect(hasLegacyPrintRecord(empty)).toBe(true);
    expect(hasLegacyPrintRecord(tail(0x0109092d, [...zero(32), ...long]))).toBe(true);
    expect(hasLegacyPrintRecord(tail(0x0109092d, [...zero(32), ...long], [], 2))).toBe(false);
    expect(hasLegacyPrintRecord(tail(0x0109092d, [...zero(32), ...str("第#n页")], int(1)))).toBe(false);
    const number = [...zero(32), ...str("— #n —")];
    const schemes = [...int(2), ...str("横线"), ...zero(8), ...str("括号"), ...zero(8)];
    const footer = zero(8);
    expect(hasDocumentEnd(tail(0x02000735, number, footer), 20)).toBe(true);
    for (const v of [0x02000836, 0x02000837]) {
      expect(hasDocumentEnd(tail(v, number, footer), 20)).toBe(false);
      expect(hasDocumentEnd(tail(v, [...number, ...schemes], footer), 20)).toBe(true);
      expect(hasDocumentEnd(tail(v, [...number, ...schemes], footer, 1), 20)).toBe(false);
      expect(hasDocumentEnd(tail(v, [...number, ...int(-1)], footer), 20)).toBe(false);
    }
  });

  it("keeps the design width independent of the columns and scales each gap on the paper grid", () => {
    const mixed = [3, ...int(1000), ...int(0xffeeddcc), 0x23, ...int(0xff123456), 0, ...[201, 301, 251, 31, 55].flatMap(int)];
    const single = [1, ...int(1000), ...int(0xffddeeff), 0, ...int(0), 1, ...int(601)];
    const bytes = bound(body(["不等宽"], { columns: mixed }), body(["窄栏"], { columns: single }), body(["不分栏"]));
    const [first, next, end] = parseWsd(bytes).sections;
    const units = (n: number) => Math.round(n * 10160 / 96 / 40);
    expect(first.printColumns?.background).toBe("#eeddcc");
    expect(first.printColumns?.tracks?.map(t => [t.left, t.width, t.gap].map(units))).toEqual([
      [0, 251, 38], [289, 376, 68], [733, 313, 0]
    ]);
    expect(next.printColumns).toMatchObject({ count: 1, gap: 0, background: "#ddeeff" });
    expect(units(next.printColumns!.width)).toBe(751);
    expect(end.printColumns).toBeUndefined();
    expect(end.blocks).toMatchObject([{ inlines: [{ text: "不分栏" }] }]);
  });

  it("combines the main table rectangle, cell insets and half-gap before sizing columns", () => {
    const columns = [2, ...int(1250), ...int(0), 0, ...int(0), 1, ...int(600), ...int(50)];
    const rows = ["正文"], first = body(rows, { columns });
    first.splice(first.length - cell(rows, columns).length - 26, 16, ...[400, 800, 1200, 1600].flatMap(int));
    first.splice(first.length - 18, 10, ...[120, 160, 200, 240, 81].flatMap(word));
    const bytes = bound(first, body(["下页"])), copy = bytes.slice();
    const [section, next] = parseWsd(bytes).sections;
    const { left, top, right, bottom } = section.printInset!;
    const units = (n: number) => Math.round(n * 10160 / 96);
    expect([left, top, right, bottom].map(units)).toEqual([560, 1000, 1440, 1880]);
    expect(units(section.printColumns!.width)).toBe(576 * 40);
    expect(units(section.printColumns!.gap)).toBe(48 * 40);
    expect(next.printInset).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
    expect(next.page).toEqual(section.page);
    expect(next.blocks).toMatchObject([{ inlines: [{ text: "下页" }] }]);
    expect(bytes).toEqual(copy);
  });

  it("charges binding space to the inner or top margin without changing the paper size", () => {
    for (const [options, left, top, mirror] of [[8, 7000, 4000, true], [2, 5000, 6000, false], [0, 7000, 4000, false]] as const) {
      const settings = [...int(options), ...int(2000), ...zero(10)];
      const bytes = boundPaper(1, 0x1e4, [body(["正文"])], undefined, 0, undefined, settings);
      const [section] = parseWsd(bytes).sections;
      const page = section.page;
      const units = (n: number) => Math.round(n * 10160 / 96);
      expect([page.width, page.height, page.left, page.top, page.right, page.bottom].map(units))
        .toEqual([60000, 40000, left, top, 5000, 4000]);
      expect(section.paperArt?.mirror).toBe(mirror);
    }
  });

  it.each([3, 4])("keeps each leaf independent of the shared paper in mode %i", mode => {
    const settings = [...int((mode << 3) | 5), ...int(2000), ...int(4000), 1, 3, ...int(0xff224488)];
    const bytes = boundPaper(1, 0x1e4, [body(["左"]), body(["右"])], undefined, 0, undefined, settings);
    const sections = parseWsd(bytes).sections;
    expect(sections).toHaveLength(2);
    for (const section of sections) {
      const page = section.page;
      const units = (n: number) => Math.round(n * 10160 / 96);
      expect([page.width, page.height, page.left, page.right].map(units)).toEqual([31000, 40000, 7000, 2000]);
      expect(section.printPair).toMatchObject({ master: 6, mirror: mode === 4, rule: { color: "#224488", dash: 1 } });
      const { sheet, gap, rule } = section.printPair!;
      expect([sheet.width, sheet.height, sheet.left, sheet.right, gap, rule!.width].map(units))
        .toEqual([60000, 40000, 7000, 5000, 4000, 80]);
    }
  });

  it.each([[0x10, 60000, 20000, 5000, 6000], [0x11, 30000, 40000, 7000, 4000],
    [0x29, 30000, 40000, 7000, 4000], [0x31, 30000, 40000, 5000, 4000]])(
    "uses page orientation and binding order to split paper mode %i", (options, width, height, left, top) => {
      const settings = [...int(options), ...int(2000), ...zero(10)];
      const bytes = boundPaper(1, 0x1e4, [body(["正文"])], undefined, 0, undefined, settings);
      const section = parseWsd(bytes).sections[0], page = section.page;
      expect([page.width, page.height, page.left, page.top].map(n => Math.round(n * 10160 / 96))).toEqual([width, height, left, top]);
      expect(section.printPair).toBeUndefined();
      expect(section.paperArt?.mirrorVertical).toBe(options === 0x10 || undefined);
    }
  );

  it("keeps full-width and multi-column cells in their original section", () => {
    const columns = [2, ...int(1250), ...int(0), 0, ...int(0), 1, ...int(600), ...int(50)];
    const regions = [[0], columns, [0]].flatMap((tracks, i) => {
      const bytes = cell([["标题", "分栏", "正文"][i]], tracks).slice(0, -22);
      bytes.splice(bytes.length - tracks.length - 10, 6, ...word(i), ...word(1), ...word(i + 1));
      return bytes;
    });
    const source = [...body([]).slice(0, -10 - cell([]).length), ...word(0x380), ...int(3), ...word(1), ...word(3),
      ...regions, ...zero(14), ...int(50000), ...[2000, 2000, 2000].flatMap(int)];
    const { sections } = parseWsd(bound(source));
    expect(sections).toHaveLength(1);
    expect(sections[0].blocks).toHaveLength(3);
    expect(sections[0].printColumnRanges).toMatchObject([
      { start: 0 }, { start: 1, columns: { count: 2 } }, { start: 2 }
    ]);
    expect(sections[0].printColumnRanges?.map(v => v.columns?.count)).toEqual([undefined, 2, undefined]);
  });

  it("keeps the insets of consecutive empty body cells without adding editable paragraphs", () => {
    const parts = [[""], ["", ""], ["正文"]].flatMap((rows, i) => {
      const bytes = cell(rows).slice(0, -22);
      bytes.splice(bytes.length - 11, 6, ...word(i), ...word(1), ...word(i + 1));
      return bytes;
    });
    const read = (gap: number) => {
      const bytes = bound([...body([]).slice(0, -10 - cell([]).length), ...word(0x380), ...int(3), ...word(1), ...word(3),
        ...parts, ...zero(6), ...word(gap), ...word(0), ...word(gap), ...word(gap), ...int(50000), ...zero(12)]);
      const { blocks } = parseWsd(bytes).sections[0];
      expect(blocks).toMatchObject([{ inlines: [{ text: "正文" }], print: { blankLines: 3 } }]);
      return blocks[0].kind === "paragraph" && blocks[0].print?.blankHeight || 0;
    };
    expect(read(120) - read(0)).toBeCloseTo(2 * 360 * paperScale);
  });

  it("preserves the gap between adjacent full-width body cells", () => {
    const regions = ["上", "下"].flatMap((text, i) => {
      const bytes = cell([text]).slice(0, -22);
      bytes.splice(bytes.length - 11, 6, ...word(i), ...word(1), ...word(i + 1));
      return bytes;
    });
    const read = (padding: number) => parseWsd(bound([...body([]).slice(0, -10 - cell([]).length),
      ...word(0x380), ...int(2), ...word(1), ...word(2), ...regions, ...zero(6), ...word(padding), ...word(0),
      ...word(padding), ...word(padding), ...int(50000), ...int(2000), ...int(2000)])).sections[0];
    expect(read(0).printColumnRanges).toBeUndefined();
    expect(read(120).printColumnRanges).toMatchObject([{ start: 0 }, { start: 1, spacing: 360 * paperScale }]);
  });

  it("retains the independent placement records of adjacent floating figures", () => {
    const icon = (x: number, y: number) => [
      ...word(0x81), ...int(x), ...int(y), ...word(0x2020), ...word(65535), ...word(16),
      ...zero(14), ...int(13), ...zero(4), ...int(1), ...word(0x3109), ...int(0), ...word(7),
      ...word(0x6001), 0, ...word(1), ...int(800), ...int(500), ...int(0xff01), ...int(0), ...int(200), ...zero(9)
    ];
    const bytes = bound(body([line("图\x05\x05示", [...icon(5001, -1200), ...icon(18001, 2600)]), "下一行"]));
    const doc = parseWsd(bytes);
    expect(doc.sections[0].blocks).toMatchObject([
      { inlines: [{ text: "图" }, { text: "示" }] },
      { inlines: [{ kind: "image" }, { kind: "image" }], print: {
        anchor: { x: 5001, y: -1200, horizontal: 13, afterInlines: 1 },
        additionalAnchors: [{ x: 18001, y: 2600, horizontal: 13, afterInlines: 1 }]
      } },
      { inlines: [{ text: "下一行" }] }
    ]);
  });

  it("keeps the new line introduced by an empty column-break paragraph", () => {
    const columns = [2, ...int(1250), ...int(0), 0, ...int(0), 1, ...int(600), ...int(50)];
    const bytes = boundWithSpacing(0x21e4, body(["左栏", ""], { columns }));
    const [section] = parseWsd(bytes).sections;
    expect(section.blocks).toMatchObject([
      { inlines: [{ text: "左栏" }] },
      { pageBreakBefore: true, columnBreakBefore: true, inlines: [] }
    ]);
  });

  it("aligns tab-separated subquestions without creating multiple-choice labels", () => {
    const source = "甲\t乙\t丙";
    const bytes = boundPaper(1, 0x1e4, [body([source, "下一题"])], undefined, 3 << 5);
    const [block, following] = parseWsd(bytes).sections[0].blocks;
    if (block.kind !== "paragraph" || !block.print?.tabGrid) throw new Error("Missing column settings");
    expect(block.optionStarts).toBeUndefined();
    expect(block.inlines.map(t => t.kind === "text" ? t.text : "").join("")).toBe(source);
    expect(following).toMatchObject({ inlines: [{ text: "下一题" }] });
    const grid = block.print.tabGrid;
    const width = 300 + grid.right;
    expect(columnOffset(grid, width, 32, 1)).toBeCloseTo(100, 1);
    expect(columnOffset(grid, width, 120, 1)).toBeCloseTo(200, 1);
    expect(columnOffset(grid, width, 222, 3)).toBe(0);
  });

  it("takes implicit tab spacing from the cell before reading its column count", () => {
    const source = body(["甲\t乙"]);
    source.splice(source.length - 25, 2, ...word(2400));
    const [block] = parseWsd(bound(source)).sections[0].blocks;
    expect(block.kind === "paragraph" && block.style.defaultTab).toBeCloseTo(2400 * 96 / 10160);
  });

  it.each([0x01060308, 0x01060509, 0x0107010e, 0x01070210])(
    "keeps old balancing and applies the design width only when stored in %i", version => {
      const hasWidth = version >= 0x01070210, flags = version >= 0x01060509;
      const bytes = Uint8Array.from([...zero(8), ...int(version), 2, ...hasWidth ? int(500) : [],
        ...int(0), 0, ...int(0), ...flags ? [1] : [], ...int(240), ...flags ? [] : int(240),
        ...int(20), ...word(0x1234)]);
      const reader = new StyleReader(new Binary(bytes), 12, bytes.length);
      const columns = readColumns(reader, 1000 * 40 * paperScale, { fonts: new Map(), theme: "#111", palette: [] });
      expect(columns?.count).toBe(2);
      expect(!!columns?.balance).toBe(!flags);
      expect(columns?.width).toBeCloseTo((hasWidth ? 480 : 240) * 40 * paperScale);
      expect(columns?.gap).toBeCloseTo((hasWidth ? 40 : 20) * 40 * paperScale);
      expect(reader.word()).toBe(0x1234);
    });

  it("distinguishes a forced column from a page break and preserves balancing independently of width", () => {
    const columns = [2, ...int(1250), ...int(0), 0, ...int(0), 3, ...int(600), ...int(50)];
    for (const [flags, column] of [[0x1000, false], [0x2000, true]] as const) {
      const bytes = boundWithSpacing(flags | 0x1e4, body(["开头", "换栏"], { columns }));
      const section = parseWsd(bytes).sections[0];
      expect(section.printColumns).toMatchObject({ count: 2, balance: true });
      const block = section.blocks[1];
      expect(block.kind === "paragraph" && block.pageBreakBefore).toBe(true);
      expect(block.kind === "paragraph" && !!block.columnBreakBefore).toBe(column);
    }
  });

  it.each([0x0106060a, 0x0106070b])("keeps the first font style aligned across face-name revisions %i", version => {
    const pair = version >= 0x0106070b;
    const names = [...word(1), ...word(7), ...word(7), ...str(pair ? "" : "黑体"), ...pair ? str("SimHei") : []];
    const bytes = Uint8Array.from([...zero(8), ...int(version), ...word(1), ...names,
      ...word(5), ...word(5), ...word(0), ...word(7), ...word(0x8012)]);
    const data = new Binary(bytes), reader = new StyleReader(data, 12, bytes.length);
    expect(characterStyles(data, bytes.length, reader, false).fonts.get(5)?.font).toBe("黑体");
    expect(reader.word()).toBe(0x8012);
  });

  it("keeps a separate Latin face for punctuation inside Chinese text", () => {
    const names = ["仿宋", "Arial"];
    const bytes = Uint8Array.from([...zero(8), ...int(0x02000837), ...word(1), ...word(2), ...word(1),
      ...names.flatMap((name, i) => [...word(i), ...str(name), ...str("")]), ...word(0),
      ...word(0), ...word(0x800), ...word(0), ...word(1)]);
    const data = new Binary(bytes);
    const { fonts, math } = characterStyles(data, bytes.length, new StyleReader(data, 12, bytes.length), false);
    expect(fonts.get(0)).toEqual({ font: "仿宋", latinFont: "Arial" });
    expect(math.size).toBe(0);
  });

  it("uses the base symbol face even when both surrounding alphabets are specified", () => {
    const names = ["楷体", "FS Math Type", "PM Extra", "Times New Roman"];
    const keys = [1, 2, 3, 0, 1];
    const bytes = Uint8Array.from([...zero(8), ...int(0x02000837), ...word(keys.length), ...word(names.length), ...word(3),
      ...names.flatMap((name, i) => [...word(i), ...str(name), ...str("")]), ...word(keys.length - 1),
      ...keys.flatMap((base, i) => [...word(i), ...word(0xc02), ...word(base),
        ...int(i === 4 ? 0 : 0x90000), ...word(0), ...word(0)])]);
    const data = new Binary(bytes);
    const { math, fonts } = characterStyles(data, bytes.length, new StyleReader(data, 12, bytes.length), false);
    expect([...math.entries()]).toEqual([[0, "FS Math Type"], [1, "PM Extra"], [2, "Times New Roman"]]);
    expect(fonts.get(0)).toMatchObject({ font: "楷体", bold: true });
    expect(fonts.get(4)).toMatchObject({ font: "楷体" });
  });

  it("retains distinct CJK editions from either name of a print face", () => {
    const families = [["仿宋", "FangSong"], ["", "FangSong_GB2312"], ["楷体_GB2312", ""], ["黑体", "SimHei"]];
    const bytes = Uint8Array.from([...word(4), ...word(4), ...word(3),
      ...families.flatMap(([local, latin], i) => [...word(i), ...str(local), ...str(latin)]),
      ...word(3), ...families.flatMap((_, i) => [...word(i), ...word(0), ...word(i)])]);
    const data = new Binary(bytes);
    const { fonts } = characterStyles(data, bytes.length, new StyleReader(data, 0, bytes.length), false);
    expect(Array.from(fonts.values(), style => style.font)).toEqual(["仿宋", "仿宋_GB2312", "楷体_GB2312", "黑体"]);
  });

  it.each([[0, "left"], [1, "justify"], [2, "center"], [3, "right"], [4, "justify"]] as const)(
    "preserves paragraph alignment %i (%s)", (code, align) => {
      const { bytes } = documentWithSheet(line("第一段"), undefined, code);
      expect(parseWsd(bytes).sections[0].blocks[0]).toMatchObject({ style: { align } });
      expect(!!readStyleSheet(new Binary(bytes))?.table.get(29)?.distributed).toBe(code === 4);
    });
  it.each([[0, undefined], [1, "top"], [2, "middle"], [3, "bottom"]] as const)(
    "keeps vertical mode %i independent of horizontal alignment", (mode, vertical) => {
      const bytes = boundPaper(1, 0xe4, [body(["行内对齐"])], undefined, mode);
      const style = readStyleSheet(new Binary(bytes))?.table.get(29);
      expect(style).toMatchObject({ align: "center", vertical });
      const block = parseWsd(bytes).sections[0].blocks[0];
      expect(block.kind === "paragraph" && block.print?.vertical).toBe(vertical);
    });
  it.each([0x100, 0x200])("keeps interleaved text and graphic pages with document mode %i", kind => {
    const picture = [...word(0x2002), ...int(0), ...word(42), ...word(3), ...zero(8), ...word(0x2011), ...word(1), ...canvas];
    const bytes = bound(body(["开头"]), picture, body(["结尾"]));
    bytes.set(int(kind), 12);
    const before = bytes.slice(), doc = parseWsd(bytes);
    expect(doc.sections).toHaveLength(3);
    const [first, middle, last] = doc.sections;
    expect(first.blocks).toMatchObject([{ inlines: [{ text: "开头" }] }]);
    expect(middle.fullPageImages).toBe(true);
    expect(middle.blocks).toMatchObject([{ inlines: [{ kind: "image", asset: 0 }] }]);
    expect(new TextDecoder().decode(doc.assets[0].bytes)).toContain("#aa5500");
    expect(last.blocks).toMatchObject([{ inlines: [{ text: "结尾" }] }]);
    expect(bytes).toEqual(before);
  });

  it("normalizes distances only for revisions that predate relative indents and fine strokes", () => {
    const metrics = (version: number) => {
      const bytes = Uint8Array.from([...zero(8), ...int(version), ...[1, 1, 1].flatMap(word), 63,
        ...[-40, 5, -10, -60, -70, 25].flatMap(word), ...word(3), ...word(2),
        ...[32, 50, 111].flatMap((width, key) => [...word(key), 11, ...word(4), ...word(width)])]);
      const reader = new StyleReader(new Binary(bytes), 12, bytes.length);
      const indents = readIndents(reader).get(1), strokes = [...readDimensionStyles(reader).values()].map(s => s.width);
      expect(reader.pos).toBe(bytes.length);
      return { indents, strokes };
    };
    expect(metrics(0x01070612)).toEqual({ indents: [0, 5, 0, 0, 0, 0], strokes: [32, 40, 55] });
    expect(metrics(0x01070613).strokes).toEqual([32, 50, 111]);
    expect(metrics(0x01080318).indents).toEqual([0, 5, 0, 0, 0, 0]);
    expect(metrics(0x01080319).indents).toEqual([-40, 5, -10, -60, -70, 25]);
  });

  it.each([
    [0x01070614, 0, 0, 0, 129], [0x01070614, 0, 65535, 0, 1], [0x01070614, 0, 0x4009, 9, 1],
    [0x0109072a, 0, 0x4009, 9, 65], [0x0109072a, 0x7f, 19, 4, 1],
    [0x0109082c, 32, 23, 0, 1], [0x0109092d, 32, 23, 23, 0],
    [0x0200012f, 0, 0xc005, 0x4005, 0], [0x02000735, 0, 0xc005, 0xc005, 0]
  ])("decodes numbering in revision %i with format %i and initial value %i", (version, format, first, start, attributes) => {
    const bytes = Uint8Array.from([...zero(8), ...int(version), ...[1, 1, 1].flatMap(word), 10, ...word(format), ...word(first)]);
    const reader = new StyleReader(new Binary(bytes), 12, bytes.length);
    expect(readBullets(reader).markers.get(1)).toMatchObject({ start, attributes, format: format === 127 ? 31 : format });
  });

  function withFirstCaption(rows: string[], edges?: number[]) {
    const source = body(rows);
    const first = line(rows[0]);
    const offset = Buffer.from(source).indexOf(Buffer.from(first)) + first.length + 10;
    source.splice(offset, 1, 4, ...word(6));
    const base = bound(source);
    const { boundary } = readStyleSheet(new Binary(base))!;
    const { mask } = documentWithSheet([]);
    const styles = new Binary(base).int(mask) | 256 | (edges ? 0x8000 : 0);
    const bytes = [...base.slice(0, mask), ...int(styles), ...int(styles), ...base.slice(mask + 8, boundary),
      ...edges ?? [], ...word(1), ...word(6), ...word(6), edges ? 162 : 34, ...word(31), ...str("解法"),
      ...edges ? word(0) : [], ...base.slice(boundary, -8)];
    return Uint8Array.from([...bytes, ...int(bytes.length + 8), ...int(-1)]);
  }

  it("applies a paragraph-local caption to just its own row", () => {
    const blocks = parseWsd(withFirstCaption(["第一行", "第二行"])).sections[0].blocks;
    expect(blocks).toMatchObject([{ marker: "解法", inlines: [{ text: "第一行" }] }, { inlines: [{ text: "第二行" }] }]);
    expect(blocks[1]).not.toHaveProperty("marker");
  });

  it("attaches a caption's own artwork only to its paragraph, including edge key zero", () => {
    const edges = [...word(1), ...word(0), ...word(0), 2, ...word(0x2000), ...word(0), 1, 255, ...int(0xff014488),
      ...word(3), ...[0, 0, 4000, 0, 4000, 2000].flatMap(int), 0, 1, 129, 0,
      ...word(0), ...int(1050), ...word(0), ...[500, 1100, 1300, 1000, 3500, 0, 0, 4000, 2000].flatMap(int), ...zero(6)];
    const doc = parseWsd(withFirstCaption(["", "正文"], edges));
    const [first, second] = doc.sections[0].blocks;
    expect(first).toMatchObject({ marker: "解法", inlines: [], print: { illustrated: true, edge: 0,
      decoration: { asset: expect.any(Number) } } });
    expect(second).not.toHaveProperty("print.decoration");
  });

  it("keeps the caption and master artwork when a template has no inline text", () => {
    const input = withFirstCaption([""]);
    const doc = parseWsd(input);
    expect(doc.sections).toHaveLength(1);
    expect(doc.sections[0].blocks).toMatchObject([{ marker: "解法", inlines: [] }]);
    expect(doc.sections[0].paperArt?.odd?.asset).toBeDefined();
    const short = input.slice(0, -56);
    short.set([...int(short.length), ...int(-1)], short.length - 8);
    expect(() => parseWsd(short)).toThrow("EE 文档");
  });

  it("distinguishes a paragraph header and an old question flag from a numbered edge", () => {
    const sheet = (version: number) => {
      const flags = 0x304;
      const bytes = Uint8Array.from([0, ...Buffer.from("WSTUDIO"), ...int(version), ...int(0x100), ...int(0),
        ...Array(8).fill(str("")).flat(), ...int(0), ...zero(5 + 11*3), ...Array(18).fill(word(100)).flat(),
        ...zero(18), ...word(0x7a), ...word(500), ...zero(9), ...int(flags), ...int(flags), ...word(0),
        ...word(2), ...word(6), ...word(1), 14, ...word(127), 64, ...word(0x1003),
        ...word(6), 134, ...word(0), 129, ...word(5),
        ...word(2), ...word(7), ...word(2), 8, ...zero(4), ...word(1),
        ...word(7), 8, 0x12, 0x48, 0, 0, ...word(6), ...zero(8)]);
      return readStyleSheet(new Binary(bytes))!.table;
    };
    const early = sheet(0x0109092d), later = sheet(0x0200012f);
    expect(early.get(2)).toMatchObject({ header: 1, bullet: undefined });
    expect(early.get(7)).toMatchObject({ type: 8, series: 1, columns: 0, align: "justify",
      numbering: { attributes: 1, illustrated: false } });
    expect(later.get(2)?.bullet).toBe(1);
    expect(later.get(7)).toMatchObject({ type: 0x12, series: 0, columns: 2, align: "center",
      numbering: { attributes: 129, illustrated: true, edge: 5 } });
  });

  it.each([0, 4, 512, 516])("keeps the palette and master when text dictionaries are optional (%i)", mask => {
    const base = documentWithSheet([]), flags = 0x02000008 | mask;
    const colors = [...word(1), ...word(3), ...word(1), ...int(0), ...Array(12).fill(int(0xff662244)).flat()];
    const records = [...base.bytes.slice(0, base.mask), ...int(flags), ...int(flags),
      ...mask & 4 ? word(0) : [], ...colors, ...mask & 512 ? word(0) : []];
    const master = [...word(1), ...word(6), ...word(6), ...word(0x2080),
      ...[60000, 40000, 5000, 4000, 5000, 4000].flatMap(int), ...word(1200), ...word(1200), ...background(0),
      ...word(0), ...word(1), ...zero(18), 0, ...word(1), ...word(42), ...background(0), ...int(0),
      ...word(0x26), ...word(5), ...zero(4), ...str("第#n页")];
    const graphic = [...word(0x2002), ...body([]).slice(2,20), ...word(0x2011), ...word(1), ...canvas];
    const file = [...records, ...master, ...zero(8), ...word(1), ...graphic, ...zero(32), ...str(""), ...int(0)];
    const bytes = Uint8Array.from([...file, ...int(file.length + 8), ...int(-1)]);
    const sheet = readStyleSheet(new Binary(bytes))!;
    expect(sheet.sheetStyles.palettes.get(1)?.[0]).toBe("#662244");
    expect(sheet.paperDirectory?.start).toBe(records.length);
    const parsed = parseWsd(bytes);
    expect(parsed.sections).toMatchObject([{ fullPageImages: true }]);
    expect(parsed.warnings.join("")).not.toMatch(/无法|核对|未显示/);
  });

  it("reads an old paragraph after reserved mask bits and empty resource lists", () => {
    const version = 0x0109072a, flags = 0x4000 | 0x8000 | 0x237;
    const header = [0, ...Buffer.from("WSTUDIO"), ...int(version), ...int(0x100), ...int(0),
      ...Array(8).fill(str("")).flat(), ...int(0), ...zero(5 + 11*3), ...Array(18).fill(word(100)).flat(),
      ...zero(18), ...word(0x7a), ...word(500), ...zero(9), ...int(flags), ...int(flags)];
    const fonts = [...word(1), ...word(1), ...word(7), ...word(6), ...str("黑体"), ...str("SimHei"),
      ...word(5), ...word(5), ...word(0), ...word(6)];
    const table = [...word(1), ...word(6), ...word(6), 0xc3, ...word(0x1e4), 0x32, 1, 0x88, ...word(0)];
    const bytes = [...header, ...word(0), ...int(0), ...fonts, ...word(0), ...word(0), ...table];
    const sheet = readStyleSheet(new Binary(Uint8Array.from([...bytes, ...zero(8)])))!;
    expect(sheet.sheetStyles.fonts.get(5)?.font).toBe("黑体");
    expect(sheet.table.get(6)).toMatchObject({ align: "center", vertical: "bottom", type: 0x18, series: 2 });
    expect(sheet.after).toBe(bytes.length);
  });

  it.each([
    [0x01020104, 0], [0x01060308, 0], [0x01060509, 9], [0x0106080c, 9],
    [0x0107000d, 12], [0x01090629, 12], [0x02000837, 12]
  ])("uses signed, independent reference-line counts in %i", (version, size) => {
    const data = new Binary(Uint8Array.from([...zero(8), ...int(version), ...Array(size).fill(5),
      ...word(-1), ...word(2), ...int(-60), ...int(0x2020), ...word(12345)]));
    const reader = new StyleReader(data, 12, data.byteLength);
    readGuideGrid(reader);
    expect(reader.word()).toBe(12345);
    expect(() => readGuideGrid(new StyleReader(data, 12, data.byteLength - 3))).toThrow(RangeError);
  });

  it.each([0, 1, 2])("reads %i master canvases and paints the fixed background before all page layers", count => {
    const point = (x: number) => [...word(0x3109), 7, 0, 2, 4, ...word(65535), ...word(0x6001), 0,
      ...word(1), ...int(x), ...int(400), ...int(0xff01), ...int(0), ...int(80)];
    const layer = (x: number) => [...canvas.slice(0, 28), ...int(1), ...point(x), ...zero(9)];
    const graphic = (id: number, layers: number[][]) => [...word(0x2002), ...body([]).slice(2,20),
      ...word(id), ...word(layers.length), ...layers.flat()];
    const source = bound(graphic(0x2011, []), graphic(0, [canvas, layer(1300), layer(1600)]), body(["尾行"]));
    const original = Buffer.from(background(2));
    const start = Buffer.from(source).indexOf(original);
    expect(start).toBeGreaterThan(0);
    const master = [...word(count), ...Array.from({ length: count }, (_, i) => layer(400 + i * 300)).flat(), ...word(2)];
    const bytes = Uint8Array.from([...source.slice(0, start), ...master, ...source.slice(start + original.length)]);
    bytes.set(int(bytes.length), bytes.length - 8);
    const copy = bytes.slice(), doc = parseWsd(bytes);
    expect(bytes).toEqual(copy);
    expect(doc.sections).toHaveLength(3);
    expect(doc.warnings.join("")).not.toMatch(/图形无法|未显示/);
    const assets = doc.assets.map(a => new TextDecoder().decode(a.bytes));
    expect(assets[0].match(/cx="\d+"/g) ?? []).toEqual(count ? ['cx="400"'] : []);
    expect(assets[1].match(/cx="\d+"/g)).toEqual(['cx="1300"', 'cx="1600"']);
    expect(doc.sections[2].blocks).toMatchObject([{ inlines: [{ text: "尾行" }] }]);
  });

  it("preserves the frame of a blank embedded page without borrowing ink from a prior state", () => {
    const blank = [...canvas.slice(0,20), ...int(0x1000), ...int(0), ...int(0),
      ...[100, 200, 10100, 5200].flatMap(int), 0];
    const point = [...word(0x3109), 7, 0, 2, 4, ...word(65535), ...word(0x6001), 0,
      ...word(1), ...int(500), ...int(400), ...int(0xff01), ...int(0), ...int(80)];
    const previous = [...canvas.slice(0,28), ...int(1), ...point, ...zero(9)];
    const bytes = bound([...word(0x200f), ...word(2), ...previous, ...blank], body(["正文"]));
    const doc = parseWsd(bytes);
    expect(doc.warnings.join("")).not.toMatch(/图形无法|未显示/);
    const svg = new TextDecoder().decode(doc.assets[0].bytes);
    expect(svg).toContain('viewBox="100 200 10000 5000"');
    expect(svg).not.toContain("<circle");
    expect(doc.sections[1].blocks).toMatchObject([{ inlines: [{ text: "正文" }] }]);
  });

  it("reads an embedded canvas page without inventing a master or consuming the next page", () => {
    const point = (x: number) => [...word(0x3109), 7, 0, 2, 4, ...word(65535), ...word(0x6001), 0,
      ...word(1), ...int(x), ...int(400), ...int(0xff01), ...int(0), ...int(80)];
    const frame = (x: number) => [...canvas.slice(0,28), ...int(1), ...point(x), ...zero(9)];
    const bytes = bound([...word(0x200f), ...word(2), ...frame(100), ...frame(300)], body(["画布后的正文"]));
    const before = bytes.slice(), doc = parseWsd(bytes);
    expect(bytes).toEqual(before);
    expect(doc.sections).toHaveLength(2);
    expect(doc.sections[0]).toMatchObject({ fullPageImages: true, header: [], footer: [] });
    const svg = new TextDecoder().decode(doc.assets[0].bytes);
    expect(svg).toContain('cx="300"');
    expect(svg).not.toContain('cx="100"');
    expect(doc.sections[1].blocks).toMatchObject([{ inlines: [{ text: "画布后的正文" }] }]);
  });

  it.each([0x2001, 0x2002, 0x2004, 0x2010, 0x2020, 0x2040])("distinguishes early page kind %i before the body", type => {
    const paper = { width: 640, height: 900, top: 32, left: 32, right: 32, bottom: 32 };
    const colors = { theme: "#000000", palette: [], fonts: new Map() };
    const entries = new Map([[42, { page: paper, primary: {}, design: {}, styles: colors, number: 0, mirror: false }]]);
    const header = [...word(type), ...int(0), ...word(42), ...word(0), ...zero(6), 0, 0, ...word(1)];
    const text = [...word(0x380), ...int(1), ...word(1), ...word(1)];
    const guides = [...zero(9), ...word(1), ...word(2), ...int(100), ...int(200), ...int(300)];
    const graph = [...word(0x2020), ...word(65535), ...zero(10), ...word(0x1005), ...int(1),
      ...word(0x3109), 7, 0, 2, 4, ...word(65535), ...word(0x6001), 0, ...word(1), ...int(300), ...int(400),
      ...int(0xff01), ...int(0), ...int(80), ...zero(16)];
    const content = type === 0x2040 ? [...word(type), ...word(1), ...graph, ...guides]
      : type >= 0x2010 ? [...header, ...guides, ...word(1), ...graph] : [...header, ...text];
    const data = new Binary(Uint8Array.from([...zero(8), ...int(0x0106070b), ...content, ...word(0x2001)]));
    const reader = new StyleReader(data, 12, data.byteLength);
    const record = readPageRecord(reader, 0, entries, { colors }, new Map(), new Map());
    expect(record.graphic).toBe(type >= 0x2010);
    if (type === 0x2040) {
      expect(data.word(record.canvasPage!.end)).toBe(0x2001);
      const short = new StyleReader(data, 12, reader.pos - 1);
      expect(() => readPageRecord(short, 0, entries, { colors }, new Map(), new Map())).toThrow(RangeError);
    } else expect(data.word(record.body)).toBe(record.graphic ? 0x2020 : 0x380);
  });

  it.each([
    [0x0106080c, 6, 0], [0x0107000d, 6, 4], [0x0107010e, 6, 4], [0x0107020f, 4, 4], [0x01070210, 4, 20]
  ])("finds the main grid after the versioned top-table header %i", (version, properties, prefix) => {
    const page = { width: 600, height: 800, top: 20, left: 20, right: 20, bottom: 20 };
    const colors = { theme: "#000000", palette: [], fonts: new Map() };
    const entries = new Map([[4, { page, primary: {}, design: {}, styles: colors, number: 0, mirror: false }]]);
    const header = [...zero(8), ...int(version), ...word(0x2001), ...int(0), ...word(4), ...word(0),
      ...word(0x8002), ...word(27), ...properties === 6 ? word(63) : [], 2, ...word(0x5f15), ...word(0x8a00),
      0, ...word(3), ...prefix === 20 ? [...word(0x2020), ...word(65535), ...zero(31)] : [], ...zero(prefix)];
    const bytes = [...header, ...word(0x380), ...int(1), ...word(1), ...word(1)];
    const read = (input: number[]) => readPageRecord(new StyleReader(new Binary(Uint8Array.from(input)), 12, input.length),
      0, entries, { colors }, new Map(), new Map());
    expect(read(bytes)).toMatchObject({ graphic: false, body: header.length, firstNumber: 3,
      identity: { id: 27, skip: 0x8002, name: "引言" } });
    expect(() => read(bytes.slice(0, -1))).toThrow(RangeError);
  });

  it("retains blank text pages with verified cell ends, margins and running fields", () => {
    const input = boundPaper(0, 0x1e4, [body([""], { flags: 0, header: "抬头" }), body([""], { flags: 0 })]);
    const before = input.slice(), doc = parseWsd(input);
    expect(input).toEqual(before);
    expect(doc.sections).toHaveLength(2);
    expect(doc.sections[0].header).toMatchObject([{ inlines: [{ text: "抬头" }] }]);
    expect(doc.sections[1].footer).toMatchObject([{ inlines: [{ text: "第" }, { kind: "page-number" }, { text: "页" }] }]);
    expect(doc.sections[1].blocks).toMatchObject([{ kind: "paragraph", inlines: [] }]);
    expect(doc.sections[1].page.left).toBeCloseTo(5000 * 96 / 10160);
    expect(doc.assets).toHaveLength(0);
    const short = input.slice(0, -56);
    short.set([...int(short.length), ...int(-1)], short.length - 8);
    expect(() => parseWsd(short)).toThrow("EE 文档");
  });

  it("resolves odd, even and first running tables and keeps header and footer inheritance separate", () => {
    const table = (value: string) => [...word(0x180), ...int(1), ...word(1), ...word(1), ...cell([value])];
    const parts = [3, 7, ...table("常规"), ...table("偶数"), ...table("首页"), 3, ...table("注甲"), ...table("注乙")];
    const input = bound(
      body(["一"], { flags: 0x900, parts, number: 2 }),
      body(["二"], { flags: 0x200, number: 0 }),
      body(["三"], { flags: 0x40, number: 0 }),
      body(["四"], { flags: 0x80 }),
      body(["五"], { flags: 0x400 })
    );
    const [a, b, c, d, e] = parseWsd(input).sections;
    const text = (value: string) => ({ inlines: [{ text: value }] });
    expect(a.printRunningGap?.header).toBeCloseTo(-200 * 96 / 10160);
    expect(a.printRunningGap?.footer).toBeCloseTo(600 * 96 / 10160);
    expect(b.printRunningGap).toEqual(a.printRunningGap);
    expect(a.header[0]).toMatchObject(text("常规"));
    expect(a.evenHeader?.[0]).toMatchObject(text("偶数"));
    expect(a.firstHeader?.[0]).toMatchObject(text("首页"));
    expect(a.firstFooter?.[0]).toMatchObject(text("注乙"));
    expect(a.footer[0]).toMatchObject(text("注甲"));
    expect(b.firstHeader?.[0]).toMatchObject(text("首页"));
    expect(b.firstFooter).toMatchObject([{ printFolio: { edge: "bottom" } }]);
    expect(b.evenFooter?.[0]).toMatchObject(text("注乙"));
    expect(c.firstHeader).toEqual([]);
    expect(c.firstFooter?.[0]).toMatchObject(text("注甲"));
    expect(c.printEvenFirst?.footer[0]).toMatchObject(text("注乙"));
    expect(d.header).toEqual([]);
    expect(d.footer[0]).toMatchObject(text("注甲"));
    expect(e.header).toEqual([]);
    expect(e.footer).toMatchObject([{ printFolio: { edge: "bottom" } }]);
  });

  it("selects the bound format, header and enabled variants independently in each section", () => {
    const columns = [2, ...int(1000), ...int(0), 0x23, ...int(0xff123456), 1, ...int(480), ...int(40)];
    const bytes = bound(body(["首页"], { header: "抬头", columns }), body(["正文"], { flags: 0, fill: 4 }));
    const before = bytes.slice(), doc = parseWsd(bytes);
    const [first, next] = doc.sections;
    expect(doc.sections).toHaveLength(2);
    expect(first.header).toMatchObject([{ inlines: [{ text: "抬头" }] }]);
    expect(first.footer).toMatchObject([{ inlines: [{ text: "第" }, { kind: "page-number" }, { text: "页" }] }]);
    expect(first.printColumns).toMatchObject({ count: 2, rule: { color: "#123456", dash: 2 } });
    expect(first.printColumns!.width).toBeCloseTo(24000 * 96 / 10160, 1);
    expect(first.printColumns!.gap).toBeCloseTo(2000 * 96 / 10160, 1);
    expect(next.printColumns).toBeUndefined();
    expect(first.paperArt?.even).toBeNull();
    expect(next.paperArt?.even).toBeUndefined();
    expect(next.paperArt?.first).toBeUndefined();
    expect(next.blocks).toMatchObject([{ inlines: [{ text: "正文" }] }]);
    const images = doc.assets.map(asset => new TextDecoder().decode(asset.bytes));
    expect(images[first.paperArt!.first!.asset]).toContain("#22bb66");
    expect(images[next.paperArt!.odd!.asset]).toContain("#445566");
    expect(images.join("")).not.toContain("#aa5500");
    expect(bytes).toEqual(before);
  });

  it("retains a blank verso and returns to the primary design after the cover", () => {
    const bytes = bound(body(Array(28).fill("")));
    const doc = parseWsd(bytes);
    expect(doc.sections[0].fullPageImages).toBe(true);
    expect(doc.sections[0].blocks).toHaveLength(3);
    expect(doc.assets.map(a => new TextDecoder().decode(a.bytes))).toEqual([
      expect.stringContaining("#22bb66"), expect.stringContaining("#ffffff"), expect.stringContaining("#113355")
    ]);
  });

  it("uses sparse keys, implicit spacing and picture lengths to find the body", () => {
    const frame = (s: string) => [...word(0x30), ...int(0), 1, ...word(16), ...int(1), ...line(s), ...word(0),
      ...word(65535), ...word(200), ...word(7)];
    const { bytes, mask } = documentWithSheet(line("甲\x08乙\x08丙", [...frame("方法"), ...frame("2")]));
    const original = bytes.slice(), data = new Binary(bytes), dir = readStyleSheet(data)!;
    expect(dir.table.get(2)?.spacing).toBe(0x1e4);
    expect(dir.table.get(29)?.align).toBe("center");
    expect(dir.sheetStyles.fonts.get(5)).toMatchObject({ size: 16 });
    expect(data.word(dir.after)).toBe(0x380);
    const doc = parseWsd(bytes);
    expect(doc.sections[0].blocks).toMatchObject([{ inlines: [
      { text: "甲" }, { text: "方法", printFrame: { shape: 2, minimum: 2, stroke: "#000000", fill: "#ff0000" } },
      { text: "乙" }, { latex: "\\boxed{2}" }, { text: "丙" }
    ] }]);
    expect(bytes).toEqual(original);
    expect(readStyleSheet(new Binary(bytes.slice(0, dir.after + 7)))).toBeUndefined();
    bytes[mask] ^= 4;
    expect(readStyleSheet(data)).toBeUndefined();
  });

  it.each([24, 32])("extracts one complete %i-bit bitmap from a metafile with a negative window height", depth => {
    const header = Uint8Array.from([...int(1), ...int(88), ...zero(32), ...int(0x464d4520), ...int(0x10000), ...zero(40)]);
    const dib = [...int(40), ...int(1), ...int(1), ...word(1), ...word(depth), ...zero(24), 44, 55, 66, 0];
    const resource = [...header, ...int(9), ...int(16), ...int(100), ...int(-80),
      ...int(81), ...int(124), ...zero(32), ...[1,1,80,40,120,4,0,0xcc0020,100,-80].flatMap(int), ...dib,
      ...int(14), ...int(20), ...zero(12)];
    resource.splice(48, 4, ...int(resource.length));
    const read = () => {
      const data = new Binary(Uint8Array.from(pool(resource)));
      return readPictures(new StyleReader(data, 0, data.byteLength)).get(7);
    };
    const image = read();
    expect(image?.mime).toBe("image/bmp");
    expect(image?.bytes.slice(14)).toEqual(Uint8Array.from(dib));
    resource[104 + 32] = 1;
    expect(read()?.mime).not.toBe("image/bmp");
  });

  it("recovers a split alpha bitmap only when both metafile renderings show the whole image", () => {
    const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNYVR9wAAAFigI69lA6ygAAAABJRU5ErkJggg==", "base64");
    const object = [...int(0xdbc01002), ...int(1), ...zero(16), ...int(1), ...pixel, 0, 0];
    const record = (type: number, data: number[]) => [...int(type), ...int(data.length + 8), ...data];
    const plus = (type: number, flags: number, data: number[]) => record(70, [
      ...int(16 + data.length), ...int(0x2b464d45), ...word(type), ...word(flags),
      ...int(data.length + 12), ...int(data.length), ...data
    ]);
    const fallback = (rop: number, depth: number) => record(81, [
      ...zero(32), ...[1, 1, 80, 48, 128, 4, 0, rop, 1, 1, 40, 1, 1].flatMap(int),
      ...word(1), ...word(depth), ...zero(36)
    ]);
    const read = (clip = 1, key = 7, extent = 1) => {
      const resource = [...record(1, [...zero(32), ...int(0x464d4520), ...int(0x10000), ...zero(40)]),
        ...plus(0x4001, 1, zero(16)), ...plus(0x4008, 0x8507, [...int(object.length), ...object.slice(0, 60)]),
        ...plus(0x4008, 0x8500 | key, [...int(object.length), ...object.slice(60)]),
        ...plus(0x401b, 0x4007, [...int(-1), ...int(2), ...zero(8), ...int(0x3f800000), ...int(0x3f800000),
          ...int(3), ...[0,0,extent,0,0,1].flatMap(word)]),
        ...record(30, [...zero(8), ...int(clip), ...int(1)]), ...fallback(0xee0086, 1), ...fallback(0x8800c6, 8),
        ...plus(0x4002, 0, []), ...record(14, zero(12))];
      resource.splice(48, 4, ...int(resource.length));
      const data = new Binary(Uint8Array.from(pool(resource)));
      return readPictures(new StyleReader(data, 0, data.byteLength)).get(7);
    };
    expect(read()).toEqual({ mime: "image/png", bytes: Uint8Array.from(pixel) });
    expect(read(0)?.mime).not.toBe("image/png");
    expect(read(1, 8)?.mime).not.toBe("image/png");
    expect(read(1, 7, -1)?.mime).not.toBe("image/png");
  });
});
