import type { ChalkLeeBlockNode, ChalkLeeInlineNode } from "@chalklee/format";
import { importAnswerBracket, importPrintedExampleLabel, importQuestionAnchors, importQuestionLabel } from "./questionAnchors";
import { hasMarkedLine, isConfiguredNonQuestion, matchQuestionPrefix, opensUnnumberedQuestion, questionStartAt, withLetteredRuns, type CompiledSplitRules } from "./splitRules";
import { chapterLabel, importSectionLabel, isImportAnswerHeading, isImportPartTitle, isImportQuestionLeadIn, isImportSampleHeading, isImportScoringSection, isImportSubsectionHeading, testSetLabel } from "./answerSource";

// "【答案】", and per question "【24题答案】", "【1~3 题答案】" (a space may sit between the number and 题). A
// letter-spaced text layer gives a bracketed label with spaces between its characters ("【 详 解 】").
/**
 * ChalkLee's Word labels what ChalkLee AI wrote, not yet checked, as 【答案（AI）】 and 【解析（AI）】. The reader reads
 * them as the plain labels followed by the mark, which the imported document turns back into ChalkLee AI's own.
 */
export const wordAiSolutionLabel = /【\s*((?:参\s*考\s*)?答\s*案|解\s*析)\s*[（(]\s*AI\s*[)）]\s*】/g;
export const wordAnswerLabel = /^\s*(?:【\s*(?:参\s*考\s*)?答\s*案\s*】|【\s*\d{1,3}\s*(?:[~～—–-]\s*\d{1,3}\s*)?题\s*答\s*案\s*】|(?:参考)?答案\s*[:：]|Answers?\s*:)/i;
/** A label standing alone: "【答案】", "【解析】", "【24 题答案】", "【1~3题答案】". */
export const wordBareLabel = /^\s*【\s*(?:(?:参\s*考\s*)?答\s*案|解\s*析|分\s*析|详\s*解|点\s*睛|点\s*评|\d{1,3}\s*(?:[~～—–-]\s*\d{1,3}\s*)?题\s*(?:答\s*案|解\s*析|详\s*解|分\s*析))\s*】\s*$/;
/**
 * What opens a solution: "【解析】", "【详细解析】", "【思路点拨】", "【易错点睛】", per question "【4题详解】", or a word and its
 * colon ("解析：", "解：", "解题思路：").
 */
export const wordAnalysisLabel = /^\s*(?:【\s*(?:导\s*语|解\s*析|简\s*析|详\s*析|评\s*析|分\s*析|详\s*解|解\s*答|点\s*睛|点\s*评|点\s*拨|详\s*细\s*(?:解\s*析|分\s*析)|(?:试\s*题|参\s*考)\s*解\s*析|思\s*路\s*(?:分\s*析|点\s*拨)|解\s*题\s*(?:思\s*路|过\s*程)|解\s*答\s*过\s*程|规\s*范\s*解\s*答|易\s*错\s*点\s*睛|\d{1,3}\s*(?:[~～—–-]\s*\d{1,3}\s*)?题\s*(?:解\s*析|详\s*解|分\s*析))\s*】|(?:解析|简析|详析|评析|分析|详解|解答|点睛|点评|点拨|参考解析|试题解析|思路分析|思路点拨|思路解析|解题思路|解题过程|规范解答|解|证明|[解方]法[一二三四五]?|评价|思路)\s*[:：]|Solutions?\s*:)/i;
/**
 * The labels an analysis region shows by itself, which the program may take off its lines. The working that opens a
 * solution ("解：", "证明：", "方法一：", "评价：", "思路：") also marks an analysis, but it is the solution's own words and stays.
 */
export const wordAnalysisRegionLabel = /^\s*(?:【\s*(?:导\s*语|解\s*析|简\s*析|详\s*析|评\s*析|分\s*析|详\s*解|解\s*答|点\s*睛|点\s*评|\d{1,3}\s*(?:[~～—–-]\s*\d{1,3}\s*)?题\s*(?:解\s*析|详\s*解|分\s*析))\s*】|(?:解析|简析|详析|评析|分析|详解|解答|点睛|点评)\s*[:：]|Solutions?\s*:)/i;

/** A knowledge point printed inside a solution, between 【答案】 and 【解析】. */
const knowledgeLabel = /^\s*【(?:知识点|考点)】/;
/** Numbers of a line that is only a choice key, such as "2．D" or "6．A　7．D". */
const choiceKey = (text: string) => /^(?:\s*\d{1,3}\s*[.．、]\s*[A-H]{1,4}(?![A-Za-z]))+\s*$/.test(text)
  ? [...text.matchAll(/(\d{1,3})\s*[.．、]/g)].map(match => match[1]) : [];

const arithmeticBlankSuffix = /^\s*[（(]\s*(?:multiply|multiplied|divide|divided|add|added|subtract|subtracted)\s*[)）]/i;
// Questions are numbered from 1: "zo____0____" is a misprint in the words, not blank 0.
export const importNumberedBlankMatches = (text: string): RegExpMatchArray[] => [...text.matchAll(/_+[ \t]*[（(]?[ \t]*(\d{1,3})[ \t]*[）)]?[ \t]*_+|(?<![\d.．:：;；])[（(]?(\d{1,3})[）)]?[.．]?[ \t]*_+/g)]
  .filter(match => Number(match[1] ?? match[2]) > 0)
  .filter(match => match[1] || !/^\d/.test(match[0])
    || !arithmeticBlankSuffix.test(text.slice(match.index! + match[0].length)));

/** Underlined whitespace is a printed answer line; Word often draws it around the blank's number. */
const blankPlain = (node: ChalkLeeInlineNode) => node.type === "hardBreak" ? "\n" : node.type !== "text" ? "\uFFFC"
  : !node.marks?.some(mark => mark.type === "underline" && mark.attrs?.style !== "wavy") ? node.text
    : /^[ \t]+$/.test(node.text) ? "_".repeat(node.text.length) : node.text.replace(/[ \t\u3000]{2,}/g, run => "_".repeat(run.length));

/** Short numbered blank/phrase drills sometimes share one physical line.
 * Require every fragment to match, so a cloze passage is never split. */
function blankExerciseCuts(plain: string): number[] {
  const labels = [...plain.matchAll(/(?:^|\s)(\d{1,3})[.．、]\s*(?=[_\uFFFC])/g)];
  if (!labels.length) return [];
  const starts = [...new Set([0, ...labels.map(match => match.index! + match[0].indexOf(match[1]))])];
  if (starts.length < 2 || !labels.every((match, index) => !index || Number(match[1]) === Number(labels[index - 1][1]) + 1)) return [];
  return starts.every((start, index) => /^(?:\d{1,3}[.．、]\s*)?(?:_+|\uFFFC)\s*[A-Za-z0-9’' -]{1,60}\s*$/.test(plain.slice(start, starts[index + 1]))) ? starts : [];
}

/** The inline content between two offsets of its plain text, splitting text nodes and keeping every other node whole. */
export function sliceInlineContent(content: ChalkLeeInlineNode[], start: number, end: number): ChalkLeeInlineNode[] {
  const output: ChalkLeeInlineNode[] = [];
  let offset = 0;
  for (const node of content) {
    const length = node.type === "text" ? node.text.length : 1;
    if (offset < end && offset + length > start) {
      const copy = structuredClone(node);
      if (copy.type === "text") copy.text = copy.text.slice(Math.max(0, start - offset), Math.min(length, end - offset));
      if (copy.type !== "text" || copy.text) output.push(copy);
    }
    offset += length;
  }
  return output;
}

/** Numbered blanks often cross Word runs. Match their text spans once, keeping
 * all neighboring rich text, images and native equations untouched. With
 * `unlabeled`, an answer line without a number (three or more underscores, or
 * underlined spaces) becomes a blank too. */
export function normalizeNumberedBlanks(content: ChalkLeeInlineNode[], createId: () => string, unlabeled = false): ChalkLeeInlineNode[] {
  content = content.map(node => {
    // A filled-in zero between two strokes is an answer. A transcript (also
    // one read from the page cache) may already have turned it into a blank.
    if (node.type === "blank" && node.attrs.label && /^0+$/.test(node.attrs.label)) {
      return { type: "text", text: node.attrs.label, marks: [{ type: "underline" }] };
    }
    const label = node.type === "mathInline" ? node.attrs.latex.match(/^\\underline\{\s*\\(?:q?quad)\s*(\d{1,3})\s*\\(?:q?quad)\s*\}$/)?.[1] : undefined;
    return label && Number(label) > 0 ? { type: "blank", attrs: { id: createId(), label, widthPt: 60 } } : node;
  });
  const plain = content.map(blankPlain).join("");
  const exerciseStarts = new Set(blankExerciseCuts(plain));
  const spans: { index: number; length: number; label?: string; number?: boolean }[] = importNumberedBlankMatches(plain).map(match => {
    // A question can start with a blank: "44. ____ and out of breath".
    // Keep its printed number separate; organization can explicitly mark a
    // leading passage blank later, without erasing a real question prefix.
    const prefix = exerciseStarts.has(match.index!) || !plain.slice(0, match.index).split("\n").at(-1)!.trim() ? match[0].match(/^\d{1,3}[.．][ \t]*/) : null;
    if (prefix) return { index: match.index! + prefix[0].length, length: match[0].length - prefix[0].length };
    return { index: match.index!, length: match[0].length, label: match[1] ?? match[2],
    // An underlined question number opening a paragraph ("____42__.Qi Li ...") is that question's number beside its answer line.
    number: unlabeled && !plain.slice(0, match.index).trim() && /^[ \t]*[.．、]/.test(plain.slice(match.index! + match[0].length)) };
  });
  const raw = content.map(node => node.type === "text" ? node.text : "\uFFFC").join("");
  // An underlined tab is a full answer line however few characters it takes.
  if (unlabeled) for (const match of plain.matchAll(/_+/g)) {
    if (match[0].length < 3 && !raw.slice(match.index, match.index! + match[0].length).includes("\t")) continue;
    if (spans.some(span => match.index! < span.index + span.length && span.index < match.index! + match[0].length)) continue;
    // A line before a paragraph's leading question number is where the answer goes, like "(   )1.", not a blank.
    if (!plain.slice(0, match.index).trim() && /^[ \t]*\d{1,3}[ \t]*[.．、]/.test(plain.slice(match.index! + match[0].length))) { spans.push({ index: match.index!, length: match[0].length, label: "" }); continue; }
    spans.push({ index: match.index!, length: match[0].length });
  }
  if (!spans.length) return content;
  spans.sort((a, b) => a.index - b.index);
  const output: ChalkLeeInlineNode[] = [];
  let from = 0;
  for (const span of spans) {
    output.push(...sliceInlineContent(content, from, span.index));
    if (span.number) output.push({ type: "text", text: span.label! });
    else if (span.label !== "") output.push({ type: "blank", attrs: { id: createId(), ...(span.label ? { label: span.label } : {}), widthPt: Math.min(400, Math.max(40, span.length * 5)) } });
    from = span.index + span.length;
  }
  output.push(...sliceInlineContent(content, from, plain.length));
  return output;
}

/**
 * How many ruled lines a paragraph holding nothing but answer lines makes across ChalkLee's text width, such as a
 * composition's lines typed as one long run of underscores. Underscores and underlined spaces take half and a quarter
 * of the font size. 0 when the paragraph holds anything else, or a line shorter than most of the width, which stays a
 * blank in the text; so does a lone underlined tab, often a blank wrapped onto its own line.
 */
type WordAnswerLineRun = { text?: string; underline?: boolean; sizeHalfPoints?: number; image?: unknown; math?: unknown };
export function wordAnswerLineCount(runs: WordAnswerLineRun[], defaultSizePt: number, lineWidthPt: number): number {
  if (runs.some(run => run.image || run.math)) return 0;
  const widths = [0];
  for (const run of runs) {
    const em = run.sizeHalfPoints ? run.sizeHalfPoints / 2 : defaultSizePt;
    for (const char of run.text ?? "") {
      if (char === "\n") widths.push(0);
      else if (char === "_") widths[widths.length - 1] += em / 2;
      else if (SPACE.test(char)) widths[widths.length - 1] += run.underline && char !== "\t" ? em / 4 : 0;
      else return 0;
    }
  }
  const lines = widths.filter(Boolean);
  if (!lines.length || lines.some(width => width < lineWidthPt * .6)) return 0;
  return Math.min(40, lines.reduce((count, width) => count + Math.max(1, Math.round(width / lineWidthPt)), 0));
}

/** Word may put several writing lines after the supplied opening sentence in
 * the same paragraph. Keep short inline blanks; split only a multi-line tail. */
export function wordAnswerLineSuffix(runs: WordAnswerLineRun[], defaultSizePt: number, lineWidthPt: number): { prefixLength: number; lineCount: number } | undefined {
  if (runs.some(run => run.image || run.math)) return;
  const plain = runs.map(run => run.text ?? "").join("");
  const tail = plain.match(/[_ \t\n\u00a0\u2000-\u200b\u202f\u205f\u3000]+$/);
  if (!tail?.index || !plain.slice(0, tail.index).trim()) return;
  let offset = 0;
  const suffix = runs.map(run => {
    const start = Math.max(0, tail.index! - offset);
    offset += run.text?.length ?? 0;
    return { ...run, text: run.text?.slice(start) };
  });
  const lineCount = wordAnswerLineCount(suffix, defaultSizePt, lineWidthPt);
  return lineCount > 1 ? { prefixLength: tail.index, lineCount } : undefined;
}

const CJK = /[\u2e80-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const SPACE = /[ \t\u00a0\u2000-\u200b\u202f\u205f\u3000]/;
/**
 * Spacing a Word original used for layout: runs of spaces and tabs that pushed
 * text into place, spaces at a line's ends, and letter-spacing between Chinese
 * characters. One space remains between words; blanks, formulas and images stay.
 */
export function tidyWordInlines(content: ChalkLeeInlineNode[], preserveColumnGaps = false): ChalkLeeInlineNode[] {
  const plain = content.map(node => node.type === "text" ? node.text : node.type === "hardBreak" ? "\n" : "\uFFFC").join("");
  const keep: boolean[] = [];
  const preservedSpaces = new Set<number>();
  let last = "";
  for (let index = 0; index < plain.length; index++) {
    const char = plain[index];
    if (!SPACE.test(char)) { keep.push(true); last = char; continue; }
    let next = index + 1;
    while (next < plain.length && SPACE.test(plain[next])) next++;
    const following = plain[next] ?? "";
    const answerSpace = (last === "(" && following === ")") || (last === "（" && following === "）");
    const columnSpace = next - index >= (preserveColumnGaps ? 4 : 8) && last && last !== "\n" && following && following !== "\n";
    // A run keeps its first character, as one ordinary space, only between two words; a single space
    // between Chinese characters is letter-spacing, a wider gap separates words as in "七年级  英语".
    const between = last && last !== "\n" && following && following !== "\n" && (next - index > 1 || !(CJK.test(last) && CJK.test(following)));
    for (let at = index; at < next; at++) {
      keep.push(Boolean(answerSpace || columnSpace) || Boolean(between) && at === index);
      if (answerSpace || columnSpace) preservedSpaces.add(at);
    }
    index = next - 1;
  }
  const output: ChalkLeeInlineNode[] = [];
  let offset = 0;
  for (const node of content) {
    if (node.type !== "text") { output.push(node); offset++; continue; }
    let text = "";
    for (let at = 0; at < node.text.length; at++) if (keep[offset + at]) text += SPACE.test(node.text[at]) && !preservedSpaces.has(offset + at) ? " " : node.text[at];
    offset += node.text.length;
    if (text) output.push({ ...node, text });
  }
  return output;
}

/** Repeated wide gaps describe side-by-side content, not spaces within a sentence.
 * Keep each column together using the existing table structure. Short gaps,
 * answer spaces and numbered lists remain ordinary paragraphs. */
export function preserveWordColumns(blocks: ChalkLeeBlockNode[]): ChalkLeeBlockNode[] {
  const split = (block: ChalkLeeBlockNode): ChalkLeeInlineNode[][] | undefined => {
    if (block.type !== "paragraph" || !block.content?.length) return;
    const plain = block.content.map(node => node.type === "text" ? node.text : node.type === "hardBreak" ? "\n" : "\uFFFC").join("");
    const gaps = [...plain.matchAll(/[ \t\u00a0\u3000]{4,}/g)];
    if (gaps.length !== 1 || plain.includes("\n")) return;
    const gap = gaps[0], start = gap.index!, end = start + gap[0].length;
    const left = plain.slice(0, start).trim(), right = plain.slice(end).trim();
    if (!left || !right || /[（(]$/.test(left) && /^[）)]/.test(right)
      || [left, right].some(text => /^(?:[（(]?\d+[）).．、]|[A-H][.．、)）])/.test(text))) return;
    return [tidyWordInlines(sliceInlineContent(block.content, 0, start)), tidyWordInlines(sliceInlineContent(block.content, end, plain.length))];
  };
  const output: ChalkLeeBlockNode[] = [];
  for (let index = 0; index < blocks.length;) {
    const columns: ChalkLeeInlineNode[][][] = [];
    while (index + columns.length < blocks.length) {
      const parts = split(blocks[index + columns.length]);
      if (!parts) break;
      columns.push(parts);
    }
    if (columns.length < 3) {
      const block = blocks[index++];
      output.push(block.type === "paragraph" ? { ...block, content: tidyWordInlines(block.content ?? []) } : block);
      continue;
    }
    const id = blocks[index].attrs.id;
    output.push({ type: "table", attrs: { id: `${id}_columns` }, content: [{ type: "tableRow", attrs: { id: `${id}_row` }, content: [0, 1].map(column => ({
      type: "tableCell", attrs: { id: `${id}_column_${column}` }, content: columns.map((parts, row) => ({
        type: "paragraph", attrs: { id: `${blocks[index + row].attrs.id}_column_${column}` }, content: parts[column]
      }))
    })) }] });
    index += columns.length;
  }
  return output;
}

/** A blank printed as its number in brackets next to an answer line, or numbered beside one, is a single blank. */
export function mergeAdjacentBlanks(content: ChalkLeeInlineNode[], unbracketed = false): ChalkLeeInlineNode[] {
  const output = [...content];
  for (let index = 0; index < output.length; index++) {
    const node = output[index];
    // A box or circle to fill in is its own blank, never one of a numbered blank's lines.
    if (node.type !== "blank" || node.attrs.label || node.attrs.shape) continue;
    let before = index - 1;
    while (before >= 0 && output[before].type === "text" && !(output[before] as { text: string }).text.trim()) before--;
    let after = index + 1;
    while (after < output.length && output[after].type === "text" && !(output[after] as { text: string }).text.trim()) after++;
    const neighbor = [output[before], output[after]].find(item => item?.type === "blank" && item.attrs.label);
    if (neighbor && !node.attrs.answer) { output.splice(index, 1); index--; continue; }
    const previous = output[before];
    if (unbracketed && previous?.type === "text" && /\d[ \t]*$/.test(previous.text)
      && output[after]?.type === "text" && arithmeticBlankSuffix.test((output[after] as { text: string }).text)) continue;
    const dotted = unbracketed && previous?.type === "text" ? previous.text.match(/(?<!\d)(\d{1,3})[.．][ \t]*$/) : null;
    const lineStart = output.slice(0, before).findLastIndex(item => item.type === "hardBreak") + 1;
    if (dotted && previous?.type === "text" && !output.slice(lineStart, before).some(item => item.type !== "text" || item.text.trim()) && !previous.text.slice(0, dotted.index).trim()) continue;
    // A printed blank can be "sentence.26.____". Keep the sentence's period,
    // consume the number's period, and never reinterpret decimals or dates.
    const printed = previous?.type === "text" ? previous.text.match(/[（(][ \t]*(\d{1,3})[ \t]*[）)][ \t]*$/)
      ?? (dotted && !/\d[.．]$/.test(previous.text.slice(0, dotted.index)) ? dotted : null)
      ?? (unbracketed ? previous.text.match(/(?<![\d.．:：;；])(\d{1,3})[ \t]*$/) : null) : null;
    if (previous?.type === "text" && printed) {
      const text = previous.text.slice(0, printed.index).replace(/[ \t]+$/, "");
      output[index] = { ...node, attrs: { ...node.attrs, label: printed[1] } };
      output.splice(before, index - before, ...(text ? [{ ...previous, text: `${text} ` }] : []));
      index = before;
    }
  }
  return output;
}

// "()12." has the answer's brackets before the number, "(B)12." the answer filled in them, and "(1)22." a mark
// misprinted there. "⑴" is "(1)" printed as one character.
const NUMBER_LABEL = /^(?:\d{1,3},|(?:\((?:\d{0,2}|[A-H]{1,4}|[TF√×✓✗])\))?\d+[.、)](?:[A-H][.、:：)]|[⑴-⒇]|\(\d{1,2}\))?|(?:\(\d+\))?(?:\(\d+\)|\((?:I{1,3}|IV|VI{0,3}|IX|X|[Ⅰ-Ⅻⅰ-ⅻ])\)|[①-⑳⑴-⒇])|\([A-H]\)|[A-H][.、:：)])$/i;
// "50 。" is a number typed with the Chinese full stop for its point.
const compactPrefix = (s: string) => s.replace(/\s/g, "").replace(/[．。]/g, ".").replace(/，/g, ",").replace(/（/g, "(").replace(/）/g, ")");
export function wordPrefixLength(text: string, prefix: string): number {
  const label = compactPrefix(prefix);
  if (/^\s*\d+\.\d/.test(text) && /^\d+\.$/.test(label)) throw new Error("小数的整数部分不能当作题号移除。");
  const bareNumber = /^\d{1,3}$/.test(prefix.trim()) && new RegExp(`^\\s*${label}\\s+\\S`).test(text);
  // An answer or analysis label may take the number after it ("【答案】（1）"), never any of the answer itself.
  const afterLabel = compactPrefix(prefix.replace(wordAnswerLabel, "").replace(wordAnalysisLabel, ""));
  if ((wordAnswerLabel.test(prefix) || wordAnalysisLabel.test(prefix)) && afterLabel && !NUMBER_LABEL.test(afterLabel)) throw new Error("stripPrefix不能包含答案正文。");
  // Part numbers too: "①", "(ⅰ)", and a nested one written with its parent, "(2)(ⅰ)" or "(2)①".
  if (!bareNumber && !NUMBER_LABEL.test(label) && !/^\s*(?:[A-H]|\d{1,3})\s+$/.test(prefix) && !wordAnswerLabel.test(prefix) && !wordAnalysisLabel.test(prefix)) throw new Error("只允许移除题号、选项号或答案解析标签，不能删除正文。");
  let cursor = 0, matched = "";
  while (cursor < text.length && matched.length < label.length) {
    matched += compactPrefix(text[cursor++]);
    if (!label.startsWith(matched)) throw new Error("题号或选项前缀与原稿不符。");
  }
  if (matched !== label) throw new Error("原稿前缀不完整。");
  if (/^(?:\(\d+\)\d+\.|\d+,)$/.test(label) && /^\s*\d/.test(text.slice(cursor))) throw new Error("数的一部分不能当作题号移除。");
  return cursor;
}

export function wordSourceText(node: any): string {
  if (node.type === "text") return node.text;
  if (node.type === "pageBreak") return "[分页]";
  if (node.type === "mathInline" || node.type === "blockMath") return `$${node.attrs.latex}$`;
  if (node.type === "image" || node.type === "imageInline") return `[图片 ${node.attrs.assetId}]`;
  if (node.type === "blank") return node.attrs.shape ? node.attrs.shape === "box" ? "[□]" : "[○]" : `____${node.attrs.label ?? ""}____`;
  if (node.type === "answerLines") {
    const lines = node.content ?? [];
    const words = lines.map(wordSourceText).filter((text: string) => text.trim());
    return `[作答横线 ${lines.length || node.attrs.count} 行${words.length ? `，线上印有：${words.join(" / ")}` : ""}]`;
  }
  if (node.type === "hardBreak") return "\n";
  return (node.content ?? []).map(wordSourceText).join(["table", "tableRow", "tableCell"].includes(node.type) ? " | " : "");
}

/** Short vocabulary drills can place several numbered word/blank/hint items
 * in one paragraph. Require that complete pattern for every item; numbers in
 * reading passages, mathematical expressions and instructions stay intact. */
function vocabularyItemCuts(plain: string): number[] {
  const starts = [...plain.matchAll(/(?:^|(?<=[\s)）\uFFFC]))[ \t]*(\d{1,3})[.．、][ \t]*(?=[A-Za-z\p{Script=Han}])/gu)]
    .map(match => match.index! + match[0].indexOf(match[1]));
  if (starts.length < 2 || plain.slice(0, starts[0]).trim()) return [];
  const item = /^\d{1,3}[.．、]\s*[A-Za-z\p{Script=Han}][A-Za-z\p{Script=Han}’' -]{0,60}[;；]?(?:\s*[=＝－—–-]?\s*\uFFFC\s*[^\n\uFFFC\d=＝－—–-]{0,60})+\s*$/u;
  return starts.every((start, index) => item.test(plain.slice(start, starts[index + 1]))) ? starts : [];
}

/** Split explicit exercise, choice and answer boundaries; retain rich runs verbatim. */
/**
 * "1.36 的平方根是" opens question 1; read alone it is the decimal 1.36, and the question loses its number. A line
 * opening with "N." and more digits is question N when the paper's numbering says so: the question before it is N − 1,
 * or there is none and N is 1, and the next is N + 1. Its number is set apart from the stem, "1. 36 的平方根是".
 * Word and PDF sources alike, before their lines' roles and numbers are read.
 */
export function separateGluedQuestionNumbers(blocks: ChalkLeeBlockNode[]): ChalkLeeBlockNode[] {
  const texts = blocks.map(wordSourceText);
  const numbers = texts.map(text => importQuestionAnchors(text).find(match => match.index === 0)?.[1]);
  return blocks.map((block, index) => {
    const glued = block.type === "paragraph" && !numbers[index] ? texts[index].match(/^\s*(\d{1,3})\.(?=\d)/) : null;
    if (!glued || block.type !== "paragraph") return block;
    const number = Number(glued[1]), before = numbers.slice(0, index).filter(Boolean).at(-1), after = numbers.slice(index + 1).find(Boolean);
    if (!(before ? Number(before) === number - 1 : number === 1) || Number(after) !== number + 1) return block;
    const [first, ...rest] = block.content ?? [];
    if (first?.type !== "text" || !/^\s*\d{1,3}\.\d/.test(first.text)) return block;
    return { ...block, content: [{ ...first, text: first.text.replace(/^(\s*\d{1,3}\.)/, "$1 ") }, ...rest] };
  });
}

/**
 * Where each next part begins when a question's parts are printed side by side, "(1) √9+…    (2) √16+…": a line opening
 * with a part's number and running on to the next numbers in turn. Circled numbers are cut only at a wide gap, as
 * "①a>0；②b<0" lists statements on one line.
 */
function sideBySideParts(body: string): number[] {
  const first = body.match(/^\s*(?:[（(]\s*(\d{1,2})\s*[）)]|([①-⑳]))/);
  if (!first) return [];
  const circled = !!first[2], value = (label: string) => circled ? label.charCodeAt(0) - 0x2460 + 1 : Number(label.replace(/\D/g, ""));
  const cuts: number[] = [];
  let expected = value(first[2] ?? first[1]) + 1;
  for (const match of body.matchAll(circled ? /(?:[ \t\u3000]{2,}|\t)([①-⑳])/g : /\s([（(]\s*\d{1,2}\s*[）)])/g)) {
    if (match.index! < first[0].length || value(match[1]) !== expected) continue;
    cuts.push(match.index! + match[0].indexOf(match[1]));
    expected++;
  }
  return cuts;
}

/** One character per inline node, so offsets match sliceInlineContent; a box or circle to fill in reads as printed. */
const inlinePlain = (node: ChalkLeeInlineNode) => node.type === "text" ? node.text : node.type === "hardBreak" ? "\n"
  : node.type === "blank" && node.attrs.shape ? node.attrs.shape === "box" ? "□" : "○" : "\uFFFC";

/**
 * Primary-school checkbox options printed on one line ("5个□  7个□  10个□", "$10$ $\\square$ $8$ $\\square$ $6$ $\\square$",
 * or figure-plus-checkbox choices). Splits into one paragraph per option while keeping arithmetic equations ("10 > □",
 * "□ + □ = □") and prose sentences ("在□里填数") untouched.
 */
function checkboxOptionCuts(content: ChalkLeeInlineNode[]): number[] {
  const plain = content.map(inlinePlain).join("");
  // Locate each standalone checkbox marker (text char □/☐ or mathInline \square/\Box) in plain-index coordinates.
  const boxes: number[] = [];
  let offset = 0;
  for (const node of content) {
    if (node.type === "text") {
      for (let i = 0; i < node.text.length; i++) {
        if (/[□☐◻◽]/.test(node.text[i])) boxes.push(offset + i);
      }
      offset += node.text.length;
    } else if (node.type === "mathInline" || node.type === "blank") {
      if (node.type === "blank" ? node.attrs.shape === "box" : /^\\(?:square|Box)$/.test(node.attrs.latex.trim())) boxes.push(offset);
      offset += 1;
    } else {
      offset += 1;
    }
  }
  if (boxes.length < 2 || boxes.length > 6) return [];
  const lastBoxEnd = boxes.at(-1)! + 1;
  const tailText = plain.slice(lastBoxEnd);
  let trailingFigureCut: number | undefined;
  if (tailText.trim()) {
    // Allow a floated illustration sitting to the right of the checkbox row (e.g. "7颗□  6颗□  5颗□  [IMG]"):
    // split the trailing figure into its own paragraph so the options stay clean.
    const tailNodes = sliceInlineContent(content, lastBoxEnd, plain.length);
    const firstNonSpace = tailNodes.find(node => node.type !== "text" || node.text.trim());
    if (firstNonSpace?.type !== "imageInline") return [];
    trailingFigureCut = lastBoxEnd + tailText.search(/\S/);
  }
  // Reject sentences or equations with comparison/equality signs within the options span.
  const optionsSpan = sliceInlineContent(content, 0, lastBoxEnd);
  const optionsText = optionsSpan.map(node => node.type === "text" ? node.text : node.type === "mathInline" ? node.attrs.latex : node.type === "imageInline" ? "[img]" : " ").join("");
  if (/[。？?！!：:=<>]|\\(?:gt|lt|ge|le|neq|approx)\b/.test(optionsText)) return [];
  const cuts: number[] = [];
  let prevEnd = 0;
  for (let i = 0; i < boxes.length; i++) {
    const segment = plain.slice(prevEnd, boxes[i]);
    const trimmed = segment.trim();
    // Each option must have content before its box, not end in an operator (like "3 + □"), and stay option-sized.
    if (!trimmed || trimmed.length > 30 || /[+＋\-−×÷,，、]$/.test(trimmed)) return [];
    const leadStart = prevEnd + segment.search(/\S/);
    if (i > 0) cuts.push(leadStart);
    prevEnd = boxes[i] + 1;
  }
  if (trailingFigureCut !== undefined) cuts.push(trailingFigureCut);
  return cuts;
}

/**
 * Whether lettered items are a list in one pair of brackets, "（分成五组：A．75≤x<80，…，E．95≤x≤100）": it opens before the
 * first with words of its own, and closes only after the last begins. The brackets for an answer have none, and choices
 * close no bracket they did not open.
 */
function listedInBrackets(plain: string, first: number, last: number): boolean {
  const open: number[] = [];
  for (let at = 0; at < first; at++) {
    if (/[（(]/.test(plain[at])) open.push(at);
    else if (/[）)]/.test(plain[at])) open.pop();
  }
  if (!open.length || plain.slice(open[open.length - 1] + 1, first).trim().length < 2) return false;
  let depth = 1;
  for (let at = first; at < plain.length; at++) {
    // The mark after a letter, "A)", closes nothing.
    if (/[）)]/.test(plain[at]) && /(?:^|[\s，,、（(])[A-H]$/.test(plain.slice(0, at))) continue;
    depth += /[（(]/.test(plain[at]) ? 1 : /[）)]/.test(plain[at]) ? -1 : 0;
    if (!depth) return at > last;
  }
  return false;
}

export function splitWordSourceBlocks(blocks: ChalkLeeBlockNode[]): ChalkLeeBlockNode[] {
  return blocks.flatMap((block, at): ChalkLeeBlockNode[] => {
    if (block.type === "table") {
      const options = choiceTableParagraphs(block);
      return options ? splitWordSourceBlocks(options) : [block];
    }
    if (block.type !== "paragraph" || !block.content?.length) return [block];
    const plain = block.content.map(inlinePlain).join("");
    const header = importQuestionAnchors(plain).find(match => match.index === 0);
    const afterHeader = header ? header[0].length : 0;
    const body = plain.slice(afterHeader);
    const explicit = [...body.matchAll(/(?:^|\s)([A-H])[ \t]*[.．、:：)）]\s*/g)];
    const candidates = [...body.matchAll(/(?:^|\s)([A-H])(?:[ \t]*[.．、:：)）]\s*|[ \t]+(?=\S))/g)];
    const completeSequence = candidates.length >= 4 && candidates.every((match, i) => match[1] === String.fromCharCode(65 + i));
    // "A Buy… B. Have…" over "C. Learn…": options sharing a line whose first letter lost its dot, carried on by the next line.
    const next = blocks[at + 1]?.type === "paragraph" ? wordSourceText(blocks[at + 1]).match(/^\s*([A-H])[ \t]*[.．、:：)）]/)?.[1] : undefined;
    const continuedSequence = candidates.length >= 2 && candidates[0].index === 0 && candidates.every((match, i) => match[1] === String.fromCharCode(65 + i))
      && candidates.slice(1).every(match => /[.．、:：)）]/.test(match[0])) && next === String.fromCharCode(65 + candidates.length);
    const illustratedSequence = candidates.length >= 2 && candidates.every((match, i) => (!i || match[1].charCodeAt(0) === candidates[i - 1][1].charCodeAt(0) + 1)
      && sliceInlineContent(block.content!, afterHeader + match.index!, afterHeader + (candidates[i + 1]?.index ?? body.length)).some(node => node.type === "imageInline"));
    // Options a PDF-to-Word copy glued to the Chinese before them ("…向西北流B.土地沙化严重"): only a full A, B, C, D… in order.
    const glued = [...explicit, ...body.matchAll(/(?<=[\u3400-\u9fff\u3000-\u303f\uff01-\uff5e])([A-H])[ \t]*[.．、]\s*/g)].sort((a, b) => a.index! - b.index!);
    const gluedSequence = glued.length >= 4 && glued.length > explicit.length && glued.every((match, i) => match[1] === String.fromCharCode(65 + i));
    const options = (completeSequence || illustratedSequence || continuedSequence ? candidates : gluedSequence ? glued : explicit).map(match => { match.index = match.index! + afterHeader; return match; });
    // "A、B、C、D 四位同学" names them one after another: a choice marked so has something of its own before the next.
    const named = options.slice(1).some((next, index) => {
      const match = options[index];
      return /、\s*$/.test(match[0]) && !plain.slice(match.index! + match[0].length, next.index! + next[0].indexOf(next[1])).trim();
    });
    const listed = options.length >= 2 && listedInBrackets(plain, options[0].index!, options.at(-1)!.index!);
    const ordered = !named && !listed && options.length >= 2 && options.every((match, index) => !index || match[1].charCodeAt(0) === options[index - 1][1].charCodeAt(0) + 1);
    // The next question run on after this one's last option: "…D.易受涝灾影响 6.乙地冬季…".
    const following = header && ordered && options.length >= 4 ? [...plain.slice(options.at(-1)!.index!).matchAll(new RegExp(`(?:^|\\s)(${Number(header[1]) + 1})[.．、](?!\\d)`, "g"))]
      .map(match => options.at(-1)!.index! + match.index! + match[0].indexOf(match[1])).slice(0, 1) : [];
    const vocabulary = block.content.every(node => ["text", "blank"].includes(node.type)) ? vocabularyItemCuts(plain) : [];
    const numberedLines = importQuestionAnchors(plain);
    const sequentialLines = numberedLines.length > 1 && numberedLines.every((match, i) => !i || Number(match[1]) === Number(numberedLines[i - 1][1]) + 1);
    const sectionPrefix = numberedLines[0]?.index ? plain.slice(0, numberedLines[0].index).trim() : "";
    const sectionThenExercises = sectionPrefix.length < 120 && /^[一二三四五六七八九十百]+[.．、]/.test(sectionPrefix)
      && numberedLines[0]?.[1] === "1" && (numberedLines.length === 1 || sequentialLines);
    const exerciseCuts = sectionThenExercises ? numberedLines.map(match => match.index!) : header && sequentialLines ? numberedLines.slice(1).map(match => match.index!) : [];
    const checkboxCuts = !header && !ordered ? checkboxOptionCuts(block.content) : [];
    // "(B) 1.A.rainy": an answer filled in before the number stays with option A when nothing comes between, its number
    // read with that option as a cloze question's is.
    const answeredFirst = header && importAnswerBracket(plain) && options[0]?.index === afterHeader ? 1 : 0;
    const cuts = [0, ...vocabulary, ...blankExerciseCuts(plain), ...exerciseCuts, ...following, ...(ordered ? options.slice(answeredFirst).map(match => match.index! + match[0].indexOf(match[1])) : []),
      ...checkboxCuts,
      ...sideBySideParts(body).map(cut => cut + afterHeader),
      ...[...plain.matchAll(/【(?:参考答案|答案|解析|分析|详解|解答|点睛)】/g)].map(match => match.index!), plain.length];
    const boundaries = [...new Set(cuts)].sort((a, b) => a - b);
    if (boundaries.length <= 2) return [block];
    return boundaries.slice(0, -1).flatMap((start, index) => {
      const content = tidyWordInlines(sliceInlineContent(block.content!, start, boundaries[index + 1]));
      if (exerciseCuts.includes(boundaries[index + 1]) && content.at(-1)?.type === "hardBreak") content.pop();
      if (!content.some(node => node.type !== "text" || node.text.trim())) return [];
      return [{ ...block, attrs: { ...block.attrs, id: `${block.attrs.id}_part_${index + 1}` }, content }];
    });
  });
}

/**
 * Whether a paragraph ends with this line though the line runs to the edge of the page: a stem ends at its answer
 * bracket, a source ("——《…》") ends what it cites, and after a full stop or a closing mark a label ("材料一：",
 * "问题：") opens something new.
 */
export function paragraphEndsAt(line: string, next: string): boolean {
  const before = line.trim(), after = next.trim();
  return /[（(]\s*[)）]\s*[.．。]?$/.test(before) || /^[—―─]{1,2}/.test(before)
    || /[。．.！？!?》」”）)]$/.test(before) && /^[^\s，。、；：:]{1,6}[：:]/.test(after);
}

/**
 * Rejoins English lines a PDF-to-Word conversion left as separate paragraphs:
 * a line breaking off mid-sentence (after a word or comma) followed by one
 * starting in lower case. Anything less certain is left to the agent's join.
 */
export function joinWrappedLines(blocks: ChalkLeeBlockNode[]): ChalkLeeBlockNode[] {
  const output: ChalkLeeBlockNode[] = [];
  for (const block of blocks) {
    const previous = output.at(-1);
    const before = previous?.type === "paragraph" ? wordSourceText(previous).trim() : "";
    const after = block.type === "paragraph" ? wordSourceText(block).trim() : "";
    const wrapped = before.length >= 20 && /[A-Za-z,]$/.test(before) && /^[a-z]/.test(after);
    // A printed blank number ending one line with its answer line opening the next: "like an (13)" / "____ friend".
    const splitBlank = /[（(][ \t]*\d{1,3}[ \t]*[）)]$/.test(before) && block.type === "paragraph" && block.content?.find(node => node.type !== "text" || node.text.trim())?.type === "blank";
    if (previous?.type === "paragraph" && block.type === "paragraph" && (wrapped || splitBlank)) {
      output[output.length - 1] = { ...previous, content: mergeAdjacentBlanks(tidyWordInlines([...(previous.content ?? []), { type: "text", text: " " }, ...(block.content ?? [])])) };
      continue;
    }
    output.push(block);
  }
  return output;
}

const optionStart = (label: string) => new RegExp(`^\\s*${label}[ \\t]*[.．、:：)）]`);
/**
 * A table that only lays out choices is not a table: options one per cell
 * (A | B | C | D), a box listing the options of a sentence-completion passage,
 * or a matching table with numbered items in one column and lettered choices in
 * another. Its paragraphs come out column by column, and a choice that a
 * PDF-converted line break left after the previous one's last sentence starts
 * its own paragraph. Any other table stays as it is.
 */
function choiceTableParagraphs(table: ChalkLeeBlockNode): ChalkLeeBlockNode[] | null {
  if (table.type !== "table") return null;
  // In such a table a numbered answer line opening an item ("____41____ Nancy is ...") is that item's number.
  const numbered = (paragraph: ChalkLeeBlockNode): ChalkLeeBlockNode => {
    const [first, ...rest] = (paragraph as { content?: ChalkLeeInlineNode[] }).content ?? [];
    return paragraph.type === "paragraph" && first?.type === "blank" && first.attrs.label ? { ...paragraph, content: tidyWordInlines([{ type: "text", text: `${first.attrs.label}. ` }, ...rest]) } as ChalkLeeBlockNode : paragraph;
  };
  const filled = (cell: { content: unknown[] }) => (cell.content.filter(child => wordSourceText(child).trim()) as ChalkLeeBlockNode[]).map(numbered);
  const columns: ChalkLeeBlockNode[][] = [];
  for (const row of table.content) {
    let column = 0;
    for (const cell of row.content) { (columns[column] ??= []).push(...filled(cell)); column += cell.attrs.colspan ?? 1; }
  }
  // Choices one per cell read across the rows; a matching table reads down each column.
  return choiceSequence(table.content.flatMap(row => row.content.flatMap(filled)), false) ?? choiceSequence(columns.flatMap(column => column ?? []), columns.length >= 2, columns.length > 2);
}

/**
 * `beside`: lettered choices beside a column of numbered items. `strict`: a table wider than the two columns of such a
 * list (an experiment table with numbered steps, lettered observations and a column of its own) is one only when every
 * line in it is a numbered item or a lettered choice.
 */
function choiceSequence(paragraphs: ChalkLeeBlockNode[], beside: boolean, strict = false): ChalkLeeBlockNode[] | null {
  if (paragraphs.length < 2 || paragraphs.some(paragraph => paragraph.type !== "paragraph")) return null;
  const split: ChalkLeeBlockNode[] = [];
  let next = 0;
  for (const paragraph of paragraphs) {
    const text = wordSourceText(paragraph);
    const label = String.fromCharCode(65 + next);
    if (optionStart(label).test(text)) { next++; split.push(paragraph); continue; }
    const content = (paragraph as { content?: ChalkLeeInlineNode[] }).content;
    // Offsets count each formula, image or blank as one character, as sliceInlineContent does.
    const plain = content?.map(node => node.type === "text" ? node.text : node.type === "hardBreak" ? "\n" : "\uFFFC").join("") ?? "";
    const inside = next > 0 && content ? plain.match(new RegExp(`(?<=[.!?。！？”"’)）][ \\t]*)${label}[ \\t]*[.．、:：)）]`)) : null;
    if (!inside) { split.push(paragraph); continue; }
    next++;
    split.push({ ...paragraph, attrs: { ...paragraph.attrs, id: `${paragraph.attrs.id}_part_1` }, content: tidyWordInlines(sliceInlineContent(content!, 0, inside.index!)) } as ChalkLeeBlockNode,
      { ...paragraph, attrs: { ...paragraph.attrs, id: `${paragraph.attrs.id}_part_2` }, content: sliceInlineContent(content!, inside.index!, plain.length) } as ChalkLeeBlockNode);
  }
  if (next < 2) return null;
  const labelled = split.filter(paragraph => /^\s*[A-H][ \t]*[.．、:：)）]/.test(wordSourceText(paragraph))).length;
  const numbered = split.map(paragraph => importQuestionAnchors(wordSourceText(paragraph)).find(match => match.index === 0)?.[1]).filter(Boolean).map(Number);
  const consecutive = numbered.length >= 2 && numbered.every((number, index) => !index || number === numbered[index - 1] + 1);
  // Only lettered choices, one after another, or choices beside a column of numbered items.
  return labelled === split.length || consecutive && beside && (!strict || labelled + numbered.length === split.length) ? split : null;
}

/** Indexes of the numbers that continue the paper's own sequence. A section or
 * answer heading may restart it; a list of parts inside a question cannot. */
function printedSequence(numbers: (string | undefined)[], scopes: number[]): Set<number> {
  const accepted = new Set<number>();
  let last = 0, lastScope = -1;
  numbers.forEach((value, index) => {
    if (!value) return;
    const number = Number(value);
    if (number !== last + 1 && !(scopes[index] !== lastScope && number <= last + 1)) return;
    accepted.add(index); last = number; lastScope = scopes[index];
  });
  return accepted;
}

/** Printed question numbers by line. Some papers, such as Beijing's, print
 * "(1)" … "（21）" for questions and "（Ⅰ）" for parts; their parenthesized
 * numbers count only when the paper has no "1." numbering and they run on as one
 * sequence well beyond a short list of parts. */
function printedQuestionNumbers(blocks: ChalkLeeBlockNode[], scopes: number[]): (string | undefined)[] {
  const texts = blocks.map(wordSourceText);
  const plain = texts.map(text => importQuestionAnchors(text).find(match => match.index === 0)?.[1]);
  const parenthesized = texts.map(text => text.match(/^\s*[（(]\s*(\d{1,3})\s*[）)]/)?.[1]);
  const sequence = printedSequence(parenthesized, scopes);
  // A paper numbered "1." keeps that numbering even when a question was missed (so the run does not open at 1):
  // its parts' "(1)…(5)" must not take over as question numbers.
  let run = 0, longest = 0;
  plain.filter(Boolean).map(Number).forEach((number, i, numbers) => { run = i && number === numbers[i - 1] + 1 ? run + 1 : 1; longest = Math.max(longest, run); });
  if (printedSequence(plain, scopes).size > 1 || longest >= 3 || sequence.size < 5) return plain;
  return plain.map((number, index) => number ?? (sequence.has(index) ? parenthesized[index] : undefined));
}

/**
 * "【答案】" alone on its line with one question's answer below it, as opposed to the title of an answer section.
 * A key would follow the label with its own numbers and start them over; here the numbering runs on to the next
 * question (17 → 18). After the last question there is no next number, so the paper must already answer question by question.
 */
export function wordQuestionAnswerLabels(blocks: ChalkLeeBlockNode[]): Set<string> {
  const texts = blocks.map(wordSourceText);
  const plain = texts.map(text => importQuestionAnchors(text).find(match => match.index === 0)?.[1]);
  const startsPart = (index: number) => blocks[index].type === "heading" || !!importSectionLabel(texts[index]);
  const labels = new Set<string>();
  /**
   * "【答案】" over "1. 原因一……" "2. ……", then the next question (17 → 18) or the analysis: the answer's own points. A
   * key restarting its numbers would run on through this question's number, or key choices ("1. B").
   */
  const answerPoints = (label: number, question: number) => {
    let expected = 1;
    for (let at = label + 1; at < texts.length; at++) {
      if (!texts[at].trim()) continue;
      if (startsPart(at) || wordAnswerLabel.test(texts[at])) return false;
      if (wordAnalysisLabel.test(texts[at])) return expected > 1;
      if (!plain[at]) continue;
      if (Number(plain[at]) === expected && expected < question && !/^\s*\d{1,3}\s*[.．、]\s*[A-H]{1,4}\s*$/.test(texts[at])) { expected++; continue; }
      return expected > 1 && Number(plain[at]) === question + 1;
    }
    return false;
  };
  let question: number | undefined, newPart = false, answered = false;
  const each = texts.filter(text => wordAnswerLabel.test(text)).length >= 3;
  /**
   * A label over something other than numbers, which a key would open with: a picture or words, the solution following
   * before another number, or in a paper that labels the answer of every question.
   */
  const ownAnswer = (index: number) => {
    const below = texts.findIndex((line, at) => at > index && line.trim());
    if (below < 0 || plain[below] || startsPart(below)) return false;
    const ends = texts.findIndex((line, at) => at >= below && (!!plain[at] || startsPart(at) || wordAnalysisLabel.test(line) || wordAnswerLabel.test(line)));
    return each || ends >= 0 && !plain[ends] && !startsPart(ends) && wordAnalysisLabel.test(texts[ends]);
  };
  texts.forEach((text, index) => {
    if (startsPart(index)) newPart = true;
    const number = plain[index] ? Number(plain[index]) : undefined;
    // An excerpt may open at any number; after that only the next one, or a part's restart, is a question.
    if (number !== undefined && (question === undefined || number === question + 1 || newPart && number <= question)) { question = number; newPart = false; }
    if (!wordAnswerLabel.test(text)) return;
    const bare = wordBareLabel.test(text) && isImportAnswerHeading(text);
    if (bare && ownAnswer(index)) { labels.add(blocks[index].attrs.id); answered = true; return; }
    if (question === undefined) return;
    if (bare) {
      const below = texts.findIndex((line, at) => at > index && line.trim());
      if (below < 0 || startsPart(below)) return;
      if (plain[below] ? !answerPoints(index, question) : (() => {
        const after = plain.findIndex((number, at) => at > index && (Number(number) > question! || startsPart(at)));
        const next = after < 0 ? undefined : plain[after];
        return next ? Number(next) !== question + 1 : !answered;
      })()) return;
      labels.add(blocks[index].attrs.id);
    }
    answered = true;
  });
  return labels;
}

/**
 * "答案" printed as a mark in a page's corner and read in as a line. In a paper that gives each question its own answer,
 * the question after it brings its own as well, so it starts no key: as one, it made six questions answers.
 */
export function strayAnswerMarks(blocks: ChalkLeeBlockNode[]): Set<string> {
  const marks = new Set<string>(), texts = blocks.map(wordSourceText), labelled = texts.map(text => wordAnswerLabel.test(text));
  if (labelled.filter(Boolean).length < 3) return marks;
  const asked = texts.map(text => importQuestionAnchors(text).some(match => match.index === 0));
  blocks.forEach((block, index) => {
    if (labelled[index] || !isImportAnswerHeading(texts[index]) || labelled.slice(0, index).filter(Boolean).length < 2) return;
    const next = asked.findIndex((question, at) => question && at > index), after = asked.findIndex((question, at) => question && at > next);
    if (next >= 0 && labelled.slice(next + 1, after < 0 ? blocks.length : after).some(Boolean)) marks.add(block.attrs.id);
  });
  return marks;
}

/** Whether a line opens with a printed example or exercise label: 【典例1】, 例2, 变式1-1. */
const printedExample = (text: string) => { const label = importQuestionLabel(text); return !!label && !!importPrintedExampleLabel(label.label); };

/**
 * The built-in reading of a unit, kept with its blocks: a paper is read again at every check. Blocks split in place, or
 * roles and numbers given in place (a book's answers told apart), read anew; the words of a block are not changed in place.
 */
const readings = new WeakMap<ChalkLeeBlockNode[], { roles?: object; numbers?: object; stamp: string; entries: readonly WordSourceEntry[] }[]>();
export type WordSourceEntry = ReturnType<typeof readWordSourceEntries>[number];

/** `rules`: the teacher's own markers for a conversion by rules; without them only the built-in reading applies. */
export function wordSourceEntries(blocks: ChalkLeeBlockNode[], roles?: Record<string, "body" | "heading" | "answer" | "analysis">, numbers?: Record<string, string>, answerStarts = new Set<string>(), rules?: CompiledSplitRules): WordSourceEntry[] {
  if (answerStarts.size || rules) return readWordSourceEntries(blocks, roles, numbers, answerStarts, rules);
  const stamp = `${blocks.length}|${JSON.stringify(roles ?? null)}|${JSON.stringify(numbers ?? null)}`;
  const read = (readings.get(blocks) ?? []).filter(reading => reading.roles !== roles || reading.numbers !== numbers || reading.stamp === stamp);
  readings.set(blocks, read);
  let found = read.find(reading => reading.roles === roles && reading.numbers === numbers);
  if (!found) read.push(found = { roles, numbers, stamp, entries: readWordSourceEntries(blocks, roles, numbers).map(entry => Object.freeze(entry)) });
  return [...found.entries];
}

function readWordSourceEntries(blocks: ChalkLeeBlockNode[], roles?: Record<string, "body" | "heading" | "answer" | "analysis">, numbers?: Record<string, string>, answerStarts = new Set<string>(), rules?: CompiledSplitRules) {
  let role: "answer" | "analysis" | "body" = "body";
  // "【答案】（1）" with nothing but a part number after it: the worked lines that follow ("解：∵…", "证明：…") are that answer.
  let workedAnswer = false;
  let answerSection = false;
  let scoringSection = false;
  let questionNumber: string | undefined;
  let scope = 0;
  const questionAnswers = wordQuestionAnswerLabels(blocks);
  const marks = strayAnswerMarks(blocks);
  let analysisKey = false;
  const answerTitle = (block: ChalkLeeBlockNode, text: string) => isImportAnswerHeading(text) && !questionAnswers.has(block.attrs.id) && !marks.has(block.attrs.id);
  // A compilation of parts, each with its questions and then its own key: the title of the next part ("专题02 状语从句100题"
  // after the key of 专题01), whatever its style, ends the key above, and its numbers start again. A chapter's title in a
  // key at the end of the book has no key of its own before the next one, and stays in the key.
  const partStarts = new Set<number>();
  // Where each question has its own solution and no key is printed, a title of the same kind ("专题3 平方差公式…") set as
  // plain text ends the solution above it as a heading does: the questions under it have solutions of their own.
  const topicStarts = new Set<number>();
  {
    const titled = blocks.map(block => { const text = wordSourceText(block).trim(); return text.length <= 30 && !/[，。；？！,;?!]/.test(text) && !!(chapterLabel(text) ?? testSetLabel(text)); });
    const keyed = blocks.map(block => answerTitle(block, wordSourceText(block)));
    const solved = blocks.map(block => { const text = wordSourceText(block); return wordAnswerLabel.test(text) || wordAnalysisLabel.test(text); });
    let after = false;
    titled.forEach((title, index) => {
      if (keyed[index]) after = true;
      if (title && !after && solved.slice(0, index).some(Boolean)) {
        const next = titled.indexOf(true, index + 1);
        if (solved.slice(index + 1, next < 0 ? undefined : next).some(Boolean)) topicStarts.add(index);
      }
      if (!title || !after) return;
      for (let at = index + 1; at < blocks.length && !titled[at]; at++) if (keyed[at]) { partStarts.add(index); break; }
    });
  }
  const scopes = blocks.map((block, index) => {
    const text = wordSourceText(block);
    if (answerTitle(block, text) || importSectionLabel(text) || partStarts.has(index) || topicStarts.has(index)) scope++;
    return scope;
  });
  const numbered = printedQuestionNumbers(blocks, scopes);
  // Custom prefixes take precedence over the built-in numeric anchors for the
  // same line: "例1"/"练习1" have no leading digit, so the anchor cannot see them.
  // A marker keeps its words, as the questions are named: a worked example is
  // numbered apart, and the practice after it, numbered from 1 again, is not
  // its solution restating question 1.
  const texts = rules ? blocks.map(wordSourceText) : [];
  // Homework numbered A1, A2 and B1, B2 opens its questions as such a marker does.
  if (rules) rules = withLetteredRuns(rules, texts);
  const nonQuestion = texts.map(text => isConfiguredNonQuestion(text, rules!));
  const customAnswer = texts.map(text => hasMarkedLine(text, rules!.answerMarkers));
  const customAnalysis = texts.map(text => hasMarkedLine(text, rules!.analysisMarkers));
  texts.forEach((text, index) => {
    if (nonQuestion[index]) { numbered[index] = undefined; return; }
    if (matchQuestionPrefix(text, rules!)) numbered[index] = questionStartAt(text, rules!);
  });
  // A solution shared by several questions may explain each one again:
  // "【答案】6．A　7．D", "【分析】…", "6．A．…", "7．A．…". Such a line belongs
  // to that question's solution; it is neither a new question nor a second
  // printing that would make question 6's own number ambiguous. The key may
  // also run down the lines ("【答案】1．B", "2．D", "3．D") after the questions
  // were printed elsewhere. The labels before the first restated line then
  // belong to all of those questions, not to the last one keyed.
  const restated = new Set<number>(), shared = new Set<number>(), knowledge = new Set<number>();
  let solving = false, asked = new Set<string>(), explained = new Set<string>();
  let labels: number[] = [], pendingKnowledge: number[] = [];
  const end = () => { solving = false; opener = undefined; asked = new Set(); explained = new Set(); labels = []; pendingKnowledge = []; };
  // A numbered line in a solution that a solution of its own follows, under the label the one it stands in opened with,
  // is the next question, its number used before: each part of a handout numbers its questions from 1 again. Not in a
  // solution that explains several questions one by one: the last of them is followed by another group's.
  const anew = new Set<number>();
  let opener: string | undefined;
  const labelOf = (text: string) => (text.match(wordAnswerLabel) ?? text.match(wordAnalysisLabel))?.[0].replace(/[\s【】:：]/g, "");
  const solvedApart = (index: number) => {
    if (choiceKey(texts[index] ?? wordSourceText(blocks[index])).length) return false;
    for (let at = index + 1; at < blocks.length && !numbered[at] && blocks[at].type !== "heading"; at++) {
      const line = wordSourceText(blocks[at]), label = labelOf(line);
      if (label) return label === opener;
      if (answerTitle(blocks[at], line) || importSectionLabel(line) || printedExample(line) || isImportQuestionLeadIn(line)) return false;
    }
    return false;
  };
  blocks.forEach((block, index) => {
    const text = wordSourceText(block);
    if (block.type === "heading" || answerTitle(block, text) || importSectionLabel(text) || partStarts.has(index) || topicStarts.has(index)) { end(); return; }
    const answerLabel = text.match(wordAnswerLabel)?.[0];
    if (nonQuestion[index]) return;
    if (customAnswer[index] || customAnalysis[index]) {
      solving = true;
      if (!explained.size) labels.push(index);
      return;
    }
    if (answerLabel || wordAnalysisLabel.test(text)) {
      // A key after another group's restated solution starts a new one.
      if (answerLabel && explained.size) end();
      if (answerLabel) choiceKey(text.slice(answerLabel.length)).forEach(number => asked.add(number));
      // 【知识点】 printed between the answer and the analysis is part of the solution.
      else if (solving) pendingKnowledge.forEach(at => knowledge.add(at));
      pendingKnowledge = [];
      solving = true;
      opener ??= labelOf(text);
      if (!explained.size) labels.push(index);
      return;
    }
    if (solving && knowledgeLabel.test(text)) { pendingKnowledge.push(index); if (!explained.size) labels.push(index); return; }
    // Printed after a question and right over its solution, it opens that solution.
    if (asked.size && knowledgeLabel.test(text)) {
      const over = blocks.slice(index + 1, index + 4).map(wordSourceText), next = over.findIndex(line => wordAnswerLabel.test(line) || wordAnalysisLabel.test(line));
      if (next >= 0 && !over.slice(0, next).some((_, at) => numbered[index + 1 + at] || blocks[index + 1 + at].type === "heading")) { knowledge.add(index); return; }
    }
    const number = numbered[index];
    if (!number) return;
    if (solving && opener && !explained.size && solvedApart(index)) { anew.add(index); end(); }
    if (solving && asked.has(number)) {
      restated.add(index); explained.add(number);
      if (explained.size > 1) labels.forEach(at => shared.add(at));
      return;
    }
    const keyed = solving && !explained.size ? choiceKey(text) : [];
    if (keyed.length) { keyed.forEach(key => asked.add(key)); return; }
    // A worked example opens a group of its own: the practice before it is not explained again in its solution.
    if (solving || !/^\d+$/.test(number)) end();
    // Numbered again before anything was answered: what ran on from this number were points of knowledge over the
    // questions ("1．方法一" "2．方法二", then question 1), and question 2 is not explained again where it is asked.
    else if (asked.has(number)) {
      const before = [...asked], from = before.indexOf(number);
      for (let at = from; at < before.length && Number(before[at]) === Number(number) + at - from; at++) asked.delete(before[at]);
    }
    asked.add(number);
  });
  const occurrences = new Map<string, number>();
  numbered.forEach((number, index) => { if (number && !restated.has(index)) { const key = `${scopes[index]}/${number}`; occurrences.set(key, (occurrences.get(key) ?? 0) + 1); } });
  // "方法归纳：" then "1. … 2. …" inside an answer or analysis lists points of that question, not new questions.
  // The list ends at the next question's number; a reprinted question, with an answer or analysis of its own, is never one.
  const listed = new Set<number>();
  const listAfter = (index: number, owner: string, from = 1) => {
    const items: number[] = [];
    for (let at = index + 1; at < blocks.length; at++) {
      const line = wordSourceText(blocks[at]);
      if (blocks[at].type === "heading" || answerTitle(blocks[at], line) || importSectionLabel(line)) break;
      if (wordAnswerLabel.test(line) || wordAnalysisLabel.test(line)) return [];
      if (!numbered[at]) { if (!items.length) break; continue; }
      if (numbered[at] !== String(items.length + from) || numbered[at] === String(Number(owner) + 1)) break;
      items.push(at);
    }
    return items;
  };
  const askedNumbers = new Set<string>();
  /** The answer or analysis label a line opens with, the teacher's or the built-in one. */
  const solutionLabel = (text: string) => [...rules?.answerMarkers ?? [], ...rules?.analysisMarkers ?? [], wordAnswerLabel, wordAnalysisLabel]
    .map(pattern => pattern.exec(text)).find(match => match?.index === 0)?.[0];
  // "证明：" or "解：" opening lines the student completes ("∴∠B=∠C（________）") belongs to the question: a solution
  // has nothing left to fill in. The lines up to the next question, label or heading are looked at for a blank.
  const fillIn = (index: number) => {
    for (let at = index; at < blocks.length; at++) {
      const line = wordSourceText(blocks[at]);
      if (at > index && (numbered[at] || blocks[at].type === "heading" || wordAnswerLabel.test(line) || wordAnalysisLabel.test(line))) return false;
      if (/_{3,}|＿{2,}|[（(]\s*[)）]/.test(line)) return true;
    }
    return false;
  };
  return blocks.map((block, index) => {
    if (answerStarts.has(block.attrs.id)) { answerSection = true; scoringSection = false; }
    const text = wordSourceText(block);
    const answerHeading = answerTitle(block, text);
    const exampleHeading = answerSection && isImportSampleHeading(text);
    const scoringHeading = answerSection && isImportScoringSection(text);
    const answerNote = isImportSubsectionHeading(text) || answerSection && (/^(?:评分标准|阅卷说明)\s*[:：]/.test(text.trim())
      || /^(?:语文|数学|英语|物理|化学|生物|历史|地理)\s*[（(][^（）()\n]{1,20}[）)]$/.test(text.trim()));
    // "测试题" over a part of the key is not part of the answer above it, and its numbers start again.
    const partStart = answerSection && partStarts.has(index);
    const heading = answerHeading || partStart || topicStarts.has(index) || answerSection && isImportPartTitle(text) || exampleHeading || scoringHeading || answerNote || (answerSection && /^\s*(?:[·•-]\s*)?[A-H]\s*篇\s*[:：]?\s*$/.test(text)) || block.type === "heading" || (/^[A-H]$/.test(text.trim()) && block.type === "paragraph" && block.attrs.textAlign === "center") || !!importSectionLabel(text);
    if (answerHeading || exampleHeading || importSectionLabel(text)) scoringSection = false;
    if (scoringHeading) scoringSection = true;
    if (answerHeading) {
      answerSection = true;
      analysisKey = /^试题解析$/.test(text.replace(/\s/g, ""));
    }
    // An explicit new paper title ends a preceding answer key in a compilation; "测试题" over a part of the key does not.
    else if (partStart || heading && !isImportPartTitle(text) && /试卷|试题|测试卷|练习卷/.test(text) && !/答案|解析/.test(text)) answerSection = scoringSection = false;
    // Inside a solution, a number lower than its question's that the paper already used for a question is one of the
    // solution's points ("1.材料信息要点：…" in the writing guidance of question 23), not that question again. A short
    // key row ("1. B") is still an answer.
    const backward = !heading && !listed.has(index) && !anew.has(index) && role !== "body" && !!numbered[index] && !!questionNumber
      && Number(numbered[index]) < Number(questionNumber) && askedNumbers.has(numbered[index]) && !/^(?:[A-H]{1,4}|.{0,3})$/.test(text.replace(/^\s*\d{1,3}\s*[.．、]/, "").trim());
    const item = listed.has(index) || backward;
    const again = restated.has(index) && !item;
    if (heading || numbered[index] && !item && !again) role = answerSection ? analysisKey ? "analysis" : "answer" : "body";
    if (heading) questionNumber = undefined;
    // "阅读下面的文字，完成18～22题。" starts the next questions' material, ending the answer before it.
    if (!heading && isImportQuestionLeadIn(text)) { role = "body"; questionNumber = undefined; }
    if (again) questionNumber = numbered[index];
    else if (numbered[index] && !item) questionNumber = answerSection || occurrences.get(`${scopes[index]}/${numbered[index]}`) === 1 ? numbered[index] : undefined;
    // A worked example or exercise printed with its label (【典例1】, 例2, 变式1-1) is a question of its own: the number
    // before it, as of a numbered point of knowledge, is not its. Converting by rules numbers it by its label itself.
    else if (!rules && !item && !answerSection && printedExample(text)) questionNumber = undefined;
    // "【4 题详解】", "【24题答案】" name their question; "【1~3 题答案】" belongs to the group of them.
    const labelled = text.match(/^\s*【\s*(\d{1,3})\s*(?:[~～—–-]\s*(\d{1,3})\s*)?题\s*(?:答案|解析|详解|分析)\s*】/);
    const analysisNumber = labelled && !labelled[2] ? labelled[1] : undefined;
    if (labelled?.[2]) questionNumber = undefined;
    else if (analysisNumber) questionNumber = analysisNumber;
    else if (/^\s*【导语】/.test(text)) questionNumber = undefined;
    if (customAnswer[index]) role = "answer";
    else if (customAnalysis[index]) role = "analysis";
    else if (wordAnswerLabel.test(text)) role = "answer";
    const worked = workedAnswer && role === "answer" && /^\s*(?:解|证明)\s*[:：]/.test(text);
    const template = !answerSection && role === "body" && /^\s*(?:解|证明)\s*[:：]/.test(text) && fillIn(index);
    if ((wordAnalysisLabel.test(text) && !worked && !template) || knowledge.has(index)) role = "analysis";
    workedAnswer = role === "answer" && (wordAnswerLabel.test(text) ? !text.replace(wordAnswerLabel, "").replace(/[（(]\s*\d{1,2}\s*[）)]/g, "").trim() : workedAnswer);
    if (shared.has(index)) questionNumber = undefined;
    if (scoringSection) { role = "body"; questionNumber = undefined; }
    if (!item && role !== "body" && questionNumber && /[：:]\s*$/.test(text)) for (const at of listAfter(index, questionNumber)) listed.add(at);
    // A worked example's solution may number its steps from the label's own line ("【解析】1. 先算…") or the line after
    // a bare label. The example is numbered apart, so nothing else tells those steps from practice numbered from 1.
    else if (rules && !item && role !== "body" && questionNumber && !/^\d+$/.test(questionNumber)) {
      const label = solutionLabel(text);
      const rest = label === undefined ? undefined : text.slice(label.length);
      if (rest !== undefined && (!rest.trim() || /^\s*1\s*[.．、]/.test(rest))) for (const at of listAfter(index, questionNumber, rest.trim() ? 2 : 1)) listed.add(at);
    }
    if (numbered[index] && !item) askedNumbers.add(numbered[index]);
    // Converting by rules, a solution ends at a question whose number the rules did not read, so that question and
    // its options are not taken for the answer above.
    if (rules && role !== "body" && !heading && !answerSection && !numbered[index] && !customAnswer[index] && !customAnalysis[index]
      && !wordAnswerLabel.test(text) && !wordAnalysisLabel.test(text) && opensUnnumberedQuestion(text, blocks[index + 1] && wordSourceText(blocks[index + 1]))) {
      role = "body"; questionNumber = undefined;
    }
    const ref = block.attrs?.id ?? `source_block_${index + 1}`;
    const owner = numbers ? numbers[ref] : questionNumber;
    return { ref, type: block.type, text, role: roles?.[ref] ?? (heading ? "heading" as const : role), ...(owner ? { questionNumber: owner } : {}) };
  });
}

/** Prefer question/section boundaries under the budget; oversized questions still
 * split with their global source ownership available to the continuation. */
export function chunkWordSourceBlocks(blocks: ChalkLeeBlockNode[], maxSize = 14000, maxBlocks = 100): ChalkLeeBlockNode[][] {
  if (maxSize <= 0 || maxBlocks < 1) throw new Error("无效的Word分块预算。");
  const entries = wordSourceEntries(blocks);
  const chunks: ChalkLeeBlockNode[][] = [];
  let start = 0;
  while (start < blocks.length) {
    let end = start, size = 0, boundary = start;
    while (end < blocks.length) {
      if (end > start && entries[end].role === "heading" && isImportAnswerHeading(entries[end].text)) break;
      const next = JSON.stringify(entries[end]).length;
      const canStart = entries[end].role === "heading" || importQuestionAnchors(entries[end].text).some(match => match.index === 0);
      if (canStart && end > start) boundary = end;
      if (end > start && (size + next > maxSize || end - start >= maxBlocks)) { if (boundary > start) end = boundary; break; }
      size += next;
      end++;
    }
    chunks.push(blocks.slice(start, end));
    start = end;
  }
  return chunks;
}
