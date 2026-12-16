import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { CHALKLEE_QUESTION_CATEGORIES, type ChalkLeeQuestionCategory } from "@chalklee/format";
import { markerExample, markerFromLine, markerMatch, markerNumberMatch, markerRuleFromExample, type MarkerRule } from "../../../shared/conversion/markerRules";

/** 一条依据落在哪道题上：原稿是怎么写的，整理后是哪一类题、纸上的编号怎么来。 */
export type ChalkLeeBasisMatch = {
  /** The question it marks. */
  id: string;
  /** Where the question starts in the document. */
  position: number;
  category: ChalkLeeQuestionCategory;
  /** The marker as printed, such as 例题1．. */
  marker: string;
  /** Where the marker is written in the text, so it can be deleted; null when only the typed number names it. */
  remove: { from: number; to: number } | null;
  /** Whether the paper numbers the question itself afterwards — the printed number leaves with the marker. */
  autoNumber: boolean;
  /** The words after the marker, for the preview. */
  words: string;
};

/** 依据只按题目匹配：标了题类的规则才算得上一条依据。 */
function usableRules(rules: readonly MarkerRule[]) {
  return rules.filter(rule => rule.kind === "question" && CHALKLEE_QUESTION_CATEGORIES.some(category => category.id === rule.category));
}

/**
 * The marker of a question, read where the question's own words begin: the first paragraph of its stem. A document
 * converted with typed numbers ("例1" as the question's number, no such words) is named by its number instead.
 */
function firstParagraphOf(question: ProseMirrorNode): { node: ProseMirrorNode; from: number } | null {
  const stem = question.firstChild;
  if (stem?.type.name !== "questionStem") return null;
  const paragraph = stem.firstChild;
  if (paragraph?.type.name !== "paragraph") return null;
  return { node: paragraph, from: 3 };
}

/** The spaces after a marker, which leave with it: 例题1． 解方程 reads 解方程 once the marker goes. */
const TRAILING_SPACE = /^[ \t\u3000]*/;

/**
 * Every question the basis table would mark, in reading order, before anything is changed: a question whose stem
 * opens with a marker set to a 题类, or one whose typed number is that marker. Among markers that both fit, the
 * longest one wins, so 【例题】 is not read as 【例】.
 */
export function chalkLeeBasisMatches(doc: ProseMirrorNode, rules: readonly MarkerRule[]): ChalkLeeBasisMatch[] {
  const usable = usableRules(rules).map(rule => ({ rule, pattern: markerMatch.bind(null, rule) }));
  if (!usable.length) return [];
  const matches: ChalkLeeBasisMatch[] = [];
  const consider = (question: ProseMirrorNode, position: number) => {
    const paragraph = firstParagraphOf(question);
    const text = paragraph?.node.textContent ?? "";
    let best: { rule: MarkerRule; marker: string; length: number; from: number; to: number } | null = null;
    for (const { rule, pattern } of usable) {
      const found = pattern(text);
      if (!found) continue;
      const from = position + (paragraph?.from ?? 0);
      const spaces = TRAILING_SPACE.exec(text.slice(found.length))?.[0].length ?? 0;
      if (!best || found.length > best.length) {
        best = { rule, marker: found.text, length: found.length, from, to: from + found.length + spaces };
      }
    }
    if (best) {
      const category = best.rule.category!;
      matches.push({
        id: String(question.attrs.id ?? ""),
        position,
        category,
        marker: best.marker.trim(),
        // 写明了不删就留着原文；删也只删标记本身，后面的字一个不动。
        remove: best.rule.removeText === false ? null : { from: best.from, to: best.to },
        autoNumber: best.rule.number !== "none",
        words: text.slice(best.length).trim().slice(0, 24)
      });
      return;
    }
    // A number typed as it prints, 例1, is the marker written somewhere else: the question is marked, no text to delete.
    const number = question.attrs.number as { mode?: string; label?: string } | null;
    const label = number?.mode === "fixed" ? String(number.label ?? "").trim() : "";
    if (!label) return;
    const typedRule = usable.find(({ rule }) => markerNumberMatch(rule, label))?.rule;
    if (typedRule) {
      matches.push({
        id: String(question.attrs.id ?? ""), position, category: typedRule.category!, marker: label,
        remove: null, autoNumber: typedRule.number !== "none", words: text.trim().slice(0, 24)
      });
    }
  };
  // Top-level questions, and those a box holds: a group's subquestions are numbered by their group, not by a marker.
  const visit = (parent: ProseMirrorNode, start: number) => {
    parent.forEach((child, offset) => {
      const position = start + offset;
      if (child.type.name === "question") consider(child, position);
      else if (child.type.name === "box") visit(child, position + 1);
    });
  };
  visit(doc, 0);
  return matches;
}

/** 整理前的样子：各类多少道，删掉多少字。 */
export type ChalkLeeBasisSummary = {
  total: number;
  byCategory: Record<ChalkLeeQuestionCategory, number>;
  removed: number;
};

export function chalkLeeBasisSummary(matches: readonly ChalkLeeBasisMatch[]): ChalkLeeBasisSummary {
  const byCategory = { example: 0, practice: 0, homework: 0 } as Record<ChalkLeeQuestionCategory, number>;
  let removed = 0;
  for (const match of matches) {
    byCategory[match.category] += 1;
    if (match.remove) removed += match.remove.to - match.remove.from;
  }
  return { total: matches.length, byCategory, removed };
}

/** 原稿上一再出现的开头写法，老师写依据时不用照着抄一遍。 */
export type ChalkLeeBasisCandidate = { marker: string; count: number };

/**
 * 原稿的题前面反复印着什么：每道题开头那几字里认一个标记，把题号归一后数一数哪种最多（例1．和例2．算同一种）。
 * 只有题号的“1.”不算——它说的是任何一道编号的题，不该拿来当一类题的依据。
 */
export function chalkLeeBasisCandidates(doc: ProseMirrorNode, known: readonly string[] = []): ChalkLeeBasisCandidate[] {
  const seen = new Set(known.map(marker => marker.trim()).filter(Boolean));
  const counts = new Map<string, number>();
  const take = (question: ProseMirrorNode) => {
    const marker = markerFromLine(firstParagraphOf(question)?.node.textContent ?? "");
    const rule = marker && markerRuleFromExample("question", marker);
    if (!rule) return;
    const example = markerExample(rule);
    if (seen.has(example)) return;
    counts.set(example, (counts.get(example) ?? 0) + 1);
  };
  const visit = (parent: ProseMirrorNode) => parent.forEach(child => {
    if (child.type.name === "question" || child.type.name === "questionGroup") take(child);
    else if (child.type.name === "box") visit(child);
  });
  visit(doc);
  return [...counts].map(([marker, count]) => ({ marker, count }))
    .sort((left, right) => right.count - left.count || left.marker.localeCompare(right.marker, "zh-CN"));
}

/**
 * The document marked as the basis table says, in one step: each question takes its 题类, the printed marker leaves
 * the words, and a printed number gives way to the paper's own (例1, 练习1). Edits run from the end of the document
 * back, so every position the scan found still points where it did.
 */
export function chalkLeeFormatBasesTransaction(state: EditorState, rules: readonly MarkerRule[]): Transaction | null {
  const matches = chalkLeeBasisMatches(state.doc, rules);
  if (!matches.length) return null;
  const transaction = state.tr;
  for (const match of [...matches].sort((left, right) => right.position - left.position)) {
    if (match.remove) transaction.delete(match.remove.from, match.remove.to);
    const question = transaction.doc.nodeAt(match.position);
    if (!question) continue;
    transaction.setNodeMarkup(match.position, undefined, {
      ...question.attrs,
      category: match.category,
      // 纸上的编号交给题类自己数；原本不显示题号的仍然不显示。
      number: match.autoNumber && question.attrs.number?.mode !== "none" ? { mode: "auto" } : question.attrs.number
    });
  }
  if (state.selection.from <= transaction.doc.content.size) {
    transaction.setSelection(state.selection.map(transaction.doc, transaction.mapping));
  }
  return transaction.docChanged ? transaction.scrollIntoView() : null;
}
