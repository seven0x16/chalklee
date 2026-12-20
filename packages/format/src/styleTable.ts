import { chalkLeeQuestionNumberText, type ChalkLeeQuestionNumberStyle } from "./questionNumbering";
import type { ChalkLeeBorder, ChalkLeeSpacing } from "./types";

/**
 * A paragraph's look, as a style holds it. Every field is optional: a style sets what it changes, and what it leaves
 * out comes from the style it is based on, or from the application.
 */
export type ChalkLeeParagraphLook = {
  fontFamilies?: string[];
  fontSizePt?: number;
  fontWeight?: "normal" | "bold";
  italic?: boolean;
  underline?: boolean;
  color?: string;
  textAlign?: "left" | "center" | "right" | "justify";
  lineHeight?: number;
  spaceBeforePt?: number;
  spaceAfterPt?: number;
  /** 首行缩进; a negative value hangs the first line, as under a numbered head. */
  firstLineIndentPt?: number;
  /** 左缩进, and the room a bullet or number sits in. */
  indentLeftPt?: number;
  indentRightPt?: number;
  /** A fill behind the paragraph, written as a CSS colour. */
  background?: string;
  border?: ChalkLeeBorder;
  borderRadiusPt?: number;
  paddingPt?: ChalkLeeSpacing;
  pageBreakBefore?: boolean;
  /** Keeps the paragraph on the same page as what follows, as a section head does. */
  keepWithNext?: boolean;
  /** Written last, for a decoration the fields above cannot say. */
  css?: string;
};

/**
 * One named paragraph style. `id` is the key the style is found by — `h1`…`h6`, `body`, `role.<role>`, `q.stem`,
 * `q.option`, `q.answer`, `q.analysis` — so two styles never carry the same name of what they style.
 */
export type ChalkLeeParagraphStyle = {
  id: string;
  name: string;
  /** Inherits every field this style leaves out. Empty names the application's own look. */
  basedOn?: string;
  look: ChalkLeeParagraphLook;
};

/** How a bullet or number is written, and the room it takes. */
export type ChalkLeeListStyle = {
  id: string;
  name: string;
  kind: "none" | "bullet" | "ordered";
  /** The bullet's own character, such as •, ◦ or ▪; unused by an ordered list. */
  marker?: string;
  /** An ordered list's number: 1. 1、 (1) ① or bare. */
  numberStyle?: "dot" | "comma" | "paren" | "circle" | "plain";
  indentPt?: number;
  /** The room between the marker and the words after it. */
  hangPt?: number;
};

/**
 * A template's or document's style sheet: every paragraph style by the key of what it styles, plus the list looks
 * and how each question category numbers itself.
 * A paragraph carries no formatting of its own; this table is where all of it lives, so changing one entry changes
 * every paragraph that resolves to it.
 */
export type ChalkLeeStyleTable = {
  version: 1;
  paragraphs: Record<string, ChalkLeeParagraphStyle>;
  lists?: Record<string, ChalkLeeListStyle>;
  /** 例题、练习、作业各自的编号写法：例1、练习1、作业1，各数各的。 */
  categories?: Partial<Record<ChalkLeeQuestionCategory, ChalkLeeCategoryNumbering>>;
};

/** The keys a paragraph can resolve to, in the order the style panel lists them. */
export const CHALKLEE_PARAGRAPH_STYLE_KEYS = [
  "h1", "h2", "h3", "h4", "h5", "h6", "body", "q.stem", "q.option", "q.answer", "q.analysis"
] as const;

/** What a question is for in the lesson; a template's question cards are one each. */
export type ChalkLeeQuestionCategory = "example" | "practice" | "homework";

export const CHALKLEE_QUESTION_CATEGORIES: ReadonlyArray<{ id: ChalkLeeQuestionCategory; name: string }> = [
  { id: "example", name: "例题" },
  { id: "practice", name: "练习" },
  { id: "homework", name: "作业" }
];

/** The parts of a question a template sets apart, in the order its card lists them; `""` is the question itself. */
export const CHALKLEE_QUESTION_REGIONS: ReadonlyArray<{ id: "" | "stem" | "option" | "answer" | "analysis"; name: string }> = [
  { id: "", name: "题目" }, { id: "stem", name: "题干" }, { id: "option", name: "选项" }, { id: "answer", name: "答案" }, { id: "analysis", name: "解析" }
];

const QUESTION_CATEGORY_IDS = new Set<string>(CHALKLEE_QUESTION_CATEGORIES.map(category => category.id));
const QUESTION_REGION_IDS = new Set<string>(CHALKLEE_QUESTION_REGIONS.map(region => region.id).filter(Boolean));

/** The style key a question of a category takes for one part of it, such as `q.practice.stem`. */
export function chalkLeeQuestionStyleKey(category: ChalkLeeQuestionCategory, region: "" | "stem" | "option" | "answer" | "analysis" = ""): string {
  return ["q", category, ...(region ? [region] : [])].join(".");
}

/**
 * The keys a question part resolves to, the template's own look for all questions first and the category's after:
 * a 练习 stem follows `q.example.stem`'s look unless `q.practice.stem` says otherwise.
 */
export function chalkLeeQuestionStyleKeys(category: string | null | undefined, region: "stem" | "option" | "answer" | "analysis"): string[] {
  return [`q.${region}`, ...(category && QUESTION_CATEGORY_IDS.has(category) ? [chalkLeeQuestionStyleKey(category as ChalkLeeQuestionCategory, region)] : [])];
}

/**
 * How a question category numbers its own questions: 例题 counted 例1, 例2 …, 练习 counted 练习1, 练习2 … on its own,
 * so a lesson can follow a 例题 with its 练习 without either count jumping.
 */
export type ChalkLeeCategoryNumbering = {
  /** 前缀，写在数字前，如“例”；写成空串则只写数字。 */
  label?: string;
  /** 数字怎么写：1 / 1. / (1) / ① / 1、. */
  numberStyle?: ChalkLeeQuestionNumberStyle;
  /** 数字的颜色；不设则用文档的题号颜色。 */
  color?: string;
  /** 前缀的颜色；不设则与数字同色。 */
  labelColor?: string;
  /** 前缀与数字是否用【】括起，如【例1】. */
  brackets?: boolean;
};

/** A category's numbering with every choice made, so the paper, the panel and Word write it the same. */
export type ChalkLeeCategoryNumberLook = {
  label: string;
  numberStyle: ChalkLeeQuestionNumberStyle;
  color: string | null;
  labelColor: string | null;
  brackets: boolean;
};

/** 题类编号一开始的写法：例1、练习1、作业1，各自从头数，不加标点也不加括号。 */
export const CHALKLEE_CATEGORY_NUMBERING_DEFAULTS: Readonly<Record<ChalkLeeQuestionCategory, { label: string; numberStyle: ChalkLeeQuestionNumberStyle }>> = {
  example: { label: "例", numberStyle: "plain" },
  practice: { label: "练习", numberStyle: "plain" },
  homework: { label: "作业", numberStyle: "plain" }
};

/** A question's numbering as the style sheet says, or null for a question of no category (it takes the paper's). */
export function chalkLeeCategoryNumbering(table: ChalkLeeStyleTable | undefined, category: string | null | undefined): ChalkLeeCategoryNumberLook | null {
  if (!category) return null;
  const preset = CHALKLEE_CATEGORY_NUMBERING_DEFAULTS[category as ChalkLeeQuestionCategory];
  if (!preset) return null;
  const own = table?.categories?.[category as ChalkLeeQuestionCategory];
  return {
    label: (own?.label ?? preset.label).trim(),
    numberStyle: own?.numberStyle ?? preset.numberStyle,
    color: own?.color ?? null,
    labelColor: own?.labelColor ?? null,
    brackets: own?.brackets ?? false
  };
}

/** 前缀与数字整体前后的括注：【例1】。数字自己的写法（1.、(1)、①）由 numberStyle 决定。 */
export function chalkLeeCategoryNumberWrapper(look: ChalkLeeCategoryNumberLook): { open: string; close: string } {
  return look.brackets ? { open: "【", close: "】" } : { open: "", close: "" };
}

/** 一类题的题号写出来的样子：例1、练习2.、【例3】、作业(4). */
export function chalkLeeCategoryNumberText(look: ChalkLeeCategoryNumberLook, count: number): string {
  const { open, close } = chalkLeeCategoryNumberWrapper(look);
  return `${open}${look.label}${chalkLeeQuestionNumberText(look.numberStyle, count)}${close}`;
}

/** Where each key is drawn, for the stylesheet the paper reads. */
const KEY_SELECTORS: Readonly<Record<string, string>> = {
  // 正文 is the paper's own running text: a stem, option, answer or analysis paragraph is drawn by its question part,
  // which is what the parts set and, under it, what 正文 sets.
  body: `[data-pstyle="body"]:not(:where([data-chalklee-region] *))`,
  "q.stem": `[data-chalklee-region="stem"] p`,
  "q.option": `[data-chalklee-option] p`,
  "q.answer": `[data-chalklee-region="answer"] p`,
  "q.analysis": `[data-chalklee-region="analysis"] p`
};

/** Where a question part is drawn inside a question of one category; the part stands where it does for all of them. */
function questionCategorySelector(category: string, region?: string): string | null {
  const inside = `[data-chalklee-category="${category}"]`;
  if (!region) return inside;
  const part = KEY_SELECTORS[`q.${region}`];
  return part ? `${inside} ${part}` : null;
}

/** A key a style may be written for: a heading level, a named key, a question's category, or a paragraph's `role`. */
export function isChalkLeeStyleKey(key: string): boolean {
  if (/^h[1-6]$/.test(key) || (CHALKLEE_PARAGRAPH_STYLE_KEYS as readonly string[]).includes(key)) return true;
  if (/^role\.[A-Za-z0-9_-]{1,40}$/.test(key)) return true;
  const question = /^q\.([a-z]+)(?:\.([a-z]+))?$/.exec(key);
  return Boolean(question && QUESTION_CATEGORY_IDS.has(question[1]) && (!question[2] || QUESTION_REGION_IDS.has(question[2])));
}

/** A node's type name, whether the node is document JSON (`type: "heading"`) or a ProseMirror node (`type.name`). */
function nodeTypeName(node: { type?: unknown }): string | null {
  if (typeof node.type === "string") return node.type;
  const name = (node.type as { name?: unknown } | null | undefined)?.name;
  return typeof name === "string" ? name : null;
}

/**
 * The style key a node resolves to: a heading by its level, a paragraph by what it is for (its `role`) or 正文, and
 * anything else null — questions, boxes and tables carry their own looks.
 */
export function chalkLeeStyleKeyFor(node: { type?: unknown; attrs?: Record<string, unknown> | null } | null | undefined): string | null {
  const type = node ? nodeTypeName(node as { type?: unknown }) : null;
  if (!node || !type) return null;
  const attrs = node.attrs ?? {};
  if (type === "heading") {
    const level = Number(attrs.level);
    return Number.isInteger(level) && level >= 1 && level <= 6 ? `h${level}` : "h1";
  }
  if (type !== "paragraph") return null;
  const role = typeof attrs.role === "string" ? attrs.role.trim() : "";
  return role ? `role.${role}` : "body";
}

/** The selector a style key is drawn at; null for a key the paper has no place for. */
export function chalkLeeStyleSelector(key: string): string | null {
  const heading = /^h([1-6])$/.exec(key);
  if (heading) return `[data-pstyle="h${heading[1]}"]`;
  if (KEY_SELECTORS[key]) return KEY_SELECTORS[key];
  if (/^role\.[A-Za-z0-9_-]{1,40}$/.test(key)) return `[data-pstyle="${key}"]`;
  const question = /^q\.([a-z]+)(?:\.([a-z]+))?$/.exec(key);
  if (question && QUESTION_CATEGORY_IDS.has(question[1])) return questionCategorySelector(question[1], question[2]);
  return null;
}

/**
 * The look a key resolves to, following `basedOn` until a style leaves a field out and the application's own shows.
 * A style that names a missing or looping base stops there, so a file edited by hand cannot hang the editor.
 */
export function chalkLeeParagraphLook(table: ChalkLeeStyleTable | undefined, key: string): ChalkLeeParagraphLook {
  const own = table?.paragraphs?.[key];
  if (!own) return {};
  const chain: ChalkLeeParagraphStyle[] = [];
  const seen = new Set<string>();
  let current: ChalkLeeParagraphStyle | undefined = own;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.unshift(current);
    const baseName: string | undefined = current.basedOn?.trim() || undefined;
    current = baseName ? table?.paragraphs?.[baseName] : undefined;
  }
  return chain.reduce<ChalkLeeParagraphLook>((look, style) => ({ ...look, ...stripUndefined(style.look) }), {});
}

function stripUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as Partial<T>;
}

/**
 * The look several keys make together, the later ones winning: a 练习's stem follows what every question's stem is
 * set to, and then what 练习 sets on top of it.
 */
export function chalkLeeParagraphLooks(table: ChalkLeeStyleTable | undefined, keys: readonly string[]): ChalkLeeParagraphLook {
  return keys.reduce<ChalkLeeParagraphLook>((look, key) => ({ ...look, ...chalkLeeParagraphLook(table, key) }), {});
}

const cssString = (value: string) => `"${value.replace(/["\\]/g, "")}"`;
const trimNumber = (value: number) => String(Math.round(value * 100) / 100);

/** The declarations a look makes, in the order a paper reads them. */
export function chalkLeeParagraphLookDeclarations(look: ChalkLeeParagraphLook): string[] {
  const out: string[] = [];
  if (look.fontFamilies?.length) out.push(`font-family: ${look.fontFamilies.map(font => /^[\w-]+$/.test(font) ? font : cssString(font)).join(", ")}`);
  if (look.fontSizePt) out.push(`font-size: ${trimNumber(look.fontSizePt)}pt`);
  if (look.fontWeight) out.push(`font-weight: ${look.fontWeight === "bold" ? 700 : 400}`);
  if (look.italic) out.push("font-style: italic");
  if (look.underline) out.push("text-decoration: underline");
  if (look.color) out.push(`color: ${look.color}`);
  if (look.textAlign) out.push(`text-align: ${look.textAlign}`);
  if (look.lineHeight) out.push(`line-height: ${trimNumber(look.lineHeight)}`);
  if (look.spaceBeforePt != null) out.push(`margin-top: ${trimNumber(look.spaceBeforePt)}pt`);
  if (look.spaceAfterPt != null) out.push(`margin-bottom: ${trimNumber(look.spaceAfterPt)}pt`);
  if (look.firstLineIndentPt != null) out.push(`text-indent: ${trimNumber(look.firstLineIndentPt)}pt`);
  if (look.indentLeftPt != null) out.push(`padding-left: ${trimNumber(look.indentLeftPt)}pt`);
  if (look.indentRightPt != null) out.push(`padding-right: ${trimNumber(look.indentRightPt)}pt`);
  if (look.background) out.push(`background: ${look.background}`);
  if (look.border && look.border.style !== "none" && look.border.widthPt > 0) {
    out.push(`border: ${trimNumber(look.border.widthPt)}pt ${look.border.style} ${look.border.color}`);
  }
  if (look.borderRadiusPt) out.push(`border-radius: ${trimNumber(look.borderRadiusPt)}pt`);
  if (look.paddingPt) {
    const { top, right, bottom, left } = look.paddingPt;
    out.push(`padding: ${trimNumber(top)}pt ${trimNumber(right)}pt ${trimNumber(bottom)}pt ${trimNumber(left)}pt`);
  }
  if (look.pageBreakBefore) out.push("break-before: page");
  if (look.keepWithNext) out.push("break-after: avoid");
  if (look.css?.trim()) out.push(look.css.trim());
  return out;
}

/** 题号在纸上画出的位置：题干首行、题组材料首行，以及题头里的那个数字；收窄到一类题上。 */
export function chalkLeeNumberBeforeSelectors(category: string): string[] {
  const question = `.chalklee-question-object[data-chalklee-category="${category}"]`;
  const content = "> .chalklee-question-object-content > [data-node-view-content-react]";
  // 老师自己写的题号（例1 是打上去的）照原样写、一种颜色，不分两段。
  const drawn = `:not(.group):not([data-inline-number="true"]):not([data-question-number-mode="none"]):not([data-question-number-mode="fixed"]):not([data-stem-empty="true"])`;
  return [
    `${question}:not([data-question-number-mode="fixed"]) .chalklee-question-number::before`,
    `${question}${drawn} ${content} > [data-chalklee-region="stem"] > p:first-child::before`,
    `${question}.group:is([data-question-number-mode="fixed"], [data-question-number-mode="auto"]):not([data-material-number="true"]) ${content} > [data-chalklee-region="material"] > p:first-of-type::before`
  ];
}

/** 前缀占的宽度，按每个汉字一个字宽、其他字符半宽估，用来把前缀与数字分开着色。 */
function labelWidthEm(look: ChalkLeeCategoryNumberLook): number {
  const { open } = chalkLeeCategoryNumberWrapper(look);
  return [...`${open}${look.label}`].reduce((sum, char) => sum + (/[\u2E80-\uFFFF]/.test(char) ? 1 : .55), 0);
}

/** 一类题的编号在纸上怎么画：前缀、写法、前缀占的宽度和两种颜色，都写在这一类的题上。 */
export function chalkLeeCategoryNumberDeclarations(look: ChalkLeeCategoryNumberLook): string[] {
  const { open, close } = chalkLeeCategoryNumberWrapper(look);
  const out = [
    `--chalklee-number-before: ${cssString(`${open}${look.label}`)}`,
    `--chalklee-number-after: ${cssString(close)}`,
    `--chalklee-number-counter: ${look.numberStyle === "circle" ? "chalklee-circled" : "decimal"}`
  ];
  if (look.color) out.push(`--chalklee-number-color: ${look.color}`);
  if (look.labelColor) {
    out.push(`--chalklee-category-label-color: ${look.labelColor}`, `--chalklee-category-label-width: ${trimNumber(labelWidthEm(look))}em`);
  }
  return out;
}

/**
 * The style sheet as document CSS, ready to compile beside a template's own. Rules are written after the rest of
 * the sheet by the caller, so a teacher's hand-written rule can still win.
 */
export function chalkLeeStyleTableCss(table: ChalkLeeStyleTable | undefined): string {
  if (!table) return "";
  const rules: string[] = [];
  for (const key of Object.keys(table.paragraphs ?? {})) {
    if (!isChalkLeeStyleKey(key)) continue;
    const selector = chalkLeeStyleSelector(key);
    if (!selector) continue;
    const declarations = chalkLeeParagraphLookDeclarations(chalkLeeParagraphLook(table, key));
    if (declarations.length) rules.push(`${selector} { ${declarations.join("; ")}; }`);
  }
  for (const category of Object.keys(table.categories ?? {})) {
    // A hand-edited file could write anything here; a category the paper does not know draws no rule.
    if (!QUESTION_CATEGORY_IDS.has(category)) continue;
    const look = chalkLeeCategoryNumbering(table, category);
    if (!look) continue;
    rules.push(`[data-chalklee-category="${category}"] { ${chalkLeeCategoryNumberDeclarations(look).join("; ")}; }`);
    // 前缀另有着色时，题号要分两段上色：底色按前缀的宽度切开，再裁成文字本身。文字的 color 留着，题号框的边
    // 用 currentColor 画，只把字身填成透明。
    if (look.labelColor) {
      rules.push(`${chalkLeeNumberBeforeSelectors(category).join(", ")} { -webkit-text-fill-color: transparent; background-image: linear-gradient(90deg, var(--chalklee-category-label-color) 0 var(--chalklee-category-label-width, 1em), var(--chalklee-number-color, currentColor) var(--chalklee-category-label-width, 1em)); -webkit-background-clip: text; background-clip: text; }`);
    }
  }
  return rules.join("\n");
}

/** Whether a style table says anything at all. */
export function chalkLeeStyleTableIsEmpty(table: ChalkLeeStyleTable | undefined): boolean {
  return !table || (!Object.keys(table.paragraphs ?? {}).length && !Object.keys(table.lists ?? {}).length && !Object.keys(table.categories ?? {}).length);
}

/**
 * What a style table gets wrong, in the teacher's words: a key no paragraph can take, a base that is missing or
 * loops, a number out of range. The sheet is still readable; these are the parts that would not draw as written.
 */
export function chalkLeeStyleTableIssues(table: ChalkLeeStyleTable | undefined): string[] {
  if (!table) return [];
  const issues: string[] = [];
  const styles = table.paragraphs ?? {};
  const inRange = (value: unknown, low: number, high: number) => typeof value === "number" && Number.isFinite(value) && value >= low && value <= high;
  for (const [key, style] of Object.entries(styles)) {
    if (!isChalkLeeStyleKey(key)) { issues.push(`样式名“${key}”不是段落能用的样子`); continue; }
    if (!style || typeof style !== "object") { issues.push(`样式“${key}”内容为空`); continue; }
    if (style.id !== key) issues.push(`样式“${key}”的标识写成了“${style.id}”`);
    if (typeof style.name !== "string" || !style.name.trim()) issues.push(`样式“${key}”缺少名字`);
    if (style.basedOn && !styles[style.basedOn]) issues.push(`样式“${key}”基于不存在的“${style.basedOn}”`);
    if (style.basedOn === key) issues.push(`样式“${key}”不能基于自己`);
    const look = style.look ?? {};
    if (look.fontSizePt != null && !inRange(look.fontSizePt, 5, 72)) issues.push(`样式“${key}”的字号须在 5 至 72 磅之间`);
    if (look.lineHeight != null && !inRange(look.lineHeight, 0.8, 4)) issues.push(`样式“${key}”的行距须在 0.8 至 4 倍之间`);
    for (const property of ["spaceBeforePt", "spaceAfterPt", "indentLeftPt", "indentRightPt", "borderRadiusPt"] as const) {
      if (look[property] != null && !inRange(look[property], 0, 144)) issues.push(`样式“${key}”的 ${property} 须在 0 至 144 磅之间`);
    }
    if (look.firstLineIndentPt != null && !inRange(look.firstLineIndentPt, -144, 144)) issues.push(`样式“${key}”的首行缩进须在 -144 至 144 磅之间`);
    if (look.fontFamilies && (look.fontFamilies.length < 1 || look.fontFamilies.length > 8)) issues.push(`样式“${key}”的字体须为 1 至 8 个`);
    if (look.css && look.css.length > 4000) issues.push(`样式“${key}”的自定义 CSS 过长`);
  }
  const seen = new Set<string>();
  for (const key of Object.keys(styles)) {
    const chain: string[] = [];
    for (let current: string | undefined = key; current && styles[current];) {
      if (chain.includes(current)) { issues.push(`样式“${key}”的继承有循环`); break; }
      chain.push(current);
      current = styles[current].basedOn;
    }
    for (const item of chain) seen.add(item);
  }
  for (const [key, style] of Object.entries(table.lists ?? {})) {
    if (!/^[A-Za-z0-9._-]{1,80}$/.test(key)) issues.push(`项目符号名“${key}”只能用字母、数字、点、下划线和连字符`);
    if (style?.id !== key) issues.push(`项目符号“${key}”的标识写成了“${style?.id}”`);
    if (!style?.name?.trim()) issues.push(`项目符号“${key}”缺少名字`);
  }
  for (const [category, numbering] of Object.entries(table.categories ?? {})) {
    if (!QUESTION_CATEGORY_IDS.has(category)) { issues.push(`题类“${category}”不是例题、练习或作业`); continue; }
    if (!numbering || typeof numbering !== "object") { issues.push(`题类“${category}”的编号内容为空`); continue; }
    if (numbering.label != null && (typeof numbering.label !== "string" || numbering.label.length > 8)) issues.push(`题类“${category}”的编号前缀须在 8 个字以内`);
    if (numbering.numberStyle != null && !["dot", "comma", "paren", "circle", "plain"].includes(numbering.numberStyle)) issues.push(`题类“${category}”的编号写法不认识`);
    for (const field of ["color", "labelColor"] as const) {
      const value = numbering[field];
      if (value != null && (typeof value !== "string" || !/^#[0-9A-Fa-f]{3,8}$/.test(value))) issues.push(`题类“${category}”的颜色须写成 #RRGGBB`);
    }
  }
  return issues;
}

/** What a category's numbering says, over the defaults: the entry a style sheet writes for it. */
export function chalkLeeCategoryNumberingWith(
  table: ChalkLeeStyleTable | undefined, category: ChalkLeeQuestionCategory,
  patch: { [K in keyof ChalkLeeCategoryNumbering]?: ChalkLeeCategoryNumbering[K] | null }
): ChalkLeeStyleTable | undefined {
  const current = table ?? { version: 1, paragraphs: {} };
  const own: Record<string, unknown> = { ...(current.categories?.[category] ?? {}) };
  for (const [field, value] of Object.entries(patch)) {
    if (value === null) delete own[field];
    else if (value !== undefined) own[field] = value;
  }
  const categories = { ...current.categories };
  // 写回默认的写法就没有什么要说的了：这一类题照默认编号。
  const preset = CHALKLEE_CATEGORY_NUMBERING_DEFAULTS[category];
  const said = Object.entries(own).some(([field, value]) => value !== (preset as Record<string, unknown>)[field]);
  if (said) categories[category] = own as ChalkLeeCategoryNumbering;
  else delete categories[category];
  const { categories: _previous, ...rest } = current;
  if (Object.keys(categories).length) return { ...rest, categories };
  return Object.keys(rest.paragraphs).length || Object.keys(rest.lists ?? {}).length ? rest : undefined;
}
