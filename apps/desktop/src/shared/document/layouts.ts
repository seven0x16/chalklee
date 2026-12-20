export { chalkLeeHeadingNumberer, chineseNumber } from "@chalklee/format";
import { CHALKLEE_STANDARD_APPEARANCE, chalkLeeLegacyFrameBoxStyle, sameChalkLeeValue, type ChalkLeeAppearance, type ChalkLeeBoxStyle, type ChalkLeeDesign, type ChalkLeeDocument, type ChalkLeeHeaderFooter, type ChalkLeeHeadingNumbering, type ChalkLeePageAppearance, type ChalkLeePageDecoration, type ChalkLeeQuestionNumbering, type ChalkLeeRootNode, type ChalkLeeSpacing, type ChalkLeeStyleTable, type ChalkLeeTextAppearance } from "@chalklee/format";
import { chalkLeeStyleTableIsEmpty } from "@chalklee/format";
import { chalkLeeTakeStyles, type ChalkLeeStylesTaken } from "./styleApply";
import { chalkLeeFrameNumbering, chalkLeeFrameWithNumbering, chalkLeeStyleCopy, type ChalkLeeFrameNumbering } from "./numbering";
import { CHALKLEE_RESERVED_LAYOUT_NAMES } from "./builtinLayouts";
import { chalkLeeDocumentChineseFont, documentFontParts } from "./bodyFonts";

/** A plain frame that stays clear on a black-and-white printer, for documents without box styles. */
export const CHALKLEE_DEFAULT_BOX_STYLE: ChalkLeeBoxStyle = {
  border: { style: "solid", widthPt: .75, color: "#4b5563" },
  borderRadiusPt: 4,
  paddingPt: { top: 12, right: 14, bottom: 10, left: 14 },
  spaceBeforePt: 12,
  spaceAfterPt: 12,
  frame: { label: "", design: "line", labelPosition: "top-left", labelStyle: "plain", accentColor: "#374151" }
};

export function chalkLeeDocumentBoxStyle(appearance: Pick<ChalkLeeAppearance, "boxStyles" | "defaults">, styleRef: string | undefined): ChalkLeeBoxStyle {
  const styles = appearance.boxStyles ?? {};
  return (styleRef ? styles[styleRef] : undefined)
    ?? (appearance.defaults.boxStyleRef ? styles[appearance.defaults.boxStyleRef] : undefined)
    ?? CHALKLEE_DEFAULT_BOX_STYLE;
}

/**
 * A 模板: everything about how a document looks that can move to another document.
 * Content, and the year and grade stay with each document.
 */
export type ChalkLeeLayout = {
  name: string;
  design?: ChalkLeeDesign;
  /** The named paragraph styles the template gives every paragraph, and the list looks beside them. */
  styles?: ChalkLeeStyleTable;
  /**
   * The words a new document starts with: the template's own skeleton, such as its 一、知识梳理 head and the boxes it
   * always opens with. Only a document made from the template takes it; applying the template to one that has content
   * changes its look and never writes words into it.
   */
  content?: ChalkLeeRootNode;
  /** Paper settings the layout brings; settings it leaves out stay as the document has them. */
  page?: Partial<Pick<ChalkLeePageAppearance, "size" | "orientation" | "widthPt" | "heightPt" | "columnCount" | "columnGapPt" | "printBackground">> & { marginsPt?: Partial<ChalkLeeSpacing> };
  /**
   * The body text's fonts, size, line height and space after paragraphs, all together: no space after when absent,
   * and the computer's default fonts when it has none of its own. A layout without it leaves the document's, as the
   * built-in ones do.
   */
  body?: ChalkLeeLayoutBody;
  boxStyles?: Record<string, ChalkLeeBoxStyle>;
  boxStyleRef?: string;
  /** Per-box-style matching keywords (`styleRef -> keywords[]`); overrides built-in semantic keywords when present. */
  boxKeywords?: Record<string, string[]>;
  /** Absent: the plain page-count footer. `{}`: no header or footer. */
  headerFooter?: ChalkLeeHeaderFooter;
  headingNumbering?: ChalkLeeHeadingNumbering;
  /** Absent: the standard bold "1." question numbers. */
  questionNumbering?: ChalkLeeQuestionNumbering;
  /** Drawings on the page itself, such as name fields in the left margin. */
  pageDecorations?: ChalkLeePageDecoration[];
};

export type ChalkLeeLayoutBody = { fontFamilies?: string[]; fontSizePt: number; lineHeight: number; paragraphSpaceAfterPt?: number };

/** The document's body text as a layout keeps it: its fonts only when it chose its own. */
export function chalkLeeLayoutBodyOf(body: ChalkLeeTextAppearance): ChalkLeeLayoutBody {
  return {
    ...(sameChalkLeeValue(body.fontFamilies, CHALKLEE_STANDARD_APPEARANCE.body.fontFamilies) ? {} : { fontFamilies: [...body.fontFamilies] }),
    fontSizePt: body.fontSizePt, lineHeight: body.lineHeight, ...(body.paragraphSpaceAfterPt ? { paragraphSpaceAfterPt: body.paragraphSpaceAfterPt } : {})
  };
}

/**
 * The body text a document has once it takes `layout`. What the layout it is in, `previous`, set and is still so goes
 * back to the standard first, so a template looks the same whichever one was tried before (小学楷体三号, then 无).
 * Then the layout sets what it chose: its size, line height and paragraph spacing, and its fonts only when it chose
 * any; a template made on the computer's fonts leaves each document's own, as a template without body text does.
 * The Chinese and the Latin face each go their own way, as 正文 sets them: a template choosing 楷体 alone keeps the
 * document's Arial, and its 楷体 goes back when it is left even after the Latin face was changed.
 */
export function chalkLeeLayoutAppliedBody(body: ChalkLeeTextAppearance, layout: ChalkLeeLayout, previous?: ChalkLeeLayout): ChalkLeeTextAppearance {
  const standard = CHALKLEE_STANDARD_APPEARANCE.body;
  const spacing = (from: { fontSizePt: number; lineHeight: number; paragraphSpaceAfterPt?: number }) =>
    ({ fontSizePt: from.fontSizePt, lineHeight: from.lineHeight, paragraphSpaceAfterPt: from.paragraphSpaceAfterPt ?? 0 });
  const own = fontChoices(body.fontFamilies);
  let { latin, chinese } = own;
  let sizes = spacing(body);
  if (previous?.body) {
    const was = previous.body.fontFamilies ? fontChoices(previous.body.fontFamilies) : null;
    if (was?.latin && sameChalkLeeValue(latin, was.latin)) latin = null;
    if (was?.chinese && sameChalkLeeValue(chinese, was.chinese)) chinese = null;
    if (sameChalkLeeValue(sizes, spacing(previous.body))) sizes = spacing(standard);
  }
  if (layout.body) {
    const chosen = layout.body.fontFamilies ? fontChoices(layout.body.fontFamilies) : null;
    if (chosen?.latin) latin = chosen.latin;
    if (chosen?.chinese) chinese = chosen.chinese;
    sizes = spacing(layout.body);
  }
  const standardParts = documentFontParts(standard.fontFamilies);
  const fontFamilies = sameChalkLeeValue({ latin, chinese }, own) ? body.fontFamilies : [...latin ?? standardParts.latin, ...chinese ?? standardParts.chinese];
  const { paragraphSpaceAfterPt: _space, ...rest } = body;
  const next = { ...rest, fontFamilies: [...fontFamilies], fontSizePt: sizes.fontSizePt, lineHeight: sizes.lineHeight,
    ...(sizes.paragraphSpaceAfterPt ? { paragraphSpaceAfterPt: sizes.paragraphSpaceAfterPt } : {}) };
  return sameChalkLeeValue(next, body) ? body : next;
}

/** The faces a body chose for each script, `null` for one that follows this computer's default. */
function fontChoices(fontFamilies: readonly string[]): { latin: string[] | null; chinese: string[] | null } {
  const parts = documentFontParts(fontFamilies);
  return { latin: parts.latinFollows ? null : parts.latin, chinese: chalkLeeDocumentChineseFont(fontFamilies) === null ? null : parts.chinese };
}

/** Whether the body text is the application's, its fonts the computer's: then a layout made from the document leaves each document's own. */
export function chalkLeeStandardBody(body: ChalkLeeTextAppearance): boolean {
  return sameChalkLeeValue(chalkLeeLayoutBodyOf(body), chalkLeeLayoutBodyOf(CHALKLEE_STANDARD_APPEARANCE.body));
}

/**
 * A layout as saved before 2026-12-05 also framed questions (例题, 变式训练) with question styles; those are box styles
 * now, `question.example` becoming `box.example` unless the layout already has a box style by that name.
 */
export function chalkLeeLayoutFramesAsBoxes(layout: ChalkLeeLayout & { questionStyles?: Record<string, Record<string, unknown>> }): ChalkLeeLayout {
  const { questionStyles, ...current } = layout;
  if (!questionStyles) return layout;
  const boxStyles = { ...(current.boxStyles ?? {}) };
  for (const [ref, style] of Object.entries(questionStyles)) {
    const boxStyle = chalkLeeLegacyFrameBoxStyle(style);
    if (!boxStyle) continue;
    const base = `box.${ref.replace(/^question\./, "")}`;
    let target = base;
    for (let suffix = 2; boxStyles[target] && !sameChalkLeeValue(boxStyles[target], boxStyle); suffix++) target = `${base}.${suffix}`;
    boxStyles[target] = boxStyle;
  }
  return { ...current, ...(Object.keys(boxStyles).length ? { boxStyles } : {}) };
}

/**
 * The document's look as a layout. Its body text comes along once the document set its own, or always with
 * `keepBody`, for a layout that brought its own body text and keeps it even when set back to the standard one.
 */
export function chalkLeeLayoutFromDocument(document: ChalkLeeDocument, name: string, { keepBody = false, keepContent = false }: { keepBody?: boolean; keepContent?: boolean } = {}): ChalkLeeLayout {
  const { appearance } = document;
  const { background: _background, ...page } = appearance.page;
  return structuredClone({
    name,
    ...(appearance.design ? { design: { ...appearance.design, name } } : {}),
    ...(appearance.styles && !chalkLeeStyleTableIsEmpty(appearance.styles) ? { styles: appearance.styles } : {}),
    ...(keepContent ? { content: document.content } : {}),
    page,
    ...(keepBody || !chalkLeeStandardBody(appearance.body) ? { body: chalkLeeLayoutBodyOf(appearance.body) } : {}),
    ...(appearance.boxStyles && Object.keys(appearance.boxStyles).length ? { boxStyles: appearance.boxStyles } : {}),
    ...(appearance.defaults.boxStyleRef ? { boxStyleRef: appearance.defaults.boxStyleRef } : {}),
    ...(appearance.headerFooter ? { headerFooter: appearance.headerFooter } : {}),
    ...(appearance.headingNumbering ? { headingNumbering: appearance.headingNumbering } : {}),
    ...(appearance.questionNumbering ? { questionNumbering: appearance.questionNumbering } : {}),
    ...(appearance.pageDecorations?.length ? { pageDecorations: appearance.pageDecorations } : {})
  });
}

/** The name a document's look goes by, for document properties. */
export function chalkLeeLayoutName(document: ChalkLeeDocument): string | null {
  return document.appearance.design?.name?.trim() || null;
}

const trimmed = (value: string | undefined) => (value ?? "").trim();

/**
 * What a box or frame title is for, so 易错提醒 finds a layout's 注意 and 典例精讲 its 例题. Checked in this order;
 * a title that says none of these has no kind.
 */
export const CHALKLEE_BOX_KEYWORD_LIMIT = 20;
export const CHALKLEE_BOX_KEYWORD_MAX_LENGTH = 20;

/** Default keywords for the six built-in handout box roles, in priority order. */
export const CHALKLEE_BOX_ROLE_KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  note: ["注意", "易错", "易混", "警示", "提醒", "误区", "陷阱", "警告", "温馨", "提示"],
  goal: ["目标", "要求", "课标", "考纲", "考点", "重难点", "重点难点"],
  example: ["例"],
  practice: ["练", "训练", "检测", "巩固", "变式", "作业", "提升", "拓展"],
  method: ["方法", "技巧", "规律", "步骤", "总结", "小结", "归纳", "反思", "策略", "思路", "点拨", "解题"],
  knowledge: ["定义", "定理", "性质", "公式", "概念", "知识", "要点", "梳理", "回顾", "结论", "法则", "推论", "基础"]
};

const ROLE_ORDER: readonly string[] = Object.keys(CHALKLEE_BOX_ROLE_KEYWORDS);

const LABEL_KINDS: ReadonlyArray<[string, RegExp]> = [
  ["note", /注意|易错|易混|警示|提醒|误区|陷阱|警告|温馨|提示/],
  ["goal", /目标|要求|课标|考纲|考点|重难点|重点难点/],
  ["example", /例/],
  ["practice", /练|训练|检测|巩固|变式|作业|提升|拓展/],
  ["method", /方法|技巧|规律|步骤|总结|小结|归纳|反思|策略|思路|点拨|解题/],
  ["knowledge", /定义|定理|性质|公式|概念|知识|要点|梳理|回顾|结论|法则|推论|基础/]
];
export function chalkLeeLabelKind(label: string | undefined): string | null {
  const text = trimmed(label);
  return text ? LABEL_KINDS.find(([, pattern]) => pattern.test(text))?.[0] ?? null : null;
}

/** Cleans a keyword list: trims whitespace, drops empty items, deduplicates, and caps length and count. */
export function normalizeChalkLeeBoxKeywords(keywords: readonly string[] | undefined): string[] {
  if (!keywords?.length) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of keywords) {
    const word = raw.replace(/\s+/g, " ").trim();
    if (!word || Array.from(word).length > CHALKLEE_BOX_KEYWORD_MAX_LENGTH) continue;
    const key = word.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(word);
    if (result.length >= CHALKLEE_BOX_KEYWORD_LIMIT) break;
  }
  return result;
}

/** Default matching keywords for a template box role before the teacher customizes them. */
export function chalkLeeDefaultBoxKeywords(label: string | null | undefined, matchesSimilar = true): string[] {
  if (!matchesSimilar) return [];
  const kind = chalkLeeLabelKind(label ?? undefined);
  return kind ? [...CHALKLEE_BOX_ROLE_KEYWORDS[kind]] : [];
}

/** Effective matching keywords of a named style inside a template (custom list if set, else built-in default for first of kind). */
export function chalkLeeEffectiveBoxKeywords(
  styles: Record<string, { frame?: { label?: string } }>,
  ref: string,
  boxKeywords?: Readonly<Record<string, readonly string[]>>,
  defaultRef?: string
): string[] {
  if (ref === defaultRef) return [];
  if (boxKeywords && Object.prototype.hasOwnProperty.call(boxKeywords, ref)) {
    return normalizeChalkLeeBoxKeywords(boxKeywords[ref]);
  }
  const label = trimmed(styles[ref]?.frame?.label);
  const kind = chalkLeeLabelKind(label);
  if (!kind) return [];
  const first = Object.entries(styles).find(([key, style]) => key !== defaultRef && chalkLeeLabelKind(style.frame?.label) === kind);
  return first?.[0] === ref ? [...CHALKLEE_BOX_ROLE_KEYWORDS[kind]] : [];
}

/** Explains in one sentence which boxes in a document will take this template box style when applied. */
export function chalkLeeBoxMatchDescription(label: string | null | undefined, isDefault = false, keywords?: readonly string[]): string {
  if (isDefault) return "未单独设样式的盒子、无标题盒子以及新插入的盒子默认使用此样式";
  const text = trimmed(label ?? undefined);
  if (!text) return "未单独设样式的盒子、无标题盒子以及新插入的盒子默认使用此样式";
  const effective = keywords ?? chalkLeeDefaultBoxKeywords(text, true);
  if (effective.length) {
    const shown = effective.slice(0, 6).join("、");
    return `套用模板时，标题为“${text}”或含${shown}${effective.length > 6 ? "等" : ""}的盒子自动使用`;
  }
  return `套用模板时，标题为“${text}”的盒子自动使用`;
}

/** The style for a title: exact title match first, then longest matching keyword (breaking ties by built-in role order). */
function styleForLabel(
  styles: Record<string, { frame?: { label?: string } }>,
  label: string,
  boxKeywords?: Readonly<Record<string, readonly string[]>>,
  defaultRef?: string
): string | undefined {
  const text = trimmed(label);
  if (!text) return undefined;
  const entries = Object.entries(styles).filter(([ref]) => ref !== defaultRef);
  const same = entries.find(([, style]) => trimmed(style.frame?.label) === text);
  if (same) return same[0];
  const lower = text.toLocaleLowerCase();
  let best: { ref: string; custom: boolean; length: number; rank: number } | null = null;
  for (let index = 0; index < entries.length; index++) {
    const [ref, style] = entries[index];
    const title = trimmed(style.frame?.label);
    if (!title) continue;
    const custom = Boolean(boxKeywords && Object.prototype.hasOwnProperty.call(boxKeywords, ref));
    const keywords = chalkLeeEffectiveBoxKeywords(styles, ref, boxKeywords, defaultRef);
    const kind = chalkLeeLabelKind(title);
    const roleRank = kind ? ROLE_ORDER.indexOf(kind) : ROLE_ORDER.length + index;
    for (const word of keywords) {
      if (!lower.includes(word.toLocaleLowerCase())) continue;
      const length = Array.from(word).length;
      if (!best
        || (custom !== best.custom ? custom : length !== best.length ? length > best.length : roleRank < best.rank)) {
        best = { ref, custom, length, rank: roleRank };
      }
    }
  }
  return best?.ref;
}

/** The box style a layout gives a box with this title, as applying it would. */
export function chalkLeeLayoutBoxStyle(layout: Pick<ChalkLeeLayout, "boxStyles" | "boxStyleRef" | "boxKeywords">, label: string): ChalkLeeBoxStyle {
  const styles = layout.boxStyles ?? {};
  const ref = styleForLabel(styles, label, layout.boxKeywords, layout.boxStyleRef) ?? layout.boxStyleRef;
  return (ref ? styles[ref] : undefined) ?? CHALKLEE_DEFAULT_BOX_STYLE;
}

const HAND_NUMBER = /^\s*(?:[一二三四五六七八九十百]+\s*[、.．]|[（(]\s*[一二三四五六七八九十]+\s*[)）]|\d+(?:\.\d+)*\s*[、.．\s]|第\s*[一二三四五六七八九十百\d]+\s*[章节讲课单元部分篇])/;

/** A number written by hand that automatic numbering takes the place of: 一、 （一） 1. 1.2; 第三章 stays, being part of the title. */
const REPLACEABLE_NUMBER = /^\s*(?:[一二三四五六七八九十百]+\s*[、.．]|[（(]\s*[一二三四五六七八九十]+\s*[)）]|\d+(?:\.\d+)*(?:\s*[、.．]|\s))\s*/;

/** How many characters at the start of a heading are a hand-written number that automatic numbering replaces. */
export function chalkLeeHandNumberLength(text: string): number {
  return REPLACEABLE_NUMBER.exec(text)?.[0].length ?? 0;
}

/** Whether the headings that would be numbered already start with a number written by hand. */
export function chalkLeeHeadingsNumberedByHand(document: ChalkLeeDocument, fromLevel = 2): boolean {
  const texts: string[] = [];
  for (const node of document.content.content) {
    if (node.type !== "heading" || Number(node.attrs?.level) < fromLevel) continue;
    texts.push(((node.content ?? []) as Array<{ text?: string }>).map(child => child.text ?? "").join(""));
  }
  return texts.length > 0 && texts.filter(text => HAND_NUMBER.test(text)).length * 2 >= texts.length;
}

/**
 * Give a document another layout as one change. Each box keeps its title and takes the layout's box style with the
 * same title (注意 → 注意, 例题 → 例题), else one whose title means the same (易错提醒 → 注意, 典例精讲 → 例题),
 * otherwise the default box style. Numbering by the title (例1, 例2) belongs to the boxes as much as to the look, so it
 * stays as it was. `previous` is the layout the document is in, for its body text (see `chalkLeeLayoutAppliedBody`).
 */
export function applyChalkLeeLayout(document: ChalkLeeDocument, layout: ChalkLeeLayout, previous?: ChalkLeeLayout, onTaken?: (taken: ChalkLeeStylesTaken) => void): ChalkLeeDocument {
  const next = structuredClone(document);
  const before = document.appearance;
  const styles = structuredClone(layout.boxStyles ?? {});
  const defaultRef = layout.boxStyleRef && styles[layout.boxStyleRef] ? layout.boxStyleRef : undefined;
  const after = { boxStyles: styles, defaults: { ...next.appearance.defaults, boxStyleRef: defaultRef } };
  for (const node of next.content.content) {
    if (node.type !== "box") continue;
    const current = chalkLeeDocumentBoxStyle(before, node.attrs.styleRef);
    const label = typeof node.attrs.label === "string" ? node.attrs.label : current.frame?.label ?? "";
    let ref = styleForLabel(styles, label, layout.boxKeywords, defaultRef) ?? (node.attrs.styleRef && styles[node.attrs.styleRef] ? node.attrs.styleRef : undefined);
    const numbering = chalkLeeFrameNumbering(current.frame);
    if (numbering && !sameChalkLeeValue(chalkLeeFrameNumbering(chalkLeeDocumentBoxStyle(after, ref).frame) ?? {}, numbering)) ref = numberedCopy(styles, ref ?? defaultRef, numbering);
    if (ref) node.attrs.styleRef = ref;
    else delete node.attrs.styleRef;
    // The title is the teacher's; it stays even when the new style would show another one.
    const shown = chalkLeeDocumentBoxStyle(after, ref).frame?.label ?? "";
    if (typeof node.attrs.label !== "string" && trimmed(shown) !== trimmed(label)) node.attrs.label = label;
  }
  const appearance = next.appearance;
  if (layout.design?.css.trim()) appearance.design = { ...layout.design, name: layout.name };
  // 无 leaves no name: the document is in no template, as one that never took any.
  else if (layout.name && !CHALKLEE_RESERVED_LAYOUT_NAMES.includes(layout.name)) appearance.design = { name: layout.name, css: "" };
  else delete appearance.design;
  if (layout.page) appearance.page = { ...appearance.page, ...structuredClone(layout.page), marginsPt: { ...appearance.page.marginsPt, ...layout.page.marginsPt } };
  appearance.body = chalkLeeLayoutAppliedBody(appearance.body, layout, previous);
  if (Object.keys(styles).length) appearance.boxStyles = styles;
  else delete appearance.boxStyles;
  if (defaultRef) appearance.defaults.boxStyleRef = defaultRef;
  else delete appearance.defaults.boxStyleRef;
  if (layout.headerFooter) appearance.headerFooter = structuredClone(layout.headerFooter);
  else delete appearance.headerFooter;
  // Numbering belongs to the headings as much as to the look: a layout without it leaves the document's, and
  // headings already numbered by hand are not numbered twice.
  if (layout.headingNumbering && !chalkLeeHeadingsNumberedByHand(next, layout.headingNumbering.fromLevel ?? 2)) appearance.headingNumbering = { ...layout.headingNumbering };
  if (layout.questionNumbering) appearance.questionNumbering = { ...layout.questionNumbering };
  else delete appearance.questionNumbering;
  if (layout.pageDecorations?.length) appearance.pageDecorations = structuredClone(layout.pageDecorations);
  else delete appearance.pageDecorations;
  // A template's style sheet replaces the document's, and the hand-set formatting that would win over it goes with it,
  // so every paragraph shows the template the moment it is taken. A template without styles leaves the paragraphs as
  // they are: there would be nothing to put in place of what was taken off.
  if (layout.styles && !chalkLeeStyleTableIsEmpty(layout.styles)) {
    appearance.styles = structuredClone(layout.styles);
    const styled = chalkLeeTakeStyles(next, layout.styles);
    onTaken?.(styled.taken);
    return styled.document;
  }
  delete appearance.styles;
  return next;
}

/**
 * A layout's box style that numbers its boxes as a box did (例1, 变式1-1, 【例1】), or does not, beside the layout's
 * styles: the default one when no ref.
 */
function numberedCopy(styles: Record<string, ChalkLeeBoxStyle>, ref: string | undefined, numbering: ChalkLeeFrameNumbering) {
  const base = ref ? styles[ref] : undefined;
  const source = base ?? CHALKLEE_DEFAULT_BOX_STYLE;
  const style: ChalkLeeBoxStyle = { ...structuredClone(source), frame: chalkLeeFrameWithNumbering(source.frame, numbering) };
  const copy = chalkLeeStyleCopy(styles, ref ?? "box.default", style, numbering.numbered ? "numbered" : "unnumbered");
  if (copy.added) styles[copy.ref] = style;
  return copy.ref;
}

/** Shipped with the app and named by how they look, so any paper can take any of them. Teachers' own layouts follow. */
export { CHALKLEE_BUILTIN_LAYOUTS, CHALKLEE_NO_LAYOUT, CHALKLEE_RESERVED_LAYOUT_NAMES } from "./builtinLayouts";
