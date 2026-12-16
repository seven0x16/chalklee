import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { history, undo } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { EditorState, NodeSelection, TextSelection, type Transaction } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import { ChalkLeeDocumentNode, ChalkLeeParagraphNode } from "./extensions/nodes";
import { ChalkLeeBoxNode } from "./extensions/boxNodes";
import { chalkLeeStructuralExtensions } from "./extensions/questionNodes";
import {
  ChalkLeeClearManualNumbersKeysExtension,
  chalkLeeCanClearManualNumbers,
  chalkLeeClearManualNumbersTransaction,
  clearChalkLeeManualNumbers
} from "./clearManualNumbers";

const schema = getSchema([
  StarterKit.configure({ document: false, paragraph: false }),
  ChalkLeeDocumentNode,
  ChalkLeeParagraphNode,
  ChalkLeeBoxNode,
  ...chalkLeeStructuralExtensions
]);

const paragraph = (id: string, text: string) => schema.nodes.paragraph.create({ id }, schema.text(text));
const stem = (id: string, text = "题干") => schema.nodes.questionStem.create({ id: `${id}_stem` }, paragraph(`${id}_text`, text));
const question = (id: string, number: Record<string, unknown>) => schema.nodes.question.create({ id, number, category: "practice" }, stem(id));
const doc = (...content: ProseMirrorNode[]) => schema.nodes.doc.create(null, content);
const findById = (root: ProseMirrorNode, id: string): { node: ProseMirrorNode; position: number } | null => {
  const found: { value: { node: ProseMirrorNode; position: number } | null } = { value: null };
  root.descendants((node, position) => {
    if (!found.value && node.attrs.id === id) { found.value = { node, position }; return false; }
    return !found.value;
  });
  return found.value;
};
const caretIn = (state: EditorState, id: string) => {
  const found = findById(state.doc, id)!;
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, found.position + 1)));
};
const numberById = (root: ProseMirrorNode, id: string) => findById(root, id)!.node.attrs.number;
const topLevelPosition = (root: ProseMirrorNode, id: string) => {
  let position = 0;
  for (let index = 0; index < root.childCount; index += 1) {
    if (root.child(index).attrs.id === id) return position;
    position += root.child(index).nodeSize;
  }
  return -1;
};

describe("取消选中题目的手动编号", () => {
  it("clears the manual number of the question the caret is in, leaving the others as they are", () => {
    const paper = doc(
      question("q1", { mode: "fixed", label: "例2" }),
      question("q2", { mode: "fixed", label: "例5" }),
      question("q3", { mode: "auto" })
    );
    const state = caretIn(EditorState.create({ schema, doc: paper }), "q1_text");
    expect(chalkLeeCanClearManualNumbers(state)).toBe(true);
    const result = chalkLeeClearManualNumbersTransaction(state)!;
    expect(result.count).toBe(1);
    expect(numberById(result.transaction.doc, "q1")).toEqual({ mode: "auto" });
    expect(numberById(result.transaction.doc, "q2")).toEqual({ mode: "fixed", label: "例5" });
    expect(numberById(result.transaction.doc, "q3")).toEqual({ mode: "auto" });
    // Nothing left to clear on the question that changed.
    const settled = caretIn(EditorState.create({ schema, doc: result.transaction.doc }), "q1_text");
    expect(chalkLeeClearManualNumbersTransaction(settled)).toBeNull();
  });

  it("clears every selected question and keeps 不显示 and 自动编号 as written", () => {
    const paper = doc(
      question("q1", { mode: "fixed", label: "例1" }),
      question("q2", { mode: "none" }),
      question("q3", { mode: "auto" }),
      question("q4", { mode: "fixed", label: "例4" })
    );
    const base = EditorState.create({ schema, doc: paper });
    const first = findById(paper, "q1_text")!, third = findById(paper, "q3_text")!;
    const state = base.apply(base.tr.setSelection(TextSelection.create(paper, first.position + 1, third.position + 1)));
    const result = chalkLeeClearManualNumbersTransaction(state)!;
    expect(result.count).toBe(1);
    expect(numberById(result.transaction.doc, "q1")).toEqual({ mode: "auto" });
    expect(numberById(result.transaction.doc, "q2")).toEqual({ mode: "none" });
    expect(numberById(result.transaction.doc, "q3")).toEqual({ mode: "auto" });
    expect(numberById(result.transaction.doc, "q4")).toEqual({ mode: "fixed", label: "例4" });
  });

  it("a selected group takes its subquestions' manual numbers with it", () => {
    const group = schema.nodes.questionGroup.create({ id: "g", number: { mode: "fixed", label: "三、" }, category: "practice" }, [
      schema.nodes.questionMaterial.create({ id: "g_material" }, paragraph("g_material_text", "材料")),
      schema.nodes.subQuestionList.create({ id: "g_list" }, [
        schema.nodes.question.create({ id: "g1", number: { mode: "fixed", label: "1" } }, stem("g1")),
        schema.nodes.question.create({ id: "g2", number: { mode: "auto" } }, stem("g2"))
      ])
    ]);
    const paper = doc(group);
    const base = EditorState.create({ schema, doc: paper, selection: NodeSelection.create(paper, 0) });
    const result = chalkLeeClearManualNumbersTransaction(base)!;
    expect(result.count).toBe(2);
    expect(numberById(result.transaction.doc, "g")).toEqual({ mode: "auto" });
    expect(numberById(result.transaction.doc, "g1")).toEqual({ mode: "auto" });
    expect(numberById(result.transaction.doc, "g2")).toEqual({ mode: "auto" });
  });

  it("leaves the question a numbered box names alone, and clears a box's other questions", () => {
    const box = (id: string, numbered: boolean, ...questions: ProseMirrorNode[]) => schema.nodes.box.create(
      { id, runtimeFrame: { label: "例", numbered } }, questions
    );
    const framed = doc(box("b1", true, question("q1", { mode: "fixed", label: "例1" })));
    const framedState = caretIn(EditorState.create({ schema, doc: framed }), "q1_text");
    expect(chalkLeeCanClearManualNumbers(framedState)).toBe(false);
    expect(chalkLeeClearManualNumbersTransaction(framedState)).toBeNull();

    const plain = doc(box("b2", false, question("q2", { mode: "fixed", label: "例2" })));
    const plainState = caretIn(EditorState.create({ schema, doc: plain }), "q2_text");
    expect(chalkLeeClearManualNumbersTransaction(plainState)?.count).toBe(1);
  });

  it("clears just the question a menu passes in, wherever the selection stands", () => {
    const paper = doc(
      question("q1", { mode: "fixed", label: "例1" }),
      question("q2", { mode: "fixed", label: "例2" })
    );
    const state = caretIn(EditorState.create({ schema, doc: paper }), "q1_text");
    const result = chalkLeeClearManualNumbersTransaction(state, [topLevelPosition(paper, "q2")])!;
    expect(result.count).toBe(1);
    expect(numberById(result.transaction.doc, "q1")).toEqual({ mode: "fixed", label: "例1" });
    expect(numberById(result.transaction.doc, "q2")).toEqual({ mode: "auto" });
  });
});

describe("取消手动编号的快捷键", () => {
  it("Ctrl+9 clears the selected questions in one undoable step", () => {
    const paper = doc(
      question("q1", { mode: "fixed", label: "例1" }),
      question("q2", { mode: "fixed", label: "例2" })
    );
    let state = EditorState.create({
      schema, doc: paper,
      selection: TextSelection.create(paper, findById(paper, "q1_text")!.position + 1, findById(paper, "q2_text")!.position + 1),
      plugins: [history()]
    });
    const view = {
      get state() { return state; },
      dom: { dispatchEvent: () => true },
      dispatch(transaction: Transaction) { state = state.apply(transaction); }
    };
    const editor = { get state() { return state; }, view };
    const config = ChalkLeeClearManualNumbersKeysExtension as unknown as {
      config: { addKeyboardShortcuts(this: unknown): Record<string, () => boolean> };
    };
    const shortcuts = config.config.addKeyboardShortcuts.call({ editor });
    expect(shortcuts["Mod-9"]()).toBe(true);
    expect(numberById(state.doc, "q1")).toEqual({ mode: "auto" });
    expect(numberById(state.doc, "q2")).toEqual({ mode: "auto" });
    expect(undo(state, transaction => { state = state.apply(transaction); })).toBe(true);
    expect(numberById(state.doc, "q1")).toEqual({ mode: "fixed", label: "例1" });
    expect(numberById(state.doc, "q2")).toEqual({ mode: "fixed", label: "例2" });
  });

  it("reports zero when the selection has no manual number to clear", () => {
    const paper = doc(question("q1", { mode: "auto" }));
    const selection = TextSelection.create(paper, findById(paper, "q1_text")!.position + 1);
    let state = EditorState.create({ schema, doc: paper, selection });
    const view = {
      get state() { return state; },
      dom: { dispatchEvent: () => true },
      dispatch(transaction: Transaction) { state = state.apply(transaction); }
    };
    expect(clearChalkLeeManualNumbers(view as never)).toBe(0);
    expect(state.doc).toBe(paper);
  });
});
