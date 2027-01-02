import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createChalkLeeArchive, readChalkLeeArchive, type ChalkLeeQuestionNode } from "@chalklee/format";
import { chalkLeeQuestionNumbers } from "../../shared/document/numbering";
import { defaultPage, paragraph, parseWsd, writeWsd, type WordBlock, type WordParagraph } from "@chalklee/word";
import { createEmptyChalkLeeDocument } from "../../shared/document/newDocument";
import { createChalkLeeWsd } from "../../shared/document/wsdExport";

vi.mock("electron", () => ({ nativeImage: { createFromDataURL: vi.fn() } }));
vi.mock("../settings/ai", () => ({ getAiCredentials: vi.fn(async () => { throw new Error("converting by rules asks no model"); }) }));

const { importAppearance, importText } = await import("../../shared/conversion/importDocument");
const { compileMarkerRules, defaultMarkerRules, markerRuleFromExample } = await import("../../shared/conversion/markerRules");
type MarkerRuleSet = import("../../shared/conversion/markerRules").MarkerRuleSet;
const { prepareStructuredImport } = await import("../../shared/conversion/prepareWord");
const { parseMarkdownDocument } = await import("../../shared/markdown/document");
const { importDocumentByRules } = await import("./ruleImport");
const { previewRuleConversion } = await import("./ruleReading");
const { listDocumentVersions } = await import("../workspace/versions");

let root = "";
afterEach(async () => { if (root) await rm(root, { recursive: true, force: true }); root = ""; });

describe("EE native paragraph roles", () => {
  const noImage = async () => { throw new Error("Unexpected image"); };
  it("carries the original vector drawing and editable labels from prose and table cells through a save", async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-drawing-")));
    const signal = new AbortController().signal;
    const sourcePath = path.join(root, "练习.wsd"), bytes = new TextEncoder().encode("WSTUDIO7");
    await writeFile(sourcePath, bytes);
    const svg = '<svg viewBox="0 0 80 40"><path d="M1 1L50 20"/><text>甲</text>' +
      '<svg x="10" y="15" width="40" height="22" viewBox="-5 -5 80 44" overflow="hidden">' +
      '<g data-chalklee-math="\\frac{3}{4}" data-chalklee-box="10 7 8 8 #000000"><text>3</text><path d="M0 0H7"/><text>4</text></g>' +
      '</svg><text>乙</text></svg>';
    const figure = (id: string): WordParagraph => ({ ...paragraph(id), id, styleId: "ee-prose",
      inlines: [{ kind: "image", asset: 0, alt: "图", width: 80, height: 40 }] });
    const input = await prepareStructuredImport({ sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"),
      page: importAppearance().page, units: [], warnings: [], splitRules: compileMarkerRules(defaultMarkerRules()) },
      { format: "wsd", sections: [{ blocks: [figure("first"), {
        kind: "table", id: "t", widths: [80, 80], rows: [[{ span: 1, blocks: [figure("second")] },
          { span: 1, blocks: [paragraph("选项")] }]], headerRows: 0
      }], page: defaultPage(), header: [], footer: [] }], assets: [{ mime: "image/svg+xml", bytes: new TextEncoder().encode(svg) }], warnings: [] },
      signal, async () => ({ dataUrl: "data:image/png;base64,AA==", widthPt: 60, heightPt: 30 }));
    const result = await importDocumentByRules(root, input, signal, () => {});
    const { document, manifest, assets } = await readChalkLeeArchive(new Uint8Array(await readFile(result.file.path)));
    expect(manifest.assets).toHaveLength(1);
    const [{ id, mediaType }] = manifest.assets;
    expect(mediaType).toBe("image/svg+xml");
    expect(new TextDecoder().decode(assets[id])).toBe(svg);
    const pictures: unknown[] = [];
    function visit(node: { type: string; attrs?: unknown; content?: readonly unknown[] }) {
      if (node.type === "image" || node.type === "imageInline") pictures.push(node.attrs);
      node.content?.forEach(child => visit(child as typeof node));
    }
    visit(document.content);
    expect(pictures).toMatchObject(Array(2).fill({ assetId: id, svgText: ["甲", { latex: "\\frac{3}{4}" }, "乙"] }));
    expect(await readFile(sourcePath)).toEqual(Buffer.from(bytes));
  });

  async function readEe(blocks: WordBlock[], ...more: WordBlock[][]) {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-ee-")));
    const signal = new AbortController().signal;
    const sourcePath = path.join(root, "练习.wsd"), bytes = new TextEncoder().encode("WSTUDIO7");
    await writeFile(sourcePath, bytes);
    const input = await prepareStructuredImport({ sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"),
      page: importAppearance().page, units: [], warnings: [], splitRules: compileMarkerRules(defaultMarkerRules()) },
      { format: "wsd", sections: [blocks, ...more].map(blocks => ({ blocks, page: defaultPage(), header: [], footer: [] })), assets: [], warnings: [] }, signal, async () => null);
    const result = await importDocumentByRules(root, input, signal, () => {});
    const { document } = await readChalkLeeArchive(new Uint8Array(await readFile(result.file.path)));
    return document.content.content;
  }
  const row = (text: string, styleId = "ee-prose", marker?: string): WordParagraph => ({
    ...paragraph(text), styleId, marker, inlines: [{ kind: "text", text, style: {} }]
  });

  it("restores collected solutions to numbered questions and their parts before producing a student version", async () => {
    const doc = createEmptyChalkLeeDocument("练习");
    let serial = 0;
    const id = () => "n" + ++serial;
    const p = (text: string) => ({ type: "paragraph" as const, attrs: { id: id() }, content: [{ type: "text" as const, text }] });
    const q = (prompt: string, answer: string, note?: string): ChalkLeeQuestionNode => ({
      type: "question", attrs: { id: id(), number: { mode: "auto" }, note }, content: [
        { type: "questionStem", attrs: { id: id() }, content: [p(prompt)] },
        { type: "questionAnswer", attrs: { id: id(), origin: "ai" }, content: [p(answer)] },
        { type: "questionAnalysis", attrs: { id: id() }, content: [p("推导过程")] }
      ]
    });
    doc.content.content = [q("请计算结果。", "正确结果", "课堂提示"), {
      type: "questionGroup", attrs: { id: id(), number: { mode: "auto" } }, content: [
        { type: "questionMaterial", attrs: { id: id() }, content: [p("共同材料")] },
        { type: "subQuestionList", attrs: { id: id() }, content: [q("求和。", "第一小问答案"), q("求差。", "第二小问答案")] }
      ]
    }];
    const original = await readChalkLeeArchive(await createChalkLeeArchive(doc, []));
    const bytes = await createChalkLeeWsd(original, { version: "teacher", solutionPlacement: "end", notes: true }, noImage);
    const decoded = parseWsd(bytes).sections[0].blocks;
    const before = structuredClone(decoded);
    const blocks = await readEe(decoded);
    expect(decoded).toEqual(before);
    const solution = (text: string) => ({ type: "question", content: [{ type: "questionStem" },
      { type: "questionAnswer", attrs: { origin: "ai" }, content: [{ content: [{ text }] }] }, { type: "questionAnalysis" }] });
    expect(blocks).toMatchObject([{ ...solution("正确结果"), attrs: { note: "课堂提示" } },
      { type: "questionGroup", content: [{ type: "questionMaterial" },
        { type: "subQuestionList", content: [solution("第一小问答案"), solution("第二小问答案")] }] }]);
    doc.content.content = blocks;
    const converted = await readChalkLeeArchive(await createChalkLeeArchive(doc, []));
    const student = Buffer.from(await createChalkLeeWsd(converted, { version: "student" }, noImage));
    for (const text of ["正确结果", "推导过程", "课堂提示", "第一小问答案", "第二小问答案", "参考答案"])
      expect(student.includes(Buffer.from(text, "utf16le"))).toBe(false);
    for (const text of ["请计算结果", "共同材料", "求和", "求差"])
      expect(student.includes(Buffer.from(text, "utf16le"))).toBe(true);
  });

  it("retains editable fields and hanging indents through rule conversion and removes embedded answers on student export", async () => {
    const bytes = writeWsd({
      width: 595, height: 842, margins: { left: 36, top: 36, right: 36, bottom: 36 },
      columns: 1, gap: 0, size: 12, chinese: "宋体", latin: "Times New Roman"
    }, [
      { indentLeftPt: 36, firstLineIndentChars: -2, tabStops: [{ positionPt: 144, align: "right" }], parts: [
        { text: "观察结果为", background: "#ffee88" }, { template: 0x10, mode: 60, slots: [[{ text: "负数" }]] },
        { text: "，理由为" }, { template: 0x10, mode: 40, slots: [[]] }, { text: "。" }
      ] },
      { role: 8, number: 1, parts: [{ text: "计算得" }, { template: 0x10, mode: 50, slots: [
        [{ template: 0x11, mode: 0, slots: [[{ text: "123" }], [{ text: "456" }]] }]
      ] }, { text: "，符号为" }, { template: 0x10, mode: 30, slots: [[{ text: "正号" }]] }, { text: "。" }] }
    ]);
    const blocks = await readEe(parseWsd(bytes).sections[0].blocks);
    expect(blocks[0]).toMatchObject({
      attrs: { firstLineIndentChars: -2, firstLineIndentPt: -24, indentLeftPt: expect.closeTo(36, 0),
        tabStops: [{ positionPt: 144, align: "right" }] },
      content: [{ text: "观察结果为", marks: [{ type: "textStyle", attrs: { backgroundColor: "#ffee88" } }] },
        { type: "blank", attrs: { widthPt: 72, answer: "负数" } }, { text: "，理由为" },
        { type: "blank", attrs: { widthPt: 48 } }, { text: "。" }]
    });
    expect(blocks[1]).toMatchObject({ type: "question", content: [{ type: "questionStem" },
      { type: "questionAnswer", content: [{ content: [{ type: "mathInline", attrs: { latex: "\\frac{123}{456}" } }] },
        { content: [{ text: "正号" }] }] }] });
    const doc = createEmptyChalkLeeDocument("填空");
    doc.content.content = blocks;
    const archive = await readChalkLeeArchive(await createChalkLeeArchive(doc, []));
    for (const version of ["student", "teacher"] as const) {
      const out = Buffer.from(await createChalkLeeWsd(archive, { version }, noImage));
      for (const value of ["负数", "正号", "123", "456"])
        expect(out.includes(Buffer.from(value, "utf16le"))).toBe(version === "teacher");
      expect(out.includes(Buffer.from("观察结果为", "utf16le"))).toBe(true);
    }
  });

  it("keeps the contrasting background of a repeated header and the ruling on a three-line table", async () => {
    const doc = createEmptyChalkLeeDocument("统计");
    const styles = [{ look: "header" as const, color: "#244f85", filled: true },
      { look: "threeLine" as const, color: "#2f396d", lineWidthPt: 1 }];
    doc.content.content = styles.map((style, i) => ({
      type: "table", attrs: { id: "t" + i, widthPt: 240, style },
      content: [["项目", "得分"], ["甲班", "82"], ["乙班", "90"]].map((values, y) => ({
        type: "tableRow", attrs: { id: "r" + i + y, repeatAsHeader: !y },
        content: values.map((text, x) => ({ type: "tableCell", attrs: { id: "c" + i + y + x },
          content: [{ type: "paragraph", attrs: { id: "p" + i + y + x }, content: [{ type: "text", text }] }] }))
      }))
    }));
    const archive = await readChalkLeeArchive(await createChalkLeeArchive(doc, []));
    const bytes = await createChalkLeeWsd(archive, {}, noImage);
    const tables = (await readEe(parseWsd(bytes).sections[0].blocks)).filter(b => b.type === "table");
    expect(tables[0].attrs.style).toMatchObject({ header: "row", headerFill: "#244f85" });
    const header = tables[0].content[0];
    expect(header.attrs.repeatAsHeader).toBe(true);
    expect(header.content[0].content[0]).toMatchObject({ content: [{ text: "项目", marks: expect.arrayContaining([
      { type: "textStyle", attrs: expect.objectContaining({ color: "#ffffff" }) }
    ]) }] });
    expect(tables[1].attrs.style).toMatchObject({ look: "threeLine", color: "#2f396d", lineWidthPt: expect.closeTo(1, 1) });
  });

  it("preserves a grid between two paragraphs of a cell, including its spans and column proportions", async () => {
    const inner: WordBlock = { kind: "table", id: "details", width: 400, widths: [100, 300], headerRows: 0, rows: [
      [{ span: 1, merge: "start", blocks: [row("合并")] }, { span: 1, blocks: [row("上")] }],
      [{ span: 1, merge: "continue", blocks: [] }, { span: 1, blocks: [row("下")] }],
      [{ span: 2, blocks: [row("合计")] }]
    ] };
    const [table] = await readEe([{ kind: "table", id: "outer", width: 360, widths: [200, 160], headerRows: 0,
      rows: [[{ span: 1, blocks: [row("表前"), inner, row("表后")] }, { span: 1, blocks: [row("说明")] }]] }]);
    if (table?.type !== "table") throw new Error("Expected a table");
    const cell = (text: string) => ({ content: [{ type: "paragraph", content: [{ text }] }] });
    expect(table.content[0].content[0].content).toMatchObject([
      { type: "paragraph", content: [{ text: "表前" }] },
      { type: "table", attrs: { widthPt: 150, columnWidthsPt: [37.5, 112.5] }, content: [
        { content: [{ ...cell("合并"), attrs: { rowspan: 2 } }, cell("上")] },
        { content: [cell("下")] },
        { content: [{ ...cell("合计"), attrs: { colspan: 2 } }] }
      ] },
      { type: "paragraph", content: [{ text: "表后" }] }
    ]);
  });

  it.each([
    ["练习", "1", "2", "B", 2], ["另一套练习", "1", "2", "B", 3], ["练习", "3", "4", "B", 3],
    ["练习", "1", "2", "统计", 3]
  ] as const)("separates a response grid in %s with columns %s, %s and value %s", async (title, first, second, value, count) => {
    const heading = (name: string, heading: number) => ({ ...row(name, ""), heading });
    const rows = [["编号", first, second], ["填写", "", value]].map(cells => cells.map(s => ({ span: 1, blocks: [row(s)] })));
    const repeated = row("填写结果。", "ee-question", "3．");
    const content = await readEe([
      heading("练习", 1), row("甲题。", "ee-question", "1．"), row("乙题。", "ee-question", "2．")
    ], [
      heading(title, 1), heading("随卷记录", 6),
      { kind: "table", id: "grid", widths: [], rows, headerRows: 0 }, repeated
    ]);
    expect(content.filter(n => n.type === "question")).toHaveLength(count);
    expect(content.some(n => n.type === "table" || n.type === "box" && n.content?.some(b => b.type === "table"))).toBe(true);
    expect(content.map(importText).join("")).toContain("填写结果");
    expect(repeated.styleId).toBe("ee-question");
  });

  it("keeps repeated named examples with choices and a following task in their own sections", async () => {
    const section = (title: string, letter: string) => [
      { ...row(title, ""), heading: 3 },
      row("（1）选出正确的项。", "ee-question", "例题1."),
      row("A．上升　B．下降　C．不变", "ee-continuation"),
      row("（2）说明理由。", "ee-continuation"),
      row("答案：" + letter, "ee-answer")
    ];
    const content = await readEe([...section("甲组", "A"), ...section("乙组", "B")]);
    const questions = content.filter(n => n.type === "question" || n.type === "questionGroup");
    expect(questions).toHaveLength(2);
    for (const [i, question] of questions.entries()) {
      expect(importText(question)).toContain("选出正确的项。");
      expect(importText(question)).toContain("不变");
      expect(importText(question)).toContain("说明理由。");
      expect(importText(question.content.find(n => n.type === "questionAnswer")!).trim()).toBe(i ? "B" : "A");
    }
  });

  it("leaves a bare exercise marker on a template and keeps a single real numbered prompt", async () => {
    const content = await readEe([
      { ...row("第一章", ""), heading: 2 }, row("", "ee-question", "1．"),
      { ...row("第二章", ""), heading: 2 }, row("求三角形的面积。", "ee-question", "1．")
    ]);
    expect(content.map(n => n.type)).toEqual(["heading", "paragraph", "heading", "question"]);
    expect(importText(content[1]).trim()).toBe("1．");
    expect(importText(content[3])).toContain("求三角形的面积");
  });

  it("assigns identical choice lists to their numbered parts and keeps a typed exercise separate", async () => {
    const options = () => row("A．增加　B．减少　C．不变", "ee-continuation");
    const content = await readEe([
      row("（1）第一次如何变化？", "ee-question", "例题1."), options(),
      row("（2）第二次如何变化？", "ee-continuation"), options(),
      row("（3）说明原因。", "ee-continuation"),
      row("练1.第三次如何变化？", "ee-continuation"), options()
    ]);
    expect(content.map(n => n.type)).toEqual(["questionGroup", "question"]);
    const group = content[0];
    if (group.type !== "questionGroup") throw new Error("expected a group of three parts");
    const parts = group.content.find(n => n.type === "subQuestionList")!.content;
    expect(parts).toHaveLength(3);
    expect(parts.map(n => importText(n).includes("减少"))).toEqual([true, true, false]);
    expect(importText(content[1])).toContain("第三次");
    expect(importText(content[1])).toContain("不变");
  });

  it("keeps lesson explanations separate from the numbered exercises but groups shared passages", async () => {
    const section = (title: string, number: number) => [
      { ...row(title, ""), heading: 4 },
      row("小车从起点沿直线向东运动，经过一段时间后回到出发点，整个过程中速度的方向发生了改变。"),
      row("求小车的位移。", "ee-question", `${number}．`),
      row("求小车的平均速度。", "ee-question", `${number + 1}．`)
    ];
    const content = await readEe([
      ...section("误区一、位移的方向", 1), ...section("易错点２、混淆速度和速率", 3),
      ...section("一、小车运动", 5), ...section("二、往返行程", 7)
    ]);
    expect(content.filter(block => block.type === "question" || block.type === "questionGroup")
      .map(block => block.type === "question" && block.attrs.number.mode === "fixed" ? block.attrs.number.label : block.type))
      .toEqual(["1", "2", "3", "4", "questionGroup", "questionGroup"]);
    for (const index of [1, 5]) expect(JSON.stringify(content[index])).toContain("小车从起点");
  });

  it("keeps the whole explanation after a label inside a native answer run", async () => {
    const content = await readEe([
      row("这组数据的中位数是几？", "ee-question", "1．"), row("三", "ee-answer", "【答案】"),
      row("【分析】先排序。", "ee-answer"), row("【详解】从小到大排列各数。", "ee-analysis"),
      row("取中间的数。", "ee-answer"),
      row("这组数据一共有几个数？", "ee-question", "2．"), row("五", "ee-answer", "【答案】")
    ]);
    const [first, second] = content;
    if (first.type !== "question" || second.type !== "question") throw new Error("missing questions");
    expect(importText(first.content.find(n => n.type === "questionAnswer")!).trim()).toBe("三");
    expect(importText(first.content.find(n => n.type === "questionAnalysis")!)).toMatch(/先排序.*从小到大.*取中间/s);
    expect(importText(second.content.find(n => n.type === "questionAnswer")!).trim()).toBe("五");
    expect(second.content.some(n => n.type === "questionAnalysis")).toBe(false);
  });

  it("keeps interleaved answers and explanations inside their individual parts", async () => {
    const content = await readEe([
      row("甲、乙两车同时出发。", "ee-question", "7．"), row("两地相距六十千米。", "ee-continuation"),
      { kind: "table", id: "data", exerciseRole: "ee-continuation", widths: [], headerRows: 0,
        rows: [[{ span: 1, blocks: [row("速度和时间")] }]] },
      row("（1）求甲车的路程。", "ee-continuation"), row("二十千米。", "ee-answer", "【答案】"),
      row("速度乘时间。", "ee-analysis", "【解析】"), row("(2)求乙车的路程。", "ee-continuation"),
      row("总路程减去甲车路程。", "ee-analysis", "【解析】"),
      row("求两车的平均速度。", "ee-question", "8．"), row("另求两车的速度和。", "ee-continuation")
    ]);
    expect(content.map(b => b.type)).toEqual(["questionGroup", "question"]);
    const group = content[0];
    if (group.type !== "questionGroup") throw new Error("missing parts");
    expect(group.attrs.number).toMatchObject({ label: "7" });
    expect(importText(group.content[0])).toContain("两地相距六十千米");
    expect(importText(group.content[0])).toContain("速度和时间");
    const parts = group.content.find(n => n.type === "subQuestionList")!.content;
    expect(parts).toHaveLength(2);
    expect(parts[0].content.map(n => n.type)).toEqual(["questionStem", "questionAnswer", "questionAnalysis"]);
    expect(importText(parts[0])).toMatch(/甲车的路程.*二十千米.*速度乘时间/s);
    expect(parts[1].content.map(n => n.type)).toEqual(["questionStem", "questionAnalysis"]);
    expect(importText(parts[1])).toContain("总路程减去甲车路程");
    expect(importText(content[1])).not.toContain("总路程");
  });

  it("keeps ambiguous and embedded EE choices in their numbered question with its solution", async () => {
    const content = await readEe([
      row("A、B 表示两个数，求它们的和。", "ee-question", "1．"), row("先相加。", "ee-analysis", "【解析】"),
      row("选出偶数。", "ee-question", "2．"), row("A．4 B．5 C．7 D．9", "ee-continuation"),
      row("说明你的理由。", "ee-continuation"), row("能被二整除。", "ee-analysis", "【解析】"),
      row("选择最小值。", "ee-question", "3．"), row("A.8  B15 C20 D30", "ee-continuation"), row("八。", "ee-answer", "【答案】")
    ]);
    expect(content.map(n => n.type)).toEqual(["question", "question", "question"]);
    expect(content.map(n => importText(n).replace(/\s/g, ""))).toEqual([
      "A、B表示两个数，求它们的和。先相加。", "选出偶数。A．4B．5C．7D．9说明你的理由。能被二整除。", "选择最小值。A.8B15C20D30八。"
    ]);
    expect(content.map(n => n.type === "question" && n.content.at(-1)?.type)).toEqual(["questionAnalysis", "questionAnalysis", "questionAnswer"]);
  });

  it("keeps named EE stages and first-line parts with the matching worked lines, including column order", async () => {
    const content = await readEe([
      row("【初探】作中线。", "ee-question", "1．"), row("连接中点。", "ee-analysis", "【解析】"),
      row("【迁移】求长度。", "ee-continuation"), row("再作垂线。", "ee-analysis", "【解析】"),
      row("(1)求甲。", "ee-question", "2．"), row("甲解。", "ee-analysis", "【解析】"),
      row("(3)求丙。", "ee-continuation"), row("丙解。", "ee-analysis", "【解析】"),
      row("(2)求乙。", "ee-continuation"), row("1.分情况。", "ee-analysis", "【解析】"),
      row("2.合并。", "ee-analysis"), row("(4)求丁。", "ee-continuation"), row("丁解。", "ee-analysis", "【解析】")
    ]);
    const parts = content.map(group => group.type === "questionGroup" &&
      group.content.find(region => region.type === "subQuestionList")!.content.map(q => importText(q).replace(/\s/g, "")));
    expect(parts).toEqual([["【初探】作中线。连接中点。", "【迁移】求长度。再作垂线。"],
      ["求甲。甲解。", "求丙。丙解。", "求乙。1.分情况。2.合并。", "求丁。丁解。"]]);
  });

  it("keeps the choices in each formula-numbered EE part and a shared answer on the group", async () => {
    const part = (n: number): WordParagraph => ({
      ...row("", n === 1 ? "ee-question" : "ee-continuation", n === 1 ? "3．" : undefined),
      inlines: [{ kind: "math", mathml: "", latex: `\\left(${n}\\right)` }, { kind: "text", text: "选出偶数。", style: {} }]
    });
    const content = await readEe([
      part(1), row("A．4 B．5 C．7 D．9", "ee-continuation"),
      part(2), row("A．1 B．2 C．3 D．5", "ee-continuation"), row("甲乙", "ee-answer", "【答案】")
    ]);
    expect(content).toHaveLength(1);
    const group = content[0];
    if (group.type !== "questionGroup") throw new Error("missing group");
    expect(group.attrs.number).toMatchObject({ label: "3" });
    expect(group.content.map(n => n.type)).toEqual(["questionMaterial", "subQuestionList", "questionAnswer"]);
    const parts = group.content.find(region => region.type === "subQuestionList")!.content;
    expect(parts.map(q => q.content.find(n => n.type === "optionGroup")?.content.length)).toEqual([4, 4]);
    expect(parts.map(q => JSON.stringify(q.content))).toEqual([expect.stringContaining("(1"), expect.stringContaining("(2")]);
    expect(importText(group.content.at(-1)!)).toContain("甲乙");
  });

  it("recovers a solved typed prompt between a worked question and the next automatic EE number", async () => {
    const content = await readEe([
      row("试求原价。", "ee-question", "9．"), row("除以折扣。", "ee-analysis", "【解析】"),
      row("1．试求运费。", "ee-continuation"), row("分段计费。", "ee-analysis", "【解析】"),
      row("试求总价。", "ee-question", "2．"), row("合计。", "ee-analysis", "【解析】")
    ]);
    expect(content.map(q => q.type === "question" && q.attrs.number)).toMatchObject([{ label: "9" }, { label: "1" }, { label: "2" }]);
    expect(content.map(q => importText(q).replace(/\s/g, ""))).toEqual(["试求原价。除以折扣。", "试求运费。分段计费。", "试求总价。合计。"]);
  });

  it("keeps a solution with its exercise when a blank continuation follows", async () => {
    const content = await readEe([
      row("求速度。", "ee-question", "1．"), row("路程和时间如下。", "ee-continuation"),
      row(" ", "ee-continuation"),
      row("求时间。", "ee-question", "2．"), row("速度和路程如下。", "ee-continuation"),
      row("两小时。", "ee-answer", "【答案】"), row("　", "ee-answer"),
      row("路程除以速度。", "ee-analysis", "【解析】"), row("", "ee-continuation")
    ]);
    const questions = content.filter(node => node.type === "question");
    expect(questions.map(q => q.attrs.number)).toMatchObject([{ label: "1" }, { label: "2" }]);
    expect(questions[1].content.map(n => [n.type, importText(n).replace(/\s/g, "")])).toEqual([
      ["questionStem", "求时间。速度和路程如下。"], ["questionAnswer", "两小时。"], ["questionAnalysis", "路程除以速度。"]
    ]);
  });

  it("keeps notes and restarts actual exercises with the same numbers under one heading", async () => {
    const content = await readEe([
      { ...row("知识要点", ""), heading: 3 },
      row("速度的定义", "ee-question", "1．"), row("路程与时间的比值。", "ee-continuation"),
      row("时间的求法", "ee-question", "2．"), row("路程除以速度。", "ee-continuation"),
      row("已知路程，求速度。", "ee-question", "1．"), row("甲", "ee-answer", "【答案】"),
      row("先换单位。", "ee-analysis", "【解析】"),
      row("计算时间。", "ee-question", "2．"), row("乙", "ee-answer", "【答案】")
    ]);
    const questions = content.filter(node => node.type === "question");
    expect(questions.map(q => q.attrs.number)).toMatchObject([{ label: "1" }, { label: "2" }]);
    expect(questions.map(q => importText(q).replace(/\s/g, ""))).toEqual(["已知路程，求速度。甲先换单位。", "计算时间。乙"]);
    expect(content.filter(n => n.type === "paragraph" || n.type === "box").map(importText).join("")).toContain("时间的求法");
  });

  it("pairs complete scored runs within a paper and leaves incomplete or mismatched keys in order", async () => {
    const paper = (name: string) => [
      { ...row(name, ""), heading: 3 }, row("3. (本小题满分 4 分)"), row(name + "甲题"),
      row("4．（5 分）" + name + "乙题"), row("参考答案："),
      row("3."), row("解：" + name + "甲解"), row("4．(1)证明：" + name + "乙解")
    ];
    const content = await readEe([...paper("上卷"), ...paper("下卷"), ...paper("附卷").slice(0, -1), row("5．解：题号有误")]);
    const questions = content.filter(node => node.type === "question");
    expect(questions.map(q => q.attrs.number)).toMatchObject([{ label: "3" }, { label: "4" }, { label: "3" }, { label: "4" }]);
    for (const [i, name] of ["上卷甲", "上卷乙", "下卷甲", "下卷乙"].entries()) {
      const q = questions[i];
      expect(importText(q)).toContain(name + "题");
      expect(importText(q.content.find(n => n.type === "questionAnalysis")!)).toContain(name + "解");
    }
    expect(content.filter(n => n.type === "paragraph").map(n => importText(n)).join("")).toMatch(/附卷甲题.*附卷乙题.*附卷甲解.*题号有误/);
  });

  it("keeps an EE frame round explanations as a block of knowledge in its colours, headings and framed titles outside", async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-ee-")));
    const signal = new AbortController().signal;
    const sourcePath = path.join(root, "讲义.wsd"), bytes = new TextEncoder().encode("WSTUDIO7");
    await writeFile(sourcePath, bytes);
    const box = { color: "#69a1d9", fill: "#cddff2", width: .94, dash: 0, rounded: true, withIndent: true };
    const line = (text: string, frame?: number): WordParagraph => ({ ...paragraph(""), styleId: "ee-prose", inlines: [{ kind: "text", text, style: {} }],
      print: { blankLines: 0, role: frame ? 61 : 0, ...(frame ? { frame, box } : {}) } });
    const blocks: WordBlock[] = [{ ...line("三角形的性质"), styleId: undefined, heading: 1 }, line("考点一", 2), line("1. 三角形的内角和为 180°.", 1), line("2. 外角等于不相邻的两个内角的和.", 1), line("下面看例题.")];
    const prepared = await prepareStructuredImport({ sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"), page: importAppearance().page, units: [], warnings: [], splitRules: compileMarkerRules(defaultMarkerRules()) },
      { format: "wsd", sections: [{ blocks, page: defaultPage(), header: [], footer: [] }], assets: [], warnings: [] }, signal, async () => null);
    const result = await importDocumentByRules(root, prepared, signal, () => undefined);
    const { document } = await readChalkLeeArchive(await readFile(result.file.path));
    const nodes = document.content.content as any[];
    expect(nodes.map(node => node.type === "box" ? [node.attrs.kind, node.attrs.label, node.content.length] : node.type)).toEqual(["heading", "paragraph", ["知识要点", "", 2], "paragraph"]);
    expect(document.appearance.boxStyles?.[nodes[2].attrs.styleRef]).toMatchObject({ border: { color: "#69a1d9" }, backgroundColor: "#cddff2", borderRadiusPt: 6 });
  });

  it("keeps numbered notes outside exercises and attaches the analysis to its example", async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-ee-")));
    const sourcePath = path.join(root, "讲义.wsd"), bytes = new TextEncoder().encode("WSTUDIO7");
    await writeFile(sourcePath, bytes);
    const signal = new AbortController().signal;
    const line = (id: string, text: string, styleId?: string, marker?: string) => ({
      ...paragraph(id), styleId, marker, inlines: [{ kind: "text" as const, text, style: {} }]
    });
    const blocks = [{ ...line("a", "1．等式的性质", "ee-prose"), bookmarks: ["加法", "性质一"] },
      line("b", "计算和。", undefined, "例1"), line("c", "先相加。", undefined, "【解析】")];
    const input = await prepareStructuredImport({ sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"), page: importAppearance().page, units: [], warnings: [], splitRules: compileMarkerRules(defaultMarkerRules()) },
      { format: "wsd", sections: [{ blocks, page: defaultPage(), header: [], footer: [] }], assets: [], warnings: [] }, signal, async () => null);
    const result = await importDocumentByRules(root, input, signal, () => {});
    const { document } = await readChalkLeeArchive(new Uint8Array(await readFile(result.file.path)));
    expect(document.provenance?.sources[0].type).toBe("wsd");
    const content = document.content.content;
    expect(content.map(node => node.type)).toEqual(["paragraph", "question"]);
    expect(importText(content[0])).toContain("1．等式的性质");
    expect(importText(content[0])).not.toContain("性质一");
    expect(document.provenance?.anchors?.filter(a => a.nodeId === content[0].attrs.id).map(a => a.locator))
      .toEqual([{ kind: "wsd", note: "书签 加法" }, { kind: "wsd", note: "书签 性质一" }]);
    expect(content[1]).toMatchObject({ content: expect.arrayContaining([expect.objectContaining({ type: "questionAnalysis" })]) });
    expect(importText(content[1])).toContain("先相加");
  });

  it("keeps answers local to each paper when the printed numbering restarts, and saves column proportions", async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-ee-")));
    const sourcePath = path.join(root, "试卷合集.wsd"), bytes = new TextEncoder().encode("WSTUDIO7");
    await writeFile(sourcePath, bytes);
    const signal = new AbortController().signal;
    const line = (id: string, text: string, styleId?: string, marker?: string) => ({
      ...paragraph(id), styleId, marker, inlines: [{ kind: "text" as const, text, style: {} }]
    });
    const cell = (id: string) => ({ span: 1, blocks: [line(id, id)] });
    const blocks = [
      { ...line("one", "第一次考试"), heading: 2 }, line("q1", "甲题", "ee-question", "1．"),
      line("a1", "甲解", "ee-answer", "【答案】"),
      { ...line("two", "第二次考试"), heading: 2 }, line("q2", "乙题", "ee-question", "1．"),
      line("a2", "乙解", "ee-answer", "【答案】"), line("end", "附表", "ee-prose"),
      { kind: "table" as const, id: "grid", width: 288, widths: [96, 192], rows: [[cell("小"), cell("大")]],
        headerRows: 0, rowProperties: [{ height: 48 }] }
    ];
    const input = await prepareStructuredImport({ sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"),
      page: importAppearance().page, units: [], warnings: [], splitRules: compileMarkerRules(defaultMarkerRules()) },
      { format: "wsd", sections: [{ blocks, page: defaultPage(), header: [], footer: [] }], assets: [], warnings: [] }, signal, async () => null);
    const result = await importDocumentByRules(root, input, signal, () => {});
    const { document } = await readChalkLeeArchive(await readFile(result.file.path));
    const content = document.content.content, questions = content.filter(block => block.type === "question");
    expect(questions.map(block => block.attrs.number)).toMatchObject([{ label: "1" }, { label: "1" }]);
    expect(questions.map(block => importText(block).replace(/\s/g, ""))).toEqual(["甲题甲解", "乙题乙解"]);
    expect(content.at(-1)).toMatchObject({ type: "table", attrs: { widthPt: 216, columnWidthsPt: [72, 144] },
      content: [{ attrs: { heightPt: 36 } }] });
  });

  it("retains master page breaks and saves beside an existing file without overwriting it", async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-pages-")));
    const bytes = new TextEncoder().encode("WSTUDIO7");
    const sourcePath = path.join(root, "练习.WSD"), existing = path.join(root, "练习.chalklee");
    await writeFile(sourcePath, bytes);
    await writeFile(existing, "keep");
    const blocks = [0, 1].map(index => ({
      ...paragraph("page-" + index), styleId: "ee-page", pageBreakBefore: index > 0,
      inlines: [{ kind: "image" as const, asset: index, width: 180, height: 90, alt: "EE 图形页" }]
    }));
    const signal = new AbortController().signal;
    const asset = { mime: "image/png", bytes: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") };
    const input = await prepareStructuredImport({ sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"),
      page: importAppearance().page, units: [], warnings: [], splitRules: compileMarkerRules(defaultMarkerRules()) },
      { format: "wsd", sections: [{ blocks, page: defaultPage(), header: [], footer: [] }], assets: [asset, asset], warnings: [] },
      signal, async image => ({ dataUrl: "data:image/png;base64," + Buffer.from(image.bytes).toString("base64"), widthPt: 135, heightPt: 67.5 }));
    const result = await importDocumentByRules(root, input, signal, () => {});
    const { document } = await readChalkLeeArchive(await readFile(result.file.path));
    expect(document.content.content.map(node => node.type)).toEqual(["paragraph", "pageBreak", "paragraph"]);
    expect(await readFile(existing, "utf8")).toBe("keep");
    expect(await readFile(sourcePath, "utf8")).toBe("WSTUDIO7");
  });

  it("keeps both sets of choices in a multi-part exercise and its separate answer table intact", async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-ee-table-")));
    const sourcePath = path.join(root, "练习.wsd"), bytes = new TextEncoder().encode("WSTUDIO7");
    await writeFile(sourcePath, bytes);
    const signal = new AbortController().signal;
    const line = (id: string, text: string, styleId?: string, marker?: string) => ({
      ...paragraph(id), styleId, marker, inlines: [{ kind: "text" as const, text, style: {} }]
    });
    const rows = [["题号", "1", "2", "3"], ["答案", "A", "B", "C"]].map((row, r) =>
      row.map((text, c) => ({ span: 1, blocks: [line("c-" + r + "-" + c, text)] })));
    const blocks = [
      line("a", "分别选择。", "ee-question", "1．"),
      line("b", "A．甲　B．乙", "ee-continuation"),
      line("c", "再次选择。", "ee-continuation"),
      line("d", "A．丙　B．丁", "ee-continuation"),
      line("e", "答案", "ee-prose"),
      { kind: "table" as const, id: "key", rows, widths: [], headerRows: 0, preserveAsTable: true }
    ];
    const input = await prepareStructuredImport({ sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"),
      page: importAppearance().page, units: [], warnings: [], splitRules: compileMarkerRules(defaultMarkerRules()) },
      { format: "wsd", sections: [{ blocks, page: defaultPage(), header: [], footer: [] }], assets: [], warnings: [] },
      signal, async () => null);
    const result = await importDocumentByRules(root, input, signal, () => {});
    const { document } = await readChalkLeeArchive(await readFile(result.file.path));
    const content = document.content.content;
    expect(content.map(node => node.type)).toEqual(["question", "paragraph", "table"]);
    expect(importText(content[0])).toMatch(/甲.*乙.*再次选择.*丙.*丁/s);
    expect(importText(content[2])).toMatch(/1.*2.*3.*A.*B.*C/s);
  });

  it("keeps the two values of a fill-in together and a later section label outside its analysis", async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-answers-")));
    const sourcePath = path.join(root, "原稿.wsd"), bytes = new TextEncoder().encode("WSTUDIO7");
    await writeFile(sourcePath, bytes);
    const signal = new AbortController().signal;
    const line = (id: string, styleId: string, text: string, marker?: string) => ({
      ...paragraph(id), styleId, marker, inlines: [{ kind: "text" as const, text, style: {} }]
    });
    const blocks = [
      line("a", "ee-question", "两处应填______和______。", "9．"),
      line("b", "ee-answer", "     2     [1,3]", "【答案】"),
      line("c", "ee-analysis", "分别代入计算。", "【解析】"),
      line("d", "ee-prose", "课后练习")
    ];
    const input = await prepareStructuredImport({ sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"),
      page: importAppearance().page, units: [], warnings: [], splitRules: compileMarkerRules(defaultMarkerRules()) },
      { format: "wsd", sections: [{ blocks, page: defaultPage(), header: [], footer: [] }], assets: [], warnings: [] },
      signal, async () => null);
    const result = await importDocumentByRules(root, input, signal, () => {});
    const { document } = await readChalkLeeArchive(await readFile(result.file.path));
    const content = document.content.content;
    expect(content.map(node => node.type)).toEqual(["question", "paragraph"]);
    expect(content[0]).toMatchObject({ content: [
      { type: "questionStem" }, { type: "questionAnswer" }, { type: "questionAnalysis" }
    ] });
    expect(importText(content[0])).toMatch(/2.*1,3/);
    expect(importText(content[1])).toBe("课后练习");
  });
});

describe("a line the teacher calls a heading", () => {
  it("opens a section instead of staying text, without becoming a question", async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-heading-")));
    const text = "# 练习\n\n模块二 提高题\n\n1．第一题\n\nA. 甲\n\nB. 乙\n\n2．第二题\n\nA. 丙\n\nB. 丁\n";
    const bytes = new TextEncoder().encode(text), sourcePath = path.join(root, "练习.md");
    await writeFile(sourcePath, bytes);
    const splitRules = compileMarkerRules({ version: 1, rules: [markerRuleFromExample("heading", "模块二 提高题")!] });
    const signal = new AbortController().signal;
    const input = await prepareStructuredImport({ sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"), page: importAppearance().page, units: [], warnings: [], splitRules },
      parseMarkdownDocument(bytes.buffer as ArrayBuffer, signal), signal, async () => null);
    const result = await importDocumentByRules(root, input, signal, () => {});
    const { document } = await readChalkLeeArchive(new Uint8Array(await readFile(result.file.path)));
    const blocks = document.content.content as any[];
    // The title, the marked heading, and the two questions as printed: the heading stayed a section.
    expect(blocks.map(block => block.type)).toEqual(["heading", "heading", "question", "question"]);
    expect((blocks[1].content?.map((node: any) => node.text ?? "").join("") || importText(blocks[1]))).toContain("模块二 提高题");
    expect(blocks.slice(2).map(block => block.attrs.number)).toEqual([{ mode: "fixed", label: "1" }, { mode: "fixed", label: "2" }]);
  });
});

describe("a question whose choices begin again", () => {
  it("is read as two questions instead of being lost over the number it could not read", async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-second-")));
    const blank = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const line = (id: string, words: string) => ({ type: "paragraph", attrs: { id }, content: [{ type: "text", text: words }] });
    const blocks = [
      line("p1_1", "1. 下列正确的是（  ）"), line("p1_a", "A．一"), line("p1_b", "B．二"),
      // The number of the next question was printed in a form the reading cannot see; its choices begin again at A.
      line("p1_head", "（2）求这个函数的解析式"), line("p1_c", "A．三"), line("p1_d", "B．四"),
      line("p1_3", "3. 第三题（  ）"), line("p1_e", "A．五"), line("p1_f", "B．六")
    ];
    const sourcePath = path.join(root, "卷.pdf"), bytes = new Uint8Array([37, 80, 68, 70]);
    await writeFile(sourcePath, bytes);
    const signal = new AbortController().signal;
    const unit = { id: "page_1", label: "第 1 页", page: 1, blocks: [], images: [{ id: "page_1", dataUrl: blank, widthPt: 595, heightPt: 842 }],
      pdfText: { candidate: false, reason: "", blocks: [], lines: [], omittedMargins: [], local: { reason: "", blocks,
        lines: blocks.map((block, at) => ({ ref: block.attrs.id, text: block.content[0].text, box: [80, 100 + at * 40, 800, 30] })), regions: [] } } };
    const input = { sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"), page: importAppearance().page, warnings: [],
      splitRules: compileMarkerRules({ version: 1, rules: [] }), units: [unit] };
    const result = await importDocumentByRules(root, input as any, signal, () => {});
    const { document } = await readChalkLeeArchive(new Uint8Array(await readFile(result.file.path)));
    const questions = (document.content.content as any[]).filter(block => block.type === "question");
    expect(questions.map(question => question.attrs.number)).toEqual([{ mode: "fixed", label: "1" }, { mode: "none" }, { mode: "fixed", label: "3" }]);
    const letters = (question: any) => question.content.find((region: any) => region.type === "optionGroup")?.content.map((option: any) => option.attrs.label);
    expect(questions.map(letters)).toEqual([["A", "B"], ["A", "B"], ["A", "B"]]);
    // The line above the second run is the new question's stem, not the tail of the one before it.
    expect(importText(questions[0].content[0])).not.toContain("（2）");
    expect(importText(questions[1].content[0])).toContain("（2）求这个函数的解析式");
  });

  it("leaves a stem whose words broke at a letter for the teacher, rather than making its words choices", async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-second-")));
    const blank = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const line = (id: string, words: string) => ({ type: "paragraph", attrs: { id }, content: [{ type: "text", text: words }] });
    // A biology stem printed across lines at "A、a 和 B、b", and again in its first part.
    const blocks = [
      line("p2_1", "1. 某植物的花色由两对等位基因"), line("p2_a", "A、a 和"), line("p2_b", "B、b 控制，相关实验如下。"), line("p2_t", "实验一：甲×乙"),
      line("p2_head", "（1）据实验一分析，等位基因"), line("p2_c", "A、a 和"), line("p2_d", "B、b 的遗传符合自由组合定律"),
      line("p2_3", "3. 第三题（  ）"), line("p2_e", "A．五"), line("p2_f", "B．六")
    ];
    const sourcePath = path.join(root, "卷.pdf"), bytes = new Uint8Array([37, 80, 68, 70]);
    await writeFile(sourcePath, bytes);
    const signal = new AbortController().signal;
    const unit = { id: "page_1", label: "第 1 页", page: 1, blocks: [], images: [{ id: "page_1", dataUrl: blank, widthPt: 595, heightPt: 842 }],
      pdfText: { candidate: false, reason: "", blocks: [], lines: [], omittedMargins: [], local: { reason: "", blocks,
        lines: blocks.map((block, at) => ({ ref: block.attrs.id, text: block.content[0].text, box: [80, 100 + at * 40, 800, 30] })), regions: [] } } };
    const input = { sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"), page: importAppearance().page, warnings: [],
      splitRules: compileMarkerRules({ version: 1, rules: [] }), units: [unit] };
    const result = await importDocumentByRules(root, input as any, signal, () => {});
    const { document } = await readChalkLeeArchive(new Uint8Array(await readFile(result.file.path)));
    const questions = (document.content.content as any[]).filter(block => block.type === "question");
    expect(questions.map(question => question.attrs.number)).toEqual([{ mode: "fixed", label: "1" }, { mode: "fixed", label: "3" }]);
    expect(questions[0].content.map((region: any) => region.type)).toEqual(["questionStem"]);
    expect(importText(questions[0])).toContain("（1）据实验一分析，等位基因");
  });
});

describe("converting by rules", () => {
  it.each(["例", "挑战"])("keeps %s labels in a separate answer key out of the question count", async prefix => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-rules-")));
    const explanation = prefix + "1 的方法还可以用于下一道题。";
    const lines = ["# 练习", prefix + "1 求甲的值。", prefix + "2 求乙的值。", "## 参考答案", prefix + "1 100", "【解析】" + explanation, prefix + "2 200"];
    const bytes = new TextEncoder().encode(lines.join("\n\n")), sourcePath = path.join(root, "练习.md");
    await writeFile(sourcePath, bytes);
    const markers = defaultMarkerRules();
    if (prefix === "挑战") markers.rules.push(markerRuleFromExample("question", "挑战1")!);
    const signal = new AbortController().signal;
    const input = await prepareStructuredImport({ sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"), page: importAppearance().page, units: [], warnings: [], splitRules: compileMarkerRules(markers) },
      parseMarkdownDocument(bytes.buffer as ArrayBuffer, signal), signal, async () => null);
    const preview = previewRuleConversion(input);
    if (!("lines" in preview)) throw new Error("not read");
    const result = await importDocumentByRules(root, input, signal, () => {});
    const { document } = await readChalkLeeArchive(new Uint8Array(await readFile(result.file.path)));
    const blocks = document.content.content;
    expect(blocks.filter(block => block.type === "question")).toHaveLength(2);
    expect(blocks.filter(block => block.type === "paragraph").map(block => importText(block).trim())).toEqual([
      prefix + "1 答案（待关联）", "答案", "100", "解析", explanation, prefix + "2 答案（待关联）", "答案", "200"
    ]);
    expect(preview.questions).toBe(2);
    expect(preview.lines.map(line => line.kind)).toEqual(["heading", "question", "question", "heading", "answer", "analysis", "answer"]);
  });

  it("turns the teacher's markers into questions and saves the document beside the original, without a model", async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-rules-")));
    const text = "# 第一课\n\n例1．计算 3+5。\n\nA. 8\n\nB. 9\n\n【点拨】先算个位。\n\n例2．计算 7+8。\n\n【点拨】凑十。\n";
    const bytes = new TextEncoder().encode(text), sourcePath = path.join(root, "讲义.md");
    await writeFile(sourcePath, bytes);
    const splitRules = compileMarkerRules({ version: 1, rules: [markerRuleFromExample("question", "例1．")!, markerRuleFromExample("analysis", "【点拨】")!] });
    const signal = new AbortController().signal;
    const input = await prepareStructuredImport({ sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"), page: importAppearance().page, units: [], warnings: [], splitRules },
      parseMarkdownDocument(bytes.buffer as ArrayBuffer, signal), signal, async () => null);
    const result = await importDocumentByRules(root, input, signal, () => {});
    expect(path.dirname(result.file.path)).toBe(root);
    expect(result.record.conversion).toMatchObject({ strategy: "rules-v1", status: "converted", calls: [] });
    expect((await readdir(root)).sort()).toEqual([".chalklee", "讲义.chalklee", "讲义.md"]);
    const { document } = await readChalkLeeArchive(new Uint8Array(await readFile(result.file.path)));
    // The worked examples are of the 题类 例题, which numbers them 例1, 例2 as printed.
    expect(document.content.content.map(block => block.type)).toEqual(["heading", "question", "question"]);
    const questions = document.content.content.filter((block: any) => block.type === "question") as any[];
    expect(questions.map(question => [question.attrs.category, question.attrs.number])).toEqual([[2, { mode: "auto" }], [2, { mode: "auto" }]]);
    expect(questions[0].content.find((part: any) => part.type === "optionGroup").content).toHaveLength(2);
    expect(importText(questions[1].content.find((part: any) => part.type === "questionAnalysis"))).toContain("凑十");
  });

  it("writes a mathematics paper's plainly typed letters and expressions as formulas, keeping the first version as converted", async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-rules-")));
    const text = "例1．在矩形ABCD中，AE=AD=2，则AC的长是( )\n\nA. 2\n\nB. 4\n\n【点拨】点P以2cm/s的速度运动，故选B。\n";
    const bytes = new TextEncoder().encode(text), sourcePath = path.join(root, "八年级数学练习.md");
    await writeFile(sourcePath, bytes);
    const splitRules = compileMarkerRules({ version: 1, rules: [markerRuleFromExample("question", "例1．")!, markerRuleFromExample("analysis", "【点拨】")!] });
    const signal = new AbortController().signal;
    const input = await prepareStructuredImport({ sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"), page: importAppearance().page, units: [], warnings: [], splitRules },
      parseMarkdownDocument(bytes.buffer as ArrayBuffer, signal), signal, async () => null);
    const result = await importDocumentByRules(root, input, signal, () => {});
    expect(result.record.conversion?.plainMath).toBe(4);
    const reading = (block: any): string => block.type === "mathInline" ? `$${block.attrs.latex}$` : block.text ?? (block.content ?? []).map(reading).join("");
    const { document } = await readChalkLeeArchive(new Uint8Array(await readFile(result.file.path)));
    const question = document.content.content.find((block: any) => block.type === "question") as any;
    expect(reading(question.content[0])).toBe("在矩形$ABCD$中，$AE=AD=2$，则$AC$的长是(　　)");
    // Units and the letter naming a choice stay text.
    expect(reading(question.content.find((part: any) => part.type === "questionAnalysis"))).toBe("【点拨】点$P$以2cm/s的速度运动，故选B。");
    const history = path.join(root, ".chalklee", "history", document.id, "initial.chalklee");
    const initial = (await readChalkLeeArchive(new Uint8Array(await readFile(history)))).document;
    expect(reading((initial.content.content.find((block: any) => block.type === "question") as any).content[0])).toBe("在矩形ABCD中，AE=AD=2，则AC的长是(　　)");
  });

  it("reads a question whose number the rules miss as one without a number, and leaves an analysis by option alone", async () => {
    const convert = async (lines: string[]) => {
      root && await rm(root, { recursive: true, force: true });
      root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-rules-")));
      const bytes = new TextEncoder().encode(lines.join("\n\n") + "\n"), sourcePath = path.join(root, "练习.md");
      await writeFile(sourcePath, bytes);
      const signal = new AbortController().signal;
      const input = await prepareStructuredImport({ sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"), page: importAppearance().page, units: [], warnings: [],
        splitRules: compileMarkerRules({ version: 1, rules: [] }) }, parseMarkdownDocument(bytes.buffer as ArrayBuffer, signal), signal, async () => null);
      const { document } = await readChalkLeeArchive(new Uint8Array(await readFile((await importDocumentByRules(root, input, signal, () => {})).file.path)));
      return document.content.content.map((block: any) => block.type !== "question" ? block.type : [block.attrs.number.label ?? block.attrs.number.mode,
        ...block.content.map((part: any) => part.type === "optionGroup" ? part.content.map((option: any) => option.attrs.label).join("") : `${part.type}:${importText(part)}`)]);
    };
    // "（1）" is a subquestion's number in most papers, so no rule takes it; its options would pile into question 1.
    expect(await convert(["1. 甲题（  ）", "A．一", "B．二", "C．三", "D．四", "（1）乙题（  ）", "A．甲", "B．乙", "C．丙", "D．丁"]))
      .toEqual([["1", "questionStem:甲题（　　）", "ABCD"], ["none", "questionStem:（1）乙题（　　）", "ABCD"]]);
    // After an answer, the lines up to the next number were taken for that answer.
    expect(await convert(["1. 甲题（  ）", "A．一", "B．二", "【答案】A", "2：乙题（  ）", "A．甲", "B．乙", "【答案】B"]))
      .toEqual([["1", "questionStem:甲题（　　）", "AB", "questionAnswer:A"], ["none", "questionStem:2：乙题（　　）", "AB", "questionAnswer:B"]]);
    expect(await convert(["1. 甲题（  ）", "A．一 B．二 C．三 D．四", "（2）乙题（  ）", "A．甲 B．乙 C．丙 D．丁", "【答案】B"]))
      .toEqual([["1", "questionStem:甲题（　　）", "ABCD"], ["none", "questionStem:（2）乙题（　　）", "ABCD", "questionAnswer:B"]]);
    const [first] = await convert(["1. 下列函数中是一次函数的是（  ）", "A．y=x²", "B．y=2x+1", "【答案】B", "【解析】本题考查一次函数。", "逐项分析如下：", "A．不是；", "B．是。", "2. 乙题（  ）", "A．甲", "B．乙"]);
    expect(first.at(-1)).toBe("questionAnalysis:本题考查一次函数。 逐项分析如下： A．不是； B．是。");
  });

  it("takes options printed on one line for options, and leaves a line it cannot divide surely in the stem for the teacher", async () => {
    const convert = async (text: string) => {
      root && await rm(root, { recursive: true, force: true });
      root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-rules-")));
      const bytes = new TextEncoder().encode(text), sourcePath = path.join(root, "练习.md");
      await writeFile(sourcePath, bytes);
      const signal = new AbortController().signal;
      const input = await prepareStructuredImport({ sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"), page: importAppearance().page, units: [], warnings: [],
        splitRules: compileMarkerRules({ version: 1, rules: [] }) }, parseMarkdownDocument(bytes.buffer as ArrayBuffer, signal), signal, async () => null);
      const result = await importDocumentByRules(root, input, signal, () => {});
      const { document } = await readChalkLeeArchive(new Uint8Array(await readFile(result.file.path)));
      const questions = document.content.content.filter((block: any) => block.type === "question").map((block: any) => [block.attrs.number.label,
        ...block.content.map((part: any) => part.type === "optionGroup" ? part.content.map((option: any) => `${option.attrs.label}:${importText(option)}`).join("|") : `${part.type}:${importText(part)}`)]);
      return { questions, checks: (result.record.conversion?.followUp?.items ?? []).map(item => item.reason) };
    };
    // On one line with formulas; on lines of their own, which Markdown joins; two to a line; after the question's words.
    const read = await convert("1. 计算正确的是（  ）\n\nA.$x^2$ B.$\\sqrt{x}$ C.$2x$ D.$x+1$\n\n2. 度数为（  ）\n\nA. 20°\nB. 30°\nC. 40°\nD. 70°\n\n"
      + "3. 正确的是（  ）\n\nA. 若甲则乙 B. 若乙则丙\n\nC. 若丙则丁 D. 若丁则甲\n\n4. 下列数中最大的是 A. 1 B. 2 C. 3 D. 4\n");
    expect(read.questions).toEqual([
      ["1", "questionStem:计算正确的是（　　）", "A:x^2|B:\\sqrt{x}|C:2x|D:x+1"], ["2", "questionStem:度数为（　　）", "A:20°|B:30°|C:40°|D:70°"],
      ["3", "questionStem:正确的是（　　）", "A:若甲则乙|B:若乙则丙|C:若丙则丁|D:若丁则甲"], ["4", "questionStem:下列数中最大的是", "A:1|B:2|C:3|D:4"]]);
    expect(read.checks).toEqual([]);
    // A picture printed beside the options goes above them; a letter read twice is not guessed at, and is listed.
    const unsure = await convert("1. 如图，正确的是（  ）\n\nA. 甲 B. 乙 C. 丙 D. 丁\n\n![图](https://example.com/1.png)\n\n图1\n\n2. 正确的是（  ）\n\nA. 甲 B. 乙 B. 丙 D. 丁\n\n"
      + "3. 正确的是（  ）\n\nA. 甲\n\nB. 乙\n\n【答案】A\n\n【解析】逐项分析如下：\n\nA. 对 B. 错\n");
    expect(unsure.questions).toEqual([
      ["1", "questionStem:如图，正确的是（　　） [图片：图] (https://example.com/1.png) 图1", "A:甲|B:乙|C:丙|D:丁"],
      ["2", "questionStem:正确的是（  ） A. 甲 B. 乙 B. 丙 D. 丁"],
      ["3", "questionStem:正确的是（　　）", "A:甲|B:乙", "questionAnswer:A", "questionAnalysis:逐项分析如下： A. 对 B. 错"]]);
    expect(unsure.checks).toEqual(["选项写在了题干里，没有分开，请核对"]);
  });

  it("points the teacher to where the rules may have divided the paper wrong, and only there", async () => {
    const { followUpItemText } = await import("../../shared/conversion/tasks");
    const places = async (lines: string[], rules = compileMarkerRules({ version: 1, rules: [] })) => {
      root && await rm(root, { recursive: true, force: true });
      root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-rules-")));
      const bytes = new TextEncoder().encode(lines.join("\n\n") + "\n"), sourcePath = path.join(root, "练习.md");
      await writeFile(sourcePath, bytes);
      const signal = new AbortController().signal;
      const input = await prepareStructuredImport({ sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"), page: importAppearance().page, units: [], warnings: [], splitRules: rules },
        parseMarkdownDocument(bytes.buffer as ArrayBuffer, signal), signal, async () => null);
      const result = await importDocumentByRules(root, input, signal, () => {});
      const { document } = await readChalkLeeArchive(new Uint8Array(await readFile(result.file.path)));
      const ids = new Set<string>(), walk = (node: any) => { if (node?.attrs?.id) ids.add(node.attrs.id); (node?.content ?? []).forEach(walk); };
      walk(document.content);
      const items = result.record.conversion?.followUp?.items ?? [];
      // Each place is gone to by its paragraph in this document, also where the question was left as text.
      expect(items.every(item => item.nodeId && ids.has(item.nodeId))).toBe(true);
      return items.map(followUpItemText);
    };
    expect(await places(["1. 甲题（  ）", "A．一", "B．二", "【答案】A", "2. 乙题（  ）", "A．甲", "B．乙", "【答案】B", "3. 计算 1+1。", "【答案】2"])).toEqual([]);
    expect(await places(["1. 甲题（  ）", "A．一", "B．二", "C．三", "D．四", "（1）乙题（  ）", "A．甲", "B．乙", "C．丙", "D．丁"]))
      .toEqual(["“（1）乙题（  ）”附近：没有读到题号，单独整理成了一道题，请核对"]);
    expect(await places(["1. 甲题（  ）", "A．一", "B．二", "2. 乙题（  ）", "A．甲", "B．乙", "4. 丁题（  ）", "A．甲", "B．乙", "4. 戊题（  ）", "A．甲", "B．乙"]))
      .toEqual(["第 4 题：前一题是第 2 题，中间的题可能没有认出来，请核对", "第 4 题：前一题也是第 4 题，请核对"]);
    // A heading may start the numbering again.
    expect(await places(["# 一、选择题", "1. 甲题（  ）", "A．一", "B．二", "2. 乙题（  ）", "A．甲", "B．乙", "# 二、填空题", "1. 丙题____", "【答案】3"])).toEqual([]);
    // The next question taken for the rest of an answer, unlike an analysis that goes through the options.
    expect(await places(["1. 甲题（  ）", "A．一", "B．二", "【答案】A", "2：乙题", "A．甲", "B．乙", "【答案】B"]))
      .toEqual(["“2：乙题”附近：像是另一道题，并进了上一题的答案，请核对"]);
    expect(await places(["1. 甲题（  ）", "A．一", "B．二", "【答案】B", "逐项分析如下：", "A．不对", "B．对", "2. 乙题（  ）", "A．甲", "B．乙"])).toEqual([]);
    expect(await places(["1. 甲题（  ）", "A．一", "B．二", "乙题", "A．甲", "B．乙", "2. 丙题（  ）", "A．甲", "B．乙"]))
      .toEqual(["第 1 题：选项写在了题干里，没有分开，请核对"]);
    // A number misprinted with a comma is still the next question.
    expect(await places(["1. 计算 1+1。", "2. 计算 2+2。", "3, 计算 3+3。", "4. 计算 4+4。", "5. 计算 5+5。", "6. 计算 6+6。"])).toEqual([]);
    // One misread altogether breaks the run: the questions after it are one place, unless they plainly ask something.
    expect(await places(["1. 计算 1+1。", "2. 计算 2+2。", "3】计算 3+3。", "4. 计算 4+4。", "5. 计算 5+5。", "6. 计算 6+6。"]))
      .toEqual(["第 4 题：从这里到第 6 题都像是题目，没有认出来，留作了普通段落，请核对"]);
    expect(await places(["1. 计算 1+1。", "2. 计算 2+2。", "3】计算 3+3。", "4. 4+4=____。", "5. 5+5=____。", "6. 6+6=____。"]))
      .toEqual(["第 4 题：前一题是第 2 题，中间的题可能没有认出来，请核对"]);
    // A question ends with its options where the passage of the next ones follows; a few words there are pointed out.
    expect(await places(["1. 甲题（  ）", "A．一", "B．二", "C．三", "阅读下面短文，完成第 2 题。", "一只小猫走在路上。", "2. 乙题（  ）", "A．甲", "B．乙", "C．丙"])).toEqual([]);
    expect(await places(["1. 甲题（  ）", "A．一", "B．二", "C．三", "先算乘法，再算加法。", "2. 乙题（  ）", "A．甲", "B．乙", "C．丙"]))
      .toEqual(["第 1 题：这几行印在选项后面，留在了题外，请核对"]);
    // Options that are pictures, each on the line under its letter, are options.
    const pictured = ["1. 哪个是正方体的展开图（  ）", ...["A", "B", "C"].flatMap(letter => [`${letter}.`, `![图](https://example.com/${letter}.png)`]), "2. 乙题（  ）", "A．甲", "B．乙", "C．丙"];
    expect(await places(pictured)).toEqual([]);
    // Numbers printed without their point, from 01, or two to a line leave nothing to check.
    expect(await places(["1. 计算 1+1。", "2. 计算 2+2。", "3 。计算 3+3。", "4，计算 4+4。", "5. 计算 5+5。"])).toEqual([]);
    expect(await places(["01.已知 a=1，求 a+1 的值。", "02.已知 b=2，求 b+1 的值。", "03.已知 c=3，求 c+1 的值。"])).toEqual([]);
    expect(await places(["1. stop 阻止          2. in the past 在过去", "3. save 节约          4. lead to 导致", "5. die of 死于"])).toEqual([]);
    // Options in no question, unlike points under a line that introduces them.
    expect(await places(["# 二、阅读", "阅读下面短文，从短文后的选项中选出可以填入空白处的最佳选项。", "A．甲句", "B．乙句", "# 参考答案", "（2）原因：", "A．肯定原因", "B．否定原因"]))
      .toEqual(["“阅读下面短文，从短文后的选项中选…”附近：像是一道题，没有认出来，留作了普通段落，请核对"]);
    // Examples and practice are numbered apart.
    const marked = compileMarkerRules({ version: 1, rules: [markerRuleFromExample("question", "例1．")!, markerRuleFromExample("analysis", "【点拨】")!] });
    expect(await places(["例1．计算 1+1。", "【点拨】凑十。", "例3．计算 4+4。", "【点拨】凑十。"], marked)).toEqual(["“例3．计算 4+4。”附近：前一题是例1，中间的题可能没有认出来，请核对"]);
  });

  it("keeps the practice after a worked example apart from its solution, and the solution's numbered steps in it", async () => {
    const convert = async (lines: string[], rules = defaultMarkerRules()) => {
      root && await rm(root, { recursive: true, force: true });
      root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-rules-")));
      const bytes = new TextEncoder().encode(lines.join("\n\n") + "\n"), sourcePath = path.join(root, "讲义.md");
      await writeFile(sourcePath, bytes);
      const signal = new AbortController().signal;
      const input = await prepareStructuredImport({ sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"), page: importAppearance().page, units: [], warnings: [],
        splitRules: compileMarkerRules(rules) }, parseMarkdownDocument(bytes.buffer as ArrayBuffer, signal), signal, async () => null);
      const result = await importDocumentByRules(root, input, signal, () => {});
      expect(result.record.conversion?.followUp).toBeUndefined();
      const { document } = await readChalkLeeArchive(new Uint8Array(await readFile(result.file.path)));
      // A question its 题类 numbers is shown as the paper prints it, 例1.
      const { names } = chalkLeeQuestionNumbers(document.content.content, document.appearance);
      const question = (block: any) => [block.attrs.number.label ?? names.get(block.attrs.id) ?? block.attrs.number.mode, ...block.content.filter((part: any) => ["questionStem", "questionAnalysis"].includes(part.type)).map((part: any) => importText(part).trim())];
      return document.content.content.map((block: any) => block.type !== "question" ? block.type : question(block));
    };
    // The practice numbered from 1 again was taken for example 1 explaining question 1 once more. An example is
    // numbered by its label as printed.
    const marked = { version: 1 as const, rules: [markerRuleFromExample("question", "例1．")!, markerRuleFromExample("analysis", "【点拨】")!] };
    expect(await convert(["例1．计算 1+1。", "【点拨】凑十。", "1. 计算 2+2。", "2. 计算 3+3。", "例2．计算 4+4。", "【点拨】凑十。", "1. 计算 5+5。", "2. 计算 6+6。"], marked))
      .toEqual([["例1", "计算 1+1。", "【点拨】凑十。"], ["1", "计算 2+2。"], ["2", "计算 3+3。"], ["例2", "计算 4+4。", "【点拨】凑十。"], ["1", "计算 5+5。"], ["2", "计算 6+6。"]]);
    expect(await convert(["例3．计算 1+1。", "【解析】凑十。", "1. 计算 2+2。", "例4．计算 4+4。", "【解析】凑十。", "1. 计算 5+5。", "2. 计算 6+6。"]))
      .toEqual([["例3", "计算 1+1。", "凑十。"], ["1", "计算 2+2。"], ["例4", "计算 4+4。", "凑十。"], ["1", "计算 5+5。"], ["2", "计算 6+6。"]]);
    // Steps numbered from the label's line, or below a label alone on its line, are the solution's.
    expect(await convert(["例1．计算 12×5。", "【解析】1. 先算 10×5=50。", "2. 再算 2×5=10。", "3. 相加得 60。", "例2．计算 13×5。", "【解析】", "1. 先算 10×5。", "2. 再算 3×5。", "例3．计算 14×5。"]))
      .toEqual([["例1", "计算 12×5。", "1. 先算 10×5=50。 2. 再算 2×5=10。 3. 相加得 60。"], ["例2", "计算 13×5。", "1. 先算 10×5。 2. 再算 3×5。"], ["例3", "计算 14×5。"]]);
    // A handout's 辨 and 拓 after a solution open questions of their own, and they and its homework's A1, B1 are the
    // questions' numbers.
    expect(await convert(["辨1 判断：a 不小于 3 可以写成 a>3。（　）", "【解答】错。", "例1 解不等式 2x>4。", "【解答】x>2。", "拓1 比较 a 与 b 的大小。", "【解答】a>b。",
      "# 作业A", "A1 解不等式 3x<9。", "【解答】x<3。", "A2 解不等式 x+1>2。", "【解答】x>1。", "# 作业B", "B1 解不等式 -x>1。", "【解答】x<-1。", "B2 解不等式 -2x<4。", "【解答】x>-2。"]))
      .toEqual([["辨1", "判断：a 不小于 3 可以写成 a>3。（　）", "错。"], ["例1", "解不等式 2x>4。", "x>2。"], ["拓1", "比较 a 与 b 的大小。", "a>b。"],
        "heading", ["A1", "解不等式 3x<9。", "x<3。"], ["A2", "解不等式 x+1>2。", "x>1。"], "heading", ["B1", "解不等式 -x>1。", "x<-1。"], ["B2", "解不等式 -2x<4。", "x>-2。"]]);
  });

  it("shows what converting would make of every line, and the places it will list, without saving anything", async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-rules-")));
    const read = async (lines: string[], rules: MarkerRuleSet) => {
      const bytes = new TextEncoder().encode(lines.join("\n\n") + "\n"), sourcePath = path.join(root, "讲义.md");
      await writeFile(sourcePath, bytes);
      const signal = new AbortController().signal;
      return prepareStructuredImport({ sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"), page: importAppearance().page, units: [], warnings: [], splitRules: compileMarkerRules(rules) },
        parseMarkdownDocument(bytes.buffer as ArrayBuffer, signal), signal, async () => null);
    };
    // Markers the built-in reading does not know: "例1．" and "【点拨】" it reads by itself.
    const lines = ["# 一、选择题", "注意：例题后面还有练习。", "导1．计算 3+5。", "A. 8", "B. 9", "【提示】先算个位。", "2. 写出 9 的相邻数。", "【答案】相邻数是 8 和 10", "（1）甲题（  ）", "A．甲", "B．乙"];
    const rules = { version: 1 as const, rules: [markerRuleFromExample("question", "导1．")!, markerRuleFromExample("analysis", "【提示】")!, markerRuleFromExample("ignore", "注意：")!] };
    const preview = previewRuleConversion(await read(lines, rules));
    if (!("lines" in preview)) throw new Error("not read");
    expect(preview.lines.map(line => [line.kind, line.label ?? ""])).toEqual([
      ["heading", ""], ["ignore", ""], ["question", "导1"], ["option", ""], ["option", ""], ["analysis", ""], ["question", "2"], ["answer", ""], ["question", ""], ["option", ""], ["option", ""]
    ]);
    expect(preview.lines.filter(line => line.doubt).map(line => [line.text, line.doubt])).toEqual([["（1）甲题（  ）", "没有读到题号，单独整理成了一道题，请核对"]]);
    expect(preview.questions).toBe(3);
    expect(await readdir(root)).toEqual(["讲义.md"]);
    // The same markers convert to what was shown.
    const result = await importDocumentByRules(root, await read(lines, rules), new AbortController().signal, () => {});
    const { document } = await readChalkLeeArchive(new Uint8Array(await readFile(result.file.path)));
    expect(document.content.content.filter(block => block.type === "question")).toHaveLength(preview.questions);
    expect(result.record.conversion?.followUp?.items).toHaveLength(1);
    // Labels lectures commonly print for examples, practice and their solutions are read without markers.
    const lecture = previewRuleConversion(await read(["# 一、函数", "【例1】计算 1+1。", "【答案】2", "【思路点拨】凑十。", "跟踪训练1．计算 2+2。", "【答案】4", "【详细解析】2+2=4。", "例1的方法也能用在这里。",
      "【变式1-1】计算 3+3。", "A. 6", "B. 7", "【答案】A"], { version: 1, rules: [] }));
    if (!("lines" in lecture)) throw new Error("not read");
    expect(lecture.lines.map(line => [line.kind, line.label ?? ""])).toEqual([["heading", ""], ["question", "【例1】"], ["answer", ""], ["analysis", ""], ["question", "跟踪训练1"], ["answer", ""], ["analysis", ""], ["analysis", ""],
      ["question", "【变式1-1】"], ["option", ""], ["option", ""], ["answer", ""]]);
    // Without the marker, the worked example is text, and its options are listed for checking.
    const plain = previewRuleConversion(await read(lines, { version: 1, rules: [] }));
    if (!("lines" in plain)) throw new Error("not read");
    expect(plain.lines.slice(1, 6).map(line => line.kind)).toEqual(["paragraph", "paragraph", "paragraph", "paragraph", "paragraph"]);
    expect(plain.lines.filter(line => line.doubt)).not.toHaveLength(0);
  });

  const blank = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=";
  const text = (id: string, words: string) => ({ type: "paragraph" as const, attrs: { id }, content: [{ type: "text" as const, text: words }] });
  const figure = (id: string) => ({ type: "paragraph" as const, attrs: { id }, content: [] });
  const unit = (page: number, blocks: any[], regions: { ref: string; text: string; box: [number, number, number, number]; figure?: boolean; question?: string }[] = [], edges: { runsOver?: boolean; opensFlush?: boolean } = {}) => ({
    id: `page_${page}`, label: `第 ${page} 页`, page, blocks: [], images: [{ id: `page_${page}`, dataUrl: blank, widthPt: 595, heightPt: 842 }],
    pdfText: { candidate: false, reason: "", blocks: [], lines: [], omittedMargins: [], local: { reason: "", blocks,
      lines: blocks.map((block, at) => ({ ref: block.attrs.id, text: block.content[0]?.text ?? "", box: [80, 100 + at * 40, 800, 30] as [number, number, number, number] })), regions, ...edges } }
  });
  const options = (page: number, at: number) => ["A．一", "B．二", "C．三", "D．四"].map((words, index) => text(`p${page}_${at}_${index}`, words));
  const twoPages = (first: any, second: any) => ({ sourcePath: "/tmp/卷.pdf", sourceHash: "0".repeat(64), page: importAppearance().page, warnings: [], splitRules: compileMarkerRules({ version: 1, rules: [] }), units: [first, second] });

  it("joins a stem the page break cut in two, but not a source line and the label opening the next page", () => {
    const read = (end: string, start: string) => {
      const preview = previewRuleConversion(twoPages(unit(1, [text("a", "1. 计算下列各题"), text("b", end)], [], { runsOver: true }),
        unit(2, [text("c", start), ...options(2, 1)], [], { opensFlush: true })) as any);
      if (!("lines" in preview)) throw new Error("not read");
      return preview.lines.map(line => line.text);
    };
    expect(read("8. 如图所示，将一个大正方形中剪掉两个小正方形，若剪掉的面积分别为 49 和 121，", "则剩余（阴影）部分的面积为（ ）．").slice(1, 2))
      .toEqual(["8. 如图所示，将一个大正方形中剪掉两个小正方形，若剪掉的面积分别为 49 和 121，则剩余（阴影）部分的面积为（ ）．"]);
    expect(read("——（美）布莱恩·蒂尔尼《西欧中世纪史》", "问题：根据材料，概括中世纪西欧城市兴起的原因。").slice(1, 3))
      .toEqual(["——（美）布莱恩·蒂尔尼《西欧中世纪史》", "问题：根据材料，概括中世纪西欧城市兴起的原因。"]);
  });

  it("leaves out a picture printed in the same place in the bottom margin of every page, as a sharing site's mark, and keeps a figure", () => {
    const mark = "data:image/png;base64,bWFyaw==", corner: [number, number, number, number] = [788, 938, 178, 38];
    const page = (number: number, extra: any[] = [], regions: any[] = []) => {
      const read = unit(number, [text(`p${number}_1`, `${number}. 第${number}题（  ）`), ...options(number, 1), ...extra, figure(`pdf_${number}_figure_9`)],
        [...regions, { ref: `pdf_${number}_figure_9`, text: "", box: corner, figure: true }]);
      read.images.push({ id: `pdf_image_${number}_9`, dataUrl: mark, widthPt: 120, heightPt: 26, pageBounds: corner } as any);
      return read;
    };
    const figured = page(2, [figure("pdf_2_figure_1")], [{ ref: "pdf_2_figure_1", text: "", box: [100, 420, 200, 120], figure: true }]);
    figured.images.push({ id: "pdf_image_2_1", dataUrl: blank, widthPt: 120, heightPt: 72, pageBounds: [100, 420, 200, 120] } as any);
    const read = (pages: any[]) => {
      const preview = previewRuleConversion({ ...twoPages(pages[0], pages[1]), units: pages } as any);
      if (!("lines" in preview)) throw new Error("not read");
      return preview.lines.filter(line => line.text.includes("［图片］")).map(line => line.page);
    };
    expect(read([page(1), figured, page(3)])).toEqual([2]);
    // On two pages it may still be a figure printed again.
    expect(read([page(1), page(2)])).toEqual([1, 2]);
    // What the template draws beside the text of every page: a ruled column, on the left and the right in turn, and the
    // box of the page number. A drawing with labels in the same place is a figure.
    const words = text, ruled = (number: number, text = "") => {
      const side: [number, number, number, number] = [number % 2 ? 788 : 26, 177, 188, 733];
      return unit(number, [figure(`pdf_${number}_figure_1`), words(`p${number}_1`, `${number}. 第${number}题（  ）`), ...options(number, 1), figure(`pdf_${number}_figure_2`)],
        [{ ref: `pdf_${number}_figure_1`, text, box: side, figure: true }, { ref: `pdf_${number}_figure_2`, text: String(number), box: [92, 947, 56, 29], figure: true }]);
    };
    const pages = Array.from({ length: 12 }, (_, at) => at + 1);
    expect(read(pages.map(number => ruled(number)))).toEqual([]);
    expect(read(pages.map(number => ruled(number, "A B C")))).toEqual(pages);
    expect(read(pages.slice(0, 4).map(number => ruled(number)))).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
  });

  it("takes a figure captioned with its question to that question, from a row of figures on the next page, before its options", () => {
    const input = {
      sourcePath: "/tmp/卷.pdf", sourceHash: "0".repeat(64), page: importAppearance().page, warnings: [], splitRules: compileMarkerRules({ version: 1, rules: [] }), units: [
        unit(1, [text("p1_1", "1. 如图，求∠1 的度数（  ）"), ...options(1, 1), text("p1_2", "2. 下列计算正确的是（  ）"), ...options(1, 2)]),
        unit(2, [text("p2_3", "3. 如图，阴影部分的面积为（  ）"), ...options(2, 3), figure("pdf_2_figure_1"), figure("pdf_2_figure_2"), text("p2_4", "4. 估计 7 的平方根在（  ）"), ...options(2, 4)], [
          { ref: "pdf_2_figure_1", text: "", box: [100, 420, 200, 120], figure: true, question: "1" },
          { ref: "pdf_2_figure_2", text: "", box: [400, 420, 200, 120], figure: true, question: "3" }])]
    };
    const preview = previewRuleConversion(input as any);
    if (!("lines" in preview)) throw new Error("not read");
    expect(preview.lines.map(line => [line.kind, line.text.slice(0, 2)])).toEqual([
      ["question", "1."], ["stem", "［图"], ["option", "A．"], ["option", "B．"], ["option", "C．"], ["option", "D．"],
      ["question", "2."], ["option", "A．"], ["option", "B．"], ["option", "C．"], ["option", "D．"],
      ["question", "3."], ["stem", "［图"], ["option", "A．"], ["option", "B．"], ["option", "C．"], ["option", "D．"],
      ["question", "4."], ["option", "A．"], ["option", "B．"], ["option", "C．"], ["option", "D．"]]);
    expect(preview.questions).toBe(4);
    // The figure is still found where it is printed.
    expect(preview.lines[1]).toMatchObject({ page: 2, box: [100, 420, 200, 120] });
  });
});

it("attaches separately numbered keys and explanations to a complete paper with an ordinary title", async () => {
  root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-answers-")));
  const files = await Promise.all(["周测", "速查表", "讲评稿"].map(async name => {
    const sourcePath = path.join(root, name + ".docx");
    await writeFile(sourcePath, name);
    return { sourcePath, sourceHash: createHash("sha256").update(name).digest("hex") };
  }));
  const signal = new AbortController().signal;
  const text = ["数学周测", "1．计算 2 + 3。", "2．计算 4 + 6。", "参考答案", "1．5", "2．10", "试题解析", "1．【解析】从二开始向后数三次。", "2．【解析】四和六可以凑十。"];
  const document = parseMarkdownDocument(new TextEncoder().encode(text.join("\n\n")).buffer as ArrayBuffer, signal);
  const input = await prepareStructuredImport({ ...files[0], joined: files.slice(1), page: importAppearance().page,
    units: [], warnings: [], splitRules: compileMarkerRules(defaultMarkerRules()) }, { ...document, format: "docx" }, signal, async () => null);
  const result = await importDocumentByRules(root, input, signal, () => {});
  const archive = await readChalkLeeArchive(new Uint8Array(await readFile(result.file.path)));
  expect(archive.document.provenance?.sources.map(source => source.fileName)).toEqual(["周测.docx", "速查表.docx", "讲评稿.docx"]);
  const blocks = archive.document.content.content;
  expect(blocks.map(block => block.type)).toEqual(["paragraph", "question", "question"]);
  expect(blocks.flatMap(block => block.type === "question" ? block.content.filter(region =>
    region.type === "questionAnswer" || region.type === "questionAnalysis").map(region => importText(region).trim()) : []))
    .toEqual(["5", "从二开始向后数三次。", "10", "四和六可以凑十。"]);
});

describe("converting again by other markers", () => {
  const shown = (document: any) => document.content.content.map((node: any) => node.type === "question" ? `${node.attrs.number.label ?? ""}｜${node.content.map((part: any) => importText(part)).join("｜")}` : importText(node));
  async function setUp(lines: string[]) {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-again-")));
    const bytes = new TextEncoder().encode(lines.join("\n\n")), sourcePath = path.join(root, "讲义.md"), signal = new AbortController().signal;
    await writeFile(sourcePath, bytes);
    return {
      async convert(markers: [Parameters<typeof markerRuleFromExample>[0], string][], into?: string) {
        const input = await prepareStructuredImport({ sourcePath, sourceHash: createHash("sha256").update(bytes).digest("hex"), page: importAppearance().page, units: [], warnings: [],
          splitRules: compileMarkerRules({ version: 1, rules: markers.map(([kind, text]) => markerRuleFromExample(kind, text)!) }) },
        parseMarkdownDocument(bytes.buffer as ArrayBuffer, signal), signal, async () => null);
        return importDocumentByRules(root, { ...input, ...(into ? { into, retryOf: into } : {}) }, signal, () => {});
      },
      async change(file: string, edit: (document: any, text: (words: string) => any) => void) {
        const archive = await readChalkLeeArchive(new Uint8Array(await readFile(file))), document = structuredClone(archive.document) as any, texts: any[] = [];
        const visit = (node: any) => { if (node.type === "text") texts.push(node); node.content?.forEach(visit); };
        visit(document.content);
        edit(document, words => texts.find(node => node.text.includes(words)));
        await writeFile(file, await createChalkLeeArchive(document, archive.manifest.assets.map(asset => ({ ...asset, data: archive.assets[asset.id] })) as any));
      },
      read: async (file: string) => shown((await readChalkLeeArchive(new Uint8Array(await readFile(file)))).document)
    };
  }

  it("keeps both questions through removing and restoring a marker after the teacher edited the first", async () => {
    const paper = await setUp(["# 计算练习", "1. 求甲数的值。", "挑战1 求乙数的值。", "2. 求丙数的值。"]);
    const first = await paper.convert([["question", "挑战1"]]);
    const file = first.file.path;
    await paper.change(file, (_document, text) => { text("求甲").text += "（必做）"; });
    const before = await paper.read(file);
    const again = await paper.convert([], file);
    expect(again.file.path).toBe(file);
    expect(await paper.read(file)).toEqual(before);
    expect(again.record.conversion?.followUp?.items).toEqual(expect.arrayContaining([expect.objectContaining({ reason: expect.stringContaining("保留了你的版本") })]));
    await paper.convert([["question", "挑战1"]], file);
    expect(await paper.read(file)).toEqual(before);
  });

  it("writes the new reading into the same document and keeps what the teacher changed or added", async () => {
    const paper = await setUp(["# 讲义", "1. 计算 1+1", "2. 计算 2+2", "## 提高", "巧练1 求最小值", "点拨：配方", "3. 计算 3+3"]);
    const first = await paper.convert([]);
    expect(await paper.read(first.file.path)).toEqual(["讲义", "1｜计算 1+1", "2｜计算 2+2", "提高", "巧练1 求最小值", "点拨：配方", "3｜计算 3+3"]);
    await paper.change(first.file.path, (document, text) => {
      text("1+1").text = "计算 1+1+1";
      // As the editor saves a paper numbered 1, 2, 3.
      for (const node of document.content.content) if (node.type === "question") node.attrs.number = { mode: "auto" };
      document.content.content.push({ type: "paragraph", attrs: { id: "mine" }, content: [{ type: "text", text: "课后再做一遍" }] });
    });
    const again = await paper.convert([["question", "巧练1"], ["analysis", "点拨："]], first.file.path);
    expect(again.file.path).toBe(first.file.path);
    expect(await paper.read(first.file.path)).toEqual(["讲义", "｜计算 1+1+1", "｜计算 2+2", "提高", "｜巧练1 求最小值｜点拨：配方", "3｜计算 3+3", "课后再做一遍"]);
    // 3 still prints 3 after a question without a number of its own;
    expect(again.record.conversion?.followUp).toBeUndefined();
    const { versions } = await listDocumentVersions(root, first.file.path, await readFile(first.file.path));
    expect(versions.map(version => version.label)).toEqual(["重新转换前"]);
  });

  it("does not take the letters and expressions it wrote as formulas itself for the teacher's changes", async () => {
    const paper = await setUp(["# 初中数学 函数与方程", "1. 已知函数 y=2x+1，求当 x=3 时 y 的值", "2. 解方程 x+2=5", "【解析】移项得 x=3", "【搭配】由 x+2=5 得 x=5-2", "3. 已知 a>b，比较 a+c 与 b+c 的大小"]);
    const first = await paper.convert([]);
    expect(first.record.conversion?.plainMath).toBeGreaterThan(0);
    const again = await paper.convert([["question", "【搭配】"]], first.file.path), lines = await paper.read(first.file.path);
    expect(lines).toHaveLength(5);
    expect(lines[2]).not.toContain("搭配");
    expect(lines[3]).toContain("搭配");
    expect(again.record.conversion?.followUp?.items ?? []).toEqual([]);
  });

  it("points to a place the teacher had changed that the markers divide otherwise, where both now stand", async () => {
    const paper = await setUp(["1. 计算 1+1", "【解析】直接相加", "巧练1 求最小值", "2. 计算 2+2"]);
    const first = await paper.convert([]);
    await paper.change(first.file.path, (_document, text) => { text("直接相加").text = "从左到右相加"; });
    const again = await paper.convert([["question", "巧练1"]], first.file.path);
    const lines = await paper.read(first.file.path);
    expect(lines[0]).toContain("从左到右相加");
    expect(lines).toContain("｜巧练1 求最小值");
    expect(again.record.conversion?.followUp?.items).toMatchObject([{ question: "1", whole: true, reason: expect.stringContaining("保留了你的版本") }]);
  });
});
