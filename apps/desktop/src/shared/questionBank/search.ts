import type { ChalkLeeDocument } from "@chalklee/format";
import type { QuestionTagGroup, QuestionTagTree } from "./tagTree";
import type { KnowledgeEntry } from "./knowledge";
import { CHALKLEE_DIFFICULTIES, CHALKLEE_DIFFICULTY_LABELS, CHALKLEE_QUESTION_CATEGORIES, chalkLeeGroupContinuesNumbers, isChalkLeeDifficulty, type ChalkLeeDifficulty, type ChalkLeeQuestionCategory } from "@chalklee/format";
import { compareQuestionTypes, questionRoleOf, questionShapeOf, questionTypeFromHeading, questionTypeOf, QUESTION_TYPE_MAX_LENGTH, subQuestionRoleOf, type QuestionTypeRole } from "./questionTypes";
import { PRESET_COURSES, type PresetCourse } from "./tagPresets/presetCourses";
import { createEmptyChalkLeeDocument } from "../document/newDocument";
import { chalkLeeQuestionNumbers } from "../document/numbering";
import { documentNote, questionNote } from "../document/note";
import { questionCitation } from "../document/citation";
import { estimateQuestionPaperSize, type QuestionPaperSize } from "./paperSize";

/**
 * A question's type as teachers name it (实验探究题, 单词拼写), from questionTypes.ts: the one set
 * on the question, else its section heading, else how it is answered.
 */
export type QuestionBankType = string;
/**
 * Chosen in the 题型 or 难度 filter: questions nobody has given one. A question's type is given when it is set on
 * the question or named by its section heading; otherwise its shape only suggests one.
 */
export const QUESTION_FILTER_UNSET = "unset";
export const QUESTION_FILTER_UNSET_LABEL = "未标";

/** Older searches and agents filtered by these broad groups. */
const LEGACY_TYPE_NAMES: Record<string, string> = {
  "choice": "选择题", "blank": "填空题", "solution": "解答题", "cloze": "完形填空", "reading": "阅读理解", "grammar-fill": "语法填空",
  "matching": "信息匹配", "sentence-restoration": "句子还原", "writing": "书面表达", "other": "综合题"
};
export const questionBankTypeFilter = (value: unknown): QuestionBankType | null => {
  if (typeof value !== "string") return null;
  const name = (Object.hasOwn(LEGACY_TYPE_NAMES, value) ? LEGACY_TYPE_NAMES[value] : value).trim();
  return name && name.length <= QUESTION_TYPE_MAX_LENGTH ? name : null;
};

export type QuestionDifficulty = ChalkLeeDifficulty;
/** A difficulty to filter by, or questions without one. */
export type QuestionDifficultyFilter = QuestionDifficulty | typeof QUESTION_FILTER_UNSET;
export const isQuestionDifficultyFilter = (value: unknown): value is QuestionDifficultyFilter => value === QUESTION_FILTER_UNSET || isChalkLeeDifficulty(value);
export const QUESTION_DIFFICULTY_LABELS = CHALKLEE_DIFFICULTY_LABELS;
/** How ChalkLee AI places a question on the five levels, so that it and teachers judge alike. */
export const QUESTION_DIFFICULTY_GUIDE = "难度按全班大约多少人能做对来定：easy=易（几乎人人能做对，直接用一个概念或公式，得分率约 0.8 以上）、fairly-easy=较易（多数学生能做对，一两步就能完成，约 0.6–0.8）、medium=中档（一半左右能做对，要几步推理或一次转化，约 0.4–0.6）、hard=较难（少数能做对，要综合几个知识点或用到方法技巧，约 0.2–0.4）、very-hard=难（极少数能做对，全卷最难的那类，约 0.2 以下）";

export type QuestionSolutionFilter = "complete" | "missing-answer" | "missing-analysis" | "ai";
export const QUESTION_SOLUTION_FILTERS: ReadonlyArray<{ value: QuestionSolutionFilter; label: string }> = [
  { value: "complete", label: "齐全" },
  { value: "missing-answer", label: "缺答案" },
  { value: "missing-analysis", label: "缺解析" },
  { value: "ai", label: "AI 写的" }
];
export const QUESTION_SOLUTION_LABELS = Object.fromEntries(QUESTION_SOLUTION_FILTERS.map(item => [item.value, item.label])) as Record<QuestionSolutionFilter, string>;

export type QuestionBankSort =
  | "default"
  | "recent"
  | "year-desc"
  | "difficulty-asc"
  | "difficulty-desc"
  | "document";

export const QUESTION_BANK_SORTS: ReadonlyArray<{ value: QuestionBankSort; label: string; buttonLabel: string }> = [
  { value: "default", label: "默认排序", buttonLabel: "默认排序" },
  { value: "recent", label: "最近更新", buttonLabel: "最近更新" },
  { value: "year-desc", label: "年份从新到旧", buttonLabel: "年份从新到旧" },
  { value: "difficulty-asc", label: "难度由易到难", buttonLabel: "由易到难" },
  { value: "difficulty-desc", label: "难度由难到易", buttonLabel: "由难到易" },
  { value: "document", label: "按文档顺序", buttonLabel: "按文档顺序" }
];
export const QUESTION_BANK_SORT_LABELS = Object.fromEntries(QUESTION_BANK_SORTS.map(item => [item.value, item.label])) as Record<QuestionBankSort, string>;

export interface QuestionSolutionState {
  /** Missing an answer under the same rule as conversion answer filling (writing skipped; group summary counts for all subquestions). */
  missingAnswer: boolean;
  /** Missing an analysis under the same rule. */
  missingAnalysis: boolean;
  /** All answers and analyses are present (writing excluded); AI-written ones count as complete. */
  complete: boolean;
  /** Carries at least one unchecked AI-written answer or analysis (`origin: "ai"`). */
  ai: boolean;
}

/** School grades 1–12; papers name junior-high grades 七／八／九年级 and senior-high ones 高一／高二／高三. */
export const QUESTION_GRADES: ReadonlyArray<{ value: number; label: string; stage: "小学" | "初中" | "高中"; aliases: string[] }> = [
  { value: 1, label: "一年级", stage: "小学", aliases: [] },
  { value: 2, label: "二年级", stage: "小学", aliases: [] },
  { value: 3, label: "三年级", stage: "小学", aliases: [] },
  { value: 4, label: "四年级", stage: "小学", aliases: [] },
  { value: 5, label: "五年级", stage: "小学", aliases: [] },
  { value: 6, label: "六年级", stage: "小学", aliases: [] },
  { value: 7, label: "七年级", stage: "初中", aliases: ["初一"] },
  { value: 8, label: "八年级", stage: "初中", aliases: ["初二"] },
  { value: 9, label: "九年级", stage: "初中", aliases: ["初三", "中考"] },
  { value: 10, label: "高一", stage: "高中", aliases: [] },
  { value: 11, label: "高二", stage: "高中", aliases: [] },
  { value: 12, label: "高三", stage: "高中", aliases: ["高考"] }
];
export const questionGradeLabel = (grade: number) => QUESTION_GRADES.find(entry => entry.value === grade)?.label ?? `${grade} 年级`;

export interface QuestionBankOption { label: string; text: string }
export interface QuestionBankSubQuestion { number: string; text: string }

/** One top-level question or question group. Text keeps formulas as `$latex$`. */
export interface QuestionBankEntry {
  path: string;
  relativePath: string;
  documentTitle: string;
  /** The teacher's note on the document, searched like its name; absent when it has none. */
  documentNote?: string;
  /** The teacher's note on this copy of the question, searched with it; absent when it has none. */
  note?: string;
  /** Where the question comes from, as 2018 蛟川二模: its own citation, else its document's; searched with it. */
  citation?: string;
  questionId: string;
  number: string;
  section: string;
  type: QuestionBankType;
  /** Whether the type is set on the question or named by its section heading, rather than read from its shape. */
  typeGiven: boolean;
  /** An essay or other writing task, which has no answer key to fill in. */
  writing: boolean;
  group: boolean;
  stem: string;
  options: QuestionBankOption[];
  subQuestions: QuestionBankSubQuestion[];
  subQuestionCount: number;
  answer: string;
  analysis: string;
  solutionState?: QuestionSolutionState;
  imageCount: number;
  score: number | null;
  difficulty: QuestionDifficulty | null;
  tags: string[];
  /**
   * Exam years: a year tag on the question, else the year its own citation names, else the paper's own setting, else
   * read from its title, opening lines, file name or folders. An academic year without a semester counts for both
   * calendar years.
   */
  years: number[];
  /** Grades (1–12), decided the same way. */
  grades: number[];
  /** The years and grades it would have without year or grade tags: its citation's, else its paper's. */
  autoContext?: QuestionContext;
  /** Changes whenever the question's saved content or attributes change. */
  contentHash: string;
  /** Changes with anything drawn on the card, which `contentHash` leaves out: image sizes, alignment and the document's look. */
  renderHash: string;
  /** The room it takes on its document's page, for holding its place in the list. */
  paper: QuestionPaperSize;
  /** Set when this question was inserted from another ChalkLee through the question bank. */
  copiedFrom: { relativePath: string; questionId: string } | null;
  /**
   * The figures of the question itself, answers and analysis left out, in order: `sha256:` names a
   * picture by its bytes, `svg:` a drawn graphic by its drawing.
   */
  figures: string[];
  /** Position within its document, used for stable ordering. */
  order: number;
  /**
   * Set on a subquestion taken by itself into the basket: its group's id. The entry is then the group's material
   * with only this subquestion, named after both, as 1(2); the library itself lists whole questions and groups.
   */
  partOf?: string;
}

export interface QuestionBankFilters {
  year?: number | null;
  grade?: number | null;
  /** A type, or `QUESTION_FILTER_UNSET` for questions whose type nobody has given. */
  type?: QuestionBankType | null;
  difficulty?: QuestionDifficultyFilter | null;
  solution?: QuestionSolutionFilter | null;
  /** Questions must carry every one of these tags. */
  tags?: string[] | null;
  /**
   * Conditions picked in the library's tag tree: a question meets a unit when it
   * carries any of its tags (a whole group is one unit). `tagMatch` says whether
   * any unit is enough or every unit must be met; an empty unit is never met.
   */
  tagUnits?: string[][] | null;
  tagMatch?: "any" | "all";
  /** Only questions without tags (year and grade tags do not count). */
  untagged?: boolean;
  /** Only the questions the teacher took out of the library; otherwise they are left out. */
  removed?: boolean;
  /** Only questions in this ChalkLee, by its workspace-relative path; each card shows that document's copy. */
  document?: string | null;
  /** Only questions in these workspace-relative folders (and their subfolders); each card shows a copy inside them. */
  folders?: string[] | null;
}

export interface QuestionBankSearchRequest extends QuestionBankFilters {
  query: string;
  sort?: QuestionBankSort;
  limit?: number;
}

export interface QuestionBankLocation {
  path: string;
  relativePath: string;
  documentTitle: string;
  questionId: string;
  number: string;
  contentHash: string;
}

/** Another saved copy of a library question. */
export interface QuestionBankCopy extends QuestionBankLocation {
  section: string;
  /** Inserted into this paper from the question bank. */
  copied: boolean;
}

export interface QuestionBankResult extends QuestionBankEntry {
  /** Other documents holding the same question, e.g. repeated conversions of one paper, in the library's order of preference. */
  duplicates: QuestionBankCopy[];
}

export interface QuestionBankCount<T extends string | number = string> { value: T; count: number }

/** Each count is what choosing that value would show under the other active filters. */
export interface QuestionBankFacets {
  years: QuestionBankCount<number>[];
  grades: QuestionBankCount<number>[];
  /** First `QUESTION_FILTER_UNSET` when some questions have a type given and some do not. */
  types: QuestionBankCount<QuestionBankType>[];
  /** Always every level, so the dimension stays visible before any question is rated; first `QUESTION_FILTER_UNSET` once some are. */
  difficulties: QuestionBankCount<QuestionDifficultyFilter>[];
  /** Whether any question in the workspace has a difficulty yet. */
  rated: boolean;
  /** Answer/analysis completeness and unchecked AI-written answers. */
  solutions: QuestionBankCount<QuestionSolutionFilter>[];
  /** False when every question in the workspace is complete and none carries unchecked AI solutions. */
  showSolutions: boolean;
  /** Most used first. Tags that name a year or grade count under those facets instead. */
  tags: QuestionBankCount[];
  /** Counts for the library's tag tree; present when the workspace's tag groups are known. */
  tagTree?: QuestionBankTagTreeCounts;
  /** Questions taken out of the library that the search and the other filters would list, before any tag condition. */
  removed?: number;
  /** Workspace-relative folder paths holding questions in the workspace, with counts under the other active filters. */
  folders?: QuestionBankCount[];
}

/** Each count is over the search and the other filters, before any tag condition, one per question. */
export interface QuestionBankTagTreeCounts {
  all: number;
  untagged: number;
  tags: QuestionBankCount[];
  /** By group id: questions carrying any tag below that group. */
  groups: QuestionBankCount[];
  /**
   * Every tag used in the workspace, by name. The tree lists those no group holds below
   * the groups, worked out against its latest groups so a tag just moved out stays put.
   */
  used: string[];
}

export interface QuestionBankIndexStatus {
  state: "idle" | "indexing" | "ready";
  indexedDocuments: number;
  totalDocuments: number;
  questionCount: number;
  failedDocuments: number;
}

export interface QuestionBankSearchResponse {
  revision: number;
  /** Identifies the workspace index and tag groups used to prepare the result. */
  searchVersion?: string;
  /** Normalized query tokens, for highlighting formulas. */
  tokens: string[];
  total: number;
  items: QuestionBankResult[];
  facets: QuestionBankFacets;
  status: QuestionBankIndexStatus;
}

/** Totals for the workspace overview. "Recent" counts ChalkLee created within the last week and the questions first found in them. */
export interface QuestionBankOverview {
  documents: number;
  questions: number;
  tags: number;
  recentDocuments: number;
  recentQuestions: number;
}

export interface QuestionBankChange { revision: number; status: QuestionBankIndexStatus }

/** The questions out of the library after taking some out or putting them back. */
/**
 * Questions held only by files about to go to the bin, with the year, grade and tags the library gives them there;
 * `ready` is false while the index is still being built.
 */
export interface QuestionBankOrphans { ready: boolean; total: number; questions: Array<{ path: string; questionId: string; tags: string[]; years: number[]; grades: number[] }> }

/** What keeping them did: how many went into which 收录题目 document. */
export interface KeptQuestions { kept: number; path?: string; relativePath?: string; documentTitle?: string }

export interface QuestionBankRemovals {
  /** How many questions the request named, each counted once however many copies it has. */
  questions: number;
  /** Every saved copy of a question out of the library, so a document can tell which of its questions are. */
  removed: Array<{ path: string; questionId: string }>;
}

export interface QuestionSnapshotAsset { id: string; path: string; mediaType: string; sha256: string; data: ArrayBuffer }

/** One figure of a question for compact list display. */
export interface QuestionThumbnail { mediaType: string; data: ArrayBuffer }

/** A copy of one saved question with the image assets it references. */
export interface QuestionSnapshot {
  location: QuestionBankLocation;
  contentHash: string;
  node: { type: "question" | "questionGroup"; attrs: Record<string, unknown>; content: unknown[] };
  assets: QuestionSnapshotAsset[];
  /** Assets left out of a folded preview because they appear only in answers or analysis. */
  deferredAssetIds?: string[];
  /** The document's body type, so a card reads like the paper; `hasMath`, whether the whole paper holds formulas, decides its “自动” Latin face. */
  paper?: { fontFamilies: string[]; fontSizePt: number; hasMath?: boolean };
  /** The document's look holding only this question, for drawing it with the paper's own editor. */
  document?: ChalkLeeDocument;
  /** Whether its paper tells its type, set on it or named by its section heading, rather than its shape alone. Without it, a type set on the node. */
  typeGiven?: boolean;
}

export const AI_SIMILAR_BASKET_PATH = "@ai-similar";

/** A self-contained AI-generated question staged in the basket before it lands in any paper. */
export interface QuestionBasketDraft {
  node: { type: "question" | "questionGroup"; attrs: Record<string, unknown>; content: unknown[] };
  /** Shown in the basket's source line, e.g. AI 改编自《期中卷》第 3 题. */
  sourceLabel: string;
  /** The adaptation approach, e.g. 易错专练, shown when pointing at the source line. */
  direction?: string;
  /** Original paper question this variant came from, if any, so the teacher can jump back to it. */
  origin?: { relativePath: string; questionId: string };
}

export interface QuestionBasketReference {
  relativePath: string;
  /** Empty for a piece of knowledge. */
  questionId: string;
  contentHash: string;
  addedAt: number;
  /** Workspace-relative ChalkLee paths this question was inserted into. */
  insertedInto: string[];
  /** Present when the question is staged directly (e.g. from AI similar questions) rather than read from a paper. */
  draft?: QuestionBasketDraft;
  /** Present for a subquestion taken by itself, `questionId` naming it: the group it was in when added. */
  groupId?: string;
  /**
   * A piece of knowledge rather than a question, by its first block. It is saved without `questionId`, so a version
   * that knows only questions passes over it rather than listing a question that cannot be found.
   */
  knowledgeId?: string;
}

export interface QuestionBasketItem extends QuestionBasketReference {
  /** `pending`: the index has not reached this document yet. */
  status: "ready" | "changed" | "missing" | "pending";
  /** The question as the library lists it; null for knowledge. */
  entry: QuestionBankEntry | null;
  /** The piece of knowledge as the library lists it, while it can be found. */
  knowledge?: KnowledgeEntry | null;
}

/** Whether a basket item can go into a paper: its question or piece of knowledge is still found. */
export const basketItemUsable = (item: QuestionBasketItem) => item.status !== "missing" && Boolean(item.knowledgeId ? item.knowledge : item.entry);

/** Extracts a normal QuestionBankEntry from a staged draft node so the basket treats it like any saved question. */
export function extractDraftQuestionEntry(draft: QuestionBasketDraft, relativePath: string, questionId: string): QuestionBankEntry {
  const node = { ...draft.node, attrs: { ...draft.node.attrs, id: questionId } };
  const base = createEmptyChalkLeeDocument(draft.sourceLabel);
  const synthetic = { ...base, content: { type: "doc", content: [node] } } as unknown as ChalkLeeDocument;
  const [entry] = extractQuestionBankEntries(synthetic, { path: relativePath, relativePath, documentTitle: draft.sourceLabel });
  return { ...entry, number: "" };
}

/** Builds a standalone QuestionSnapshot from a draft basket item or AI candidate node for previewing and paper insertion. */
export function draftQuestionSnapshot(draft: QuestionBasketDraft, questionId: string, relativePath = AI_SIMILAR_BASKET_PATH): QuestionSnapshot {
  const entry = extractDraftQuestionEntry(draft, relativePath, questionId);
  return {
    location: { path: relativePath, relativePath, documentTitle: draft.sourceLabel, questionId, number: "", contentHash: entry.contentHash },
    contentHash: entry.contentHash,
    node: { ...draft.node, attrs: { ...draft.node.attrs, id: questionId } },
    assets: []
  };
}

/** What the library's properties pane can change on one question. */
export interface QuestionAttributePatch {
  tags?: string[] | null;
  difficulty?: QuestionDifficulty | null;
  score?: number | null;
  /** The teacher's note on the copy shown; null removes it. */
  note?: string | null;
  /** 例题 / 练习 / 作业 on the copy shown, which is what 组卷 sets in bulk; null clears it. */
  category?: ChalkLeeQuestionCategory | null;
}

/** IPC input is untrusted: only these attributes, tags trimmed and unique, an empty list clearing them. */
export function normalizeQuestionAttributePatch(input: unknown): QuestionAttributePatch {
  const value = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const patch: QuestionAttributePatch = {};
  if ("tags" in value) {
    if (value.tags !== null && !Array.isArray(value.tags)) throw new Error("标签格式无效。");
    const tags = [...new Set((value.tags ?? []).flatMap(tag => typeof tag === "string" && tag.trim() && tag.trim().length <= 200 ? [tag.trim()] : []))];
    if (tags.length > 100) throw new Error("一道题最多 100 个标签。");
    patch.tags = tags.length ? tags : null;
  }
  if ("difficulty" in value) {
    if (value.difficulty !== null && !isChalkLeeDifficulty(value.difficulty)) throw new Error("难度无效。");
    patch.difficulty = value.difficulty;
  }
  if ("score" in value) {
    if (value.score !== null && (typeof value.score !== "number" || !Number.isFinite(value.score) || value.score < 0 || value.score > 1000)) throw new Error("分值需在 0 到 1000 之间。");
    patch.score = value.score as number | null;
  }
  if ("note" in value) {
    if (value.note !== null && typeof value.note !== "string") throw new Error("备注格式无效。");
    patch.note = questionNote(value.note);
  }
  if ("category" in value) {
    const category = typeof value.category === "string" ? value.category.trim() : value.category;
    if (category !== null && !CHALKLEE_QUESTION_CATEGORIES.some(item => item.id === category)) throw new Error("题类无效。");
    patch.category = category as ChalkLeeQuestionCategory | null;
  }
  if (!Object.keys(patch).length) throw new Error("没有要修改的属性。");
  return patch;
}

/** Normalizes a workspace-relative folder path (POSIX `/`, no leading/trailing slashes or `..`). */
export function normalizeQuestionFolder(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 1000) return null;
  const cleaned = input.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+|\/+$/g, "");
  if (!cleaned || cleaned === ".") return null;
  const parts = cleaned.split("/");
  if (parts.some(part => !part || part === "." || part === "..")) return null;
  return parts.join("/");
}

/** Ancestor workspace-relative folder paths of a document, shallowest first; empty for root-level files. */
export function questionFolderPaths(relativePath: string): string[] {
  const parts = relativePath.replace(/\\/g, "/").split("/");
  if (parts.length < 2) return [];
  const folders: string[] = [];
  let current = "";
  for (let index = 0; index < parts.length - 1; index++) {
    const part = parts[index];
    if (!part) continue;
    current = current ? `${current}/${part}` : part;
    folders.push(current);
  }
  return folders;
}

const matchesFolderPrefix = (relativePath: string, folder: string) => relativePath.startsWith(`${folder}/`);

export function compareFolderPaths(left: string, right: string): number {
  const a = left.split("/"), b = right.split("/");
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    const order = collator.compare(a[index], b[index]);
    if (order) return order;
  }
  return a.length - b.length;
}

/** IPC input is untrusted: keep only known filters with sane sizes. */
export function normalizeQuestionBankRequest(input: unknown): QuestionBankSearchRequest {
  const value = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const text = (candidate: unknown, length: number) => typeof candidate === "string" && candidate.length <= length ? candidate : null;
  const tags = Array.isArray(value.tags) ? [...new Set(value.tags.map(tag => text(tag, 200)).filter((tag): tag is string => Boolean(tag)))].slice(0, 20) : [];
  const tagUnits = Array.isArray(value.tagUnits) ? value.tagUnits.slice(0, 200).map(unit => Array.isArray(unit)
    ? [...new Set(unit.map(tag => text(tag, 200)).filter((tag): tag is string => Boolean(tag)))].slice(0, 5000) : []) : [];
  const folders = Array.isArray(value.folders)
    ? [...new Set(value.folders.map(normalizeQuestionFolder).filter((folder): folder is string => Boolean(folder)))].slice(0, 50)
    : [];
  return {
    query: (text(value.query, 2000) ?? "").slice(0, 300),
    year: Number.isInteger(value.year) && (value.year as number) >= 1990 && (value.year as number) <= 2100 ? value.year as number : null,
    grade: Number.isInteger(value.grade) && (value.grade as number) >= 1 && (value.grade as number) <= 12 ? value.grade as number : null,
    type: questionBankTypeFilter(value.type),
    difficulty: isQuestionDifficultyFilter(value.difficulty) ? value.difficulty : null,
    solution: QUESTION_SOLUTION_FILTERS.some(item => item.value === value.solution) ? value.solution as QuestionSolutionFilter : null,
    tags: tags.length ? tags : null,
    tagUnits: tagUnits.length ? tagUnits : null,
    tagMatch: value.tagMatch === "all" ? "all" : "any",
    untagged: value.untagged === true,
    ...(value.removed === true ? { removed: true } : {}),
    ...(typeof value.document === "string" && value.document && value.document.length <= 1000 ? { document: value.document } : {}),
    ...(folders.length ? { folders } : {}),
    sort: typeof value.sort === "string" && Object.hasOwn(QUESTION_BANK_SORT_LABELS, value.sort) ? value.sort as QuestionBankSort : "default",
    limit: typeof value.limit === "number" && Number.isFinite(value.limit) ? value.limit : undefined
  };
}

/* ---------- text and formula normalization ---------- */

const fullWidthToHalfWidth = (text: string) => text
  .replace(/[\uff01-\uff5e]/g, character => String.fromCharCode(character.charCodeAt(0) - 0xfee0))
  .replace(/\u3000/g, " ");

/** Canonical LaTeX for matching: spacing, \left/\right, text wrappers and single-token braces vanish. */
export function normalizeQuestionLatex(latex: string): string {
  let value = latex
    .replace(/\\(?:left|right|displaystyle|textstyle|limits)(?![a-zA-Z])/g, "")
    .replace(/\\q?quad(?![a-zA-Z])|\\[,;:!> ]/g, "")
    .replace(/\\(?:text|textrm|textbf|mathrm|mathit|mathbf|mathsf|boldsymbol|operatorname|mbox)\s*\{([^{}]*)\}/g, "$1")
    .replace(/\\[dt]frac(?![a-zA-Z])/g, "\\frac")
    .replace(/\\(?:geqslant|geq)(?![a-zA-Z])/g, "\\ge")
    .replace(/\\(?:leqslant|leq)(?![a-zA-Z])/g, "\\le")
    .replace(/\\neq(?![a-zA-Z])/g, "\\ne")
    .replace(/\s+/g, "");
  for (let pass = 0; pass < 3; pass++) {
    const next = value.replace(/\{([^{}\\])\}/g, "$1").replace(/\{(\\[a-zA-Z]+)\}/g, "$1");
    if (next === value) break;
    value = next;
  }
  return value;
}

const TEXT_PUNCTUATION = /[\s,.;:?!()[\]"'`<>，。、；：？！（）【】“”‘’《》…·—_]+/g;
// Formulas keep `_` (subscripts) but drop the same separators as text, so typed queries match either form.
const MATH_PUNCTUATION = /[\s,.;:?!()[\]"'`<>]+/g;

/** Search form of display text: formulas canonicalized, case, width, spaces and punctuation folded. */
export function normalizeQuestionText(text: string): string {
  return fullWidthToHalfWidth(text)
    .split(/(\$[^$]*\$)/)
    .map(segment => segment.length > 1 && segment.startsWith("$") && segment.endsWith("$")
      ? normalizeQuestionLatex(segment.slice(1, -1)).replace(MATH_PUNCTUATION, "")
      : segment.replace(TEXT_PUNCTUATION, ""))
    .join("")
    .toLowerCase();
}

/** Query words become normalized tokens; formula-like words take the LaTeX path. */
export function normalizeQuestionQuery(query: string): string[] {
  return fullWidthToHalfWidth(query).split(/\s+/).map(word => {
    let token = word.replace(/\$/g, "")
      .replace(/(^|[^\\a-z])sqrt\s*\(?([a-z0-9]+)\)?/gi, "$1\\sqrt$2")
      .replace(/>=/g, "\\ge").replace(/<=/g, "\\le").replace(/!=/g, "\\ne");
    if (/[\\^_{}]/.test(token)) token = normalizeQuestionLatex(token).replace(MATH_PUNCTUATION, "");
    else token = token.replace(TEXT_PUNCTUATION, "");
    return token.toLowerCase();
  }).filter(Boolean);
}

/* ---------- extraction ---------- */

type JsonNode = { type?: string; text?: string; attrs?: Record<string, any>; content?: JsonNode[] };

export function nodeText(node: JsonNode | undefined): string {
  if (!node) return "";
  switch (node.type) {
    case "text": return (node.text ?? "").replace(/\$/g, "＄");
    case "mathInline": return `$${node.attrs?.latex ?? ""}$`;
    case "blockMath": return ` $${node.attrs?.latex ?? ""}$ `;
    case "blank": {
      const mark = node.attrs?.shape === "box" ? "□" : node.attrs?.shape === "circle" ? "○" : "____";
      return node.attrs?.label ? `${mark}(${node.attrs.label})` : mark;
    }
    case "hardBreak": return " ";
    case "image": case "imageInline": return "";
    case "graphic": return node.attrs?.caption ?? "";
    case "paragraph": case "heading": case "answerLine": return (node.content ?? []).map(nodeText).join("");
    case "tableRow": return (node.content ?? []).map(nodeText).join(" ");
    default: return (node.content ?? []).map(nodeText).filter(Boolean).join("\n");
  }
}

const tidy = (text: string) => text.replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
const region = (node: JsonNode, type: string) => node.content?.find(child => child.type === type);
const countNodes = (node: JsonNode | undefined, types: string[]): number => !node ? 0
  : (types.includes(node.type ?? "") ? 1 : 0) + (node.content ?? []).reduce((total, child) => total + countNodes(child, types), 0);

/** Matches `answerFilling.ts` so the library's missing counts agree with what answer filling will write. */
const hasSolutionContent = (node: JsonNode | undefined): boolean => Boolean(node) && (node!.type === "text" ? Boolean(node!.text?.trim())
  : ["image", "imageInline", "mathInline", "blockMath", "graphic", "blank"].includes(node!.type ?? "")
  || (node!.content ?? []).some(hasSolutionContent));

const hasAiSolutionOrigin = (node: JsonNode | undefined): boolean => Boolean(node) && (
  ((node!.type === "questionAnswer" || node!.type === "questionAnalysis") && node!.attrs?.origin === "ai")
  || (node!.content ?? []).some(hasAiSolutionOrigin)
);

/**
 * Answer/analysis completeness and unchecked AI status for one saved question or question group, whose role
 * its type gives (`questionRoleOf`); an essay has no answer key to miss.
 */
export function questionNodeSolutionState(node: JsonNode, role: QuestionTypeRole | null): QuestionSolutionState {
  const ai = hasAiSolutionOrigin(node);
  if (node.type === "questionGroup") {
    const groupAnswer = hasSolutionContent(region(node, "questionAnswer"));
    const groupAnalysis = hasSolutionContent(region(node, "questionAnalysis"));
    const subs = (region(node, "subQuestionList")?.content ?? []).filter(child => child.type === "question" || child.type === "questionGroup");
    if (!subs.length) {
      if (role === "writing") return { missingAnswer: false, missingAnalysis: false, complete: false, ai };
      const missingAnswer = !groupAnswer, missingAnalysis = !groupAnalysis;
      return { missingAnswer, missingAnalysis, complete: !missingAnswer && !missingAnalysis, ai };
    }
    const gradable = subs.filter(sub => subQuestionRoleOf(sub.attrs) !== "writing");
    if (!gradable.length) return { missingAnswer: false, missingAnalysis: false, complete: false, ai };
    const missingAnswer = !groupAnswer && gradable.some(sub => !hasSolutionContent(region(sub, "questionAnswer")));
    const missingAnalysis = !groupAnalysis && gradable.some(sub => !hasSolutionContent(region(sub, "questionAnalysis")));
    return { missingAnswer, missingAnalysis, complete: !missingAnswer && !missingAnalysis, ai };
  }
  if (role === "writing") return { missingAnswer: false, missingAnalysis: false, complete: false, ai };
  const missingAnswer = !hasSolutionContent(region(node, "questionAnswer"));
  const missingAnalysis = !hasSolutionContent(region(node, "questionAnalysis"));
  return { missingAnswer, missingAnalysis, complete: !missingAnswer && !missingAnalysis, ai };
}

/** Fallback for entries built without `solutionState` (e.g. legacy fixtures). */
export function questionSolutionStateOf(entry: Partial<Pick<QuestionBankEntry, "writing" | "answer" | "analysis" | "solutionState">>): QuestionSolutionState {
  if (entry.solutionState) return entry.solutionState;
  if (entry.writing) return { missingAnswer: false, missingAnalysis: false, complete: false, ai: false };
  const missingAnswer = !(entry.answer ?? "").trim(), missingAnalysis = !(entry.analysis ?? "").trim();
  return { missingAnswer, missingAnalysis, complete: !missingAnswer && !missingAnalysis, ai: false };
}

export function matchesQuestionSolutionFilter(state: QuestionSolutionState, filter: QuestionSolutionFilter): boolean {
  if (filter === "complete") return state.complete;
  if (filter === "missing-answer") return state.missingAnswer;
  if (filter === "missing-analysis") return state.missingAnalysis;
  return state.ai;
}

function questionNumber(attrs: Record<string, any> | undefined, ordinal: number): string {
  const number = attrs?.number;
  if (number?.mode === "fixed") return String(number.label ?? "");
  if (number?.mode === "none") return "";
  return String(ordinal);
}

function optionsOf(node: JsonNode): QuestionBankOption[] {
  return (region(node, "optionGroup")?.content ?? []).map(option => ({ label: String(option.attrs?.label ?? ""), text: tidy(nodeText(option)) }));
}

// What a teacher would call a different question. Layout and typography (alignment,
// spacing, fonts, colors, image size) are left out: the editor normalizes them on
// the first save of a converted paper, which must not flag untouched questions.
const FINGERPRINT_ATTRS = new Set(["latex", "assetId", "label", "number", "score", "difficulty", "typeName", "tags", "colspan", "rowspan"]);
const FINGERPRINT_MARKS = new Set(["bold", "italic", "underline", "strike", "superscript", "subscript"]);

function questionFingerprint(node: unknown): unknown {
  if (!node || typeof node !== "object") return null;
  const value = node as JsonNode & { text?: string; marks?: Array<{ type?: string }> };
  const attrs = Object.entries(value.attrs ?? {})
    .filter(([key, attr]) => FINGERPRINT_ATTRS.has(key) && attr != null && attr !== "" && !(Array.isArray(attr) && !attr.length))
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
  const marks = (value.marks ?? []).map(mark => mark.type ?? "").filter(type => FINGERPRINT_MARKS.has(type)).sort();
  return [value.type ?? "", value.text ?? "", attrs, marks, (value.content ?? []).map(questionFingerprint)];
}

/** cyrb53 of the question's fingerprint: cheap 53-bit change detection, usable in main and renderer. */
export function questionContentHash(node: unknown): string {
  return cyrb53(JSON.stringify(questionFingerprint(node)) ?? "");
}

export function cyrb53(text: string): string {
  return numericHash(text).toString(16);
}

function numericHash(text: string): number {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let index = 0; index < text.length; index++) {
    const character = text.charCodeAt(index);
    h1 = Math.imul(h1 ^ character, 2654435761);
    h2 = Math.imul(h2 ^ character, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/* ---------- paper year and grade ---------- */

const CHINESE_DIGITS: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const digit = (value: string) => CHINESE_DIGITS[value] ?? Number(value);

/** Grades named in a title-like text: 七年级、初三、九下、高一、中考… Primary grades only as “N年级”. */
export function questionPaperGrades(text: string): number[] {
  const value = fullWidthToHalfWidth(text);
  const grades = new Set<number>();
  const add = (grade: number) => { if (grade >= 1 && grade <= 12) grades.add(grade); };
  for (const match of value.matchAll(/高中([一二三123])年级|(?<![提最较很更升拔])高([一二三])/g)) add(9 + digit(match[1] ?? match[2]));
  for (const match of value.matchAll(/初中([一二三123])年级|(?<![最当起])初([一二三])(?![十日])/g)) add(6 + digit(match[1] ?? match[2]));
  for (const match of value.matchAll(/([七八九789])\s*年级|(?<![\d一二三四五六七八九十])([七八九])[上下](?![午面来去])/g)) add(digit(match[1] ?? match[2]));
  for (const match of value.matchAll(/(?<![初高中\d])([一二三四五六1-6])\s*年级/g)) add(digit(match[1]));
  for (const match of value.matchAll(/\bgrade\s*(\d{1,2})\b/gi)) add(Number(match[1]));
  if (/(?<!期)中考/.test(value)) add(9);
  if (/高考/.test(value)) add(12);
  return [...grades].sort((left, right) => left - right);
}

/**
 * Grades in a file or folder name, which may also shorten a primary grade and term as 一上、二下 or 1上 (一年级上册).
 * Only names: in a paper's own words “看一下” is no grade. Words such as 一上午、一下子、统一下载 are left out, and
 * 高三上、初一下 name their own grades.
 */
function questionNameGrades(text: string): number[] {
  const value = fullWidthToHalfWidth(text);
  const grades = new Set(questionPaperGrades(value));
  for (const match of value.matchAll(/(?<![高初])(?:(?<![一二三四五六七八九十])([一二三四五六])|(?<!\d)([1-6]))[上下](?![午面来去子课车班载发])/g)) grades.add(digit(match[1] ?? match[2]));
  return [...grades].sort((left, right) => left - right);
}

// A half alone in brackets, as 学年度（下）学期 or 八年级（上）, is the term.
const AUTUMN = /第一学期|上学期|秋季|秋学期|上册|\(\s*上\s*\)|(?:[七八九]|年级|高[一二三]|初[一二三])\s*上(?!午)/;
const SPRING = /第二学期|下学期|春季|春学期|下册|寒假|\(\s*下\s*\)|(?:[七八九]|年级|高[一二三]|初[一二三])\s*下(?!午)/;

function monthSide(text: string): "autumn" | "spring" | null {
  let autumn = false, spring = false;
  for (const match of text.matchAll(/(十[一二]?|[一二三四五六七八九]|1[0-2]|[1-9])\s*月/g)) {
    const month = match[1].startsWith("十") ? 10 + (CHINESE_DIGITS[match[1][1]] ?? 0) : digit(match[1]);
    if (month >= 8) autumn = true; else if (month >= 1) spring = true;
  }
  // “期中考试” contains “中考”: only a standalone 中考 marks the senior-year exam.
  if (/[一二三]模|第[一二三]次模拟|(?<!期)中考|高考/.test(text)) spring = true;
  return autumn === spring ? null : autumn ? "autumn" : "spring";
}

/** Exam years named in a title-like text. “2025-2026学年第二学期” is 2026; without a semester, both years. */
export function questionPaperYears(text: string, latestYear = new Date().getFullYear() + 1): number[] {
  const value = fullWidthToHalfWidth(text);
  const years = new Set<number>();
  const add = (year: number) => { if (year >= 1990 && year <= latestYear) years.add(year); };
  for (const match of value.matchAll(/(?<!\d)(20\d{2}|19\d{2})\s*(?:年|[./])\s*(\d{1,2})(?!\d)/g)) {
    if (Number(match[2]) >= 1 && Number(match[2]) <= 12) add(Number(match[1]));
  }
  let rest = value;
  // A dash may be typed twice, as 2025--2026.
  for (const match of value.matchAll(/(?<!\d)((?:19|20)\d{2})\s*(?:年|学年)?\s*(?:[-—–~～]{1,2}|[至到一])\s*((?:19|20)\d{2})(?!\d)/g)) {
    const first = Number(match[1]), second = Number(match[2]);
    rest = rest.replace(match[0], " ");
    if (second !== first + 1) continue;
    const side = AUTUMN.test(value) === SPRING.test(value) ? monthSide(value) : AUTUMN.test(value) ? "autumn" : "spring";
    if (side !== "spring") add(first);
    if (side !== "autumn") add(second);
  }
  if (!years.size) for (const match of rest.matchAll(/(?<!\d)((?:19|20)\d{2})(?!\d)/g)) add(Number(match[1]));
  return [...years].sort((left, right) => right - left);
}

/** Title and opening lines before the first question, where papers name their year and grade. */
export function questionPaperLead(document: ChalkLeeDocument): string {
  const lead: string[] = [document.metadata?.title ?? ""];
  for (const node of document.content.content as JsonNode[]) {
    if (node.type === "question" || node.type === "questionGroup" || lead.length > 8) break;
    const text = tidy(nodeText(node)).slice(0, 200);
    if (text) lead.push(text);
  }
  return lead.join("\n");
}

/**
 * Year and grade a paper names itself, from the most specific place: its own
 * title and opening lines, then its file name, then its folders (deepest
 * first), then document tags.
 */
export function questionPaperDetected(lead: string, relativePath: string, documentTags: readonly string[] = []): { years: number[]; grades: number[] } {
  // A collection document holds questions of any year and grade, and its name is the month they were kept.
  if (isQuestionCollectionPath(relativePath)) return { years: [], grades: [] };
  const parts = relativePath.split("/");
  const names = [parts.at(-1)!.replace(/\.chalklee$/i, ""), ...parts.slice(0, -1).reverse()];
  const sources = [lead, ...names, documentTags.join(" ")];
  const first = <T>(read: (text: string, index: number) => T[]) => { for (const [index, text] of sources.entries()) { const found = read(text, index); if (found.length) return found; } return []; };
  return {
    years: first(text => questionPaperYears(text)),
    grades: first((text, index) => index >= 1 && index <= names.length ? questionNameGrades(text) : questionPaperGrades(text))
  };
}

/** Where questions kept for later go: one document a month, e.g. 收录题目/2026年11月.chalklee. */
export const QUESTION_COLLECTION_FOLDER = "收录题目";

export function questionCollectionDocumentName(now = new Date()) {
  return `${now.getFullYear()}年${now.getMonth() + 1}月`;
}

export function isQuestionCollectionPath(relativePath: string) {
  return relativePath.replace(/\\/g, "/").split("/")[0] === QUESTION_COLLECTION_FOLDER;
}

/** The teacher's setting in document properties wins over what the paper names itself. */
export function questionPaperContext(document: ChalkLeeDocument, relativePath: string): QuestionContext {
  return questionPaperSettled(questionPaperDetected(questionPaperLead(document), relativePath, document.metadata?.tags), document.metadata);
}

/** A paper's years and grades: the ones set in its document properties, else those read from it. */
export function questionPaperSettled(detected: QuestionContext, settings: { year?: number | null; grade?: number | null } | null | undefined): QuestionContext {
  const { year, grade } = settings ?? {};
  return {
    years: Number.isInteger(year) && year! >= 1990 && year! <= 2100 ? [year!] : detected.years,
    grades: Number.isInteger(grade) && grade! >= 1 && grade! <= 12 ? [grade!] : detected.grades
  };
}

export interface QuestionContext { years: number[]; grades: number[] }

/** Years as a paper's properties name them: a school year the paper does not place in either half as 2025-2026. */
export function questionYearsName(years: readonly number[]) {
  return years.length === 2 && years[0] === years[1] + 1 ? `${years[1]}-${years[0]}` : years.join("/");
}

/**
 * Years and grades a citation names, as 2018 蛟川二模, 18 蛟川二模 or 2024 哈尔滨69中八上期中. It is a short name,
 * so grades are read as in file names (一上 is 一年级), and a citation of 中考 is of 九年级.
 */
export function questionCitationContext(citation: unknown, latestYear = new Date().getFullYear() + 1): QuestionContext {
  const text = questionCitation(citation);
  if (!text) return { years: [], grades: [] };
  // Collections often print a year, or a school year, in two digits: （18 蛟川二模）, 25-26八年级下·西安·期中.
  const full = (digits: string) => { const year = 2000 + Number(digits); return String(year <= latestYear ? year : year - 100); };
  const years = questionPaperYears(text, latestYear);
  const written = years.length ? text : text.replace(/^(\d{2})(?:(\s*(?:[-—–~～]{1,2}|[至到])\s*)(\d{2}))?(?!\d)/,
    (_whole, first: string, between?: string, second?: string) => `${full(first)}${second ? `${between}${full(second)}` : ""}`);
  return { years: years.length ? years : questionPaperYears(written, latestYear), grades: questionNameGrades(text) };
}

/**
 * The years and grades a question of a paper counts for in the library: those it is tagged with (2024年, 初三),
 * else those its own citation names, else its paper's. `auto` is what it counts for without such tags.
 */
export function questionContextOf(tags: readonly unknown[], citation: unknown, paper: QuestionContext): QuestionContext & { own: QuestionContext; auto: QuestionContext } {
  const tagged = tags.filter((tag): tag is string => typeof tag === "string").map(questionTagContext);
  const own = {
    years: [...new Set(tagged.flatMap(context => context.year ?? []))].sort((left, right) => right - left),
    grades: [...new Set(tagged.flatMap(context => context.grade ?? []))].sort((left, right) => left - right)
  };
  const cited = questionCitationContext(citation);
  const auto = { years: cited.years.length ? cited.years : [...paper.years], grades: cited.grades.length ? cited.grades : [...paper.grades] };
  return { own, auto, years: own.years.length ? own.years : auto.years, grades: own.grades.length ? own.grades : auto.grades };
}

/* ---------- where a paper comes from ---------- */

// An official name first said as teachers say it: 普通高等学校招生全国统一考试 is 高考, 第二次模拟考试 二模.
const EXAM_NAMES: Array<[RegExp, string]> = [
  [/普通高等学校招生(?:全国)?统一考试|普通高中学业水平选择性考试/g, "高考"],
  [/普通高中学业水平合格性考试|高中学业水平考试/g, "学考"],
  [/初中(?:毕业生)?学业水平考试|初中学业考试|高中阶段(?:学校)?(?:统一)?招生(?:考试)?|中等学校招生(?:考试)?/g, "中考"],
  [/第([一二三四])次模拟(?:考试)?/g, "$1模"],
  [/(期中|期末|月考|期初|摸底|联考|开学|中考|高考)\s*(?:考试|测试|检测|测评|练习|诊断|调研)/g, "$1"],
  [/开学(?!考)/g, "开学考"]
];
const EXAM = /第[一二三四五六七八九十\d]+次月考|[一二三四]模|期中|期末|月考|开学考|(?<!学)期初|摸底|联考|(?<!期)中考|高考|春考|秋考|学考|会考|质量检测|质检|教学质量监测|调研|统考|模拟|分班考|入学考|周测/g;
// A whole national paper names the exam itself: 2022 全国乙卷, 2024 新课标Ⅰ卷.
const NATIONAL_PAPER = /(?:全国|新课标|新高考)\s*[一二三甲乙丙IV\d]*\s*卷/;
// A file of many papers' questions, or for practice: its questions come from no one exam.
const NOT_ONE_EXAM = /专项|专题|汇编|复习|预测|背诵|默写|背默|手册|词汇|讲义|精讲|清单|教程|合集|集锦|汇总|必刷|押题|错题|考点|知识点|[一二三]轮|突破|冲刺|模板|样例|示例|仿写|话题|热点|作文|范文|课时|同步|导学|学案|教案|课件|语法填空|完形填空|阅读理解/;
// Brackets round the file's version or copy, as （解析版）、(1)、（第二页）, go; a place or paper, as （全国甲卷）, （黑吉辽蒙）, is read.
const PLACE_IN_BRACKETS = /[卷省市区县州]|集团|适用|^[京津沪渝冀晋蒙辽吉黑苏浙皖闽赣鲁豫鄂湘粤桂琼川贵黔云滇藏陕甘青宁新]{2,6}$|^(?:北京|天津|上海|重庆|河北|山西|内蒙古|辽宁|吉林|黑龙江|江苏|浙江|安徽|福建|江西|山东|河南|湖北|湖南|广东|广西|海南|四川|贵州|云南|西藏|陕西|甘肃|青海|宁夏|新疆)+$/;
const VERSION_WORDS = /版|答案|解析|含|附|无|原卷|教师|学生|word|pdf|\.com|网络|收集|修正|修订|优化|草稿|待核对|副本|自动|agent|整理|打印|高清|扫描|精品|真题|最新|试卷|试题|导出|完整|[,，、]|^\s*\d+\s*$/i;
const SUBJECT_WORDS = /道德与法治|思想政治|理科综合|文科综合|信息技术|通用技术|语文|数学|英语|物理|化学|生物学?|历史|地理|道法|政治|科学|理综|文综|理科|文科|理数|文数|日语|俄语|综合/g;
const NOISE_WORDS = /精品解析|网络收集|学科素养|核心素养|素养|参考答案|答案|解析|详解|全解|原卷|真题|原题|文档|试卷|试题|卷子|学校卷|学科|学情|问卷|回忆|考试|测试|检测|测评|练习|作业|适用|完整|高清|精编|定稿|最终|版|word|pdf|docx?|unit\s*\d+(?:\s*[-—–~～]\s*unit\s*\d+)?/gi;
const PROVINCE = /^(?:黑龙江|内蒙古|吉林|辽宁|河北|河南|山东|山西|陕西|甘肃|青海|四川|贵州|云南|湖北|湖南|江西|江苏|浙江|安徽|福建|广东|广西|海南|西藏|宁夏|新疆)(?:省|(?:壮族|回族|维吾尔)?自治区)?(?=[\u4e00-\u9fff]{2,3}市)/;
const TERM_WORDS = /第[一二]学期|[上下]学期|[上下]册|[秋春]季学期|秋季|春季|秋学期|春学期|学年度?|年度/g;

/** 上 or 下, the half of the school year a paper says it is from. */
function citationTerm(text: string): "上" | "下" | null {
  const autumn = /第一学期|上学期|上册|秋季|秋学期/.test(text), spring = /第二学期|下学期|下册|春季|春学期/.test(text);
  return autumn === spring ? null : autumn ? "上" : "下";
}

/**
 * The grade as a citation says it, with its half of the year where the paper says it: 八年级上学期 is 八上, 高三
 * stays 高三. Gives what it said and the words it took, to be left out of the place.
 */
function citationGrade(text: string): { said: string; words: string[] } | null {
  const term = citationTerm(text);
  const attached = /\s*[（(]?\s*([上下])\s*[)）]?(?:学期|册)?(?![午面来去子])/y;
  const patterns: Array<[RegExp, (digit: string) => string]> = [
    [/高中?([一二三])(?:\s*年级)?/, digit => `高${digit}`],
    [/(?<![最当起])初中?([一二三])(?:\s*年级)?(?![十日])/, digit => `初${digit}`],
    [/([七八九])\s*年级/, digit => digit],
    [/(?<![一二三四五六七八九十\d])([七八九])(?=\s*[上下])/, digit => digit],
    [/(?<![初高中\d])([一二三四五六])\s*年级/, digit => digit]
  ];
  for (const [pattern, name] of patterns) {
    const match = pattern.exec(text);
    if (!match) continue;
    attached.lastIndex = match.index + match[0].length;
    const half = attached.exec(text);
    const own = half?.[1] ?? term;
    const words = [half ? match[0] + half[0] : match[0]];
    const grade = name(match[1]);
    // 七年级 alone keeps its 年级; with its half, 七上 is how teachers write it.
    const said = own ? `${grade}${own}` : /^[一二三四五六七八九]$/.test(grade) ? `${grade}年级` : grade;
    return { said, words };
  }
  return null;
}

/** A school's number as its name writes it, 六十九, 一零一 or 69; null when it is no number. */
function schoolNumber(text: string): number | null {
  if (/^\d+$/.test(text)) return Number(text);
  if (!/[十百]/.test(text)) return [...text].every(digit => digit in CHINESE_DIGITS) ? Number([...text].map(digit => CHINESE_DIGITS[digit]).join("")) : null;
  const match = /^(?:([一二三四五六七八九])百)?(?:零?([一二三四五六七八九])?(十))?零?([一二三四五六七八九])?$/.exec(text);
  if (!match) return null;
  const [, hundreds, tens, ten, ones] = match;
  return (hundreds ? CHINESE_DIGITS[hundreds] * 100 : 0) + (ten ? (tens ? CHINESE_DIGITS[tens] : 1) * 10 : 0) + (ones ? CHINESE_DIGITS[ones] : 0);
}

/**
 * A place or school as a teacher writes it before a question: 哈尔滨市第六十九中学校 is 哈尔滨69中, 中实学校 中实, 蛟川书院
 * 蛟川, 北京海淀区 北京海淀. 中学 stays after a name, as in 深圳中学, where the name alone would say the city.
 */
function shortCitationPlace(place: string): string {
  return place
    // A numbered school is said by its number, in figures past ten: 第三中学 三中, 第六十九中学校 69中, 第二高级中学 二高.
    .replace(/第([零〇一二三四五六七八九十百\d]+)(高级中学|中学校?)/g, (whole, number: string, kind: string) => {
      const value = schoolNumber(number);
      return value ? `${value > 10 ? value : number}${kind === "高级中学" ? "高" : "中"}` : whole;
    })
    .replace(/(?<=[一二三四五六七八九十\d])中学校?/g, "中")
    .replace(/附属中学/g, "附中").replace(/附属小学/g, "附小")
    .replace(/中学校/g, "中学")
    .replace(/(?<=[\u4e00-\u9fff]{2})(?<!附属)(?:学校|书院)/g, "")
    // A district after its city, or before its school, goes without its 区; a district alone keeps it, as 江南区.
    .replace(/新?区(?=[\u4e00-\u9fff\d]|$)/g, (word, at: number, whole: string) => {
      const before = whole.slice(0, at), after = whole.slice(at + word.length);
      if (!/[\u4e00-\u9fff]{2}$/.test(before) || /(?:开发|[地市片辖街园社景校小特矿牧林郊])$/.test(before)) return word;
      return after || before.length > 3 ? "" : word;
    });
}

/**
 * Where a paper comes from, said as a collection prints it after the number: 2018 蛟川二模, 2026 哈尔滨中实八上期中.
 * Read from one title-like text, its file name or its title: the exam's year, the place or school, the grade and
 * the exam, the rest of a file's name (its subject, 试卷、答案、（解析版）、(1)) left out. Null unless the text names
 * one exam with its year and where it was sat: a file of practice or of many papers' questions has no one source.
 */
export function questionPaperCitation(text: string, options: { year?: number; latestYear?: number } = {}): string | null {
  // NFKC makes （） and full-width digits plain, and Ⅱ into II.
  let value = text.normalize("NFKC").replace(/[“”"'‘’]/g, "");
  if (NOT_ONE_EXAM.test(value)) return null;
  for (const [pattern, short] of EXAM_NAMES) value = value.replace(pattern, short);
  value = value.replace(/新高考\s*([12I]{1,2}|[一二])(?![\d年])\s*卷?/g, " 新高考$1卷 ").replace(/[(]\s*([上下])\s*[)]\s*(学期|册)/g, "$1$2");
  // A bracket round the file's version goes; one round a place or paper, as （全国甲卷）, is read as words.
  value = value.replace(/[([【〔《<]\s*([^()[\]【】〔〕《》<>]*?)\s*[)\]】〕》>]/g, (_, inner: string) =>
    /^[上下]$/.test(inner) || !VERSION_WORDS.test(inner) && PLACE_IN_BRACKETS.test(inner) && !/^[A-Za-z]\s*卷$/.test(inner) ? ` ${inner} ` : " ");
  // A national paper is its own name, and says it is 高考: its 高考 is not read out of 新高考.
  const national = NATIONAL_PAPER.exec(value)?.[0].replace(/\s+/g, "");
  if (national) value = value.replace(NATIONAL_PAPER, "|");
  const exams = [...value.replace(/新高考/g, "高考").matchAll(EXAM)].map(match => match[0]);
  if (national && !exams.includes("高考")) exams.push("高考");
  if (!exams.length) return null;
  const grade = citationGrade(value);
  const years = questionPaperYears(value, options.latestYear);
  let year: string;
  if (!years.length && options.year) year = String(options.year);
  else if (years.length === 1) year = String(years[0]);
  else if (years.length === 2 && years[0] === years[1] + 1) {
    const half = grade?.said.at(-1);
    year = half === "上" ? String(years[1]) : half === "下" || exams.some(exam => /中考|高考|[一二三四]模/.test(exam)) ? String(years[0]) : `${years[1]}-${years[0]}`;
  } else return null;
  // What is left once the year, grade, term, exam and the words of a file's name go is where it was sat.
  let rest = value
    .replace(/(?:19|20)\d{2}\s*(?:年|学年度?)?\s*(?:[-—–~～]{1,2}|[至到])\s*(?:19|20)\d{2}\s*(?:学年度?|年度?|年)?/g, "|")
    .replace(/(?:19|20)\d{2}\s*[./年]\s*\d{1,2}(?:\s*[./月]\s*\d{1,2}\s*日?)?\s*月?/g, "|")
    .replace(/(?:19|20)\d{2}\s*(?:学年度?|年度?|年|届|级)?/g, "|")
    .replace(/\d{1,2}\s*月份?(?:\s*\d{1,2}\s*日)?/g, "|");
  for (const word of grade?.words ?? []) rest = rest.replace(word, "|");
  rest = rest.replace(TERM_WORDS, "|").replace(EXAM, "|").replace(SUBJECT_WORDS, "|").replace(NOISE_WORDS, "|")
    // 卷 after an exam or subject belonged to it (期中卷、数学卷); 全国乙卷 and 天津卷 keep theirs.
    .replace(/\|\s*卷/g, "|")
    .replace(/新高考/g, "|");
  const fragments = rest.split(/[|\s_\-—–·•:：,，、;；!！?？.。~～&]+/).filter(part => /[\u4e00-\u9fff]{2}|\d+[\u4e00-\u9fff]/.test(part) && !/^[及和与含附带+]+$/.test(part));
  const parts = fragments.map(part => part.replace(/^[及和与含附带+]+|[及和与含附带+]+$/g, "")).filter(Boolean);
  // A place said twice, as 广东 and 广东省 from a title over its paper's heading, is said once.
  let place = parts.filter((part, index) => !parts.some((other, at) => at !== index && other.includes(part) && (other.length > part.length || at < index))).join("");
  place = national ?? place.replace(PROVINCE, "").replace(/^([\u4e00-\u9fff]{2,3})市(?=[\u4e00-\u9fff])/, "$1").replace(/^([\u4e00-\u9fff]{2,3})[省市]$/, "$1");
  // Longer than a school's full name, it is more of the file's name than a place.
  if (!place || place.length > 14) return null;
  if (!national) place = shortCitationPlace(place);
  const nationwide = exams.some(exam => exam === "中考" || exam === "高考" || exam === "学考" || exam === "会考");
  // 高考 is said by the paper's name where it has one: 2022 全国乙卷, 2025 北京卷.
  const exam = [...new Set(exams)].filter(each => !(each === "高考" && (/卷$/.test(place) || exams.includes("春考") || exams.includes("秋考")))).join("");
  return questionCitation(`${year} ${place}${nationwide ? "" : grade?.said ?? ""}${exam}`);
}

/**
 * Where a paper says it comes from: its file's name, else its own title, a line or two, as 中实学校2026-2027学年度上学期
 * over 期中考试初三数学试卷. A title that is the file's name again says nothing more; 绝密★启用前 is no title.
 */
export function detectedPaperCitation(lead: string, relativePath: string): string | null {
  if (isQuestionCollectionPath(relativePath)) return null;
  const name = relativePath.split("/").at(-1)!.replace(/\.chalklee$/i, "");
  const lines: string[] = [];
  for (const line of lead.split("\n").map(each => each.trim()).filter(Boolean)) {
    if (lines.length >= 3 || line.length > 40 || /注意|说明|须知|满分|时间|姓名|班级|命题|^[一二三四五六七八九十]+\s*[、.．]|^第[一二三四]部分|^[IⅠ]+\s*[.．、]/.test(line)) break;
    if (line !== name && !lines.includes(line) && !/绝密|启用前|秘密/.test(line)) lines.push(line);
  }
  // A file named without its year, as 福外八下期中, takes the one year its title names.
  const years = lines.length ? questionPaperYears(lines.join(" ")) : [];
  const fromName = questionPaperCitation(name, { year: years.length === 1 ? years[0] : undefined });
  if (fromName) return fromName;
  for (const [index, line] of lines.entries()) {
    // A line under it without a year of its own may finish it: 八年级英语试卷 under 福田外国语2024-2025学年第二学期期中调研.
    const next = lines[index + 1], alone = questionPaperCitation(line);
    const joined = next !== undefined && (!alone || !questionPaperYears(next).length) ? questionPaperCitation(`${line} ${next}`) : null;
    const found = alone && joined ? (joined.length > alone.length ? joined : alone) : alone ?? joined;
    if (found) return found;
  }
  return null;
}

/** The citation a paper's questions take with them where they have none: the teacher's, else what the paper says. */
export function questionPaperCitationOf(document: ChalkLeeDocument, relativePath: string): string | null {
  return questionCitation(document.metadata?.citation) ?? detectedPaperCitation(questionPaperLead(document), relativePath);
}

const SUBJECTS: Array<[string, RegExp]> = [
  ["语文", /语文/], ["数学", /数学/], ["英语", /英语|english/i], ["物理", /物理/], ["化学", /化学/],
  ["生物学", /生物/], ["历史", /历史/], ["地理", /地理/], ["道德与法治", /道德与法治|道法/], ["思想政治", /思想政治|政治/], ["科学", /科学/]
];

/** The subject of a paper: the one set on it, else the one its opening lines, title or path name. */
export function questionPaperSubject(document: Pick<ChalkLeeDocument, "metadata" | "content">, relativePath: string): string | null {
  const subject = document.metadata.subject;
  return (subject ? questionSubjectOf(subject) : null) ?? questionSubjectFrom(questionPaperOpening(document), document.metadata.title ?? "", relativePath);
}

/** The subjects a teacher can name a paper's, in the presets' order. */
export const QUESTION_SUBJECTS = SUBJECTS.map(([subject]) => subject);

/** The one subject a text names (高二数学 → 数学), or null when it names none or several. */
export function questionSubjectOf(text: string): string | null {
  const named = SUBJECTS.filter(([, pattern]) => pattern.test(text));
  return named.length === 1 ? named[0][0] : null;
}

/** 初中 calls it 道德与法治 and 高中 思想政治; “政治” means the stage's own. */
export const questionStageSubject = (subject: string, stage: string | undefined) =>
  stage && ["道德与法治", "思想政治"].includes(subject) ? stage === "高中" ? "思想政治" : "道德与法治" : subject;

/** Blanks to fill in, as 恐龙____聪明的____ or （ ）. */
const FILL_BLANK = /[_＿]{2,}|[（(]\s*[）)]/g;
/** Where a paper's head asks for a name, its blanks are not an exercise: 班级____姓名____. */
const NAME_BLANK = /班|姓名|学号|考号|座位|得分/;

/**
 * The paper's first lines before its questions, where it says what it is. A line of blanks to fill in is an exercise, as
 * a word list's “历史悠久____”, and names no subject.
 */
function questionPaperOpening(document: Pick<ChalkLeeDocument, "content">) {
  const textOf = (node: any): string => node.text ?? (node.content ?? []).map(textOf).join("");
  const blanksIn = (node: any): number => (node.type === "blank" ? 1 : 0) + (node.text?.match(FILL_BLANK)?.length ?? 0)
    + (node.content ?? []).reduce((total: number, child: any) => total + blanksIn(child), 0);
  const opening: string[] = [];
  for (const node of document.content.content) {
    if (node.type === "question" || node.type === "questionGroup" || opening.length >= 8) break;
    const text = textOf(node);
    if (blanksIn(node) >= 2 && !NAME_BLANK.test(text)) continue;
    opening.push(text);
  }
  return opening.join("\n");
}

/** The paper's subject and stage from the subject set on it, its title, opening lines and path; null when either is unclear. */
export function questionPaperCourse(document: Pick<ChalkLeeDocument, "metadata" | "content">, relativePath: string): PresetCourse | null {
  return questionCourseFrom(questionPaperOpening(document), document.metadata.title ?? "", document.metadata.grade, relativePath, document.metadata.subject);
}

/** The preset courses a paper may be: those of the stage and the subject it names, every course when it names neither. */
export function questionPaperCourseChoices(document: Pick<ChalkLeeDocument, "metadata" | "content">, relativePath: string): PresetCourse[] {
  const opening = questionPaperOpening(document), title = document.metadata.title ?? "", subject = document.metadata.subject;
  const stage = questionStageFrom(opening, title, document.metadata.grade, relativePath) ?? subjectStage(subject);
  const named = (subject ? questionSubjectOf(subject) : null) ?? questionSubjectFrom(opening, title, relativePath);
  return PRESET_COURSES.filter(course => (!stage || course.stage === stage) && (!named || course.subject === questionStageSubject(named, course.stage)));
}

/** The course whose question types the paper offers, as `questionTypeCourseFrom` gives it. */
export function questionPaperTypeCourse(document: Pick<ChalkLeeDocument, "metadata" | "content">, relativePath: string): string | null {
  return questionTypeCourseFrom(questionPaperOpening(document), document.metadata.title ?? "", document.metadata.grade, relativePath, document.metadata.subject);
}

// Printed exam titles are stronger evidence than a downloaded filename or
// containing folder, which can name the wrong examination stage. Each opening
// line is its own evidence: a handout's 沪教版英语 八年级上册 says what it is,
// though its learning goals below mention 历史.
const courseEvidence = (opening: string, title: string, relativePath: string) => [...opening.split("\n"), title, ...relativePath.split("/").reverse()]
  .map(text => text.replace(/(?<=[\p{Script=Han}])\s+(?=[\p{Script=Han}])/gu, ""));

/** The subject the paper's opening lines, title or path name, the first that names exactly one. */
export function questionSubjectFrom(opening: string, title: string, relativePath: string): string | null {
  for (const text of courseEvidence(opening, title, relativePath)) {
    const subject = questionSubjectOf(text);
    if (subject) return subject;
  }
  return null;
}

/** The stage (小学、初中、高中) of a grade set on the paper, or else the one its opening lines, title or path name. */
export function questionStageFrom(opening: string, title: string, grade: number | undefined, relativePath: string): string | undefined {
  let stage = QUESTION_GRADES.find(entry => entry.value === grade)?.stage;
  for (const text of courseEvidence(opening, title, relativePath)) {
    if (stage) break;
    const stages = new Set(questionPaperDetected(text, "").grades.map(value => QUESTION_GRADES.find(entry => entry.value === value)?.stage));
    if (/高中|高考|普通高等学校招生/.test(text)) stages.add("高中");
    if (/初中|中考/.test(text)) stages.add("初中");
    if (/小学/.test(text)) stages.add("小学");
    stages.delete(undefined);
    if (stages.size === 1) stage = [...stages][0];
  }
  return stage;
}

/** The stage a subject set on the paper names (初中数学, 高二数学), for a paper whose text names none. */
const subjectStage = (subject: string | null | undefined) => subject ? questionStageFrom("", "", undefined, subject) : undefined;

/**
 * The same from text already read: the lines before the first question, the title, a grade set on the paper and its
 * path. A subject set on the paper (`subject`, as 数学 or 高二数学) outweighs what the text names; the stage it names
 * counts where the text names none.
 */
export function questionCourseFrom(opening: string, title: string, grade: number | undefined, relativePath: string, subject?: string | null): PresetCourse | null {
  const stage = questionStageFrom(opening, title, grade, relativePath) ?? subjectStage(subject);
  const named = (subject ? questionSubjectOf(subject) : null) ?? questionSubjectFrom(opening, title, relativePath);
  if (!stage || !named) return null;
  return PRESET_COURSES.find(course => course.stage === stage && course.subject === questionStageSubject(named, stage)) ?? null;
}

/**
 * The course whose question types a paper offers: its preset course (初中物理), or, the stage unclear, its subject
 * alone (物理), which offers the types of every stage; null when the subject is unclear.
 */
export function questionTypeCourseFrom(opening: string, title: string, grade: number | undefined, relativePath: string, subject?: string | null): string | null {
  const course = questionCourseFrom(opening, title, grade, relativePath, subject);
  return course?.id ?? (subject ? questionSubjectOf(subject) : null) ?? questionSubjectFrom(opening, title, relativePath);
}

// 中考／高考 name an exam rather than a class, so as tags they stay ordinary tags.
const GRADE_TAGS = new Map(QUESTION_GRADES.flatMap(grade => [grade.label, ...grade.aliases.filter(alias => !alias.endsWith("考"))].map(name => [name, grade.value] as const)));

/** A tag that is nothing but a grade (初三、九年级、高一) or a year (2024、2024年) sets that question's grade or year. */
export function questionTagContext(tag: string): { year: number | null; grade: number | null } {
  const value = fullWidthToHalfWidth(tag).replace(/\s+/g, "");
  const year = /^((?:19|20)\d{2})年?$/.exec(value);
  return { year: year && Number(year[1]) >= 1990 ? Number(year[1]) : null, grade: GRADE_TAGS.get(value) ?? null };
}

export const isQuestionContextTag = (tag: string) => { const context = questionTagContext(tag); return context.year != null || context.grade != null; };

/**
 * A question kept in 收录题目 takes the year and grade its paper gave it as tags, since a collection document names
 * none (see {@link questionPaperDetected}); a year or grade it is tagged with already stays the only one.
 */
export function keptQuestionTags(tags: readonly string[], years: readonly number[], grades: readonly number[]): string[] {
  const context = tags.map(questionTagContext);
  return [...new Set([...tags,
    ...(context.some(each => each.year != null) ? [] : years.map(year => `${year}年`)),
    ...(context.some(each => each.grade != null) ? [] : grades.flatMap(grade => QUESTION_GRADES.find(each => each.value === grade)?.label ?? []))])];
}

/** `assetHashes` gives each picture's sha256 by asset id, so the same picture in another paper is known as such; `assetAspects` its height over width where the document does not say. */
export function extractQuestionBankEntries(document: ChalkLeeDocument, file: { path: string; relativePath: string; documentTitle: string; assetHashes?: ReadonlyMap<string, string>; assetAspects?: ReadonlyMap<string, number> }): QuestionBankEntry[] {
  const entries: QuestionBankEntry[] = [];
  const nodes = document.content.content as JsonNode[];
  const look = cyrb53(JSON.stringify(document.appearance) ?? "");
  const bankSources = new Map((document.provenance?.sources ?? []).filter(source => source.type === "chalklee" && source.relativePath).map(source => [source.id, source.relativePath!]));
  const copies = new Map<string, { relativePath: string; questionId: string }>();
  for (const anchor of document.provenance?.anchors ?? []) {
    const relativePath = bankSources.get(anchor.sourceId);
    if (relativePath && anchor.locator.kind === "chalklee" && anchor.locator.nodeId) copies.set(anchor.nodeId, { relativePath, questionId: anchor.locator.nodeId });
  }
  const paper = questionPaperContext(document, file.relativePath);
  const note = documentNote(document.metadata?.note);
  const paperCitation = questionPaperCitationOf(document, file.relativePath);
  const figuresIn = (node: JsonNode | undefined, figures: string[] = []): string[] => {
    if (!node) return figures;
    if (node.type === "image" || node.type === "imageInline") {
      const assetId = String(node.attrs?.assetId ?? "");
      const sha256 = file.assetHashes?.get(assetId);
      figures.push(sha256 ? `sha256:${sha256}` : `asset:${assetId}`);
    } else if (node.type === "graphic") figures.push(`svg:${cyrb53(String(node.attrs?.svg ?? "").replace(/\s+/g, " ").trim())}`);
    for (const child of node.content ?? []) figuresIn(child, figures);
    return figures;
  };
  let section = "";
  // Section headings by level; a question takes its type from the nearest one that names one.
  const headings: string[] = [];
  const course = questionPaperTypeCourse(document, file.relativePath);
  let ordinal = 0;
  // Numbers as the paper prints them (shared/document/numbering.ts).
  const { places, frames } = chalkLeeQuestionNumbers(nodes, document.appearance);
  const placeOf = (node: JsonNode) => places.get(String(node.attrs?.id ?? "")) ?? 0;
  const visit = (nodes: JsonNode[]) => {
    for (const node of nodes) {
      if (node.type === "heading") {
        section = tidy(nodeText(node));
        const level = Math.max(1, Math.min(6, Number(node.attrs?.level) || 1));
        headings.length = level;
        headings[level - 1] = section;
        continue;
      }
      if (node.type !== "question" && node.type !== "questionGroup") { if (node.content) visit(node.content); continue; }
      ordinal++;
      const group = node.type === "questionGroup";
      const subs = group ? (region(node, "subQuestionList")?.content ?? []).filter(child => child.type === "question" || child.type === "questionGroup") : [];
      const stem = tidy(nodeText(region(node, group ? "questionMaterial" : "questionStem")));
      const subQuestions = subs.map(sub => {
        const options = optionsOf(sub).map(option => `${option.label}. ${option.text}`).join("　");
        return { number: questionNumber(sub.attrs, placeOf(sub)), text: tidy([nodeText(region(sub, "questionStem")), options].filter(Boolean).join(" ")) };
      });
      // A group whose subquestions take the paper's numbers is known by them, as 33–36.
      const subNumbers = subQuestions.map(sub => sub.number).filter(Boolean);
      const number = group && chalkLeeGroupContinuesNumbers(node)
        ? subNumbers.length ? `${subNumbers[0]}${subNumbers.length > 1 ? `–${subNumbers[subNumbers.length - 1]}` : ""}` : ""
        : frames.get(String(node.attrs?.id ?? ""))?.name ?? questionNumber(node.attrs, placeOf(node));
      const solutions = (type: string) => tidy([nodeText(region(node, type)), ...subs.map((sub, index) => {
        const text = tidy(nodeText(region(sub, type)));
        const number = subQuestions[index].number || String(index + 1);
        return text ? `${/^[(（].*[)）]$/.test(number) ? number : `${number})`} ${text}` : "";
      })].filter(Boolean).join("\n"));
      const attrs = node.attrs ?? {};
      const typed = { ...questionShapeOf(node), typeName: attrs.typeName }, nearest = headings.filter(Boolean).reverse();
      const role = questionRoleOf(typed, nearest, course);
      const difficulty = isChalkLeeDifficulty(attrs.difficulty) ? attrs.difficulty : null;
      const tags: string[] = Array.isArray(attrs.tags) ? attrs.tags.filter((tag: unknown): tag is string => typeof tag === "string" && tag.length > 0) : [];
      const context = questionContextOf(tags, attrs.citation, paper);
      const ownNote = questionNote(attrs.note);
      const citation = questionCitation(attrs.citation) ?? paperCitation;
      entries.push({
        path: file.path,
        relativePath: file.relativePath,
        documentTitle: file.documentTitle,
        ...(note ? { documentNote: note } : {}),
        ...(ownNote ? { note: ownNote } : {}),
        ...(citation ? { citation } : {}),
        questionId: String(attrs.id ?? ""),
        number,
        section,
        type: questionTypeOf(typed, nearest, course),
        typeGiven: typeof attrs.typeName === "string" && attrs.typeName.trim() !== "" || nearest.some(heading => questionTypeFromHeading(heading, course) !== null),
        writing: role === "writing",
        group,
        stem,
        options: optionsOf(node),
        subQuestions,
        subQuestionCount: subQuestions.length,
        answer: solutions("questionAnswer"),
        analysis: solutions("questionAnalysis"),
        solutionState: questionNodeSolutionState(node, role),
        imageCount: countNodes(node, ["image", "imageInline"]),
        score: typeof attrs.score === "number" && Number.isFinite(attrs.score) ? attrs.score : null,
        difficulty,
        tags,
        years: context.years,
        grades: context.grades,
        autoContext: context.auto,
        contentHash: questionContentHash(node),
        // A card prints the citation the question takes out of its paper.
        renderHash: cyrb53(`${look}${citation ?? ""}${JSON.stringify(node)}`),
        paper: estimateQuestionPaperSize(node, document.appearance, file.assetAspects),
        copiedFrom: copies.get(String(attrs.id ?? "")) ?? null,
        figures: [region(node, group ? "questionMaterial" : "questionStem"), region(node, "optionGroup"), ...subs.flatMap(sub => [region(sub, "questionStem"), region(sub, "optionGroup")])]
          .flatMap(part => figuresIn(part)),
        order: ordinal
      });
    }
  };
  visit(nodes);
  return entries;
}

/* ---------- index and search ---------- */

export interface IndexedQuestion extends QuestionBankEntry {
  /** Large papers can keep display text packed while scoring their normalized search columns directly. */
  duplicateBucket?: number;
  /** Shared only when every facet, folder and solution flag is identical. */
  readonly facetIdentity?: object;
  readEntry?(): QuestionBankEntry;
  scoreTokens?(tokens: string[]): number;
  key: string;
  /** Distinct tags other than year and grade tags, in their original order. */
  topics: string[];
  search: { stem: string; options: string; subQuestions: string; solution: string; meta: string };
  /** What copies of one question share: `text` is the letters outside formulas, `values` the digits and formulas in order. */
  core: { text: string; values: string };
  /** Shared by copies of the same question in different documents. */
  duplicateGroup: string;
}

export const questionBankKey = (path: string, questionId: string) => `${path}\u0000${questionId}`;

export function indexQuestionBankEntry(entry: QuestionBankEntry): IndexedQuestion {
  const key = questionBankKey(entry.path, entry.questionId);
  const tags = entry.tags.length > 1 ? new Set(entry.tags) : entry.tags;
  const topics: string[] = [];
  for (const tag of tags) if (!isQuestionContextTag(tag)) topics.push(tag);
  return {
    ...entry,
    key,
    topics,
    duplicateGroup: key,
    core: questionCore(entry),
    search: {
      stem: normalizeQuestionText(entry.stem),
      options: normalizeQuestionText(entry.options.map(option => option.text).join(" ")),
      subQuestions: normalizeQuestionText(entry.subQuestions.map(sub => sub.text).join(" ")),
      solution: normalizeQuestionText(`${entry.answer} ${entry.analysis}`),
      meta: normalizeQuestionText([
        entry.section, entry.documentTitle, entry.relativePath, entry.documentNote ?? "", entry.note ?? "", entry.citation ?? "", entry.tags.join(" "), entry.years.join(" "),
        ...entry.grades.flatMap(grade => { const info = QUESTION_GRADES.find(item => item.value === grade); return info ? [info.label, ...info.aliases] : []; })
      ].join(" "))
    }
  };
}

/** Share repeated read-only index fields within one paper. Bound the lookup tables so a paper
 * full of distinct wording or measurements does not build a second index of its unique values. */
export function createDocumentQuestionIndexer() {
  function shared<T>(keyOf: (value: T) => string) {
    const values = new Map<string, T>();
    return (value: T) => {
      const key = keyOf(value);
      const known = values.get(key);
      if (known !== undefined) return known;
      if (values.size < 512) values.set(key, value);
      return value;
    };
  }
  const labels = shared<string[]>(JSON.stringify), numbers = shared<number[]>(JSON.stringify);
  const contexts = shared<QuestionContext>(JSON.stringify), sizes = shared<QuestionPaperSize>(JSON.stringify);
  const solutions = shared<QuestionSolutionState>(JSON.stringify);
  const strings = shared<string>(value => value);
  const emptyOptions: QuestionBankOption[] = [], emptySubs: QuestionBankSubQuestion[] = [];
  return (entry: QuestionBankEntry) => {
    const question = indexQuestionBankEntry(entry);
    question.tags = labels(question.tags);
    question.topics = labels(question.topics);
    question.figures = labels(question.figures);
    question.years = numbers(question.years);
    question.grades = numbers(question.grades);
    if (question.autoContext) question.autoContext = contexts(question.autoContext);
    if (question.solutionState) question.solutionState = solutions(question.solutionState);
    question.paper = sizes(question.paper);
    if (!question.options.length) question.options = emptyOptions;
    if (!question.subQuestions.length) question.subQuestions = emptySubs;
    question.search.meta = strings(question.search.meta);
    question.core.text = strings(question.core.text);
    return question;
  };
}

/**
 * Letters outside formulas, apart from the digits and canonical formulas: a recognition
 * slip in the wording can be tolerated, a changed number or formula makes another question.
 */
function questionCore(question: QuestionBankEntry): IndexedQuestion["core"] {
  const source = [question.stem, ...question.options.map(option => option.text), ...question.subQuestions.map(sub => sub.text)].join("\n");
  let text = "";
  const values: string[] = [];
  for (const segment of source.split(/(\$[^$]*\$)/)) {
    if (segment.length > 1 && segment.startsWith("$") && segment.endsWith("$")) {
      const latex = normalizeQuestionLatex(fullWidthToHalfWidth(segment.slice(1, -1)));
      if (latex) values.push(latex);
      continue;
    }
    const plain = fullWidthToHalfWidth(segment).toLowerCase().replace(/图象/g, "图像");
    text += plain.replace(/[^\p{L}]+/gu, "");
    values.push(...plain.match(/\p{N}+/gu) ?? []);
  }
  return { text, values: values.join(" ") };
}

const coreSize = (core: IndexedQuestion["core"]) => core.text.length + core.values.replace(/ /g, "").length;

function bigrams(text: string) {
  const result = new Set<string>();
  for (let index = 0; index < text.length - 1; index++) result.add(text.slice(index, index + 2));
  return result;
}

function similarity(left: Set<string>, right: Set<string>) {
  let shared = 0;
  for (const value of left) if (right.has(value)) shared++;
  return shared / (left.size + right.size - shared || 1);
}

const DUPLICATE_SIMILARITY = 0.85;
const DUPLICATE_BUCKET_LIMIT = 200;
/** Words that make another question when only one copy has them, as in 正确 and 不正确. */
const MEANING_WORDS = [
  "不", "非", "否", "无", "没", "未", "勿", "错", "正确", "最大", "最小", "最多", "最少", "最高", "最低",
  "增大", "减小", "增加", "减少", "升高", "降低", "上升", "下降", "大于", "小于", "高于", "低于", "多于", "少于",
  "以上", "以下", "之前", "之后", "左", "右", "甲", "乙", "丙", "丁", "not", "except", "never", "true", "false", "incorrect"
];
const occurrences = (text: string, word: string) => text.split(word).length - 1;
const sameMeaningWords = (left: string, right: string) => MEANING_WORDS.every(word => occurrences(left, word) === occurrences(right, word));
const coreKey = (core: IndexedQuestion["core"]) => coreSize(core) < 8 ? null : `${core.values}\u0000${core.text}`;

/** The questions just before and after each one in its document. */
type QuestionSurrounding = { previous: string | null; next: string | null };
export function questionSurroundings(questions: readonly IndexedQuestion[]) {
  const surroundings = new Map<string, QuestionSurrounding>();
  const latest = new Map<string, IndexedQuestion>();
  for (const question of [...questions].sort((left, right) => left.order - right.order)) {
    const before = latest.get(question.path);
    surroundings.set(question.key, { previous: before ? coreKey(before.core) : null, next: null });
    if (before) surroundings.get(before.key)!.next = coreKey(question.core);
    latest.set(question.path, question);
  }
  return surroundings;
}

/**
 * Whether two different figure ids show one figure, e.g. the same drawing cropped from two
 * printings of a paper. Identical ids always count as the same figure.
 */
export type SameFigure = (left: string, right: string) => boolean;

/** Every possible duplicate edge requires the same numbers/formulas and
 * figure count, including an explicit copy inserted from the library. */
export const questionDuplicatePartition = (question: IndexedQuestion) => question.figures.length
  ? `${question.core.values}\u0000${question.figures.length}` : question.core.values;

/** A compact first pass. Candidates still compare the full partition and question content. */
export function questionDuplicateBucket(question: IndexedQuestion) {
  return question.duplicateBucket ?? numericHash(questionDuplicatePartition(question));
}

/** A visual match must share a candidate key. Exact byte matches always have
 * their own key. Unread figures may be queued only in a text-matched bucket. */
export type FigureCandidates = { keys(figure: string): readonly string[]; consider(figure: string): void };

/**
 * Group copies of one question across documents. Copies inside the same document stay
 * separate. Digits and formulas must agree exactly, and so must the figures, one for one.
 * The wording may differ by recognition slips only between two versions of one document,
 * shown by a matching question just before or after, and never in a word that changes the
 * meaning. Copies inserted from the question bank get no such allowance: their wording came
 * over unchanged, so a teacher's edit there makes a question of its own.
 */
export function assignDuplicateGroups(questions: IndexedQuestion[], sameFigure: SameFigure = () => false,
  surroundingOf?: (question: IndexedQuestion) => QuestionSurrounding | undefined, figureCandidates?: FigureCandidates): void {
  const parent = new Map<string, string>();
  const find = (key: string): string => {
    let root = key;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(key, root);
    return root;
  };
  const union = (left: IndexedQuestion, right: IndexedQuestion) => {
    const a = find(left.key), b = find(right.key);
    if (a !== b) parent.set(b, a);
  };
  const separate = (a: IndexedQuestion, b: IndexedQuestion) => a.path === b.path || a.group !== b.group || find(a.key) === find(b.key);
  const sameCore = (a: IndexedQuestion, b: IndexedQuestion) => a.core.text === b.core.text && a.core.values === b.core.values;
  // Checked last, after the wording matches, so only real candidates have their figures compared.
  const sameFigures = (a: IndexedQuestion, b: IndexedQuestion) => a.figures.length === b.figures.length
    && a.figures.every((figure, index) => figure === b.figures[index] || sameFigure(figure, b.figures[index]));
  for (const question of questions) parent.set(question.key, question.key);
  const distinctKeys = parent.size === questions.length;
  // An unchanged bank copy joins its original even when the question is too short to match on content.
  const located = new Map(questions.map(question => [`${question.relativePath}\u0000${question.questionId}`, question]));
  for (const question of questions) {
    const original = question.copiedFrom && located.get(`${question.copiedFrom.relativePath}\u0000${question.copiedFrom.questionId}`);
    if (original && !separate(original, question) && sameCore(original, question) && sameFigures(original, question)) union(original, question);
  }
  const buckets = new Map<string, IndexedQuestion[]>();
  for (const question of questions) {
    const { text, values } = question.core;
    if (coreSize(question.core) < 8) continue;
    const shared = `${values}\u0000${question.figures.length}\u0000`;
    for (const bucket of [`=${shared}${text}`, `<${shared}${text.slice(0, 16)}`, `>${shared}${text.slice(-16)}`]) {
      const members = buckets.get(bucket) ?? [];
      members.push(question);
      buckets.set(bucket, members);
    }
  }
  const shapes = new Map<string, Set<string>>();
  const shape = (question: IndexedQuestion) => {
    let value = shapes.get(question.key);
    if (!value) { value = bigrams(question.core.text); shapes.set(question.key, value); }
    return value;
  };
  const joinExactWithoutFigures = (members: IndexedQuestion[]) => {
    for (const group of [false, true]) {
      const first = members.find(question => question.group === group);
      if (!first) continue;
      const other = members.findIndex(question => question.group === group && question.path !== first.path);
      if (other === -1) continue;
      // The first question joins every other paper. The earliest of those
      // connects the remaining questions from the first paper. Keep the same
      // left-to-right union order as the pairwise comparisons.
      for (const question of members) {
        if (question.group === group && question.path !== first.path) union(first, question);
      }
      for (let index = members.indexOf(first) + 1; index < members.length; index++) {
        const question = members[index];
        if (question.group !== group || question.path !== first.path) continue;
        if (index < other) union(question, members[other]);
        else union(members[other], question);
      }
    }
  };
  const joinExactFigures = (members: IndexedQuestion[], candidates: FigureCandidates) => {
    for (const group of [false, true]) {
      const signatures = new Map<string, IndexedQuestion[]>();
      let firstPath: string | undefined, crossPaper = false;
      for (const question of members) {
        if (question.group !== group) continue;
        if (firstPath === undefined) firstPath = question.path;
        else if (question.path !== firstPath) crossPaper = true;
        const key = JSON.stringify(question.figures);
        const copies = signatures.get(key);
        if (copies) copies.push(question); else signatures.set(key, [question]);
      }
      if (!crossPaper) continue;
      const distinct = [...signatures.values()];
      for (const copies of distinct) if (copies.length > 1) joinExactWithoutFigures(copies);
      if (distinct.length < 2) continue;
      // Use the most discriminating figure position. Any duplicate must match
      // at every position, so this cannot exclude a valid visual match.
      const positions = Array.from({ length: distinct[0][0].figures.length }, (_, index) => new Set(distinct.map(copies => copies[0].figures[index])).size);
      const position = positions.indexOf(Math.max(...positions));
      for (const copies of distinct) copies[0].figures.forEach((figure, index) => {
        if (positions[index] > 1) candidates.consider(figure);
      });
      const buckets = new Map<string, number[]>();
      distinct.forEach((copies, index) => {
        const first = copies[0], figure = first.figures[position];
        const keys = [`bytes:${figure}`, ...candidates.keys(figure)];
        const neighbours = new Set<number>();
        for (const key of keys) for (const other of buckets.get(key) ?? []) neighbours.add(other);
        for (const other of neighbours) {
          const previous = distinct[other];
          if (!sameFigures(first, previous[0])) continue;
          // Exact signatures already join within themselves across different
          // documents. One cross-document edge connects those components;
          // same-document repetitions also each need a cross-document edge.
          const a = first.path !== previous[0].path ? first : copies.find(copy => copy.path !== previous[0].path);
          const b = a ? previous[0] : previous.find(copy => copy.path !== first.path);
          if (!b) continue;
          const left = a ?? first;
          for (const copy of copies) if (copy.path !== b.path) union(copy, b);
          for (const copy of previous) if (copy.path !== left.path) union(left, copy);
        }
        for (const key of keys) {
          const bucket = buckets.get(key);
          if (bucket) bucket.push(index); else buckets.set(key, [index]);
        }
      });
    }
  };
  let surroundings: ReturnType<typeof questionSurroundings> | undefined;
  const sameDocumentVersion = (a: IndexedQuestion, b: IndexedQuestion) => {
    const own = surroundingOf ?? (question => (surroundings ??= questionSurroundings(questions)).get(question.key));
    const left = own(a), right = own(b);
    return Boolean(left && right && ((left.previous && left.previous === right.previous) || (left.next && left.next === right.next)));
  };
  const onlySlips = (a: IndexedQuestion, b: IndexedQuestion) => !a.copiedFrom && !b.copiedFrom
    && similarity(shape(a), shape(b)) >= DUPLICATE_SIMILARITY
    && sameDocumentVersion(a, b) && sameMeaningWords(a.core.text, b.core.text);
  for (const [bucket, members] of buckets) {
    if (members.length < 2) continue;
    const exact = bucket.startsWith("=");
    if (!exact && members.length > DUPLICATE_BUCKET_LIMIT) continue;
    if (exact && distinctKeys && !members[0].figures.length) {
      joinExactWithoutFigures(members);
      continue;
    }
    if (exact && distinctKeys && figureCandidates && members[0].figures.length) {
      joinExactFigures(members, figureCandidates);
      continue;
    }
    for (let left = 0; left < members.length; left++) {
      for (let right = left + 1; right < members.length; right++) {
        const a = members[left], b = members[right];
        if (separate(a, b)) continue;
        if ((exact || onlySlips(a, b)) && sameFigures(a, b)) union(a, b);
      }
    }
  }
  for (const question of questions) question.duplicateGroup = find(question.key);
}

export const questionSearchWeights = { stem: 5, options: 3, subQuestions: 3, meta: 2, solution: 1 } as const;

function score(question: IndexedQuestion, tokens: string[]): number {
  if (question.scoreTokens) return question.scoreTokens(tokens);
  let total = 0;
  for (const token of tokens) {
    const value = (question.search.stem.includes(token) ? questionSearchWeights.stem : 0)
      + (question.search.options.includes(token) ? questionSearchWeights.options : 0)
      + (question.search.subQuestions.includes(token) ? questionSearchWeights.subQuestions : 0)
      + (question.search.meta.includes(token) ? questionSearchWeights.meta : 0)
      + (question.search.solution.includes(token) ? questionSearchWeights.solution : 0);
    if (!value) return 0;
    total += value;
  }
  return total;
}

const unitSetCache = new WeakMap<string[][], Set<string>[]>();
function tagUnitSets(units: string[][]) {
  let sets = unitSetCache.get(units);
  if (!sets) { sets = units.map(unit => new Set(unit)); unitSetCache.set(units, sets); }
  return sets;
}

function matchesTags(group: GroupedQuestion, filters: QuestionBankFilters) {
  if (filters.tags?.length && !filters.tags.every(tag => group.tags.includes(tag))) return false;
  if (filters.untagged && group.topics.length) return false;
  if (!filters.tagUnits?.length) return true;
  const met = (unit: Set<string>) => group.topics.some(tag => unit.has(tag));
  const units = tagUnitSets(filters.tagUnits);
  return filters.tagMatch === "all" ? units.every(met) : units.some(met);
}

export function createTagTreeCounter(tree: QuestionTagTree) {
  type GroupCounter = { entry: QuestionBankCount; lastQuestion: number };
  const counters = new Map<string, GroupCounter>();
  const holders = new Map<string, GroupCounter[]>();
  const visit = (group: QuestionTagGroup, ancestors: GroupCounter[]) => {
    let counter = counters.get(group.id);
    if (!counter) {
      counter = { entry: { value: group.id, count: 0 }, lastQuestion: 0 };
      counters.set(group.id, counter);
    }
    const chain = [...ancestors, counter];
    for (const child of group.children) {
      if (typeof child === "string") holders.set(child, chain);
      else visit(child, chain);
    }
  };
  tree.groups.forEach(group => visit(group, []));
  const tags = new Map<string, number>(), groups: QuestionBankCount[] = [];
  let all = 0, untagged = 0;
  return {
    add(topics: readonly string[], weight = 1) {
      all += weight;
      if (!topics.length) untagged += weight;
      for (const tag of topics) {
        tags.set(tag, (tags.get(tag) ?? 0) + weight);
        const chain = holders.get(tag);
        if (!chain) continue;
        // Several tags on this question may count towards the same ancestor.
        for (const group of chain) {
          if (group.lastQuestion === all) continue;
          group.lastQuestion = all;
          if (group.entry.count === 0) groups.push(group.entry);
          group.entry.count += weight;
        }
      }
    },
    counts(usedTags: readonly string[]): QuestionBankTagTreeCounts {
      return { all, untagged, tags: [...tags].map(([value, count]) => ({ value, count })), groups, used: [...usedTags].sort(collator.compare) };
    }
  };
}

const copyLocation = (question: IndexedQuestion): QuestionBankCopy => ({
  path: question.path, relativePath: question.relativePath, documentTitle: question.documentTitle, questionId: question.questionId, number: question.number, contentHash: question.contentHash,
  section: question.section, copied: Boolean(question.copiedFrom)
});

/** The persisted fields of a single indexed record. Index storage treats these values as read-only. */
export function storedQuestionBankEntry(question: IndexedQuestion): QuestionBankEntry {
  if (question.readEntry) return question.readEntry();
  const { key: _key, topics: _topics, search: _search, duplicateGroup: _group, core: _core, ...entry } = question;
  return entry;
}

export function publicQuestionBankEntry(question: IndexedQuestion): QuestionBankEntry {
  const entry = storedQuestionBankEntry(question);
  return { ...entry, tags: [...entry.tags], figures: [...entry.figures], years: [...entry.years], grades: [...entry.grades],
    options: entry.options.map(option => ({ ...option })), subQuestions: entry.subQuestions.map(sub => ({ ...sub })), paper: { ...entry.paper },
    copiedFrom: entry.copiedFrom && { ...entry.copiedFrom },
    ...(entry.autoContext ? { autoContext: { years: [...entry.autoContext.years], grades: [...entry.autoContext.grades] } } : {}),
    ...(entry.solutionState ? { solutionState: { ...entry.solutionState } } : {}) };
}

const collator = new Intl.Collator("zh-CN", { numeric: true });

/** One library question: its saved copies and what they say about it together. */
interface QuestionGroup {
  /** Most complete first: answers and analysis, then originals before bank copies, then the earliest exam. */
  copies: IndexedQuestion[];
  /** Every copy's tags, so a tag added in any paper finds the question. */
  tags: string[];
  topics: string[];
  /** Exams the question came from: originals only, unless every copy came from the bank. */
  years: number[];
  grades: number[];
  /** What `years` and `grades` would be without year or grade tags, taken the same way. */
  autoContext: QuestionContext;
  /** The first difficulty set, in the order of `copies`. */
  difficulty: QuestionDifficulty | null;
}

const solutionCount = (question: IndexedQuestion) => {
  if (question.writing) return (question.answer ? 1 : 0) + (question.analysis ? 1 : 0);
  const state = questionSolutionStateOf(question);
  return (state.missingAnswer ? 0 : 1) + (state.missingAnalysis ? 0 : 1);
};
const earliestYear = (question: IndexedQuestion) => question.years.length ? Math.min(...question.years) : Number.MAX_SAFE_INTEGER;
const preferCopy = (left: IndexedQuestion, right: IndexedQuestion) => solutionCount(right) - solutionCount(left)
  || Number(questionSolutionStateOf(left).ai) - Number(questionSolutionStateOf(right).ai)
  || Number(Boolean(left.copiedFrom)) - Number(Boolean(right.copiedFrom))
  || earliestYear(left) - earliestYear(right)
  || collator.compare(left.relativePath, right.relativePath)
  || left.order - right.order;

type GroupedQuestion = IndexedQuestion | QuestionGroup;
const copiesOf = (group: GroupedQuestion) => "copies" in group ? group.copies : [group];

// Grouping and facets live for one published revision of the index.
const groupCache = new WeakMap<readonly IndexedQuestion[], { groups: readonly GroupedQuestion[]; byKey?: Map<string, GroupedQuestion> }>();
const groupCandidates = new WeakMap<readonly IndexedQuestion[], WeakSet<IndexedQuestion>>();
/** The workspace index calls this before extending a partial scan in place. */
export function invalidateQuestionGroups(questions: readonly IndexedQuestion[]) {
  groupCache.delete(questions);
  groupCandidates.delete(questions);
  universeCache.delete(questions);
}

/** The index has checked that keys are unique within each paper. Only rows
 * sharing a comparison bucket can belong to a group with another row. */
export function rememberQuestionCandidates(questions: readonly IndexedQuestion[], candidates?: WeakSet<IndexedQuestion>) {
  if (candidates) groupCandidates.set(questions, candidates);
  else groupCache.set(questions, { groups: questions });
}

function questionGroups(questions: readonly IndexedQuestion[]) {
  let cached = groupCache.get(questions);
  if (!cached) {
    const candidates = groupCandidates.get(questions);
    const first = new Map<string, number>();
    const duplicates = new Map<number, IndexedQuestion[]>();
    // A bucket collision need not mean two copies. Keep the original list
    // until a second copy actually changes the order.
    let ordered: IndexedQuestion[] | undefined;
    let count = 0;
    for (const question of questions) {
      // Accessing duplicateGroup on a packed singleton constructs its full
      // path key. Keep its place in the results without allocating that key.
      if (!candidates || candidates.has(question)) {
        const key = question.duplicateGroup;
        const at = first.get(key);
        if (at !== undefined) {
          ordered ??= questions.slice();
          const copies = duplicates.get(at);
          if (copies) copies.push(question);
          else duplicates.set(at, [ordered[at], question]);
          continue;
        }
        first.set(key, count);
      }
      if (ordered) ordered[count] = question;
      count++;
    }
    if (!ordered) {
      cached = { groups: questions };
      groupCache.set(questions, cached);
      return cached;
    }
    ordered.length = count;
    const groups: GroupedQuestion[] = ordered;
    for (const [at, copies] of duplicates) {
      copies.sort(preferCopy);
      const originals = copies.filter(copy => !copy.copiedFrom);
      const sources = originals.length ? originals : copies;
      groups[at] = {
        copies,
        tags: [...new Set(copies.flatMap(copy => copy.tags))],
        topics: [...new Set(copies.flatMap(copy => copy.topics))],
        years: [...new Set(sources.flatMap(copy => copy.years))].sort((left, right) => right - left),
        grades: [...new Set(sources.flatMap(copy => copy.grades))].sort((left, right) => left - right),
        autoContext: {
          years: [...new Set(sources.flatMap(copy => copy.autoContext?.years ?? copy.years))].sort((left, right) => right - left),
          grades: [...new Set(sources.flatMap(copy => copy.autoContext?.grades ?? copy.grades))].sort((left, right) => left - right)
        },
        difficulty: copies.find(copy => copy.difficulty)?.difficulty ?? null
      };
    }
    cached = { groups };
    groupCache.set(questions, cached);
  }
  return cached;
}

/** The copy a card shows, carrying what the whole group says about the question. */
function shownCopy(group: GroupedQuestion, copy: IndexedQuestion): QuestionBankEntry {
  const entry = publicQuestionBankEntry(copy);
  if ("copies" in group) {
    entry.tags = [...new Set([...copy.tags, ...group.tags])];
    entry.years = group.years;
    entry.grades = group.grades;
    entry.autoContext = group.autoContext;
    entry.difficulty ??= group.difficulty;
  }
  return entry;
}

/** Every saved copy the library shows as one question with this one, this one first. */
export function questionCopies(questions: readonly IndexedQuestion[], path: string, questionId: string): IndexedQuestion[] {
  const key = questionBankKey(path, questionId);
  const index = questionGroups(questions);
  const candidates = groupCandidates.get(questions);
  if (!index.byKey) {
    index.byKey = new Map();
    for (const group of index.groups) {
      if ("copies" in group) for (const copy of group.copies) index.byKey.set(copy.key, group);
      else if (!candidates || candidates.has(group)) index.byKey.set(group.key, group);
    }
  }
  const group = index.byKey.get(key);
  if (!group && candidates) {
    // During a rebuild the caller may not have a per-document lookup.
    const own = questions.find(q => q.path === path && q.questionId === questionId);
    return own ? [own] : [];
  }
  if (!group) return [];
  return [...copiesOf(group)].sort((left, right) => Number(right.key === key) - Number(left.key === key));
}

/**
 * What a library edit does to one copy. The edited copy takes `set`; every other copy drops
 * `removeTags` and, when it has a different difficulty, takes `difficulty`, worked out against
 * what that copy holds when it is written.
 */
export type QuestionCopyEdit = { path: string; questionId: string } & ({ set: QuestionAttributePatch } | { removeTags: string[]; difficulty?: QuestionDifficulty | null });

/**
 * A library edit to one question across its copies (the first is the one edited), so the
 * question reads as set. Score and note belong to each paper and stay with the edited copy.
 */
export function questionCopyEdits(copies: ReadonlyArray<Pick<QuestionBankEntry, "path" | "questionId" | "tags">>, patch: QuestionAttributePatch): QuestionCopyEdit[] {
  const [edited, ...others] = copies;
  if (!edited) return [];
  const edits: QuestionCopyEdit[] = [{ path: edited.path, questionId: edited.questionId, set: patch }];
  // The tags shown were every copy's together; those taken off go from every copy.
  const removeTags = patch.tags === undefined ? [] : [...new Set(copies.flatMap(copy => copy.tags))].filter(tag => !(patch.tags ?? []).includes(tag));
  if (!removeTags.length && patch.difficulty === undefined) return edits;
  for (const copy of others) edits.push({ path: copy.path, questionId: copy.questionId, removeTags, ...(patch.difficulty !== undefined ? { difficulty: patch.difficulty } : {}) });
  return edits;
}

/** The library attributes a question holds; an absent one is null. */
export interface QuestionAttributeValues { tags: string[] | null; difficulty: QuestionDifficulty | null; score: number | null; note: string | null; category: ChalkLeeQuestionCategory | null }

export function questionAttributeValues(attrs: Record<string, unknown> | undefined): QuestionAttributeValues {
  const tags = Array.isArray(attrs?.tags) ? attrs.tags.filter((tag): tag is string => typeof tag === "string" && tag.length > 0) : [];
  const difficulty = attrs?.difficulty, category = attrs?.category;
  return {
    tags: tags.length ? tags : null,
    difficulty: isChalkLeeDifficulty(difficulty) ? difficulty : null,
    score: typeof attrs?.score === "number" && Number.isFinite(attrs.score) ? attrs.score : null,
    note: questionNote(attrs?.note),
    category: CHALKLEE_QUESTION_CATEGORIES.find(item => item.id === category)?.id ?? null
  };
}

/** What an edit changes on a copy holding `current`; empty when nothing would change. */
export function questionCopyPatch(edit: QuestionCopyEdit, current: QuestionAttributeValues): QuestionAttributePatch {
  if ("set" in edit) return edit.set;
  const patch: QuestionAttributePatch = {};
  const tags = current.tags ?? [];
  const kept = tags.filter(tag => !edit.removeTags.includes(tag));
  if (kept.length !== tags.length) patch.tags = kept.length ? kept : null;
  if (edit.difficulty !== undefined && current.difficulty != null && current.difficulty !== edit.difficulty) patch.difficulty = edit.difficulty;
  return patch;
}

/** The values `patch` names, as `values` holds them. */
export function questionAttributesOf(values: QuestionAttributeValues, patch: QuestionAttributePatch): QuestionAttributePatch {
  return Object.fromEntries((Object.keys(patch) as Array<keyof QuestionAttributePatch>).map(key => [key, values[key]]));
}

/** One copy's attributes before and after a library edit, so the edit can be put back. A manual number the edit
 * cleared so the category could name the question is kept with it, to be written back with the attributes. */
export interface QuestionAttributeChange { path: string; questionId: string; before: QuestionAttributePatch; after: QuestionAttributePatch; beforeNumber?: { mode: "fixed"; label: string } }

/** A library edit saved: the papers it changed, an undo when it changed more than one, and papers a failure left out. */
export interface QuestionAttributeSaveResult { papers: number; undoId: string | null; failed: string[]; error: string | null }
/** Papers put back, and the ones changed again since, which keep their newer state. */
export interface QuestionAttributeUndoResult { restored: number; kept: string[] }

/** One question's attributes in a batch edit the library sends in a single call. */
export interface QuestionBatchAttributeUpdate { path: string; questionId: string; attrs: QuestionAttributePatch }
/** A question a batch edit could not write. */
export interface QuestionBatchAttributeFailure { path: string; questionId: string }
/**
 * A batch save: questions changed and already as asked, papers written once each, questions left out, and one undo
 * for everything changed. The library refreshes once when it returns.
 */
export interface QuestionBatchAttributeSaveResult { changed: number; papers: number; unchanged: number; failed: QuestionBatchAttributeFailure[]; undoId: string | null; error: string | null }

export const questionPaperName = (filePath: string) => filePath.split(/[\\/]/).pop()!.replace(/\.chalklee$/i, "");

/**
 * Saves a library edit paper by paper, the edited copy first; `write` returns what it
 * changed, or null when the copy already read as asked. When a later paper fails, the
 * papers already saved stay saved and the failure names the ones left out.
 */
export async function saveQuestionCopies(
  copies: Parameters<typeof questionCopyEdits>[0],
  patch: QuestionAttributePatch,
  write: (edit: QuestionCopyEdit) => Promise<QuestionAttributeChange | null>
): Promise<{ changes: QuestionAttributeChange[]; failed: string[]; error: string | null }> {
  const edits = questionCopyEdits(copies, patch);
  const changes: QuestionAttributeChange[] = [];
  for (const [index, edit] of edits.entries()) {
    try {
      const change = await write(edit);
      if (change) changes.push(change);
    } catch (error) {
      if (!index) throw error;
      return { changes, failed: edits.slice(index).map(other => questionPaperName(other.path)), error: error instanceof Error ? error.message : String(error) };
    }
  }
  return { changes, failed: [], error: null };
}

// Facet values depend only on the indexed questions, which change only when the index is rebuilt.
const universeCache = new WeakMap<readonly IndexedQuestion[], {
  documentRanks: Map<string, number>;
  years: number[]; grades: Set<number>; types: Set<QuestionBankType>; tags: string[]; folders: string[]; rated: boolean; showSolutions: boolean;
  /** Whether some question has no difficulty, some a type given and some none. */
  unrated: boolean; typed: boolean; untyped: boolean;
}>();
/**
 * Questions count once per duplicate group; a group is recent only when every copy sits in a recent document.
 * Questions taken out of the library do not count.
 */
export function summarizeQuestionBank(questions: readonly IndexedQuestion[], recentPaths: ReadonlySet<string>, removed?: (question: IndexedQuestion) => boolean) {
  let count = 0, recentQuestions = 0;
  for (const group of questionGroups(questions).groups) {
    if ("copies" in group) {
      if (removed && group.copies.some(removed)) continue;
      if (group.copies.every(copy => recentPaths.has(copy.path))) recentQuestions++;
    } else {
      if (removed?.(group)) continue;
      if (recentPaths.has(group.path)) recentQuestions++;
    }
    count++;
  }
  return { questions: count, recentQuestions, tags: facetUniverse(questions).tags.length };
}

function facetUniverse(questions: readonly IndexedQuestion[]) {
  let universe = universeCache.get(questions);
  if (!universe) {
    const years = new Set<number>(), grades = new Set<number>(), types = new Set<QuestionBankType>(), tags = new Map<string, number>(), folders = new Set<string>();
    const documents = new Set<string>();
    let rated = false, unrated = false, typed = false, untyped = false, showSolutions = false;
    for (const question of questions) {
      rated ||= question.difficulty != null;
      unrated ||= question.difficulty == null;
      if (question.typeGiven) typed = true; else untyped = true;
      const state = questionSolutionStateOf(question);
      showSolutions ||= state.missingAnswer || state.missingAnalysis || state.ai;
      question.years.forEach(year => years.add(year));
      question.grades.forEach(grade => grades.add(grade));
      types.add(question.type);
      for (const tag of question.topics) tags.set(tag, (tags.get(tag) ?? 0) + 1);
      if (!documents.has(question.relativePath)) {
        documents.add(question.relativePath);
        for (const folder of questionFolderPaths(question.relativePath)) folders.add(folder);
      }
    }
    // A broad search compares whole papers many times. Keep the collator's order, including ties,
    // once per path and index revision instead of comparing file names for every matching question.
    const documentRanks = new Map<string, number>();
    let previousPath: string | undefined, rank = 0;
    for (const path of [...documents].sort(collator.compare)) {
      if (previousPath !== undefined && collator.compare(previousPath, path) !== 0) rank++;
      documentRanks.set(path, rank);
      previousPath = path;
    }
    universe = {
      documentRanks, years: [...years], grades, types, rated, unrated, typed, untyped, showSolutions,
      // Most used tags first; the filter panel shows the top ones and finds the rest by name.
      tags: [...tags].sort((left, right) => right[1] - left[1] || collator.compare(left[0], right[0])).slice(0, 2000).map(([tag]) => tag),
      folders: [...folders].sort(compareFolderPaths)
    };
    universeCache.set(questions, universe);
  }
  return universe;
}

// All result pages use the same ranking. Keep only the largest page the API can return.
const MAX_SEARCH_RESULTS = 500;

function rankedQuestionMatches<T>(compare: (left: T, right: T) => number) {
  const heap: T[] = [];
  const siftDown = (index: number) => {
    const value = heap[index];
    let child = index * 2 + 1;
    while (child < heap.length) {
      const right = child + 1;
      if (right < heap.length && compare(heap[child], heap[right]) < 0) child = right;
      if (compare(value, heap[child]) >= 0) break;
      heap[index] = heap[child];
      index = child;
      child = index * 2 + 1;
    }
    heap[index] = value;
  };
  return {
    // Return the candidate outside the retained heap so the caller can reuse it.
    add(value: T): T | undefined {
      if (heap.length < MAX_SEARCH_RESULTS) {
        heap.push(value);
        if (heap.length === MAX_SEARCH_RESULTS) {
          for (let index = Math.floor(heap.length / 2) - 1; index >= 0; index--) siftDown(index);
        }
        return;
      }
      if (compare(value, heap[0]) >= 0) return value;
      const previous = heap[0];
      heap[0] = value;
      siftDown(0);
      return previous;
    },
    finish: () => heap.sort(compare)
  };
}

/** Place of a difficulty when sorting easiest first (`direction` 1) or hardest first (-1); questions without one come last. */
const difficultyRank = (difficulty: QuestionDifficulty | null, direction: 1 | -1) => difficulty ? CHALKLEE_DIFFICULTIES.indexOf(difficulty) * direction : Infinity;

export function searchQuestionBank(
  questions: readonly IndexedQuestion[],
  request: QuestionBankSearchRequest,
  context: { root: string; revision: number; status: QuestionBankIndexStatus; documentOrder?: (path: string) => number; documentModifiedAt?: (path: string) => number; tagTree?: QuestionTagTree; removed?: (question: IndexedQuestion) => boolean }
): QuestionBankSearchResponse {
  const prepared = prepareQuestionBankSearch(questions, request, context);
  return { revision: context.revision, ...prepared.page(request.limit), status: context.status };
}

export interface PreparedQuestionBankSearch {
  total: number;
  page(limit?: number): Pick<QuestionBankSearchResponse, "tokens" | "total" | "items" | "facets">;
}

export function prepareQuestionBankSearch(
  questions: readonly IndexedQuestion[],
  request: QuestionBankSearchRequest,
  /** `removed`: whether the teacher took this copy out of the library, which takes the whole question out. */
  context: { documentOrder?: (path: string) => number; documentModifiedAt?: (path: string) => number; tagTree?: QuestionTagTree; removed?: (question: IndexedQuestion) => boolean }
): PreparedQuestionBankSearch {
  const tokens = normalizeQuestionQuery(request.query);
  const hasTokens = tokens.length > 0;
  const documentModifiedAt = context.documentModifiedAt ?? (() => 0);
  // One result per question. Its card shows the most complete copy the search finds, so a
  // paper's name brings up that paper's copy and otherwise the choice stays the same.
  type Match = { copy: IndexedQuestion; difficulty: QuestionDifficulty | null; newestYear: number; latestModifiedAt: number; score: number; group: GroupedQuestion; index: number };
  const universe = facetUniverse(questions);
  const comparePaths = (left: Match, right: Match) => universe.documentRanks.get(left.copy.relativePath)! - universe.documentRanks.get(right.copy.relativePath)!;
  const documentOrder = context.documentOrder ?? (() => 0);
  const sort = request.sort ?? "default";
  const compareDocument = (left: Match, right: Match) => comparePaths(left, right)
    || left.copy.order - right.copy.order
    || left.index - right.index;
  const compareDefault = (left: Match, right: Match) => right.score - left.score
    || right.newestYear - left.newestYear
    || documentOrder(left.copy.path) - documentOrder(right.copy.path)
    || compareDocument(left, right);
  const compare = sort === "recent"
    ? (left: Match, right: Match) => right.latestModifiedAt - left.latestModifiedAt
      || comparePaths(left, right)
      || left.copy.order - right.copy.order
      || right.score - left.score
      || left.index - right.index
    : sort === "year-desc"
      ? (left: Match, right: Match) => right.newestYear - left.newestYear || compareDefault(left, right)
      : sort === "difficulty-asc"
        ? (left: Match, right: Match) => difficultyRank(left.difficulty, 1) - difficultyRank(right.difficulty, 1) || compareDefault(left, right)
        : sort === "difficulty-desc"
          ? (left: Match, right: Match) => difficultyRank(left.difficulty, -1) - difficultyRank(right.difficulty, -1) || compareDefault(left, right)
          : sort === "document"
            ? compareDocument
            : compareDefault;
  const ranked = rankedQuestionMatches(compare);
  let total = 0;
  const tagTreeCounter = context.tagTree ? createTagTreeCounter(context.tagTree) : null;
  const yearCounts = new Map<number, number>(), gradeCounts = new Map<number, number>();
  const typeCounts = new Map<QuestionBankType, number>(), difficultyCounts = new Map<QuestionDifficulty | null, number>();
  const solutionCounts = new Map<QuestionSolutionFilter, number>();
  const tagCounts = new Map<string, number>(), folderCounts = new Map<string, number>();
  const foldersByDocument = new Map<string, string[]>();
  const foldersOf = (relativePath: string) => {
    let paths = foldersByDocument.get(relativePath);
    if (!paths) { paths = questionFolderPaths(relativePath); foldersByDocument.set(relativePath, paths); }
    return paths;
  };
  const requestedFolders = request.folders?.length ? request.folders : null;
  const inRequestedFolders = (relativePath: string) => requestedFolders!.some(folder => matchesFolderPrefix(relativePath, folder));
  let removedCount = 0;
  const removedOf = context.removed;
  let facetWeight = 1;
  const count = <T>(counts: Map<T, number>, value: T) => counts.set(value, (counts.get(value) ?? 0) + facetWeight);
  const countEach = <T>(counts: Map<T, number>, values: readonly T[]) => {
    if (values.length === 1) count(counts, values[0]);
    else if (values.length > 1) for (const value of new Set(values)) count(counts, value);
  };
  let candidate: Match | undefined;
  function addMatch(copy: IndexedQuestion, difficulty: QuestionDifficulty | null, newestYear: number, latestModifiedAt: number,
    score: number, group: GroupedQuestion) {
    if (candidate) {
      candidate.copy = copy;
      candidate.difficulty = difficulty;
      candidate.newestYear = newestYear;
      candidate.latestModifiedAt = latestModifiedAt;
      candidate.score = score;
      candidate.group = group;
      candidate.index = total;
    } else {
      candidate = { copy, difficulty, newestYear, latestModifiedAt, score, group, index: total };
    }
    total++;
    candidate = ranked.add(candidate);
  }
  const groups = questionGroups(questions).groups;
  const unrestricted = !request.year && !request.grade && !request.type && !request.difficulty && !request.solution
    && !request.tags?.length && !request.tagUnits?.length && !request.untagged && !request.removed && !request.document && !requestedFolders;
  for (let position = 0; position < groups.length; position++) {
    const group = groups[position];
    const identity = unrestricted && !("copies" in group) && group.solutionState && group.facetIdentity;
    facetWeight = 1;
    if (identity && !("copies" in group)) {
      // Score and rank every individual hit. Consecutive questions from the same
      // paper with identical attributes contribute the same facets in one batch.
      facetWeight = 0;
      let copy = group;
      while (true) {
        const value = hasTokens ? score(copy, tokens) : 1;
        if (value > 0) {
          if (removedOf?.(copy)) removedCount++;
          else {
            facetWeight++;
            addMatch(copy, copy.difficulty, copy.years[0] ?? 0, sort === "recent" ? documentModifiedAt(copy.path) : 0, value, copy);
          }
        }
        const next = groups[position + 1];
        if (!next || "copies" in next || next.facetIdentity !== identity) break;
        position++;
        copy = next;
      }
      if (!facetWeight) continue;
    }
    const copies = copiesOf(group);
    // One document's questions show the copy in that document, found by words in any copy.
    const documentCopy = request.document ? copies.find(copy => copy.relativePath === request.document) : undefined;
    if (request.document && !documentCopy) continue;
    let best = 0, folderBest = 0;
    let copyToShow: IndexedQuestion | null = null, aiCopy: IndexedQuestion | null = null;
    let folderCopyToShow: IndexedQuestion | null = null, folderAiCopy: IndexedQuestion | null = null;
    const matchedCopies = copies.length === 1 ? copies : [];
    for (let index = 0; index < copies.length; index++) {
      const copy = copies[index];
      const value = !identity && hasTokens ? score(copy, tokens) : 1;
      if (value > 0) {
        if (copies.length > 1) matchedCopies.push(copy);
        if (!copyToShow) copyToShow = copy;
        const isAi = questionSolutionStateOf(copy).ai;
        if (!aiCopy && isAi) aiCopy = copy;
        if (requestedFolders && inRequestedFolders(copy.relativePath)) {
          if (!folderCopyToShow) folderCopyToShow = copy;
          if (!folderAiCopy && isAi) folderAiCopy = copy;
          folderBest = Math.max(folderBest, value);
        }
      }
      best = Math.max(best, value);
    }
    if (!copyToShow) continue;
    const folderMatches = !requestedFolders
      || (documentCopy
        ? inRequestedFolders(documentCopy.relativePath)
        : Boolean(request.solution === "ai" && aiCopy ? folderAiCopy : folderCopyToShow));
    const shownBase = documentCopy ?? (requestedFolders && folderCopyToShow ? folderCopyToShow : copyToShow);
    const shownAi = documentCopy ? aiCopy : (requestedFolders ? folderAiCopy : aiCopy);
    const shownScore = requestedFolders && folderBest > 0 ? folderBest : best;
    const groupRemoved = !identity && Boolean(removedOf && copies.some(removedOf));
    if (request.removed && !groupRemoved) continue;
    // When filtering by unchecked AI answers, surface any copy carrying `origin: "ai"` so none is hidden behind a complete original copy.
    const activeCopy = request.solution === "ai" && (shownAi ?? aiCopy) ? (shownAi ?? aiCopy)! : shownBase;
    const { type } = activeCopy, difficulty = activeCopy.difficulty ?? group.difficulty;
    const solutionState = questionSolutionStateOf(shownBase);
    const yearMatches = !request.year || group.years.includes(request.year);
    const gradeMatches = !request.grade || group.grades.includes(request.grade);
    const typeMatches = !request.type || (request.type === QUESTION_FILTER_UNSET ? !activeCopy.typeGiven : type === request.type);
    const difficultyMatches = !request.difficulty || (request.difficulty === QUESTION_FILTER_UNSET ? difficulty == null : difficulty === request.difficulty);
    const solutionMatches = !request.solution
      || (request.solution === "ai" ? Boolean(aiCopy) : matchesQuestionSolutionFilter(solutionState, request.solution));
    const misses = Number(!yearMatches) + Number(!gradeMatches) + Number(!typeMatches) + Number(!difficultyMatches) + Number(!solutionMatches) + Number(!folderMatches);
    if (groupRemoved && !misses) removedCount++;
    // A question taken out of the library shows only where they are listed, and then nothing else does.
    if (groupRemoved !== Boolean(request.removed)) continue;
    // Each facet ignores its own filter. Two misses rule out every facet.
    if (misses > 1) continue;
    if (tagTreeCounter && !misses) {
      // Keep the shown copy's tags first, including in the order of the facet counts.
      tagTreeCounter.add(activeCopy === copies[0] ? group.topics : [...new Set([...activeCopy.topics, ...group.topics])], facetWeight);
    }
    if (!matchesTags(group, request)) continue;
    if (!misses || !yearMatches) countEach(yearCounts, group.years);
    if (!misses || !gradeMatches) countEach(gradeCounts, group.grades);
    if (!misses || !typeMatches) { count(typeCounts, type); if (!activeCopy.typeGiven) count(typeCounts, QUESTION_FILTER_UNSET); }
    if (!misses || !difficultyMatches) count(difficultyCounts, difficulty);
    if (!misses || !solutionMatches) {
      if (solutionState.complete) count(solutionCounts, "complete");
      if (solutionState.missingAnswer) count(solutionCounts, "missing-answer");
      if (solutionState.missingAnalysis) count(solutionCounts, "missing-analysis");
      if (shownAi) count(solutionCounts, "ai");
    }
    if (!misses || !folderMatches) {
      const folderCopies = documentCopy ? [documentCopy]
        : request.solution === "ai" ? matchedCopies.filter(copy => questionSolutionStateOf(copy).ai)
        : matchedCopies;
      if (folderCopies.length === 1) {
        for (const folder of foldersOf(folderCopies[0].relativePath)) count(folderCounts, folder);
      } else {
        const seenFolders = new Set<string>();
        for (const copy of folderCopies) for (const folder of foldersOf(copy.relativePath)) seenFolders.add(folder);
        for (const folder of seenFolders) count(folderCounts, folder);
      }
    }
    // Tags combine: each count is what adding that tag to the chosen ones would show.
    if (!misses) {
      countEach(tagCounts, group.tags);
      if (identity) continue;
      let latestModifiedAt = 0;
      if (sort === "recent") {
        latestModifiedAt = documentModifiedAt(copies[0].path);
        for (let index = 1; index < copies.length; index++) latestModifiedAt = Math.max(latestModifiedAt, documentModifiedAt(copies[index].path));
      }
      addMatch(activeCopy, difficulty, group.years[0] ?? 0, latestModifiedAt, shownScore, group);
    }
  }
  // Every value the workspace has stays listed, so the filter panel does not reflow as choices narrow;
  // values with nothing to show under the current search come back with a zero count.
  const years = [...new Set([...universe.years, ...(request.year ? [request.year] : [])])].sort((left, right) => right - left)
    .map(value => ({ value, count: yearCounts.get(value) ?? 0 }));
  const grades = QUESTION_GRADES.filter(grade => universe.grades.has(grade.value) || grade.value === request.grade)
    .map(grade => ({ value: grade.value, count: gradeCounts.get(grade.value) ?? 0 }));
  // 未标 stays out where it would list what 全部 does, or nothing.
  const unset = (shown: boolean) => shown ? [QUESTION_FILTER_UNSET] as const : [];
  const types = [
    ...unset(universe.typed && universe.untyped || request.type === QUESTION_FILTER_UNSET),
    ...[...new Set([...universe.types, ...(request.type && request.type !== QUESTION_FILTER_UNSET ? [request.type] : [])])].sort(compareQuestionTypes)
  ].map(value => ({ value, count: typeCounts.get(value) ?? 0 }));
  const difficulties = [...unset(universe.rated && universe.unrated || request.difficulty === QUESTION_FILTER_UNSET), ...CHALKLEE_DIFFICULTIES]
    .map(value => ({ value, count: difficultyCounts.get(value === QUESTION_FILTER_UNSET ? null : value) ?? 0 }));
  const solutions = QUESTION_SOLUTION_FILTERS.map(({ value }) => ({ value, count: solutionCounts.get(value) ?? 0 }));
  const tags = [...new Set([...universe.tags, ...(request.tags ?? [])])]
    .map(value => ({ value, count: tagCounts.get(value) ?? 0 }));
  const folders = [...new Set([...universe.folders, ...(requestedFolders ?? [])])].sort(compareFolderPaths)
    .map(value => ({ value, count: folderCounts.get(value) ?? 0 }));

  const facets = {
    years, grades, types, difficulties, solutions, showSolutions: universe.showSolutions || Boolean(request.solution), tags, folders, rated: universe.rated,
    ...(tagTreeCounter ? { tagTree: tagTreeCounter.counts(universe.tags) } : {}),
    ...(removedOf ? { removed: removedCount } : {})
  };
  const best = ranked.finish();
  const items: QuestionBankResult[] = [];
  return {
    total,
    page(limit) {
      const size = Math.min(total, Math.trunc(Math.max(1, Math.min(MAX_SEARCH_RESULTS, limit ?? 200))));
      if (size > items.length) {
        for (let index = items.length; index < size; index++) {
          const { copy, group } = best[index];
          items.push({
            ...shownCopy(group, copy),
            duplicates: "copies" in group ? group.copies.filter(other => other.key !== copy.key).map(copyLocation) : []
          });
        }
      }
      return { tokens, total, items: items.slice(0, size), facets };
    }
  };
}

export function joinWorkspacePath(root: string, relativePath: string) {
  const separator = root.includes("\\") && !root.includes("/") ? "\\" : "/";
  return relativePath ? `${root.replace(/[\\/]+$/, "")}${separator}${relativePath.split("/").join(separator)}` : root;
}
