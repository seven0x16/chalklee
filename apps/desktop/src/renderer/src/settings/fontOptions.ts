import type { AppSelectOption } from "../ui/appSelectBehavior";
import { isChineseFontName, PRESET_COVERED_LOCAL_FAMILIES } from "../editor/toolbar";
import { CHINESE_FONT_OPTIONS, LATIN_FONT_OPTIONS, chalkLeeChineseFamilies, chalkLeeLatinFamily } from "../editor/latinFont";

/**
 * The faces a teacher may choose as the document's default: the one in use first, then the faces the app can name on
 * every platform, then whatever this computer has installed — each listed in its own face, so the choice can be made
 * by looking.
 */
export function chineseFontOptions(localFamilies: readonly string[], current?: string): AppSelectOption[] {
  const presets = CHINESE_FONT_OPTIONS.map(option => ({
    value: option.value,
    label: option.label,
    group: localFamilies.length ? "常用字体" : undefined,
    style: { fontFamily: chalkLeeChineseFamilies(option.value).join(", ") }
  }));
  return withCurrent([...presets, ...installedFontOptions(localFamilies, presets, true)], current);
}

export function latinFontOptions(localFamilies: readonly string[], current?: string): AppSelectOption[] {
  const presets = LATIN_FONT_OPTIONS.map(option => ({
    value: option.value,
    label: option.label,
    group: localFamilies.length ? "常用字体" : undefined,
    style: { fontFamily: chalkLeeLatinFamily(option.value) }
  }));
  return withCurrent([...presets, ...installedFontOptions(localFamilies, presets, false)], current);
}

/** The face in use leads the list, so opening it shows what a document is set to before what could be chosen. */
function withCurrent(options: AppSelectOption[], current: string | undefined): AppSelectOption[] {
  const chosen = current ? options.find(option => option.value === current) : undefined;
  if (!chosen) return options;
  return [{ ...chosen, group: "当前使用" }, ...options.filter(option => option !== chosen)];
}

/**
 * Installed families of one script, minus the ones the presets already stand for and minus names that are not a font
 * a teacher would recognise (`#`, `.`, KaTeX's own faces). A Chinese face may be named in Latin letters (SimSun); a
 * Latin face is never named in Chinese.
 */
function installedFontOptions(localFamilies: readonly string[], presets: readonly { label: string }[], chinese: boolean): AppSelectOption[] {
  const seen = new Set(presets.map(option => option.label.toLocaleLowerCase()));
  const families: string[] = [];
  for (const raw of localFamilies) {
    const family = raw.trim();
    const lower = family.toLocaleLowerCase();
    if (!family || family.startsWith(".") || family.startsWith("#") || lower.startsWith("katex_")) continue;
    if (PRESET_COVERED_LOCAL_FAMILIES.has(lower) || seen.has(lower)) continue;
    if (isChineseFontName(family) !== chinese) continue;
    seen.add(lower);
    families.push(family);
  }
  families.sort((left, right) => left.localeCompare(right, chinese ? "zh-CN" : "en", { sensitivity: "base" }));
  return families.map(family => ({
    value: family, label: family, group: "本机字体", title: family, style: { fontFamily: quotedFamily(family) }
  }));
}

function quotedFamily(family: string): string {
  return /^[0-9]/.test(family) || /[^A-Za-z0-9\s\u4e00-\u9fff_-]/.test(family) ? `"${family}"` : family;
}
