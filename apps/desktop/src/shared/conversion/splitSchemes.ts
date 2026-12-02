/**
 * Rule schemes: the teacher's own question-marking standard, as named sets of
 * readable rules instead of one raw configuration.
 *
 * A scheme is compiled back to `SplitRules`, so every existing consumer keeps
 * working; the extra semantics (strip, until, level, question level) travel
 * beside it for the parts of the pipeline that can use them.
 */

import {
  compileSplitRules, DEFAULT_SPLIT_RULES, hasMarkedLine, isConfiguredNonQuestion, questionStartAt, type SplitRules
} from "./splitRules";

export type RuleGroup = "question" | "answer" | "analysis" | "ignore";

export type RuleNumberKind = "none" | "arabic" | "chinese" | "letter" | "multi-dash" | "multi-dot";

export interface RuleEntry {
  id: string;
  group: RuleGroup;
  enabled: boolean;
  /** Literal text opening the line, e.g. `例`. A value starting with `re:` is a regex fragment. */
  prefix: string;
  number: RuleNumberKind;
  /** Literal text after the number, e.g. `】`. A value starting with `re:` is a regex fragment. */
  suffix: string;
  /** Letters match regardless of case; on by default. */
  caseSensitive?: boolean;
  /** `1. 例1`、`（一）练习3`: a project number or symbol before the prefix still matches. */
  ignorePrefixNoise?: boolean;
  /** Spaces inside the marker may be absent or several. */
  ignoreSpace?: boolean;
  /** Drop the marker from the text once matched (the AI is told `stripPrefix`). */
  strip?: boolean;
  /** Heading level this rule sets (0 = not a heading). */
  level?: number;
  /** What kind of question the rule opens. */
  questionLevel?: "question" | "sub" | "group";
  /** How the number is written into the document. */
  numberMode?: "auto" | "fixed" | "none";
  /** Label template for `fixed`, `{n}` being the number, e.g. `例{n}`. */
  label?: string;
  /** Where the region this rule opens ends. Spoken to the AI; the engine also uses the next marker. */
  until?: Array<"nextQuestion" | "answer" | "analysis" | "heading" | "blank">;
  /** Conditions for the rule to apply. */
  when?: { notHeading?: boolean; inAnswerRegion?: boolean; atLineStart?: boolean };
  /** Legacy or advanced: a whole regex, `#` standing for a 1–3 digit number. */
  pattern?: string;
}

export interface RuleScheme {
  id: string;
  name: string;
  note?: string;
  builtin?: boolean;
  updatedAt?: string;
  rules: RuleEntry[];
}

export interface SplitSchemeSet {
  version: 2;
  activeSchemeId: string;
  schemes: RuleScheme[];
}

/** What a conversion keeps about the scheme it used. */
export interface SplitSchemeRef {
  id: string;
  name: string;
  /** Changes whenever the scheme changes, so a conversion is not reused across standards. */
  digest: string;
  /** The scheme as the AI reads it. */
  summary: string;
}

const MAX_RULES = 64;
const NUMBER_SAMPLES: Record<RuleNumberKind, string> = {
  none: "", arabic: "1", chinese: "一", letter: "A", "multi-dash": "1-1", "multi-dot": "1.1"
};
const NUMBER_PATTERNS: Record<RuleNumberKind, string> = {
  none: "",
  arabic: "(\\d{1,3})",
  chinese: "([一二三四五六七八九十百]{1,3})",
  letter: "([A-Za-z])",
  "multi-dash": "(\\d{1,2}-\\d{1,2})",
  "multi-dot": "(\\d{1,2}\\.\\d{1,2})"
};
export const RULE_GROUPS: readonly RuleGroup[] = ["question", "answer", "analysis", "ignore"];
export const RULE_GROUP_LABELS: Record<RuleGroup, string> = {
  question: "题目开始于", answer: "答案开始于", analysis: "解析开始于", ignore: "不属于题目"
};
/** Short names, for a line of counts beside a scheme's name. */
export const RULE_GROUP_SHORT: Record<RuleGroup, string> = {
  question: "题目", answer: "答案", analysis: "解析", ignore: "不算题"
};
export const RULE_GROUP_HINTS: Record<RuleGroup, string> = {
  question: "把这些行当作一道新题的开头",
  answer: "这些行之后是答案",
  analysis: "这些行之后是解析",
  ignore: "看着像题号，其实是说明文字"
};
export const RULE_NUMBER_LABELS: Record<RuleNumberKind, string> = {
  none: "没有题号", arabic: "1、2、3", chinese: "一、二、三", letter: "A、B、C", "multi-dash": "1-1、1-2", "multi-dot": "1.1、1.2"
};
export const RULE_NUMBER_MODE_LABELS: Record<NonNullable<RuleEntry["numberMode"]>, string> = {
  auto: "按全卷顺序编号", fixed: "按原文印出", none: "不显示题号"
};
export const RULE_QUESTION_LEVEL_LABELS: Record<NonNullable<RuleEntry["questionLevel"]>, string> = {
  question: "独立的一道题", sub: "上一题的小问", group: "题组材料"
};
export const UNTIL_LABELS: Record<NonNullable<RuleEntry["until"]>[number], string> = {
  nextQuestion: "下一道题", answer: "答案", analysis: "解析", heading: "章节标题", blank: "答题横线"
};
export const RULE_UNTIL_OPTIONS = Object.keys(UNTIL_LABELS) as Array<NonNullable<RuleEntry["until"]>[number]>;
export const RULE_WHEN_LABELS: Record<keyof NonNullable<RuleEntry["when"]>, string> = {
  notHeading: "不是章节标题时才算", inAnswerRegion: "只在答案区内生效", atLineStart: "必须在行首"
};
export const RULE_WHEN_OPTIONS = Object.keys(RULE_WHEN_LABELS) as Array<keyof NonNullable<RuleEntry["when"]>>;

/** `1. 例1`、`（一）练习3`: an optional project number or symbol ahead of the marker. */
const PREFIX_NOISE = "(?:[（(]?[ \\t]*(?:\\d{1,3}|[一二三四五六七八九十]{1,3})[ \\t]*[）).．、][ \\t]*)?";

const escapeLiteral = (value: string) => value.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** Literal text, or a regex fragment when it starts with `re:`. */
function fragment(value: string, ignoreSpace: boolean): string {
  if (value.startsWith("re:")) return value.slice(3);
  const escaped = escapeLiteral(value);
  return ignoreSpace ? escaped.replace(/ /g, "[ \\t]*") : escaped;
}

/** The regex source one entry contributes, or undefined when it cannot be built. */
export function ruleEntryPattern(entry: RuleEntry): string | undefined {
  if (entry.pattern?.trim()) return entry.pattern.trim();
  const prefix = entry.prefix ?? "";
  const suffix = entry.suffix ?? "";
  if (!prefix && !suffix && entry.number === "none") return undefined;
  // A number anchor only works at the start of a line; a marker without one can sit anywhere in it.
  const anchored = entry.number === "none" ? "" : "^[ \\t]*";
  const noise = entry.number !== "none" && entry.ignorePrefixNoise ? PREFIX_NOISE : "";
  const source = `${anchored}${noise}${fragment(prefix, entry.ignoreSpace === true)}${NUMBER_PATTERNS[entry.number]}${fragment(suffix, entry.ignoreSpace === true)}`;
  // Letter markers match either case unless the rule asks otherwise.
  return entry.number === "letter" && !entry.caseSensitive ? `/${source}/i` : source;
}

/** The scheme as the four arrays every consumer already understands. */
export function compileScheme(scheme: RuleScheme): SplitRules {
  const patterns = (group: RuleGroup) => scheme.rules
    .filter(rule => rule.enabled && rule.group === group)
    .map(ruleEntryPattern)
    .filter((value): value is string => !!value);
  return {
    version: 1,
    questionPrefixes: patterns("question"),
    answerMarkers: patterns("answer"),
    analysisMarkers: patterns("analysis"),
    nonQuestionPatterns: patterns("ignore")
  };
}

/** A stable short digest of what a scheme does, used in cache keys and conversion records. */
export function schemeDigest(scheme: RuleScheme): string {
  const text = JSON.stringify({ name: scheme.name, rules: scheme.rules.map(rule => ({ ...rule, id: undefined, enabled: rule.enabled })) });
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** One character standing for a regex suffix, so the example reads like the printed marker. */
function sampleSuffix(value: string | undefined): string {
  if (!value || !value.startsWith("re:")) return value ?? "";
  const body = value.slice(3);
  const characterClass = body.match(/^\^?\[([^\]]*)\]/);
  if (characterClass) return characterClass[1].replace(/\\/g, "").charAt(0);
  return body.replace(/\\/g, "").replace(/[?*+^$(){}|]/g, "").slice(0, 1);
}

/** A readable example of what a rule matches, e.g. `例1.`. */
export function ruleExample(rule: RuleEntry): string {
  if (rule.pattern && !rule.prefix) return rule.pattern.replace("#", "1").replace(/^\^/, "").replace(/\[ \\t\]\*/g, "");
  return `${rule.prefix}${NUMBER_SAMPLES[rule.number]}${sampleSuffix(rule.suffix)}`;
}

/** What one rule does, in the words both the settings window and the AI read. */
export function ruleSummary(rule: RuleEntry): string {
  const parts: string[] = [];
  if (rule.strip) parts.push("标记要从正文中去掉");
  if (rule.numberMode === "fixed" && rule.label) parts.push(`题号按原样印出（如「${rule.label.replace("{n}", NUMBER_SAMPLES[rule.number] || "1")}」）`);
  if (rule.numberMode === "auto") parts.push("题号按全卷顺序自动编号");
  if (rule.numberMode === "none") parts.push("不显示题号");
  if (rule.questionLevel === "sub") parts.push("是上一题的小问");
  if (rule.questionLevel === "group") parts.push("是题组的材料或小题列表");
  if (rule.when?.notHeading) parts.push("不是章节标题时才算");
  if (rule.when?.inAnswerRegion) parts.push("只在答案区内生效");
  if (rule.until?.length) parts.push(`遇到${rule.until.map(item => UNTIL_LABELS[item]).join("、")}即结束`);
  // These decide what actually matches, and the AI reads the same sentence: leaving them out made a rule
  // that tolerates `1. 例1` read as an exact `例1` to the model.
  if (rule.ignoreSpace) parts.push("标记内的空格可有可无");
  if (rule.ignorePrefixNoise) parts.push("标记前的项目号可有可无（如「1. 例1」也算）");
  if (rule.number === "letter" && rule.caseSensitive) parts.push("字母区分大小写");
  return parts.join("，");
}

/** The scheme written out for the AI: what starts a question, what ends it, what is not one. */
export function describeScheme(scheme: RuleScheme): string {
  const lines = [`老师的切题方案「${scheme.name}」（以下标记优先于程序内置的判断）：`];
  for (const group of RULE_GROUPS) {
    const rules = scheme.rules.filter(rule => rule.enabled && rule.group === group);
    if (!rules.length) continue;
    lines.push(`${RULE_GROUP_LABELS[group]}：`);
    for (const rule of rules) {
      const summary = ruleSummary(rule);
      lines.push(`- 形如「${ruleExample(rule)}」的行${summary ? `，${summary}` : ""}`);
    }
  }
  if (lines.length === 1) lines.push("（这个方案没有启用任何规则，按程序内置的判断整理。）");
  // A note is how a requirement no rule can express still reaches the agent: "页脚不算题" has no field.
  if (scheme.note) lines.push(`备注：${scheme.note}`);
  return lines.join("\n");
}

export type RulePreviewKind = "question" | "answer" | "analysis" | "option" | "ignore" | "body";

export interface RulePreviewLine {
  text: string;
  kind: RulePreviewKind;
  /** The marker the line was recognized by, e.g. `例1`. */
  marker?: string;
}

const PREVIEW_OPTION = /^\s*([A-H])[.．、:：)）]\s*(.+)$/;

/**
 * How a scheme reads a pasted block of lines. The checks run in the same order as the local
 * converter's own loop, so what the settings window shows is what a conversion would do.
 */
export function previewScheme(scheme: RuleScheme, text: string): RulePreviewLine[] {
  const rules = compileScheme(scheme);
  const compiled = compileSplitRules(rules);
  const result: RulePreviewLine[] = [];
  let inQuestion = false;
  let region: "stem" | "answer" | "analysis" = "stem";
  for (const raw of text.split("\n")) {
    const line = raw.replace(/[ \t]+$/, "");
    if (!line.trim()) continue;
    if (isConfiguredNonQuestion(line, compiled)) { result.push({ text: line, kind: "ignore" }); continue; }
    const marker = questionStartAt(line, rules);
    if (marker) {
      inQuestion = true;
      region = "stem";
      result.push({ text: line, kind: "question", marker });
      continue;
    }
    // Answer and analysis markers only take effect inside a question, as in the converter.
    if (inQuestion && hasMarkedLine(line, compiled.answerMarkers)) { region = "answer"; result.push({ text: line, kind: "answer" }); continue; }
    if (inQuestion && hasMarkedLine(line, compiled.analysisMarkers)) { region = "analysis"; result.push({ text: line, kind: "analysis" }); continue; }
    if (inQuestion && region === "stem" && PREVIEW_OPTION.test(line)) { result.push({ text: line, kind: "option" }); continue; }
    result.push({ text: line, kind: "body" });
  }
  return result;
}

/** What a line looks like it is made of, so a rule can be started from an example. */
export interface RuleGuess {
  prefix: string;
  number: RuleNumberKind;
  suffix: string;
}

const LETTER_MARKER = /^([A-Za-z])[ \t]*([.．、:：)）])/;
const MARKED_ARABIC = /^([^\d\s]{1,8})[ \t]*(\d{1,3})[ \t]*([.．、:：)）\]】]?)/;
const MARKED_CHINESE = /^([^\d\s一二三四五六七八九十]{0,8})[ \t]*([一二三四五六七八九十]{1,3})[ \t]*([、.．:：)）]?)/;
// A bare number only opens a marker when a punctuation follows it and no digit does, so `1.36` stays text.
const BARE_ARABIC = /^(\d{1,3})[ \t]*([.．、:：)）])(?!\d)/;
const BRACKET_HEAD = /^(【[^】]{1,10}】|\[[^\]]{1,10}\])/;
const PHRASE_HEAD = /^([^\s：:，,、。；;！!？?]{1,8})/;

/**
 * Splits the opening of a line into the prefix, number and suffix a rule is made of, so a teacher can
 * paste a line they know and get a rule to adjust instead of writing a regex from scratch.
 */
export function guessRuleFromLine(line: string): RuleGuess | undefined {
  const text = line.trim();
  if (!text) return undefined;
  const letter = text.match(LETTER_MARKER);
  if (letter) return { prefix: "", number: "letter", suffix: letter[2] };
  const marked = text.match(MARKED_ARABIC);
  if (marked) return { prefix: marked[1], number: "arabic", suffix: marked[3] ?? "" };
  const chinese = text.match(MARKED_CHINESE);
  if (chinese) return { prefix: chinese[1], number: "chinese", suffix: chinese[3] ?? "" };
  const bare = text.match(BARE_ARABIC);
  if (bare) return { prefix: "", number: "arabic", suffix: bare[2] };
  // No number: a bracketed label or the word before the colon is the whole marker.
  const head = text.match(BRACKET_HEAD) ?? text.match(PHRASE_HEAD);
  // A line that opens with digits (`1.36 的平方根`) is arithmetic, not a marker; leave it alone.
  if (head && !/^\d/.test(head[1])) return { prefix: head[1], number: "none", suffix: "" };
  return undefined;
}

/** A rule built from a guessed marker, with the settings that marker usually wants. */
export function ruleFromGuess(group: RuleGroup, guess: RuleGuess): RuleEntry {
  const entry = createRuleEntry(group);
  entry.prefix = guess.prefix;
  entry.number = guess.number;
  entry.suffix = guess.suffix;
  if (group === "question") {
    entry.strip = true;
    entry.ignoreSpace = true;
    entry.ignorePrefixNoise = true;
    if (guess.number === "none") entry.numberMode = "none";
    else if (!guess.prefix.trim()) entry.numberMode = "auto";
    else {
      // `例1.` prints its own number, so the document keeps the teacher's numbering.
      entry.numberMode = "fixed";
      entry.label = `${guess.prefix}{n}`;
    }
  } else {
    entry.numberMode = "none";
    entry.strip = false;
  }
  return entry;
}

function normalizedRule(raw: unknown, index: number): RuleEntry | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const value = raw as Record<string, unknown>;
  const group = RULE_GROUPS.includes(value.group as RuleGroup) ? value.group as RuleGroup : undefined;
  if (!group) return undefined;
  const number = (typeof value.number === "string" && value.number in NUMBER_PATTERNS ? value.number : "none") as RuleNumberKind;
  const prefix = typeof value.prefix === "string" ? value.prefix.slice(0, 120) : "";
  const suffix = typeof value.suffix === "string" ? value.suffix.slice(0, 120) : "";
  const pattern = typeof value.pattern === "string" ? value.pattern.slice(0, 300) : undefined;
  if (!prefix && !suffix && number === "none" && !pattern) return undefined;
  const entry: RuleEntry = {
    id: typeof value.id === "string" && value.id ? value.id.slice(0, 80) : `rule_${index + 1}`,
    group,
    enabled: value.enabled !== false,
    prefix, number, suffix
  };
  if (pattern) entry.pattern = pattern;
  if (value.caseSensitive === true) entry.caseSensitive = true;
  if (value.ignorePrefixNoise === true) entry.ignorePrefixNoise = true;
  if (value.ignoreSpace === true) entry.ignoreSpace = true;
  if (value.strip === true) entry.strip = true;
  if (typeof value.level === "number" && value.level >= 0 && value.level <= 6) entry.level = Math.round(value.level);
  if (value.questionLevel === "question" || value.questionLevel === "sub" || value.questionLevel === "group") entry.questionLevel = value.questionLevel;
  if (value.numberMode === "auto" || value.numberMode === "fixed" || value.numberMode === "none") entry.numberMode = value.numberMode;
  if (typeof value.label === "string" && value.label) entry.label = value.label.slice(0, 40);
  if (Array.isArray(value.until)) {
    const until = value.until.filter((item): item is NonNullable<RuleEntry["until"]>[number] => typeof item === "string" && item in UNTIL_LABELS);
    if (until.length) entry.until = [...new Set(until)];
  }
  if (value.when && typeof value.when === "object") {
    const when = value.when as Record<string, unknown>;
    const conditions: NonNullable<RuleEntry["when"]> = {};
    if (when.notHeading === true) conditions.notHeading = true;
    if (when.inAnswerRegion === true) conditions.inAnswerRegion = true;
    if (when.atLineStart === true) conditions.atLineStart = true;
    if (Object.keys(conditions).length) entry.when = conditions;
  }
  return ruleEntryPattern(entry) ? entry : undefined;
}

/** Trusted schemes only: invalid rules are dropped rather than breaking a conversion. */
export function normalizeScheme(raw: unknown, fallbackId = "scheme"): RuleScheme {
  const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const rules = Array.isArray(value.rules)
    ? value.rules.map(normalizedRule).filter((rule): rule is RuleEntry => !!rule).slice(0, MAX_RULES)
    : [];
  const scheme: RuleScheme = {
    id: typeof value.id === "string" && value.id ? value.id.slice(0, 80) : fallbackId,
    name: typeof value.name === "string" && value.name.trim() ? value.name.trim().slice(0, 60) : "未命名方案",
    rules
  };
  if (typeof value.note === "string" && value.note) scheme.note = value.note.slice(0, 200);
  if (value.builtin === true) scheme.builtin = true;
  if (typeof value.updatedAt === "string") scheme.updatedAt = value.updatedAt;
  return scheme;
}

export function normalizeSchemeSet(raw: unknown): SplitSchemeSet {
  const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const schemes = Array.isArray(value.schemes)
    ? value.schemes.map((item, index) => normalizeScheme(item, `scheme_${index + 1}`)).filter(scheme => scheme.rules.length > 0 || scheme.builtin === true)
    : [];
  const list = schemes.length ? schemes : DEFAULT_SCHEMES.map(scheme => ({ ...scheme, rules: scheme.rules.map(rule => ({ ...rule })) }));
  const active = typeof value.activeSchemeId === "string" && list.some(scheme => scheme.id === value.activeSchemeId)
    ? value.activeSchemeId
    : list[0].id;
  return { version: 2, activeSchemeId: active, schemes: list };
}

const rule = (id: string, group: RuleGroup, prefix: string, options: Partial<RuleEntry> = {}): RuleEntry => ({
  id, group, enabled: group === "question", prefix, number: "arabic", suffix: "", ...options
});

/** Built-in schemes. Only the question rules are on: answer and analysis markers are left to the AI. */
export const DEFAULT_SCHEMES: RuleScheme[] = [
  {
    id: "handout", name: "通用讲义", builtin: true,
    note: "例题、练习带题号；答案与解析交给 AI 判断",
    rules: [
      rule("q-example", "question", "例", { numberMode: "fixed", label: "例{n}", strip: true, ignoreSpace: true, ignorePrefixNoise: true, suffix: "re:[.．、:：]?", when: { notHeading: true }, until: ["nextQuestion", "answer"] }),
      rule("q-example-word", "question", "例题", { numberMode: "fixed", label: "例题{n}", strip: true, ignoreSpace: true, ignorePrefixNoise: true, suffix: "re:[.．、:：]?", when: { notHeading: true }, until: ["nextQuestion", "answer"] }),
      rule("q-practice", "question", "练习", { numberMode: "fixed", label: "练习{n}", strip: true, ignoreSpace: true, ignorePrefixNoise: true, suffix: "re:[.．、:：]?", when: { notHeading: true }, until: ["nextQuestion", "answer"] }),
      rule("q-exercise", "question", "习题", { numberMode: "fixed", label: "习题{n}", strip: true, ignoreSpace: true, ignorePrefixNoise: true, suffix: "re:[.．、:：]?", when: { notHeading: true }, until: ["nextQuestion", "answer"] }),
      rule("q-variant", "question", "变式", { numberMode: "fixed", label: "变式{n}", strip: true, ignoreSpace: true, ignorePrefixNoise: true, suffix: "re:[.．、:：]?", when: { notHeading: true }, until: ["nextQuestion", "answer"] }),
      rule("a-key", "answer", "【答案】", { number: "none", enabled: false, strip: false, until: ["nextQuestion", "analysis"] }),
      rule("a-colon", "answer", "答案", { number: "none", enabled: false, suffix: "re:[:：]", until: ["nextQuestion", "analysis"] }),
      rule("x-analysis", "analysis", "【解析】", { number: "none", enabled: false }),
      rule("x-explain", "analysis", "解析", { number: "none", enabled: false, suffix: "re:[:：]" }),
      rule("n-notice", "ignore", "注意事项", { number: "none", enabled: false }),
      rule("n-before", "ignore", "答题前", { number: "none", enabled: false })
    ]
  },
  {
    id: "math-exam", name: "数学试卷", builtin: true,
    note: "括号标号的例题、第几题，以及小题（1）（2）",
    rules: [
      rule("q-example-bracket", "question", "【例", { numberMode: "fixed", label: "例{n}", strip: true, suffix: "】", ignorePrefixNoise: true, when: { notHeading: true } }),
      rule("q-variant-bracket", "question", "【变式", { numberMode: "fixed", label: "变式{n}", strip: true, suffix: "】", ignorePrefixNoise: true, when: { notHeading: true } }),
      rule("q-number", "question", "第", { numberMode: "auto", strip: true, ignoreSpace: true, suffix: "re:[ \\t]*题[.．、:：]?", when: { notHeading: true } }),
      rule("q-sub", "question", "(", { number: "arabic", numberMode: "auto", questionLevel: "sub", strip: true, suffix: ")" }),
      rule("a-key", "answer", "【答案】", { number: "none", enabled: false }),
      rule("x-analysis", "analysis", "【解析】", { number: "none", enabled: false }),
      rule("x-review", "analysis", "【点评】", { number: "none", enabled: false }),
      rule("n-notice", "ignore", "注意事项", { number: "none", enabled: false })
    ]
  },
  {
    id: "english-exam", name: "英语试卷", builtin: true,
    note: "阿拉伯题号与 A–H 选项；大节标题不算题目",
    rules: [
      rule("q-number", "question", "", { numberMode: "auto", when: { notHeading: true } }),
      rule("n-section", "ignore", "第一节", { number: "none", enabled: false }),
      rule("n-part", "ignore", "Part", { number: "none", enabled: false, ignoreSpace: true }),
      rule("a-key", "answer", "【答案】", { number: "none", enabled: false }),
      rule("x-analysis", "analysis", "【解析】", { number: "none", enabled: false })
    ]
  },
  {
    id: "primary-oral", name: "小学口算", builtin: true,
    note: "只有题号，答案与解析一律交给 AI",
    rules: [
      rule("q-number", "question", "", { numberMode: "auto", when: { notHeading: true } }),
      rule("q-circle", "question", "", { number: "chinese", numberMode: "fixed", label: "{n}", suffix: "re:[、.．]" })
    ]
  }
];

/** The built-ins as a set with the first one active, for a workspace that never saved a scheme. */
export function defaultSchemeSet(): SplitSchemeSet {
  return { version: 2, activeSchemeId: DEFAULT_SCHEMES[0].id, schemes: DEFAULT_SCHEMES.map(scheme => ({ ...scheme, rules: scheme.rules.map(entry => ({ ...entry })) })) };
}

/** An old v1 configuration as a scheme, so an upgrade keeps converting as before. */
export function schemeFromSplitRules(rules: SplitRules, name = "旧规则"): RuleScheme {
  const entry = (group: RuleGroup, pattern: string, index: number): RuleEntry => ({
    id: `legacy-${group}-${index + 1}`, group, enabled: true, prefix: "", number: "none", suffix: "", pattern
  });
  const scheme: RuleScheme = {
    id: "legacy", name, note: "由升级前的切题规则迁移，行为保持不变",
    rules: [
      ...rules.questionPrefixes.map((pattern, index) => entry("question", pattern, index)),
      ...rules.answerMarkers.map((pattern, index) => entry("answer", pattern, index)),
      ...rules.analysisMarkers.map((pattern, index) => entry("analysis", pattern, index)),
      ...rules.nonQuestionPatterns.map((pattern, index) => entry("ignore", pattern, index))
    ]
  };
  return scheme;
}

/** What a conversion carries about its scheme. */
export function schemeRef(scheme: RuleScheme): SplitSchemeRef {
  return { id: scheme.id, name: scheme.name, digest: schemeDigest(scheme), summary: describeScheme(scheme) };
}

export function findScheme(set: SplitSchemeSet, id?: string): RuleScheme | undefined {
  if (id) return set.schemes.find(scheme => scheme.id === id);
  return set.schemes.find(scheme => scheme.id === set.activeSchemeId) ?? set.schemes[0];
}

/** Runs of the marker rules a scheme leaves at its defaults, for the settings summary. */
export function schemeCounts(scheme: RuleScheme): Record<RuleGroup, number> {
  return {
    question: scheme.rules.filter(rule => rule.group === "question" && rule.enabled).length,
    answer: scheme.rules.filter(rule => rule.group === "answer" && rule.enabled).length,
    analysis: scheme.rules.filter(rule => rule.group === "analysis" && rule.enabled).length,
    ignore: scheme.rules.filter(rule => rule.group === "ignore" && rule.enabled).length
  };
}

/** One line describing what a scheme covers, for its row in the settings list. */
export function schemeSummary(scheme: RuleScheme): string {
  const counts = schemeCounts(scheme);
  const parts = RULE_GROUPS.filter(group => counts[group] > 0).map(group => `${RULE_GROUP_SHORT[group]} ${counts[group]}`);
  const hidden = scheme.rules.length - RULE_GROUPS.reduce((total, group) => total + counts[group], 0);
  const list = parts.length ? parts.join(" · ") : "没有启用的规则";
  return hidden > 0 ? `${list}（另有 ${hidden} 条已关闭）` : list;
}

let generated = 0;

/** A fresh id for a scheme or rule the teacher creates in the settings window. */
function freshId(prefix: string): string {
  generated += 1;
  return `${prefix}_${Date.now().toString(36)}${generated.toString(36)}`;
}

/** A new rule: a numbered line, the shape most handouts print. */
export function createRuleEntry(group: RuleGroup): RuleEntry {
  return { id: freshId(group), group, enabled: true, prefix: "", number: "arabic", suffix: "", numberMode: "auto", strip: true };
}

/**
 * A new scheme, optionally seeded from an existing one. A copy is never built in: the teacher may
 * rename, edit and delete it, and its rules get fresh ids so the two never answer to the same key.
 */
export function createScheme(name: string, from?: RuleScheme): RuleScheme {
  const rules = from && from.rules.length ? from.rules.map(rule => ({ ...rule, id: freshId(rule.group) })) : [createRuleEntry("question")];
  return { id: freshId("scheme"), name, rules };
}

/** A name that neither overloads an existing one nor a previous copy. */
export function uniqueSchemeName(base: string, taken: readonly string[]): string {
  if (!taken.includes(base)) return base;
  for (let index = 2; index < 100; index++) {
    const candidate = `${base} ${index}`;
    if (!taken.includes(candidate)) return candidate;
  }
  return `${base} ${Date.now().toString(36)}`;
}

/** A name for a copy of `name`. */
export function copySchemeName(name: string, taken: readonly string[]): string {
  return uniqueSchemeName(`${name} 副本`, taken);
}

/** What a shared scheme file says it is, so a stray JSON is not mistaken for one. */
export const SCHEME_BUNDLE_FORMAT = "chalklee/split-schemes";
export const SCHEME_BUNDLE_VERSION = 1;

export interface SchemeBundle {
  format: typeof SCHEME_BUNDLE_FORMAT;
  version: number;
  exportedAt?: string;
  schemes: RuleScheme[];
}

/** One file a teacher can hand to a colleague. A copy is never built in: the receiver can edit it. */
export function createSchemeBundle(schemes: readonly RuleScheme[]): SchemeBundle {
  return {
    format: SCHEME_BUNDLE_FORMAT,
    version: SCHEME_BUNDLE_VERSION,
    exportedAt: new Date().toISOString(),
    schemes: schemes.map(scheme => ({
      id: scheme.id,
      name: scheme.name,
      ...(scheme.note ? { note: scheme.note } : {}),
      rules: scheme.rules.map(rule => ({ ...rule }))
    }))
  };
}

export interface SchemeBundleRead {
  schemes: RuleScheme[];
  /** Rules dropped because they could not produce a pattern. */
  skipped: number;
}

/**
 * Reads a shared file leniently: our own bundle, a whole `切题方案.json`, a single scheme, or a bare
 * array of schemes. Rules that cannot match anything are counted and skipped, never fatal.
 */
export function readSchemeBundle(raw: unknown): SchemeBundleRead {
  const object = raw && typeof raw === "object" ? raw as Record<string, unknown> : undefined;
  const list: unknown[] = Array.isArray(raw) ? raw
    : Array.isArray(object?.schemes) ? object.schemes
      : object && Array.isArray(object.rules) ? [object]
        : [];
  let skipped = 0;
  const schemes: RuleScheme[] = [];
  for (const [index, item] of list.entries()) {
    const declared = item && typeof item === "object" && Array.isArray((item as Record<string, unknown>).rules)
      ? ((item as Record<string, unknown>).rules as unknown[]).length
      : 0;
    const scheme = normalizeScheme(item, `imported_${index + 1}`);
    skipped += Math.max(0, declared - scheme.rules.length);
    if (scheme.rules.length) schemes.push(scheme);
  }
  return { schemes, skipped };
}

/** Adds imported schemes to a set, each with a fresh id and a name that does not collide. */
export function importIntoSchemeSet(set: SplitSchemeSet, schemes: readonly RuleScheme[]): { set: SplitSchemeSet; names: string[] } {
  const taken = set.schemes.map(item => item.name);
  const added: RuleScheme[] = [];
  const names: string[] = [];
  for (const scheme of schemes) {
    // A name that is free stays as the sender wrote it; only a collision is marked as a copy.
    const name = taken.includes(scheme.name) ? copySchemeName(scheme.name, taken) : scheme.name;
    const copy = createScheme(name, scheme);
    if (scheme.note) copy.note = scheme.note;
    taken.push(name);
    added.push(copy);
    names.push(name);
  }
  // The first imported scheme becomes current: importing means the teacher wants to try it.
  if (!added.length) return { set, names };
  return { set: { ...set, schemes: [...set.schemes, ...added], activeSchemeId: added[0].id }, names };
}

/** The v1 defaults, kept so nothing that still imports them changes behaviour. */
export const LEGACY_DEFAULT_RULES: SplitRules = DEFAULT_SPLIT_RULES;

/**
 * Dispatched on `window` after the saved schemes change, so the workspace menu picks up a scheme
 * added, renamed or activated in the settings window without a reload.
 */
export const SPLIT_SCHEMES_CHANGED_EVENT = "chalklee:split-schemes-changed";
