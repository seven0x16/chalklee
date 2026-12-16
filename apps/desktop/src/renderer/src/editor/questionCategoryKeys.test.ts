import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { history, undo } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { EditorState, Plugin, TextSelection, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { describe, expect, it } from "vitest";
import { ChalkLeeDocumentNode, ChalkLeeParagraphNode } from "./extensions/nodes";
import { chalkLeeStructuralExtensions } from "./extensions/questionNodes";
import { ChalkLeeQuestionCategoryKeysExtension, chalkLeeQuestionCategoryTargets, chalkLeeQuestionCategoryTransaction } from "./questionCategoryKeys";

const schema = getSchema([
  StarterKit.configure({ document: false, paragraph: false }),
  ChalkLeeDocumentNode,
  ChalkLeeParagraphNode,
  ...chalkLeeStructuralExtensions
]);

interface CategoryKeyHarness {
  view: EditorView;
  plugin: Plugin;
  state(): EditorState;
  undo(): boolean;
}

describe("Alt+1/2/3 设题类，再按一次取消", () => {
  it("sets 例题, 练习 and 作业 on the question the caret is in, and the same chord takes it back without typing a digit", () => {
    const harness = categoryKeyHarness(questionDoc("question", "1. 已知 x+1=3"), "question_text");
    expect(altChord(harness, "1")).toBe(true);
    expect(questionOf(harness.state().doc).attrs.category).toBe("example");
    expect(questionOf(harness.state().doc).textContent).toBe("1. 已知 x+1=3");

    expect(altChord(harness, "2")).toBe(true);
    expect(questionOf(harness.state().doc).attrs.category).toBe("practice");
    expect(altChord(harness, "3")).toBe(true);
    expect(questionOf(harness.state().doc).attrs.category).toBe("homework");
    expect(altChord(harness, "3")).toBe(true);
    expect(questionOf(harness.state().doc).attrs.category).toBeNull();
    expect(questionOf(harness.state().doc).textContent).toBe("1. 已知 x+1=3");

    // Undo takes the cancel back alone.
    expect(harness.undo()).toBe(true);
    expect(questionOf(harness.state().doc).attrs.category).toBe("homework");
  });

  it("uses the physical digit key when macOS Option+1 reports its own character", () => {
    const harness = categoryKeyHarness(questionDoc("question", "1. 已知 x+1=3"), "question_text");
    expect(handleKeyDown(harness, altKeyEvent("¡", "Digit1"))).toBe(true);
    expect(questionOf(harness.state().doc).attrs.category).toBe("example");
    expect(questionOf(harness.state().doc).textContent).toBe("1. 已知 x+1=3");
  });

  it("leaves the digit out of the text where there is no question to give it to", () => {
    const paragraphId = "body_text";
    const harness = categoryKeyHarness(schema.nodes.doc.create(null, schema.nodes.paragraph.create({ id: paragraphId }, schema.text("正文"))), paragraphId);
    expect(altChord(harness, "1")).toBe(true);
    expect(harness.state().doc.textContent).toBe("正文");
    // A digit on its own still types as text.
    expect(handleKeyDown(harness, keyOf("1"))).toBe(false);
  });

  it("leaves Ctrl+Alt (AltGr), Shift and a held chord to the keyboard", () => {
    const harness = categoryKeyHarness(questionDoc("question", "1. 已知 x+1=3"), "question_text");
    expect(handleKeyDown(harness, { ...altKeyEvent("1", "Digit1"), ctrlKey: true } as KeyboardEvent)).toBe(false);
    expect(handleKeyDown(harness, { ...altKeyEvent("1", "Digit1"), shiftKey: true } as KeyboardEvent)).toBe(false);
    expect(handleKeyDown(harness, { ...altKeyEvent("1", "Digit1"), repeat: true } as KeyboardEvent)).toBe(true);
    expect(questionOf(harness.state().doc).attrs.category).toBeNull();
  });

  it("gives every question the selection covers the same category, and clears them all when they already are it", () => {
    const doc = schema.nodes.doc.create(null, [question("first", "1. 甲"), question("second", "2. 乙")]);
    const first = findNodeById(doc, "first_text")!, second = findNodeById(doc, "second_text")!;
    const state = EditorState.create({
      schema, doc,
      selection: TextSelection.create(doc, first.position + 1, second.position + 1 + second.node.content.size)
    });
    expect(chalkLeeQuestionCategoryTargets(state)).toHaveLength(2);
    const set = chalkLeeQuestionCategoryTransaction(state, "practice")!;
    expect(set.doc.content.content.map(node => node.attrs.category)).toEqual(["practice", "practice"]);
    const cleared = chalkLeeQuestionCategoryTransaction(EditorState.create({ schema, doc: set.doc, selection: state.selection }), "practice")!;
    expect(cleared.doc.content.content.map(node => node.attrs.category)).toEqual([null, null]);
  });

  it("sets a mixed selection to the chord's category rather than clearing the ones already on it", () => {
    const doc = schema.nodes.doc.create(null, [question("first", "1. 甲", "example"), question("second", "2. 乙", "practice")]);
    const first = findNodeById(doc, "first_text")!, second = findNodeById(doc, "second_text")!;
    const state = EditorState.create({
      schema, doc,
      selection: TextSelection.create(doc, first.position + 1, second.position + 1 + second.node.content.size)
    });
    const transaction = chalkLeeQuestionCategoryTransaction(state, "example")!;
    expect(transaction.doc.content.content.map(node => node.attrs.category)).toEqual(["example", "example"]);
  });

  it("clears a manual number so the new category names the question, as 例1 becomes 练习1", () => {
    const fixed = schema.nodes.question.create({ id: "fixed", number: { mode: "fixed", label: "例1" }, category: "example" },
      schema.nodes.questionStem.create({ id: "fixed_stem" }, schema.nodes.paragraph.create({ id: "fixed_text" }, schema.text("甲"))));
    const doc = schema.nodes.doc.create(null, [fixed]);
    const selected = findNodeById(doc, "fixed_text")!;
    const state = EditorState.create({ schema, doc, selection: TextSelection.create(doc, selected.position + 1) });
    const transaction = chalkLeeQuestionCategoryTransaction(state, "practice")!;
    expect(transaction.doc.child(0).attrs).toMatchObject({ category: "practice", number: { mode: "auto" } });
  });
});

function question(id: string, stem: string, category: string | null = null): ProseMirrorNode {
  return schema.nodes.question.create({ id, number: { mode: "auto" }, category },
    schema.nodes.questionStem.create({ id: `${id}_stem` }, schema.nodes.paragraph.create({ id: `${id}_text` }, schema.text(stem))));
}

/** A paper holding one question, which is what a 题类 is set on. */
function questionDoc(id: string, stem: string): ProseMirrorNode {
  return schema.nodes.doc.create(null, question(id, stem));
}

function questionOf(doc: ProseMirrorNode) {
  return doc.child(0);
}

function categoryKeyHarness(doc: ProseMirrorNode, paragraphId: string): CategoryKeyHarness {
  const addPlugins = ChalkLeeQuestionCategoryKeysExtension.config.addProseMirrorPlugins as unknown as (
    this: Record<string, never>
  ) => Plugin[];
  const plugin = addPlugins.call({})[0];
  const selected = findNodeById(doc, paragraphId);
  if (!selected) throw new Error(`Missing paragraph ${paragraphId}`);
  let state = EditorState.create({
    schema,
    doc,
    plugins: [history(), plugin],
    selection: TextSelection.create(doc, selected.position + 1 + selected.node.content.size)
  });
  const view = {
    get state() { return state; },
    get composing() { return false; },
    get isDestroyed() { return false; },
    dom: { dispatchEvent: () => true },
    dispatch(transaction: Transaction) { state = state.apply(transaction); }
  } as unknown as EditorView;
  return {
    view,
    plugin,
    state: () => state,
    undo: () => undo(state, transaction => view.dispatch(transaction))
  };
}

function altChord(harness: CategoryKeyHarness, digit: string) {
  return handleKeyDown(harness, altKeyEvent(digit, `Digit${digit}`));
}

function handleKeyDown(harness: CategoryKeyHarness, event: KeyboardEvent) {
  return harness.plugin.props.handleKeyDown?.call(harness.plugin, harness.view, event) ?? false;
}

/** A key as the browser reports it, with nothing held beside it. */
function keyOf(key: string) {
  return { key, code: "", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, repeat: false } as unknown as KeyboardEvent;
}

function altKeyEvent(key: string, code: string) {
  return { key, code, altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, repeat: false } as unknown as KeyboardEvent;
}

type FoundNode = { node: ProseMirrorNode; position: number };
function findNodeById(doc: ProseMirrorNode, id: string): FoundNode | null {
  const found: FoundNode[] = [];
  doc.descendants((node, position) => {
    if (found.length || node.attrs.id !== id) return true;
    found.push({ node, position });
    return false;
  });
  return found[0] ?? null;
}
