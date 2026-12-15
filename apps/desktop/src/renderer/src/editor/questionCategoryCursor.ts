import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { CHALKLEE_QUESTION_CATEGORIES, type ChalkLeeQuestionCategory } from "@chalklee/format";
import { CHALKLEE_BOX_ROLE_KEYWORDS } from "../../../shared/document/layouts";

/**
 * 新写下的题属于哪一类：一道题写下去就已经是例题、练习或作业，纸上的编号（例1、练习1）和这一类的样式随即跟上，
 * 老师不用回头一道一道设。规则只有两条——沿用上一道题的题类；中间换了一节，就按标题里写的话去猜。
 */

/** 标题里的话说的题类；先问作业，再问练习，最后才是例题（「课后检测」是作业，不是练习）。 */
const HEADING_WORDS: ReadonlyArray<[ChalkLeeQuestionCategory, readonly string[]]> = [
  ["homework", ["作业", "检测", "课后", "课外", "测试", "周测", "月考", "自测"]],
  ["practice", CHALKLEE_BOX_ROLE_KEYWORDS.practice],
  ["example", CHALKLEE_BOX_ROLE_KEYWORDS.example]
];

/** 猜不到时的题类：一份卷子的第一道题，多半是例题。 */
export const CHALKLEE_DEFAULT_QUESTION_CATEGORY: ChalkLeeQuestionCategory = "example";

/** 一节标题说的是哪一类题，比如「二、随堂练习」是练习；说的是知识梳理这样的别的事，就没有题类可说。 */
export function chalkLeeCategoryFromHeading(heading: string): ChalkLeeQuestionCategory | null {
  const words = heading.replace(/\s+/g, "");
  if (!words) return null;
  for (const [category, keywords] of HEADING_WORDS) {
    if (keywords.some(keyword => words.includes(keyword))) return category;
  }
  return null;
}

const isQuestion = (node: ProseMirrorNode) => node.type.name === "question" || node.type.name === "questionGroup";
const categoryOf = (node: ProseMirrorNode): ChalkLeeQuestionCategory | null => {
  const name = typeof node.attrs.category === "string" ? node.attrs.category.trim() : "";
  return CHALKLEE_QUESTION_CATEGORIES.find(item => item.id === name)?.id ?? null;
};

/** 往前找最近的题或写着题类的标题；都没有时说 null。盒子里的题先问盒子叫什么，再问盒子外面。 */
function categoryBefore(doc: ProseMirrorNode, position: number): ChalkLeeQuestionCategory | null {
  const $position = doc.resolve(position);
  const parent = $position.parent;
  for (let index = $position.index() - 1; index >= 0; index -= 1) {
    const node = parent.child(index);
    if (isQuestion(node)) {
      const category = categoryOf(node);
      if (category) return category;
      // 上一道题自己都没设题类：继续往前找，不让一道没标的题把游标清空。
      continue;
    }
    // 一个盒子（「随堂练习」「课后作业」）叫什么，装的题就是哪一类。
    const named = node.type.name === "box" ? chalkLeeCategoryFromHeading(String(node.attrs.label ?? "")) : null;
    if (named) return named;
    if (node.type.name !== "heading") continue;
    const guess = chalkLeeCategoryFromHeading(node.textContent);
    // 标题没说什么题类（「知识梳理」「学习目标」）就沿用更早的题类，这一节还是接着上文。
    if (guess) return guess;
  }
  if (parent.type.name !== "box" || $position.depth < 1) return null;
  // 盒子里写下的第一道题：先看盒子自己叫什么（「随堂练习」是练习），再问盒子外面这一节是什么。
  const named = chalkLeeCategoryFromHeading(String(parent.attrs.label ?? ""));
  return named ?? categoryBefore(doc, $position.before($position.depth));
}

/** 在这个位置写下一道题，它该是哪一类。 */
export function chalkLeeCategoryCursor(doc: ProseMirrorNode, position: number): ChalkLeeQuestionCategory {
  return categoryBefore(doc, position) ?? CHALKLEE_DEFAULT_QUESTION_CATEGORY;
}

/** 文档里已经有的题，按 id 认：这一步之前写下的题，老师清掉的题类不替他填回去。 */
function questionIds(doc: ProseMirrorNode): Set<string> {
  const ids = new Set<string>();
  const visit = (parent: ProseMirrorNode) => parent.forEach(child => {
    if (isQuestion(child)) {
      const id = String(child.attrs.id ?? "");
      if (id) ids.add(id);
    } else if (child.type.name === "box") visit(child);
  });
  visit(doc);
  return ids;
}

/**
 * 一次改动里新写下的题，按游标补上题类：新插的一道题、自动成题的一段、粘贴进来的一批题都一样，因为它们都经过这里。
 * 已经写了题类的题不动，老题也不动；这一步跟着造出题的那一步一起撤销。
 */
export function chalkLeeCategoryStampTransaction(oldState: EditorState, newState: EditorState): Transaction | null {
  if (oldState.doc.eq(newState.doc)) return null;
  const known = questionIds(oldState.doc);
  const fresh: number[] = [];
  const visit = (parent: ProseMirrorNode, start: number) => parent.forEach((child, offset) => {
    const position = start + offset;
    if (child.type.name === "box") { visit(child, position + 1); return; }
    if (!isQuestion(child) || categoryOf(child)) return;
    const id = String(child.attrs.id ?? "");
    if (id && known.has(id)) return;
    fresh.push(position);
  });
  visit(newState.doc, 0);
  if (!fresh.length) return null;
  const transaction = newState.tr;
  for (const position of fresh.reverse()) {
    const node = transaction.doc.nodeAt(position);
    if (!node) continue;
    transaction.setNodeMarkup(position, undefined, { ...node.attrs, category: chalkLeeCategoryCursor(newState.doc, position) });
  }
  // 这不是老师做的另一个动作：撤销造出这道题的那一步，题类一起退回去。
  transaction.setMeta("addToHistory", false);
  return transaction.docChanged ? transaction : null;
}

/** 建一个题类游标插件；单独导出，测试和别处拼装编辑器时都能直接用。 */
export function chalkLeeQuestionCategoryCursorPlugin() {
  return new Plugin({
    key: new PluginKey("chalkLeeQuestionCategoryCursor"),
    appendTransaction(transactions, oldState, newState) {
      if (!transactions.some(transaction => transaction.docChanged)) return null;
      return chalkLeeCategoryStampTransaction(oldState, newState);
    }
  });
}

/** 写题时题类自己跟上：见 `chalkLeeCategoryCursor`。 */
export const ChalkLeeQuestionCategoryCursor = Extension.create({
  name: "chalkLeeQuestionCategoryCursor",
  addProseMirrorPlugins() {
    return [chalkLeeQuestionCategoryCursorPlugin()];
  }
});
