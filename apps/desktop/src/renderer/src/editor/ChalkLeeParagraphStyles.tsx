import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Transaction } from "@tiptap/pm/state";
import { chalkLeeCategoryNumberText, chalkLeeFamiliesWithLatin, type ChalkLeeParagraphLook, type ChalkLeeTextAppearance } from "@chalklee/format";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AppSelect } from "../ui/AppSelect";
import type { AppSelectOption } from "../ui/appSelectBehavior";
import { SettingsSwitch } from "../settings/settingsControls";
import { chineseFontOptions, latinFontOptions } from "../settings/fontOptions";
import {
  CHALKLEE_BODY_FONT_SIZES, CHALKLEE_BODY_LINE_HEIGHTS, chalkLeeBodyFontSizeLabel, chalkLeeBodyLineHeightLabel, chalkLeeShownBody
} from "./bodySettings";
import {
  chalkLeeChineseFontLabel, chalkLeeDocumentChineseFont, chalkLeeDocumentFontFamilies, chalkLeeDocumentLatinFont, chalkLeeLatinFontLabel,
  chalkLeeShownLatinLabel, useChalkLeeChineseFont
} from "./latinFont";
import { useLocalFontFamilies } from "./localFonts";
import { quoteCssFontFamily } from "../../../shared/document/bodyFonts";
import {
  CHALKLEE_PANEL_STYLE_KEYS, CHALKLEE_QUESTION_CARDS, chalkLeeCategoryNumberIn, chalkLeeCategoryNumberTransaction, chalkLeeRoleKeys,
  chalkLeeStyleIsOwn, chalkLeeStyleKeyLabel, chalkLeeStyleLookIn, chalkLeeStylePatchProblem, chalkLeeStyleResetTransaction, chalkLeeStyleTransaction,
  type ChalkLeeCategoryNumberPatch, type ChalkLeeStylePatch
} from "./paragraphStyleEdits";

const CSS = "css";

/** A value the presets do not have, as the document has it, after them. */
const withCurrent = (options: AppSelectOption[], current: string, label: string): AppSelectOption[] =>
  options.some(option => option.value === current) ? options : [...options, { value: current, label }];

const ALIGNMENTS: ReadonlyArray<{ value: NonNullable<ChalkLeeParagraphLook["textAlign"]>; label: string }> = [
  { value: "left", label: "左对齐" }, { value: "center", label: "居中" }, { value: "right", label: "右对齐" }, { value: "justify", label: "两端对齐" }
];

const BORDER_STYLES: ReadonlyArray<{ value: "solid" | "dashed" | "dotted"; label: string }> = [
  { value: "solid", label: "实线" }, { value: "dashed", label: "虚线" }, { value: "dotted", label: "点线" }
];

/** 题类编号的数字怎么写：例1、例1.、例1、、例(1)、例①。 */
const NUMBER_STYLES: ReadonlyArray<{ value: string; label: string }> = [
  { value: "plain", label: "1" }, { value: "dot", label: "1." }, { value: "comma", label: "1、" }, { value: "paren", label: "(1)" }, { value: "circle", label: "①" }
];

const trim = (value: number) => String(Number(value.toFixed(2)));

/**
 * A style's words in the document's “样式”: every paragraph type the document can set apart — 标题 1~6, 正文, the
 * questions' 题干/选项/答案/解析 and any 特殊段落 the document names — listed once, each opening the same four groups
 * of choices. A style is written into the document's style sheet, so every paragraph of that type changes at once,
 * as on a paper: one undoable step each.
 */
export function ChalkLeeParagraphStyles({ editor, body, css, hasQuestions }: {
  editor: Editor;
  /** The body text as shown, which a style choosing no face of its own follows. */
  body: ChalkLeeTextAppearance;
  /** The template's own CSS, whose page-wide faces a style without faces of its own shows. */
  css?: string;
  hasQuestions: boolean;
}) {
  const [, refresh] = useState(0);
  useEffect(() => {
    const update = () => refresh(count => count + 1);
    editor.on("transaction", update);
    return () => { editor.off("transaction", update); };
  }, [editor]);
  const roles = chalkLeeRoleKeys(editor.state.doc);
  // The type the teacher last set opens first; one they never set opens 正文.
  const [picked, setPicked] = useState<string>(() => [...CHALKLEE_PANEL_STYLE_KEYS, ...CHALKLEE_QUESTION_CARDS.flatMap(card => card.keys.map(item => item.key))]
    .find(key => chalkLeeStyleIsOwn(editor.state, key)) ?? "body");
  // The style sheet may lose the key the panel shows — from an undo, or a template taking the document's styles away.
  const key = picked.startsWith("role.") && !roles.includes(picked) ? "body" : picked;
  const apply = (transaction: Transaction | null) => {
    if (!transaction) return;
    editor.view.dispatch(closeHistory(transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
  };
  const patch = (next: ChalkLeeStylePatch) => {
    if (chalkLeeStylePatchProblem(next)) return;
    apply(chalkLeeStyleTransaction(editor.state, key, next));
  };
  const group = (title: string, rows: ReactNode) => <section className="chalklee-inspector-section" aria-label={title}>
    <header><strong>{title}</strong></header>
    <div className="chalklee-property-card">{rows}</div>
  </section>;
  const list = (keys: ReadonlyArray<{ key: string; name: string }>) => keys.map(item => (
    <button key={item.key} type="button" aria-pressed={item.key === key} className="chalklee-property-row chalklee-property-link chalklee-style-row"
      onClick={() => setPicked(item.key)}>
      <span>{item.name}</span>
      <small>{chalkLeeStyleIsOwn(editor.state, item.key) ? "已设" : "跟随模板"}</small>
    </button>
  ));
  return <div className="chalklee-style-panel">
    {group("段落类型", <>
      <p className="chalklee-style-note">改了哪一类，全文这一类一起变；没设的跟随模板。</p>
      {list(CHALKLEE_PANEL_STYLE_KEYS.map(item => ({ key: item, name: chalkLeeStyleKeyLabel(item) })))}
      {roles.length ? list(roles.map(item => ({ key: item, name: chalkLeeStyleKeyLabel(item) }))) : null}
    </>)}
    {hasQuestions ? CHALKLEE_QUESTION_CARDS.map(card => <section key={card.id} className="chalklee-inspector-section" aria-label={card.name}>
      <header><strong>{card.name}</strong></header>
      <div className="chalklee-property-card">{list(card.keys)}</div>
    </section>) : null}
    <StyleDetail key={key} editor={editor} body={body} css={css} styleKey={key} onPatch={patch} onApply={apply} />
  </div>;
}

/** The four groups of choices one paragraph type has: 字体、段落、边框与底色、分页. */
function StyleDetail({ editor, body, css, styleKey, onPatch, onApply }: {
  editor: Editor;
  body: ChalkLeeTextAppearance;
  css?: string;
  styleKey: string;
  onPatch(patch: ChalkLeeStylePatch): void;
  onApply(transaction: Transaction | null): void;
}) {
  const look = chalkLeeStyleLookIn(editor.state, styleKey);
  const own = chalkLeeStyleIsOwn(editor.state, styleKey);
  const name = chalkLeeStyleKeyLabel(styleKey);
  const defaultChinese = useChalkLeeChineseFont();
  const { families: localFamilies, load: loadLocalFonts } = useLocalFontFamilies();
  const families = look.fontFamilies ?? body.fontFamilies;
  const chinese = chalkLeeDocumentChineseFont(families), latin = chalkLeeDocumentLatinFont(families);
  // Faces the template sets on the whole page show through a style that names none of its own.
  const cssFaces = look.fontFamilies ? null : chalkLeeShownBody(body, css).cssFontFaces;
  const cssLatin = Boolean(cssFaces && chalkLeeFamiliesWithLatin(cssFaces, [CSS])[0] !== CSS);
  const chineseValue = cssFaces ? CSS : chinese ?? "default", latinValue = cssLatin ? CSS : latin ?? "default";
  const face = (which: "chinese" | "latin", value: string) => {
    if (value === CSS) return;
    onPatch({ fontFamilies: chalkLeeDocumentFontFamilies(families, which === "chinese" ? { chinese: value === "default" ? null : value } : { latin: value === "default" ? null : value }) });
  };
  const size = look.fontSizePt == null ? "custom" : String(look.fontSizePt);
  const line = look.lineHeight == null ? "custom" : String(look.lineHeight);
  const border = look.border && look.border.style !== "none" ? look.border : null;
  const padding = look.paddingPt;
  const paddingValue = padding ? (padding.top === padding.bottom && padding.left === padding.right && padding.top === padding.left ? padding.top : null) : 0;
  // 一类题的编号（例1、练习1）写在这一类的样式表里，与题干的样式分开设置。
  const category = /^q\.(example|practice|homework)$/.exec(styleKey)?.[1];
  const numbering = category ? chalkLeeCategoryNumberIn(editor.state, category) : null;
  const number = (patch: ChalkLeeCategoryNumberPatch) => {
    if (category) onApply(chalkLeeCategoryNumberTransaction(editor.state, category, patch));
  };

  return <>
    {numbering && category ? <section className="chalklee-inspector-section" aria-label="编号">
      <header><strong>编号</strong></header>
      <div className="chalklee-property-card">
        <p className="chalklee-style-note">这一类题自己从头数，如 {chalkLeeCategoryNumberText(numbering, 1)}、{chalkLeeCategoryNumberText(numbering, 2)}。</p>
        <TextRow label="前缀" styleKey={styleKey} value={numbering.label} placeholder="如 例" onChange={text => number({ label: text || "" })} />
        <div className="chalklee-property-row">
          <span>写法</span>
          <AppSelect className="chalklee-property-select" label={`${name}编号写法`} menuWidth="fit" menuAlign="end" value={numbering.numberStyle}
            options={NUMBER_STYLES} onChange={value => number({ numberStyle: value as typeof numbering.numberStyle })} />
        </div>
        <ToggleRow label="用【】括起" checked={numbering.brackets} onChange={on => number({ brackets: on ? true : null })} />
        <div className="chalklee-property-row">
          <span>前缀颜色</span>
          {numbering.labelColor ? <button type="button" className="chalklee-style-clear" onClick={() => number({ labelColor: null })}>随数字</button> : null}
          <input type="color" className="chalklee-style-color" aria-label={`${name}编号前缀颜色`} value={numbering.labelColor ?? "#c0392b"}
            onChange={event => number({ labelColor: event.currentTarget.value })} />
        </div>
        <div className="chalklee-property-row">
          <span>数字颜色</span>
          {numbering.color ? <button type="button" className="chalklee-style-clear" onClick={() => number({ color: null })}>自动</button> : null}
          <input type="color" className="chalklee-style-color" aria-label={`${name}编号颜色`} value={numbering.color ?? "#113264"}
            onChange={event => number({ color: event.currentTarget.value })} />
        </div>
      </div>
    </section> : null}
    <section className="chalklee-inspector-section" aria-label={name}>
      <header>
        <strong>{name}</strong>
        {own ? <button type="button" className="inspector-subpage-action" title="删掉这一项的设置，回到应用默认的样子；模板的值要再点一次模板才回来"
          onClick={() => onApply(chalkLeeStyleResetTransaction(editor.state, styleKey))}>用默认样式</button> : null}
      </header>
      <div className="chalklee-property-card">
        <div className="chalklee-property-row">
          <span>中文字体</span>
          <AppSelect className="chalklee-property-select" label={`${name}中文字体`} menuWidth={240} menuAlign="end" value={chineseValue}
            options={withCurrent([
              { value: "default", label: "默认", meta: chalkLeeChineseFontLabel(defaultChinese), style: { fontFamily: quoteCssFontFamily(defaultChinese) } },
              ...chineseFontOptions(localFamilies)
            ], chineseValue, cssFaces ? "自定义" : chinese ? chalkLeeChineseFontLabel(chinese) : "默认")}
            onOpen={loadLocalFonts} onChange={value => face("chinese", value)} />
        </div>
        <div className="chalklee-property-row">
          <span>英文字体</span>
          <AppSelect className="chalklee-property-select" label={`${name}英文字体`} menuWidth={240} menuAlign="end" value={latinValue}
            options={withCurrent([
              { value: "default", label: "默认", meta: chalkLeeShownLatinLabel(body.fontFamilies), style: { fontFamily: quoteCssFontFamily(body.fontFamilies[0] ?? "") } },
              ...latinFontOptions(localFamilies).filter(option => option.value !== "auto").map(({ meta: _meta, ...option }) => option)
            ], latinValue, cssLatin ? "自定义" : latin ? chalkLeeLatinFontLabel(latin) : "默认")}
            onOpen={loadLocalFonts} onChange={value => face("latin", value)} />
        </div>
        <div className="chalklee-property-row">
          <span>字号</span>
          <AppSelect className="chalklee-property-select" label={`${name}字号`} menuWidth="fit" menuAlign="end" value={size}
            options={withCurrent(CHALKLEE_BODY_FONT_SIZES.map(item => ({ value: String(item.pt), label: chalkLeeBodyFontSizeLabel(item.pt), ...(item.name ? { meta: `${item.pt} 磅` } : {}) })), size, look.fontSizePt == null ? "默认" : chalkLeeBodyFontSizeLabel(look.fontSizePt))}
            onChange={value => onPatch({ fontSizePt: Number(value) })} />
        </div>
        <ToggleRow label="加粗" checked={look.fontWeight === "bold"} onChange={on => onPatch({ fontWeight: on ? "bold" : null })} />
        <ToggleRow label="斜体" checked={look.italic === true} onChange={on => onPatch({ italic: on ? true : null })} />
        <ToggleRow label="下划线" checked={look.underline === true} onChange={on => onPatch({ underline: on ? true : null })} />
        <div className="chalklee-property-row">
          <span>字色</span>
          {look.color ? <button type="button" className="chalklee-style-clear" onClick={() => onPatch({ color: null })}>自动</button> : null}
          <input type="color" className="chalklee-style-color" aria-label={`${name}字色`} value={look.color ?? "#1c2024"}
            onChange={event => onPatch({ color: event.currentTarget.value })} />
        </div>
      </div>
    </section>
    <section className="chalklee-inspector-section" aria-label="段落">
      <header><strong>段落</strong></header>
      <div className="chalklee-property-card">
        <div className="chalklee-property-row">
          <span>对齐</span>
          <AppSelect className="chalklee-property-select" label={`${name}对齐`} menuWidth="fit" menuAlign="end" value={look.textAlign ?? "default"}
            options={[{ value: "default", label: "跟随版式" }, ...ALIGNMENTS]}
            onChange={value => onPatch({ textAlign: value === "default" ? null : value as NonNullable<ChalkLeeParagraphLook["textAlign"]> })} />
        </div>
        <div className="chalklee-property-row">
          <span>行距</span>
          <AppSelect className="chalklee-property-select" label={`${name}行距`} menuWidth="fit" menuAlign="end" value={line}
            options={withCurrent(CHALKLEE_BODY_LINE_HEIGHTS.map(value => ({ value: String(value), label: chalkLeeBodyLineHeightLabel(value) })), line, look.lineHeight == null ? "默认" : chalkLeeBodyLineHeightLabel(look.lineHeight))}
            onChange={value => onPatch({ lineHeight: Number(value) })} />
        </div>
        <NumberRow label="段前" styleKey={styleKey} field="spaceBeforePt" value={look.spaceBeforePt} onPatch={onPatch} />
        <NumberRow label="段后" styleKey={styleKey} field="spaceAfterPt" value={look.spaceAfterPt} onPatch={onPatch} />
        <NumberRow label="首行缩进" styleKey={styleKey} field="firstLineIndentPt" value={look.firstLineIndentPt} onPatch={onPatch} allowNegative />
        <NumberRow label="左缩进" styleKey={styleKey} field="indentLeftPt" value={look.indentLeftPt} onPatch={onPatch} />
        <NumberRow label="右缩进" styleKey={styleKey} field="indentRightPt" value={look.indentRightPt} onPatch={onPatch} />
      </div>
    </section>
    <section className="chalklee-inspector-section" aria-label="边框与底色">
      <header><strong>边框与底色</strong></header>
      <div className="chalklee-property-card">
        <div className="chalklee-property-row">
          <span>底色</span>
          {look.background ? <button type="button" className="chalklee-style-clear" onClick={() => onPatch({ background: null })}>无色</button> : null}
          <input type="color" className="chalklee-style-color" aria-label={`${name}底色`} value={look.background ?? "#f5f6f8"}
            onChange={event => onPatch({ background: event.currentTarget.value })} />
        </div>
        <ToggleRow label="边框" checked={Boolean(border)} onChange={on => onPatch({ border: on ? { style: "solid", widthPt: .75, color: "#c9ccd2" } : null })} />
        {border ? <>
          <div className="chalklee-property-row">
            <span>线型</span>
            <AppSelect className="chalklee-property-select" label={`${name}边框线型`} menuWidth="fit" menuAlign="end" value={border.style}
              options={BORDER_STYLES} onChange={value => onPatch({ border: { ...border, style: value as typeof border.style } })} />
          </div>
          <NumberRow label="粗细" styleKey={styleKey} field="borderWidth" value={border.widthPt} onPatch={onPatch}
            onChange={value => onPatch({ border: { ...border, widthPt: value } })} />
          <div className="chalklee-property-row">
            <span>线色</span>
            <input type="color" className="chalklee-style-color" aria-label={`${name}边框颜色`} value={border.color}
              onChange={event => onPatch({ border: { ...border, color: event.currentTarget.value } })} />
          </div>
        </> : null}
        <NumberRow label="内边距" styleKey={styleKey} field="padding" value={paddingValue} onPatch={onPatch}
          onChange={value => onPatch({ paddingPt: { top: value, right: value, bottom: value, left: value } })} />
        <NumberRow label="圆角" styleKey={styleKey} field="borderRadiusPt" value={look.borderRadiusPt} onPatch={onPatch} />
      </div>
    </section>
    <section className="chalklee-inspector-section" aria-label="分页">
      <header><strong>分页</strong></header>
      <div className="chalklee-property-card">
        <ToggleRow label="段前分页" checked={look.pageBreakBefore === true} onChange={on => onPatch({ pageBreakBefore: on ? true : null })} />
        <ToggleRow label="与下段同页" checked={look.keepWithNext === true} onChange={on => onPatch({ keepWithNext: on ? true : null })} />
      </div>
    </section>
  </>;
}

function ToggleRow({ label, checked, onChange }: { label: string; checked: boolean; onChange(on: boolean): void }) {
  return <div className="chalklee-property-row">
    <span>{label}</span>
    <SettingsSwitch label={label} checked={checked} onChange={onChange} />
  </div>;
}

/** 一段写下来的字，如题类编号的前缀：边打边写进文档，输入框里的字留到下一次改动。 */
function TextRow({ label, styleKey, value, placeholder, onChange }: {
  label: string;
  styleKey: string;
  value: string;
  placeholder?: string;
  onChange(text: string): void;
}) {
  const [draft, setDraft] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { if (document.activeElement !== input.current) setDraft(value); }, [value]);
  return <div className="chalklee-property-row">
    <span>{label}</span>
    <input ref={input} type="text" className="chalklee-style-text" maxLength={8} aria-label={`${chalkLeeStyleKeyLabel(styleKey)}${label}`}
      value={draft} placeholder={placeholder} onChange={event => { setDraft(event.currentTarget.value); onChange(event.currentTarget.value.trim()); }} />
  </div>;
}

/**
 * A number in points, written by hand. What is typed is kept until it is a number the style sheet allows, so a value
 * half typed (“1” of “12”) never reaches the file; an empty field takes the setting off.
 */
function NumberRow({ label, styleKey, field, value, onPatch, onChange, allowNegative = false }: {
  label: string;
  styleKey: string;
  field: string;
  /** The value shown; `null` for a setting written some way the one field cannot show, as four paddings that differ. */
  value: number | null | undefined;
  onPatch(patch: ChalkLeeStylePatch): void;
  onChange?(value: number): void;
  allowNegative?: boolean;
}) {
  const shown = value == null ? "" : String(value);
  const [draft, setDraft] = useState(shown);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { if (document.activeElement !== input.current) setDraft(shown); }, [shown]);
  const commit = (text: string) => {
    setDraft(text);
    const trimmed = text.trim();
    // A field written through `onChange` sets more than one setting (a frame's width, a padding all round), and an
    // empty one has nothing to say.
    if (onChange) {
      const number = Number(trimmed);
      if (trimmed && Number.isFinite(number) && (allowNegative || number >= 0)) onChange(number);
      return;
    }
    if (!trimmed) { onPatch({ [field]: null } as ChalkLeeStylePatch); return; }
    const number = Number(trimmed);
    if (Number.isFinite(number)) onPatch({ [field]: number } as ChalkLeeStylePatch);
  };
  return <div className="chalklee-property-row">
    <span>{label}</span>
    <span className="chalklee-paper-number-input chalklee-property-input chalklee-style-number" data-unit="pt">
      <input ref={input} type="number" inputMode="decimal" aria-label={`${chalkLeeStyleKeyLabel(styleKey)}${label}`}
        min={allowNegative ? -144 : 0} max={144} step="0.5" value={draft} placeholder="默认"
        onChange={event => commit(event.currentTarget.value)} />
      <small>磅</small>
    </span>
  </div>;
}
