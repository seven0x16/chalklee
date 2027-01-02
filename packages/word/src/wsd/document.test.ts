import { describe, expect, it } from "vitest";
import { parseWsd } from "./document";
import { Binary, readBoxHeader, readLine } from "./binary";
import { StyleReader } from "./styleReader";
import { lineWriter } from "./runs";
import { blankSettings, choiceSettings, choiceStyle, choiceWidths, printedAnswers, printVisibility } from "./choices";
import { appendEquation, equationText, readEquation } from "./formula";
import type { WordInline, WordPrintMathRun } from "../model";
import { answerSpaces, framePadding, indentStyles, leaderPitch, mixedLineHeight, paragraphMetrics, printTabs } from "./metrics";
import { characterStyles, printTypography, schemeColor } from "./styles";

const u16 = (value: number) => [value & 255, value >>> 8 & 255];
const i32 = (value: number) => [...u16(value), ...u16(value >>> 16)];
const oldPrintRecord = (pattern = "·#n·", bytes = 36) => [...Array(bytes).fill(0), 255, 254, 255, pattern.length, ...Buffer.from(pattern, "utf16le")];
function line(text: string, objects: number[] = []) {
  const characters = text.replace(/[\x04-\x08]/g, "").length;
  return [...u16(1), ...i32(text.length), ...Buffer.from(text, "utf16le"), ...(characters ? [...u16(characters), ...u16(1)] : []), ...objects];
}
function original(...lines: number[][]) {
  const bytes = [0, ...Buffer.from("WSTUDIO7"), 8, 0, 2, 0, 1, ...Array(18).fill(0),
    0x80, 3, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0, ...i32(lines.length),
    ...lines.flatMap(row => [...row, ...u16(0), ...u16(50), ...u16(150), ...i32(0), 0]), ...u16(65535), ...i32(0)];
  return Uint8Array.from([...bytes, ...i32(bytes.length + 8), ...i32(-1)]);
}
function styledOriginal(styles: number[], lines: [number, number[]][]) {
  const bytes = [...original().slice(0, 32), ...styles, ...u16(65535), ...u16(0x380), ...i32(1), ...u16(1), ...u16(1),
    ...u16(0), ...i32(lines.length), ...lines.flatMap(([key, row]) => [...row, ...u16(key), ...u16(50), ...u16(150), ...i32(0), 0]),
    ...u16(65535), ...i32(0)];
  return Uint8Array.from([...bytes, ...i32(bytes.length + 8), ...i32(-1)]);
}
const slot = (text: string, objects?: number[]) => [...u16(16), ...i32(1), ...line(text, objects), ...u16(0), ...u16(65535), ...u16(0)];
const multiline = (...rows: string[]) => [...u16(16), ...i32(rows.length), ...rows.flatMap(s => [...line(s), ...u16(0)]), ...u16(65535), ...u16(0)];

describe("EE originals", () => {
  it("keeps text runs and scaled words around bookmarks in prose and equations", () => {
    const bookmark = [...u16(0x82), ...u16(91)];
    const text = "甲𝑥";
    const scaled = [...u16(0x23), ...u16(2), ...u16(0), ...i32(0x3f400000), text.length, ...Buffer.from(text, "utf16le")];
    const root = [...u16(0x12), ...u16(1), 1, 0, 1, ...slot("x\x04y", bookmark)];
    const document = parseWsd(original(line("前\x04中\x08\x08后", [...bookmark, ...scaled, ...root]), line("下段")));
    expect(document.sections[0].blocks).toMatchObject([
      { inlines: [{ text: "前中" }, { text }, { latex: "\\sqrt{xy}" }, { text: "后" }] },
      { inlines: [{ text: "下段" }] }
    ]);
    const data = new Binary(Uint8Array.from(scaled));
    expect(readEquation(data, 0, 0, { theme: "#000", palette: [], fonts: new Map([[2, { size: 20 }]]) }))
      .toMatchObject({ plain: text, plainStyle: { size: 15 }, end: scaled.length });
    expect(() => readEquation(new Binary(data.bytes(0, scaled.length - 1)), 0)).toThrow();
    expect(() => parseWsd(original(line("甲\x04乙", scaled)))).toThrow();
  });

  it.each([0x0109082b, 0x0109092d, 0x0200002e])("restores inline frame geometry and colors without shifting adjacent objects in %i", version => {
    const settings = version < 0x0109092d ? 0x830e : 0x80fe;
    const frame = [...u16(0x30), ...u16(5), ...u16(settings), 1, ...slot("甲"), ...u16(80), 25, 1,
      ...i32(0xff113355), ...i32(0xffaaccee), ...(version >= 0x0200002e ? [4, 0, 6, 0] : [])];
    const bytes = Uint8Array.from([...Array(8).fill(0), ...i32(version), ...frame, ...u16(0x21), ...u16(5), 2, 1]);
    const data = new Binary(bytes), styles = { theme: "#000", palette: [], fonts: new Map([[5, { size: 16 }]]) };
    const box = readEquation(data, 12, 0, styles);
    expect(box).toMatchObject({ end: 12 + frame.length, plain: "甲", printFrame: {
      shape: 1, line: "dotted", minimum: 2.5, stroke: "#113355", fill: "#aaccee"
    } });
    expect(box.printFrame?.insetX).toBeCloseTo(240 * 96 / 10160);
    expect(box.printFrame?.width).toBeCloseTo(80 * 96 / 10160);
    expect(readEquation(data, box.end)).toMatchObject({ latex: "2", end: bytes.length });
    expect(() => readEquation(new Binary(bytes.subarray(0, box.end - 1)), 12, 0, styles)).toThrow();
  });

  it("migrates only old framed delimiters, retaining their first slot and consuming the entire record", () => {
    const item = [...u16(0x13), ...u16(2), ...u16(0xf00e), 2, ...slot("甲"), ...slot("乙")];
    const read = (version: number) => readEquation(new Binary(Uint8Array.from([
      ...Array(8).fill(0), ...i32(version), ...item
    ])), 12, 0, { theme: "#000", palette: [], fonts: new Map() });
    const old = read(0x0109082b);
    expect(old).toMatchObject({ plain: "甲", end: 12 + item.length, printFrame: { shape: 5, stroke: "#000000" } });
    expect(old.ml).not.toContain("乙");
    // The legacy code is not a valid pair of independent delimiters.
    expect(() => read(0x0109082c)).toThrow(RangeError);
    item.splice(4, 2, 0xc4, 0x44);
    expect(read(0x0109082c).latex).toContain("\\left(");
  });

  it.each([0x01020104, 0x01050005, 0x0106060a, 0x0106070b])("reads compact and unassigned early equation slots in %i", version => {
    const box = version < 0x01050005 ? [16] : [...u16(16), ...i32(1)];
    const item = (value: string) => [...box, ...line(value), ...version >= 0x0106070b ? u16(65535) : [], ...u16(50)];
    const bytes = Uint8Array.from([...Array(8).fill(0), ...i32(version), ...u16(0x11), ...u16(1), 0, 0, 2, ...item("a"), ...item("b")]);
    expect(readEquation(new Binary(bytes), 12)).toMatchObject({ latex: "\\frac{a}{b}", end: bytes.length });
    expect(() => readEquation(new Binary(bytes.slice(0,-1)), 12)).toThrow();
  });

  it.each([[6, 100], [7, 40]])("migrates compact multiline equation style %i before measuring rows", (style, gap) => {
    const bytes = Uint8Array.from([...Array(8).fill(0), ...i32(0x01020104), ...u16(0x13), ...u16(1), 0, 0x11, 1,
      style | 8, ...i32(2), ...line("x=1"), ...line("y=2"), ...u16(20)]);
    const value = readEquation(new Binary(bytes), 12);
    expect(value.end).toBe(bytes.length);
    expect(value.ml).toContain(`data-ee-gap="${gap}"`);
    expect(value.ml.includes("data-ee-equal")).toBe(style === 6);
    expect(value.latex).toContain("\\begin{array}{l}x=1\\\\y=2\\end{array}");
  });

  it.each([[16, false, false], [24, false, true], [0x8010, true, true]] as const)(
    "applies compressed row spacing in the correct formula context for %i", (flags, outer, nested) => {
      const rows = [...u16(flags), ...multiline("x=1", "y=2").slice(2)];
      const system = [...u16(0x13), ...u16(1), ...u16(0x1100), 1, ...rows];
      const root = [...u16(0x12), ...u16(1), 1, 0, 1, ...slot("\x08", system)];
      for (const [formula, compact] of [[system, outer], [root, nested]] as const) {
        const block = parseWsd(original(line("\x08末", formula))).sections[0].blocks[0];
        if (block.kind !== "paragraph" || block.inlines[0].kind !== "math") throw new Error();
        expect(block.inlines[0].mathml).toContain("data-ee-gap");
        expect(block.inlines[0].mathml?.includes("data-ee-compact")).toBe(compact);
        expect(block.inlines[1]).toMatchObject({ text: "末" });
      }
    });

  it("uses a single horizontal row for side-by-side entries of an equation box", () => {
    const rows = [...u16(0x70), ...multiline("a", "b", "c").slice(2, -2), ...u16(80)];
    const system = [...u16(0x13), ...u16(1), ...u16(0x1100), 1, ...rows];
    expect(parseWsd(original(line("\x08末", system))).sections[0].blocks[0]).toMatchObject({ inlines: [
      { latex: "\\left\\{\\begin{matrix}a&b&c\\end{matrix}\\right.", mathml: expect.stringContaining('data-ee-horizontal="80"') },
      { text: "末" }
    ] });
  });

  it("accepts independent equation and body roles without consuming the next paragraph", () => {
    const content = [...u16(16), ...i32(1), ...line("x"), ...u16(-3), ...u16(7), ...u16(25)];
    const root = [...u16(0x12), ...u16(1), 1, 0, 1, ...content];
    const bytes = original(line("前\x08后", root), line("下段"));
    bytes.set(u16(8), bytes.length - 14);
    expect(parseWsd(bytes).sections[0].blocks).toMatchObject([
      { inlines: [{ text: "前" }, { latex: "\\sqrt{x}" }, { text: "后" }] },
      { inlines: [{ text: "下段" }] }
    ]);
  });

  it("reads the note body, role and extended flags before resuming the surrounding line", () => {
    const row = (s: string, objects?: number[]) => [...line(s, objects), ...u16(0), ...u16(50), ...u16(150), ...i32(0), 0];
    const frac = [...u16(0x11), ...u16(1), ...u16(0), 2, ...slot("1"), ...slot("2")];
    const note = [...u16(0xc0), ...u16(1), ...u16(0), ...u16(16), ...i32(2), ...row("注\x08", frac), ...row("续"),
      ...u16(65535), 2, ...i32(0x1000)];
    const document = parseWsd(original(line("甲\x07乙\x08丙", [...note, ...frac]), line("下一段")));
    expect(document.sections[0].blocks).toMatchObject([
      { inlines: [{ text: "甲" }, { text: "①", noteRef: expect.any(String) }, { text: "乙" }, { latex: "\\frac{1}{2}" }, { text: "丙" }] },
      { noteId: expect.any(String), inlines: [{ text: "① " }, { text: "注" }, { latex: "\\frac{1}{2}" }] },
      { noteId: expect.any(String), inlines: [{ text: "续" }] },
      { inlines: [{ text: "下一段" }] }
    ]);
    expect(() => parseWsd(original(line("甲\x07", note.slice(0, 14))))).toThrow();
  });

  it.each([
    [0x0109082b, 0x8016, 0], [0x0109092d, 0x8016, 0], [0x0109092d, 0x7fff, 0x7fff],
    [0x0200002e, 0x8016, 0x8016]
  ])("normalizes legacy question keys for version %i and key %i", (version, key, question) => {
    const bytes = Uint8Array.from([...Array(8).fill(0), ...i32(version), ...u16(3), ...u16(10), ...u16(150),
      ...u16(0xffff), ...u16(key), ...u16(19)]);
    const data = new Binary(bytes);
    const row = data.paragraphTrailer(12);
    expect(row).toEqual({ end: 22, question });
    expect(data.word(row.end)).toBe(19);
  });

  it("reads the optional paragraph mark and independent role, question and style references", () => {
    const header = [...original().slice(0, 44), ...i32(2)];
    const row = [...line("甲"), ...u16(0x8005), ...u16(50), 1, ...u16(145), ...i32(0), 7, ...u16(16), ...u16(23), ...u16(45)];
    const bytes = [...header, ...row, ...line("乙"), ...u16(2), ...u16(50), ...u16(150), ...i32(0), 4, ...u16(8), ...u16(65535), ...i32(0)];
    const data = new Binary(Uint8Array.from([...bytes, ...i32(bytes.length + 8), ...i32(-1)]));
    const trailer = header.length + line("甲").length;
    expect(data.paragraphStyle(trailer)).toBe(5);
    expect(data.paragraphPitch(trailer)).toBe(145);
    expect(data.paragraphTrailer(trailer)).toEqual({ end: header.length + row.length, question: 23, header: 45 });
    expect(parseWsd(data.bytes(0, data.byteLength)).sections[0].blocks).toMatchObject([
      { inlines: [{ text: "甲" }] }, { inlines: [{ text: "乙" }] }
    ]);
    expect(() => new Binary(data.bytes(0, header.length + row.length - 1)).paragraphEnd(trailer)).toThrow(RangeError);
  });

  it.each([
    [0x01020104, [0x20], 1], [0x01020104, [0x28, ...i32(3)], 3],
    [0x01050005, [...u16(0x20), ...i32(3)], 3]
  ] as const)("reads implicit and explicit line counts in %i", (version, compact, count) => {
    const data = new Binary(Uint8Array.from([...i32(0), ...i32(0), ...i32(version), ...compact, ...line("甲")]));
    const head = readBoxHeader(data, 12);
    expect(head).toMatchObject({ count, flags: 32, alignment: 32 });
    expect(readLine(data, head.start).text).toBe("甲");
  });

  it.each([
    [0x01070613, 0xc004, 4], [0x01070614, 0xc004, 0xc004], [0x0200002e, 0xc65e, 0xc000],
    [0x0200012f, 0xc65e, 0xc65e], [0x02000533, 0xc00f, 0xc00f], [0x02000634, 0xc003, 0xc003]
  ])("separates tab attributes, line breaks and text style IDs in %i", (version, mask, expected) => {
    const old = version < 0x02000634;
    const value = "甲\n\t乙";
    const bytes = [...i32(0), ...i32(0), ...i32(version), ...u16(0), ...i32(value.length),
      ...Buffer.from(value, "utf16le"), ...u16(old ? 2 : 4), ...u16(7),
      ...old ? [...u16(0xc001), ...u16(mask)] : [], ...u16(88)];
    const data = new Binary(Uint8Array.from(bytes));
    const { text, end } = readLine(data, 12);
    const inlines: WordInline[] = [];
    const writer = lineWriter(data, 18 + 2 * value.length, inlines, new Map([[7, { bold: true }]]), undefined, [],
      { fonts: new Map(), palette: [], theme: "#000", tabs: new Map([[7, old ? 1 : mask], [mask, 0]]) });
    writer.writeRun(text, end);
    expect(writer.tabs).toEqual([expected]);
    expect(data.word(end + data.controlBytes(text))).toBe(88);
    expect(inlines.map(i => i.kind === "text" ? i.text : "").join("")).toBe(value);
    expect(inlines.at(-1)).toMatchObject({ style: { bold: true } });
  });

  it("keeps all leader shapes in character order, including default left stops", () => {
    const hints = printTabs([0, 0x4001, 0x4002, 0x4003, 0x4004, 0x400f, 0x8000]);
    expect(hints?.map(h => h.leader)).toEqual([undefined, "dot", "hyphen", "underscore", "middleDot", "line", undefined]);
    expect(hints?.map(h => h.right)).toEqual([false, false, false, false, false, false, true]);
  });

  it("preserves adjacent tabbed instructions and the grid of an earlier text document", () => {
    const row = (values: number[]) => [...values, ...u16(0), ...u16(50), ...u16(150), ...u16(65535)];
    const table = [...u16(0x80), ...i32(1), ...u16(1), ...u16(1), ...u16(16), ...i32(1),
      ...row(line("得分")), ...u16(65535), ...u16(0), ...i32(0), ...u16(1), ...u16(1), ...u16(0),
      ...Array(14).fill(0), ...i32(12000), ...i32(3000), ...Array(21).fill(0), ...u16(65535)];
    const tab = [...u16(1), ...i32(2), ...Buffer.from("\t甲", "utf16le"), ...u16(1), ...u16(1), ...u16(0)];
    const data = Uint8Array.from([0, ...Buffer.from("WSTUDIO"), ...i32(0x01080822), ...i32(0x100), ...Array(16).fill(0),
      ...u16(0x380), ...i32(1), ...u16(1), ...u16(1), ...u16(0), ...i32(3),
      ...row(line("\x06", table)), ...row(tab), ...row(line("乙")), ...u16(65535), ...i32(0), ...oldPrintRecord("第#n页，共#N页")]);
    expect(parseWsd(data).sections[0].blocks).toMatchObject([
      { kind: "table", rows: [[{ blocks: [{ inlines: [{ text: "得分" }] }] }]] },
      { inlines: [{ text: "\t甲" }] }, { inlines: [{ text: "乙" }] }
    ]);
  });

  it("uses math alphabet defaults only where the source run lacks its own face", () => {
    const typography = { punctuation: "full", minimumWidth: 1, script: .6, nestedScript: .6,
      variableFace: "FS Math Type", capitalFace: "fzletter", greekFace: "Times New Roman",
      greekCapitalFace: "FS Math Type", numberFace: "fzletter" } as const;
    const value = "xAαΔ123", styles = { theme: "#000", palette: [], fonts: new Map(), typography };
    const data = new Binary(Uint8Array.from([...i32(0), ...i32(0), ...i32(0x02000837),
      ...u16(value.length), ...u16(1), ...u16(2), ...u16(2)]));
    const runs: WordPrintMathRun[] = [], inlines: WordInline[] = [];
    const writer = lineWriter(data, 12, inlines, undefined, new Map([[1, undefined], [2, "Times New Roman"]]), runs, styles);
    writer.writeRun(value + "yB");
    expect(inlines).toEqual([{ kind: "text", text: value + "yB", style: {} }]);
    expect(runs.map(r => [r.start, r.end, r.face])).toEqual([
      [0, 1, "FS Math Type"], [1, 2, "fzletter"], [2, 3, "Times New Roman"],
      [3, 4, "FS Math Type"], [4, 7, "fzletter"], [7, 9, "Times New Roman"]
    ]);
  });

  it("locates the print settings after extended metadata and the optional assignment header", () => {
    const empty = [255, 254, 255, 0];
    const settings = (v: number, mode: number, width: number) => {
      const fonts = Array.from({ length: 11 }, (_, i) => {
        const name = ({ 2: "Times New Roman", 3: "FS Math Type", 4: "fzletter", 5: "FS Math Type",
          7: "fzletter", 10: "Times New Roman" } as Record<number, string>)[i] ?? "";
        return [name.length, ...Buffer.from(name, "utf16le"), ...u16(i === 4 ? 2 : 0)];
      });
      return Uint8Array.from([...original().slice(0, 8), ...i32(v), ...Array(8).fill(0),
        255, 254, 255, 255, ...u16(260), ...Array(520).fill(0), ...Array(7).fill(empty).flat(),
        ...i32(32), ...Array(20).fill(0), ...empty, ...Array(5).fill(0), ...fonts.flat(),
        ...Array.from({ length: 18 }, (_, i) => u16(({ 3: 60, 4: 55, 5: 80, 7: 250, 8: 125, 9: 50, 13: 65, 14: 75, 15: 90 } as Record<number, number>)[i] ?? 100)).flat(),
        ...i32(0x8065), ...u16(20), ...Array(v >= 0x02000735 ? 16 : 12).fill(0), ...u16(mode), ...u16(width)]);
    };
    const data = settings(0x02000837, 0x7a, 700);
    expect(printTypography(new Binary(data))).toEqual({ punctuation: "mixed", minimumWidth: .7, script: .6,
      nestedScript: .65, sideLimit: .55, nestedSideLimit: .75, arrowWidth: 2.5, smallFraction: .8, boxFraction: .9, matrixColumnGap: 1.25, matrixRowGap: .5,
      denominatorGap: .2, fenceTolerance: .2, fenceModes: 0x65, variableFace: "FS Math Type", numberFace: "fzletter",
      functionFace: "Times New Roman", greekFace: "fzletter", greekCapitalFace: "FS Math Type", capitalFace: "Times New Roman" });
    expect(printTypography(new Binary(settings(0x02000634, 0x79, 500)))?.capitalFace).toBe("fzletter");
    const compact = settings(0x0200002e, 0x79, 500);
    compact[compact.length - 21] = 0;
    expect(printTypography(new Binary(compact))?.denominatorGap).toBe(.125);
    compact[compact.length - 8] = 16;
    expect(printTypography(new Binary(compact))?.denominatorGap).toBe(.2);
    expect(printTypography(new Binary(settings(0x02000032, 0x79, 500)))).toMatchObject({ punctuation: "compact", minimumWidth: .5 });
    expect(printTypography(new Binary(data.subarray(0, data.length - 1)))).toBeUndefined();
    expect(printTypography(new Binary(settings(0x02000837, 1, 1200)))).toBeUndefined();
    data[24] = 255; data[25] = 255;
    expect(printTypography(new Binary(data))).toBeUndefined();
  });

  it("reads mixed answer-space records without extending into the following font table", () => {
    const record = (key: number, mask: number, ...values: number[]) =>
      [...u16(key), mask, ...Array(16).fill(0x42), ...values.flatMap(u16)];
    const bytes = Uint8Array.from([...original().slice(0, 32), ...u16(3), ...u16(10),
      ...record(1, 6, 600, 400), ...record(5, 7, 2, 550, 200), ...record(10, 2, 250)]);
    const read = (n: number) => answerSpaces(new Binary(bytes), n);
    expect([...read(bytes.length)]).toEqual([
      [1, { height: 6, minimum: 4, locked: false }], [5, { height: 5.5, minimum: 2, locked: true }],
      [10, { height: 2.5, minimum: .01, locked: false }]
    ]);
    expect(read(bytes.length - 1).size).toBe(0);
    bytes[38] = 8;
    expect(read(bytes.length).size).toBe(0);
  });

  it("keeps the position of two floating canvases inside one continuous font run", () => {
    const zeros = (n: number) => Array(n).fill(0);
    const canvas = (flags: number) => [...u16(0x2020), ...u16(65535), ...u16(16), ...zeros(14),
      ...i32(flags), ...i32(0), ...i32(1), ...u16(0x3109), ...i32(0), ...u16(7), ...u16(0x6001), 0,
      ...u16(1), ...i32(800), ...i32(500), ...i32(0xff01), ...i32(0), ...i32(200), ...zeros(9)];
    const object = (flags: number) => [...u16(0x81), ...i32(0), ...i32(2500), ...canvas(flags)];
    const body = original(line("边界前\x05\x05边界后", [...object(10), ...object(13)]));
    const bytes = [...body.slice(0, 32), ...u16(1), ...u16(0), ...u16(0), 1, 0, 0, 0, 0, 0xe4, 0,
      ...u16(2), ...u16(0x2080), ...[84000, 118800, 6000, 7000, 12000, 9000].flatMap(i32),
      ...u16(1200), ...u16(1200), ...u16(1), ...canvas(0), ...u16(512), ...u16(1), ...canvas(0),
      ...u16(0), ...u16(0x2001), ...zeros(12), ...u16(2), ...zeros(8), ...u16(1),
      ...u16(0x2020), ...u16(65535), ...zeros(65), ...body.slice(32, -8)];
    const doc = parseWsd(Uint8Array.from([...bytes, ...i32(bytes.length + 8), ...i32(-1)]));
    const [owner, images] = doc.sections[0].blocks;
    expect(owner).toMatchObject({ inlines: [{ text: "边界前" }, { text: "边界后" }] });
    expect(images).toMatchObject({ inlines: [{ kind: "image" }, { kind: "image" }], print: {
      anchor: { ownerId: owner.id, horizontal: 10, afterInlines: 1 },
      additionalAnchors: [{ horizontal: 13, afterInlines: 1 }]
    } });
  });

  it("matches text sections to their own paper, paints a facing grid and reuses the master", () => {
    const dictionary = [...u16(1), ...u16(0), ...u16(0), 1, 0, 0, 0, 0, 0xe4, 0];
    const canvas = [...u16(1), ...u16(0x2020), ...u16(65535), ...u16(16), ...Array(22).fill(0), ...i32(1),
      ...u16(0x3109), 7, 0, 2, 4, ...u16(65535), ...u16(0x6002), 0, ...u16(2), ...i32(0), ...i32(0), ...i32(4000), ...i32(4000),
      0, ...i32(0x3f800000), 4, 4, ...u16(0xff0a), ...i32(40), ...i32(0), 0];
    const master = (key: number, height: number) => [...u16(key), ...u16(0x2080), ...i32(84000), ...i32(height),
      ...i32(6000), ...i32(7000), ...i32(12000), ...i32(9000), ...u16(1200), ...u16(1200), ...canvas, ...u16(key === 5 ? 768 : 512), ...canvas, ...(key === 5 ? [...u16(0), ...canvas] : [])];
    const section = (key: number, start: number) => [...u16(start ? 0 : 3), ...u16(0x2001), ...Array(12).fill(0),
      ...u16(key), ...Array(8).fill(0), ...u16(start), ...u16(0x2020), ...u16(65535), ...Array(65).fill(0),
      ...original(line(""), line("条目\t1")).slice(32, -8)];
    const input = [...original().slice(0, 32), ...dictionary, ...master(2, 118800), ...master(5, 108000),
      ...section(5, 0), ...section(2, 1), ...section(2, 3)];
    const bytes = Uint8Array.from([...input, ...i32(input.length + 8), ...i32(-1)]);
    const source = bytes.slice(), doc = parseWsd(bytes);
    expect(bytes).toEqual(source);
    expect(doc.sections).toHaveLength(3);
    expect(doc.sections.map(s => s.pageNumberStart)).toEqual([undefined, 1, 3]);
    expect(doc.sections.map(s => Math.round(s.page.height))).toEqual([1020, 1123, 1123]);
    expect(doc.sections.map(s => s.blocks.length)).toEqual([1, 1, 1]);
    expect(doc.sections[0].blocks[0]).toMatchObject({ print: { blankLines: 1 } });
    expect(doc.assets).toHaveLength(4);
    const cover = doc.sections[0].paperArt!;
    expect(cover.first).toBeDefined();
    // The cover and the odd page use identical grid artwork.
    expect(cover.first!.asset).toBe(cover.odd!.asset);
    expect(cover.even!.asset).not.toBe(cover.odd!.asset);
    const art = doc.sections[1].paperArt!;
    expect(art.mirror).toBe(true);
    expect(art.first).toBeUndefined();
    expect(doc.sections[2].paperArt).toEqual(art);
    expect(art.odd!.asset).not.toBe(art.even!.asset);
    const svg = new TextDecoder().decode(doc.assets[art.even!.asset].bytes);
    expect(svg).toContain("M1000 0V4000");
    expect(svg).toContain("M0 3000H4000");
  });
  it("gives column markers inside a prompt their own grid without consuming the following question", () => {
    const styles = [...u16(1), ...u16(0), ...u16(0), 1, 8, 4, 1, 0, 0xe4, 0];
    const blank = [...u16(0x2020), ...u16(65535), ...u16(16), ...Array(26).fill(0)];
    const paper = [...u16(2), ...u16(0x2080), ...[84000, 118800, 8000, 8000, 8000, 8000].flatMap(i32),
      ...u16(1200), ...u16(1200), ...u16(1), ...blank, ...Array(48).fill(0), ...u16(1), ...blank, ...Array(23).fill(0),
      ...[0x26, 0, 20, 50, 0xfeff].flatMap(u16), 255, 2, ...Buffer.from("#n", "utf16le")];
    const section = [...u16(1), ...u16(0x2001), ...Array(12).fill(0), ...u16(2), ...Array(10).fill(0), ...blank, ...Array(37).fill(0)];
    const column = [...u16(0x27), ...u16(1), ...u16(0x8000)];
    const fraction = [...u16(0x11), ...u16(1), 0, 0, 2, ...slot("1"), ...slot("2")];
    const prompt = line("选出分数\x08甲\x08\x08", [...column, ...column, ...fraction]);
    const body = [...original().slice(0, 32), ...styles, ...paper, ...section, ...original(prompt, line("下一题")).slice(32, -8)];
    const input = Uint8Array.from([...body, ...i32(body.length + 8), ...i32(-1)]);
    const copy = input.slice();
    expect(parseWsd(input).sections[0].blocks).toMatchObject([
      { marker: "1．", inlines: [{ text: "选出分数" }] },
      { styleId: "ee-continuation", optionStarts: [0, 1],
        inlines: [{ text: "A．甲" }, { text: "　B．" }, { kind: "math", latex: "\\frac{1}{2}" }] },
      { marker: "2．", inlines: [{ text: "下一题" }] }
    ]);
    expect(input).toEqual(copy);
  });

  it("reads per-question answer areas and a page number on otherwise blank stationery", () => {
    const record = (id: number, height: number) => [...u16(id), ...u16(7), ...Array(7).fill(0), ...u16(100),
      ...Array(6).fill(0), ...u16(1), ...u16(height), ...u16(100)];
    const spaces = [...u16(2), ...u16(12), ...record(7, 500), ...record(12, 100)];
    const styles = [...u16(2), ...u16(1), ...u16(0), 1, 8, 4, 1, 0, 0xe4, 0, ...u16(1), 1, 11, 4, 0, 0, 0xe4, 0];
    const blank = [...u16(0x2020), ...u16(65535), ...u16(16), ...Array(26).fill(0)];
    const paper = [...u16(2), ...u16(0x2080), ...[84000, 118800, 8000, 8000, 8000, 8000].flatMap(i32),
      ...u16(1200), ...u16(1200), ...u16(1), ...blank, ...Array(48).fill(0), ...u16(1), ...blank, ...Array(23).fill(0),
      ...[0x26, 0, 20, 50, 0xfeff].flatMap(u16), 255, 4, ...Buffer.from("第#n页", "utf16le")];
    const section = [...u16(1), ...u16(0x2001), ...Array(12).fill(0), ...u16(2), ...Array(10).fill(0), ...blank, ...Array(37).fill(0)];
    const row = (text: string, id?: number) => [...line(text), ...u16(id ? 0 : 1), ...u16(50), ...u16(200),
      ...i32(0), ...(id ? [2, ...u16(id)] : [0])];
    const raw = [...original().slice(0, 32), ...spaces, ...styles, ...paper, ...section,
      ...original(line("x"), line("x"), line("x")).slice(32, 48), ...row("甲", 7), ...row(""), ...row("乙", 12), ...u16(65535), ...i32(0)];
    const doc = parseWsd(Uint8Array.from([...raw, ...i32(raw.length + 8), ...i32(-1)]));
    expect(doc.sections[0].blocks).toMatchObject([
      { marker: "1．" }, { marker: "2．", print: { blankLines: 1, answerHeight: 140, blankHeight: 140, answerExpand: true } }
    ]);
    expect(doc.sections[0].footer[0]).toMatchObject({ inlines: [{ text: "第" }, { kind: "page-number" }, { text: "页" }],
      textStyle: { size: 14 }, style: { linePixels: 14 } });
    expect(doc.sections[0].page.footer).toBeCloseTo((8000 - 20 * 40) * 96 / 10160 - 14);
    expect(doc.assets).toHaveLength(0);
    for (const [flags, odd, even] of [[0x06, "left"], [0x46, "right"], [0x66, "left", "right"], [0x86, "right", "left"]] as const) {
      const copy = Uint8Array.from([...raw, ...i32(raw.length + 8), ...i32(-1)]);
      const footerAt = 32 + spaces.length + styles.length + paper.length - 20;
      copy[footerAt] = flags;
      const printed = parseWsd(copy).sections[0];
      expect(printed.footer[0]).toMatchObject({ kind: "paragraph", style: { align: odd } });
      if (even) expect(printed.evenFooter?.[0]).toMatchObject({ kind: "paragraph", style: { align: even } });
      else expect(printed.evenFooter).toBeUndefined();
    }
    const footerAt = 32 + spaces.length + styles.length + paper.length - 20;
    const folio = (flags: number, text: string) => {
      const source = [...raw.slice(0, footerAt), ...u16(flags), ...raw.slice(footerAt + 2, footerAt + 11),
        text.length, ...Buffer.from(text, "utf16le"), ...raw.slice(footerAt + 20)];
      return parseWsd(Uint8Array.from([...source, ...i32(source.length + 8), ...i32(-1)])).sections[0];
    };
    expect(folio(0x24, "## #n/#c")).toMatchObject({ titlePage: true, firstFooter: [],
      footer: [{ printFolio: { edge: "bottom" }, inlines: [
        { text: "#" }, { text: " " }, { kind: "page-number" }, { text: "/" }, { kind: "page-number", reference: "last" }
      ] }] });
    expect(folio(0x27, "#n").footer).toHaveLength(0);
    expect(folio(0x602, "#n").footer[0]).toMatchObject({ printFolio: { format: 6, edge: "top" } });
    expect(folio(0x0e, "#n")).toMatchObject({
      footer: [{ printFolio: { edge: "bottom" } }], evenFooter: [{ printFolio: { edge: "top" } }]
    });
  });
  it("reads sparse indents, relative leading and absolute pitch without guessing missing styles", () => {
    const bytes = Uint8Array.from([...original().slice(0, 32), ...u16(2), ...u16(9), ...u16(0), 0,
      ...u16(9), 0b11011, ...u16(-200), ...u16(127), ...u16(-50), ...u16(0)]);
    const data = new Binary(bytes);
    const { table } = indentStyles(data, bytes.length, new Set([9]));
    expect(paragraphMetrics(16, 125, table.get(9))).toEqual({
      indent: 32, left: 48, right: 0, before: 8, after: 0, linePixels: 20
    });
    for (const align of ["left", "justify", "center", "right"] as const) {
      expect(paragraphMetrics(16, 125, table.get(9), 0, align)).toMatchObject({
        indent: align === "left" || align === "justify" ? 32 : 0, left: 48, right: 0, before: 8
      });
    }
    expect(paragraphMetrics(16, -2540).linePixels).toBe(24);
    expect(paragraphMetrics(16, 100, undefined, 50).linePixels).toBe(24);
    expect(paragraphMetrics(16, 200, undefined, 50).linePixels).toBe(32);
    expect(paragraphMetrics(16, 0, undefined, -1270).linePixels).toBe(28);
    expect(indentStyles(data, bytes.length - 1, new Set([9])).table.size).toBe(0);
    expect(indentStyles(data, bytes.length, new Set([8])).table.size).toBe(0);
  });
  it("reserves both sides of the baseline for a leader and its neighboring typeface", () => {
    expect(mixedLineHeight(14, 21, 760, 240)).toBeCloseTo(2240 * 96 / 10160);
    expect(mixedLineHeight(14, 21, 1005, 216)).toBe(21);
    // Text ascender, leader descender and two half-spaces in paper units.
    const height = (1272 + 261 + 2 * 370) * 96 / 10160;
    expect(leaderPitch(14, 21, "楷体", 7, 21)).toBeCloseTo(height);
    expect(leaderPitch(14, 21, "宋体", 7, 24)).toBeCloseTo(height);
    expect(leaderPitch(14, 21, "宋体", 7, 24, true)).toBe(21);
    expect(leaderPitch(14, 28, "仿宋", 7, 23)).toBe(28);
    expect(leaderPitch(14, 21, undefined, 7, 22)).toBe(22);
    expect(mixedLineHeight(14, 21, NaN, NaN)).toBe(21);
  });
  it("reserves only the uncovered ascent or descent around a numbered frame", () => {
    expect(framePadding(24, 18, 16, 24, .75)).toEqual({ top: 0, bottom: 2 });
    expect(framePadding(32, 21, 16, 24, .75)).toEqual({ top: 0, bottom: 0 });
    expect(framePadding(24, 13, 16, 24, .75)).toEqual({ top: 3, bottom: 0 });
    expect(mixedLineHeight(14, 28, 760, 240, 7)).toBe(28);
  });
  it("resolves font emphasis and every named color scheme independently of the direct text style", () => {
    const colors = (key: number, accent: number) => [...u16(key), ...i32(0), ...Array.from({ length: 12 }, (_, i) =>
      i === 0 ? 0xff000000 : i === 9 ? accent : 0xffffffff).flatMap(i32)];
    const bytes = Uint8Array.from([...original().slice(0, 32), ...u16(4),
      ...u16(0), ...u16(0x1800), ...u16(0), ...u16(1), ...i32(0),
      ...u16(4), ...u16(0x22), ...u16(1), ...i32(0x11002), ...i32(1200), ...u16(0),
      ...u16(2), ...u16(3), ...colors(0, 0xfff79646), ...colors(3, 0xff306080)]);
    const { fonts, runs, palettes } = characterStyles(new Binary(bytes), bytes.length);
    expect(fonts.get(4)).toMatchObject({ italic: true, bold: true, underline: true, size: 16 });
    expect(runs.get(4)).toEqual({ italic: true, underline: true, size: 16 });
    expect(schemeColor(palettes.get(0)![9], 0x84)).toBe("#ed9043");
    expect(schemeColor(palettes.get(3)![9], 50)).toBe("#97afbf");
  });
  it("reads the origin side, axis legends and pen pattern of a coordinate drawing", () => {
    const float = (n: number) => { const b = Buffer.alloc(4); b.writeFloatLE(n); return [...b]; };
    const labels = [["O"], ["u", "cm"], ["v"]].flatMap(rows => [...u16(8), ...i32(rows.length),
      ...rows.flatMap(name => [...line(name), ...u16(0)]), ...u16(65535), 0, 0]);
    const canvas = [0x20, 0x20, 255, 255, 16, 0, ...Array(22).fill(0), ...i32(2)];
    const axes = [...u16(0x320b), 183, 0, 7, 4, ...u16(65535), ...u16(0x5006), 0, ...u16(3),
      ...[0, 0, -6000, -4000, 6000, 4000].flatMap(i32), ...Array(27).fill(0), ...u16(120), ...Array(44).fill(0),
      ...u16(39), ...[350, 400, 800, 0, -400, 0].flatMap(float), 7, ...labels];
    const stroke = [...u16(0x330f), 207, 16, 7, 4, ...u16(65535), ...i32(0xffff0000), ...i32(3), ...i32(120),
      0, ...u16(1), ...i32(1), ...u16(0x4701), 0, ...u16(2), ...[0, 0, 5000, -2200].flatMap(i32), 100];
    const model = parseWsd(original(line("图"), line("\x08", [64, 0, 0, 0, 0, 0, ...canvas, ...axes, ...stroke])));
    const svg = new TextDecoder().decode(model.assets[0].bytes);
    expect(svg).toMatch(/translate\(350 [^)]*\)[^>]*>.*?>O<\/text>/);
    expect(svg).toMatch(/translate\(6000 [^)]*\)[^>]*>.*?>u<\/text>.*?>cm<\/text>/);
    expect(svg).toContain(">v</text>");
    expect(svg).toContain('stroke="#ff0000"');
    expect(svg).toContain("stroke-dasharray");
  });
  it("separates the tick step from its value and paints both open and closed endpoints", () => {
    const float = (n: number) => { const b = Buffer.alloc(4); b.writeFloatLE(n); return [...b]; };
    const ruler = (flags: number) => [...u16(flags), ...u16(2400), ...i32(10), ...i32(30000)];
    const axes = [...u16(0x320b), 183, 0, 7, 4, ...u16(65535), ...u16(0x5006), 0, ...u16(3),
      ...[0, 0, -6000, 0, 5500, 0].flatMap(i32), ...ruler(0x120), ...ruler(0x20),
      1, 98, ...float(0), ...float(1), ...u16(400), ...u16(60), ...u16(20), ...i32(0xff01), ...i32(0xff01),
      ...Array(25).fill(0), 3, ...float(1), ...float(1), ...u16(1), ...Array(24).fill(0), 4,
      ...u16(8), ...i32(1), ...line("v"), ...u16(0), ...u16(65535), 0, 0, ...i32(0xff01), ...i32(0), ...i32(80), ...u16(0x400), ...u16(0x302)];
    const caps = [...u16(0x330f), 255, 0, 7, 4, ...u16(65535), ...i32(0xff01), ...i32(0), ...i32(100),
      ...u16(0x411), ...u16(0x410), 0, ...u16(1), ...i32(1), ...u16(0x4704), 0, ...u16(4),
      ...[-2400, 0, -2400, -800, 4800, -800, 4800, 0].flatMap(i32)];
    const doc = parseWsd(original(line("\x08", [64, 0, 0, 0, 0, 0, 32, 32, 255, 255, 16, 0,
      ...Array(22).fill(0), ...i32(2), ...axes, ...caps])));
    const svg = new TextDecoder().decode(doc.assets[0].bytes);
    expect(svg).toMatch(/<g aria-label="−3"><path[^>]+h[\d.]+[^>]*\/><text[^>]*>3<\/text>/);
    expect(svg).toContain('aria-label="−6"');
    expect(svg).toContain('aria-label="3"');
    expect(svg).not.toContain('aria-label="6"');
    expect(svg).toContain(">0</text>");
    expect(svg).not.toContain(">v</text>");
    expect(svg).toContain('<circle cx="-2400" cy="0" r="350" fill="#ffffff"');
    expect(svg).toContain('<circle cx="4800" cy="0" r="350" fill="#000000"');
  });

  it("keeps the independent type size of a fraction when an index attaches to it", () => {
    const data = new Binary(Uint8Array.from([...original().slice(0, 32), ...u16(0x11), ...u16(73), 0, 0, 2, ...slot("3"), ...slot("7")]));
    const fraction = readEquation(data, 32, 0, { fonts: new Map([[73, { size: 9 }]]), theme: "#000000", palette: [] });
    const output: WordInline[] = [];
    appendEquation(output, fraction);
    appendEquation(output, { latex: "2", ml: "<mn>2</mn>", script: "sup", end: 0 });
    expect(output).toMatchObject([{ kind: "math", printSize: 9, mathml: expect.stringContaining("<msup>") }]);
  });

  it("reads nested equations at their text offsets, without changing the source", () => {
    const power = [...u16(0x16), ...u16(1), 0x41, 0, 1, ...slot("2")];
    const fraction = [...u16(0x11), ...u16(1), 0, 0, 2, ...slot("1"), ...slot("x\x08", power)];
    const data = original(line("求值：\x08。", fraction), line("第二行"));
    const copy = data.slice();
    const doc = parseWsd(data);
    expect(data).toEqual(copy);
    expect(doc.sections[0].blocks).toMatchObject([
      { inlines: [{ text: "求值：" }, { kind: "math", latex: "\\frac{1}{x^{2}}", mathml: expect.stringContaining("<msup>") }, { text: "。" }] },
      { inlines: [{ text: "第二行" }] }
    ]);
  });
  it("escapes markup from math slots and signals unsupported objects in place", () => {
    const root = [...u16(0x12), ...u16(1), 1, 3, 1, ...slot("<a&>")];
    const doc = parseWsd(original(line("\x08", root), line("甲\x08乙", [99,0,1,0,0,0,0]), line("丙")));
    expect(doc.sections[0].blocks).toMatchObject([
      { inlines: [{ mathml: expect.stringContaining("&lt;") }] },
      { inlines: [{ text: expect.stringMatching(/甲.*待核对.*乙/) }] },
      { inlines: [{ text: "丙" }] }
    ]);
  });
  it("preserves a drawing as an image at the original paragraph", () => {
    const canvas = [0x20,0x20,255,255,16,0,...Array(22).fill(0),...i32(1)];
    const path = [15,51,255,0,7,4,255,255,1,255,...Array(6).fill(0),...i32(100),...i32(0),0,...u16(1),...i32(1),
      1,71,0,...u16(2),...i32(0),...i32(0),...i32(12000),...i32(3000),100];
    const doc = parseWsd(original(line("如图"), line("\x08", [64,0,0,0,0,0,...canvas,...path])));
    expect(doc.sections[0].blocks[1]).toMatchObject({ inlines: [{ kind: "image", asset: 0 }] });
    expect(new TextDecoder().decode(doc.assets[0].bytes)).toContain("M0,0L12000,3000");

    const note = original(line("下一份试卷\x08", [0x81, ...Array(9).fill(0), ...canvas, ...path]));
    const styles = [...u16(1), ...u16(0), ...u16(0), 1, 0, 0, 0, 0, 0xe4, 0];
    const bytes = [...note.slice(0, 32), ...styles, ...u16(65535), ...note.slice(32, -8)];
    const title = parseWsd(Uint8Array.from([...bytes, ...i32(bytes.length + 8), ...i32(-1)]));
    expect(title.sections[0].blocks).toMatchObject([
      { styleId: "ee-prose", inlines: [{ text: "下一份试卷" }] },
      { styleId: "ee-prose", inlines: [{ kind: "image" }] }
    ]);
  });
  it("keeps vertical merges and decimal text in older WSTUDIO table documents", () => {
    const cell = (text: string, x: number, y: number, end: number) => [
      ...u16(0), ...i32(1), ...line(text), ...u16(0), ...u16(50), ...u16(100), ...i32(0), 0,
      ...u16(65535), 0, 0, 0, ...u16(x), ...u16(y), ...u16(x + 1), ...u16(end), ...u16(1)
    ];
    const table = [...u16(0), ...i32(1), ...u16(6), ...u16(80), ...i32(3), ...u16(2), ...u16(2),
      ...cell("甲", 0, 0, 2), ...cell("数值", 1, 0, 1), ...cell("1.20", 1, 1, 2), ...u16(65535)];
    const bytes = original(table, line("表后文字"));
    bytes[8] = 0x35;
    const doc = parseWsd(bytes);
    expect(doc.sections[0].blocks).toMatchObject([
      { kind: "table", rows: [[{ merge: "start" }, { span: 1 }], [{ merge: "continue" }, { blocks: [{ inlines: [{ text: "1.20" }] }] }]] },
      { inlines: [{ text: "表后文字" }] }
    ]);
    table[10] = 1;
    expect(() => parseWsd(original(table))).toThrow("EE 文档");
  });
  it("keeps an independent exponent after a subscript without emitting a zero-width operator", () => {
    const lower = [...u16(0x16), ...u16(1), 0x81, 0, 1, ...slot("1")];
    const upper = [...u16(0x16), ...u16(1), 0x41, 0, 1, ...slot("2")];
    const sequence = "a\x08\u200b\x08";
    const fraction = [...u16(0x11), ...u16(1), 0, 0, 2, ...slot(sequence, [...lower, ...upper]), ...slot("3")];
    const doc = parseWsd(original(line(sequence, [...lower, ...upper]), line("\x08", fraction)));
    expect(doc.sections[0].blocks).toMatchObject([
      { inlines: [{ latex: "a_{1}" }, { latex: "{}^{2}", mathml: expect.not.stringContaining("<mo>") }] },
      { inlines: [{ latex: "\\frac{a_{1}{}^{2}}{3}", mathml: expect.not.stringContaining("\u200b") }] }
    ]);
  });

  it("restores legacy side and centered limit sizes without reducing the operator argument", () => {
    const read = (version: number, variant: number) => {
      const bytes = Uint8Array.from([...Array(8).fill(0), ...i32(version), ...u16(0x19), ...u16(1),
        0x83, variant, 3, ...slot("n"), ...slot("1"), ...slot("x")]);
      const value = readEquation(new Binary(bytes), 12);
      expect(value.end).toBe(bytes.length);
      return value;
    };
    const centered = read(0x0109072a, 3);
    expect(centered.latex).toBe("\\sum_{1}^{n} x");
    expect(centered.ml.match(/data-ee-limit="3"/g)).toHaveLength(2);
    expect(read(0x0109072a, 0x1c).ml.match(/data-ee-limit="4"/g)).toHaveLength(2);
    expect(read(0x0109082b, 3).ml).not.toContain("data-ee-limit");
  });

  it("restores the old vector alignment before laying out its individual lines", () => {
    const read = (version: number) => {
      const bytes = Uint8Array.from([...Array(8).fill(0), ...i32(version), ...u16(0x14), ...u16(1),
        1, 0x40, 1, ...multiline("AB", "C")]);
      return readEquation(new Binary(bytes), 12);
    };
    expect(read(0x0109082b).latex).toContain("\\begin{array}{l}");
    expect(read(0x0109082c).latex).toContain("\\begin{matrix}");
  });

  it("applies exponents to a whole preceding expression and preserves integral limits", () => {
    const pair = [...u16(0x13), ...u16(1), 0xc4, 0x44, 1, ...slot("x+1")];
    const power = [...u16(0x16), ...u16(1), 0x41, 0, 1, ...slot("2")];
    const integral = [...u16(0x19), ...u16(1), 0xc3, 0x1c, 3, ...slot("2"), ...slot("1"), ...slot("x")];
    expect(parseWsd(original(line("\x08\x08", [...pair, ...power]), line("\x08", integral))).sections[0].blocks).toMatchObject([
      { inlines: [{ latex: "{\\left(x+1\\right)}^{2}", mathml: expect.stringContaining("<msup>") }] },
      { inlines: [{ latex: "\\int_{1}^{2} x" }] }
    ]);
  });
  it("keeps interval endpoints, missing delimiters and unfenced groups independent", () => {
    const fence = (code: number) => [...u16(0x13), ...u16(1), ...u16(code), 1, ...slot("0,1")];
    const codes = [0x22c4, 0x44a2, 0x22a2, 0x44c4, 0x4400, 0x00c4, 0x3500, 0x0035, 0];
    const { blocks } = parseWsd(original(line("\x08".repeat(codes.length), codes.flatMap(fence)))).sections[0];
    expect(blocks[0]).toMatchObject({ inlines: [
      { latex: "\\left[0,1\\right)", mathml: expect.stringMatching(/>\[<\/mo>.*>\)<\/mo>/) },
      { latex: "\\left(0,1\\right]", mathml: expect.stringMatching(/>\(<\/mo>.*>\]<\/mo>/) },
      { latex: "\\left[0,1\\right]" }, { latex: "\\left(0,1\\right)" },
      { latex: "\\left(0,1\\right." }, { latex: "\\left.0,1\\right)" },
      { latex: "\\left|0,1\\right." }, { latex: "\\left.0,1\\right|" }, { latex: "0,1" }
    ] });
  });

  it("uses row-major matrix dimensions and consumes the optional rules before the next formula", () => {
    const values = ["a", "2", "3", "b", "5", "6"];
    const matrix = [...u16(0x17), ...u16(1), 0x23, 0x81, 6, ...values.flatMap(value => slot(value)), 2, 0, 0];
    const sum = [...u16(0x19), ...u16(1), 0x83, 3, 3, ...slot("n"), ...slot("i=1"), ...slot("x")];
    const doc = parseWsd(original(line("\x08\x08", [...matrix, ...sum])));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      { latex: "\\begin{matrix}a&2&3\\\\b&5&6\\end{matrix}", mathml: expect.stringMatching(/<mtable data-ee-matrix=""><mtr>(<mtd>.*?<\/mtd>){3}<\/mtr><mtr>/) },
      { latex: "\\sum_{i=1}^{n} x" }
    ] });
  });

  it("retains the local line gap of a multiline equation inside a delimiter", () => {
    const rows = [...multiline("x=1", "y=2").slice(0, -2), ...u16(180)];
    const system = [...u16(0x13), ...u16(1), ...u16(0x1100), 1, ...rows];
    expect(parseWsd(original(line("\x08末", system))).sections[0].blocks[0]).toMatchObject({ inlines: [
      { latex: "\\left\\{\\begin{matrix}x=1\\\\y=2\\end{matrix}\\right.", mathml: expect.stringContaining('data-ee-gap="360"') },
      { text: "末" }
    ] });
  });

  it.each([[0, "left", "l"], [2, "right", "r"]] as const)("keeps equation box alignment %i in the preview and editable formula", (alignment, css, column) => {
    const rows = [...u16(alignment << 4), ...multiline("x=1", "2x+3y=4").slice(2)];
    const system = [...u16(0x13), ...u16(1), ...u16(0x1100), 1, ...rows];
    expect(parseWsd(original(line("\x08末", system))).sections[0].blocks[0]).toMatchObject({ inlines: [
      { latex: `\\left\\{\\begin{array}{${column}}x=1\\\\2x+3y=4\\end{array}\\right.`, mathml: expect.stringContaining("text-align:" + css) },
      { text: "末" }
    ] });
  });

  it("keeps the direction of horizontal braces and the enclosed character next to ordinary text", () => {
    const brace = (mode: number) => [...u16(0x1a), ...u16(1), mode, 0, 2, ...slot("x"), ...slot("n")];
    const circled = [...u16(0x1f), ...u16(1), 0, 0, 1, ...slot("A")];
    const input = original(line("上\x08下\x08圈\x08完", [...brace(1), ...brace(2), ...circled]), line("下一行"));
    const before = input.slice(), doc = parseWsd(input);
    expect(input).toEqual(before);
    expect(doc.sections[0].blocks).toMatchObject([
      { inlines: [{ text: "上" }, { latex: "\\overbrace{x}^{n}", mathml: expect.stringContaining("⏞") },
        { text: "下" }, { latex: "\\underbrace{x}_{n}", mathml: expect.stringContaining("⏟") },
        { text: "圈" }, { latex: "\\textcircled{A}" }, { text: "完" }] }, { inlines: [{ text: "下一行" }] }
    ]);
  });

  it("distinguishes slash units, skew fractions and barless stacks", () => {
    const fractions = [2, 1, 0x24].flatMap(mode => [...u16(0x11), ...u16(1), mode, 0, 2, ...slot("a"), ...slot("b")]);
    expect(parseWsd(original(line("\x08\x08\x08", fractions))).sections[0].blocks[0]).toMatchObject({ inlines: [
      { latex: "{a}/{b}", mathml: expect.stringContaining(">/</mo>") },
      { latex: "{}^{a}/_{b}", mathml: expect.stringContaining('voffset="-0.2em"') },
      { latex: "{{a}\\atop{b}}", mathml: expect.stringContaining('linethickness="0"') }
    ] });
  });

  it("preserves left and right cells, column separators and row separators", () => {
    const values = ["a", "b", "c", "d"].flatMap((v, i) => [...u16(i % 2 ? 32 : 0), ...slot(v).slice(2)]);
    const matrix = [...u16(0x17), ...u16(1), 0x22, 0x81, 4, ...values, 2, 0x11, 0xb1];
    expect(parseWsd(original(line("\x08。", matrix))).sections[0].blocks[0]).toMatchObject({ inlines: [
      { latex: "\\begin{array}{l|r}a&b\\\\\\hdashline c&d\\end{array}",
        mathml: expect.stringMatching(/>a<.*border-left.*>b<.*border-top.*>c<.*>d</) },
      { text: "。" }
    ] });
  });

  it("groups split absolute values in sets without changing standalone or conditional bars", () => {
    const bracket = (code: number, text: string, inner?: number[]) =>
      [...u16(0x13), ...u16(1), ...u16(code), 1, ...slot(text, inner)];
    const empty = bracket(0x3535, "");
    const data = [...bracket(0x1191, "t\x08t∣<2", empty), ...empty, ...bracket(0x44c4, "B∣A"), ...bracket(0x27a7, "n")];
    expect(parseWsd(original(line("\x08".repeat(4), data))).sections[0].blocks[0]).toMatchObject({ inlines: [
      { latex: "\\left\\{t\\mid \\left|t\\right|<2\\right\\}", mathml: expect.stringMatching(/∣.*>\|<.*>t<.*>\|</) },
      { latex: "\\left|\\right|" }, { latex: "\\left(B\\mid A\\right)" },
      { latex: "\\left[\\!\\left[n\\right]\\!\\right]" }
    ] });
  });

  it("keeps a single-letter vector as an accent in preview, labels and editable math", () => {
    const arrow = [...u16(0x22), ...u16(1), ...u16(1), ...u16(109), ...u16(0xf029)];
    const data = new Binary(Uint8Array.from([...original().slice(0, 32), ...arrow]));
    const value = readEquation(data, 32);
    expect(value.latex).toBe("\\vec{m}");
    expect(value.ml).toContain('stretchy="false"');
    expect(equationText(value)).toBe("m\u20d7");
  });

  it("keeps function bases and interprets centered labels, vectors and reaction arrows", () => {
    const script = (code: number, ...args: string[]) =>
      [...u16(0x16), ...u16(1), ...u16(code), args.length, ...args.flatMap(s => slot(s))];
    const fn = [...u16(0x13), ...u16(1), 0, 0, 1, ...slot("cos\x08θ", script(0x41, "2"))];
    const both = [...u16(0x15), ...u16(1), ...u16(0x1301), 2, ...slot("x"), ...slot("y")];
    const data = [...fn, ...script(0x2252, "PQ", "\u20d7"), ...script(0x2292, "lim", "n→∞"),
      ...script(0x2d3, "----→", "a", "b"), ...both, ...script(0xe2, "", "3")];
    expect(parseWsd(original(line("\x08".repeat(5) + "v\x08", data))).sections[0].blocks[0]).toMatchObject({ inlines: [
      { latex: "\\cos^{2}\\theta", mathml: expect.stringContaining('mathvariant="normal">cos</mi>') },
      { latex: "\\overrightarrow{PQ}" }, { latex: "\\lim_{n\\to \\infty}" },
      { latex: "\\xrightarrow[{b}]{a}", mathml: expect.stringMatching(/<munderover>.*(?:<mo>-<\/mo>){4}<mo>→<.*>b<.*>a</) },
      { latex: "\\xleftrightarrow[{y}]{x}" }, { latex: "v_{3}" }
    ] });
  });

  it("keeps words in a formula as text without operator gaps", () => {
    const label = [...u16(0x15), ...u16(1), ...u16(0x101), 1, ...slot("变换")];
    expect(parseWsd(original(line("\x08", label))).sections[0].blocks[0]).toMatchObject({ inlines: [
      { latex: "\\xrightarrow{变换}", mathml: expect.stringContaining("<mtext>变</mtext><mtext>换</mtext>") }
    ] });
  });

  it("keeps page fields in a frame and consumes cached text before the following symbol", () => {
    const page = [...u16(0x24), ...u16(1), ...u16(1), ...i32(0x3f800000), 1, ...u16(49)];
    const box = [...u16(0x30), ...u16(1), ...u16(0), 1, ...slot("\x08", page), ...u16(0)];
    const arrow = [...u16(0x25), ...u16(1), ...u16(0xf0), ...u16(0xf0af)];
    const blocks = parseWsd(original(line("页\x08\x08\x08", [...page, ...box, ...arrow]))).sections[0].blocks;
    expect(blocks[0]).toMatchObject({ inlines: [
      { text: "页" }, { kind: "page-number" }, { kind: "page-number" }, { latex: "\\Leftrightarrow" }
    ] });
  });

  it("distinguishes both shifted and final page numbers in ordinary and boxed fields", () => {
    const field = (key: number) => [...u16(0x24), ...u16(1), ...u16(key), ...i32(0x3f800000), 1, ...u16(57)];
    const box = [...u16(0x30), ...u16(1), ...u16(0), 1, ...slot("\x08", field(4)), ...u16(0)];
    const doc = parseWsd(original(line("\x08\x08\x08尾", [...field(1), ...field(2), ...box])));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      { kind: "page-number", reference: "current" }, { kind: "page-number", reference: "next" },
      { kind: "page-number", reference: "last" }, { text: "尾" }
    ] });
    const truncated = Uint8Array.from(field(4).slice(0, -1));
    expect(() => readEquation(new Binary(truncated), 0)).toThrow(RangeError);
  });

  it("keeps cached automatic text with a warning when the field is unknown", () => {
    const bytes = [...u16(0x24), ...u16(1), ...u16(0x300), ...i32(0x3f800000), 1, ...u16(0x7532)];
    const doc = parseWsd(original(line("\x08乙", bytes)));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [{ text: "甲乙" }] });
    expect(doc.warnings.some(s => s.includes("自动文字"))).toBe(true);
  });

  it("keeps each character accent attached to its own letter", () => {
    const names = ["acute", "check", "grave", "dot", "ddot", "dddot", "bar", "hat", "tilde", "vec",
      "overleftarrow", "overleftrightarrow", "overrightharpoon", "overleftharpoon", "overset{\\text{⥎}}", "overgroup", "breve", "mathring"];
    const data = names.flatMap((_, i) => [...u16(0x22), ...u16(1), ...u16(1), ...u16(120), ...u16(0xf020 + i)]);
    const doc = parseWsd(original(line("\x08".repeat(names.length) + "末", data)));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      ...names.map(name => ({ latex: "\\" + name + "{x}", mathml: expect.stringContaining("<mi>x</mi>") })), { text: "末" }
    ] });
  });

  it("decodes legacy Symbol bytes only in runs whose base face uses that encoding", () => {
    const name = (text: string) => [255, 254, 255, text.length, ...Buffer.from(text, "utf16le")];
    const data = new Binary(Uint8Array.from([...original().slice(0, 32), ...u16(2),
      ...u16(2), ...u16(9), ...u16(2), ...name("宋体"), ...name("SimSun"), ...u16(9), ...name("Symbol"), ...name(""),
      ...u16(3), ...u16(1), ...u16(0xc00), ...u16(9), ...u16(2), ...u16(2),
      ...u16(3), ...u16(0), ...u16(2)]));
    const { symbolFaces } = characterStyles(data, data.byteLength, new StyleReader(data, 32, data.byteLength), false);
    const styles = { symbolFaces, theme: "#000", fonts: new Map(), palette: [] };
    const bytes = Uint8Array.from([...original().slice(0, 32), ...u16(5), ...u16(1), ...u16(2), ...u16(3)]);
    const inlines: WordInline[] = [];
    const writer = lineWriter(new Binary(bytes), 32, inlines, undefined, undefined, [], styles);
    writer.writeRun("\uf03d\uf07b\uf0ce");
    writer.writeRun("\uf0cf\uf07d\uf03dx");
    expect(inlines).toMatchObject([{ text: "={∈∉}\uf03dx" }]);
    const root = [...u16(0x12), ...u16(1), ...u16(1), 1, ...slot("x\uf0ceM")];
    const expr = readEquation(new Binary(Uint8Array.from([...original().slice(0, 32), ...root])), 32, 0, styles);
    expect(expr.latex).toBe("\\sqrt{x\\in M}");
  });

  it("keeps expressions in a framed caption editable and leaves text-only captions as text", () => {
    const frame = (contents: number[]) => [...u16(0x30), ...u16(1), ...u16(0), 1, ...contents, ...u16(0)];
    const fraction = [...u16(0x11), ...u16(1), ...u16(0), 2, ...slot("a"), ...slot("b")];
    const caption = frame(slot("求\x08的值", fraction));
    const stacked = frame(slot("上\n\x08", fraction));
    const doc = parseWsd(original(line("\x08\x08\x08", [...caption, ...stacked, ...frame(slot("提示"))])));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      { kind: "math", latex: "求\\frac{a}{b}的值" },
      { kind: "math", latex: expect.stringMatching(/上.*\\\\.*\\frac\{a\}\{b\}/) },
      { kind: "text", text: "提示" }
    ] });
  });


  it("keeps unknown accents on the base and reports incomplete nested symbols", () => {
    const mark = [...u16(0x22), ...u16(1), ...u16(2), ...u16(97), ...u16(0xf026), ...u16(0xf01f)];
    const unknown = [...u16(0x25), ...u16(1), ...u16(0), ...u16(0xef00)];
    const root = [...u16(0x12), ...u16(1), 1, 3, 1, ...slot("\x08+1", unknown)];
    const doc = parseWsd(original(line("\x08\x08末", [...mark, ...root])));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      { latex: "\\overset{\\text{[待核对 U+F01F]}}{\\bar{a}}" }, { latex: expect.stringContaining("U+EF00]}+1") }, { text: "末" }
    ] });
    expect(doc.warnings).toEqual(expect.arrayContaining([expect.stringContaining("字符上方"), expect.stringContaining("专用符号")]));
  });

  it("preserves short arrows, ring orientations and paired operators through the end of a line", () => {
    const range = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, i) => 0xf000 + first + i);
    const rings = range(0x71, 0x79);
    const codes = [...range(0x46, 0x4b), ...range(0xb1, 0xbb), ...range(0x97, 0x9b), ...range(0xa4, 0xa6), 0xf0ff, ...rings];
    const bytes = codes.flatMap(code => [...u16(0x25), ...u16(1), ...u16(0), ...u16(code)]);
    const doc = parseWsd(original(line("\x08".repeat(codes.length) + "末", bytes)));
    const integrals = ["int", "iint", "iiint", "oint", "oiint", "oiiint"];
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      ...[...integrals, "sum", "prod", "coprod", "bigcap", "bigcup", ...integrals, "to", "leftarrow"].map(name => ({ latex: "\\" + name })),
      { latex: "-" }, { latex: "\\rightharpoonup" }, { latex: "\\leftharpoonup" }, { latex: "—" },
      { latex: "\\leftarrow" }, { latex: "\\dashleftarrow" }, { latex: "\\leftarrow" },
      ...rings.map(code => ({ mathml: expect.stringContaining('data-ee-ring="' + (code & 255) + '"') })), { text: "末" }
    ] });
  });

  it("distinguishes vertical electron pairs from horizontal pairs, including mixed dot and cross patterns", () => {
    const groups = [".", "x", "..", "x.", ".x", "xx", "...", "..x", "x..", ".xx", "xx.", "xxx"];
    const codes = [0xf051, 0xf061].flatMap(start => groups.map((_, i) => start + i));
    const bytes = codes.flatMap(code => [...u16(0x25), ...u16(1), ...u16(0), ...u16(code)]);
    const doc = parseWsd(original(line("\x08".repeat(codes.length) + "末", bytes)));
    const pair = (pattern: string) => Array.from(pattern, ch => ch === "." ? "{\\cdot}" : "{\\times}");
    const vertical = groups.map(pattern => pattern.length < 2 ? pair(pattern)[0] : pattern === ".." ? "{:}" :
      pattern === "..." ? "{\\vdots}" : "\\begin{smallmatrix}" + pair(pattern).join("\\\\") + "\\end{smallmatrix}");
    const horizontal = groups.map(pattern => pair(pattern).reverse().join(""));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      ...[...vertical, ...horizontal].map(latex => ({ latex })), { text: "末" }
    ] });
  });

  it("preserves standalone arrows, large operators and both electron directions before a following character", () => {
    const codes = [0xf09e, 0xf09f, 0xf0a0, 0xf0a1, 0xf0a2, 0xf0a3, 0xf0ad, 0xf0ae, 0xf0af,
      0xf0b1, 0xf047, 0xf0ba, 0xf054, 0xf064, 0x2265];
    const bytes = codes.flatMap(code => [...u16(0x25), ...u16(1), ...u16(0), ...u16(code)]);
    const doc = parseWsd(original(line("\x08".repeat(codes.length) + "末", bytes)));
    const expected = ["—", "＝", "\\to", "\\leftarrow", "\\leftrightarrow", "\\rightleftharpoons",
      "\\Rightarrow", "\\Leftarrow", "\\Leftrightarrow", "\\sum", "\\iint", "\\oiint",
      "\\begin{smallmatrix}{\\times}\\\\{\\cdot}\\end{smallmatrix}", "{\\cdot}{\\times}", "\\ge"];
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      ...expected.map(latex => ({ kind: "math", latex })), { text: "末" }
    ] });
  });

  it("distinguishes one to four prime marks in standalone symbols", () => {
    for (let n = 1; n <= 4; n++) {
      const bytes = [...u16(0x25), ...u16(1), ...u16(0), ...u16(0xf009 + n)];
      const sign = readEquation(new Binary(Uint8Array.from(bytes)), 0);
      expect(sign.latex).toBe(Array(n).fill("\\prime").join(" "));
      expect(equationText(sign)).toBe("′".repeat(n));
    }
  });

  it("consumes an unresolved private symbol without stealing the following object", () => {
    const sign = (n: number) => [...u16(0x25), ...u16(1), ...u16(0xf0), ...u16(n)];
    const doc = parseWsd(original(line("\x08\x08乙", [...sign(0xef00), ...sign(0xf0a0)])));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      { kind: "math", latex: "\\text{[待核对 U+EF00]}" }, { kind: "math", latex: "\\to" }, { text: "乙" }
    ] });
    expect(doc.warnings.some(s => s.includes("专用符号"))).toBe(true);
    expect(() => readEquation(new Binary(Uint8Array.from(sign(0xf0a0).slice(0, -1))), 0)).toThrow();
  });

  it("aligns large set operations, directed integrals and alternate sums with their printed symbols", () => {
    const symbols = Array.from("∑∫∬∭∮∯∰∳∲∏∐⋂⋃∑");
    const operators = symbols.flatMap((_, i) => [...u16(0x19), ...u16(1), 0, i << 4, 0]);
    const integral = (symbol: string) => "\\mathop{\\text{" + symbol + "}}";
    const latex = ["\\sum", "\\int", "\\iint", "\\iiint", "\\oint", "\\oiint", "\\oiiint", integral("∳"), integral("∲"),
      "\\prod", "\\coprod", "\\bigcap", "\\bigcup", "\\sum"];
    const signs = [0xf04c, 0xf04d, 0xf0bc, 0xf0bd].flatMap(code => [...u16(0x25), ...u16(1), ...u16(0), ...u16(code)]);
    const doc = parseWsd(original(line("\x08".repeat(symbols.length + 4) + "末", [...operators, ...signs])));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      ...symbols.map((symbol, i) => ({ latex: latex[i], mathml: expect.stringContaining("<mo>" + symbol + "</mo>") })),
      ...Array.from("∳∲∳∲", symbol => ({ latex: integral(symbol) })), { text: "末" }
    ] });
  });

  it("distinguishes operator families, script placement and custom names", () => {
    const op = (flags: number) => [...u16(0x19), ...u16(1), 0x83, flags, 3, ...slot("n"), ...slot("i"), ...slot("x")];
    const fn = [...u16(0x18), ...u16(1), 0x82, 8, 2, ...slot("a"), ...slot("y"),
      ...i32(0x3f800000), 3, ...Buffer.from("foo", "utf16le")];
    const stacked = [...u16(0x16), ...u16(1), 0xd3, 2, 3, ...slot("A"), ...slot("p"), ...slot("q")];
    const doc = parseWsd(original(line("\x08".repeat(5), [...op(0x93), ...op(0xb3), ...op(0x2c), ...fn, ...stacked])));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      { latex: "\\prod_{i}^{n} x", mathml: expect.stringContaining("<munderover><mo>∏") },
      { latex: "\\bigcap_{i}^{n} x" }, { latex: "\\iint_{i}^{n} x", mathml: expect.stringContaining("<msubsup>") },
      { latex: "\\operatorname{foo}_{a} y" }, { latex: "\\underset{q}{\\overset{p}{A}}" }
    ] });
  });

  it("retains the direction and relative length of paired reaction arrows and their labels", () => {
    const arrows = [
      [0x2032, "\\xrightleftarrows", "⇄"],
      [0x3023, "\\xrightleftharpoons", "⇌"],
      [0x4034, "\\longrightarrow", "⇄"],
      [0x5035, "\\longleftarrow", "⇄"],
      [0x6026, "\\xrightequilibrium", "⇌"],
      [0x7027, "\\xleftequilibrium", "⇌"]
    ] as const;
    for (const flags of [0, 0x100, 0x200, 0x300]) {
      const upper = !!(flags & 0x100), lower = !!(flags & 0x200);
      const records = arrows.flatMap(([shape]) => [...u16(0x15), ...u16(1), ...u16(shape | flags),
        Number(upper) + Number(lower), ...upper ? slot("热") : [], ...lower ? slot("冷") : []]);
      const doc = parseWsd(original(line("\x08".repeat(arrows.length) + "末", records)));
      expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
        ...arrows.map(([, name, glyph]) => ({
          kind: "math", latex: expect.stringContaining(name), mathml: expect.stringContaining(">" + glyph + "<")
        })), { text: "末" }
      ] });
      const b = doc.sections[0].blocks[0];
      if (b.kind !== "paragraph") throw new Error();
      for (const eq of b.inlines) if (eq.kind === "math") {
        for (const field of [eq.latex ?? "", eq.mathml]) {
          expect(field.includes("热")).toBe(upper);
          expect(field.includes("冷")).toBe(lower);
        }
        expect(eq.mathml.includes("<munderover>")).toBe(upper && lower);
      }
    }
  });

  it("distinguishes single, double and undirected shafts", () => {
    for (const [mode, glyph] of [[0, "─"], [0x20, "="], [1, "→"], [0x1000, "←"], [0x1001, "↔"],
      [10, "⇒"], [0xa000, "⇐"], [0xa00a, "⇔"]] as const) {
      const item = [...u16(0x15), ...u16(1), ...u16(mode), 0];
      const parsed = parseWsd(original(line("\x08末", item)));
      expect(parsed.sections[0].blocks[0]).toMatchObject({ inlines: [
        { mathml: expect.stringContaining(">" + glyph + "<") }, { text: "末" }
      ] });
    }
  });

  it("distinguishes single-barbed vector marks from full arrowheads on either side of a group", () => {
    for (const below of [0, 0x8000]) {
      for (const [ends, mark] of [[1, "→"], [0x100, "←"], [0x101, "↔"], [2, "⇀"], [0x200, "↼"], [0x202, "⥎"]] as const) {
        const item = [...u16(0x14), ...u16(1), ...u16(0x4000 | below | ends), 1, ...slot("AB")];
        const parsed = parseWsd(original(line("\x08末", item)));
        const tag = below ? "munder" : "mover";
        expect(parsed.sections[0].blocks[0]).toMatchObject({ inlines: [
          { mathml: expect.stringContaining(">" + mark + "</mo></" + tag + ">"), latex: expect.stringContaining("AB") },
          { text: "末" }
        ] });
      }
    }
  });

  it("keeps wide curved marks, braces and horizontal lines on the requested side", () => {
    const shapes = [[0x1001, "~"], [0x1002, "^"], [0x1003, "⏜"], [0x1004, "⎴"], [0x1005, "⏝"], [0x1006, "ˇ"],
      [0x2000, "⏞"], [0xa000, "⏟"], [0x3001, "¯"], [0x3002, "¯"], [0xb001, "_"], [0xb002, "_"]] as const;
    for (const [mode, mark] of shapes) {
      const item = [...u16(0x14), ...u16(1), ...u16(mode), 1, ...slot("XY")];
      const eq = readEquation(new Binary(Uint8Array.from([...original().slice(0, 20), ...item])), 20);
      const tag = mode & 0x8000 ? "munder" : "mover";
      expect(eq.ml).toContain(">" + mark + "</mo></" + tag + ">");
      expect(eq.latex).toContain("XY");
      expect(eq.end).toBe(20 + item.length);
    }
  });

  it("keeps the orientation of strike-throughs without hiding the operand or the next run", () => {
    const commands = [[1, "bcancel"], [2, "cancel"], [3, "xcancel"], [8, "sout"]] as const;
    for (const [mode, command] of commands) {
      const item = [...u16(0x14), ...u16(1), ...u16(0x7000 | mode), 1, ...slot("v+1")];
      const doc = parseWsd(original(line("\x08末", item)));
      expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
        { latex: "\\" + command + "{v+1}", mathml: expect.stringContaining("<mi>v</mi>") }, { text: "末" }
      ] });
    }
  });

  it("distinguishes all delimiter shapes, including hexagonal and doubled pairs", () => {
    const pairs = [[0x11, 0x91, "{}", 2], [0x22, 0xa2, "[]", 2], [0x23, 0xa3, "〔〕", 2],
      [0x44, 0xc4, "()", 2], [0x35, 0xb5, "||", 2], [0x36, 0xb6, "‖‖", 2],
      [0x27, 0xa7, "[[]]", 4], [0x38, 0xb8, "⟨⟩", 2], [0x39, 0xb9, "⟨⟨⟩⟩", 4],
      [0x2a, 0xaa, "⌊⌋", 2], [0x2b, 0xab, "⌈⌉", 2], [0x23, 0, "〔", 1], [0, 0xa3, "〕", 1]] as const;
    for (const [left, right, signs, count] of pairs) {
      const item = [...u16(0x13), ...u16(1), right, left, 1, ...slot("x")];
      const doc = parseWsd(original(line("\x08末", item)));
      const b = doc.sections[0].blocks[0];
      if (b.kind !== "paragraph" || b.inlines[0].kind !== "math") throw new Error();
      const { mathml, latex } = b.inlines[0];
      const delimiters = Array.from(mathml.matchAll(/<mo [^>]*fence="true"[^>]*>([^<]+)<\/mo>/g), m => m[1]);
      expect(delimiters).toHaveLength(count);
      expect(delimiters.join("")).toBe(signs);
      if (left === 0x23 && right === 0xa3) expect(latex).toBe("\\text{〔}x\\text{〕}");
      expect(b.inlines[1]).toMatchObject({ text: "末" });
    }
  });

  it("preserves wide accents and engineering symbols in both text and formula runs", () => {
    const mark = (flags: number) => [...u16(0x14), ...u16(1), ...u16(flags), 1, ...slot("AB")];
    const pair = [...u16(0x13), ...u16(1), ...u16(0), 1, ...slot("u⏊v")];
    const doc = parseWsd(original(line("a⎳b⏊c\x08\x08\x08\x08", [...mark(0x1002), ...mark(0x3002), ...mark(0x4011), ...pair])));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      { text: "a∥b⊥c" }, { latex: "\\widehat{AB}" }, { latex: "\\overline{\\overline{AB}}" },
      { latex: "\\overrightarrow{AB}" }, { latex: "u\\perp v" }
    ] });
  });
  it("checks all eight signature bytes before reading the document version", () => {
    const valid = original(line("练习"));
    for (let i = 0; i < 8; i++) {
      const changed = valid.slice();
      changed[i] ^= 1;
      expect(() => parseWsd(changed)).toThrow("EE 文档");
    }
    const future = valid.slice();
    future[8] = 0x38;
    expect(() => parseWsd(future)).toThrow("EE 文档");
    expect(parseWsd(valid).sections[0].blocks[0]).toMatchObject({ inlines: [{ text: "练习" }] });
  });

  it("rejects unrelated, truncated and inconsistent documents instead of importing empty text", () => {
    const bytes = original(line("练习"));
    for (const input of [new Uint8Array(120), bytes.slice(0, -1), original([0,0,...i32(0x7fffffff)])])
      expect(() => parseWsd(input)).toThrow("EE 文档");
  });

  it.each([0x50, 0x80])("reads table anchor %i, multiple figures per cell and the following paragraph", type => {
    const drawing = [
      ...u16(0x40), ...i32(0), ...u16(0x2020), ...u16(65535), ...u16(16), ...Array(22).fill(0), ...i32(1),
      ...u16(0x330f), 207,16,7,132,255,255, ...u16(0xff01), ...Array(6).fill(0), ...i32(80), 0, ...u16(1), ...i32(1),
      ...u16(0x4701), 0, ...u16(2), ...i32(2000), ...i32(100), ...i32(9000), ...i32(8000), 100
    ];
    const other = [...drawing.slice(0, -5), ...i32(7000), 100];
    const cell = [...u16(0), ...i32(1), ...line("\x08\x08", [...drawing, ...other]),
      ...u16(0), ...u16(50), ...u16(100), ...i32(0), 0, ...u16(65535), 0,0,0, ...i32(0), ...u16(1), ...u16(1), ...u16(0)];
    const table = [...u16(type), ...i32(1), ...u16(1), ...u16(1), ...cell, ...u16(65535)];
    const caption = [...u16(0), ...i32(3), ...Buffer.from("甲\x06乙", "utf16le"), ...u16(2), ...u16(1), ...table];
    const doc = parseWsd(original(caption, line("下一段")));
    expect(doc.assets).toHaveLength(2);
    expect(doc.sections[0].blocks).toMatchObject([
      { inlines: [{ text: "甲" }] },
      { rows: [[{ blocks: [{ inlines: [{ kind: "image", asset: 0 }, { kind: "image", asset: 1 }] }] }]] },
      { inlines: [{ text: "乙" }] }, { inlines: [{ text: "下一段" }] }
    ]);
  });

  it.each([0, 2, 3])("reads anchored tables with roles, inline pictures and box flags %i", flags => {
    const icon = [...u16(0x40), ...i32(0), ...u16(0x2020), ...u16(65535), ...u16(16), ...Array(22).fill(0), ...i32(1),
      ...u16(0x3109), ...i32(0), ...u16(7), ...u16(0x6001), 0, ...u16(1), ...i32(800), ...i32(500),
      ...i32(0xff01), ...i32(0), ...i32(200), ...Array(13).fill(0)];
    const grid = [...u16(0x50), ...i32(1), ...u16(1), ...u16(1), ...u16(0), ...i32(1),
      ...line("左\x08中\x08右", [...icon, ...icon]), ...u16(0), ...u16(50), ...u16(150), ...i32(0), 0,
      ...u16(15), flags, ...flags & 2 ? i32(0x8000) : [], ...u16(0),
      ...[0,0,1,1,0].flatMap(u16), ...i32(0), ...[400,200,400,200,0].flatMap(u16),
      ...i32(10160), ...i32(5080), ...i32(-5080 + 2), ...i32(0), 0, ...i32(0xb000), ...[800,400,800,400,7].flatMap(u16)];
    const input = original(line("\x06", grid), line("接下文")), bytes = input.slice();
    const parsed = parseWsd(input);
    expect(parsed.sections[0].blocks).toMatchObject([
      { kind: "table", align: "right", printAnchor: { x: -5078 }, rows: [[{ blocks: [{ inlines: [
        { text: "左" }, { kind: "image", asset: 0 }, { text: "中" }, { kind: "image", asset: 0 }, { text: "右" }
      ] }] }]] },
      { inlines: [{ text: "接下文" }] }
    ]);
    expect(input).toEqual(bytes);
  });

  describe("inline objects inside table cells", () => {
    const zeros = (n: number) => Array(n).fill(0);
    const table = (...rows: number[][]) => [
      ...u16(0x50), ...i32(1), ...u16(1), ...u16(1), ...u16(0), ...i32(rows.length),
      ...rows.flatMap(item => [...item, ...u16(0), ...u16(50), ...u16(150), ...i32(0), 0]),
      ...u16(65535), ...zeros(3), ...[0, 0, 1, 1, 0].flatMap(u16), ...zeros(14), ...i32(25400), ...i32(10160), ...zeros(23)
    ];
    function open(...rows: number[][]) {
      const input = original(line("\x06", table(...rows)), line("后文")), saved = input.slice();
      const { sections, assets } = parseWsd(input);
      expect(input).toEqual(saved);
      const [grid, after] = sections[0].blocks;
      expect(after).toMatchObject({ inlines: [{ text: "后文" }] });
      if (grid.kind !== "table") throw new Error("missing cell");
      return { blocks: grid.rows[0][0].blocks, assets };
    }
    const item = (tag: number, flags: number, ...cells: number[][]) =>
      [...u16(tag), ...u16(1), ...u16(flags), cells.length, ...cells.flat()];
    const fraction = item(0x11, 0, slot("p"), slot("q"));
    const vector = item(0x14, 0x4001, slot("AB"));
    const matrix = item(0x17, 0x112, slot("x"), slot("y"));
    const sum = item(0x19, 0x383, slot("n"), slot("i=1"), slot("i"));
    const accent = [...u16(0x22), ...u16(1), ...u16(1), ...u16(122), ...u16(0xf026)];
    const box = [...item(0x30, 0, slot("k")), ...u16(0)];
    const script = [...u16(0x21), ...u16(1), 3, 2];
    const product = item(0x1b, 0x32, multiline("12", "34"), multiline("48", "36 ", "408"));

    it("preserves the order of signs, limits, scripts and adjacent text", () => {
      const root = item(0x12, 2, slot("3"), slot("x"));
      const fence = item(0x13, 0x44c4, slot("f"));
      const index = item(0x16, 0x50, slot("a"), slot("2"));
      const brace = item(0x1a, 1, slot("u"), slot("v"));
      const sign = [...u16(0x25), ...u16(1), ...u16(0), ...u16(0xf097)];
      const values = [fraction, root, fence, vector, index, matrix, sum, brace, sign, accent, box];
      const { blocks } = open(line("\x08".repeat(values.length)+"x\x08末", [...values.flat(), ...script]));
      expect(blocks).toMatchObject([{ inlines: [
        { latex: "\\frac{p}{q}" }, { latex: "\\sqrt[3]{x}" }, { latex: "\\left(f\\right)" },
        { latex: "\\overrightarrow{AB}" }, { latex: "a^{2}" }, { latex: "\\begin{matrix}x&y\\end{matrix}" },
        { latex: "\\sum_{i=1}^{n} i" }, { latex: "\\overbrace{u}^{v}" }, { latex: "\\to" },
        { latex: "\\bar{z}" }, { latex: "k" }, { latex: "x_{3}" }, { text: "末" }
      ] }]);
    });

    it.each(Array.from({ length: 11 }, (_, mode) => mode))(
      "keeps the following formula aligned after phonetic annotation mode %i", mode => {
        const annotation = [...item(0x1e, mode, slot("shū")), ...u16(0x4e66)];
        const { blocks } = open(line("前\x08\x08后", [...annotation, ...fraction]));
        const base = "\\text{书}", reading = "\\text{shū}";
        const latex = mode === 7 ? reading : mode === 6 ? reading + "(" + base + ")" :
          mode === 5 ? base + "(" + reading + ")" : "\\overset{" + reading + "}{" + base + "}";
        expect(blocks).toMatchObject([{ inlines: [
          { text: "前" }, { latex }, { latex: "\\frac{p}{q}" }, { text: "后" }
        ] }]);
      }
    );

    it("reads structured work, pinyin and answer spaces with their own trailing fields", () => {
      const tree = [...item(0x1c, 0x2102, slot("根"), multiline("左", "右")), ...i32(0)];
      const atom = [...item(0x1d, 0x2041, slot("OH")), ...u16(1), ...u16(0x74)];
      const pinyin = [...item(0x1e, 3, slot("shū")), ...u16(0x4e66)];
      const blank = [...item(0x10, 20, slot("a")), ...u16(0)];
      const answer = [...u16(0x26), ...i32(0), 30, 32, 3, 1, ...Buffer.from("ABCC", "utf16le")];
      const { blocks } = open(line("\x08\x08\x08", [...tree, ...product, ...atom]),
        line("\x08\x08\x08止", [...pinyin, ...blank, ...answer]));
      expect(blocks).toMatchObject([
        { inlines: [{ latex: expect.stringMatching(/根.*左.*右/) }, { latex: expect.stringMatching(/\\times.*\\hline.*4&0&8/) },
          { latex: expect.stringContaining("\\mathrm{OH}") }] },
        { inlines: [{ latex: "\\overset{\\text{shū}}{\\text{书}}" }, { latex: "\\underline{a}" },
          { text: "（C）止" }] }
      ]);
    });

    it("keeps a nested grid and a floating object between text runs", () => {
      const icon = [...u16(0x81), ...zeros(8), ...u16(0x2020), ...u16(65535), ...u16(16), ...zeros(22), ...i32(1),
        ...u16(0x3109), ...i32(0), ...u16(7), ...u16(0x6001), 0, ...u16(1), ...i32(800), ...i32(500),
        ...i32(0xff01), ...i32(0), ...i32(200), ...zeros(9)];
      const { blocks, assets } = open(line("甲\x06乙\x05丙", [...table(line("内")), ...icon]));
      expect(assets).toHaveLength(1);
      expect(blocks).toMatchObject([
        { inlines: [{ text: "甲" }] }, { rows: [[{ blocks: [{ inlines: [{ text: "内" }] }] }]] },
        { inlines: [{ text: "乙" }, { kind: "image", asset: 0 }, { text: "丙" }] }
      ]);
    });

    it("keeps structured operands in nested formula slots", () => {
      const fn = [...item(0x18, 0), ...i32(0x3f800000), 3, ...Buffer.from("sin", "utf16le")];
      const operands = [vector, matrix, sum, accent, box, fn, product].map(v => slot("\x08", v));
      operands.push(slot("x\x08", script));
      const array = item(0x17, 0x124, ...operands);
      const { blocks } = open(line("\x08末", array));
      expect(blocks).toMatchObject([{ inlines: [
        { latex: expect.stringMatching(/overrightarrow.*matrix.*sum.*bar.*k.*sin.*times.*x_\{3\}/) }, { text: "末" }
      ] }]);
    });
  });

  it("repeats only whole header rows of an anchored table and leaves the source cells in place", () => {
    const cell = (start: number, end: number, text: string) => [
      ...u16(0), ...i32(1), ...line(text), ...u16(0), ...u16(50), ...u16(100), ...i32(0), 0,
      ...u16(65535), 0, 0, 0, ...[0, start, 1, end, 0].flatMap(u16)
    ];
    const grid = (rows: number) => [...u16(0x50), ...i32(3), ...u16(1), ...u16(4),
      ...cell(0, 1, "表头"), ...cell(1, 3, "合并"), ...cell(3, 4, "末行"),
      ...i32(0), ...[400, 200, 400, 200, 0].flatMap(u16), ...i32(10160), ...Array(4).fill(5080).flatMap(i32),
      ...i32(0), ...i32(0), rows, ...i32(0xa000), ...[800, 400, 800, 400, 0].flatMap(u16)];
    const bytes = original(...[0, 1, 2, 3, 4].map(n => line("\x06", grid(n))), line("表后"));
    const input = bytes.slice();
    const blocks = parseWsd(input).sections[0].blocks;
    expect(blocks.map(b => b.kind === "table" ? b.headerRows : null)).toEqual([0, 1, 1, 3, 0, null]);
    expect(blocks[2]).toMatchObject({ rows: [[{ blocks: [{ inlines: [{ text: "表头" }] }] }],
      [{ merge: "start" }], [{ merge: "continue" }], [{ blocks: [{ inlines: [{ text: "末行" }] }] }]] });
    expect(blocks.at(-1)).toMatchObject({ inlines: [{ text: "表后" }] });
    expect(bytes).toEqual(input);
  });

  it("lays out a two-sided blank form on its bound paper with shared registration coordinates", () => {
    const dictionary = [...u16(1), ...u16(0), ...u16(0), 1, 0, 0, 0, 0, 0xe4, 0];
    const paper = (key: number, width: number) => [...u16(key), ...u16(0x2080), ...i32(width), ...i32(110000),
      ...[3000, 5000, 7000, 5000].flatMap(i32), ...u16(1200), ...u16(1200)];
    const canvas = (count: number) => [...u16(1), ...u16(0x2020), ...u16(65535), ...u16(16), ...Array(22).fill(0), ...i32(count)];
    const cell = [...u16(0x330f), 207, 16, 7, 4, ...u16(65535), ...i32(0xffff0000), ...i32(0), ...i32(80),
      0, ...u16(1), ...i32(1), ...u16(0x4281), 0, ...u16(2), ...[0, 0, 2400, 1100].flatMap(i32), ...Array(5).fill(0)];
    const label = (text: string) => [...u16(0x3908), 7, 16, 0, 4, ...u16(65535), ...u16(0xa002), ...Array(5).fill(0),
      ...i32(1220), ...i32(560), ...Array(15).fill(0), ...line(text)];
    const input = [...original().slice(0, 32), ...dictionary, ...paper(0, 80000), ...canvas(0),
      ...paper(3, 160000), ...canvas(2), ...cell, ...label("X"), ...u16(512), ...canvas(1), ...label("Y"),
      ...u16(1), ...u16(0x2001), ...Array(12).fill(0), ...u16(3), ...Array(10).fill(0),
      ...u16(0x2020), ...u16(65535), ...Array(65).fill(0), ...original(line("")).slice(32, -8)];
    const bytes = Uint8Array.from([...input, ...i32(input.length + 8), ...i32(-1)]);
    const before = bytes.slice(), doc = parseWsd(bytes), section = doc.sections[0];
    expect(bytes).toEqual(before);
    expect(section.page.width).toBeCloseTo(160000 * 96 / 10160);
    expect(section.page.height).toBeCloseTo(110000 * 96 / 10160);
    expect(section.page).toMatchObject({ left: 0, top: 0, right: 0, bottom: 0 });
    expect(section.blocks).toMatchObject([{ inlines: [{ asset: 0 }] }, { pageBreakBefore: true, inlines: [{ asset: 1 }] }]);
    const [front, back] = doc.assets.map(a => new TextDecoder().decode(a.bytes));
    const bounds = (svg: string) => svg.match(/viewBox="([^"]+)"/)![1].split(" ").map(Number).map(Math.round);
    expect(bounds(front)).toEqual([-3000, -5000, 160000, 110000]);
    expect(bounds(back)).toEqual([-7000, -5000, 160000, 110000]);
    expect(front).toMatch(/<text x="1200" y="550"[^>]*font-size="1020"[^>]*>X<\/text>/);
    expect(back).toMatch(/<text x="1220" y="560"[^>]*>Y<\/text>/);
  });

  it("uses the master pages of a blank form without copying unused masters into ordinary text", () => {
    const master = (label: string) => [
      ...u16(1200), ...u16(1), ...u16(0x2020), ...u16(65535), ...u16(16), ...Array(22).fill(0), ...i32(1),
      ...u16(0x3908), 7,16,0,4,255,255, ...u16(0xa004), 0, ...u16(2), ...i32(0), ...i32(0), ...i32(45000), ...i32(3200),
      ...Array(7).fill(0), ...u16(7), ...u16(0), ...i32(1), ...line(label), ...u16(0), ...u16(25), ...u16(100), ...i32(0), 0,
      ...u16(65535), ...u16(0), ...u16(400), ...u16(200), ...Array(16).fill(0)
    ];
    const form = (body: string) => {
      const base = original(line(body));
      const bytes = [...base.slice(0, 32), ...master("第 1 页 <姓名>"), ...master("第 2 页"), ...base.slice(32, -8)];
      return parseWsd(Uint8Array.from([...bytes, ...i32(bytes.length + 8), ...i32(-1)]));
    };
    const sheets = form("");
    expect(sheets.assets).toHaveLength(2);
    expect(new TextDecoder().decode(sheets.assets[0].bytes)).toContain("第 1 页 &lt;姓名&gt;");
    expect(sheets.sections[0].blocks[1]).toMatchObject({ pageBreakBefore: true });
    expect(form("讲义正文").assets).toHaveLength(0);
  });

  it("omits the empty degree of a radical without consuming its radicand or the following text", () => {
    const root = [...u16(0x12), ...u16(0), 2, 3, 2, ...slot(""), ...slot("x")];
    const doc = parseWsd(original(line("甲\x08乙", root)));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      { text: "甲" }, { latex: "\\sqrt{x}", mathml: expect.stringContaining("<msqrt>") }, { text: "乙" }
    ] });
  });

  it("joins adjacent index fragments on their shared base but keeps a nested power inside its slot", () => {
    const index = (text: string, sub = false, children?: number[]) =>
      [...u16(0x16), ...u16(1), sub ? 0x81 : 0x41, 0, 1, ...slot(text, children)];
    const digit = (n: number) => [...u16(0x21), ...u16(1), n, 1];
    const fraction = [...u16(0x11), ...u16(1), 0, 0, 2, ...slot("w\x08\x08", [...digit(5), ...index("k")]), ...slot("2")];
    const doc = parseWsd(original(
      line("u\x08\x08\x08v\x08\x08", [...digit(4), ...index("j"), ...index("+1"), ...index("△", true), ...index("KLM", true)]),
      line("z\x08\x08t\x08\x08", [...index("m", true), ...digit(2), ...digit(3), ...index("n", true)]),
      line("b\x08", index("c\x08", false, digit(2))),
      line("\x08", fraction)
    ));
    expect(doc.sections[0].blocks).toMatchObject([
      { inlines: [{ latex: "u^{4j+1}" }, { latex: "v_{\\triangle KLM}" }] },
      { inlines: [{ latex: "z_{m}^{2}" }, { latex: "t_{n}^{3}" }] },
      { inlines: [{ latex: "b^{c^{2}}" }] },
      { inlines: [{ latex: "\\frac{w^{5k}}{2}" }] },
    ]);
  });

  it("preserves indexed roots, sums, accents, pinyin and short script records", () => {
    const root = [...u16(0x12), ...u16(0), 2,3,2, ...slot("3"), ...slot("x")];
    const sum = [...u16(0x19), ...u16(0), 131,3,3, ...slot("n"), ...slot("i=1"), ...slot("i")];
    const accent = [...u16(0x22), ...u16(0), ...u16(1), ...u16(122), ...u16(0xf026)];
    const pinyin = [...u16(0x1e), ...u16(0), 3,0,1, ...slot("shū"), ...u16(0x4e66)];
    const script = [...u16(0x21), ...u16(0), 3,2];
    const doc = parseWsd(original(line("\x08\x08\x08\x08x\x08", [...root, ...sum, ...accent, ...pinyin, ...script])));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      { latex: "\\sqrt[3]{x}", mathml: expect.stringContaining("<mroot>") },
      { latex: "\\sum_{i=1}^{n} i" }, { latex: "\\bar{z}" },
      { latex: "\\overset{\\text{shū}}{\\text{书}}" }, { latex: "x_{3}" }
    ] });
  });

  it("keeps arithmetic columns, shifts, intermediate rules and both division orders", () => {
    const work = (mode: number, ...cells: number[][]) => [...u16(0x1b), ...u16(1), ...u16(mode), cells.length, ...cells.flat()];
    const product = work(0x32, multiline("12", "34"), multiline("48", "36 ", "408"));
    const division = work(0x43, slot("5"), slot(" 12"), multiline("60", "5", "10", "10", " 0"));
    const french = work(0x53, multiline("15", "15", "0"), slot("3"), slot("5"));
    const ladder = work(0x62, multiline("7", "3", "1"), multiline("1", "1", "1"));
    const docs = parseWsd(original(line("\x08\x08\x08\x08尾", [...product, ...division, ...french, ...ladder])));
    expect(docs.sections[0].blocks[0]).toMatchObject({ inlines: [
      { latex: expect.stringMatching(/\\times.*\\hline.*3&6&\\phantom\{0\}.*\\hline.*4&0&8/) },
      { latex: expect.stringContaining("5\\,\\big)&\\overline{60}") },
      { latex: expect.stringContaining("15&3\\\\15&\\overline{5}") },
      { latex: expect.stringContaining("\\right\\uparrow") }, { text: "尾" }
    ] });
  });

  it("preserves arithmetic rows inside an operand and ignores a final soft return", () => {
    const product = (a: number[], b: number[]) => {
      const bytes = Uint8Array.from([...original().slice(0, 32), ...u16(0x1b), ...u16(1), ...u16(0x32), 2, ...a, ...b]);
      const { end, ml, latex } = readEquation(new Binary(bytes), 32);
      expect(end).toBe(bytes.length);
      return { ml, latex };
    };
    const rows = product(multiline("12", "34"), multiline("48", "36 ", "408"));
    expect(product(slot("12\n34\n"), multiline("48\r36 ", "408\n"))).toEqual(rows);
    expect(product(slot("12\r34"), slot("48\n36 \n408"))).toEqual(rows);
  });

  it("keeps the divisors of a short division separate from the decreasing values", () => {
    const short = [...u16(0x1b), ...u16(1), ...u16(0x72), 2, ...multiline("3", "5"), ...multiline("105", "35", "7")];
    const doc = parseWsd(original(line("前\x08后", short)));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [{ text: "前" }, {
      latex: "\\begin{array}{rc}3&\\big\\vert\\underline{\\,105\\,}\\\\5&\\big\\vert\\underline{\\,35\\,}\\\\&7\\end{array}",
      mathml: expect.stringMatching(/border-bottom.*border-bottom/)
    }, { text: "后" }] });
  });

  it("assigns mapping captions and directions to the correct pair of columns", () => {
    const mapping = (cells: number[][], links: number[]) => [...u16(0x1d), ...u16(1), ...u16(0x6010),
      cells.length, ...cells.flat(), ...u16(links.length), ...links.flatMap(u16)];
    const chain = mapping([multiline("甲", "乙"), multiline("一", "二"), multiline("A", "B"), slot("丙")],
      [0x2021, 0x7330]);
    const direct = mapping([slot("左"), slot("右")], [0x4000]);
    const doc = parseWsd(original(line("\x08\x08末", [...chain, ...direct])));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      { latex: "\\begin{matrix}甲&\\xrightarrow{一}&\\mathrm{A}&\\dashleftarrow&丙\\\\乙&\\xrightarrow{二}&\\mathrm{B}&&\\end{matrix}" },
      { latex: "\\begin{matrix}左&\\longleftrightarrow&右\\end{matrix}" }, { text: "末" }
    ] });
    for (const item of [mapping([slot("a"), slot("b")], [0x2001]), mapping([slot("a"), slot("b"), slot("c")], [0x2000])]) {
      expect(() => readEquation(new Binary(Uint8Array.from([...original().slice(0, 32), ...item])), 32)).toThrow();
    }
  });


  it("keeps stacked character marks and chemical structures adjacent to ordinary text", () => {
    const chem = (flags: number, cells: number[][], sites: number[]) => [...u16(0x1d), ...u16(1), ...u16(flags),
      cells.length, ...cells.flat(), ...u16(sites.length), ...sites.flatMap(u16)];
    const chain = chem(0x332, [slot("O"), multiline("H", "C"), slot("O")], [1, 0x1001, 0x2001, 0x2102, 0x2201]);
    const ring = chem(0x2041, [slot("OH")], [0x74]);
    const shells = chem(0x4001, [multiline("+9", "2", "7")], []);
    const transfer = chem(0x3010, [slot("C"), slot("O"), slot("失去")], []);
    const symbol = [...u16(0x25), ...u16(1), ...u16(0), ...u16(0xf076)];
    const marks = [...u16(0x22), ...u16(1), ...u16(2), ...u16(120), ...u16(0xf023), ...u16(0xf026)];
    const doc = parseWsd(original(line("\x08\x08\x08\x08\x08\x08末", [...marks, ...chain, ...ring, ...shells, ...transfer, ...symbol])));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      { latex: "\\bar{\\dot{x}}" },
      { latex: expect.stringContaining("\\mathrm{H}\\mathrm{C}&{=}&\\mathrm{O}") },
      { latex: expect.stringContaining("\\mathrm{OH}") },
      { latex: expect.stringMatching(/\+9.*2.*7/) },
      { latex: expect.stringContaining("\\xrightarrow{失去}") },
      { latex: expect.stringContaining("⬡") }, { text: "末" }
    ] });
  });

  it("keeps nested electron dots, pairs on all sides and the orientation of mixed marks editable", () => {
    const grid = (size: number, labels: number[][], positions: number[]) =>
      [...u16(0x1d), ...u16(0), size, 0x50, labels.length, ...labels.flat(), ...u16(positions.length), ...positions.flatMap(u16)];
    const hydrogen = grid(0x12, [slot("H")], [0x8000, 0x0110]);
    const molecule = grid(0x23, [slot("\x08", hydrogen), slot("Cl")], [0x8000, 0x8113, 0x0230, 0x1103]);
    const mixed = grid(0x11, [slot("S")], [0x8044]);
    const doc = parseWsd(original(line("\x08和\x08", [...molecule, ...mixed])));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      { latex: "\\mathrm{H}{\\cdot}{\\cdot}\\underset{{\\cdot}{\\cdot}}{\\overset{{\\cdot}{\\cdot}}{\\mathrm{Cl}}}{:}",
        mathml: expect.stringContaining('<munder><mover><mi mathvariant="normal">Cl</mi><mo>⋅⋅</mo></mover><mo>⋅⋅</mo></munder>') },
      { text: "和" },
      { latex: "\\begin{smallmatrix}{\\times}\\\\{\\cdot}\\end{smallmatrix}\\overset{{\\cdot}{\\times}}{\\mathrm{S}}" }
    ] });
  });

  it("keeps a label for unsupported electronic notation without losing the next expression", () => {
    const sites = [...u16(0x1d), ...u16(0), 36,80,2, ...slot("C"), ...slot("O"), ...u16(1), ...u16(0x8000)];
    const equation = [...u16(0x12), ...u16(0), 1,3,1, ...slot("9")];
    const doc = parseWsd(original(line("甲\x08乙\x08", [...sites, ...equation])));
    expect(doc.sections[0].blocks[0]).toMatchObject({ inlines: [
      { text: "甲" }, { text: expect.stringMatching(/待核对.*C、O.*乙/) }, { latex: "\\sqrt{9}" }
    ] });
  });

  it("resumes after empty choice controls, arcs and functions with an external argument", () => {
    const empty = [...u16(0x26), ...u16(1), ...u16(0), ...i32(0)];
    const arc = [...u16(0x14), ...u16(1), 3, 16, 1, ...slot("PQ")];
    const name = [...i32(0x3f800000), 3, ...Buffer.from("sin", "utf16le")];
    const power = [...u16(0x18), ...u16(1), 1, 4, 1, ...slot("2"), ...name];
    const bare = [...u16(0x18), ...u16(1), 0, 0, 0, ...name];
    const doc = parseWsd(original(line("选择\x08", empty), line("\x08与\x08x+\x08x", [...arc, ...power, ...bare]), line("接下文")));
    expect(doc.sections[0].blocks).toMatchObject([
      { inlines: [{ text: "选择" }, { text: "（　　）" }] },
      { inlines: [{ latex: "\\overgroup{PQ}" }, { text: "与" }, { latex: "\\sin^{2}" },
        { text: "x+" }, { latex: "\\sin" }, { text: "x" }] },
      { inlines: [{ text: "接下文" }] }
    ]);
  });

  it.each([[9, 10, 8, 2], [10, 10, 4, 16], [11, 12, 8, 16]])(
    "distinguishes omitted and unprinted rows for role %i", (role, field, omit, reserve) => {
      const bytes = new Uint8Array(46);
      const exam = () => choiceSettings(new Binary(bytes), 0, ["", "", "", "", "", ""]);
      const feature = 0x3200 | role;
      expect(printVisibility(feature, undefined, exam())).toBe("show");
      bytes[field] = reserve;
      expect(printVisibility(feature, undefined, exam())).toBe("reserve");
      expect(printVisibility(feature ^ 1, undefined, exam())).toBe("show");
      expect(blankSettings(1, exam()).hidden).toBe(role === 9);
      const masks = new Uint8Array(32);
      masks[role + 8] = 4;
      expect(printVisibility(feature, masks, exam())).toBe("omit");
      expect(printVisibility(feature + 0x100, masks, exam())).toBe("reserve");
      for (const value of [omit, omit | reserve]) {
        bytes[field] = value;
        expect(printVisibility(feature, undefined, exam())).toBe("omit");
      }
    }
  );

  it("reads a complete exam style and keeps automatic option lists separate from their answer", () => {
    const strings = ["〔", "〕", "(", ")", "", ""].flatMap(s => [255, 254, 255, s.length, ...Buffer.from(s, "utf16le")]);
    const style = Uint8Array.from([...original().slice(0, 32), 0, 25, 0xe3, 1, 0, 0, 15, ...Array(11).fill(0),
      ...u16(4), ...Array(26).fill(0), ...strings, ...u16(200), ...u16(150), ...Array(137).fill(0)]);
    expect(choiceStyle(new Binary(style), style.length)).toEqual({
      prefix: "(", suffix: ")", open: "〔", close: "〕", gap: 1.5, right: 2.5, width: 3, font: 4,
      fieldFont: 0, lineInk: 0, numberFormat: 3, answerInk: 0,
      judgment: { yes: 0, no: 0, yesFont: 0, noFont: 0, enlarge: false }, questionGap: 0, optionGap: 0, answers: "show", solutions: "show", writing: "show",
      blankMarks: { rule: false, thick: false, triangle: false }, choiceMarks: { rule: false, thick: false, triangle: false },
      blankOpen: "", blankClose: "", blankMinimum: 0, blankPadding: 0, blankStep: 0, hideEmbedded: false
    });
    style[style.length - 145] = 0;
    expect(choiceStyle(new Binary(style), style.length)).toBeUndefined();
    const box = [...u16(0x26), ...i32(0), 30, 32, 4, 2, ...Buffer.from("ABCDAD", "utf16le")];
    const doc = parseWsd(original(line("选择\x08。", box), line("下文")));
    expect(doc.sections[0].blocks).toMatchObject([
      { inlines: [{ text: "选择" }, { text: "（AD）。" }] }, { inlines: [{ text: "下文" }] }
    ]);
  });

  it.each([
    [0x1000, "ABCD", "C"], [0x1032, "C A", "A"], [0x101e, "1 5", "5"],
    [0x2003, "甲乙", "甲乙"], [0x2000, "B", "AC"]
  ] as const)("reads the independent option and answer strings with settings %i, %s", (settings, options, answer) => {
    const box = [...u16(0x26), ...u16(12), ...u16(1), ...u16(settings), options.length, answer.length,
      ...Buffer.from(options + answer, "utf16le")];
    const doc = parseWsd(original(line("标记\x08。\x08", [...box, ...box]), line("下文")));
    expect(doc.sections[0].blocks).toMatchObject([
      { inlines: [{ text: "标记" }, { text: "（" + answer + "）。" }, { text: "（" + answer + "）" }] },
      { inlines: [{ text: "下文" }] }
    ]);
    const short = new Binary(Uint8Array.from([...original().slice(0, 32), ...box.slice(0, -1)]));
    expect(() => readEquation(short, 32)).toThrow();
  });

  it("retains internal soft returns and ends a blank on a final return without an extra row", () => {
    const field = (s: string) => {
      const bytes = Uint8Array.from([...original().slice(0, 32), ...u16(0x10), ...u16(1), ...u16(40), 1,
        ...slot(s), ...u16(0)]);
      const result = readEquation(new Binary(bytes), 32);
      expect(result.end).toBe(bytes.length);
      return result;
    };
    expect(field("(a+b)(a-b)\n").latex).toBe("\\underline{(a+b)(a-b)}");
    expect(field("x\ny").ml.match(/<mtr>/g)).toHaveLength(2);
  });

  it("allows the answer to rise above a fixed writing line only for a raised ruled blank", () => {
    const settings = new Uint8Array(46);
    const field = () => blankSettings(3, choiceSettings(new Binary(settings), 0, []));
    expect(field().raiseAnswer).toBeFalsy();
    settings[10] = 32;
    expect(field().raiseAnswer).toBe(true);
    settings[11] = 32;
    expect(field().marks?.rule).toBe(true);
    expect(field().raiseAnswer).toBeFalsy();
  });

  it.each([[10, 8], [10, 2], [11, 128]])("omits embedded answers from print only (byte %i, mask %i)", (byte, mask) => {
    const settings = new Uint8Array(46);
    settings[byte] = mask;
    settings[4] = 4; settings[5] = 23; settings[9] = 5;
    const exam = choiceSettings(new Binary(settings), 0, ["(", ")", "", ".", "〔", "〕"])!;
    expect(blankSettings(1, exam).width).toBe(2.5);
    expect(blankSettings(3.2, exam).width).toBe(3.5);
    const styles = { fonts: new Map(), palette: [], theme: "", exam };
    const inlines: WordInline[] = [], runs: WordPrintMathRun[] = [];
    const field = [...u16(0x10), ...u16(1), ...u16(30), 1, ...slot("42"), ...u16(0)];
    const answer = [...u16(0x26), ...i32(0), 30, 32, 0, 1, ...Buffer.from("B", "utf16le")];
    for (const data of [field, answer]) {
      const source = new Binary(Uint8Array.from([...original().slice(0, 32), ...data]));
      appendEquation(inlines, readEquation(source, 32, 0, styles), runs);
    }
    if (inlines[1].kind === "text") inlines[1].text += "。";
    expect(printedAnswers(inlines)).toMatchObject([{ text: "________" }, { text: "（　　）。" }]);
    expect(runs[0]).toMatchObject({ inline: 0, blank: { width: 3, prefix: "〔", suffix: "〕" } });
    expect(inlines).toMatchObject([{ latex: "\\underline{42}" }, { text: "（B）。" }]);

    const root = [...u16(0x12), ...u16(1), 1, 3, 1, ...slot("\x08", field)];
    const nested = readEquation(new Binary(Uint8Array.from([...original().slice(0, 32), ...root])), 32, 0, styles);
    expect(nested.latex).toContain("\\underline{42}");
    expect(nested.ml.replace(/<[^>]+>/g, "")).not.toContain("42");
    const visible = readEquation(new Binary(Uint8Array.from([...original().slice(0, 32), ...root])), 32, 0,
      { ...styles, exam: choiceSettings(new Binary(new Uint8Array(46)), 0, ["(", ")", "", ".", "〔", "〕"]) });
    expect(visible.latex).toBe(nested.latex);
    expect(visible.ml).toContain("〔");
    expect(visible.ml).toContain("〕");
    expect(visible.ml).toContain('width="3.1em"');
    expect(visible.ml.replace(/<[^>]+>/g, "")).toBe("〔42〕");

    const indexed = inlines.slice(0, 1);
    appendEquation(indexed, { script: "sup", latex: "2", ml: "<mn>2</mn>", end: 0 }, runs);
    expect(printedAnswers(indexed)).toMatchObject([{ text: "________" }, { latex: "{}^{2}" }]);
    expect(indexed[0]).toMatchObject({ latex: "\\underline{42}" });
  });

  it("lets a figure share the unused end of the last option cell without moving any stops", () => {
    const layout = (last: number, limit?: number) => choiceWidths([84, 64, 90, last], 508, 28, 14, 2, limit);
    const normal = layout(60), narrow = layout(60, 320);
    expect(narrow[0]).toBe(normal[0]);
    expect(narrow[0] + narrow[1]).toBeCloseTo(320);
    expect(layout(110, 320)).toEqual(normal);
  });

  it("allows the last option to use the reserved margin and honors explicit column limits", () => {
    const fit = (widths: number[], columns = 0) => choiceWidths(widths, 620, 20, 14, columns);
    expect(fit([132, 133, 132, 160])).toHaveLength(4);
    expect(fit([141, 140, 87, 82])).toHaveLength(2);
    expect(fit([75, 68, 64, 70], 2)).toHaveLength(2);
    expect(fit([75, 68, 64, 70], 1)).toEqual([620]);
    const [left, right] = fit([310, 90, 250, 110]);
    expect(left).toBeCloseTo(450, 1);
    expect(left + right).toBeCloseTo(620);
    expect(fit([505, 490, 90, 10])).toEqual([620]);
  });

  it.each([0x0109082b, 0x0109092d, 0x02000837])("reads tree spacing and the optional node word without shifting the next equation in %i", version => {
    const tree = [...u16(0x1c), ...u16(1), 2, 0x21, 2, ...slot("甲"),
      ...u16(112), ...i32(2), ...line("乙"), ...u16(0), ...line("丙"), ...u16(0), ...u16(65535), ...u16(350),
      ...version >= 0x0109092d ? i32(0x12345678) : []];
    const bytes = Uint8Array.from([...Array(8).fill(0), ...i32(version), ...tree, ...u16(0x21), ...u16(5), 2, 1]);
    const data = new Binary(bytes);
    const item = readEquation(data, 12);
    expect(item).toMatchObject({ end: tree.length + 12, ml: expect.stringContaining('data-ee-sibling-gap="700"') });
    expect(readEquation(data, item.end)).toMatchObject({ latex: "2", end: bytes.length });
    expect(() => readEquation(new Binary(bytes.slice(0, item.end - 1)), 12)).toThrow();
  });

  it("retains parent and child labels in nested probability trees", () => {
    const branch = (root: string, rows: number[][]) => [...u16(0x1c), ...u16(1), 2, 0x21, 2, ...slot(root),
      ...u16(112), ...i32(rows.length), ...rows.flatMap(r => [...r, ...u16(0)]), ...u16(65535), ...u16(0), ...i32(0)];
    const tree = branch("起点", [line("\x08", branch("甲", [line("乙"), line("丙")])), line("丁")]);
    const doc = parseWsd(original(line("\x08", tree), line("结束")));
    expect(doc.sections[0].blocks).toMatchObject([
      { inlines: [{ latex: expect.stringMatching(/起点.*甲.*乙.*丙.*丁/), mathml: expect.stringContaining("<mtable") }] },
      { inlines: [{ text: "结束" }] }
    ]);
  });

  it("reads a table on a canvas past internal paragraph boundaries and retains its proportions", () => {
    const cell = (col: number, rows: string[]) => [...u16(16), ...i32(rows.length),
      ...rows.flatMap(text => [...line(text), ...u16(0), ...u16(50), ...u16(150), ...i32(0), 0]),
      ...u16(65535), 1, 0, 0, ...u16(col), ...u16(0), ...u16(col + 1), ...u16(1), ...Array(5).fill(0)];
    const canvas = [...u16(0x40), ...i32(0), ...u16(0x2020), ...u16(65535), ...u16(16), ...Array(22).fill(0), ...i32(1),
      ...u16(0x3908), 7, 16, 0, 4, ...u16(65535), ...u16(0xa001), 0, ...u16(2), ...i32(0), ...i32(0), ...i32(30480), ...i32(5080),
      ...Array(11).fill(0), ...u16(0x180), ...i32(2), ...u16(2), ...u16(1), ...cell(0, ["甲", "乙"]), ...cell(1, ["丙"]),
      ...i32(0), ...u16(400), ...u16(200), ...u16(400), ...u16(200), ...u16(0), ...i32(5080), ...i32(10160), ...i32(5080)];
    const doc = parseWsd(original(line("\x08", canvas), line("表后文字")));
    expect(doc.sections[0].blocks).toMatchObject([
      { kind: "table", width: 288, widths: [96, 192], rows: [[
        { blocks: [{ inlines: [{ text: "甲" }] }, { inlines: [{ text: "乙" }] }] },
        { blocks: [{ inlines: [{ text: "丙" }] }] }
      ]] },
      { inlines: [{ text: "表后文字" }] }
    ]);
  });

  it("uses the cell's own diagonal, fill and vertical alignment independently of paragraph formatting", () => {
    const cells = [...[2, 3, 0, 0, 3, 0x419d].flatMap(u16), ...i32(0xffeeeeee), 1, 2, ...i32(0xffcccccc), 1, 1, ...i32(0xff01)];
    const indents = [...[2, 1, 0].flatMap(u16), 0, ...u16(1), 1, ...u16(0)];
    const styles = [...cells, ...indents, ...u16(1), ...u16(0), ...u16(0), 3, 0, 12, 0, 0, 0xe4, 0, ...u16(1)];
    const grid = [...u16(0x50), ...i32(1), ...u16(1), ...u16(1), ...u16(0x20), ...i32(1),
      ...line("列"), ...u16(0), ...u16(50), ...u16(250), ...i32(0), 0,
      ...u16(65535), 0, 0, 0, ...[0, 0, 1, 1, 3].flatMap(u16),
      ...i32(0x80335577), ...[400, 200, 800, 200, 0].flatMap(u16), ...i32(10160), ...i32(5080), ...u16(65535)];
    const data = styledOriginal(styles, [[0, line("\x06", grid)], [0, line("下文")]]);
    const source = data.slice();
    const blocks = parseWsd(data).sections[0].blocks;
    expect(data).toEqual(source);
    expect(blocks).toMatchObject([{ kind: "table", background: "#33557780", padding: { left: 400 * 96 / 10160, right: 800 * 96 / 10160 },
      rows: [[{ vertical: "bottom", background: "#eeeeee", borders: { bottom: { color: "#cccccc" }, right: { color: "#cccccc" } },
        diagonalDown: { color: "#000000" }, blocks: [{ style: { align: "right", linePixels: 35 }, inlines: [{ text: "列" }] }] }]] },
      { inlines: [{ text: "下文" }] }]);
    // An incomplete style dictionary must not consume unrelated content.
    const invalid = styledOriginal(styles.slice(1), [[0, line("\x06", grid)], [0, line("下文")]]);
    expect(parseWsd(invalid).sections[0].blocks).toMatchObject([{ kind: "table" }, { inlines: [{ text: "下文" }] }]);
  });

  it("keeps a question marker before an embedded table and resumes without a phantom row", () => {
    const styles = [...u16(1), ...u16(0), ...u16(0), 1, 8, 4, 1, 0, 0xe4, 0];
    const grid = [...u16(0x50), ...i32(1), ...u16(1), ...u16(1), ...u16(0), ...i32(1),
      ...line("数据"), ...u16(0), ...u16(50), ...u16(150), ...i32(0), 0,
      ...u16(65535), 0, 0, 0, ...[0, 0, 1, 1, 0].flatMap(u16), ...Array(22 + 23).fill(0)];
    const input = styledOriginal(styles, [[0, line("甲\x06", grid)], [0, line("乙\x06丙", grid)], [0, line("丁")]]);
    const saved = input.slice();
    const blocks = parseWsd(input).sections[0].blocks;
    expect(input).toEqual(saved);
    expect(blocks).toMatchObject([
      { styleId: "ee-question", marker: "1．", inlines: [{ text: "甲" }] },
      { kind: "table", exerciseRole: "ee-continuation" },
      { styleId: "ee-question", marker: "2．", inlines: [{ text: "乙" }] },
      { kind: "table", exerciseRole: "ee-continuation" },
      { styleId: "ee-continuation", inlines: [{ text: "丙" }] },
      { styleId: "ee-question", marker: "3．", inlines: [{ text: "丁" }] }
    ]);
    expect(blocks[4]).not.toHaveProperty("marker");
    expect(new Set(blocks.map(b => b.id)).size).toBe(blocks.length);
  });

  it("keeps the paragraph role across a table without adding a new answer label", () => {
    const style = (key: number, type: number) => [...u16(key), 1, type, 0, 0, 0, 0xe4, 0];
    const styles = [...u16(2), ...u16(2), ...style(1, 9), ...style(2, 10)];
    const grid = [...u16(0x50), ...i32(1), ...u16(1), ...u16(1), ...u16(0), ...i32(1),
      ...line("观测值"), ...u16(1), ...u16(50), ...u16(150), ...i32(0), 0,
      ...u16(65535), 0, 0, 0, ...[0, 0, 1, 1, 0].flatMap(u16), ...Array(22 + 23).fill(0)];
    const doc = parseWsd(styledOriginal(styles, [[1, line("甲")], [1, line("【详解】见表")],
      [1, line("\x06", grid)], [1, line("代入得甲")], [2, line("另解")]]));
    expect(doc.sections[0].blocks).toMatchObject([{ marker: "【答案】" }, { styleId: "ee-analysis" },
      { kind: "table", exerciseRole: "ee-answer" }, { inlines: [{ text: "代入得甲" }] }, { marker: "【解析】" }]);
    expect(doc.sections[0].blocks[3]).not.toHaveProperty("marker");
  });

  it("recognizes a leading heading without a charset and numbers by question family", () => {
    const style = (key: number, type: number, series: number, charset = 0xe4) =>
      [...u16(key), 1, type, 0, series, 0, charset, 0];
    const dictionary = [...u16(5), ...u16(5), ...style(1, 3, 0, 0), ...style(2, 8, 0xc1),
      ...style(3, 8, 1), ...style(4, 10, 0), ...style(5, 8, 0)];
    const doc = parseWsd(styledOriginal(dictionary, [[1, line("练习")], [2, line("求和")], [4, line("【答案】甲")],
      [4, line("【解析】说明")], [5, line("第二步")], [3, line("求积")]]));
    expect(doc.sections[0].blocks).toMatchObject([
      { heading: 3 }, { styleId: "ee-question", marker: "1．" }, { styleId: "ee-answer" },
      { styleId: "ee-analysis" }, { styleId: "ee-analysis" }, { styleId: "ee-question", marker: "2．" }
    ]);
  });

  it("reads the marked answers of early choice controls after their options without dropping punctuation", () => {
    const styles = [...u16(3), ...u16(2), ...u16(0), 1, 0xe4, 0,
      ...u16(1), 0x81, 2, 0, 0x88, ...u16(1), ...u16(2), 0x81, 2, 0, 8];
    const key = [...u16(0x26), ...i32(0), 3, 32, 3, 2, ...Buffer.from("ABCAC", "utf16le")];
    const option = [...u16(0x27), ...i32(0)];
    const row = (id: number, body: number[]) => [...body, ...u16(id), ...u16(50), ...u16(150), ...u16(65535)];
    const data = Uint8Array.from([0, ...Buffer.from("WSTUDIO"), 0x2a, 7, 9, 1, 0, 1, ...Array(18).fill(0),
      ...styles, ...u16(65535), ...u16(0x380), ...i32(1), ...u16(1), ...u16(1), ...u16(0), ...i32(3),
      ...row(1, line("请选择\x08。", key)), ...row(2, line("\x08甲\x08乙\x08丙", [...option, ...option, ...option])),
      ...row(0, line("后记")), ...u16(65535), ...i32(0), ...oldPrintRecord("", 32)]);
    const blocks = parseWsd(data).sections[0].blocks;
    expect(blocks).toMatchObject([
      { marker: "1．", inlines: [{ text: "请选择" }, { text: "（　　）。" }] },
      { inlines: [{ text: "A．甲　B．乙　C．丙" }] },
      { marker: "【答案】", inlines: [{ text: "AC" }], printHidden: true },
      { inlines: [{ text: "后记" }] }
    ]);
    const question = blocks[0];
    if (question.kind !== "paragraph") throw new Error();
    expect(printedAnswers(question.inlines)).toMatchObject([{ text: "请选择" }, { text: "（AC）。" }]);
  });

  it.each([0x02000432, 0x02000533, 0x02000634, 0x02000837])("keeps a soft break, tab and scripts aligned in version %i", version => {
    const scripts = [...u16(0x16), ...u16(0), 0xd3, 0x20, 3, ...slot("v"), ...slot("2"), ...slot("1")];
    const text = "甲\n\t=\x08";
    const body = [...u16(1), ...i32(text.length), ...Buffer.from(text, "utf16le"), ...u16(version < 0x02000634 ? 2 : 4), ...u16(1),
      ...(version < 0x02000634 ? [...u16(1), ...u16(2)] : []), ...scripts];
    const data = original(body, line("下一段"));
    data.set(i32(version), 8);
    expect(parseWsd(data).sections[0].blocks).toMatchObject([
      { inlines: [{ text: "甲\n\t=" }, { latex: "v_{1}^{2}", mathml: expect.stringContaining("<msubsup>") }] },
      { inlines: [{ text: "下一段" }] }
    ]);
  });

  it("uses the grid geometry after the last cell without swallowing the following paragraph", () => {
    const cell = (col: number, value: string) => [...u16(0), ...i32(1), ...line(value), ...u16(0), ...u16(50), ...u16(100),
      ...i32(0), 0, ...u16(65535), 0, 0, 0, ...u16(col), ...u16(0), ...u16(col + 1), ...u16(1), ...u16(0)];
    const grid = [...u16(0x50), ...i32(2), ...u16(2), ...u16(1), ...cell(0, "甲"), ...cell(1, "乙"), ...i32(0),
      ...u16(800), ...u16(200), ...u16(800), ...u16(200), ...u16(0), ...i32(10160), ...i32(20320), ...i32(5080), ...u16(65535)];
    const doc = parseWsd(original(line("\x06", grid), line("接下文")));
    expect(doc.sections[0].blocks).toMatchObject([
      { kind: "table", width: 288, widths: [96, 192], rowProperties: [{ height: 48, heightRule: "atLeast" }] },
      { inlines: [{ text: "接下文" }] }
    ]);
  });

  it("restores Chinese section ordinals, centered titles and per-paper question numbering", () => {
    const markers = [...u16(2), ...u16(1), ...u16(0), 4, 2, ...u16(1), 0x46, ...u16(4), 2, 255, 254, 255, 1, ...u16(0x3001)];
    const style = (key: number, type: number, align: number, series = 0, marker = false) =>
      [...u16(key), marker ? 9 : 1, type, align, series, 0, 0xe4, 0, ...(marker ? u16(1) : [])];
    const dictionary = [...u16(4), ...u16(3), ...style(0, 0, 4), ...style(1, 0x12, 8), ...style(2, 16, 4, 0, true), ...style(3, 8, 4, 1)];
    const master = [...u16(0x2080), ...i32(84000), ...i32(118800), ...i32(8000), ...i32(8000), ...i32(8000), ...i32(8000),
      ...u16(1200), ...u16(1200), ...u16(1), ...u16(0x2020), ...u16(65535), ...i32(0)];
    const body = styledOriginal([...markers, ...dictionary, ...master], [
      [1, line("甲校期末考试")], [2, line("选择题")], [3, line("求和")], [2, line("填空题")], [3, line("作图")],
      [1, line("乙校期末考试")], [2, line("选择题")], [3, line("计算")]
    ]);
    const { blocks, page } = parseWsd(body).sections[0];
    expect(page.left).toBeCloseTo(75.59, 1);
    expect(blocks[0]).toMatchObject({ heading: 2, style: { align: "center" } });
    expect(blocks.map(b => b.kind === "paragraph" && b.marker)).toEqual([undefined, "一、", "1．", "二、", "2．", undefined, "一、", "1．"]);

    // Contents entries can be stale, refer to another outline level,
    // or share only a suffix with the current heading.
    const repeated = styledOriginal([...markers, ...dictionary, ...master], [
      [0, line("单元五 综合练习\t9")], [0, line("第三组 练习\t12")],
      [1, line("综合练习")], [2, line("练习")], [2, line("练习")]
    ]);
    const titles = parseWsd(repeated).sections[0].blocks.filter(b => b.kind === "paragraph" && b.heading);
    expect(titles.map(b => b.kind === "paragraph" && b.marker)).toEqual([undefined, "一、", "二、"]);
  });

  it("resumes numbering across sections and honors an explicit start even without a title", () => {
    const prefix = (s: string) => [255, 254, 255, s.length, ...Buffer.from(s, "utf16le")];
    const markers = [...u16(5), ...u16(4), ...u16(0), 0,
      ...u16(1), 0x66, ...u16(1), 0x82, ...prefix("主题"), ...prefix("、"),
      ...u16(2), 6, ...u16(0), 0x80,
      ...u16(3), 14, ...u16(0), 0x80, ...u16(17),
      ...u16(4), 14, ...u16(0), 0x80, ...u16(1)];
    const style = (key: number, type: number, series: number) => [...u16(key), 9, type, 4, series, 0, 0xe4, 0, ...u16(key)];
    const dict = [...u16(4), ...u16(4), ...style(1, 3, 0), ...style(2, 8, 1), ...style(3, 8, 1), ...style(4, 8, 1)];
    const data = styledOriginal([...markers, ...dict], [
      [1, line("甲")], [2, line("作图")], [1, line("乙")], [2, line("判断")],
      [3, line("补充")], [2, line("说明")], [4, line("计算")], [2, line("检验")]
    ]);
    const { blocks } = parseWsd(data).sections[0];
    expect(blocks.map(b => b.kind === "paragraph" && b.marker)).toEqual(
      ["主题１、", "1．", "主题２、", "2．", "17．", "18．", "1．", "2．"]);
  });

  it("keeps a decorated numeric exercise distinct from a literal example prefix", () => {
    const markers = [...u16(3), ...u16(2), ...u16(0), 0,
      ...u16(1), 0x83, ...u16(3), ...u16(0), ...u16(1),
      ...u16(2), 0x22, ...u16(0), 255, 254, 255, 2, ...Buffer.from("例题", "utf16le")];
    const style = (key: number) => [...u16(key), 9, 8, 4, 1, 0, 0xe4, 0, ...u16(key)];
    const dict = [...u16(2), ...u16(2), ...style(1), ...style(2)];
    const { blocks } = parseWsd(styledOriginal([...markers, ...dict],
      [[1, line("计算")], [1, line("证明")], [2, line("作图")]])).sections[0];
    expect(blocks.map(b => b.kind === "paragraph" && b.marker)).toEqual(["1．", "2．", "例题3"]);
  });

  it("keeps illustrated tutorial topics and their numbered instructions out of the question bank", () => {
    const markers = [...u16(2), ...u16(1), ...u16(0), 4, 2, ...u16(1), 0x86, ...u16(0), 130, ...u16(1)];
    const dictionary = [...u16(3), ...u16(2), ...u16(0), 1, 1, 8, 0, 0, 0xe4, 0, ...u16(1), 9, 8, 4, 1, 0, 0xe6, 0, ...u16(1),
      ...u16(2), 1, 9, 4, 0, 0, 0xe4, 0];
    const doc = parseWsd(styledOriginal([...markers, ...dictionary], [[0, line("画图教程")], [1, line("调整尺寸")], [2, line("1. 选中图片")]]));
    expect(doc.sections[0].blocks).toMatchObject([{ heading: 1 }, { heading: 3, marker: "1．" }, { styleId: "ee-prose" }]);
  });

  it("tracks native math faces and ruled fields without splitting editable prose", () => {
    const fonts = [...u16(3), ...u16(0), ...u16(0x0800), ...u16(0), ...u16(1),
      ...u16(1), ...u16(0), ...u16(1), ...u16(2), ...u16(2), ...u16(0), ...i32(0x40000),
      ...u16(3), ...u16(4), ...u16(0), ...i32(0xff336699), ...u16(1), ...Array(11).fill(0), ...i32(-1)];
    const dictionary = [...u16(1), ...u16(0), ...u16(0), 1, 8, 0, 0, 0, 0xe4, 0];
    const paper = [...u16(2), ...u16(0x2080), ...[84000, 118800, 8000, 8000, 8000, 8000].flatMap(i32),
      ...u16(1200), ...u16(1200), ...u16(1), ...u16(0x2020), ...u16(65535), ...u16(16), ...Array(26).fill(0)];
    const field = [...u16(16), ...u16(1), ...u16(30), 1, ...u16(120), ...i32(1), ...u16(3), ...i32(0),
      ...u16(0), ...u16(65535), ...u16(0), ...u16(0)];
    const value = [...line("若a+2=\x08。").slice(0, -4), ...[1, 1, 4, 2, 1, 1].flatMap(u16), ...field];
    const bytes = styledOriginal([...fonts, ...dictionary, ...paper], [[0, value]]);
    const before = bytes.slice();
    const doc = parseWsd(bytes);
    expect(doc.sections[0].blocks[0]).toMatchObject({
      inlines: [{ text: "若a+2=", style: {} }, { text: "________。", style: {} }],
      print: { mathRuns: [{ inline: 0, start: 1, end: 5 }, { inline: 1, start: 0, end: 8, blank: { color: "#336699", width: 3 } }] }
    });
    expect(bytes).toEqual(before);
  });

  it("reads emphasis across objects and separates printed labels split across font runs", () => {
    const fonts = [...u16(2), ...u16(0), ...u16(0x0800), ...u16(4), ...u16(1),
      ...u16(1), ...u16(0), ...u16(4), ...u16(2), ...u16(2), ...u16(0), ...u16(3), ...u16(4),
      ...u16(1), ...Array(11).fill(0), ...i32(-1)];
    const dictionary = [...u16(1), ...u16(0), ...u16(0), 1, 8, 0, 0, 0, 0xe4, 0];
    const labeled = [...line("A. 甲B. 乙").slice(0, -4), ...[1, 3, 1, 3].flatMap((len, i) => [...u16(len), ...u16(i % 2 ? 1 : 2)])];
    const root = [...u16(0x12), ...u16(0), 1, 3, 1, ...slot("2")];
    const styled = [...line("a\x08b").slice(0, -4), ...u16(2), ...u16(2), ...root];
    const doc = parseWsd(styledOriginal([...fonts, ...dictionary], [[0, labeled], [0, styled]]));
    expect(doc.sections[0].blocks).toMatchObject([
      { inlines: [{ text: "A" }, { text: ". 甲　" }, { text: "B" }, { text: ". 乙" }] },
      { inlines: [{ text: "a", style: { bold: true, italic: true } }, { latex: "\\sqrt{2}" }, { text: "b", style: { bold: true, italic: true } }] }
    ]);
  });

  it("reads compact paths on early presentation pages and rejects a truncated page", () => {
    const slide = (index: number) => [
      ...u16(0x2010), ...u16(4), ...Array(39).fill(0), ...u16(0x2020), ...u16(index),
      ...Array(10).fill(0), 5, 16, ...i32(1),
      ...u16(0x330f), 207, 16, 7, 4, ...u16(index), ...u16(0xff01), ...Array(6).fill(0), ...i32(80),
      2, ...u16(0x4702), 0, ...u16(2), ...i32(0), ...i32(0), ...i32(4000), ...i32(2000 + index), 100
    ];
    const data = Uint8Array.from([0, ...Buffer.from("WSTUDIO"), 11, 7, 6, 1, ...Array(20).fill(0),
      ...slide(0), ...slide(1), ...oldPrintRecord()]);
    const doc = parseWsd(data);
    expect(doc.sections[0].blocks).toMatchObject([
      { inlines: [{ kind: "image" }] }, { pageBreakBefore: true, inlines: [{ kind: "image" }] }
    ]);
    expect(new TextDecoder().decode(doc.assets[1].bytes)).toContain("M0,0L4000,2001");
    expect(() => parseWsd(data.slice(0, -3))).toThrow("EE 文档");
    const next = data.slice();
    next.set(i32(0x0106080c), 8);
    expect(parseWsd(next).sections[0].blocks).toEqual(doc.sections[0].blocks);
  });
});
