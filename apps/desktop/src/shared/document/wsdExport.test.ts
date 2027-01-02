import { describe, expect, it, vi } from "vitest";
import { createChalkLeeArchive, readChalkLeeArchive, type ChalkLeeDocument, type ChalkLeeQuestionNode } from "@chalklee/format";
import { parseWsd, type WordBlock } from "@chalklee/word";
import { createChalkLeeWsd } from "./wsdExport";
import { createEmptyChalkLeeDocument } from "./newDocument";

const png = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=", "base64"));
const image = { type: "image" as const, attrs: { id: "image", assetId: "picture", widthPt: 42 } };
const paragraph = (id: string, text: string) => ({ type: "paragraph" as const, attrs: { id }, content: [{ type: "text" as const, text }] });
const formula = (latex: string) => ({ type: "mathInline" as const, attrs: { latex } });
const readImage = async (data: Uint8Array) => ({ data, mediaType: "image/png", width: 100, height: 50 });
const archive = async (doc: ChalkLeeDocument) => readChalkLeeArchive(await createChalkLeeArchive(doc,
  [{ id: "picture", path: "assets/picture.png", mediaType: "image/png", data: png }]));
function question(): ChalkLeeQuestionNode {
  return { type: "question", attrs: { id: "q", number: { mode: "auto" }, note: "教师提示" }, content: [
    { type: "questionStem", attrs: { id: "stem" }, content: [
      { type: "paragraph", attrs: { id: "p" }, content: [{ type: "text", text: "计算" }, formula("\\frac{x^2}{\\sqrt{y}}"), { type: "text", text: "的值" }] }] },
    { type: "optionGroup", attrs: { id: "options" }, content: ["A", "B"].map((label, i) => ({
      type: "option", attrs: { id: "option" + label, label }, content: [paragraph("o" + label, i ? "甲" : "乙")] })) },
    { type: "questionAnswer", attrs: { id: "a", origin: "ai" }, content: [paragraph("a1", "正确答案乙")] },
    { type: "questionAnalysis", attrs: { id: "s" }, content: [paragraph("s1", "推理过程"), image] }
  ] };
}

function read(bytes: Uint8Array) {
  const doc = parseWsd(bytes);
  expect(doc.warnings).toEqual(["EE 原稿的字体、分页和插图位置可能与原稿不同。"]);
  return doc.sections[0];
}
function text(blocks: WordBlock[]): string {
  return blocks.map(b => b.kind === "table" ? b.rows.flat().map(cell => text(cell.blocks)).join("|")
    : b.inlines.map(i => i.kind === "text" ? i.text : i.kind === "math" ? i.latex : "[图]").join("")).join("\n");
}

describe("EE export", () => {
  it("reduces oversized generated artwork without losing its placements or redrawing ordinary photos", async () => {
    const doc = createEmptyChalkLeeDocument("插图");
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><rect width="100" height="40"/></svg>';
    doc.content.content = [image, { type: "graphic", attrs: { id: "small", widthPercent: 25, svg } },
      { type: "graphic", attrs: { id: "large", widthPercent: 50, svg } }, paragraph("end", "结束")];
    const widths: number[] = [];
    let photos = 0;
    const bytes = await createChalkLeeWsd(await archive(doc), {}, async (data, mediaType) => {
      if (mediaType !== "image/svg+xml") { photos++; return readImage(data); }
      widths.push(Number(new TextDecoder().decode(data).match(/width="(\d+)"/)?.[1]));
      return readImage(widths.length === 1 ? new Uint8Array(16 * 1024 * 1024 + 1) : png);
    });
    expect(photos).toBe(1);
    expect(widths).toHaveLength(2);
    expect(widths[1]).toBeLessThan(widths[0]);
    const { blocks } = read(bytes);
    const pictures = blocks.flatMap(block => block.kind === "paragraph" ? block.inlines.filter(i => i.kind === "image") : []);
    expect(pictures).toHaveLength(3);
    expect(pictures[2].width! / pictures[1].width!).toBeCloseTo(2, 1);
    expect(text(blocks)).toContain("结束");
  });

  it("preserves paragraph distances, alignment stops and direct character formatting", async () => {
    const doc = createEmptyChalkLeeDocument("段落");
    doc.content.content = [
      { type: "heading", attrs: { id: "h", level: 2, indentLeftPt: 36, indentRightPt: 18, spaceAfterPt: 9 },
        content: [{ type: "text", text: "成绩表" }] },
      { type: "paragraph", attrs: { id: "p", firstLineIndentChars: 2, spaceBeforePt: 12, lineHeight: 1.1,
        tabStops: [{ positionPt: 90, align: "center" }, { positionPt: 180, align: "right" }] }, content: [
        { type: "text", text: "姓名", marks: [{ type: "textStyle", attrs: { emphasis: "dot", backgroundColor: "#ffed85" } }] },
        { type: "text", text: "\t班级", marks: [{ type: "strike" }] },
        { type: "text", text: "\t得分", marks: [{ type: "underline", attrs: { style: "wavy" } }] }
      ] }
    ];
    const { blocks } = read(await createChalkLeeWsd(await archive(doc), {}, readImage));
    expect(blocks).toMatchObject([
      { style: { left: 48, right: expect.closeTo(24, 0), after: expect.closeTo(12, 0) } },
      { style: { indentChars: 2, before: expect.closeTo(16, 0), lineHeight: expect.closeTo(1.1),
        tabStops: [{ position: 120, align: "center" }, { position: 240, align: "right" }] },
        inlines: [
          { text: "姓名", style: { emphasis: true, background: "#ffed85" } },
          { text: "\t班级", style: { strike: true } },
          { text: "\t得分", style: { underline: true, wavy: true } }
        ] }
    ]);
  });

  it("preserves marked letters, extended accents, negations and number sets without dropping unsupported alphabets", async () => {
    const doc = createEmptyChalkLeeDocument("公式");
    const expressions = [
      "\\dot{x}+\\ddot{y}", "\\underbrace{a+b}_{2}", "\\overbrace{x+y}^{n}", "\\overleftarrow{XY}",
      "\\underline{CD}", "\\cancel{ab}", "\\frac{\\sin x}{x}", "\\frac{\\mathbb{R}\\setminus\\mathbb{Q}}{\\mathbb{P}}",
      "A\\not\\subseteq B", "\\mathbb{A}+1"
    ];
    doc.content.content = expressions.map((latex, i) => ({ type: "paragraph", attrs: { id: "eq" + i }, content: [formula(latex)] }));
    const { blocks } = read(await createChalkLeeWsd(await archive(doc), {}, readImage));
    expect(text(blocks).split("\n")).toEqual([...expressions.slice(0, 7), "\\frac{\\mathbb{R}\\setminus \\mathbb{Q}}{\\mathbb{P}}",
      "A\\nsubseteq B", "\\mathbb{A}+1"]);
    expect(blocks[0]).toMatchObject({ inlines: [{ kind: "math", latex: "\\dot{x}+\\ddot{y}" }] });
  });

  it("keeps a compound expression as one editable field, including fences, matrix rules and phonetic text", async () => {
    const doc = createEmptyChalkLeeDocument("公式");
    const formulas = [
      "x^{2}-2x+1=0", "\\left(\\frac{x-1}{x+1}\\right)^{2}", "\\left.\\frac{x^{2}}{2}\\right|_{0}^{1}",
      "\\boxed{\\frac{2}{3}}", "\\boxed{\\phantom{0}}", "\\textcircled{12}",
      "\\begin{array}{r|cl}1&2&30\\\\\\hline 123&4&5\\end{array}",
      "\\overset{\\text{pīn}}{\\text{拼}}", "\\text{筱}(\\text{xiǎo})", "\\text{yǔ}", "\\mathbf{AB}+\\mathrm{COONa}",
      "\\frac{\\sum\\limits_{i=1}^{n}i}{2}+\\sum\\nolimits_{j=1}^{n}j"
    ];
    const unsupported = "\\boxed{\\phantom{xyz}}";
    doc.content.content = [...formulas, unsupported].map((latex, i) => ({
      type: "paragraph", attrs: { id: "p" + i }, content: [formula(latex)]
    }));
    const { blocks } = read(await createChalkLeeWsd(await archive(doc), {}, readImage));
    expect(blocks).toMatchObject([
      ...formulas.map(latex => ({ inlines: [{ kind: "math", latex }] })),
      { inlines: [{ kind: "text", text: unsupported }] }
    ]);
  });

  it("reads back a table and the text on both sides of it inside the same cell", async () => {
    const doc = createEmptyChalkLeeDocument("数据");
    doc.content.content.push({ type: "table", attrs: { id: "outer" }, content: [
      { type: "tableRow", attrs: { id: "row" }, content: [
        { type: "tableCell", attrs: { id: "holder" }, content: [
          paragraph("before", "表前"),
          { type: "table", attrs: { id: "inner" }, content: [
            { type: "tableRow", attrs: { id: "details" }, content: ["甲", "乙"].map(value => ({
              type: "tableCell", attrs: { id: "cell" + value }, content: [paragraph("p" + value, value)]
            })) }
          ] },
          paragraph("after", "表后")
        ] }
      ] }
    ] });
    const { blocks } = read(await createChalkLeeWsd(await archive(doc), {}, readImage));
    const outer = blocks.find(block => block.kind === "table")!;
    const cell = outer.rows[0][0].blocks;
    expect(cell.map(block => block.kind)).toEqual(["paragraph", "table", "paragraph"]);
    expect(text(cell)).toBe("表前\n甲|乙\n表后");
  });

  it("reads back editable questions, choices, nested equations and teacher-only images", async () => {
    const doc = createEmptyChalkLeeDocument("代数");
    doc.content.content.push(question(), paragraph("tail", "结束"));
    const original = await archive(doc);
    const bytes = await createChalkLeeWsd(original, { version: "teacher", notes: true }, readImage);
    const { blocks } = read(bytes);
    expect(blocks).toContainEqual(expect.objectContaining({ styleId: "ee-question", marker: "1．" }));
    expect(blocks).toContainEqual(expect.objectContaining({ styleId: "ee-answer" }));
    expect(blocks).toContainEqual(expect.objectContaining({ styleId: "ee-analysis" }));
    expect(text(blocks)).toMatch(/计算.*frac.*x.*2.*sqrt.*y.*的值/);
    expect(text(blocks)).toMatch(/A．乙\s*B．甲/);
    expect(text(blocks)).toContain("答案（AI）");
    expect(text(blocks)).toMatch(/正确答案乙.*推理过程.*\[图\].*教师提示.*结束/s);

    const decode = vi.fn(readImage);
    const student = await createChalkLeeWsd(original, { version: "student", answers: true, analysis: true, notes: true }, decode);
    expect(decode).not.toHaveBeenCalled();
    expect(Buffer.from(student).includes(Buffer.from(png))).toBe(false);
    for (const hidden of ["正确答案乙", "推理过程", "教师提示"]) expect(Buffer.from(student).includes(Buffer.from(hidden, "utf16le"))).toBe(false);
    expect(text(read(student).blocks)).toContain("结束");
  });

  it("collects only requested solutions for subquestions at the end", async () => {
    const doc = createEmptyChalkLeeDocument("练习");
    doc.content.content.push({ type: "questionGroup", attrs: { id: "g", number: { mode: "auto" } }, content: [
      { type: "questionMaterial", attrs: { id: "m" }, content: [paragraph("p0", "共同材料")] },
      { type: "subQuestionList", attrs: { id: "subs" }, content: [question()] }
    ] }, paragraph("end", "练习结束"));
    const bytes = await createChalkLeeWsd(await archive(doc), { answers: true, analysis: false, notes: false, aiMarks: false, solutionPlacement: "end" }, readImage);
    const { blocks } = read(bytes);
    expect(blocks).toContainEqual(expect.objectContaining({ styleId: "ee-question", print: expect.objectContaining({ label: "（1）" }) }));
    expect(text(blocks)).toMatch(/共同材料.*练习结束.*题组 1.*（1）【答案】正确答案乙/s);
    expect(text(blocks)).not.toMatch(/推理过程|教师提示|AI/);
    expect(blocks.some(b => b.kind === "paragraph" && b.pageBreakBefore)).toBe(true);
  });

  it("preserves merged cells, their images and the paragraph following a table", async () => {
    const doc = createEmptyChalkLeeDocument("表格");
    doc.appearance.page.columnCount = 2;
    doc.content.content.push({ type: "table", attrs: { id: "t", columnWidthsPt: [60, 90] }, content: [
      { type: "tableRow", attrs: { id: "r1" }, content: [
        { type: "tableCell", attrs: { id: "c1", rowspan: 2 }, content: [paragraph("p1", "合并"), image] },
        { type: "tableCell", attrs: { id: "c2" }, content: [paragraph("p2", "上")] }] },
      { type: "tableRow", attrs: { id: "r2" }, content: [
        { type: "tableCell", attrs: { id: "c3" }, content: [paragraph("p3", "下")] }] }
    ] }, paragraph("end", "表后"));
    const section = read(await createChalkLeeWsd(await archive(doc), {}, readImage));
    expect(section.printColumns?.count).toBe(2);
    const table = section.blocks.find(b => b.kind === "table")!;
    expect(table.rows[0][0].merge).toBe("start");
    expect(table.rows[1][0].merge).toBe("continue");
    expect(table.widths[1] / table.widths[0]).toBeCloseTo(1.5);
    expect(text(section.blocks)).toMatch(/合并.*\[图\].*上.*下.*表后/s);
  });

  it("retains header text, live page fields and a framed blank without exposing its answer to students", async () => {
    const doc = createEmptyChalkLeeDocument("函数");
    doc.appearance.headerFooter = { header: { left: "{title}", right: "练习" }, footer: { center: "{page}/{pages}" }, differentFirstPage: true };
    doc.appearance.boxStyles = { ...doc.appearance.boxStyles, blue: { border: { style: "solid", color: "#334488", widthPt: 1 } } };
    doc.content.content.push({ type: "box", attrs: { id: "box", label: "填空", styleRef: "blue" }, content: [
      { type: "paragraph", attrs: { id: "b" }, content: [{ type: "text", text: "结果为" }, { type: "blank", attrs: { id: "blank", answer: "负数" } }] }
    ] });
    const source = await archive(doc);
    const teacher = read(await createChalkLeeWsd(source, {}, readImage));
    expect(text(teacher.header)).toContain("函数");
    expect(text(teacher.header)).toContain("练习");
    expect(teacher.firstHeader).toEqual([]);
    const footer = teacher.footer[0];
    const pageFields = footer.kind === "table" ? footer.rows[0][0].blocks[0] : footer;
    expect(pageFields).toMatchObject({ inlines: [{ kind: "page-number", reference: "current" }, { text: "/" }, { kind: "page-number", reference: "last" }] });
    expect(teacher.blocks.at(-1)).toMatchObject({ print: { box: { color: "#334488" } } });
    expect(text(teacher.blocks)).toContain("负数");
    const student = await createChalkLeeWsd(source, { version: "student" }, readImage);
    expect(Buffer.from(student).includes(Buffer.from("负数", "utf16le"))).toBe(false);
    expect(text(read(student).blocks)).toContain("结果为");
  });

  it("distinguishes stacked and side limits inside a line of text", async () => {
    const doc = createEmptyChalkLeeDocument("求和");
    doc.content.content = [{ type: "paragraph", attrs: { id: "line" }, content: [
      formula("\\sum\\limits_{i=1}^{n}"), { type: "text", text: "和" }, formula("\\sum\\nolimits_{i=1}^{n}")
    ] }];
    const { blocks } = read(await createChalkLeeWsd(await archive(doc), {}, readImage));
    expect(blocks[0]).toMatchObject({ inlines: [
      { mathml: expect.stringContaining("<munderover>") }, { text: "和" }, { mathml: expect.stringContaining("<msubsup>") }
    ] });
  });

  it("keeps operators, limits and matrix entries and preserves unsupported input as text", async () => {
    const doc = createEmptyChalkLeeDocument("数学");
    for (const [i, latex] of ["\\int_0^1 x^2dx", "\\sum_{i=1}^n a_i", "\\sqrt[3]{x}", "\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}", "\\xrightarrow[y]{x}", "\\unknown{abc}"].entries())
      doc.content.content.push({ type: "paragraph", attrs: { id: "f" + i }, content: [formula(latex)] });
    const { blocks } = read(await createChalkLeeWsd(await archive(doc), {}, readImage));
    expect(text(blocks)).toMatch(/int.*0.*1.*x.*2.*sum.*i=1.*n.*a.*i.*sqrt\[3\].*x.*matrix.*a.*b.*c.*d.*xrightarrow.*y.*x.*\\unknown\{abc\}/s);
  });
});
