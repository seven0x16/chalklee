/**
 * Deterministic Markdown → concise ChalkLee blocks, driven only by SplitRules.
 *
 * This is the local converter offered beside the AI conversion: it never calls a
 * model. It reads Markdown line by line, uses the same custom markers as the AI
 * pipeline, and emits the concise block format accepted by `agentContentBlocks`.
 * The result is a best-effort structure for well-marked handouts; a teacher can
 * still proofread it with the AI afterwards.
 */

import { DEFAULT_SPLIT_RULES, compileSplitRules, hasMarkedLine, isConfiguredNonQuestion, matchQuestionPrefix, questionStartAt, type CompiledSplitRules, type SplitRules } from "./splitRules";

type LocalBlock =
  | { type: "heading"; level: number; text: string }
  | { type: "paragraph"; text: string }
  | { type: "table"; rows: string[][]; header?: boolean }
  | LocalQuestion;

interface LocalQuestion {
  type: "question";
  kind: "choice" | "solution";
  number: string;
  stem: string[];
  options?: Array<{ label: string; content: string[] }>;
  answer?: string[];
  analysis?: string[];
  given: true;
}

interface QuestionDraft {
  number: string;
  stem: string[];
  options: Array<{ label: string; content: string[] }>;
  answer: string[];
  analysis: string[];
}

/** Provenance label written on archives produced by the local rule converter. */
export const LOCAL_RULE_SOURCE_LABEL = "本地规则识别";

/** The label to record, naming the scheme the conversion ran with. */
export function localRuleSourceLabel(schemeName?: string): string {
  const name = schemeName?.trim();
  return name ? `${LOCAL_RULE_SOURCE_LABEL} · ${name}` : LOCAL_RULE_SOURCE_LABEL;
}

/**
 * True for a label the local converter writes: the bare stem, or the stem followed by the scheme
 * it used. Archives written before schemes existed carry the bare stem, so both must count.
 */
export function isLocalRuleSourceLabel(label?: string): boolean {
  return label === LOCAL_RULE_SOURCE_LABEL || label?.startsWith(`${LOCAL_RULE_SOURCE_LABEL} ·`) === true;
}

/** The scheme name a local rule label carries, when it names one. */
export function localRuleSchemeName(label?: string): string | undefined {
  if (!label || !isLocalRuleSourceLabel(label)) return undefined;
  return label.slice(LOCAL_RULE_SOURCE_LABEL.length).replace(/^\s*·\s*/, "").trim() || undefined;
}

export interface LocalConversionResult {
  /** Title from the first level-one heading, when there is one. */
  title: string;
  /** Concise blocks ready for `agentContentBlocks`. */
  blocks: LocalBlock[];
  questionCount: number;
  warnings: string[];
}

const TABLE_SEPARATOR = /^\s*\|?\s*:?-{1,}:?\s*(?:\|\s*:?-{1,}:?\s*)+\|?\s*$/;
const OPTION_LINE = /^\s*([A-H])[.．、:：)）]\s*(.+)$/;
/**
 * A line that reads like the start of a question the rules did not claim — `（2）求…`, `二、…`, `3：…`. It is put
 * back at the head of the question that its options turn out to belong to.
 */
const UNCLAIMED_START = /^\s*(?:[（(]\s*(?:\d{1,3}|[一二三四五六七八九十]{1,3})\s*[)）]|[一二三四五六七八九十]{1,3}\s*[、．.]\s|\d{1,3}\s*[：:])/;

function tableRow(line: string): string[] {
  return line.trim().replace(/^\||\|$/g, "").split("|").map(cell => cell.trim());
}

function stripQuestionPrefix(line: string, compiled: CompiledSplitRules): string {
  const custom = matchQuestionPrefix(line, compiled);
  if (custom) {
    const at = line.indexOf(custom.label);
    return at >= 0 ? line.slice(at + custom.label.length).trim() : line.trim();
  }
  const numbered = line.match(/^\s*\d{1,3}\s*[.．、]\s*/);
  return numbered ? line.slice(numbered[0].length).trim() : line.trim();
}

function stripMarkedPrefix(line: string, patterns: RegExp[]): string {
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    const match = pattern.exec(line);
    if (match && match.index === 0) return line.slice(match[0].length).trim();
  }
  return line.trim();
}

function finishQuestion(draft: QuestionDraft): LocalQuestion {
  const question: LocalQuestion = {
    type: "question",
    kind: draft.options.length ? "choice" : "solution",
    number: draft.number,
    stem: draft.stem.length ? draft.stem : [""],
    given: true
  };
  if (draft.options.length) question.options = draft.options;
  if (draft.answer.length) question.answer = draft.answer;
  if (draft.analysis.length) question.analysis = draft.analysis;
  return question;
}

/**
 * Converts Markdown text into question/heading/paragraph blocks without any AI.
 * Unknown lines stay in the document as ordinary paragraphs, so a rule that
 * misses a marker loses the question frame but never the source content.
 */
export function convertMarkdownToBlocks(text: string, rules?: SplitRules): LocalConversionResult {
  const source = rules ?? DEFAULT_SPLIT_RULES;
  const compiled = compileSplitRules(source);
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: LocalBlock[] = [];
  const warnings = new Set<string>();
  let title = "";
  let current: QuestionDraft | undefined;
  let region: "stem" | "answer" | "analysis" = "stem";
  let questionCount = 0;

  const flush = () => {
    if (!current) return;
    blocks.push(finishQuestion(current));
    current = undefined;
    region = "stem";
  };
  /**
   * Options begin again while a question is open: the source's next question start went unread, so its options would
   * otherwise pile into the question before it — two options labelled A in one question, which the document's own
   * check refuses, failing the whole conversion over a recognition slip. The new question takes no number, because
   * the source gave none we could read, and takes the line just above the options when that line looks like its start.
   */
  const startAnother = () => {
    const draft = current!;
    const written = region === "answer" ? draft.answer : region === "analysis" ? draft.analysis : draft.stem;
    // The line that opened this run is the new question's stem, not the tail of the answer above it: take it back.
    const head = written.at(-1);
    const moved = head && UNCLAIMED_START.test(head) ? written.pop() : undefined;
    flush();
    current = { number: "", stem: moved ? [moved] : [], options: [], answer: [], analysis: [] };
    region = "stem";
    questionCount++;
    warnings.add("有一道题里出现了第二组选项，说明下一题的题号没有被识别；已把它切成单独的一道题。若切错了，请在“设置 → 通用 → 切题方案”里调整题目前缀。");
  };
  const add = (block: LocalBlock) => { flush(); blocks.push(block); };
  const put = (value: string) => {
    if (!value) return;
    if (!current) { blocks.push({ type: "paragraph", text: value }); return; }
    if (region === "answer") current.answer.push(value);
    else if (region === "analysis") current.analysis.push(value);
    else current.stem.push(value);
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (!line.trim()) continue;

    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length, textValue = heading[2].trim();
      if (level === 1 && !title && !blocks.length && !current) { title = textValue; continue; }
      add({ type: "heading", level, text: textValue });
      continue;
    }

    if (/^\s*```/.test(line)) {
      const code: string[] = [];
      while (++index < lines.length && !/^\s*```/.test(lines[index])) code.push(lines[index]);
      add({ type: "paragraph", text: code.join("\n") });
      continue;
    }

    if (line.includes("|") && TABLE_SEPARATOR.test(lines[index + 1] ?? "")) {
      const rows = [tableRow(line)];
      index += 2;
      while (index < lines.length && lines[index].includes("|") && lines[index].trim()) rows.push(tableRow(lines[index++]));
      index--;
      add({ type: "table", rows, header: true });
      continue;
    }

    const marker = questionStartAt(line, source);
    if (marker && !isConfiguredNonQuestion(line, compiled)) {
      flush();
      current = { number: marker, stem: [], options: [], answer: [], analysis: [] };
      questionCount++;
      region = "stem";
      const rest = stripQuestionPrefix(line, compiled);
      if (rest) current.stem.push(rest);
      continue;
    }

    const isAnswer = hasMarkedLine(line, compiled.answerMarkers);
    const isAnalysis = hasMarkedLine(line, compiled.analysisMarkers);
    if (current && (isAnswer || isAnalysis)) {
      region = isAnswer ? "answer" : "analysis";
      const rest = stripMarkedPrefix(line, isAnswer ? compiled.answerMarkers : compiled.analysisMarkers);
      if (rest) put(rest);
      continue;
    }

    const option = current ? line.match(OPTION_LINE) : undefined;
    if (current && option) {
      // A label already used, or a fresh run starting at A behind an answered question, means these options belong
      // to another question. A question without options keeps whatever an analysis line beginning with "A." says.
      const another = current.options.some(existing => existing.label === option[1])
        || (option[1] === "A" && current.options.length > 0);
      if (another) startAnother();
      current!.options.push({ label: option[1], content: [option[2].trim()] });
      continue;
    }

    if (isAnswer || isAnalysis) warnings.add("正文中出现答案或解析标记，但它前面没有已识别的题目；这段内容已作为普通段落保留。");
    put(line.trim());
  }
  flush();

  if (!questionCount) warnings.add("没有按当前规则识别到题目，已保存为普通文档；请检查“试题切割标记”后重新转换。");
  return { title, blocks, questionCount, warnings: [...warnings] };
}
