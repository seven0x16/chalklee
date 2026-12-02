/** Fold from the right so the disclosure absorbs one control at a time. */
export const CHALKLEE_TOOLBAR_OVERFLOW_ORDER = [
  "alignment",
  "indent",
  "lineHeight",
  "orderedList",
  "bulletList",
  "highlight",
  "textColor",
  "fontSettings",
  "bold",
  "fontSize",
  "fontFamily",
  "blockStyle",
  "add"
] as const;

export type ChalkLeeToolbarOverflowItem = (typeof CHALKLEE_TOOLBAR_OVERFLOW_ORDER)[number];

/** Flat buttons shown while the toolbar is wide; they fold into menu triggers as it narrows. */
export const CHALKLEE_TOOLBAR_FLAT_STYLE_ITEMS = ["italic", "underline", "strike", "superscript", "subscript"] as const;
export const CHALKLEE_TOOLBAR_FLAT_INDENT_ITEMS = ["indentIncrease", "indentDecrease"] as const;
export const CHALKLEE_TOOLBAR_FLAT_ALIGN_ITEMS = ["alignLeft", "alignCenter", "alignRight", "alignJustify"] as const;
/** Intra-group dividers between the flat line-height/indent/alignment buttons. */
export const CHALKLEE_TOOLBAR_FLAT_DIVIDER_ITEMS = ["lineIndentDivider", "indentAlignDivider"] as const;

export type ChalkLeeToolbarFlatItem =
  | (typeof CHALKLEE_TOOLBAR_FLAT_STYLE_ITEMS)[number]
  | (typeof CHALKLEE_TOOLBAR_FLAT_INDENT_ITEMS)[number]
  | (typeof CHALKLEE_TOOLBAR_FLAT_ALIGN_ITEMS)[number]
  | (typeof CHALKLEE_TOOLBAR_FLAT_DIVIDER_ITEMS)[number];

export type ChalkLeeToolbarItemId = ChalkLeeToolbarOverflowItem | ChalkLeeToolbarFlatItem;

/**
 * Staged collapse ahead of the second-row overflow: 0 keeps every control flat;
 * 1 folds alignment into one trigger; 2 also folds indent; 3 also folds the
 * font styles into “更多字体设置”. The overflow row only engages at level 3.
 */
export type ChalkLeeToolbarCollapseLevel = 0 | 1 | 2 | 3;

/** Common document font sizes; the input also accepts arbitrary half-point values. */
export const CHALKLEE_FONT_SIZE_PRESETS = [
  5, 5.5, 6.5, 7.5, 8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72
] as const;

export interface ChalkLeeFontFamilyPreset {
  label: string;
  value: string;
  /** Chinese presets preserve the document's leading Latin face when applied to a selection. */
  script?: "chinese" | "latin";
  /** Optional section heading shown above the first option in this group. */
  group?: string;
}

/**
 * Core cross-platform document font presets (plus bundled Computer Modern).
 * Additional fonts installed on the user's computer are appended dynamically.
 */
export const CHALKLEE_FONT_FAMILY_PRESETS: readonly ChalkLeeFontFamilyPreset[] = [
  { label: "宋体", value: "Songti SC, SimSun, Noto Serif CJK SC, serif", script: "chinese" },
  { label: "黑体", value: "Heiti SC, SimHei, Noto Sans CJK SC, sans-serif", script: "chinese" },
  { label: "楷体", value: "Kaiti SC, KaiTi, STKaiti, serif", script: "chinese" },
  { label: "仿宋", value: "STFangsong, FangSong, serif", script: "chinese" },
  { label: "微软雅黑", value: "Microsoft YaHei, PingFang SC, Noto Sans CJK SC, sans-serif", script: "chinese" },
  { label: "Times New Roman", value: "Times New Roman, Liberation Serif, serif", script: "latin" },
  { label: "Computer Modern", value: "KaTeX_Main, serif", script: "latin" },
  { label: "Arial", value: "Arial, Liberation Sans, sans-serif", script: "latin" },
  { label: "Georgia", value: "Georgia, serif", script: "latin" },
  { label: "Courier New", value: "Courier New, Liberation Mono, monospace", script: "latin" }
];

const GENERIC_FONT_FAMILIES = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "-apple-system", "blinkmacsystemfont"]);

const KNOWN_CHINESE_FONT_LABELS: Record<string, string> = {
  "songti sc": "宋体", simsun: "宋体", stsong: "宋体", "noto serif sc": "宋体", "noto serif cjk sc": "宋体",
  "heiti sc": "黑体", simhei: "黑体", stheiti: "黑体", stxihei: "黑体", "noto sans cjk sc": "黑体",
  "kaiti sc": "楷体", kaiti: "楷体", stkaiti: "楷体",
  stfangsong: "仿宋", fangsong: "仿宋",
  "microsoft yahei": "微软雅黑",
  "pingfang sc": "苹方",
  dengxian: "等线",
  fangsong_gb2312: "仿宋_GB2312",
  kaiti_gb2312: "楷体_GB2312",
  "fzxiaobiaosong-b05s": "方正小标宋简体",
  "hiragino sans gb": "冬青黑体",
  "lantinghei sc": "兰亭黑",
  "source han serif cn": "思源宋体", "source han serif sc": "思源宋体",
  "source han sans cn": "思源黑体", "source han sans sc": "思源黑体",
  "lxgw wenkai": "霞鹜文楷"
};

const KNOWN_LATIN_FONT_LABELS: Record<string, string> = {
  katex_main: "Computer Modern",
  "times new roman": "Times New Roman",
  arial: "Arial",
  georgia: "Georgia",
  "courier new": "Courier New"
};

/** Families already represented by the core presets, skipped when listing local fonts to avoid duplicates. */
export const PRESET_COVERED_LOCAL_FAMILIES = new Set([
  "songti sc", "simsun", "stsong", "noto serif cjk sc", "noto serif sc",
  "heiti sc", "simhei", "stheiti", "noto sans cjk sc",
  "kaiti sc", "kaiti", "stkaiti",
  "stfangsong", "fangsong",
  "microsoft yahei",
  "times new roman", "liberation serif",
  "arial", "liberation sans",
  "georgia",
  "courier new", "liberation mono"
]);

function splitFontFamilies(value: string): string[] {
  return value.split(",").map((family) => family.trim().replace(/^(['"])(.*)\1$/, "$2").trim()).filter(Boolean);
}

/** Whether a family name is a Chinese face: either one the app knows, or named in Chinese. */
export function isChineseFontName(name: string): boolean {
  const lower = name.toLowerCase();
  return lower in KNOWN_CHINESE_FONT_LABELS || /[\u4e00-\u9fff]/.test(name);
}

function quoteCssFontFamily(name: string): string {
  const cleaned = name.trim().replace(/^(['"])(.*)\1$/, "$2").trim();
  if (/^[0-9]/.test(cleaned) || /[^A-Za-z0-9\s\u4e00-\u9fff_-]/.test(cleaned)) {
    return `"${cleaned.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  }
  return cleaned;
}

/** Extracts the leading non-Chinese face from a document's default font chain (e.g. Times New Roman or KaTeX_Main). */
export function chalkLeeLeadingLatinFont(fontFamilies: readonly string[]): string | null {
  for (const raw of fontFamilies) {
    const family = raw.trim().replace(/^(['"])(.*)\1$/, "$2").trim();
    if (!family || GENERIC_FONT_FAMILIES.has(family.toLowerCase())) continue;
    if (isChineseFontName(family)) return null;
    return family;
  }
  return null;
}

function withLeadingLatin(value: string, leadingLatin: string | null): string {
  if (!leadingLatin) return value;
  const families = splitFontFamilies(value);
  if (families[0]?.toLowerCase() === leadingLatin.toLowerCase()) return value;
  return `${quoteCssFontFamily(leadingLatin)}, ${value}`;
}

const CJK_SCRIPT_CHAR = /[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const LATIN_SCRIPT_CHAR = /[A-Za-z0-9\u00c0-\u024f]/;

/**
 * Decides whether the caret or selection sits on Latin/digit text or Chinese text,
 * matching Word's font box behavior in mixed-script documents.
 */
export function chalkLeeTextFontScript(
  beforeText: string,
  afterText: string,
  selectedText = ""
): "chinese" | "latin" {
  if (selectedText) {
    if (CJK_SCRIPT_CHAR.test(selectedText)) return "chinese";
    if (LATIN_SCRIPT_CHAR.test(selectedText)) return "latin";
  }
  for (let index = beforeText.length - 1; index >= 0; index -= 1) {
    const ch = beforeText[index];
    if (CJK_SCRIPT_CHAR.test(ch)) return "chinese";
    if (LATIN_SCRIPT_CHAR.test(ch)) return "latin";
  }
  for (let index = 0; index < afterText.length; index += 1) {
    const ch = afterText[index];
    if (CJK_SCRIPT_CHAR.test(ch)) return "chinese";
    if (LATIN_SCRIPT_CHAR.test(ch)) return "latin";
  }
  return "chinese";
}

/** Shows one concrete font name for the script under the caret (Chinese or Latin/digits). */
export function chalkLeeFontFamilyLabel(value: string, script: "chinese" | "latin" = "chinese") {
  const families = splitFontFamilies(value);
  if (script === "latin") {
    const first = families[0];
    if (first && !isChineseFontName(first) && !GENERIC_FONT_FAMILIES.has(first.toLowerCase())) {
      return KNOWN_LATIN_FONT_LABELS[first.toLowerCase()] ?? first;
    }
  }
  for (const family of families) {
    const label = KNOWN_CHINESE_FONT_LABELS[family.toLowerCase()];
    if (label) return label;
    if (/[\u4e00-\u9fff]/.test(family)) return family;
  }
  for (const family of families) {
    const label = KNOWN_LATIN_FONT_LABELS[family.toLowerCase()];
    if (label) return label;
  }
  return families[0] || value;
}

/** Builds grouped toolbar font options (core presets + installed local fonts) and resolves the active selection. */
export function chalkLeeFontFamilyOptions(
  defaultFontFamilies: readonly string[],
  activeFontFamily: string,
  localFamilies: readonly string[] = [],
  script: "chinese" | "latin" = "chinese"
): { options: ChalkLeeFontFamilyPreset[]; selectedValue: string } {
  const defaultFontFamily = defaultFontFamilies.join(", ");
  const defaultLabel = chalkLeeFontFamilyLabel(defaultFontFamily, "chinese");
  const leadingLatin = chalkLeeLeadingLatinFont(defaultFontFamilies);

  const presetOptions: ChalkLeeFontFamilyPreset[] = [
    { value: defaultFontFamily, label: defaultLabel }
  ];
  for (const preset of CHALKLEE_FONT_FAMILY_PRESETS) {
    if (preset.label === defaultLabel) continue;
    const value = preset.script === "chinese" ? withLeadingLatin(preset.value, leadingLatin) : preset.value;
    presetOptions.push({ ...preset, value });
  }

  const seenLabels = new Set(presetOptions.map((item) => item.label.toLowerCase()));
  const localCjk: ChalkLeeFontFamilyPreset[] = [];
  const localLatin: ChalkLeeFontFamilyPreset[] = [];
  for (const raw of localFamilies) {
    const family = raw.trim();
    const lower = family.toLowerCase();
    if (!family || family.startsWith(".") || lower.startsWith("katex_") || PRESET_COVERED_LOCAL_FAMILIES.has(lower)) continue;
    const label = KNOWN_CHINESE_FONT_LABELS[lower] ?? family;
    if (seenLabels.has(label.toLowerCase())) continue;
    seenLabels.add(label.toLowerCase());
    const chinese = isChineseFontName(family) || isChineseFontName(label);
    const cssFamily = quoteCssFontFamily(family);
    const fallback = /serif|song|kai|fangsong|wenkai|宋|楷|仿/i.test(`${family} ${label}`) ? "serif" : "sans-serif";
    const value = chinese ? withLeadingLatin(`${cssFamily}, ${fallback}`, leadingLatin) : cssFamily;
    (chinese ? localCjk : localLatin).push({ label, value, script: chinese ? "chinese" : "latin" });
  }
  localCjk.sort((a, b) => a.label.localeCompare(b.label, "zh-CN"));
  localLatin.sort((a, b) => a.label.localeCompare(b.label, "en", { sensitivity: "base" }));
  const localOptions = [...localCjk, ...localLatin];

  const hasLocal = localOptions.length > 0;
  const options: ChalkLeeFontFamilyPreset[] = [
    ...presetOptions.map((item) => hasLocal ? { ...item, group: "常用字体" } : item),
    ...localOptions.map((item) => ({ ...item, group: "本机字体" }))
  ];

  const displayed = activeFontFamily || defaultFontFamily;
  const displayedLabel = chalkLeeFontFamilyLabel(displayed, script);
  if (script === "latin") {
    const byLabel = options.find((item) => item.label.toLowerCase() === displayedLabel.toLowerCase());
    if (byLabel) return { options, selectedValue: byLabel.value };
  }
  const exact = options.find((item) => item.value === displayed);
  if (exact) return { options, selectedValue: exact.value };
  const byLabel = options.find((item) => item.label.toLowerCase() === displayedLabel.toLowerCase());
  if (byLabel) return { options, selectedValue: byLabel.value };
  const custom: ChalkLeeFontFamilyPreset = hasLocal
    ? { value: displayed, label: displayedLabel, group: "常用字体" }
    : { value: displayed, label: displayedLabel };
  options.splice(presetOptions.length, 0, custom);
  return { options, selectedValue: displayed };
}

export const CHALKLEE_THEME_COLORS = [
  "#FFFFFF", "#000000", "#E7E6E6", "#0E2841", "#156082",
  "#E97132", "#196B24", "#0F9ED5", "#A02B93", "#4EA72E"
] as const;

export const CHALKLEE_THEME_COLOR_SHADES = [
  ["#F2F2F2", "#7F7F7F", "#D0CECE", "#DDEBF7", "#DDEBF7", "#FCE4D6", "#E2F0D9", "#DDEBF7", "#E4DFEC", "#E2F0D9"],
  ["#D9D9D9", "#595959", "#AEAAAA", "#BDD7EE", "#9DC3E6", "#F8CBAD", "#C6E0B4", "#9DC3E6", "#D9E1F2", "#C6E0B4"],
  ["#BFBFBF", "#3F3F3F", "#757171", "#8EA9DB", "#5B9BD5", "#F4B084", "#A9D18E", "#5B9BD5", "#B4C6E7", "#A9D18E"],
  ["#A6A6A6", "#262626", "#3A3838", "#4472C4", "#2E75B6", "#C65911", "#70AD47", "#00B0F0", "#8064A2", "#70AD47"],
  ["#808080", "#0D0D0D", "#171616", "#203864", "#1F4E78", "#843C0C", "#375623", "#0070C0", "#5B315E", "#385723"]
] as const;

export const CHALKLEE_STANDARD_COLORS = [
  "#C00000", "#FF0000", "#FFC000", "#FFFF00", "#92D050",
  "#00B050", "#00B0F0", "#0070C0", "#002060", "#7030A0"
] as const;

export const CHALKLEE_HIGHLIGHT_COLORS = [
  "#FFFF00", "#00FF00", "#00FFFF", "#FF00FF", "#0000FF",
  "#FF0000", "#00008B", "#008B8B", "#006400", "#8B008B",
  "#8B0000", "#808000", "#808080", "#C0C0C0", "#000000"
] as const;

export function normalizeChalkLeeFontSize(value: unknown): number | null {
  const size = Number(value);
  if (!Number.isFinite(size) || size <= 0) return null;
  return Math.round(Math.min(1638, Math.max(1, size)) * 2) / 2;
}

/** Flat variants occupy their collapsed counterpart's slot in the overflow panel. */
export const CHALKLEE_TOOLBAR_VISUAL_ORDER: ChalkLeeToolbarItemId[] = [
  "add", "blockStyle", "fontFamily", "fontSize", "bold",
  "italic", "underline", "strike", "superscript", "subscript", "fontSettings",
  "textColor", "highlight", "bulletList", "orderedList",
  "lineHeight", "indentIncrease", "indentDecrease", "indent",
  "alignLeft", "alignCenter", "alignRight", "alignJustify", "alignment"
];

export interface ChalkLeeToolbarGroupSpec {
  id: string;
  items: ChalkLeeToolbarItemId[];
  gap: number;
}

export function chalkLeeToolbarGroupsForLevel(level: ChalkLeeToolbarCollapseLevel): ChalkLeeToolbarGroupSpec[] {
  return [
    { id: "add", items: ["add"], gap: 2 },
    { id: "blockStyle", items: ["blockStyle"], gap: 4 },
    { id: "fontFamily", items: ["fontFamily"], gap: 4 },
    {
      id: "text",
      items: level >= 3 ? ["fontSize", "bold", "fontSettings"] : ["fontSize", "bold", ...CHALKLEE_TOOLBAR_FLAT_STYLE_ITEMS],
      gap: 4
    },
    { id: "color", items: ["textColor", "highlight"], gap: 2 },
    { id: "list", items: ["bulletList", "orderedList"], gap: 2 },
    {
      id: "paragraph",
      items: level === 0
        ? ["lineHeight", "lineIndentDivider", ...CHALKLEE_TOOLBAR_FLAT_INDENT_ITEMS, "indentAlignDivider", ...CHALKLEE_TOOLBAR_FLAT_ALIGN_ITEMS]
        : level === 1
          ? ["lineHeight", "lineIndentDivider", ...CHALKLEE_TOOLBAR_FLAT_INDENT_ITEMS, "indentAlignDivider", "alignment"]
          : ["lineHeight", "indent", "alignment"],
      gap: 2
    }
  ];
}

export interface ChalkLeeToolbarOverflowMetrics {
  availableWidth: number;
  pinnedWidth: number;
  overflowButtonWidth: number;
  paddingWidth: number;
  itemWidths: Partial<Record<ChalkLeeToolbarItemId, number>>;
  /** Separator box, its margins, and the gap before the group's first item. */
  separatorWidths: Partial<Record<string, number>>;
  /** Actual CSS gaps; presets are used by non-DOM callers. */
  groupGaps?: Partial<Record<string, number>>;
}

const FIT_SLACK = 0;

function isHidden(hidden: ReadonlySet<ChalkLeeToolbarItemId>, id: ChalkLeeToolbarItemId) {
  return hidden.has(id);
}

export function chalkLeeToolbarOccupiedWidth(
  hiddenItems: readonly ChalkLeeToolbarItemId[],
  metrics: ChalkLeeToolbarOverflowMetrics,
  level: ChalkLeeToolbarCollapseLevel = 3
): number {
  const hidden = new Set(hiddenItems);
  let width = metrics.pinnedWidth + metrics.paddingWidth;
  if (hidden.size > 0) width += metrics.overflowButtonWidth;
  for (const group of chalkLeeToolbarGroupsForLevel(level)) {
    const visible = group.items.filter((id) => !isHidden(hidden, id));
    if (visible.length === 0) continue;
    width += metrics.separatorWidths[group.id] ?? 0;
    visible.forEach((id, index) => {
      width += metrics.itemWidths[id] ?? 0;
      if (index > 0) width += metrics.groupGaps?.[group.id] ?? group.gap;
    });
  }
  return width;
}

function chalkLeeToolbarMetricsValid(metrics: ChalkLeeToolbarOverflowMetrics): boolean {
  const values = [
    metrics.availableWidth,
    metrics.pinnedWidth,
    metrics.overflowButtonWidth,
    metrics.paddingWidth,
    ...Object.values(metrics.itemWidths),
    ...Object.values(metrics.separatorWidths),
    ...Object.values(metrics.groupGaps ?? {})
  ];
  return values.every((value) => Number.isFinite(value)) && metrics.availableWidth > 0;
}

/** Picks the flattest level that still fits; level 3 hands over to the overflow row. */
export function chalkLeeToolbarCollapseLevel(metrics: ChalkLeeToolbarOverflowMetrics): ChalkLeeToolbarCollapseLevel {
  if (!chalkLeeToolbarMetricsValid(metrics)) return 3;
  for (const level of [0, 1, 2] as const) {
    if (chalkLeeToolbarOccupiedWidth([], metrics, level) <= metrics.availableWidth + FIT_SLACK) return level;
  }
  return 3;
}

export function sameChalkLeeToolbarOverflow(
  left: readonly ChalkLeeToolbarOverflowItem[],
  right: readonly ChalkLeeToolbarOverflowItem[]
): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

export function chalkLeeToolbarHiddenItems(metrics: ChalkLeeToolbarOverflowMetrics): ChalkLeeToolbarOverflowItem[] {
  if (!chalkLeeToolbarMetricsValid(metrics)) {
    return [...CHALKLEE_TOOLBAR_OVERFLOW_ORDER];
  }
  if (chalkLeeToolbarOccupiedWidth([], metrics) <= metrics.availableWidth + FIT_SLACK) return [];
  const hidden: ChalkLeeToolbarOverflowItem[] = [];
  for (const id of CHALKLEE_TOOLBAR_OVERFLOW_ORDER) {
    hidden.push(id);
    if (chalkLeeToolbarOccupiedWidth(hidden, metrics) <= metrics.availableWidth + FIT_SLACK) return hidden;
  }
  return hidden;
}
