import { chalkLeeGroupContinuesNumbers, type ChalkLeeDocument, type ChalkLeeQuestionNode, type ChalkLeeQuestionGroupNode } from "@chalklee/format";
import { chalkLeeQuestionNumbers } from "./numbering";

export type PaperVersion = "student" | "teacher";

export interface DocumentOutputOptions {
  answers?: boolean;
  analysis?: boolean;
  solutionPlacement?: "after-question" | "end";
  /** Columns for the solutions collected at the end of the teacher's paper or PDF. */
  solutionColumns?: 1 | 2 | 3;
  /** Temporary placement within a group on the teacher's paper. Omitted to use the saved layout. */
  subquestionSolutions?: "together" | "each";
  /** Room left to write in, as blank rows and the empty rows of ruled lines; shown unless false. */
  answerSpace?: boolean;
  /** The teacher's notes under questions; included unless false, and never in a student version. */
  notes?: boolean;
  /** Answers and analyses ChalkLee AI wrote and the teacher has not checked are labelled “答案（AI）”, unless false. */
  aiMarks?: boolean;
  /** The paper chosen in the output dialog, which an exported file's default name tells. */
  version?: PaperVersion;
  /** Exporting only: a student version without answers and analysis, with room to write in, is saved beside this one. */
  studentCopy?: boolean;
  /** Exporting only: whether the student version saved beside this one leaves room to write in; it does unless false. */
  studentAnswerSpace?: boolean;
  /** Printing and PDF only: 1-based page numbers to include, ascending; omitted for all pages. */
  pages?: number[];
}

/** The same choice for the layout report, print copy and paper opened from an AI preview. */
export function paperVersionOptions(version: PaperVersion): DocumentOutputOptions {
  return version === "student"
    ? { version, answers: false, analysis: false, notes: false, answerSpace: true }
    : { version, answers: true, analysis: true, notes: true, aiMarks: true };
}

export type OutputPageSelectionResult =
  | { ok: true; pages: number[] }
  | { ok: false; error: string; reason: "empty" | "format" | "order" | "range" };

const MAX_OUTPUT_PAGE_NUMBER = 10_000;

/**
 * Parses a teacher's page selection such as "1-3、5、8-10" (also accepting full-width digits,
 * commas, Chinese dashes/tildes and "到"/"至") into sorted unique 1-based page numbers.
 */
export function parseOutputPageSelection(input: string, pageCount?: number): OutputPageSelectionResult {
  const normalized = input
    .replace(/[０-９]/g, digit => String.fromCharCode(digit.charCodeAt(0) - 0xFF10 + 0x30))
    .replace(/[–—－~～到至]/g, "-")
    .replace(/\s*-\s*/g, "-")
    .trim();
  const tokens = normalized.split(/[\s,，、;；]+/).filter(Boolean);
  if (!tokens.length) return { ok: false, error: "请输入页码，如 1-3、5", reason: "empty" };
  const picked = new Set<number>();
  const maxPage = pageCount ?? MAX_OUTPUT_PAGE_NUMBER;
  for (const token of tokens) {
    const match = /^(\d+)(?:-(\d+))?$/.exec(token);
    if (!match) return { ok: false, error: "页码格式不正确，如 1-3、5", reason: "format" };
    const from = Number(match[1]);
    const to = match[2] !== undefined ? Number(match[2]) : from;
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 1 || to < 1) {
      return { ok: false, error: "页码应从 1 开始", reason: "range" };
    }
    if (from > maxPage || to > maxPage) {
      return {
        ok: false,
        error: pageCount !== undefined ? `超出总页数（当前共 ${pageCount} 页）` : `页码不能超过 ${MAX_OUTPUT_PAGE_NUMBER}`,
        reason: "range"
      };
    }
    if (from > to) return { ok: false, error: "开始页不能在结束页后面", reason: "order" };
    for (let page = from; page <= to; page += 1) picked.add(page);
  }
  return { ok: true, pages: Array.from(picked).sort((a, b) => a - b) };
}

/** Validates 1-based page numbers against the laid-out page count; returns undefined when all pages are included. */
export function normalizeOutputPages(pages: readonly number[] | undefined, pageCount: number): number[] | undefined {
  if (!pages || !pages.length) return undefined;
  const picked = new Set<number>();
  for (const page of pages) {
    if (!Number.isInteger(page) || page < 1 || page > pageCount) {
      throw new Error(`页码超出范围，当前共 ${pageCount} 页。`);
    }
    picked.add(page);
  }
  if (picked.size >= pageCount) return undefined;
  return Array.from(picked).sort((a, b) => a - b);
}

/** Formats sorted 1-based page numbers for Electron printToPDF's `pageRanges` option (e.g. "1-3, 5"). */
export function formatElectronPageRanges(pages: readonly number[]): string {
  const sorted = Array.from(new Set(pages.filter(p => Number.isInteger(p) && p >= 1))).sort((a, b) => a - b);
  const ranges: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    const start = sorted[i];
    let end = start;
    while (i + 1 < sorted.length && sorted[i + 1] === end + 1) { i += 1; end = sorted[i]; }
    ranges.push(start === end ? String(start) : `${start}-${end}`);
    i += 1;
  }
  return ranges.join(", ");
}

export const outputSolutionsTitle = (options: DocumentOutputOptions) => options.answers === false ? "参考解析" : options.analysis === false ? "参考答案" : "参考答案与解析";

export function outputSolutionHasContent(node: { type: string; text?: string; content?: readonly unknown[] }): boolean {
  if (node.type === "text") return Boolean(node.text?.trim());
  if (["image", "imageInline", "graphic", "blockMath", "mathInline", "blank", "answerLines"].includes(node.type)) return true;
  return Boolean(node.content?.some(child => outputSolutionHasContent(child as typeof node)));
}

type OutputNode = { type: string; attrs?: Record<string, unknown>; text?: string; content?: readonly unknown[] };

/**
 * Which of answers and analysis some question has written, in boxes, groups and subquestions too. A fill-in line in the
 * explanation that keeps its answer is an answer as well: the teacher's paper prints it, the students' leaves it out.
 */
export function outputSolutionsPresent(root: OutputNode): { answers: boolean; analysis: boolean } {
  const found = { answers: false, analysis: false };
  const visit = (node: OutputNode) => {
    if (found.answers && found.analysis) return;
    if (node.type === "questionAnswer" || node.type === "questionAnalysis") {
      const kind = node.type === "questionAnswer" ? "answers" : "analysis";
      if (!found[kind] && outputSolutionHasContent(node)) found[kind] = true;
      return;
    }
    if (node.type === "blank") { if (typeof node.attrs?.answer === "string" && node.attrs.answer.trim()) found.answers = true; return; }
    // Questions stand between blocks, never inside a line of text; a question's lines are filled from its answer.
    if (node.type === "text" || node.type === "questionStem" || node.type === "optionGroup" || found.answers && (node.type === "paragraph" || node.type === "heading")) return;
    node.content?.forEach(child => visit(child as OutputNode));
  };
  visit(root);
  return found;
}

/** Whether any question or question group in a saved document carries a teacher note. */
export function outputNotesPresent(root: OutputNode): boolean {
  let found = false;
  const visit = (node: OutputNode) => {
    if (found) return;
    if ((node.type === "question" || node.type === "questionGroup") && typeof node.attrs?.note === "string" && node.attrs.note.length > 0) {
      found = true;
      return;
    }
    if (node.type === "text" || node.type === "paragraph" || node.type === "heading") return;
    node.content?.forEach(child => visit(child as OutputNode));
  };
  visit(root);
  return found;
}

/**
 * Room to write in starts shown only on the student's paper. Answers or analysis under the questions take the place
 * a student would write in, and blanks would only stand between each question and its answer; collected at the end
 * of the document, they leave the questions their room.
 */
export function outputAnswerSpaceByDefault(present: { answers: boolean; analysis: boolean }, options: DocumentOutputOptions) {
  if (options.solutionPlacement === "end") return true;
  return !(options.answers !== false && present.answers || options.analysis !== false && present.analysis);
}

/** The same section and question labels accompany the appendix in PDF, Word and print. */
export function outputSolutionEntries(document: ChalkLeeDocument, options: DocumentOutputOptions) {
  type Question = ChalkLeeQuestionNode | ChalkLeeQuestionGroupNode;
  const result: Array<{ question: Question; label: string; section?: { id: string; title: string } }> = [];
  let section: { id: string; title: string } | undefined;
  const { places, names } = chalkLeeQuestionNumbers(document.content.content, document.appearance);
  const hasSolution = (question: Question): boolean => question.content.some(part =>
    part.type === "questionAnswer" ? options.answers !== false && outputSolutionHasContent(part)
      : part.type === "questionAnalysis" ? options.analysis !== false && outputSolutionHasContent(part)
        : part.type === "subQuestionList" && part.content.some(child => child.type === "question" && hasSolution(child)));
  // Questions in a box count where they stand.
  for (const block of document.content.content.flatMap(node => node.type === "box" ? node.content : [node])) {
    if (block.type === "heading" && block.attrs.level > 1) {
      section = { id: block.attrs.id, title: (block.content ?? []).map(node => node.type === "text" ? node.text : "").join("") };
    }
    if (block.type !== "question" && block.type !== "questionGroup") continue;
    if (!hasSolution(block)) continue;
    const number = block.attrs.number;
    // A group whose subquestions take the paper's numbers is named by them, as "第 33–36 题".
    const continued = chalkLeeGroupContinuesNumbers(block) ? block.content.flatMap(part => part.type === "subQuestionList" ? part.content.map(child => places.get(child.attrs.id)) : []).filter(place => place !== undefined) : null;
    const framed = names.get(block.attrs.id);
    const label = framed ? framed : continued ? continued.length ? `第 ${continued[0]}${continued.length > 1 ? `–${continued[continued.length - 1]}` : ""} 题` : "题组"
      : number.mode === "none" ? block.type === "questionGroup" ? "题组" : "题目"
      // A number written with a word, as 例1 or A1, names the question as printed: not 第 例1 题.
      : number.mode === "fixed" && /\p{L}/u.test(number.label) ? number.label
      : `${block.type === "questionGroup" ? "题组 " : "第 "}${number.mode === "fixed" ? number.label : places.get(block.attrs.id) ?? ""}${block.type === "questionGroup" ? "" : " 题"}`;
    result.push({ question: block, label, section });
  }
  return result;
}
