import { Extension } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { EditorState } from "@tiptap/pm/state";
import { chalkLeeSelectedTextBlocks, chalkLeeSetBlockStyleTransaction } from "./numberedBlocks";

/** Whether every selected paragraph already is what the key asks for, so the key has nothing to do. */
function alreadyThatType(state: EditorState, value: string) {
  const blocks = chalkLeeSelectedTextBlocks(state);
  const level = /^heading-([1-6])$/.exec(value)?.[1];
  return blocks.length > 0 && blocks.every(({ node }) => level
    ? node.type.name === "heading" && node.attrs.level === Number(level)
    : node.type.name === "paragraph" && !node.attrs.listType);
}

/**
 * ⌘/Ctrl+1~6 set the paragraphs the caret is in to 标题 1~6, and ⌘/Ctrl+0 back to 正文 — the same step the 段落类型
 * menu takes, so the keys and the menu never disagree. What they change is what the paragraph is, not how it looks:
 * the paper draws it by the template's style sheet, so every heading 1 of the document follows one look.
 *
 * A paragraph inside a question or a box has no heading of its own: the keys leave it alone (and are not swallowed).
 */
export const ChalkLeeBlockStyleKeysExtension = Extension.create({
  name: "chalkLeeBlockStyleKeys",
  // Ahead of the editor's own keymap, so Ctrl+0~6 never types a character.
  priority: 1_000,
  addKeyboardShortcuts() {
    const set = (value: string) => () => {
      const state = this.editor.state;
      // Already that paragraph type: the key does nothing rather than write the same type over itself.
      if (alreadyThatType(state, value)) return false;
      const transaction = chalkLeeSetBlockStyleTransaction(state, value);
      if (!transaction) return false;
      this.editor.view.dispatch(transaction);
      // What is typed next starts a step of its own; undo takes the paragraph type back alone.
      this.editor.view.dispatch(closeHistory(this.editor.state.tr));
      return true;
    };
    return {
      "Mod-0": set("paragraph"),
      "Mod-1": set("heading-1"),
      "Mod-2": set("heading-2"),
      "Mod-3": set("heading-3"),
      "Mod-4": set("heading-4"),
      "Mod-5": set("heading-5"),
      "Mod-6": set("heading-6")
    };
  }
});
