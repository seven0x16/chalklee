import { Extension } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { CHALKLEE_QUESTION_CATEGORIES, type ChalkLeeQuestionCategory } from "@chalklee/format";
import { chalkLeeCategoryNumber } from "../../../shared/document/numbering";
import { dispatchChalkLeeFreeAuthoringStatus } from "./extensions/authoringShared";
import { isChalkLeeOptionMarkerSpaceKey } from "./extensions/optionMarkers";

/** 空格+1/2/3: 例题、练习、作业, in the order the 题类 menu lists them. */
const CATEGORY_OF_KEY: Readonly<Record<string, ChalkLeeQuestionCategory>> = { "1": "example", "2": "practice", "3": "homework" };

const isQuestion = (node: ProseMirrorNode) => node.type.name === "question" || node.type.name === "questionGroup";

/** The questions the caret sits in, or a selection covers: what 空格+1/2/3 sets. */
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

/** Sets `category` on those questions; null when they all already are it. */
export function chalkLeeQuestionCategoryTransaction(state: EditorState, category: ChalkLeeQuestionCategory, targets = chalkLeeQuestionCategoryTargets(state)): Transaction | null {
  const transaction = state.tr;
  for (const position of [...targets].reverse()) {
    const node = transaction.doc.nodeAt(position);
    if (!node || !isQuestion(node)) continue;
    const number = chalkLeeCategoryNumber(node.attrs.number, category);
    if (node.attrs.category === category && number === node.attrs.number) continue;
    transaction.setNodeMarkup(position, undefined, { ...node.attrs, category, number });
  }
  return transaction.docChanged ? transaction : null;
}

/**
 * The spaces just typed before the caret, when a Space key began them: 空格+1 is one action, so the space that
 * opened it goes with the key rather than staying in the question.
 */
function chalkLeeCategoryChordRange(state: EditorState, spaceFrom: number | null) {
  if (spaceFrom === null) return null;
  const selection = state.selection;
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  const from = spaceFrom, to = selection.from;
  if (to <= from || to > state.doc.content.size) return null;
  return /^[ \u3000]+$/.test(state.doc.textBetween(from, to, "", "\ufffc")) ? { from, to } : null;
}

/**
 * 空格+1/2/3 give the question the caret is in its 题类 — 例题, 练习, 作业 — the same step as 题目属性 → 题类, so the
 * number on the paper (例1, 练2) and the template's look for that category follow at once. The key is the space and the
 * digit together, so it never fires where a question is not under the caret, and the space goes with it.
 */
export const ChalkLeeQuestionCategoryKeysExtension = Extension.create({
  name: "chalkLeeQuestionCategoryKeys",
  // Ahead of the keys that type: a digit that belongs to the chord must not reach the text.
  priority: 1_100,
  addProseMirrorPlugins() {
    // Where the space that opens a chord was typed; cleared by any other key, so a space typed long ago is not one.
    let spaceFrom: number | null = null;
    const forget = () => { spaceFrom = null; };
    return [new Plugin({
      props: {
        handleKeyDown(view, event) {
          if (view.composing || event.isComposing) { forget(); return false; }
          const category = !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey ? CATEGORY_OF_KEY[event.key] : undefined;
          if (category) {
            const range = chalkLeeCategoryChordRange(view.state, spaceFrom);
            forget();
            if (!range) return false;
            const targets = chalkLeeQuestionCategoryTargets(view.state);
            if (!targets.length) return false;
            // The questions keep their positions: setting an attribute moves nothing, and the space after them goes.
            const transaction = chalkLeeQuestionCategoryTransaction(view.state, category, targets) ?? view.state.tr;
            transaction.delete(range.from, range.to);
            view.dispatch(transaction);
            // What is typed next starts a step of its own, so undo takes the category back on its own.
            view.dispatch(closeHistory(view.state.tr));
            dispatchChalkLeeFreeAuthoringStatus(view, "question-category-set", CHALKLEE_QUESTION_CATEGORIES.find(item => item.id === category)?.name);
            return true;
          }
          const selection = view.state.selection;
          spaceFrom = isChalkLeeOptionMarkerSpaceKey(event, view.composing) && selection instanceof TextSelection && selection.empty
            ? selection.from : null;
          return false;
        },
        handleTextInput(_view, _from, _to, text) {
          if (text !== " " && text !== "\u3000") forget();
          return false;
        },
        handlePaste() { forget(); return false; },
        handleDOMEvents: {
          compositionstart() { forget(); return false; },
          blur() { forget(); return false; },
          mousedown() { forget(); return false; }
        }
      }
    })];
  }
});
