/**
 * The markers a teacher's originals print, kept per workspace: what opens a question ("例1．"), an answer, an analysis
 * ("【点拨】"), and lines that look numbered but are not questions. A teacher writes a marker as it is printed and
 * says what it opens; the number in it stands for any number, so "例1．" also finds "例12．". Converting by rules
 * reads an original with these markers on top of the built-in reading, without a model.
 */

import { chineseNumber } from "./answerSource";
import type { SplitRules } from "./splitRules";
import type { ChalkLeeQuestionCategory } from "@chalklee/format";

export type MarkerKind = "question" | "answer" | "analysis" | "heading" | "ignore";
export type MarkerNumber = "none" | "arabic" | "chinese" | "letter";

export interface MarkerRule {
  id: string;
  kind: MarkerKind;
  /** Printed before the number, or the whole marker when it has none. */
  prefix: string;
  number: MarkerNumber;
  /** Printed after the number. */
  suffix: string;
  /** For a heading: the level (1–6) the line becomes; 2 when the marker does not say. */
  level?: number;
  /** 一道题的标记属于哪一类题：例题、练习或作业。整理文档按它给题目设题类，纸上的编号也随之变成例1、练习1。 */
  category?: ChalkLeeQuestionCategory;
  /** 整理文档时把标记文字删掉（题号由题类自己画）；写成 false 就留着原文。 */
  removeText?: boolean;
}

/** 题类名，用于把手工写进文件的类别收成这三种。 */
const CATEGORY_IDS: readonly string[] = ["example", "practice", "homework"];

export interface MarkerRuleSet {
  version: 1;
  rules: MarkerRule[];
}

export const MARKER_KINDS: readonly MarkerKind[] = ["question", "answer", "analysis", "heading", "ignore"];
export const MARKER_KIND_LABELS: Record<MarkerKind, string> = { question: "题目", answer: "答案", analysis: "解析", heading: "标题", ignore: "不是题目" };

/** The level a heading marker makes its line, when the marker itself does not say. */
export const DEFAULT_HEADING_LEVEL = 2;

const MAX_RULES = 32;
const MAX_TEXT = 20;
const NUMBER_SAMPLES: Record<MarkerNumber, string> = { none: "", arabic: "1", chinese: "一", letter: "A" };
const NUMBER_PATTERNS: Record<MarkerNumber, string> = { none: "", arabic: "(\\d{1,3})", chinese: "([一二三四五六七八九十]{1,3})", letter: "([A-Za-z])" };
/** Full- and half-width forms of one mark are the same mark: a paper set in one font prints both. */
const SAME_MARK: Record<string, string> = {
  ".": "[.．]", "．": "[.．]", ":": "[:：]", "：": "[:：]", ",": "[,，]", "，": "[,，]",
  "(": "[(（]", "（": "[(（]", ")": "[)）]", "）": "[)）]", "[": "[[【]", "【": "[[【]", "]": "[\\]】]", "】": "[\\]】]"
};
/** `1. 例1`、`（一）练习3`: a list number or an item number may stand before a question marker. */
const LEADING_NUMBER = "(?:[（(]?[ \\t]*(?:\\d{1,3}|[一二三四五六七八九十]{1,3})[ \\t]*[）).．、][ \\t]*)?";

/** Printed text as a pattern: spaces may or may not be printed, and either width of a mark matches. */
const literal = (text: string) => [...text].map(character => /\s/.test(character) ? "[ \\t]*"
  : SAME_MARK[character] ?? (/[\\^$.*+?()[\]{}|/#-]/.test(character) ? `\\x${character.charCodeAt(0).toString(16).padStart(2, "0")}` : character)).join("");

/**
 * What one marker matches, at the start of a line. `withSuffix` false leaves off the mark printed after the number,
 * which is how a number the paper holds apart from the words is written ("例1" for 例1．).
 */
export function markerPattern(rule: MarkerRule, withSuffix = true): string {
  const leading = rule.kind === "question" && rule.number !== "none" ? LEADING_NUMBER : "";
  const suffix = withSuffix ? rule.suffix : "";
  const source = `^[ \\t]*${leading}${literal(rule.prefix)}${rule.number === "none" ? "" : "[ \\t]*"}${NUMBER_PATTERNS[rule.number]}${suffix ? "[ \\t]*" : ""}${literal(suffix)}`;
  return rule.number === "letter" ? `/${source}/i` : source;
}

/** The marker as a teacher reads it, e.g. `例1．`. */
export const markerExample = (rule: MarkerRule) => `${rule.prefix}${NUMBER_SAMPLES[rule.number]}${rule.suffix}`;

/** One marker as a regular expression, matching at the start of a line; undefined when it does not compile. */
export function markerRegExp(rule: MarkerRule, withSuffix = true): RegExp | undefined {
  const source = markerPattern(rule, withSuffix);
  const slash = /^\/(.*)\/(i?)$/.exec(source);
  try { return new RegExp(slash ? slash[1] : source, slash?.[2] ? "i" : ""); } catch { return undefined; }
}

/** What a marker matches at the start of a line, and the number it read; null when the line does not begin with it. */
export function markerMatch(rule: MarkerRule, text: string): { text: string; length: number; number?: number } | null {
  const found = markerRegExp(rule)?.exec(text);
  if (!found || !found[0].trim()) return null;
  const number = rule.number === "none" ? undefined : chineseNumber(found[1] ?? "");
  return { text: found[0], length: found[0].length, ...(number !== undefined ? { number } : {}) };
}

/** Whether a number the paper holds apart from the words spells this marker: "例1" for 例1．, "练习2" for 练习2．. */
export function markerNumberMatch(rule: MarkerRule, number: string): boolean {
  const words = number.trim();
  const found = markerRegExp(rule, false)?.exec(words);
  return Boolean(words && found && found[0].trim() === words);
}

/** The markers as the lists the source readers and the organizer match. */
export function compileMarkerRules(set: MarkerRuleSet): SplitRules {
  const of = (kind: MarkerKind) => set.rules.filter(rule => rule.kind === kind).map(rule => markerPattern(rule));
  // A line a teacher marked as a heading is not a question however it is numbered: it opens a section instead.
  const headings = set.rules.filter(rule => rule.kind === "heading").map(rule => ({ pattern: markerPattern(rule), level: rule.level ?? DEFAULT_HEADING_LEVEL }));
  return {
    version: 1, questionPrefixes: of("question"), answerMarkers: of("answer"), analysisMarkers: of("analysis"), nonQuestionPatterns: of("ignore"),
    ...(headings.length ? { headings } : {})
  };
}

const LETTER_MARKER = /^([A-Za-z])[ \t]*([.．、:：)）])/;
const MARKED_ARABIC = /^([^\d\s]{1,8}?)[ \t]*(\d{1,3})[ \t]*([.．、:：)）\]】题]{0,2})/;
const MARKED_CHINESE = /^([^\s一二三四五六七八九十]{0,8}?)[ \t]*([一二三四五六七八九十]{1,3})[ \t]*([、.．:：)）\]】题]{0,2})/;
const BARE_ARABIC = /^(\d{1,3})[ \t]*([.．、:：)）])(?!\d)/;

let generated = 0;
const freshId = () => `marker_${Date.now().toString(36)}${(++generated).toString(36)}`;

/**
 * A marker from how the teacher wrote it: the number in it stands for any number, the text around it is kept. A
 * marker without a number, such as `【点拨】`, is kept whole.
 */
export function markerRuleFromExample(kind: MarkerKind, example: string, id = freshId()): MarkerRule | undefined {
  const text = example.trim().slice(0, MAX_TEXT);
  if (!text) return undefined;
  const letter = kind !== "question" ? undefined : text.match(LETTER_MARKER);
  if (letter && letter[0].length === text.length) return { id, kind, prefix: "", number: "letter", suffix: letter[2] };
  const bare = text.match(BARE_ARABIC);
  if (bare && bare[0].length === text.length) return { id, kind, prefix: "", number: "arabic", suffix: bare[2] };
  for (const [pattern, number] of [[MARKED_ARABIC, "arabic"], [MARKED_CHINESE, "chinese"]] as const) {
    const found = text.match(pattern);
    if (found && found[0].length === text.length) return { id, kind, prefix: found[1], number, suffix: found[3] ?? "" };
  }
  // A number alone opens every numbered line; it says nothing the built-in reading does not.
  if (/^\d+$/.test(text)) return undefined;
  return { id, kind, prefix: text, number: "none", suffix: "" };
}

/**
 * The markers a workspace starts with: none. The labels worked examples and practice are commonly printed with ("例1",
 * "【变式1-1】", "跟踪训练2") are read without them; a teacher writes only what their originals print otherwise.
 */
export function defaultMarkerRules(): MarkerRuleSet {
  return { version: 1, rules: [] };
}

/** A saved list as it can be trusted: a marker that does not make sense is left out. */
export function normalizeMarkerRules(raw: unknown): MarkerRuleSet {
  const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : undefined;
  if (!value || !Array.isArray(value.rules)) return defaultMarkerRules();
  const rules: MarkerRule[] = [];
  for (const [index, item] of value.rules.entries()) {
    if (!item || typeof item !== "object" || rules.length >= MAX_RULES) continue;
    const rule = item as Record<string, unknown>;
    const kind = MARKER_KINDS.includes(rule.kind as MarkerKind) ? rule.kind as MarkerKind : undefined;
    const number = typeof rule.number === "string" && rule.number in NUMBER_PATTERNS ? rule.number as MarkerNumber : undefined;
    const prefix = typeof rule.prefix === "string" ? rule.prefix.slice(0, MAX_TEXT) : "", suffix = typeof rule.suffix === "string" ? rule.suffix.slice(0, MAX_TEXT) : "";
    if (!kind || !number || (number === "none" && !prefix.trim())) continue;
    const level = kind !== "heading" ? undefined : Math.min(6, Math.max(1, Math.round(Number(rule.level) || DEFAULT_HEADING_LEVEL)));
    // 题类只认这三种；删除标记文字只记 false，没写就是删。
    const category = typeof rule.category === "string" && CATEGORY_IDS.includes(rule.category) ? rule.category as ChalkLeeQuestionCategory : undefined;
    rules.push({
      id: typeof rule.id === "string" && rule.id ? rule.id.slice(0, 40) : `marker_${index + 1}`, kind, prefix, number, suffix,
      ...(level ? { level } : {}),
      ...(kind === "question" && category ? { category } : {}),
      ...(kind === "question" && rule.removeText === false ? { removeText: false } : {})
    });
  }
  return { version: 1, rules };
}

/** What a line of the original became, converting by rules: a question's first line or one of its parts, a title, or the document's own text. */
export type RuleLineKind = "question" | "stem" | "option" | "answer" | "analysis" | "heading" | "paragraph" | "ignore" | "kept";

export interface RuleLine {
  text: string;
  kind: RuleLineKind;
  /** A question's printed number or label; empty for one without. */
  label?: string;
  /** Where the conversion is not sure, as it will list it for checking. */
  doubt?: string;
  /** In a PDF: its page, and where on it in thousandths of the page. */
  page?: number;
  box?: [number, number, number, number];
}

/** What converting by rules makes of a whole original, before anything is saved. */
export type RulePreview = { lines: RuleLine[]; questions: number } | { unreadable: string };

/** A marker printed in a bracket, "【点拨】", "[例3]". */
const BRACKET_MARKER = /^[【\[［〔][^】\]］〕\s]{1,8}[】\]］〕]/;
/**
 * A label and its number, "例3．", "第2题", "Example 4:", "变式1" of "变式1-2"; the number's punctuation, a space or a
 * number of its own has to end it, so "共3道" is no label.
 */
const NUMBERED_MARKER = /^([^\d\s【\[［〔(（.．、,，:：;；]{1,8}?)[ \t]?(\d{1,3}|[一二三四五六七八九十]{1,3})([.．、:：)）题]|(?=[ \t])|(?=[-－—]\d)|$)/;
/** The number a label counts with, "例3．" 3, "材料二：" 2; none for a bracket or a word. */
export function markerNumber(marker: string): number | undefined {
  const match = marker.trim().match(NUMBERED_MARKER);
  return match ? chineseNumber(match[2]) : undefined;
}
/** A word and its colon, "点拨：", "解：". */
const WORD_MARKER = /^(?![A-Za-z][:：])[^\s\d:：，,。；;（(]{1,6}[:：]/;

/**
 * The marker a line begins with, as a teacher would write it, so a line the conversion reads wrong can be marked from
 * the line itself. A line beginning with no such label has none: its words are no marker.
 */
export function markerFromLine(line: string): string | undefined {
  const text = line.trim();
  const found = text.match(BRACKET_MARKER)?.[0] ?? text.match(NUMBERED_MARKER)?.[0] ?? text.match(WORD_MARKER)?.[0];
  return found?.trim() || undefined;
}
