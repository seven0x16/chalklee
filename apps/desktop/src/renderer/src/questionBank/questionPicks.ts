import { createContext, useContext } from "react";
import type { AssistantPickedQuestion } from "../../../shared/agent/assistant";
import type { KnowledgeEntry } from "../../../shared/questionBank/knowledge";

/**
 * Questions the teacher ticked, from papers and the library alike: a light staging set kept for this session, until
 * it is used (a new paper, the basket, an insertion) or cleared. It is never written to the workspace.
 */
export type PickedQuestion = AssistantPickedQuestion;

/** A piece of knowledge ticked in the library; carries its entry details so putting it in the basket renders at once. */
export interface PickedKnowledge extends AssistantPickedQuestion {
  kind: "knowledge";
  relativePath: string;
  contentHash: string;
  wordsHash?: string;
  knowledge?: KnowledgeEntry;
}

export type PickedItem = PickedQuestion | PickedKnowledge;

export const pickKey = (path: string, questionId: string) => `${path}\u0000${questionId}`;
export const knowledgePickKey = (path: string, knowledgeId: string) => `${path}\u0000knowledge\u0000${knowledgeId}`;
export const pickItemKey = (item: PickedItem) => item.kind === "knowledge" ? knowledgePickKey(item.path, item.questionId) : pickKey(item.path, item.questionId);

/** Ticks or unticks one item; a new one goes last, so the order is the order they were picked in. */
export function togglePicked<T extends PickedItem>(picks: readonly T[], question: T): T[] {
  const key = pickItemKey(question);
  return picks.some(item => pickItemKey(item) === key)
    ? picks.filter(item => pickItemKey(item) !== key)
    : [...picks, question];
}

/** Adds the items not already ticked, in the order given (a range or "全选" in the order they are shown). */
export function addPicked<T extends PickedItem>(picks: readonly T[], questions: readonly T[]): T[] {
  const known = new Set(picks.map(pickItemKey));
  const added = questions.filter(question => {
    const key = pickItemKey(question);
    if (known.has(key)) return false;
    known.add(key);
    return true;
  });
  return added.length ? [...picks, ...added] : picks as T[];
}

/**
 * 反选: every item of `candidates` (what is listed, or what is on the open paper) that is ticked comes off, every one
 * that is not goes on; ticks from elsewhere are left as they are.
 */
export function invertPicked<T extends PickedItem>(picks: readonly T[], candidates: readonly T[]): T[] {
  const shown = new Map<string, T>();
  for (const candidate of candidates) shown.set(pickItemKey(candidate), candidate);
  if (!shown.size) return picks as T[];
  const kept = picks.filter(item => !shown.has(pickItemKey(item)));
  const ticked = new Set(picks.map(pickItemKey));
  const added = [...shown].filter(([key]) => !ticked.has(key)).map(([, candidate]) => candidate);
  return added.length || kept.length !== picks.length ? [...kept, ...added] : picks as T[];
}

export function removePicked<T extends PickedItem>(picks: readonly T[], keys: ReadonlySet<string>): T[] {
  const next = picks.filter(item => !keys.has(pickItemKey(item)));
  return next.length === picks.length ? picks as T[] : next;
}

/**
 * The questions from `anchor` to `target` in the order shown, both included; null when the anchor is not among them
 * (it was picked elsewhere), so the click only ticks the one question.
 */
export function pickRange<T>(ordered: readonly T[], keyOf: (item: T) => string, anchor: string | null, target: string): T[] | null {
  if (!anchor) return null;
  const from = ordered.findIndex(item => keyOf(item) === anchor);
  const to = ordered.findIndex(item => keyOf(item) === target);
  if (from < 0 || to < 0) return null;
  return ordered.slice(Math.min(from, to), Math.max(from, to) + 1);
}

/** ⌘-click on macOS, Ctrl-click elsewhere, as in Finder and Explorer. */
export const isPickModifier = (event: { metaKey: boolean; ctrlKey: boolean }) =>
  window.chalkLee?.platform === "darwin" ? event.metaKey : event.ctrlKey;
export const pickModifierLabel = () => window.chalkLee?.platform === "darwin" ? "⌘" : "Ctrl";

/** The picks as offered to open papers (absent outside a workspace). */
export interface QuestionPickControls {
  /** Some question is ticked somewhere: every paper shows its tick boxes. */
  picking: boolean;
  has(path: string, questionId: string): boolean;
  /** `range` ticks every question from the last one ticked in the same paper to this one. */
  toggle(question: PickedQuestion, range?: readonly PickedQuestion[] | null): void;
  /** Questions deleted from a paper leave the picks. */
  forget(path: string, questionIds: readonly string[]): void;
  clear(): void;
  /** Ids of the questions ticked in this paper. */
  idsIn(path: string): ReadonlySet<string>;
}

export const QuestionPickContext = createContext<QuestionPickControls | null>(null);

/** One paper's view of the picks; the node view knows the question, the paper knows its file and order. */
export interface ChalkLeeQuestionPickBinding {
  picking: boolean;
  has(questionId: string): boolean;
  /** `range` (Shift) ticks every question from the last one ticked in this paper. */
  toggle(questionId: string, range?: boolean): void;
}

export const ChalkLeeQuestionPickBindingContext = createContext<ChalkLeeQuestionPickBinding | null>(null);
export const useChalkLeeQuestionPicks = () => useContext(ChalkLeeQuestionPickBindingContext);
