import type { EditorState } from "@tiptap/pm/state";
import type { Transaction } from "@tiptap/pm/state";
import {
  CHALKLEE_QUESTION_CATEGORIES, CHALKLEE_QUESTION_REGIONS, chalkLeeCategoryNumbering, chalkLeeCategoryNumberingWith, chalkLeeParagraphLook,
  chalkLeeQuestionStyleKey, chalkLeeStyleKeyFor, type ChalkLeeCategoryNumberLook, type ChalkLeeCategoryNumbering, type ChalkLeeParagraphLook,
  type ChalkLeeQuestionCategory, type ChalkLeeStyleTable
} from "@chalklee/format";
import type { ChalkLeeEditorLayout } from "./layoutAppearance";

/** What a style's own entry sets; `null` takes the field off again, so the style follows what it is based on. */
export type ChalkLeeStylePatch = { [K in keyof ChalkLeeParagraphLook]?: ChalkLeeParagraphLook[K] | null };

/** The name the panel shows for a key, and the name a style saved under it carries. */
export function chalkLeeStyleKeyLabel(key: string): string {
  const heading = /^h([1-6])$/.exec(key);
  if (heading) return `标题 ${heading[1]}`;
  const question = /^q\.([a-z]+)(?:\.([a-z]+))?$/.exec(key);
  if (question) {
    const category = CHALKLEE_QUESTION_CATEGORIES.find(item => item.id === question[1])?.name;
    const region = CHALKLEE_QUESTION_REGIONS.find(item => item.id === (question[2] ?? ""))?.name ?? question[2];
    if (category) return `${category}·${region}`;
  }
  return ({ body: "正文", "q.stem": "题干", "q.option": "选项", "q.answer": "答案", "q.analysis": "解析" } as Record<string, string>)[key]
    ?? (/^role\.(.+)$/.exec(key)?.[1] ?? key);
}

/** The keys the panel offers, in the order it lists them; the document's own `role` keys follow. */
export const CHALKLEE_PANEL_STYLE_KEYS = ["h1", "h2", "h3", "h4", "h5", "h6", "body"] as const;

/** A question card: what a 例题, a 练习 or a 作业 looks like, part by part. */
export const CHALKLEE_QUESTION_CARDS: ReadonlyArray<{ id: string; name: string; keys: ReadonlyArray<{ key: string; name: string }> }> =
  CHALKLEE_QUESTION_CATEGORIES.map(category => ({
    id: category.id,
    name: category.name,
    keys: CHALKLEE_QUESTION_REGIONS.map(region => ({ key: chalkLeeQuestionStyleKey(category.id, region.id), name: region.name }))
  }));

/** The look a key shows now: what its style sets, over whatever it is based on. */
export function chalkLeeStyleLookIn(state: EditorState, key: string): ChalkLeeParagraphLook {
  const layout = state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null;
  return chalkLeeParagraphLook(layout?.styles, key);
}

/** Whether the document writes a style of its own for the key, rather than showing the template's. */
export function chalkLeeStyleIsOwn(state: EditorState, key: string): boolean {
  const layout = state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null;
  return Boolean(layout?.styles?.paragraphs?.[key]);
}

/** The `role` keys the document's paragraphs use, so a style can be written for each without typing a name. */
export function chalkLeeRoleKeys(doc: { descendants(callback: (node: { type: { name: string }; attrs: Record<string, unknown> }) => void): void }): string[] {
  const keys = new Set<string>();
  doc.descendants(node => {
    const key = chalkLeeStyleKeyFor({ type: node.type.name, attrs: node.attrs });
    if (key?.startsWith("role.")) keys.add(key);
  });
  return [...keys].sort((left, right) => left.localeCompare(right, "zh-CN"));
}

/** How many paragraph types the document sets for itself, as the “样式” row counts them. */
export function chalkLeeOwnStyleCount(layout: ChalkLeeEditorLayout | null | undefined): number {
  return Object.keys(layout?.styles?.paragraphs ?? {}).length;
}

const inRange = (value: unknown, low: number, high: number) => typeof value === "number" && Number.isFinite(value) && value >= low && value <= high;

/**
 * Whether a patch may be written: every value in the range the style sheet allows, so a half-typed number never
 * reaches the file. A field set to `null` takes it off and is always allowed.
 */
export function chalkLeeStylePatchProblem(patch: ChalkLeeStylePatch): string | null {
  const limits: Partial<Record<keyof ChalkLeeParagraphLook, [number, number]>> = {
    fontSizePt: [5, 72], lineHeight: [.8, 4], spaceBeforePt: [0, 144], spaceAfterPt: [0, 144],
    firstLineIndentPt: [-144, 144], indentLeftPt: [0, 144], indentRightPt: [0, 144], borderRadiusPt: [0, 144]
  };
  for (const [field, [low, high]] of Object.entries(limits) as Array<[keyof ChalkLeeParagraphLook, [number, number]]>) {
    const value = patch[field];
    if (value == null) continue;
    if (!inRange(value, low, high)) return `${chalkLeeStyleFieldLabel(field)}须在 ${low} 至 ${high} 之间`;
  }
  if (patch.border && !inRange(patch.border.widthPt, 0, 144)) return "边框粗细须在 0 至 144 之间";
  for (const value of Object.values(patch.paddingPt ?? {})) if (!inRange(value, 0, 144)) return "内边距须在 0 至 144 之间";
  return null;
}

/** The field names the panel and its messages use. */
export function chalkLeeStyleFieldLabel(field: keyof ChalkLeeParagraphLook): string {
  return ({
    fontFamilies: "字体", fontSizePt: "字号", fontWeight: "字重", italic: "斜体", underline: "下划线", color: "字色",
    textAlign: "对齐", lineHeight: "行距", spaceBeforePt: "段前", spaceAfterPt: "段后", firstLineIndentPt: "首行缩进",
    indentLeftPt: "左缩进", indentRightPt: "右缩进", background: "底色", border: "边框", borderRadiusPt: "圆角",
    paddingPt: "内边距", pageBreakBefore: "段前分页", keepWithNext: "与下段同页", css: "自定义 CSS"
  } as Record<keyof ChalkLeeParagraphLook, string>)[field];
}

/** The table with one key's look written, or with the key taken out when nothing is left to say. */
export function chalkLeeStyleTableWith(table: ChalkLeeStyleTable | undefined, key: string, patch: ChalkLeeStylePatch): ChalkLeeStyleTable | undefined {
  const current = table ?? { version: 1, paragraphs: {} };
  const own = current.paragraphs[key];
  const look: Record<string, unknown> = { ...(own?.look ?? {}) };
  for (const [field, value] of Object.entries(patch)) {
    if (value === null) delete look[field];
    else if (value !== undefined) look[field] = value;
  }
  const paragraphs = { ...current.paragraphs };
  // A style based on another still says something with no fields of its own: it is that style, under its own name.
  if (Object.keys(look).length || own?.basedOn) paragraphs[key] = { id: key, name: own?.name ?? chalkLeeStyleKeyLabel(key), ...(own?.basedOn ? { basedOn: own.basedOn } : {}), look };
  else delete paragraphs[key];
  return Object.keys(paragraphs).length || Object.keys(current.lists ?? {}).length ? { ...current, paragraphs } : undefined;
}

/**
 * A style edit is a document step, so it shares undo, autosave and the template's changes with the rest. The document
 * draws every paragraph of that key from the style sheet, so one edit changes them all at once.
 */
export function chalkLeeStyleTransaction(state: EditorState, key: string, patch: ChalkLeeStylePatch): Transaction | null {
  const current = state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null;
  if (!current || chalkLeeStylePatchProblem(patch)) return null;
  const styles = chalkLeeStyleTableWith(current.styles, key, patch);
  if (JSON.stringify(styles ?? null) === JSON.stringify(current.styles ?? null)) return null;
  const { styles: _styles, ...rest } = current;
  return state.tr.setDocAttribute("runtimeLayout", styles ? { ...rest, styles } : rest);
}

/** Takes a style off the document, so its paragraphs show the template's look again. */
export function chalkLeeStyleResetTransaction(state: EditorState, key: string): Transaction | null {
  const current = state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null;
  if (!current?.styles?.paragraphs?.[key]) return null;
  const paragraphs = { ...current.styles.paragraphs };
  delete paragraphs[key];
  const styles: ChalkLeeStyleTable | undefined = Object.keys(paragraphs).length || Object.keys(current.styles.lists ?? {}).length
    ? { ...current.styles, paragraphs } : undefined;
  const { styles: _styles, ...rest } = current;
  return state.tr.setDocAttribute("runtimeLayout", styles ? { ...rest, styles } : rest);
}

/** 一类题的编号要改什么；`null` 取回默认的写法。 */
export type ChalkLeeCategoryNumberPatch = { [K in keyof ChalkLeeCategoryNumbering]?: ChalkLeeCategoryNumbering[K] | null };

/** 一类题现在怎么编号：样式表说的，没说到的照默认（例1、练习1、作业1）。 */
export function chalkLeeCategoryNumberIn(state: EditorState, category: string): ChalkLeeCategoryNumberLook | null {
  const layout = state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null;
  return chalkLeeCategoryNumbering(layout?.styles, category);
}

/**
 * 改一类题的编号写法，同样是一步可撤销的改动：前缀、写法、括号与两种颜色都写进样式表，全文档这一类的题一起变。
 */
export function chalkLeeCategoryNumberTransaction(state: EditorState, category: string, patch: ChalkLeeCategoryNumberPatch): Transaction | null {
  const current = state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null;
  if (!current) return null;
  const styles = chalkLeeCategoryNumberingWith(current.styles, category as ChalkLeeQuestionCategory, patch);
  if (JSON.stringify(styles ?? null) === JSON.stringify(current.styles ?? null)) return null;
  const { styles: _styles, ...rest } = current;
  return state.tr.setDocAttribute("runtimeLayout", styles ? { ...rest, styles } : rest);
}
