import { useSyncExternalStore } from "react";
import { CHALKLEE_STANDARD_APPEARANCE, type ChalkLeeDocument } from "@chalklee/format";

/**
 * The default body faces for documents that keep the standard fonts. Stored per computer rather than
 * in files, so documents that never chose fonts follow them, old ones included. A document that set
 * its own fonts keeps them.
 *
 * The named values are the faces the app knows how to spell on every platform; any other string is the
 * family name of a font installed on this computer, as the system reports it.
 */
export type ChalkLeeLatinFont = "times" | "computer-modern" | (string & {});
export type ChalkLeeChineseFont = "song" | "kaiti" | "fangsong" | "heiti" | "yahei" | (string & {});

export const LATIN_FONT_OPTIONS: readonly { value: ChalkLeeLatinFont; label: string; meta?: string }[] = [
  { value: "times", label: "Times New Roman" },
  { value: "computer-modern", label: "Computer Modern", meta: "与公式一致" }
];

export const CHINESE_FONT_OPTIONS: readonly { value: ChalkLeeChineseFont; label: string }[] = [
  { value: "song", label: "宋体" },
  { value: "kaiti", label: "楷体" },
  { value: "fangsong", label: "仿宋" },
  { value: "heiti", label: "黑体" },
  { value: "yahei", label: "微软雅黑" }
];

const LATIN_STORAGE_KEY = "chalklee.document.latinFont";
const CHINESE_STORAGE_KEY = "chalklee.document.chineseFont";
/** Computer Modern Roman with its bold and text italic: the faces formulas use, shipped with the app. */
const COMPUTER_MODERN = "KaTeX_Main";
const STANDARD_FONTS = CHALKLEE_STANDARD_APPEARANCE.body.fontFamilies;
const LATIN_FONT_FAMILIES: Record<string, string> = {
  times: "Times New Roman",
  "computer-modern": COMPUTER_MODERN
};
const CHINESE_FONT_FAMILIES: Record<string, readonly string[]> = {
  song: STANDARD_FONTS.slice(1),
  kaiti: ["Kaiti SC", "KaiTi", "STKaiti", "serif"],
  fangsong: ["STFangsong", "FangSong", "serif"],
  heiti: ["Heiti SC", "SimHei", "Noto Sans CJK SC", "sans-serif"],
  yahei: ["Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "sans-serif"]
};
/** A family name as CSS spells it: quoted only when the name itself would break the list. */
function cssFontFamily(name: string): string {
  const cleaned = name.trim().replace(/^(['"])(.*)\1$/, "$2").trim();
  return /^[0-9]/.test(cleaned) || /[^A-Za-z0-9\s\u4e00-\u9fff_-]/.test(cleaned)
    ? `"${cleaned.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
    : cleaned;
}

/** The Latin face a stored choice prints in. */
export function chalkLeeLatinFamily(value: ChalkLeeLatinFont): string {
  return LATIN_FONT_FAMILIES[value] ?? cssFontFamily(value);
}

/**
 * The Chinese face a stored choice prints in, with one generic family behind it. A font from this
 * computer that the app has never heard of still needs a fallback for the characters it lacks: a name
 * that reads like a sans face (黑体、等线、sans) falls back to one, everything else to the book face.
 */
export function chalkLeeChineseFamilies(value: ChalkLeeChineseFont): string[] {
  const known = CHINESE_FONT_FAMILIES[value];
  if (known) return [...known];
  const fallback = /黑|等线|sans|gothic|hei\b|yahei|dengxian/i.test(value) ? "sans-serif" : "serif";
  return [cssFontFamily(value), fallback];
}


const latinListeners = new Set<() => void>();
const chineseListeners = new Set<() => void>();
let currentLatin = storedLatin();
let currentChinese = storedChinese();

function storedLatin(): ChalkLeeLatinFont {
  try { return storableFont(localStorage.getItem(LATIN_STORAGE_KEY), "times"); }
  catch { return "times"; }
}

function storedChinese(): ChalkLeeChineseFont {
  try { return storableFont(localStorage.getItem(CHINESE_STORAGE_KEY), "song"); }
  catch { return "song"; }
}

/** A named face, or the family name of a font from this computer; anything else falls back to the standard one. */
function storableFont(value: string | null, fallback: string): string {
  const name = value?.trim();
  return name && name.length <= 80 ? name : fallback;
}

function changedLatin(value: ChalkLeeLatinFont) {
  if (value === currentLatin) return;
  currentLatin = value;
  latinListeners.forEach(listener => listener());
}

function changedChinese(value: ChalkLeeChineseFont) {
  if (value === currentChinese) return;
  currentChinese = value;
  chineseListeners.forEach(listener => listener());
}

// Print and preview windows read the choices when they open; the main window hears changes made elsewhere.
if (typeof window !== "undefined") window.addEventListener("storage", event => {
  if (event.key === LATIN_STORAGE_KEY) changedLatin(storedLatin());
  else if (event.key === CHINESE_STORAGE_KEY) changedChinese(storedChinese());
});

export function chalkLeeLatinFont(): ChalkLeeLatinFont {
  return currentLatin;
}

export function setChalkLeeLatinFont(value: ChalkLeeLatinFont) {
  try { localStorage.setItem(LATIN_STORAGE_KEY, value); } catch { /* Kept for this session only. */ }
  changedLatin(value);
}

export function useChalkLeeLatinFont(): ChalkLeeLatinFont {
  return useSyncExternalStore(listener => { latinListeners.add(listener); return () => latinListeners.delete(listener); }, chalkLeeLatinFont);
}

export function chalkLeeChineseFont(): ChalkLeeChineseFont {
  return currentChinese;
}

export function setChalkLeeChineseFont(value: ChalkLeeChineseFont) {
  try { localStorage.setItem(CHINESE_STORAGE_KEY, value); } catch { /* Kept for this session only. */ }
  changedChinese(value);
}

export function useChalkLeeChineseFont(): ChalkLeeChineseFont {
  return useSyncExternalStore(listener => { chineseListeners.add(listener); return () => chineseListeners.delete(listener); }, chalkLeeChineseFont);
}

/** Families that name no face at all, only a class: a document left saying `serif` has chosen nothing itself. */
const GENERIC_FAMILIES = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "-apple-system", "blinkmacsystemfont"]);

const genericOnly = (fontFamilies: readonly string[]): boolean => {
  const names = fontFamilies.map(name => name.trim().toLocaleLowerCase()).filter(Boolean);
  return names.length === 0 || names.every(name => GENERIC_FAMILIES.has(name));
};

/**
 * The fonts a text is shown in: the standard ones — and any that only name a generic family, which is a document
 * saying nothing — take the chosen default faces; a document's own stay as they are.
 */
export function chalkLeeShownFontFamilies(fontFamilies: string[], latin: ChalkLeeLatinFont, chinese: ChalkLeeChineseFont = "song"): string[] {
  const standard = fontFamilies.join("\n") === STANDARD_FONTS.join("\n");
  if ((latin === "times" && chinese === "song") || !(standard || genericOnly(fontFamilies))) return fontFamilies;
  return [chalkLeeLatinFamily(latin), ...chalkLeeChineseFamilies(chinese)];
}

/** The document as shown: its body fonts with the chosen default faces. Only for display; never saved. */
export function chalkLeeShownDocument(document: ChalkLeeDocument, latin: ChalkLeeLatinFont, chinese: ChalkLeeChineseFont = "song"): ChalkLeeDocument {
  const body = document.appearance.body;
  const fontFamilies = chalkLeeShownFontFamilies(body.fontFamilies, latin, chinese);
  return fontFamilies === body.fontFamilies ? document : { ...document, appearance: { ...document.appearance, body: { ...body, fontFamilies } } };
}

/** The document as exported to Word: applies the default Chinese face while keeping Times New Roman for Latin. */
export function chalkLeeWordDocument(document: ChalkLeeDocument, chinese: ChalkLeeChineseFont = chalkLeeChineseFont()): ChalkLeeDocument {
  return chalkLeeShownDocument(document, "times", chinese);
}

/** Words inside a formula (`\text{cm}`) take Computer Modern with the text around them; otherwise they stay in Times. */
export function chalkLeeFormulaTextFont(fontFamilies: string[]): string | undefined {
  return fontFamilies[0] === COMPUTER_MODERN ? COMPUTER_MODERN : undefined;
}
