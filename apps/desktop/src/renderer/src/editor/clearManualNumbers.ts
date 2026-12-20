import { Extension } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { chalkLeeBoxNamedQuestionIds } from "./boxNumbering";
import { dispatchChalkLeeFreeAuthoringStatus } from "./extensions/authoringShared";
import { chalkLeeQuestionCategoryTargets } from "./questionCategoryKeys";

type NumberedQuestion = { position: number; node: ProseMirrorNode };

const isQuestion = (node: ProseMirrorNode) => node.type.name === "question" || node.type.name === "questionGroup";
const isFixed = (node: ProseMirrorNode) => (node.attrs.number as { mode?: string } | null | undefined)?.mode === "fixed";

/**
 * The selected questions — the one the caret is in, or those a selection covers — together with a selected group's
 * subquestions. A question a numbered box names (例1 in its box title) has no number of its own and stands apart.
 */
function collectQuestions(state: EditorState, positions: readonly number[]): NumberedQuestion[] {
  const named = chalkLeeBoxNamedQuestionIds(state.doc);
  const found = new Map<number, ProseMirrorNode>();
  const add = (position: number, node: ProseMirrorNode) => {
    if (!isQuestion(node) || named.has(String(node.attrs.id ?? ""))) return;
    found.set(position, node);
    if (node.type.name !== "questionGroup") return;
    node.forEach((part, partOffset) => {
      if (part.type.name !== "subQuestionList") return;
      part.forEach((child, childOffset) => {
        if (child.type.name === "question" && !named.has(String(child.attrs.id ?? ""))) {
          found.set(position + 1 + partOffset + 1 + childOffset, child);
        }
      });
    });
  };
  for (const position of positions) {
    const node = state.doc.nodeAt(position);
    if (node) add(position, node);
  }
  return [...found].sort(([left], [right]) => left - right).map(([position, node]) => ({ position, node }));
}

export function chalkLeeClearManualNumberTargets(state: EditorState): NumberedQuestion[] {
  return collectQuestions(state, chalkLeeQuestionCategoryTargets(state));
}

/** Whether any selected question still has a manual (fixed) number to clear. */
export function chalkLeeCanClearManualNumbers(state: EditorState): boolean {
  return chalkLeeClearManualNumberTargets(state).some(({ node }) => isFixed(node));
}

/**
 * Turns the manual numbers of the selected questions — or of the questions at `positions`, as a question's own menu
 * passes its position — into automatic ones in one step: `{ mode: "auto" }`. 题类的计数（例1、练1）或全卷顺序 then
 * name them, and later insertions and deletions keep them in step. A group's subquestions go with it; `none`
 * (不显示) and `continue` (接着全卷编号) are not manual numbers and stay as they are. Null when nothing changes.
 */
export function chalkLeeClearManualNumbersTransaction(
  state: EditorState,
  positions?: readonly number[]
): { transaction: Transaction; count: number } | null {
  const targets = collectQuestions(state, positions ?? chalkLeeQuestionCategoryTargets(state));
  const fixed = targets.filter(({ node }) => isFixed(node));
  if (!fixed.length) return null;
  const transaction = state.tr;
  for (const { position, node } of fixed) {
    transaction.setNodeMarkup(position, undefined, { ...node.attrs, number: { mode: "auto" } }, node.marks);
  }
  return { transaction, count: fixed.length };
}

/** Applies the change as one undoable step and reports how many questions it changed (0 when there was none). */
export function clearChalkLeeManualNumbers(view: EditorView, positions?: readonly number[]): number {
  const result = chalkLeeClearManualNumbersTransaction(view.state, positions);
  if (!result) {
    dispatchChalkLeeFreeAuthoringStatus(view, "question-numbers-auto", "0");
    return 0;
  }
  view.dispatch(closeHistory(result.transaction));
  view.dispatch(closeHistory(view.state.tr));
  dispatchChalkLeeFreeAuthoringStatus(view, "question-numbers-auto", String(result.count));
  return result.count;
}

/** ⌘/Ctrl+9 clears the manual numbers of the selected questions, so 题类 or order names them from then on. */
export const ChalkLeeClearManualNumbersKeysExtension = Extension.create({
  name: "chalkLeeClearManualNumbersKeys",
  priority: 1_000,
  addKeyboardShortcuts() {
    return {
      "Mod-9": () => {
        clearChalkLeeManualNumbers(this.editor.view);
        return true;
      }
    };
  }
});
