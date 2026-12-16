import { describe, expect, it } from "vitest";
import type { ChalkLeeDocument } from "@chalklee/format";
import { createEmptyChalkLeeDocument } from "../document/newDocument";
import {
  assignDuplicateGroups,
  createDocumentQuestionIndexer,
  publicQuestionBankEntry,
  extractQuestionBankEntries,
  indexQuestionBankEntry,
  normalizeQuestionBankRequest,
  QUESTION_FILTER_UNSET,
  normalizeQuestionLatex,
  normalizeQuestionQuery,
  normalizeQuestionText,
  questionCitationContext,
  questionPaperCitation,
  questionPaperCitationOf,
  questionPaperContext,
  questionPaperGrades,
  questionPaperYears,
  normalizeQuestionAttributePatch,
  questionAttributeValues,
  questionCopies,
  questionCopyEdits,
  questionCopyPatch,
  saveQuestionCopies,
  prepareQuestionBankSearch,
  searchQuestionBank,
  summarizeQuestionBank,
  type IndexedQuestion
} from "./search";
import { structuralQuestionType } from "./questionTypes";

const text = (value: string) => ({ type: "text", text: value });
const math = (latex: string) => ({ type: "mathInline", attrs: { latex } });
const paragraph = (id: string, ...content: unknown[]) => ({ type: "paragraph", attrs: { id }, content });
const choice = (id: string, stem: unknown[], options: string[], extra: Record<string, unknown> = {}) => ({
  type: "question",
  attrs: { id, number: { mode: "auto" }, ...extra },
  content: [
    { type: "questionStem", attrs: { id: `${id}_stem` }, content: [paragraph(`${id}_p`, ...stem)] },
    { type: "optionGroup", attrs: { id: `${id}_options` }, content: options.map((option, index) => ({
      type: "option", attrs: { id: `${id}_o${index}`, label: "ABCD"[index] }, content: [paragraph(`${id}_op${index}`, text(option))]
    })) },
    { type: "questionAnswer", attrs: { id: `${id}_answer` }, content: [paragraph(`${id}_ap`, text("B"))] }
  ]
});

function documentWith(content: unknown[]): ChalkLeeDocument {
  const document = createEmptyChalkLeeDocument("试卷");
  document.content.content = content as ChalkLeeDocument["content"]["content"];
  return document;
}

const index = (document: ChalkLeeDocument, relativePath: string): IndexedQuestion[] =>
  extractQuestionBankEntries(document, { path: `/w/${relativePath}`, relativePath, documentTitle: relativePath.replace(/\.chalklee$/, "") }).map(indexQuestionBankEntry);
const status = { state: "ready" as const, indexedDocuments: 1, totalDocuments: 1, questionCount: 0, failedDocuments: 0 };
const search = (questions: IndexedQuestion[], request: Parameters<typeof searchQuestionBank>[1]) => searchQuestionBank(questions, request, { root: "/w", revision: 1, status });

describe("question bank extraction", () => {
  it("reads numbers, sections, formulas, options, answers and group sub-questions", () => {
    const document = documentWith([
      { type: "heading", attrs: { id: "h1", level: 2 }, content: [text("一、选择题")] },
      choice("q1", [text("反比例函数 "), math("y=\\dfrac{k}{x}"), text(" 的图象")], ["第一象限", "第二象限"], { tags: ["反比例函数"], score: 3, difficulty: "medium" }),
      { type: "heading", attrs: { id: "h2", level: 2 }, content: [text("二、阅读理解")] },
      { type: "questionGroup", attrs: { id: "g1", number: { mode: "fixed", label: "21" } }, content: [
        { type: "questionMaterial", attrs: { id: "g1_m" }, content: [paragraph("g1_mp", text("Kunqu Opera comes back to life.")), { type: "image", attrs: { id: "g1_img", assetId: "a1" } }] },
        { type: "subQuestionList", attrs: { id: "g1_list" }, content: [
          choice("s1", [text("What is the passage about?")], ["Music", "Opera"]),
          { ...choice("s2", [text("Why?")], ["Because"]), attrs: { id: "s2", number: { mode: "fixed", label: "(2)" } } }
        ] }
      ] },
      { type: "heading", attrs: { id: "h3", level: 2 }, content: [text("三、实验探究题（共 2 小题，共 12 分）")] },
      choice("q3", [text("小明探究浮力大小")], ["甲", "乙"]),
      choice("q4", [text("画出小球受力示意图")], ["甲", "乙"], { typeName: "作图题" })
    ]);
    const [first, group, underHeading, own] = extractQuestionBankEntries(document, { path: "/w/卷.chalklee", relativePath: "卷.chalklee", documentTitle: "卷" });
    expect(first).toMatchObject({ questionId: "q1", number: "1", section: "一、选择题", type: "选择题", stem: "反比例函数 $y=\\dfrac{k}{x}$ 的图象", answer: "B", tags: ["反比例函数"], score: 3, difficulty: "medium", group: false });
    expect(first.options).toEqual([{ label: "A", text: "第一象限" }, { label: "B", text: "第二象限" }]);
    expect(group).toMatchObject({ questionId: "g1", number: "21", section: "二、阅读理解", type: "阅读理解", group: true, subQuestionCount: 2, imageCount: 1 });
    expect(group.subQuestions).toEqual([{ number: "1", text: "What is the passage about? A. Music　B. Opera" }, { number: "(2)", text: "Why? A. Because" }]);
    expect(group.answer).toBe("1) B\n(2) B");
    // The section heading names the type before how the question is answered; one set on the question comes first.
    expect([underHeading.type, own.type]).toEqual(["实验探究题", "作图题"]);
  });

  it("keeps saved question data intact when a returned card is edited", () => {
    const entries = extractQuestionBankEntries(documentWith([
      choice("q1", [text("求面积")], ["甲"], { tags: ["面积", "几何"] }),
      choice("q2", [text("求周长")], ["乙"], { tags: ["面积", "几何"] })
    ]), { path: "/卷", relativePath: "卷", documentTitle: "卷" });
    const expected = structuredClone(entries.map(indexQuestionBankEntry));
    const indexed = entries.map(createDocumentQuestionIndexer());
    expect(indexed).toEqual(expected);
    const card = publicQuestionBankEntry(indexed[0]);
    card.tags.pop();
    card.grades.push(9);
    card.figures.push("图");
    card.paper.heightPx = 0;
    card.subQuestions.push({ number: "1", text: "小题" });
    expect(indexed).toEqual(expected);
    expect(publicQuestionBankEntry(indexed[1])).toEqual(entries[1]);
  });

  it("changes the content hash only when the saved question changes", () => {
    const before = extractQuestionBankEntries(documentWith([choice("q1", [text("原题")], ["A"])]), { path: "/a", relativePath: "a", documentTitle: "a" })[0];
    const same = extractQuestionBankEntries(documentWith([choice("q1", [text("原题")], ["A"])]), { path: "/b", relativePath: "b", documentTitle: "b" })[0];
    const edited = extractQuestionBankEntries(documentWith([choice("q1", [text("改题")], ["A"])]), { path: "/a", relativePath: "a", documentTitle: "a" })[0];
    expect(same.contentHash).toBe(before.contentHash);
    expect(edited.contentHash).not.toBe(before.contentHash);

    // The editor's layout normalization on a first save is not a change; scoring is.
    const relaid = choice("q1", [text("原题")], ["A"]) as any;
    relaid.content[0].content[0].attrs = { ...relaid.content[0].content[0].attrs, textAlign: "center", lineHeight: 1.5 };
    relaid.content[0].content[0].content[0].marks = [{ type: "textStyle", attrs: { color: "#333" } }];
    expect(extractQuestionBankEntries(documentWith([relaid]), { path: "/a", relativePath: "a", documentTitle: "a" })[0].contentHash).toBe(before.contentHash);
    const scored = choice("q1", [text("原题")], ["A"]) as any;
    scored.attrs = { ...scored.attrs, score: 5 };
    expect(extractQuestionBankEntries(documentWith([scored]), { path: "/a", relativePath: "a", documentTitle: "a" })[0].contentHash).not.toBe(before.contentHash);
  });

  it("searches the whole cloze group, including its last questions and the end of a long passage", () => {
    const document = documentWith([{
      type: "questionGroup", attrs: { id: "cloze", typeName: "完形填空", number: { mode: "none" } }, content: [
        { type: "questionMaterial", attrs: { id: "material" }, content: [paragraph("passage", text(`${"A long passage. ".repeat(100)}终段关键词`))] },
        { type: "subQuestionList", attrs: { id: "subs" }, content: Array.from({ length: 10 }, (_, index) =>
          choice(`sub${index + 1}`, [text(`第${index + 1}空`)], [`第${index + 1}空选项`])) }
      ]
    }]);
    const questions = index(document, "完形卷.chalklee");
    expect(questions.map(question => question.questionId)).toEqual(["cloze"]);
    expect(questions[0].subQuestions).toHaveLength(10);
    const result = search(questions, { query: "终段关键词 第9空选项 第10空选项", type: "完形填空" });
    expect(result.total).toBe(1);
    expect(result.items[0]).toMatchObject({ questionId: "cloze", group: true, subQuestionCount: 10 });
    expect(result.facets.types).toEqual([{ value: "完形填空", count: 1 }]);
  });

  it("keeps ordinary independent questions separate and preserves existing cloze groups", () => {
    const document = documentWith([
      { type: "heading", attrs: { id: "title", level: 2 }, content: [text("一、选择题")] },
      paragraph("lead", text("This introduction is long enough to resemble a shared passage, but these questions are independent.")),
      choice("q1", [text("第一题")], ["甲"]), choice("q2", [text("第二题")], ["乙"]),
      { type: "heading", attrs: { id: "cloze_title", level: 2 }, content: [text("二、完形填空")] },
      { type: "questionGroup", attrs: { id: "cloze", number: { mode: "none" } }, content: [
        { type: "questionMaterial", attrs: { id: "material" }, content: [paragraph("passage", text("完整材料"))] },
        { type: "subQuestionList", attrs: { id: "subs" }, content: [choice("sub1", [], ["甲"]), choice("sub2", [], ["乙"])] }
      ] }
    ]);
    expect(index(document, "试卷.chalklee").map(question => question.questionId)).toEqual(["q1", "q2", "cloze"]);
  });

  it("names a question under no type heading by its shape, in each subject's own words", () => {
    const shape = (group: boolean, options = false, blanks = false) => ({ group, options, blanks });
    expect(structuralQuestionType(shape(false, true), null)).toBe("选择题");
    expect(structuralQuestionType(shape(false, false, true), null)).toBe("填空题");
    expect(structuralQuestionType(shape(false), null)).toBe("解答题");
    expect(structuralQuestionType(shape(true, true, true), null)).toBe("综合题");
    // 初中英语 calls the seven-in-five 短文还原.
    expect(structuralQuestionType(shape(true, true, true), "初中英语")).toBe("短文还原");
    expect(structuralQuestionType(shape(true, true, true), "高中英语")).toBe("七选五");
  });
});

describe("question bank normalization", () => {
  it("matches the same formula written by different converters", () => {
    expect(normalizeQuestionLatex("\\dfrac{k}{x}")).toBe(normalizeQuestionLatex("\\frac{ k }{ x }"));
    expect(normalizeQuestionLatex("-18 \\pm 2\\,^{\\circ}\\mathrm{C}")).toBe(normalizeQuestionLatex("-18 \\pm 2^\\circ\\text{C}"));
    expect(normalizeQuestionText("$B=\\left\\{ x\\left| {x}^{2}-2x<0\\right.\\right\\}$")).toContain(normalizeQuestionQuery("x^2-2x<0")[0]);
    expect(normalizeQuestionText("$AC=2\\sqrt{3}$")).toContain(normalizeQuestionQuery("sqrt3")[0]);
    expect(normalizeQuestionText("$x \\geqslant 1$")).toContain(normalizeQuestionQuery("x>=1")[0]);
    expect(normalizeQuestionQuery("  反比例　Kunqu ")).toEqual(["反比例", "kunqu"]);
  });

  it("drops unknown request fields from IPC", () => {
    expect(normalizeQuestionBankRequest({ query: 3, year: "2026", grade: 13, type: 3, difficulty: "hard", solution: "bogus", sort: "bogus", source: "/w", tags: ["x".repeat(300), 3], limit: 20 }))
      .toEqual({ query: "", year: null, grade: null, type: null, difficulty: "hard", solution: null, tags: null, tagUnits: null, tagMatch: "any", untagged: false, sort: "default", limit: 20 });
    expect(normalizeQuestionBankRequest({ query: "", sort: "difficulty-desc" }).sort).toBe("difficulty-desc");
    // Types are the names teachers see; the broad groups older searches used become those names.
    expect(normalizeQuestionBankRequest({ query: "", type: "实验探究题" }).type).toBe("实验探究题");
    expect(normalizeQuestionBankRequest({ query: "", type: "choice" }).type).toBe("选择题");
    expect(normalizeQuestionBankRequest({ query: "", type: "toString" }).type).toBe("toString");
    expect(normalizeQuestionBankRequest({ query: "", type: "题".repeat(21) }).type).toBeNull();
    expect(normalizeQuestionBankRequest({ query: "", solution: "missing-answer" }).solution).toBe("missing-answer");
    expect(normalizeQuestionBankRequest({ query: "", tags: ["易错", "易错", "压轴"] }).tags).toEqual(["易错", "压轴"]);
    expect(normalizeQuestionBankRequest({ query: "", year: 2026, grade: 9 })).toMatchObject({ year: 2026, grade: 9 });
  });
});

describe("question bank search", () => {
  const paperA = documentWith([
    choice("a1", [text("某速冻元宵的储藏温度是 "), math("-18 \\pm 2\\,^{\\circ}\\mathrm{C}"), text("，不适合储藏的是")], ["-17", "-18", "-19", "-21"]),
    choice("a2", [text("反比例函数 "), math("y=\\frac{k}{x}"), text(" 经过点")], ["1", "2"], { tags: ["反比例函数"], difficulty: "easy" }),
    choice("a3", [text("计算 "), math("2\\sqrt{3}")], ["1", "2"])
  ]);
  const paperB = documentWith([
    choice("b1", [text("某速冻元宵的储藏温度是 "), math("-18 \\pm 2^\\circ\\text{C}"), text("，不适合储藏的是")], ["-17", "-18", "-19", "-21"]),
    // A choice question whose options are in its picture is a 选择题 only by its type.
    { ...choice("b2", [text("函数 "), math("y=x^2")], ["1"], { typeName: "选择题" }), content: [
      { type: "questionStem", attrs: { id: "b2_stem" }, content: [paragraph("b2_p", text("函数 "), math("y=x^2"), { type: "imageInline", attrs: { id: "b2_i", assetId: "img" } })] },
      { type: "questionAnalysis", attrs: { id: "b2_an" }, content: [paragraph("b2_ap", text("利用反比例的性质"))] }
    ] }
  ]);
  const questions = [...index(paperA, "初三/甲卷.chalklee"), ...index(paperB, "初三/扫描/乙卷.chalklee")];
  assignDuplicateGroups(questions);

  it("keeps the best 500 results and counts every match when the page grows", () => {
    const source = questions[0];
    const entries = Array.from({ length: 730 }, (_, index) => {
      const order = (index * 37) % 730;
      const key = `q${order}`;
      return { ...source, key, duplicateGroup: key, questionId: key, order };
    });
    const result = prepareQuestionBankSearch(entries, { query: "", sort: "document" }, {});
    expect(result.page(20).items.map(question => question.order)).toEqual(Array.from({ length: 20 }, (_, i) => i));
    const page = result.page(1000);
    expect(page.items.map(question => question.order)).toEqual(Array.from({ length: 500 }, (_, i) => i));
    expect(page.total).toBe(730);
    expect(page.facets.folders).toContainEqual({ value: "初三", count: 730 });
    expect(result.page(3).items.map(question => question.order)).toEqual([0, 1, 2]);
  });

  it("merges copies of one question across documents but keeps every location", () => {
    const result = search(questions, { query: "元宵" });
    expect(result.total).toBe(1);
    expect(result.items[0].duplicates.map(duplicate => duplicate.relativePath)).toEqual([result.items[0].questionId === "a1" ? "初三/扫描/乙卷.chalklee" : "初三/甲卷.chalklee"]);
    const sameDocument = index(documentWith([choice("c1", [text("完全相同的一道题目文字")], ["1"]), choice("c2", [text("完全相同的一道题目文字")], ["1"])]), "丙.chalklee");
    assignDuplicateGroups(sameDocument);
    expect(search(sameDocument, { query: "" }).total).toBe(2);
  });

  it("keeps text-only duplicate groups stable when several copies share a paper", () => {
    const copy = (id: string) => choice(id, [text("完全相同且没有配图的一道题目")], ["1"]);
    const [first, second, last] = index(documentWith([copy("a1"), copy("a2"), copy("a3")]), "甲.chalklee");
    const [other] = index(documentWith([copy("b1")]), "乙.chalklee");
    const group = { ...other, group: true, key: other.key + "-group" };
    const questions = [first, group, second, other, last];
    assignDuplicateGroups(questions);
    expect(questions.map(question => question.duplicateGroup)).toEqual([second.key, group.key, second.key, second.key, second.key]);
  });

  it("counts a question as new only when no older paper already holds it", () => {
    const summary = summarizeQuestionBank(questions, new Set(["/w/初三/扫描/乙卷.chalklee"]));
    // 乙卷 repeats 甲卷's 元宵 question, so only its function question is new.
    expect(summary).toMatchObject({ questions: search(questions, { query: "" }).total, recentQuestions: 1 });
    expect(summarizeQuestionBank(questions, new Set()).recentQuestions).toBe(0);
  });

  it("shows the original rather than a copy inserted from the question bank", () => {
    const copy = documentWith([choice("copy1", [text("反比例函数 "), math("y=\\frac{k}{x}"), text(" 经过点")], ["1", "2"], { tags: ["反比例函数"], difficulty: "easy" })]);
    copy.provenance = { method: "manual", sources: [{ id: "bank", type: "chalklee", fileName: "甲卷.chalklee", relativePath: "初三/甲卷.chalklee" }], anchors: [{ nodeId: "copy1", sourceId: "bank", locator: { kind: "chalklee", nodeId: "a2" } }] };
    const copied = index(copy, "新卷.chalklee");
    expect(copied[0].copiedFrom).toEqual({ relativePath: "初三/甲卷.chalklee", questionId: "a2" });
    // The copy is indexed first, as it would be when the new paper sorts earlier.
    const withCopy = [...copied, ...questions.map(question => ({ ...question }))];
    assignDuplicateGroups(withCopy);
    const [result] = search(withCopy, { query: "经过" }).items;
    expect([result.relativePath, result.questionId]).toEqual(["初三/甲卷.chalklee", "a2"]);
    expect(result.duplicates.map(duplicate => duplicate.relativePath)).toEqual(["新卷.chalklee"]);
  });

  const formulaChoice = (id: string, stem: unknown[], options: unknown[][], extra: Record<string, unknown> = {}) => ({
    type: "question",
    attrs: { id, number: { mode: "auto" }, ...extra },
    content: [
      { type: "questionStem", attrs: { id: `${id}_stem` }, content: [paragraph(`${id}_p`, ...stem)] },
      { type: "optionGroup", attrs: { id: `${id}_options` }, content: options.map((option, index) => ({
        type: "option", attrs: { id: `${id}_o${index}`, label: "ABCD"[index] }, content: [paragraph(`${id}_op${index}`, ...option)]
      })) }
    ]
  });
  const bankCopy = (document: ChalkLeeDocument, links: Array<[string, string]>, from: string) => {
    document.provenance = { method: "manual", sources: [{ id: "bank", type: "chalklee", fileName: from.split("/").pop()!, relativePath: from }],
      anchors: links.map(([nodeId, original]) => ({ nodeId, sourceId: "bank", locator: { kind: "chalklee", nodeId: original } })) };
    return document;
  };
  const withoutSolutions = (node: ReturnType<typeof choice>) => ({ ...node, content: node.content.filter(region => region.type !== "questionAnswer") });
  const withAnalysis = (node: ReturnType<typeof choice>, analysis: string) => ({ ...node, content: [...node.content, { type: "questionAnalysis", attrs: { id: `${node.attrs.id}_an` }, content: [paragraph(`${node.attrs.id}_anp`, text(analysis))] }] });

  it("keeps questions apart when a number or formula differs, but not over a slip in the wording", () => {
    const stem = (formula: string, wording = "图象") => [text("已知二次函数 "), math(formula), text(`的${wording}与 x 轴交于 A、B 两点，与 y 轴交于点 C，则三角形 ABC 的面积为（　）`)];
    const papers = [
      ...index(documentWith([
        formulaChoice("p1", [text("下列运算正确的是（　）")], [[math("a^2+a^3=a^5")], [math("a^2\\cdot a^3=a^6")], [math("(a^2)^3=a^6")], [math("a^6\\div a^2=a^3")]]),
        formulaChoice("p2", stem("y=x^{2}-4x+3"), [[text("1")], [text("2")], [text("3")], [text("6")]])
      ]), "甲.chalklee"),
      ...index(documentWith([
        formulaChoice("q1", [text("下列运算正确的是（　）")], [[math("\\sqrt2+\\sqrt3=\\sqrt5")], [math("2\\sqrt3-\\sqrt3=2")], [math("\\sqrt2\\times\\sqrt3=\\sqrt6")], [math("\\sqrt8\\div\\sqrt2=4")]]),
        // A variant with other numbers is another question; the same one recognized as 图像 with x^2 is not.
        formulaChoice("q2", stem("y=x^2-6x+5"), [[text("1")], [text("2")], [text("3")], [text("6")]]),
        formulaChoice("q3", stem("y=x^2-4x+3", "图像"), [[text("1")], [text("2")], [text("3")], [text("6")]])
      ]), "乙.chalklee")
    ];
    assignDuplicateGroups(papers);
    const items = search(papers, { query: "" }).items;
    expect(items.map(item => [item.questionId, ...item.duplicates.map(copy => copy.questionId)]).sort()).toEqual([["p1"], ["p2", "q3"], ["q1"], ["q2"]]);
  });

  it("notices a changed image size for the card without calling it a changed question", () => {
    const withImage = (widthPt: number) => index(documentWith([{ ...choice("q", [text("如图，求阴影部分的面积")], ["1", "2"]), content: [
      { type: "questionStem", attrs: { id: "q_stem" }, content: [paragraph("q_p", text("如图，求阴影部分的面积")), { type: "image", attrs: { id: "q_i", assetId: "a", widthPt } }] }
    ] }]), "图.chalklee")[0];
    const [small, large] = [withImage(150), withImage(300)];
    expect(large.contentHash).toBe(small.contentHash);
    expect(large.renderHash).not.toBe(small.renderHash);
  });

  it("notices a changed document look for the card without calling it a changed question", () => {
    const plain = documentWith([choice("q", [text("求阴影部分的面积")], ["1", "2"])]);
    const restyled = { ...plain, appearance: { ...plain.appearance, design: { css: "p { font-size: 16pt; }" } } };
    const [before, after] = [index(plain, "卷.chalklee")[0], index(restyled, "卷.chalklee")[0]];
    expect(after.contentHash).toBe(before.contentHash);
    expect(after.renderHash).not.toBe(before.renderHash);
  });

  it("forgives a slip only between versions of one document, and never in a word that changes the meaning", () => {
    const options = ["光合作用只在白天进行", "呼吸作用只在夜间进行", "两者都需要酶参与", "两者都释放氧气"];
    const before = () => choice("", [text("细胞是生物体结构和功能的基本单位，下列叙述符合这一观点的是")], ["病毒没有细胞结构", "草履虫能独立生活", "血液属于组织", "种子能够萌发"]);
    const stem = (wording: string, topic = "光合作用") => [text(`下列关于${topic}和呼吸作用的说法中，${wording}的是哪一项，请根据所学知识作出判断`)];
    const paper = (id: string, wording: string, topic?: string) => documentWith([
      { ...before(), attrs: { ...before().attrs, id: `${id}_before` } },
      choice(id, stem(wording, topic), options)
    ]);
    const grouped = (...papers: IndexedQuestion[][]) => {
      const questions = papers.flat();
      assignDuplicateGroups(questions);
      const target = questions.filter(question => !question.questionId.endsWith("_before"));
      return new Set(target.map(question => question.duplicateGroup)).size === 1;
    };

    expect(grouped(index(paper("a", "正确"), "原卷版.chalklee"), index(paper("b", "正确", "光台作用"), "解析版.chalklee"))).toBe(true);
    expect(grouped(index(paper("a", "正确"), "原卷版.chalklee"), index(paper("b", "不正确"), "解析版.chalklee"))).toBe(false);
    expect(grouped(
      index(documentWith([choice("a", stem("正确"), options)]), "甲.chalklee"),
      index(documentWith([choice("b", stem("正确", "光台作用"), options)]), "乙.chalklee")
    )).toBe(false);
  });

  it("treats an edited bank copy as a question of its own and an unchanged one as the original", () => {
    const original = index(documentWith([
      choice("o1", [text("反比例函数 "), math("y=\\frac{k}{x}"), text(" 的图象经过点 "), math("(1,2)"), text("，则 k 的值为")], ["1", "2"]),
      choice("o2", [text("计算 "), math("2^3")], ["6", "8"])
    ]), "题库/原卷.chalklee");
    const copies = index(bankCopy(documentWith([
      choice("c1", [text("反比例函数 "), math("y=\\frac{k}{x}"), text(" 的图象经过点 "), math("(1,2)"), text("，求 k 的值")], ["1", "2"]),
      choice("c2", [text("计算 "), math("2^3")], ["6", "8"])
    ]), [["c1", "o1"], ["c2", "o2"]], "题库/原卷.chalklee"), "组卷 11月7日.chalklee");
    // The same short question in an unrelated paper is too little to call a copy.
    const unrelated = index(documentWith([choice("u1", [text("计算 "), math("2^3")], ["6", "8"])]), "练习.chalklee");
    const questions = [...copies, ...original, ...unrelated];
    assignDuplicateGroups(questions);
    const groups = search(questions, { query: "" }).items.map(item => [item.questionId, ...item.duplicates.map(copy => `${copy.questionId}${copy.copied ? "（从题库插入）" : ""}`)]);
    expect(groups.sort()).toEqual([["c1"], ["o1"], ["o2", "c2（从题库插入）"], ["u1"]]);
  });

  it("shows the most complete copy the search finds, whatever order the papers were indexed in", () => {
    const sound = (id: string) => choice(id, [text("关于声现象，下列说法正确的是（　）")], ["声音可以在真空中传播", "音调由振幅决定", "超声波能粉碎结石", "禁鸣喇叭是在传播过程中减弱噪声"]);
    const plain = () => index(documentWith([withoutSolutions(sound("s1"))]), "物理（原卷版）.chalklee");
    const solved = () => index(documentWith([withAnalysis(sound("s2"), "超声波具有能量，可以粉碎结石。")]), "物理（解析版）.chalklee");
    for (const questions of [[...plain(), ...solved()], [...solved(), ...plain()]]) {
      assignDuplicateGroups(questions);
      for (const query of ["", "声现象", "超声波", "能量"]) {
        const [item] = search(questions, { query }).items;
        expect([query, item.relativePath, Boolean(item.answer), item.duplicates.map(copy => copy.relativePath)])
          .toEqual([query, "物理（解析版）.chalklee", true, ["物理（原卷版）.chalklee"]]);
      }
      // Searching a paper's name brings up that paper's copy.
      expect(search(questions, { query: "原卷版" }).items.map(item => item.relativePath)).toEqual(["物理（原卷版）.chalklee"]);
      expect(questionCopies(questions, "/w/物理（原卷版）.chalklee", "s1").map(copy => copy.questionId)).toEqual(["s1", "s2"]);
    }
  });

  it("filters and counts a question by the tags and difficulty of all its copies", () => {
    const stem = [text("二次函数 "), math("y=x^2-2x"), text(" 的图象的对称轴是直线")];
    const questions = [
      ...index(documentWith([choice("t1", stem, ["1", "2"], { tags: ["二次函数", "自测", "自测"] })]), "期中.chalklee"),
      ...index(documentWith([withAnalysis(choice("t2", stem, ["1", "2"], { tags: ["讲评"], difficulty: "easy" }), "对称轴为 x=1")]), "期中（解析版）.chalklee")
    ];
    assignDuplicateGroups(questions);
    const tagTree = { groups: [{ id: "purpose", name: "用途", children: ["自测", "讲评"] }], tags: [] };
    const run = (request: Parameters<typeof searchQuestionBank>[1]) => searchQuestionBank(questions, request, { root: "/w", revision: 1, status, tagTree });
    // The card shows the solved copy with the tags set on the other one.
    const [item] = run({ query: "" }).items;
    expect([item.questionId, item.tags, item.difficulty]).toEqual(["t2", ["讲评", "二次函数", "自测"], "easy"]);
    expect(run({ query: "", untagged: true }).total).toBe(0);
    expect(run({ query: "" }).facets.tagTree).toMatchObject({
      all: 1, untagged: 0,
      tags: [{ value: "讲评", count: 1 }, { value: "二次函数", count: 1 }, { value: "自测", count: 1 }],
      groups: [{ value: "purpose", count: 1 }]
    });
    expect(run({ query: "", tagUnits: [["自测"]], difficulty: "easy" }).items.map(entry => entry.questionId)).toEqual(["t2"]);
    const original = run({ query: "自测", tagUnits: [["讲评"]], difficulty: "easy" });
    expect(original.items[0]).toMatchObject({ questionId: "t1", tags: ["二次函数", "自测", "讲评"], difficulty: "easy" });
    expect(original.facets.tagTree?.tags.map(tag => tag.value)).toEqual(["二次函数", "自测", "讲评"]);
  });

  it("finds questions whose type nobody gave or that have no difficulty, and offers 未标 only beside both kinds", () => {
    const heading = { type: "heading", attrs: { id: "h1", level: 2 }, content: [text("一、选择题")] };
    const plain = (id: string, attrs: Record<string, unknown> = {}) => ({ type: "question", attrs: { id, number: { mode: "auto" }, ...attrs },
      content: [{ type: "questionStem", attrs: { id: `${id}_stem` }, content: [paragraph(`${id}_p`, text(`第 ${id} 题`))] }] });
    const questions = index(documentWith([
      plain("guessed"), plain("set", { typeName: "计算题", difficulty: "hard" }), heading, choice("headed", [text("下列说法正确的是")], ["甲", "乙"], { difficulty: "easy" })
    ]), "练习.chalklee");
    expect(questions.map(question => question.typeGiven)).toEqual([false, true, true]);
    const facets = search(questions, { query: "" }).facets;
    expect(facets.types[0]).toEqual({ value: QUESTION_FILTER_UNSET, count: 1 });
    expect(facets.difficulties[0]).toEqual({ value: QUESTION_FILTER_UNSET, count: 1 });
    expect(search(questions, { query: "", type: QUESTION_FILTER_UNSET }).items.map(item => item.questionId)).toEqual(["guessed"]);
    expect(search(questions, { query: "", difficulty: QUESTION_FILTER_UNSET }).items.map(item => item.questionId)).toEqual(["guessed"]);
    // Each row counts under the other's choice.
    expect(search(questions, { query: "", type: QUESTION_FILTER_UNSET }).facets.difficulties[0]).toEqual({ value: QUESTION_FILTER_UNSET, count: 1 });
    // Where every question is alike, 未标 would list what 全部 does or nothing.
    const alike = search(index(documentWith([plain("a"), plain("b")]), "全是猜的.chalklee"), { query: "" }).facets;
    expect([alike.types.some(entry => entry.value === QUESTION_FILTER_UNSET), alike.difficulties.some(entry => entry.value === QUESTION_FILTER_UNSET)]).toEqual([false, false]);
    expect(normalizeQuestionBankRequest({ type: "unset", difficulty: "unset" })).toMatchObject({ type: QUESTION_FILTER_UNSET, difficulty: QUESTION_FILTER_UNSET });
  });

  it("returns the first ranked results in stable order while counting every match", () => {
    const paper = (name: string, questions: Array<ReturnType<typeof choice>>) => index(documentWith(questions), name);
    const review = (id: string, option = "B") => choice(id, [text("复习函数")], [option], { tags: ["复习"] });
    const entries = [
      ...paper("卷10.chalklee", [review("sameFirst"), review("sameSecond")]).map(entry => ({ ...entry, order: 0, years: [2025] })),
      ...paper("卷2.chalklee", [review("newer"), review("moreHits", "函数")]).map((entry, i) => ({ ...entry, years: [2025 - i] })),
      ...paper("卷1.chalklee", [review("older")]).map(entry => ({ ...entry, years: [2023] }))
    ];
    const run = (limit: number) => search(entries, { query: "函数", limit });
    const full = run(5);
    expect(full.items.map(item => item.questionId)).toEqual(["moreHits", "newer", "sameFirst", "sameSecond", "older"]);
    const limited = run(3);
    expect(limited.items).toEqual(full.items.slice(0, 3));
    expect(limited.total).toBe(5);
    expect(limited.facets).toEqual(full.facets);
  });

  it("compares the question's own figures, by bytes or by how they look", () => {
    const picture = (id: string, assetId: string) => ({ type: "imageInline", attrs: { id, assetId } });
    const friction = (id: string, prefix: string) =>
      formulaChoice(id, [text("如图所示的四个实例中，目的是为了减小摩擦的是（　）")], ["A", "B", "C", "D"].map(letter => [picture(`${id}${letter}`, `${prefix}${letter}`)]));
    const paper = (relativePath: string, node: unknown, hashes: Record<string, string>) => extractQuestionBankEntries(documentWith([node]), {
      path: `/w/${relativePath}`, relativePath, documentTitle: relativePath, assetHashes: new Map(Object.entries(hashes))
    }).map(indexQuestionBankEntry);
    const hashes = (prefix: string, values: string) => Object.fromEntries(["A", "B", "C", "D"].map((letter, index) => [`${prefix}${letter}`, `${values}${index}`]));
    const solved = withAnalysis(friction("s1", "s") as ReturnType<typeof choice>, "见图");
    solved.content.at(-1)!.content.push(paragraph("s1_fig", picture("s1_an", "sAnalysis")));
    const questions = [
      ...paper("物理（原卷版）.chalklee", friction("p1", "p"), hashes("p", "same")),
      // The 解析版 has the same pictures, and one more in its analysis, which does not count.
      ...paper("物理（解析版）.chalklee", solved, { ...hashes("s", "same"), sAnalysis: "explain" }),
      // Another exam asks the same words about other pictures.
      ...paper("另一卷.chalklee", friction("o1", "o"), hashes("o", "other")),
      // A reprint whose pictures were cropped again: other bytes, the same look.
      ...paper("重印.chalklee", friction("r1", "r"), hashes("r", "recrop"))
    ];
    expect(questions[0].figures).toEqual(["sha256:same0", "sha256:same1", "sha256:same2", "sha256:same3"]);
    // The index regroups into a new list each time, as here.
    const groups = (sameFigure?: Parameters<typeof assignDuplicateGroups>[1]) => {
      const regrouped = [...questions];
      assignDuplicateGroups(regrouped, sameFigure);
      return search(regrouped, { query: "" }).items.map(item => [item.questionId, ...item.duplicates.map(copy => copy.questionId)].sort().join(" ")).sort();
    };
    expect(groups()).toEqual(["o1", "p1 s1", "r1"]);
    const looked: string[] = [];
    expect(groups((left, right) => { looked.push(`${left}~${right}`); return left.replace("recrop", "same") === right.replace("recrop", "same"); })).toEqual(["o1", "p1 r1 s1"]);
    // Only questions whose wording matches have their figures compared.
    expect(looked.every(pair => /^sha256:(same|other|recrop)\d~sha256:(same|other|recrop)\d$/.test(pair))).toBe(true);
  });

  it("groups repeated figure signatures the same way as pairwise matching, including repeats within a paper", () => {
    const base = index(documentWith([choice("q", [text("下列关于图像的说法正确的是，请指出其中的对应关系")], ["甲", "乙"])]), "甲.chalklee")[0];
    const inputs = [
      ["a", "1", "a"], ["a", "2", "a"], ["b", "3", "a"], ["a", "4", "b"],
      ["c", "5", "b"], ["d", "6", "c"], ["d", "7", "c"], ["c", "8", "d"], ["d", "9", "e"]
    ];
    const make = () => inputs.map(([paper, id, figure]) => indexQuestionBankEntry({ ...base,
      path: `/w/${paper}`, relativePath: paper, questionId: id, figures: [figure] }));
    const same = (a: string, b: string) => (a === "a" || a === "b") && (b === "a" || b === "b") || (a === "d" && b === "e") || (a === "e" && b === "d");
    const pairwise = make(), indexed = make();
    assignDuplicateGroups(pairwise, same);
    assignDuplicateGroups(indexed, same, undefined, { consider() {}, keys: figure => [figure === "a" || figure === "b" ? "ab" : figure === "d" || figure === "e" ? "de" : figure] });
    const groups = (questions: IndexedQuestion[]) => questions.map(question => questions.filter(other => other.duplicateGroup === question.duplicateGroup).map(other => other.questionId).sort().join(","));
    expect(groups(indexed)).toEqual(groups(pairwise));
  });

  it("edits a question on every copy that disagrees, keeping each paper's score", async () => {
    const copies = [
      { path: "/w/甲.chalklee", questionId: "a", tags: ["函数", "易错"] },
      { path: "/w/乙.chalklee", questionId: "b", tags: ["函数", "压轴"] },
      { path: "/w/丙.chalklee", questionId: "c", tags: [] }
    ];
    const edits = questionCopyEdits(copies, { tags: ["函数", "易错"], difficulty: "medium", score: 5 });
    expect(edits).toEqual([
      { path: "/w/甲.chalklee", questionId: "a", set: { tags: ["函数", "易错"], difficulty: "medium", score: 5 } },
      { path: "/w/乙.chalklee", questionId: "b", removeTags: ["压轴"], difficulty: "medium" },
      { path: "/w/丙.chalklee", questionId: "c", removeTags: ["压轴"], difficulty: "medium" }
    ]);
    // Each copy is brought in line from what it holds when written, unsaved changes in an open paper included.
    expect(questionCopyPatch(edits[1], { tags: ["函数", "压轴", "刚加的"], difficulty: "hard", score: 4, note: null, category: null })).toEqual({ tags: ["函数", "刚加的"], difficulty: "medium" });
    expect(questionCopyPatch(edits[2], { tags: null, difficulty: null, score: null, note: null, category: null })).toEqual({});
    expect(questionCopyPatch(questionCopyEdits(copies, { tags: null })[1], { tags: ["压轴"], difficulty: null, score: null, note: null, category: null })).toEqual({ tags: null });
    // Adding a tag, changing the score or the note touches only the edited paper.
    expect(questionCopyEdits(copies, { tags: ["函数", "易错", "压轴", "新"] })).toHaveLength(1);
    expect(questionCopyEdits(copies, { score: 3 })).toHaveLength(1);
    expect(questionCopyEdits(copies, { note: "3 班错得多" })).toEqual([{ path: "/w/甲.chalklee", questionId: "a", set: { note: "3 班错得多" } }]);
    expect(questionAttributeValues({ tags: ["函数", ""], difficulty: "extreme", score: 3, note: "  讲过 " })).toEqual({ tags: ["函数"], difficulty: null, score: 3, note: "讲过", category: null });
    // 题类 is one of the three a paper counts, and anything else reads as not set.
    expect(questionAttributeValues({ category: "practice" }).category).toBe("practice");
    expect(questionAttributeValues({ category: "exercise" }).category).toBeNull();
    expect(normalizeQuestionAttributePatch({ category: "homework" })).toEqual({ category: "homework" });
    expect(normalizeQuestionAttributePatch({ category: null })).toEqual({ category: null });
    expect(() => normalizeQuestionAttributePatch({ category: "exercise" })).toThrow("题类无效。");
    // A note from the window is kept as the paper keeps it; a blank one removes the note.
    expect(normalizeQuestionAttributePatch({ note: " 3 班错得多 \n" })).toEqual({ note: "3 班错得多" });
    expect(normalizeQuestionAttributePatch({ note: "  " })).toEqual({ note: null });
    expect(() => normalizeQuestionAttributePatch({ note: 3 })).toThrow("备注格式无效。");

    const change = (edit: { path: string; questionId: string }) => ({ path: edit.path, questionId: edit.questionId, before: { difficulty: "easy" as const }, after: { difficulty: null } });
    const saved = await saveQuestionCopies(copies, { difficulty: null }, async edit => edit.questionId === "c" ? null : change(edit));
    expect(saved).toEqual({ changes: [change(copies[0]), change(copies[1])], failed: [], error: null });
    // A later paper failing keeps what was saved, and names the papers left out.
    expect(await saveQuestionCopies(copies, { tags: null }, async edit => { if (edit.questionId === "b") throw new Error("文件被占用"); return change(edit); }))
      .toEqual({ changes: [change(copies[0])], failed: ["乙", "丙"], error: "文件被占用" });
    await expect(saveQuestionCopies(copies, { tags: null }, async () => { throw new Error("文件被占用"); })).rejects.toThrow(/^文件被占用$/);
  });

  it("requires every word, ranks stem hits first and finds formulas", () => {
    expect(search(questions, { query: "反比例" }).items.map(item => item.questionId)).toEqual(["a2", "b2"]);
    expect(search(questions, { query: "反比例 经过" }).items.map(item => item.questionId)).toEqual(["a2"]);
    expect(search(questions, { query: "\\frac{k}{x}" }).items.map(item => item.questionId)).toEqual(["a2"]);
    expect(search(questions, { query: "sqrt3" }).items.map(item => item.questionId)).toEqual(["a3"]);
    // Document names match too; the copy from the matching document represents its group.
    expect(search(questions, { query: "乙卷" }).items.map(item => item.questionId).sort()).toEqual(["b1", "b2"]);
  });

  it("counts facets against the other active filters and always lists every difficulty", () => {
    const all = search(questions, { query: "" });
    expect(all.total).toBe(4);
    // b2 has its type set; the others' is read from their options. Only one has a difficulty.
    expect(all.facets.types).toEqual([{ value: QUESTION_FILTER_UNSET, count: 3 }, { value: "选择题", count: 4 }]);
    expect(all.facets.difficulties).toEqual([{ value: QUESTION_FILTER_UNSET, count: 3 }, { value: "easy", count: 1 }, { value: "fairly-easy", count: 0 }, { value: "medium", count: 0 }, { value: "hard", count: 0 }, { value: "very-hard", count: 0 }]);
    expect(all.facets.tags).toEqual([{ value: "反比例函数", count: 1 }]);
    expect(search(questions, { query: "", difficulty: "easy" }).items.map(item => item.questionId)).toEqual(["a2"]);
    expect(search(questions, { query: "", type: "填空题" }).facets.types).toEqual([{ value: QUESTION_FILTER_UNSET, count: 3 }, { value: "选择题", count: 4 }, { value: "填空题", count: 0 }]);
    // Values stay listed with a zero count when the search leaves nothing for them.
    expect(search(questions, { query: "元宵" }).facets.tags).toEqual([{ value: "反比例函数", count: 0 }]);
  });

  it("filters by the paper's year and grade, newest papers first", () => {
    const paper = (title: string, id: string, stem: string) => {
      const document = documentWith([choice(id, [text(stem)], ["1"])]);
      document.metadata.title = title;
      return document;
    };
    const papers = [
      ...index(paper("2023-2024学年第二学期期末考试 七年级英语", "e1", "Read the passage"), "英语/七年级期末.chalklee"),
      ...index(paper("2026-2027学年高三上学期开学考数学模拟卷", "m1", "已知集合"), "高三/开学考.chalklee"),
      ...index(paper("2025-2026 学年度期中考试", "m2", "解方程"), "初三/期中.chalklee")
    ];
    assignDuplicateGroups(papers);
    const all = search(papers, { query: "" });
    // Both 2026 papers tie on year and keep folder order; the 2024 paper comes last.
    expect(all.items.map(item => item.questionId)).toEqual(["m2", "m1", "e1"]);
    expect(all.facets.years).toEqual([{ value: 2026, count: 2 }, { value: 2025, count: 1 }, { value: 2024, count: 1 }]);
    expect(all.facets.grades).toEqual([{ value: 7, count: 1 }, { value: 9, count: 1 }, { value: 12, count: 1 }]);
    expect(search(papers, { query: "", year: 2026 }).items.map(item => item.questionId)).toEqual(["m2", "m1"]);
    expect(search(papers, { query: "", grade: 9, year: 2026 }).items.map(item => item.questionId)).toEqual(["m2"]);
    // Facets count under the other filters: with grade 九年级 chosen, years count only that paper.
    expect(search(papers, { query: "", grade: 9 }).facets.years).toEqual([{ value: 2026, count: 1 }, { value: 2025, count: 1 }, { value: 2024, count: 0 }]);
    // Grade names and their everyday aliases are searchable words too.
    expect(search(papers, { query: "初三" }).items.map(item => item.questionId)).toEqual(["m2"]);
    expect(search(papers, { query: "初一" }).items.map(item => item.questionId)).toEqual(["e1"]);
  });

  it("combines tags: each count is what adding that tag would show", () => {
    const tagged = index(documentWith([
      choice("t1", [text("第一题")], ["1"], { tags: ["代数式", "易错"] }),
      choice("t2", [text("第二题")], ["1"], { tags: ["代数式"] }),
      choice("t3", [text("第三题")], ["1"], { tags: ["易错", "压轴"] })
    ]), "专题.chalklee");
    assignDuplicateGroups(tagged);
    expect(search(tagged, { query: "" }).facets.tags).toEqual([{ value: "代数式", count: 2 }, { value: "易错", count: 2 }, { value: "压轴", count: 1 }]);
    const both = search(tagged, { query: "", tags: ["代数式", "易错"] });
    expect(both.items.map(item => item.questionId)).toEqual(["t1"]);
    const one = search(tagged, { query: "", tags: ["易错"] });
    expect(one.items.map(item => item.questionId)).toEqual(["t1", "t3"]);
    expect(one.facets.tags).toEqual([{ value: "代数式", count: 1 }, { value: "易错", count: 2 }, { value: "压轴", count: 1 }]);
  });

  it("filters by tag-tree conditions, any or every, and counts each question once per group", () => {
    const tagged = index(documentWith([
      choice("f1", [text("二次函数的图象")], ["1"], { tags: ["二次函数", "易错题"] }),
      choice("f2", [text("反比例函数")], ["1"], { tags: ["反比例函数", "二次函数", "初三"] }),
      choice("f3", [text("四边形")], ["1"], { tags: ["四边形", "压轴题"] }),
      choice("f4", [text("新定义")], ["1"], { tags: ["新定义"] }),
      choice("f5", [text("没有标签")], ["1"], { tags: ["2024"] })
    ]), "专题.chalklee");
    assignDuplicateGroups(tagged);
    const tagTree = { groups: [
      { id: "k", name: "知识点", children: [{ id: "fn", name: "函数", children: ["二次函数", "反比例函数"] }, "四边形"] },
      { id: "u", name: "用途", children: ["易错题", "压轴题", "课堂例题"] }
    ], tags: [] as string[] };
    const run = (request: Parameters<typeof searchQuestionBank>[1]) => searchQuestionBank(tagged, request, { root: "/w", revision: 1, status, tagTree });
    const ids = (request: Parameters<typeof searchQuestionBank>[1]) => run(request).items.map(item => item.questionId);
    const functions = ["二次函数", "反比例函数"];
    expect(ids({ query: "", tagUnits: [functions, ["压轴题"]] })).toEqual(["f1", "f2", "f3"]);
    expect(ids({ query: "", tagUnits: [functions, ["易错题"]], tagMatch: "all" })).toEqual(["f1"]);
    // A group met by any of its tags is not asked for all of them.
    expect(ids({ query: "", tagUnits: [functions], tagMatch: "all" })).toEqual(["f1", "f2"]);
    // A group without tags matches nothing; year and grade tags do not make a question tagged.
    expect(ids({ query: "", tagUnits: [[]] })).toEqual([]);
    expect(ids({ query: "", untagged: true })).toEqual(["f5"]);

    // Tree counts ignore the tag conditions but follow the search, one per question per group.
    const counts = run({ query: "", tagUnits: [["压轴题"]] }).facets.tagTree!;
    expect(counts).toMatchObject({ all: 5, untagged: 1 });
    // Every tag in use, grouped or not; year and grade tags count under their own filters.
    expect([...counts.used].sort()).toEqual(["二次函数", "反比例函数", "四边形", "压轴题", "新定义", "易错题"].sort());
    expect(Object.fromEntries(counts.groups.map(entry => [entry.value, entry.count]))).toEqual({ k: 3, fn: 2, u: 2 });
    expect(Object.fromEntries(counts.tags.map(entry => [entry.value, entry.count]))).toMatchObject({ 二次函数: 2, 反比例函数: 1, 新定义: 1 });
    expect(run({ query: "函数" }).facets.tagTree).toMatchObject({ all: 2, untagged: 0 });
    // Without a known tree, nothing extra is reported.
    expect(search(tagged, { query: "" }).facets.tagTree).toBeUndefined();
    // IPC input is bounded and keeps empty units so an empty group still matches nothing.
    expect(normalizeQuestionBankRequest({ query: "", tagUnits: [["a", "a", 3], "x", []], tagMatch: "every", untagged: "yes" }))
      .toMatchObject({ tagUnits: [["a"], [], []], tagMatch: "any", untagged: false });
  });

  it("lets a grade or year tag set that question's grade or year, ahead of the paper", () => {
    const review = documentWith([
      choice("r1", [text("复习一")], ["1"], { tags: ["初三", "2024年", "代数式"] }),
      choice("r2", [text("复习二")], ["1"], { tags: ["中考"] }),
      choice("r3", [text("复习三")], ["1"])
    ]);
    review.metadata.title = "2026 七年级期末复习";
    const questions = index(review, "复习.chalklee");
    assignDuplicateGroups(questions);
    expect(questions.map(question => [question.questionId, question.years, question.grades])).toEqual([
      ["r1", [2024], [9]], ["r2", [2026], [7]], ["r3", [2026], [7]]
    ]);
    const all = search(questions, { query: "" });
    // Grade and year tags count under those filters, not as tags; 中考 names an exam and stays a tag.
    expect(all.facets.tags.map(tag => tag.value)).toEqual(["代数式", "中考"]);
    expect(search(questions, { query: "", grade: 9 }).items.map(item => item.questionId)).toEqual(["r1"]);
    expect(search(questions, { query: "", year: 2026 }).items.map(item => item.questionId)).toEqual(["r2", "r3"]);
  });

  it("takes a question's year and grade from its own citation before its paper's, and its tags before both", () => {
    const review = documentWith([
      choice("c1", [text("一")], ["1"], { citation: "2018 蛟川二模" }),
      choice("c2", [text("二")], ["1"], { citation: "2024 哈尔滨69中八上期中" }),
      choice("c3", [text("三")], ["1"], { citation: "2019 上海中考", tags: ["2020年", "高一"] }),
      choice("c4", [text("四")], ["1"], { citation: "18 宁波期末" }),
      choice("c5", [text("五")], ["1"], { citation: "人教版课本" }),
      choice("c6", [text("六")], ["1"])
    ]);
    review.metadata.title = "2026 七年级期末复习";
    const questions = index(review, "复习.chalklee");
    expect(questions.map(question => [question.questionId, question.years, question.grades, question.autoContext])).toEqual([
      ["c1", [2018], [7], { years: [2018], grades: [7] }],
      ["c2", [2024], [8], { years: [2024], grades: [8] }],
      ["c3", [2020], [10], { years: [2019], grades: [9] }],
      ["c4", [2018], [7], { years: [2018], grades: [7] }],
      ["c5", [2026], [7], { years: [2026], grades: [7] }],
      ["c6", [2026], [7], { years: [2026], grades: [7] }]
    ]);
    expect(questionCitationContext("2025-2026 学年 五星学霸一上", 2027)).toEqual({ years: [2026, 2025], grades: [1] });
    expect(questionCitationContext("98 全国卷", 2027)).toEqual({ years: [1998], grades: [] });
    // A school year in two digits takes its half.
    expect(questionCitationContext("25-26八年级下·陕西西安·期中", 2027)).toEqual({ years: [2026], grades: [8] });
    expect(questionCitationContext("25-26八年级上·广东广州·期末", 2027)).toEqual({ years: [2025], grades: [8] });
    expect(questionCitationContext("2026·湖南·模拟预测", 2027)).toEqual({ years: [2026], grades: [] });
    expect(questionCitationContext("2018 上海一模", 2027)).toEqual({ years: [2018], grades: [] });
  });
});

describe("paper year and grade", () => {
  it("reads exam years from titles the way teachers name papers", () => {
    const year = (text: string) => questionPaperYears(text, 2027);
    expect(year("2025—2026学年第二学期六月质量监测")).toEqual([2026]);
    expect(year("2026-2027学年高三上学期开学考数学模拟卷")).toEqual([2026]);
    expect(year("2025一2026学年宝安中学（集团）初中部九年级下")).toEqual([2026]);
    expect(year("2025-2026 学年度初三第三次模拟考试")).toEqual([2026]);
    expect(year("2025-2026学年第一学期十一月月考")).toEqual([2025]);
    expect(year("2025-2026学年期中考试")).toEqual([2026, 2025]);
    expect(year("哈尔滨市第六十九中学校 2025--2026 学年度（下）学期")).toEqual([2026]);
    expect(year("2023-2024深圳高级中学七年级（上）期末")).toEqual([2023]);
    expect(year("2026.3深中九下开学考")).toEqual([2026]);
    expect(year("2026年中考数学真题")).toEqual([2026]);
    expect(year("育才教育集团 2023-2024 第二学期初二年级期中考试")).toEqual([2024]);
    expect(year("二元一次方程组")).toEqual([]);
    expect(year("3050 年的作文")).toEqual([]);
  });

  it("reads grades in their official and everyday names", () => {
    expect(questionPaperGrades("九年级  英语试卷")).toEqual([9]);
    expect(questionPaperGrades("2025-2026 学年度初三第三次模拟考试")).toEqual([9]);
    expect(questionPaperGrades("育才教育集团 第二学期初二年级期中考试")).toEqual([8]);
    expect(questionPaperGrades("沪教牛津版深圳七下期中语法填空")).toEqual([7]);
    expect(questionPaperGrades("2026-2027学年高三上学期开学考")).toEqual([12]);
    expect(questionPaperGrades("高中一年级 期末")).toEqual([10]);
    expect(questionPaperGrades("小学五年级口算")).toEqual([5]);
    expect(questionPaperGrades("2026年中考数学")).toEqual([9]);
    expect(questionPaperGrades("七年级期中考试")).toEqual([7]);
    expect(questionPaperGrades("高中数学提高三角函数专题")).toEqual([]);
    expect(questionPaperGrades("人大附中初中英语语法填空百题")).toEqual([]);
  });

  it("prefers the paper's own title and opening lines, then its file name and folders", () => {
    const document = documentWith([
      { type: "paragraph", attrs: { id: "p1" }, content: [text("2025—2026学年第二学期六月质量监测")] },
      { type: "paragraph", attrs: { id: "p2" }, content: [text("九年级 英语试卷")] },
      choice("q1", [text("题目")], ["1"])
    ]);
    document.metadata.title = "文字版word";
    expect(questionPaperContext(document, "高三/2024/卷.chalklee")).toEqual({ years: [2026], grades: [9] });
    const bare = documentWith([choice("q1", [text("题目")], ["1"])]);
    expect(questionPaperContext(bare, "初三/2025年/一模.chalklee")).toEqual({ years: [2025], grades: [9] });
    expect(questionPaperContext(bare, "练习.chalklee")).toEqual({ years: [], grades: [] });
  });

  it("reads a primary grade shortened as 一上 or 二下 in file and folder names only", () => {
    const bare = documentWith([choice("q1", [text("题目")], ["1"])]);
    expect(questionPaperContext(bare, "小学报/一上五星学霸（25-50）.chalklee").grades).toEqual([1]);
    expect(questionPaperContext(bare, "26秋 一上小数报（苏教版）A4.chalklee").grades).toEqual([1]);
    expect(questionPaperContext(bare, "三下/口算.chalklee").grades).toEqual([3]);
    expect(questionPaperContext(bare, "数学2上期末.chalklee").grades).toEqual([2]);
    expect(questionPaperContext(bare, "一上午练习.chalklee").grades).toEqual([]);
    expect(questionPaperContext(bare, "统一下载/练习.chalklee").grades).toEqual([]);
    expect(questionPaperContext(bare, "2026下学期/练习.chalklee").grades).toEqual([]);
    expect(questionPaperContext(bare, "2026-2027学年高三上学期开学考.chalklee").grades).toEqual([12]);
    expect(questionPaperContext(bare, "深圳高级中学2022-2023学年高一下.chalklee").grades).toEqual([10]);
    const said = documentWith([{ type: "paragraph", attrs: { id: "p1" }, content: [text("先看一下图")] }, choice("q1", [text("题目")], ["1"])]);
    said.metadata.title = "二下单元练习";
    expect(questionPaperContext(said, "练习.chalklee").grades).toEqual([]);
  });

  it("uses the year and grade set in document properties over what the paper says", () => {
    const document = documentWith([choice("q1", [text("题目")], ["1"])]);
    document.metadata.title = "2025-2026学年第二学期 九年级期中";
    document.metadata.year = 2024;
    expect(questionPaperContext(document, "高三/卷.chalklee")).toEqual({ years: [2024], grades: [9] });
    document.metadata.grade = 8;
    expect(questionPaperContext(document, "高三/卷.chalklee")).toEqual({ years: [2024], grades: [8] });
  });

  it("says where an exam paper comes from as a citation, the rest of its file's name left out", () => {
    const cite = (name: string) => questionPaperCitation(name, { latestYear: 2027 });
    expect(cite("精品解析：浙江宁波市蛟川书院2024-2025学年八年级上学期期中考试数学试卷（解析版）(1)")).toBe("2024 宁波蛟川八上期中");
    expect(cite("江南区2023-2024七年级（下）期末英语试卷")).toBe("2024 江南区七下期末");
    expect(cite("九上2024-2025实验中学期中卷及答案")).toBe("2024 实验中学九上期中");
    expect(cite("2026.4.2西湖区12校联考一模+答案")).toBe("2026 西湖12校联考一模");
    expect(cite("2025-2026学年度明德学校第三次模拟考试数学试卷")).toBe("2026 明德三模");
    expect(cite("浙江省杭州市2024年中考数学试题（含答案）")).toBe("2024 杭州中考");
    expect(cite("北京市海淀区2023-2024学年高三上学期期末数学试卷")).toBe("2023 北京海淀高三上期末");
    expect(cite("2025_高考_化学_湖南_原卷版[example.com]")).toBe("2025 湖南高考");
    expect(cite("2023年高考数学(全国甲卷)文科数学(含答案及详细解析)")).toBe("2023 全国甲卷");
    expect(cite("2024 年普通高中学业水平选择性考试（江苏卷）")).toBe("2024 江苏卷");
    expect(cite("2022新高考2(海南,辽宁,重庆)")).toBe("2022 新高考2卷");
  });

  it("says a school as teachers write it before a question", () => {
    const cite = (name: string) => questionPaperCitation(name, { latestYear: 2027 });
    expect(cite("哈尔滨市第六十九中学校 2025--2026 学年度（下）学期 七年级期中测试数学学科试题")).toBe("2026 哈尔滨69中七下期中");
    expect(cite("深圳市第二高级中学2024年七年级下学期期末")).toBe("2024 深圳二高七下期末");
    expect(cite("西安铁一中学2024年九年级一模")).toBe("2024 西安铁一中九年级一模");
    expect(cite("黑龙江省哈尔滨市爱建学校2025-2026学年下学期九年级数学5月中考模拟试题(1)")).toBe("2026 哈尔滨爱建中考模拟");
    expect(cite("上海市浦东新区建平中学2024学年第一学期八年级期中")).toBe("2024 上海浦东建平中学八上期中");
    expect(cite("2024.11福田区外国语学校九上期中")).toBe("2024 福田外国语九上期中");
    // Where the name alone would say a city or a region, its 中学 or 区 stays.
    expect(cite("深圳中学2024年七年级下学期期末")).toBe("2024 深圳中学七下期末");
    expect(cite("江南区2023-2024七年级（下）期末英语试卷")).toBe("2024 江南区七下期末");
    expect(cite("大兴安岭地区2024年中考")).toBe("2024 大兴安岭地区中考");
  });

  it("gives no citation where a file is not one exam with its year and place", () => {
    const cite = (name: string) => questionPaperCitation(name, { latestYear: 2027 });
    for (const name of ["期中复习讲义", "2024期中", "七年级上册期末试卷2024", "2025年春季学期期末质量检测", "初三数学2024年中考真题汇编",
      "2026中考语法填空真题汇编90篇--练习版", "实验中学八下期中完形填空专项", "人教版七年级上册第一单元测试卷", "二元一次方程组 · 精讲与练习", "函数-1-一次函数"]) {
      expect(cite(name), name).toBeNull();
    }
    // Without a year of its own, it takes the one its title names.
    expect(questionPaperCitation("明德八下期中含答案", { year: 2025 })).toBe("2025 明德八下期中");
  });

  it("reads the citation from the file's name, else the paper's title, and the teacher's comes first", () => {
    const document = documentWith([
      { type: "paragraph", attrs: { id: "p1" }, content: [text("明德学校2026-2027学年度上学期")] },
      { type: "paragraph", attrs: { id: "p2" }, content: [text("期中考试初三数学试卷")] },
      choice("q1", [text("题目")], ["1"])
    ]);
    document.metadata.title = "明德学校2026-2027学年度上学期";
    expect(questionPaperCitationOf(document, "数学/卷.chalklee")).toBe("2026 明德初三上期中");
    expect(questionPaperCitationOf(document, "数学/2025年西湖区九上期末.chalklee")).toBe("2025 西湖区九上期末");
    expect(questionPaperCitationOf(document, "收录题目/2026年11月.chalklee")).toBeNull();
    document.metadata.citation = "2026 明德初三期中";
    expect(questionPaperCitationOf(document, "数学/2025年西湖区九上期末.chalklee")).toBe("2026 明德初三期中");
  });
});

describe("solution completeness and AI review filter", () => {
  const answerRegion = (id: string, body: unknown, origin?: string) => ({
    type: "questionAnswer", attrs: { id: `${id}_ans`, ...(origin ? { origin } : {}) }, content: [paragraph(`${id}_ap`, body)]
  });
  const analysisRegion = (id: string, body: unknown, origin?: string) => ({
    type: "questionAnalysis", attrs: { id: `${id}_ana`, ...(origin ? { origin } : {}) }, content: [paragraph(`${id}_anp`, body)]
  });
  const plainQuestion = (id: string, stem: string, extra: unknown[] = [], typeName?: string) => ({
    type: "question", attrs: { id, ...(typeName ? { typeName } : {}), number: { mode: "auto" } },
    content: [{ type: "questionStem", attrs: { id: `${id}_stem` }, content: [paragraph(`${id}_p`, text(stem))] }, ...extra]
  });

  it("classifies complete, missing-answer, missing-analysis, AI-written, image-only answers, groups and writing", () => {
    const doc = documentWith([
      // Complete (human)
      plainQuestion("q_full", "完整题", [answerRegion("q_full", text("A")), analysisRegion("q_full", text("解析"))]),
      // Complete (AI written): counts as both complete and ai
      plainQuestion("q_ai", "AI 补的题", [answerRegion("q_ai", text("B"), "ai"), analysisRegion("q_ai", text("AI 解析"), "ai")]),
      // Answer only: missing analysis, not missing answer
      plainQuestion("q_ans_only", "有答案没解析", [answerRegion("q_ans_only", text("C"))]),
      // Empty: missing both
      plainQuestion("q_empty", "空白题"),
      // Image-only answer & analysis: counts as complete
      plainQuestion("q_img", "作图题", [
        answerRegion("q_img", { type: "imageInline", attrs: { id: "q_img_a", assetId: "a1" } }),
        analysisRegion("q_img", { type: "imageInline", attrs: { id: "q_img_an", assetId: "a2" } })
      ]),
      // Writing: neither missing nor complete
      plainQuestion("q_writing", "写一篇记叙文", [], "作文"),
      // Group with one sub missing answer
      {
        type: "questionGroup", attrs: { id: "g_miss", number: { mode: "auto" } },
        content: [
          { type: "questionMaterial", attrs: { id: "gm1" }, content: [paragraph("gmp1", text("阅读材料一"))] },
          { type: "subQuestionList", attrs: { id: "gs1" }, content: [
            plainQuestion("g_miss_s1", "小题1", [answerRegion("g_miss_s1", text("A")), analysisRegion("g_miss_s1", text("解"))]),
            plainQuestion("g_miss_s2", "小题2")
          ] }
        ]
      },
      // Group with summary answer & analysis counts as complete for all subquestions
      {
        type: "questionGroup", attrs: { id: "g_sum", number: { mode: "auto" } },
        content: [
          { type: "questionMaterial", attrs: { id: "gm2" }, content: [paragraph("gmp2", text("阅读材料二"))] },
          { type: "subQuestionList", attrs: { id: "gs2" }, content: [plainQuestion("g_sum_s1", "小题1"), plainQuestion("g_sum_s2", "小题2")] },
          answerRegion("g_sum", text("1. A 2. B")),
          analysisRegion("g_sum", text("汇总解析"))
        ]
      }
    ]);
    const questions = index(doc, "测试.chalklee");
    assignDuplicateGroups(questions);

    const ids = (solution?: "complete" | "missing-answer" | "missing-analysis" | "ai") =>
      search(questions, { query: "", ...(solution ? { solution } : {}) }).items.map(item => item.questionId);

    expect(ids("complete").sort()).toEqual(["g_sum", "q_ai", "q_full", "q_img"]);
    expect(ids("missing-answer").sort()).toEqual(["g_miss", "q_empty"]);
    expect(ids("missing-analysis").sort()).toEqual(["g_miss", "q_ans_only", "q_empty"]);
    expect(ids("ai")).toEqual(["q_ai"]);

    const all = search(questions, { query: "" });
    expect(all.facets.showSolutions).toBe(true);
    expect(all.facets.solutions).toEqual([
      { value: "complete", count: 4 },
      { value: "missing-answer", count: 2 },
      { value: "missing-analysis", count: 3 },
      { value: "ai", count: 1 }
    ]);
  });

  it("hides the solution filter row when every question is complete and none carries unchecked AI marks", () => {
    const doc = documentWith([
      plainQuestion("q1", "第一题", [answerRegion("q1", text("A")), analysisRegion("q1", text("解析"))]),
      plainQuestion("q2", "第二题", [answerRegion("q2", text("B")), analysisRegion("q2", text("解析"))])
    ]);
    const questions = index(doc, "全齐.chalklee");
    assignDuplicateGroups(questions);
    expect(search(questions, { query: "" }).facets.showSolutions).toBe(false);
    // Keep visible if a restored tab actively filters by solution.
    expect(search(questions, { query: "", solution: "ai" }).facets.showSolutions).toBe(true);
  });

  it("judges duplicate copies by the copy shown on the card", () => {
    const completeCopy = documentWith([plainQuestion("a1", "已知二次函数图像经过原点且开口向上求解析式", [answerRegion("a1", text("A")), analysisRegion("a1", text("解析"))])]);
    const emptyCopy = documentWith([plainQuestion("b1", "已知二次函数图像经过原点且开口向上求解析式")]);
    const questions = [...index(completeCopy, "完整卷.chalklee"), ...index(emptyCopy, "空白卷.chalklee")];
    assignDuplicateGroups(questions);
    // Default view prefers the complete copy.
    expect(search(questions, { query: "", solution: "complete" }).items.map(item => item.relativePath)).toEqual(["完整卷.chalklee"]);
    expect(search(questions, { query: "", solution: "missing-answer" }).items).toEqual([]);
    // Searching by the empty paper's name shows that paper's copy.
    expect(search(questions, { query: "空白卷", solution: "missing-answer" }).items.map(item => item.relativePath)).toEqual(["空白卷.chalklee"]);
  });

  it("prefers image-only answers over empty copies and surfaces unchecked AI copies under the AI filter", () => {
    const stem = "如图在直角三角形中作出斜边上的高并求其长度";
    const imageAnswerPaper = documentWith([plainQuestion("img1", stem, [
      answerRegion("img1", { type: "imageInline", attrs: { id: "i_a", assetId: "a1" } }),
      analysisRegion("img1", { type: "imageInline", attrs: { id: "i_an", assetId: "a2" } })
    ])]);
    const emptyPaper = documentWith([plainQuestion("emp1", stem)]);
    const imgGroup = [...index(emptyPaper, "甲空白.chalklee"), ...index(imageAnswerPaper, "乙图答.chalklee")];
    assignDuplicateGroups(imgGroup);
    expect(search(imgGroup, { query: "" }).items.map(item => item.relativePath)).toEqual(["乙图答.chalklee"]);

    // Original complete copy is preferred by default, yet filtering "AI 写的" still surfaces the other copy's unchecked AI answer.
    const originalPaper = documentWith([plainQuestion("orig1", "已知一次函数经过一三象限求参数范围", [
      answerRegion("orig1", text("k > 0")),
      analysisRegion("orig1", text("原卷解析"))
    ])]);
    const aiCopyPaper = documentWith([plainQuestion("ai1", "已知一次函数经过一三象限求参数范围", [
      answerRegion("ai1", text("k > 0"), "ai"),
      analysisRegion("ai1", text("AI 解析"), "ai")
    ])]);
    const mixed = [...index(aiCopyPaper, "周测.chalklee"), ...index(originalPaper, "真题.chalklee")];
    assignDuplicateGroups(mixed);
    expect(search(mixed, { query: "" }).items.map(item => item.relativePath)).toEqual(["真题.chalklee"]);
    const aiOnly = search(mixed, { query: "", solution: "ai" });
    expect(aiOnly.items.map(item => item.relativePath)).toEqual(["周测.chalklee"]);
    expect(aiOnly.facets.solutions.find(entry => entry.value === "ai")?.count).toBe(1);
  });

  it("sorts search results by recent updates, year, difficulty and document order", () => {
    const oldPaper = documentWith([
      choice("o1", [text("旧卷第一题")], ["1"], { difficulty: "hard", tags: ["2024"] }),
      choice("o2", [text("旧卷第二题")], ["1"], { difficulty: "easy", tags: ["2024"] })
    ]);
    const newPaper = documentWith([
      choice("n1", [text("新卷第一题")], ["1"], { difficulty: "medium", tags: ["2026"] }),
      choice("n2", [text("新卷未定难度题")], ["1"]),
      choice("n3", [text("新卷压轴题")], ["1"], { difficulty: "very-hard", tags: ["2026"] })
    ]);
    const questions = [...index(oldPaper, "A旧卷.chalklee"), ...index(newPaper, "B新卷.chalklee")];
    assignDuplicateGroups(questions);
    const modifiedAt: Record<string, number> = { "/w/A旧卷.chalklee": 1000, "/w/B新卷.chalklee": 5000 };
    const run = (sort: "recent" | "year-desc" | "difficulty-asc" | "difficulty-desc" | "document") =>
      searchQuestionBank(questions, { query: "", sort }, { root: "/w", revision: 1, status, documentModifiedAt: filePath => modifiedAt[filePath] ?? 0 }).items.map(item => item.questionId);

    expect(run("recent")).toEqual(["n1", "n2", "n3", "o1", "o2"]);
    expect(run("year-desc")).toEqual(["n1", "n3", "o1", "o2", "n2"]);
    expect(run("difficulty-asc")).toEqual(["o2", "n1", "o1", "n3", "n2"]);
    expect(run("difficulty-desc")).toEqual(["n3", "o1", "n1", "o2", "n2"]);
    expect(run("document")).toEqual(["o1", "o2", "n1", "n2", "n3"]);
  });

  it("filters by folders (including subfolders), shows the copy inside the chosen folder and computes deduplicated folder facets", () => {
    const mathMock = documentWith([
      plainQuestion("m1", "已知二次函数经过点 A 求解析式", [answerRegion("m1", text("y=x^2")), analysisRegion("m1", text("代入求解"))]),
      plainQuestion("m2", "直角三角形斜边长计算", [answerRegion("m2", text("5")), analysisRegion("m2", text("勾股定理"))])
    ]);
    const mathDirect = documentWith([
      plainQuestion("d1", "整式因式分解基础练习", [answerRegion("d1", text("(x-1)(x+1)")), analysisRegion("d1", text("平方差"))])
    ]);
    const physics = documentWith([
      // Duplicate of m1, less complete than mathMock so mathMock wins without folder filter.
      plainQuestion("p1", "已知二次函数经过点 A 求解析式"),
      plainQuestion("p2", "欧姆定律电流与电压关系", [answerRegion("p2", text("I=U/R"), "ai")])
    ]);
    const rootPaper = documentWith([
      plainQuestion("r1", "根目录综合试题")
    ]);
    const questions = [
      ...index(mathMock, "初三/数学/一模.chalklee"),
      ...index(mathDirect, "初三/直属卷.chalklee"),
      ...index(physics, "初三/物理/期中.chalklee"),
      ...index(rootPaper, "根目录.chalklee")
    ];
    assignDuplicateGroups(questions);

    // Without folder filter: m1 deduplicates with p1 (total 5 questions: m1, m2, d1, p2, r1).
    const all = search(questions, { query: "" });
    expect(all.total).toBe(5);
    expect(all.facets.folders).toEqual([
      { value: "初三", count: 4 },
      { value: "初三/数学", count: 2 },
      { value: "初三/物理", count: 2 }
    ]);

    // Filtering by 初三/物理 shows p1's copy in 初三/物理 (not the 初三/数学 copy), while folder facets keep counts of other folders.
    const inPhysics = search(questions, { query: "", folders: ["初三/物理"] });
    expect(inPhysics.items.map(item => item.relativePath)).toEqual(["初三/物理/期中.chalklee", "初三/物理/期中.chalklee"]);
    expect(inPhysics.items.map(item => item.questionId).sort()).toEqual(["p1", "p2"]);
    expect(inPhysics.facets.folders).toEqual([
      { value: "初三", count: 4 },
      { value: "初三/数学", count: 2 },
      { value: "初三/物理", count: 2 }
    ]);

    // Parent folder includes subfolders and direct documents, deduplicating m1/p1 once.
    const inGrade9 = search(questions, { query: "", folders: ["初三"] });
    expect(inGrade9.total).toBe(4);

    // Multi-folder filter matches questions in either folder.
    const multi = search(questions, { query: "", folders: ["初三/数学", "初三/物理"] });
    expect(multi.total).toBe(3);

    // AI solution filter counts only folders containing matching AI copies.
    const aiOnly = search(questions, { query: "", solution: "ai" });
    expect(aiOnly.total).toBe(1);
    expect(aiOnly.facets.folders).toEqual([
      { value: "初三", count: 1 },
      { value: "初三/数学", count: 0 },
      { value: "初三/物理", count: 1 }
    ]);

    // Untrusted folder paths are normalized and traversal segments rejected.
    expect(normalizeQuestionBankRequest({ query: "", folders: ["/初三\\数学/", "../越界", ".", "初三/数学"] }).folders).toEqual(["初三/数学"]);
  });
});
