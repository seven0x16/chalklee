import { Check, Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AppSelect } from "../ui/AppSelect";
import { setChalkLeeChineseFont, setChalkLeeLatinFont, useChalkLeeChineseFont, useChalkLeeLatinFont } from "../editor/latinFont";
import { useLocalFontFamilies } from "../editor/localFonts";
import { chineseFontOptions, latinFontOptions } from "./fontOptions";
import { THEME_COLOR_OPTIONS, getThemeColorOption, getThemeVariant, type EffectiveAppearance, type ThemeColor, type ThemeMode } from "../theme/themes";
import { SettingsGroup, SettingsPageHeader, SettingsRow, SettingsSwitch, settingsErrorMessage } from "./settingsControls";

export interface AppearanceControls {
  mode: ThemeMode;
  color: ThemeColor;
  /** Light or dark as currently shown, which names the color variants. */
  appearance: EffectiveAppearance;
  onMode(mode: ThemeMode): void;
  onColor(color: ThemeColor): void;
}

const MODES: readonly { mode: ThemeMode; label: string; icon: ReactNode }[] = [
  { mode: "light", label: "浅色", icon: <Sun size={14} aria-hidden="true" /> },
  { mode: "dark", label: "深色", icon: <Moon size={14} aria-hidden="true" /> },
  { mode: "system", label: "跟随系统", icon: <Monitor size={14} aria-hidden="true" /> }
];

// English is planned; the list grows when the interface is translated.
const LANGUAGES = [{ value: "zh-CN", label: "简体中文" }];

export function GeneralSettings({ appearance }: { appearance: AppearanceControls }) {
  const current = getThemeVariant(getThemeColorOption(appearance.color), appearance.appearance);
  const chineseFont = useChalkLeeChineseFont();
  const latinFont = useChalkLeeLatinFont();
  // The system lists its fonts only in answer to a click, so they are read when a list is first opened.
  const { families: localFamilies, load: loadLocalFonts } = useLocalFontFamilies();
  const chineseOptions = useMemo(() => chineseFontOptions(localFamilies), [localFamilies]);
  const latinOptions = useMemo(() => latinFontOptions(localFamilies), [localFamilies]);
  // null until the main process answers, so the switch never claims a state the app does not have.
  const [closeToTray, setCloseToTray] = useState<boolean | null>(null);
  const [windowSaving, setWindowSaving] = useState(false);
  const [windowError, setWindowError] = useState("");
  useEffect(() => {
    let current = true;
    window.chalkLee.getCloseToTray().then(value => { if (current) setCloseToTray(value); })
      .catch(error => { if (current) setWindowError(settingsErrorMessage(error)); });
    return () => { current = false; };
  }, []);
  const toggleCloseToTray = (enabled: boolean) => {
    const previous = closeToTray;
    setCloseToTray(enabled); setWindowSaving(true); setWindowError("");
    window.chalkLee.setCloseToTray(enabled).then(value => setCloseToTray(value))
      .catch(error => { setCloseToTray(previous); setWindowError(settingsErrorMessage(error)); })
      .finally(() => setWindowSaving(false));
  };
  return <div className="settings-general">
    <SettingsPageHeader title="通用" />
    <SettingsGroup>
      <SettingsRow id="general-language" label="语言">
        <AppSelect className="settings-select" label="语言" value="zh-CN" options={LANGUAGES} onChange={() => undefined} />
      </SettingsRow>
    </SettingsGroup>
    <SettingsGroup title="外观">
      <SettingsRow id="general-appearance" label="外观模式" description={appearance.mode === "system" ? `跟随系统，当前为${appearance.appearance === "dark" ? "深色" : "浅色"}` : undefined}>
        <div className="settings-segmented" role="radiogroup" aria-label="外观模式">
          {MODES.map(item => <button key={item.mode} type="button" role="radio" aria-checked={appearance.mode === item.mode}
            className={appearance.mode === item.mode ? "active" : ""} onClick={() => appearance.onMode(item.mode)}>
            {item.icon}<span>{item.label}</span>
          </button>)}
        </div>
      </SettingsRow>
      <SettingsRow id="general-theme-color" label="主题色" description={current.name}>
        <div className="settings-swatches" role="radiogroup" aria-label="主题色">
          {THEME_COLOR_OPTIONS.map(theme => {
            const variant = getThemeVariant(theme, appearance.appearance);
            const active = theme.id === appearance.color;
            return <button key={theme.id} type="button" role="radio" aria-checked={active} aria-label={variant.name} title={variant.name}
              className={`settings-swatch${active ? " active" : ""}`} style={{ "--settings-swatch": variant.preview[1] } as React.CSSProperties}
              onClick={() => appearance.onColor(theme.id)}>
              {active ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : null}
            </button>;
          })}
        </div>
      </SettingsRow>
    </SettingsGroup>
    <SettingsGroup title="窗口">
      <SettingsRow id="general-close-to-tray" label="关闭窗口时收进托盘" error={windowError || undefined}
        description={closeToTray === false
          ? "点关闭就退出 ChalkLee，有未保存的文档时会先询问。"
          : "点关闭只是把窗口收进任务栏的通知区域，转换和未保存的文档都照旧；要彻底退出，右键托盘图标选「退出 ChalkLee」。"}>
        <SettingsSwitch checked={closeToTray ?? true} disabled={closeToTray === null || windowSaving} label="关闭窗口时收进托盘" onChange={toggleCloseToTray} />
      </SettingsRow>
    </SettingsGroup>
    <SettingsGroup title="文档默认字体" footnote="文档在“样式 › 正文”里另选过的，以文档为准。">
      <SettingsRow id="general-chinese-font" label="中文字体">
        <AppSelect className="settings-select" label="中文字体" value={chineseFont} options={chineseOptions}
          menuWidth={240} onOpen={loadLocalFonts} onChange={setChalkLeeChineseFont} />
      </SettingsRow>
      <SettingsRow id="general-latin-font" label="英文字体">
        <AppSelect className="settings-select" label="英文字体" value={latinFont} options={latinOptions}
          menuWidth={240} onOpen={loadLocalFonts} onChange={setChalkLeeLatinFont} />
      </SettingsRow>
    </SettingsGroup>
  </div>;
}
