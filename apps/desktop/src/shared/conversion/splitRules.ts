/**
 * User-editable rules for recognizing printed question markers in imported documents.
 *
 * A rule is a regular-expression source where `#` is shorthand for a 1–3 digit
 * number capture, so `例#` matches `例1` and captures `1` as the question number.
 * Patterns are limited in count and length and are compiled defensively: a bad
 * user pattern is ignored rather than breaking a conversion.
 *
 * The rules travel with `PreparedImport` so the renderer (which parses sources)
 * and the main process (which organizes questions and writes exports) use the
 * same configuration for one conversion.
 */

import { importPunctuatedQuestionStart } from "./questionAnchors";

export interface SplitRules {
  version: 1;
  /** Patterns opening a question, e.g. `^\s*(?:例题|例|练习|第)\s*#\s*题?\s*[.．、:：]?`. */
  questionPrefixes: string[];
  /** Patterns opening an answer region, e.g. `^\s*【答案】`. */
  answerMarkers: string[];
  /** Patterns opening an analysis region, e.g. `^\s*解析[:：]`. */
  analysisMarkers: string[];
  /** Patterns that look numbered but are instructions, not questions. */
  nonQuestionPatterns: string[];
}

export const DEFAULT_SPLIT_RULES: SplitRules = {
  version: 1,
  questionPrefixes: [
    "^[ \\t]*(?:例题|例|练习|习题|第)[ \\t]*#[ \\t]*(?:题)?[ \\t]*[.．、:：]?[ \\t]*",
  ],
  answerMarkers: [
    "^[ \\t]*(?:【[ \\t]*(?:参考)?答[ \\t]*案[ \\t]*】|(?:参考)?答案[ \\t]*[:：])",
  ],
  analysisMarkers: [
    "^[ \\t]*(?:【[ \\t]*(?:解析|简析|分析|详解|解答)[ \\t]*】|(?:解析|简析|分析|详解|解答)[ \\t]*[:：])",
  ],
  nonQuestionPatterns: [
    "^[ \\t]*(?:注意事项|答题前|本试卷|请将|请在|考试说明)",
  ],
};

const MAX_PATTERNS = 32;
const MAX_PATTERN_LENGTH = 300;

/** Compile one user pattern. `#` becomes a numbered capture group. Invalid or oversized patterns are dropped. */
function compileOne(source: string): RegExp | undefined {
  if (typeof source !== "string" || !source.trim() || source.length > MAX_PATTERN_LENGTH) return undefined;
  let body = source;
  let flags = "gm";
  const slash = body.match(/^\/(.*)\/([gimsuy]*)$/);
  if (slash) { body = slash[1]; flags = "gm" + [...new Set(slash[2].replace(/[gmsy]/g, ""))].join(""); }
  if (!body.includes("#")) return safeRegExp(body, flags);
  // Only the first `#` captures; later ones are treated as literal digits.
  const parts = body.split("#");
  return safeRegExp(parts.join("(\\d{1,3})"), flags);
}

function safeRegExp(source: string, flags: string): RegExp | undefined {
  try { return new RegExp(source, flags); } catch { return undefined; }
}

function normalizedList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string" && item.trim().length > 0 && item.length <= MAX_PATTERN_LENGTH)
    .filter(item => !!compileOne(item))
    .slice(0, MAX_PATTERNS);
}

/** Validate and normalize a raw config object, falling back to defaults per field. */
export function normalizeSplitRules(raw: unknown): SplitRules {
  const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  return {
    version: 1,
    questionPrefixes: Array.isArray(value.questionPrefixes) ? normalizedList(value.questionPrefixes) : [...DEFAULT_SPLIT_RULES.questionPrefixes],
    answerMarkers: Array.isArray(value.answerMarkers) ? normalizedList(value.answerMarkers) : [...DEFAULT_SPLIT_RULES.answerMarkers],
    analysisMarkers: Array.isArray(value.analysisMarkers) ? normalizedList(value.analysisMarkers) : [...DEFAULT_SPLIT_RULES.analysisMarkers],
    nonQuestionPatterns: Array.isArray(value.nonQuestionPatterns) ? normalizedList(value.nonQuestionPatterns) : [...DEFAULT_SPLIT_RULES.nonQuestionPatterns],
  };
}

export interface CompiledSplitRules {
  questionPrefixes: RegExp[];
  answerMarkers: RegExp[];
  analysisMarkers: RegExp[];
  nonQuestionPatterns: RegExp[];
}

export function compileSplitRules(rules?: SplitRules): CompiledSplitRules {
  const source = rules ?? DEFAULT_SPLIT_RULES;
  const compile = (items: string[]) => items.map(compileOne).filter((item): item is RegExp => !!item);
  return {
    questionPrefixes: compile(source.questionPrefixes),
    answerMarkers: compile(source.answerMarkers),
    analysisMarkers: compile(source.analysisMarkers),
    nonQuestionPatterns: compile(source.nonQuestionPatterns),
  };
}

export interface QuestionPrefixMatch { label: string; number?: string }

/** Match a custom question prefix at the start of `text`, resetting each regex before use. */
export function matchQuestionPrefix(text: string, compiled: CompiledSplitRules): QuestionPrefixMatch | undefined {
  for (const pattern of compiled.questionPrefixes) {
    pattern.lastIndex = 0;
    const match = pattern.exec(text);
    if (!match || match.index !== 0) continue;
    return { label: match[0].trim(), ...(match[1] ? { number: match[1] } : {}) };
  }
  return undefined;
}

export function hasMarkedLine(text: string, patterns: RegExp[]): boolean {
  return patterns.some(pattern => { pattern.lastIndex = 0; return pattern.test(text); });
}

/** True when the line is explicitly configured as not a question. */
export function isConfiguredNonQuestion(text: string, compiled: CompiledSplitRules): boolean {
  if (hasMarkedLine(text, compiled.nonQuestionPatterns)) return true;
  // A printed number before the instruction ("1. 注意事项：…") still marks non-question text.
  const withoutNumber = text.replace(/^\s*\d{1,3}\s*[.．、]\s*/, "");
  return withoutNumber !== text && hasMarkedLine(withoutNumber, compiled.nonQuestionPatterns);
}

/**
 * The printed question number at the start of a line: custom prefixes win, then
 * the built-in numeric anchor. Returns the label (e.g. `例1` or `6`).
 */
export function questionStartAt(text: string, rules?: SplitRules): string | undefined {
  const compiled = compileSplitRules(rules);
  if (isConfiguredNonQuestion(text, compiled)) return undefined;
  const custom = matchQuestionPrefix(text, compiled);
  // The matched marker already reads like the paper (`例1.`、`(1)`、`第1题`), so only its trailing
  // punctuation is dropped; rebuilding it from a stripped prefix turned `例1.` into `例.1`.
  if (custom) return custom.label.replace(/[ \t]*[.．、:：·]+$/, "").trim() || custom.label;
  return importPunctuatedQuestionStart(text);
}

/** A compact description for the organizing agent's prompt. */
export function splitRulesForPrompt(rules?: SplitRules): string {
  const source = rules ?? DEFAULT_SPLIT_RULES;
  const list = (items: string[]) => items.length ? items.map(item => `- \`${item}\``).join("\n") : "- （未配置）";
  return [
    "用户自定义试题标记规则（正则中 `#` 表示题号数字，优先于内置判断）：",
    "题目前缀：", list(source.questionPrefixes),
    "答案标记：", list(source.answerMarkers),
    "解析标记：", list(source.analysisMarkers),
    "非试题内容：", list(source.nonQuestionPatterns),
  ].join("\n");
}
