import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { EditorState, Selection } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import { ChalkLeeDocumentNode, ChalkLeeHeadingNode, ChalkLeeParagraphNode } from "./extensions/nodes";
import { ChalkLeeBoxNode } from "./extensions/boxNodes";
import { chalkLeeStructuralExtensions } from "./extensions/questionNodes";
import {
  chalkLeeCategoryCursor, chalkLeeCategoryFromHeading, chalkLeeCategoryStampTransaction, chalkLeeQuestionCategoryCursorPlugin
} from "./questionCategoryCursor";

const schema = getSchema([
  StarterKit.configure({ document: false, paragraph: false, heading: false }),
  ChalkLeeDocumentNode, ChalkLeeParagraphNode, ChalkLeeHeadingNode, ChalkLeeBoxNode, ...chalkLeeStructuralExtensions
]);
const text = (id: string, words: string) => schema.nodes.paragraph.create({ id }, schema.text(words));
const heading = (id: string, words: string) => schema.nodes.heading.create({ id, level: 2 }, schema.text(words));
const question = (id: string, category?: string) => schema.nodes.question.create(
  { id, number: { mode: "auto" }, ...(category ? { category } : {}) },
  schema.nodes.questionStem.create({ id: `${id}_stem` }, text(`${id}_body`, `第 ${id} 题`))
);
const doc = (content: Parameters<typeof schema.nodes.doc.create>[1]) => schema.nodes.doc.create(null, content);
const stateOf = (document: ReturnType<typeof doc>) => EditorState.create({
  doc: document, selection: Selection.atStart(document), plugins: [chalkLeeQuestionCategoryCursorPlugin()]
});
/** 一段内容的末尾，也就是往里再写一道题的位置。 */
const end = (document: ReturnType<typeof doc>) => document.content.size;
const categories = (document: ReturnType<typeof doc>) => {
  const found: unknown[] = [];
  document.descendants(node => { if (node.type.name === "question" || node.type.name === "questionGroup") found.push(node.attrs.category); });
  return found;
};

describe("a new question's kind", () => {
  it("is the kind the section's heading says", () => {
    expect(chalkLeeCategoryFromHeading("二、随堂练习")).toBe("practice");
    expect(chalkLeeCategoryFromHeading("三、课后作业")).toBe("homework");
    expect(chalkLeeCategoryFromHeading("课堂检测")).toBe("homework");
    expect(chalkLeeCategoryFromHeading("例题精讲")).toBe("example");
    expect(chalkLeeCategoryFromHeading("变式训练 2")).toBe("practice");
    // 说的是别的事的一节，不说什么题类。
    expect(chalkLeeCategoryFromHeading("一、知识梳理")).toBeNull();
    expect(chalkLeeCategoryFromHeading("")).toBeNull();
  });

  it("follows the question written before it", () => {
    const document = doc([question("a", "practice"), question("b")]);
    expect(chalkLeeCategoryCursor(document, end(document) > 0 ? document.child(0).nodeSize + document.child(1).nodeSize : 0)).toBe("practice");
  });

  it("takes the kind of the section it is in, even under a heading about something else", () => {
    const withExample = doc([heading("h", "一、知识梳理"), question("a", "example")]);
    expect(chalkLeeCategoryCursor(withExample, end(withExample))).toBe("example");
    const practice = doc([heading("h", "二、变式训练"), question("a")]);
    expect(chalkLeeCategoryCursor(practice, end(practice))).toBe("practice");
    const homework = doc([question("a", "example"), heading("h", "三、课后作业"), question("b")]);
    expect(chalkLeeCategoryCursor(homework, end(homework))).toBe("homework");
  });

  it("is an example when nothing before it says otherwise", () => {
    const document = doc([text("p", "第一道题还没写")]);
    expect(chalkLeeCategoryCursor(document, end(document))).toBe("example");
    // 上一道题自己没设题类，也不把游标清空。
    const unset = doc([question("a", "practice"), question("b")]);
    expect(chalkLeeCategoryCursor(unset, end(unset))).toBe("practice");
  });

  it("reads a box's first question from where the box sits", () => {
    const document = doc([heading("h", "三、课后作业"), schema.nodes.box.create({ id: "box", label: "随堂练习" }, [question("in")])]);
    const boxStart = document.child(0).nodeSize;
    // 盒子自己写着「随堂练习」，装的题就是练习；没写题类的盒子就看这一节的标题。
    expect(chalkLeeCategoryCursor(document, boxStart + 1)).toBe("practice");
    const unnamed = doc([heading("h", "三、课后作业"), schema.nodes.box.create({ id: "box", label: "阅读材料" }, [question("in")])]);
    expect(chalkLeeCategoryCursor(unnamed, boxStart + 1)).toBe("homework");
  });
});

describe("kind stamped as a question is written", () => {
  it("gives a newly written question the cursor's kind, in the same step", () => {
    const document = doc([question("a", "practice")]);
    const state = stateOf(document);
    const next = state.apply(state.tr.insert(end(document), question("b")));
    expect(categories(next.doc)).toEqual(["practice", "practice"]);
  });

  it("leaves a question that already says its kind, and one that was already there", () => {
    const document = doc([question("a", "practice")]);
    const state = stateOf(document);
    const explicit = state.apply(state.tr.insert(end(document), question("b", "example")));
    expect(categories(explicit.doc)).toEqual(["practice", "example"]);
    // 老师把老题的题类清掉，不会被填回来。
    const cleared = state.apply(state.tr.setNodeMarkup(0, undefined, { ...document.child(0).attrs, category: null }));
    expect(categories(cleared.doc)).toEqual([null]);
  });

  it("stamps the questions a box gains, and a group as one question", () => {
    const box = schema.nodes.box.create({ id: "box", label: "随堂练习" }, [question("in", "practice")]);
    const document = doc([box]);
    const state = stateOf(document);
    const group = schema.nodes.questionGroup.create({ id: "g", number: { mode: "auto" } }, [
      schema.nodes.questionMaterial.create({ id: "g_m" }, text("g_m_p", "材料")),
      schema.nodes.subQuestionList.create({ id: "g_s" }, [question("s1"), question("s2")])
    ]);
    const next = state.apply(state.tr.insert(end(document), group));
    // 盒子里新写的题跟着盒子，盒外的题组跟着盒子写的「随堂练习」；题组的小题由题组编号，不设题类。
    expect(categories(next.doc)).toEqual(["practice", "practice", null, null]);
    const boxEnd = 1 + next.doc.child(0).content.size;
    const inside = stateOf(next.doc).apply(stateOf(next.doc).tr.insert(boxEnd, question("in2")));
    expect(categories(inside.doc)).toEqual(["practice", "practice", "practice", null, null]);
  });

  it("is part of the step that writes the question, not an edit of its own", () => {
    const document = doc([question("a", "practice")]);
    const bare = EditorState.create({ doc: document, selection: Selection.atStart(document) });
    const written = bare.apply(bare.tr.insert(end(document), question("b")));
    expect(chalkLeeCategoryStampTransaction(bare, written)?.getMeta("addToHistory")).toBe(false);
    expect(chalkLeeCategoryStampTransaction(bare, bare)).toBeNull();
  });
});
