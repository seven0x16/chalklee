/**
 * The teacher's markers as the source readers and the organizer match them: four lists of regular-expression sources,
 * compiled from the marker rules (`markerRules.ts`). They travel with `PreparedImport`, so the conversion window that
 * reads an original and the main process that organizes it follow the same rules for one conversion. They add to the
 * built-in reading; a conversion without them reads exactly as before.
 *
 * Sources are limited in count and length and compiled defensively: one that does not compile is left out.
 */

import { importLetteredLabel, importPunctuatedQuestionStart, importQuestionLabel } from "./questionAnchors";

export interface SplitRules {
  version: 1;
  /** What opens a question, with its number as the first group, e.g. `^[ \t]*例[ \t]*(\d{1,3})`. */
  questionPrefixes: string[];
  /** What opens an answer, e.g. `^[ \t]*【答案】`. */
  answerMarkers: string[];
  /** What opens an analysis, e.g. `^[ \t]*【点拨】`. */
  analysisMarkers: string[];
  /** Lines that look numbered but are not questions, such as instructions. */
  nonQuestionPatterns: string[];
  /**
   * What opens a section heading, with the level to give it. "一、选择题" taken for a question is the commonest
   * misreading of a paper, and no built-in check knows every way a school prints a heading.
   */
  headings?: SplitHeading[];
}

/** A heading marker: the source it matches, and the level (1–6) the line becomes. */
export interface SplitHeading { pattern: string; level: number }

const MAX_PATTERNS = 32;
const MAX_PATTERN_LENGTH = 300;

/** One source, `/body/i` for a case-insensitive one. One that is too long or does not compile is left out. */
function compileOne(source: string): RegExp | undefined {
  if (typeof source !== "string" || !source.trim() || source.length > MAX_PATTERN_LENGTH) return undefined;
  const slash = source.match(/^\/(.*)\/(i?)$/);
  try { return new RegExp(slash ? slash[1] : source, slash ? `m${slash[2]}` : "m"); } catch { return undefined; }
}

export interface CompiledSplitRules {
  questionPrefixes: RegExp[];
  answerMarkers: RegExp[];
  analysisMarkers: RegExp[];
  nonQuestionPatterns: RegExp[];
  headings?: { pattern: RegExp; level: number }[];
}

export function compileSplitRules(rules: SplitRules): CompiledSplitRules {
  const compile = (items: unknown) => (Array.isArray(items) ? items : []).slice(0, MAX_PATTERNS).map(compileOne).filter((item): item is RegExp => !!item);
  const headings = (Array.isArray(rules.headings) ? rules.headings : []).slice(0, MAX_PATTERNS).flatMap(item => {
    const pattern = compileOne(item?.pattern ?? ""), level = Number(item?.level);
    return pattern && Number.isInteger(level) && level >= 1 && level <= 6 ? [{ pattern, level }] : [];
  });
  return {
    questionPrefixes: compile(rules.questionPrefixes),
    answerMarkers: compile(rules.answerMarkers),
    analysisMarkers: compile(rules.analysisMarkers),
    nonQuestionPatterns: compile(rules.nonQuestionPatterns),
    ...(headings.length ? { headings } : {})
  };
}

/** The heading level the teacher gave a line, when one of their markers opens it. */
export function headingLevelAt(text: string, compiled: CompiledSplitRules): number | undefined {
  for (const heading of compiled.headings ?? []) {
    heading.pattern.lastIndex = 0;
    if (heading.pattern.test(text)) return heading.level;
  }
  return undefined;
}

/** Compiled only when a conversion follows the teacher's rules; otherwise the built-in reading stays as it is. */
export const compileOptionalSplitRules = (rules?: SplitRules): CompiledSplitRules | undefined => rules ? compileSplitRules(rules) : undefined;

/**
 * The letters an original numbers a run of questions with (A1, A2…; B1, B2…), as handouts number homework by level:
 * once lines open with a letter's 1 and its 2, its labels open questions, as a teacher's marker does. A letter that
 * opens a line only now and then ("H2 在空气中燃烧") is words.
 */
export function withLetteredRuns(compiled: CompiledSplitRules, texts: readonly string[]): CompiledSplitRules {
  const numbers = new Map<string, Set<number>>();
  for (const text of texts) {
    const label = importLetteredLabel(text);
    if (label) numbers.set(label.letter, (numbers.get(label.letter) ?? new Set()).add(label.number));
  }
  const letters = [...numbers].filter(([, seen]) => seen.has(1) && seen.has(2)).map(([letter]) => letter);
  if (!letters.length) return compiled;
  const prefix = new RegExp(`^[ \\t]*[${letters.join("")}]([0-9０-９]{1,2})(?![0-9０-９A-Za-z])(?=[ \\t]*[.．、:：]|[ \\t]+\\S)`, "m");
  return { ...compiled, questionPrefixes: [...compiled.questionPrefixes, prefix] };
}

export interface QuestionPrefixMatch { label: string; number?: string }

/**
 * The question marker opening `text`: the teacher's, or one worked examples and practice are commonly printed with
 * ("【例1】", "跟踪训练2", "【变式1-1】"), which a teacher should not have to set.
 */
export function matchQuestionPrefix(text: string, compiled: CompiledSplitRules): QuestionPrefixMatch | undefined {
  for (const pattern of compiled.questionPrefixes) {
    const match = pattern.exec(text);
    if (!match || match.index !== 0) continue;
    return { label: match[0].trim(), ...(match[1] ? { number: match[1] } : {}) };
  }
  return importQuestionLabel(text);
}

/** A line of `text` opens with one of the markers. */
export function hasMarkedLine(text: string, patterns: RegExp[]): boolean {
  return patterns.some(pattern => pattern.test(text));
}

/** The line is one the teacher said is not a question. */
export function isConfiguredNonQuestion(text: string, compiled: CompiledSplitRules): boolean {
  if (hasMarkedLine(text, compiled.nonQuestionPatterns)) return true;
  // A printed number before the instruction ("1. 注意事项：…") still marks it.
  const withoutNumber = text.replace(/^\s*\d{1,3}\s*[.．、]\s*/, "");
  return withoutNumber !== text && hasMarkedLine(withoutNumber, compiled.nonQuestionPatterns);
}

/**
 * The question a line opens: the teacher's markers first, then the built-in reading of a printed number. Returns the
 * printed label, e.g. `例1` or `6`.
 */
export function questionStartAt(text: string, compiled: CompiledSplitRules): string | undefined {
  if (isConfiguredNonQuestion(text, compiled)) return undefined;
  const custom = matchQuestionPrefix(text, compiled);
  // The marker already reads like the paper (`例1.`、`第1题`), so only its trailing punctuation is dropped.
  if (custom) return custom.label.replace(/[ \t]*[.．、:：]+$/, "").trim() || custom.label;
  return importPunctuatedQuestionStart(text);
}

/**
 * A question whose number the rules cannot read ("（1）", "2：", "- 2."): a line with a slot for its answer — "（　）", a
 * blank, a question mark at its end — that a fresh run of options from A follows. An option-by-option analysis
 * ("逐项分析如下：", "A．错误…") has no such slot, so it stays with its solution.
 */
export function opensUnnumberedQuestion(text: string, next: string | undefined): boolean {
  return !!next && /^\s*A\s*[.．、]/.test(next) && /[（(]\s*[)）]|_{2,}|＿{2,}|[?？]\s*$/.test(text);
}
