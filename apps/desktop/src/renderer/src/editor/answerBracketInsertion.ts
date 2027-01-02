import { closeHistory } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { chalkLeeEmptyAnswerBrackets } from "../../../shared/document/answerBracket";

/** 作答括号：全角括号里留出默认宽度（2 个字符）的空，答案字打在中间，如 （　　）。 */
export const CHALKLEE_CHOICE_BRACKET = "（\u3000\u3000）";
/** 光标落在括号中间，两个全角空格之间。 */
const CHALKLEE_CHOICE_BRACKET_CARET = 2;
/** 一段文字里，公式、图片这类行内对象占的一个字，让字符下标与段落里的偏移对得上。 */
const OBJECT = "\uFFFC";

/** A paragraph's words with one character for every inline formula or picture, indexed as its content is. */
function paragraphWords(paragraph: ProseMirrorNode) {
  return paragraph.textBetween(0, paragraph.content.size, undefined, leaf => leaf.type.name === "blank" ? "__" : OBJECT);
}

/** Whether the question's stem already has an empty bracket to answer in. */
function stemHasEmptyBracket(stem: ProseMirrorNode) {
  let found = false;
  stem.descendants(node => {
    if (found) return false;
    if (node.isTextblock && chalkLeeEmptyAnswerBrackets(paragraphWords(node)).length) {
      found = true;
      return false;
    }
    return true;
  });
  return found;
}

/**
 * A pair of empty answer brackets at the caret, the caret left between its two spaces, or null where it cannot go:
 * with words selected, outside a paragraph, inside an empty bracket, or in a stem that already has one. A second empty
 * bracket would leave the question with no single bracket to print or move.
 */
export function chalkLeeChoiceBracketTransaction(state: EditorState): Transaction | null {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  const { $from } = selection;
  if ($from.parent.type.name !== "paragraph" || !$from.parent.inlineContent) return null;
  const at = $from.parentOffset;
  if (chalkLeeEmptyAnswerBrackets(paragraphWords($from.parent)).some(({ from, to }) => from < at && at < to)) return null;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name !== "questionStem") continue;
    if (stemHasEmptyBracket(node)) return null;
    break;
  }
  const from = selection.from;
  const transaction = closeHistory(state.tr.insertText(CHALKLEE_CHOICE_BRACKET, from, from));
  return transaction.setSelection(TextSelection.create(transaction.doc, from + CHALKLEE_CHOICE_BRACKET_CARET));
}

/** Puts the empty answer brackets in at the caret in one step to undo, as the toolbar's blank line is put in. */
export function insertChalkLeeChoiceBracket(view: EditorView): boolean {
  if (!view.editable) return false;
  const transaction = chalkLeeChoiceBracketTransaction(view.state);
  if (!transaction) return false;
  view.dispatch(transaction);
  view.dispatch(closeHistory(view.state.tr));
  view.focus();
  return true;
}
