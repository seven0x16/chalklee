import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { EditorState, Selection } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import { ChalkLeeDocumentNode, ChalkLeeHeadingNode, ChalkLeeParagraphNode } from "./extensions/nodes";
import { ChalkLeeBoxNode } from "./extensions/boxNodes";
import { chalkLeeStructuralExtensions } from "./extensions/questionNodes";
import {
  chalkLeeBlockTypeName, chalkLeeBlockTypeOf, chalkLeeBlockTypesTransaction, chalkLeeCategoryBulkTransaction,
  chalkLeeTypeCoverage, chalkLeeTypeGaps
} from "./typeCoverage";

const schema = getSchema([
  StarterKit.configure({ document: false, paragraph: false, heading: false }),
  ChalkLeeDocumentNode, ChalkLeeParagraphNode, ChalkLeeHeadingNode, ChalkLeeBoxNode, ...chalkLeeStructuralExtensions
]);
const text = (id: string, words: string) => schema.nodes.paragraph.create({ id }, schema.text(words));
const heading = (id: string, level: number, words: string) => schema.nodes.heading.create({ id, level }, schema.text(words));
const list = (id: string, kind: "ordered" | "bullet", words: string) => schema.nodes.paragraph.create({ id, listType: kind }, schema.text(words));
const question = (id: string, category?: string) => schema.nodes.question.create(
  { id, number: { mode: "auto" }, ...(category ? { category } : {}) },
  schema.nodes.questionStem.create({ id: `${id}_stem` }, text(`${id}_body`, `第 ${id} 题`))
);
const doc = (content: Parameters<typeof schema.nodes.doc.create>[1]) => schema.nodes.doc.create(null, content);
/** A state with the caret where a teacher would have it — at the start of the paper. */
const stateOf = (document: ReturnType<typeof doc>) => EditorState.create({ doc: document, selection: Selection.atStart(document) });

const words = (document: ReturnType<typeof doc>) => {
  const found: string[] = [];
  document.descendants(node => { if (node.isTextblock) found.push(node.textContent); });
  return found;
};
const types = (document: ReturnType<typeof doc>) => {
  const found: string[] = [];
  document.forEach(node => { const type = chalkLeeBlockTypeOf(node); if (type) found.push(type); });
  return found;
};

describe("段落类型 coverage", () => {
  it("counts every paragraph type, the lists beside them", () => {
    const document = doc([
      heading("h1", 1, "一、二次根式"), heading("h2", 2, "（一）最简二次根式"),
      text("p", "正文一段。"), list("o", "ordered", "第一条"), list("b", "bullet", "一个点")
    ]);
    expect(chalkLeeTypeCoverage(document).counts).toEqual({
      "heading-1": 1, "heading-2": 1, "heading-3": 0, "heading-4": 0, "heading-5": 0, "heading-6": 0,
      paragraph: 1, ordered: 1, bullet: 1
    });
    expect(types(document)).toEqual(["heading-1", "heading-2", "paragraph", "ordered", "bullet"]);
  });

  it("reads the numbering a body paragraph carries as the level it would be", () => {
    const document = doc([
      text("a", "一、二次根式的加减"), text("b", "（一）最简二次根式"), text("c", "1. 同类二次根式"),
      text("d", "（1）合并的方法"), text("e", "①先化简")
    ]);
    expect(chalkLeeTypeCoverage(document).suggestions.map(({ words, value, reason }) => ({ words, value, reason }))).toEqual([
      { words: "一、二次根式的加减", value: "heading-1", reason: "「一、」开头的编号" },
      { words: "（一）最简二次根式", value: "heading-2", reason: "「（一）」开头的编号" },
      { words: "1. 同类二次根式", value: "heading-3", reason: "「1.」开头的编号" },
      { words: "（1）合并的方法", value: "heading-4", reason: "「（1）」开头的编号" },
      { words: "①先化简", value: "heading-5", reason: "「①」开头的编号" }
    ]);
  });

  it("takes a short unnumbered line for a head of the section it is in, and leaves sentences alone", () => {
    const document = doc([
      heading("h1", 1, "一、二次根式"), text("a", "学习目标"),
      text("b", "这就是一段完整的正文，用来告诉学生这一节要做什么。"),
      text("c", "例题3 计算下列各式的值"), text("d", "（二）课后作业")
    ]);
    expect(chalkLeeTypeCoverage(document).suggestions.map(({ words, value, reason }) => ({ words, value, reason }))).toEqual([
      // 上一节是标题 1，没有编号的小标题就与它同级。
      { words: "学习目标", value: "heading-1", reason: "短行、没有句末标点" },
      // 「例题3」开头的一行是题，不是标题；有句号的一行是句子。
      { words: "（二）课后作业", value: "heading-2", reason: "「（一）」开头的编号" }
    ]);
  });

  it("counts the questions and which kind each one says it is", () => {
    const document = doc([
      question("a", "example"), question("b", "practice"), question("c"),
      schema.nodes.box.create({ id: "box", label: "随堂练习" }, [question("d", "homework"), question("e")])
    ]);
    const coverage = chalkLeeTypeCoverage(document);
    expect(coverage.questions).toEqual({ total: 5, byCategory: { example: 1, practice: 1, homework: 1 }, unset: 2 });
    expect(coverage.objects).toEqual({ box: 1, table: 0, image: 0, other: 0 });
    expect(chalkLeeTypeGaps(coverage)).toBe(2);
  });

  it("names the types as the menu does", () => {
    expect(["heading-1", "heading-6", "paragraph", "ordered", "bullet"].map(type => chalkLeeBlockTypeName(type as never)))
      .toEqual(["标题 1", "标题 6", "正文", "有序列表", "无序列表"]);
  });
});

describe("段落类型 set in one step", () => {
  it("makes headings of the paragraphs it is given and keeps their words", () => {
    const document = doc([text("a", "一、二次根式"), text("b", "正文一段。")]);
    const suggestions = chalkLeeTypeCoverage(document).suggestions;
    const transaction = chalkLeeBlockTypesTransaction(stateOf(document), suggestions.map(({ position, value }) => ({ position, value })))!;
    const after = stateOf(document).apply(transaction).doc;
    expect(types(after)).toEqual(["heading-1", "paragraph"]);
    expect(words(after)).toEqual(["一、二次根式", "正文一段。"]);
    // 建议用掉之后，清单里就没有待确认的段了。
    expect(chalkLeeTypeCoverage(after).suggestions).toEqual([]);
  });

  it("sets a heading back to body text and a paragraph into a list", () => {
    const document = doc([heading("h", 2, "学习目标"), text("p", "正文")]);
    const paragraphAt = document.child(0).nodeSize;
    const back = chalkLeeBlockTypesTransaction(stateOf(document), [{ position: 0, value: "paragraph" }])!;
    expect(types(stateOf(document).apply(back).doc)).toEqual(["paragraph", "paragraph"]);
    const listed = chalkLeeBlockTypesTransaction(stateOf(document), [{ position: paragraphAt, value: "bullet" }])!;
    expect(types(stateOf(document).apply(listed).doc)).toEqual(["heading-2", "bullet"]);
    expect((stateOf(document).apply(listed).doc.child(1).attrs as Record<string, unknown>).listType).toBe("bullet");
  });

  it("changes nothing when there is nothing to change", () => {
    const document = doc([text("p", "正文")]);
    expect(chalkLeeBlockTypesTransaction(stateOf(document), [])).toBeNull();
  });
});

describe("题类一次设好", () => {
  it("marks the questions without a kind, leaving those that say their kind", () => {
    const document = doc([question("a", "example"), question("b"), question("c")]);
    const transaction = chalkLeeCategoryBulkTransaction(stateOf(document), "practice")!;
    const after = stateOf(document).apply(transaction).doc;
    expect([0, 1, 2].map(index => after.child(index).attrs.category)).toEqual(["example", "practice", "practice"]);
    expect(chalkLeeTypeCoverage(after).questions).toEqual({ total: 3, byCategory: { example: 1, practice: 2, homework: 0 }, unset: 0 });
    expect(chalkLeeCategoryBulkTransaction(stateOf(after), "practice")).toBeNull();
  });

  it("clears a manual number so the category it is given names the question", () => {
    const manual = schema.nodes.question.create({ id: "m", number: { mode: "fixed", label: "3" } },
      schema.nodes.questionStem.create({ id: "m_stem" }, text("m_body", "第 m 题")));
    const before = stateOf(doc([manual]));
    const after = before.apply(chalkLeeCategoryBulkTransaction(before, "practice")!).doc;
    expect(after.child(0).attrs).toMatchObject({ category: "practice", number: { mode: "auto" } });
  });

  it("leaves a group's subquestions to the group", () => {
    const document = doc([
      schema.nodes.questionGroup.create({ id: "g", number: { mode: "auto" } }, [
        schema.nodes.questionMaterial.create({ id: "g_m" }, text("g_m_p", "材料")),
        schema.nodes.subQuestionList.create({ id: "g_s" }, [question("s1"), question("s2")])
      ])
    ]);
    const transaction = chalkLeeCategoryBulkTransaction(stateOf(document), "homework")!;
    const after = stateOf(document).apply(transaction).doc;
    expect(after.child(0).attrs.category).toBe("homework");
    const inner: unknown[] = [];
    after.child(0).descendants(node => { if (node.type.name === "question") inner.push(node.attrs.category); });
    expect(inner).toEqual([null, null]);
    // 题组算作一道题，小题由题组自己编号：清单里只剩这一道题，它已经有了题类。
    expect(chalkLeeTypeCoverage(after).questions).toEqual({ total: 1, byCategory: { example: 0, practice: 0, homework: 1 }, unset: 0 });
  });
});
