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

describe("空格+1/2/3 设题类", () => {
  it("sets 例题, 练习 and 作业 on the question the caret is in, and takes the space with it", () => {
    const harness = categoryKeyHarness(questionDoc("question", "1. 已知 x+1=3"), "question_text");
    expect(typeChord(harness, "1")).toBe(true);
    expect(questionOf(harness.state().doc).attrs.category).toBe("example");
    // The space that opened the chord is gone: the stem reads as it did before the key.
    expect(questionOf(harness.state().doc).textContent).toBe("1. 已知 x+1=3");

    expect(typeChord(harness, "2")).toBe(true);
    expect(questionOf(harness.state().doc).attrs.category).toBe("practice");
    expect(typeChord(harness, "3")).toBe(true);
    expect(questionOf(harness.state().doc).attrs.category).toBe("homework");
    expect(questionOf(harness.state().doc).textContent).toBe("1. 已知 x+1=3");

    // Undo takes the category back alone; the space the key took was typed text, and undo leaves it as it was.
    expect(harness.undo()).toBe(true);
    expect(questionOf(harness.state().doc).attrs.category).toBe("practice");
  });

  it("keeps the digit as text where there is no question to give it to", () => {
    const paragraphId = "body_text";
    const harness = categoryKeyHarness(schema.nodes.doc.create(null, schema.nodes.paragraph.create({ id: paragraphId }, schema.text("正文"))), paragraphId);
    // The key falls through to the text: nothing about a paragraph's 题类 to set.
    expect(typeChord(harness, "1")).toBe(false);
    expect(harness.state().doc.textContent).toBe("正文 ");
  });

  it("keeps the digit as text when no space opened it", () => {
    const harness = categoryKeyHarness(questionDoc("question", "1. 已知 x+1=3"), "question_text");
    expect(handleKeyDown(harness, keyEvent("1"))).toBe(false);
    expect(questionOf(harness.state().doc).attrs.category).toBeNull();
  });

  it("gives every question the selection covers the same category", () => {
    const doc = schema.nodes.doc.create(null, [question("first", "1. 甲"), question("second", "2. 乙")]);
    const first = findNodeById(doc, "first_text")!, second = findNodeById(doc, "second_text")!;
    const state = EditorState.create({
      schema, doc,
      selection: TextSelection.create(doc, first.position + 1, second.position + 1 + second.node.content.size)
    });
    expect(chalkLeeQuestionCategoryTargets(state)).toHaveLength(2);
    const transaction = chalkLeeQuestionCategoryTransaction(state, "practice")!;
    expect(transaction.doc.content.content.map(node => node.attrs.category)).toEqual(["practice", "practice"]);
    // Nothing to change when they are already that category.
    const settled = EditorState.create({ schema, doc: transaction.doc, selection: state.selection });
    expect(chalkLeeQuestionCategoryTransaction(settled, "practice")).toBeNull();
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

function question(id: string, stem: string): ProseMirrorNode {
  return schema.nodes.question.create({ id, number: { mode: "auto" } },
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

/** A Space key, the space it types, then the digit: the chord as the editor sees it. */
function typeChord(harness: CategoryKeyHarness, digit: string) {
  expect(handleKeyDown(harness, spaceKey())).toBe(false);
  const from = harness.state().selection.from;
  handleTextInput(harness, from, from, " ");
  if (harness.state().selection.from === from) harness.view.dispatch(harness.state().tr.insertText(" ", from, from));
  return handleKeyDown(harness, keyEvent(digit));
}

function handleKeyDown(harness: CategoryKeyHarness, event: KeyboardEvent) {
  return harness.plugin.props.handleKeyDown?.call(harness.plugin, harness.view, event) ?? false;
}

function handleTextInput(harness: CategoryKeyHarness, from: number, to: number, text: string) {
  return harness.plugin.props.handleTextInput?.call(harness.plugin, harness.view, from, to, text, () => harness.state().tr.insertText(text, from, to)) ?? false;
}

/** A key as the browser reports it, with nothing held beside it. */
function keyOf(key: string) {
  return { key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, repeat: false } as unknown as KeyboardEvent;
}

const spaceKey = () => keyOf(" ");
const keyEvent = (key: string) => keyOf(key);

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
