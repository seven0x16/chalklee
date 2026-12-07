import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readChalkLeeArchive } from "@chalklee/format";

vi.mock("electron", () => ({ nativeImage: { createFromDataURL: vi.fn() } }));
vi.mock("../settings/ai", () => ({ getAiCredentials: vi.fn(async () => { throw new Error("converting by rules asks no model"); }) }));

const { importAppearance, importText } = await import("../../shared/conversion/importDocument");
const { compileMarkerRules, defaultMarkerRules, markerRuleFromExample } = await import("../../shared/conversion/markerRules");
type MarkerRuleSet = import("../../shared/conversion/markerRules").MarkerRuleSet;
const { prepareStructuredImport } = await import("../../shared/conversion/prepareWord");
const { parseMarkdownDocument } = await import("../../shared/markdown/document");
const { importDocumentByRules, previewRuleConversion } = await import("./ruleImport");

let root = "";
afterEach(async () => { if (root) await rm(root, { recursive: true, force: true }); root = ""; });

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
});

describe("converting by rules", () => {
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
    // The worked examples are numbered 例1, 例2 as printed.
    expect(document.content.content.map(block => block.type)).toEqual(["heading", "question", "question"]);
    const questions = document.content.content.filter((block: any) => block.type === "question") as any[];
    expect(questions.map(question => question.attrs.number)).toEqual([{ mode: "fixed", label: "例1" }, { mode: "fixed", label: "例2" }]);
    expect(questions[0].content.find((part: any) => part.type === "optionGroup").content).toHaveLength(2);
    expect(importText(questions[1].content.find((part: any) => part.type === "questionAnalysis"))).toContain("凑十");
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
      .toEqual([["1", "questionStem:甲题（  ）", "ABCD"], ["none", "questionStem:（1）乙题（  ）", "ABCD"]]);
    // After an answer, the lines up to the next number were taken for that answer.
    expect(await convert(["1. 甲题（  ）", "A．一", "B．二", "【答案】A", "2：乙题（  ）", "A．甲", "B．乙", "【答案】B"]))
      .toEqual([["1", "questionStem:甲题（  ）", "AB", "questionAnswer:A"], ["none", "questionStem:2：乙题（  ）", "AB", "questionAnswer:B"]]);
    expect(await convert(["1. 甲题（  ）", "A．一 B．二 C．三 D．四", "（2）乙题（  ）", "A．甲 B．乙 C．丙 D．丁", "【答案】B"]))
      .toEqual([["1", "questionStem:甲题（  ） A．一 B．二 C．三 D．四"], ["none", "questionStem:（2）乙题（  ） A．甲 B．乙 C．丙 D．丁", "questionAnswer:B"]]);
    const [first] = await convert(["1. 下列函数中是一次函数的是（  ）", "A．y=x²", "B．y=2x+1", "【答案】B", "【解析】本题考查一次函数。", "逐项分析如下：", "A．不是；", "B．是。", "2. 乙题（  ）", "A．甲", "B．乙"]);
    expect(first.at(-1)).toBe("questionAnalysis:本题考查一次函数。 逐项分析如下： A．不是； B．是。");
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
      .toEqual(["第 1 题：没能分清这道题的选项，留作了普通段落，请核对"]);
    // A number misprinted with a comma breaks the run, and the questions after it are one place.
    expect(await places(["1. 计算 1+1。", "2. 计算 2+2。", "3, 计算 3+3。", "4. 计算 4+4。", "5. 计算 5+5。", "6. 计算 6+6。"]))
      .toEqual(["第 4 题：从这里到第 6 题都像是题目，没有认出来，留作了普通段落，请核对"]);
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
      const question = (block: any) => [block.attrs.number.label ?? block.attrs.number.mode, ...block.content.filter((part: any) => ["questionStem", "questionAnalysis"].includes(part.type)).map((part: any) => importText(part).trim())];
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
