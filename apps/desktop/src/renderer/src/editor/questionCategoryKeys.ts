import { Extension } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, type EditorState, type Transaction } from "@tiptap/pm/state";
import { CHALKLEE_QUESTION_CATEGORIES, type ChalkLeeQuestionCategory } from "@chalklee/format";
import { chalkLeeCategoryNumber } from "../../../shared/document/numbering";
import { dispatchChalkLeeFreeAuthoringStatus } from "./extensions/authoringShared";

/** Alt+1/2/3: 例题、练习、作业, in the order the 题类 menu lists them. */
const CATEGORY_OF_DIGIT: Readonly<Record<string, ChalkLeeQuestionCategory>> = { "1": "example", "2": "practice", "3": "homework" };

const isQuestion = (node: ProseMirrorNode) => node.type.name === "question" || node.type.name === "questionGroup";

/** The questions the caret sits in, or a selection covers: what Alt+1/2/3 sets. */
export function chalkLeeQuestionCategoryTargets(state: EditorState): number[] {
  const positions = new Set<number>();
  for (const range of state.selection.ranges) {
    if (range.$from.pos === range.$to.pos) {
      for (let depth = range.$from.depth; depth >= 1; depth -= 1) {
        if (!isQuestion(range.$from.node(depth))) continue;
        positions.add(range.$from.before(depth));
        break;
      }
      continue;
    }
    state.doc.nodesBetween(range.$from.pos, range.$to.pos, (node, position) => {
      if (!isQuestion(node)) return true;
      positions.add(position);
      // A question holds no other question: its subquestions belong to it.
      return false;
    });
  }
  return [...positions].sort((left, right) => left - right);
}

/**
 * Sets `category` on those questions; when every one of them already is that category, clears it instead,
 * as pressing the same Alt+digit again takes the 题类 back. Setting a 题类 lets it name the question's
 * number (例1, 练习1): a manual number is cleared with it, as 题目属性 → 题类 does; clearing leaves the
 * number as it is. Null when nothing changes.
 */
export function chalkLeeQuestionCategoryTransaction(state: EditorState, category: ChalkLeeQuestionCategory, targets = chalkLeeQuestionCategoryTargets(state)): Transaction | null {
  const nodes = targets.flatMap(position => {
    const node = state.doc.nodeAt(position);
    return node && isQuestion(node) ? [{ position, node }] : [];
  });
  if (!nodes.length) return null;
  const clears = nodes.every(({ node }) => (node.attrs.category ?? null) === category);
  const transaction = state.tr;
  for (const { position, node } of [...nodes].reverse()) {
    if (clears) {
      if ((node.attrs.category ?? null) === null) continue;
      transaction.setNodeMarkup(position, undefined, { ...node.attrs, category: null });
      continue;
    }
    const number = chalkLeeCategoryNumber(node.attrs.number, category);
    if (node.attrs.category === category && number === node.attrs.number) continue;
    transaction.setNodeMarkup(position, undefined, { ...node.attrs, category, number });
  }
  return transaction.docChanged ? transaction : null;
}

/** The digit of an Alt chord by its physical key, so Option+1 on macOS types nothing and still sets 例题. */
function categoryDigitOf(event: KeyboardEvent): string | null {
  const physical = /^(?:Digit|Numpad)([123])$/.exec(event.code ?? "")?.[1];
  if (physical) return physical;
  return /^[123]$/.test(event.key) ? event.key : null;
}

/**
 * Alt+1/2/3 give the question the caret is in its 题类 — 例题, 练习, 作业 — and the same chord again takes it
 * back; the same step as 题目属性 → 题类, so the number on the paper (例1, 练2) and the template's look for
 * that category follow at once. Physical digit keys keep the chord apart from macOS Option characters;
 * Ctrl+Alt (AltGr) and Shift are left alone so they still type what they type.
 */
export const ChalkLeeQuestionCategoryKeysExtension = Extension.create({
  name: "chalkLeeQuestionCategoryKeys",
  // Ahead of the keys that type: a digit that belongs to the chord must not reach the text.
  priority: 1_100,
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        handleKeyDown(view, event) {
          if (view.composing || event.isComposing) return false;
          if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
          const digit = categoryDigitOf(event);
          const category = digit ? CATEGORY_OF_DIGIT[digit] : undefined;
          if (!category) return false;
          // Option+digit on macOS would type a character of its own when the chord is left to the browser.
          if (event.repeat) return true;
          const targets = chalkLeeQuestionCategoryTargets(view.state);
          if (!targets.length) return true;
          const clears = targets.every(position => (view.state.doc.nodeAt(position)?.attrs.category ?? null) === category);
          const transaction = chalkLeeQuestionCategoryTransaction(view.state, category, targets);
          if (!transaction) return true;
          view.dispatch(transaction);
          // What is typed next starts a step of its own, so undo takes the category back on its own.
          view.dispatch(closeHistory(view.state.tr));
          const name = CHALKLEE_QUESTION_CATEGORIES.find(item => item.id === category)?.name ?? "";
          dispatchChalkLeeFreeAuthoringStatus(view, clears ? "question-category-cleared" : "question-category-set", name);
          return true;
        }
      }
    })];
  }
});
