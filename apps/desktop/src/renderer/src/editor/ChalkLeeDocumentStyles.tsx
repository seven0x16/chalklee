import type { Editor } from "@tiptap/core";
import type { ChalkLeeBoxStyle, ChalkLeeDesign, ChalkLeeQuestionNumbering, ChalkLeeTextAppearance } from "@chalklee/format";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronRight, CircleCheck, Hash, Heading, Layers, LayoutTemplate, PencilLine, Pilcrow, Plus, SquareMenu, Trash2, Type, X, type LucideIcon } from "lucide-react";
import { chalkLeeCurrentHeadingPreset } from "../../../shared/document/headingPresets";
import { CHALKLEE_BOX_KEYWORD_LIMIT, CHALKLEE_BOX_KEYWORD_MAX_LENGTH, chalkLeeBoxMatchDescription, chalkLeeLabelKind } from "../../../shared/document/layouts";
import { CHALKLEE_STANDARD_SAMPLE_BOXES } from "../../../shared/document/layoutSample";
import { chalkLeeCurrentQuestionNumberingPreset } from "../../../shared/document/paperPresets";
import { chalkLeeCurrentSolutionPreset } from "../../../shared/document/solutionPresets";
import { SettingsSwitch } from "../settings/settingsControls";
import { ChalkLeeBoxProperties, ChalkLeeStyleAsk } from "./ChalkLeeBoxProperties";
import { ChalkLeeBodyStyles } from "./ChalkLeeBodyStyles";
import { chalkLeeBodyFontSizeLabel, chalkLeeShownBody, type ChalkLeeBodyPatch } from "./bodySettings";
import { chalkLeeChineseFontLabel, chalkLeeDocumentChineseFont, chalkLeeDocumentLatinFont, chalkLeeLatinFontLabel } from "./latinFont";
import { ChalkLeeHeadingStyles } from "./ChalkLeeHeadingStyles";
import { ChalkLeeLayoutGallery, type ChalkLeeDocumentLooks } from "./ChalkLeeLayoutGallery";
import { ChalkLeeParagraphStyles } from "./ChalkLeeParagraphStyles";
import { chalkLeeOwnStyleCount } from "./paragraphStyleEdits";
import { ChalkLeeQuestionNumberingStyles } from "./ChalkLeeQuestionNumbering";
import { ChalkLeeSolutionStyles } from "./ChalkLeeSolutionStyles";
import { useChalkLeeInspector } from "./inspectorContext";
import { arriveAtSubpage, InspectorSubpage } from "./InspectorSubpage";
import type { ChalkLeeEditorLayout } from "./layoutAppearance";
import { parseTemplateBoxKeywords, suggestQuestionBox, TEMPLATE_BOX_NAME_LIMIT, validateTemplateBoxName } from "./templateBoxes";

export type ChalkLeeDocumentStylePart = "layout" | "paragraphs" | "headings" | "body" | "numbers" | "solutions";

export interface ChalkLeeTemplateBoxItem {
  id: string;
  label: string;
  styleLabel: string;
  isDefault: boolean;
  keywords: readonly string[];
}

const TEMPLATE_ASK_PLACEHOLDERS = [
  "描述想要的修改，让 ChalkLee AI 调整模板",
  "让 ChalkLee AI 调整模板",
  "描述想要的模板修改",
  "描述修改"
];

/**
 * “样式” in the document properties: every look of the whole document in one place, each a row naming the look in use
 * that opens its choices on a page of their own over the document's, so the pane stays short and nothing in it moves.
 * 模板 sets them all together; the rows after it change one part of it. In template editing, a top ChalkLee AI field
 * and the template's boxes list (default box + titled box types, with add/rename/delete and transparent match rules)
 * sit right alongside “样式” so every configurable part is visible in one overview.
 */
export function ChalkLeeDocumentStyles({ editor, design, layout, body, documentBody, defaultFonts, onBodyChange, looks, hasQuestions, open, onOpenChange, onHeadingPreview, onNumberingPreview, onNotice, templateBoxes, openBoxId, onOpenBoxChange, onHoverBox, onBoxPreview, onAddTemplateBox, onRenameTemplateBox, onDeleteTemplateBox, onChangeTemplateBoxKeywords }: {
  editor: Editor;
  design: ChalkLeeDesign | undefined;
  layout: ChalkLeeEditorLayout;
  /** The body text as shown, in this computer's default faces where the document chose none. */
  body: ChalkLeeTextAppearance;
  /** The body text as the document saves it, so 正文 tells a face it chose from the computer's default. */
  documentBody: ChalkLeeTextAppearance;
  /** The fonts a body choosing none of its own is shown in, the computer's defaults, for what 默认 is. */
  defaultFonts: readonly string[];
  onBodyChange(patch: ChalkLeeBodyPatch): void;
  /** The whole look, chosen from the layouts. */
  looks?: ChalkLeeDocumentLooks;
  /** Question numbers and answers only matter to a document with questions. */
  hasQuestions: boolean;
  /** The row whose choices show, kept by the editor so they still show when the properties come back. */
  open: ChalkLeeDocumentStylePart | null;
  onOpenChange(open: ChalkLeeDocumentStylePart | null): void;
  onHeadingPreview(css: string | null): void;
  onNumberingPreview(numbering: ChalkLeeQuestionNumbering | null): void;
  onNotice(text: string): void;
  /** Template editing only: all sample boxes listed directly in the overview so each opens in one click. */
  templateBoxes?: readonly ChalkLeeTemplateBoxItem[];
  openBoxId?: string | null;
  onOpenBoxChange?(id: string | null): void;
  onHoverBox?(id: string | null): void;
  onBoxPreview?(boxId: string, style: ChalkLeeBoxStyle | null): void;
  onAddTemplateBox?(options: { label: string; forQuestions: boolean }): void;
  onRenameTemplateBox?(boxId: string, nextLabel: string): void;
  onDeleteTemplateBox?(boxId: string): void;
  onChangeTemplateBoxKeywords?(boxId: string, keywords: readonly string[]): void;
}) {
  const { askAssistant, template } = useChalkLeeInspector();
  const withAsk = (what: string, choices: ReactNode) => <div className="chalklee-look-choices">
    {askAssistant ? <ChalkLeeStyleAsk onAsk={wish => askAssistant(`给${what}设计一个新样式：${wish}`)} /> : null}
    {choices}
  </div>;
  const shownBody = chalkLeeShownBody(documentBody, design?.css), shownSize = shownBody.fontSizePt;
  const ownChinese = chalkLeeDocumentChineseFont(documentBody.fontFamilies), ownLatin = chalkLeeDocumentLatinFont(documentBody.fontFamilies);
  // Faces the document CSS sets on the whole page are what shows, 自定义 as in 正文 itself.
  const fontSummary = shownBody.cssFontFaces ? ["自定义"] : [ownChinese && chalkLeeChineseFontLabel(ownChinese), ownLatin && chalkLeeLatinFontLabel(ownLatin)];
  const bodySummary = [...fontSummary, shownSize != null && chalkLeeBodyFontSizeLabel(shownSize)]
    .filter(Boolean).join(" ") || null;
  const parts: Partial<Record<ChalkLeeDocumentStylePart, { name: string; Icon: LucideIcon; current: string | null | undefined; action?: ReactNode; choices(): ReactNode }>> = {
    ...(looks ? { layout: { name: "模板", Icon: LayoutTemplate, current: looks.current,
      ...(looks.createSample ? { action: <button type="button" className="inspector-subpage-action" title="从空白样式新建一套我的模板" onClick={looks.createSample}>
        <Plus size={13} strokeWidth={2.2} aria-hidden="true" /><span>新建模板</span>
      </button> } : {}),
      choices: () => <ChalkLeeLayoutGallery looks={looks} /> } } : {}),
    paragraphs: { name: "段落样式", Icon: Type, current: chalkLeeOwnStyleCount(layout) ? `${chalkLeeOwnStyleCount(layout)} 种自设` : null,
      choices: () => <ChalkLeeParagraphStyles editor={editor} body={documentBody} css={design?.css} hasQuestions={hasQuestions} /> },
    headings: { name: "标题", Icon: Heading, current: chalkLeeCurrentHeadingPreset(design?.css)?.name,
      choices: () => withAsk("标题", <ChalkLeeHeadingStyles editor={editor} design={design} layout={layout} body={body} onPreview={onHeadingPreview} onNotice={onNotice} />) },
    body: { name: "正文", Icon: Pilcrow, current: bodySummary,
      choices: () => <ChalkLeeBodyStyles body={documentBody} defaultFonts={defaultFonts} css={design?.css} onChange={onBodyChange} /> },
    ...(hasQuestions ? {
      numbers: { name: "题号", Icon: Hash, current: chalkLeeCurrentQuestionNumberingPreset(layout.questionNumbering, design?.css)?.name,
        choices: () => withAsk("题号", <ChalkLeeQuestionNumberingStyles editor={editor} numbering={layout.questionNumbering} css={design?.css} onPreview={onNumberingPreview} />) },
      solutions: { name: "答案解析", Icon: CircleCheck, current: chalkLeeCurrentSolutionPreset(design?.css)?.name,
        choices: () => withAsk("答案和解析", <ChalkLeeSolutionStyles editor={editor} />) }
    } : {})
  };
  const shown = open && parts[open] ? open : null;
  const openBox = openBoxId && templateBoxes ? templateBoxes.find(box => box.id === openBoxId) ?? null : null;
  useEffect(() => { if (open && !shown) onOpenChange(null); }, [open, shown, onOpenChange]);
  const rows = useRef<Partial<Record<ChalkLeeDocumentStylePart, HTMLButtonElement | null>>>({});
  const boxRows = useRef<Record<string, HTMLButtonElement | null>>({});
  const subpage = useRef<HTMLDivElement>(null);
  const boxSubpage = useRef<HTMLDivElement>(null);
  // Where keyboard focus goes once the page has changed: into the opened page, or back to the row it came from.
  const moved = useRef<"in" | ChalkLeeDocumentStylePart | null>(null);
  const boxMoved = useRef<"in" | string | null>(null);
  useLayoutEffect(() => {
    const to = moved.current;
    moved.current = null;
    if (to === "in") arriveAtSubpage(subpage.current);
    else if (to) rows.current[to]?.focus({ preventScroll: true });
  }, [shown]);
  useLayoutEffect(() => {
    const to = boxMoved.current;
    boxMoved.current = null;
    if (to === "in") arriveAtSubpage(boxSubpage.current);
    else if (to) boxRows.current[to]?.focus({ preventScroll: true });
  }, [openBox?.id]);
  const back = () => {
    if (subpage.current?.contains(document.activeElement)) moved.current = shown;
    onOpenChange(null);
  };
  const backBox = () => {
    if (boxSubpage.current?.contains(document.activeElement) && openBox) boxMoved.current = openBox.id;
    onOpenBoxChange?.(null);
  };
  const existingBoxLabels = (templateBoxes ?? []).map(box => box.label);
  const row = (part: ChalkLeeDocumentStylePart) => {
    const { name, Icon, current } = parts[part]!;
    return <button key={part} ref={element => { rows.current[part] = element; }} type="button" className="chalklee-property-row chalklee-property-link"
      onClick={() => { moved.current = "in"; onOpenChange(part); }}>
      <Icon size={16} strokeWidth={1.75} aria-hidden="true" /><span>{name}</span>
      {/* A look ChalkLee AI wrote, or one level formatted by hand, is none of the choices. */}
      <small>{current ?? "自定义"}</small>
      <ChevronRight size={14} aria-hidden="true" />
    </button>;
  };
  return <>
    {template && askAssistant ? <div className="chalklee-template-ask">
      <ChalkLeeStyleAsk placeholders={TEMPLATE_ASK_PLACEHOLDERS} label="描述想要的修改，由 ChalkLee AI 调整模板"
        onAsk={wish => askAssistant(`调整当前模板样式：${wish}`)} />
    </div> : null}
    <section className="chalklee-property-group chalklee-document-styles" aria-label="样式">
      <header>样式</header>
      <div className="chalklee-property-card">
        {parts.layout ? row("layout") : null}
        {row("paragraphs")}
        {row("headings")}
        {row("body")}
        {parts.numbers ? row("numbers") : null}
        {parts.solutions ? row("solutions") : null}
      </div>
      {shown ? <InspectorSubpage ref={subpage} page="document" title={parts[shown]!.name} action={parts[shown]!.action} onBack={back}>{parts[shown]!.choices()}</InspectorSubpage> : null}
    </section>
    {templateBoxes?.length ? <section className="chalklee-property-group chalklee-template-boxes" aria-label="盒子">
      <header>盒子</header>
      <div className="chalklee-property-card">
        {templateBoxes.map(box => (
          <button key={box.id} ref={element => { boxRows.current[box.id] = element; }} type="button" className="chalklee-property-row chalklee-property-link"
            title={chalkLeeBoxMatchDescription(box.label, box.isDefault, box.keywords)}
            onMouseEnter={() => onHoverBox?.(box.id)} onMouseLeave={() => onHoverBox?.(null)}
            onFocus={() => onHoverBox?.(box.id)} onBlur={() => onHoverBox?.(null)}
            onClick={() => { onHoverBox?.(null); boxMoved.current = "in"; onOpenBoxChange?.(box.id); }}>
            {box.isDefault ? <Layers size={16} strokeWidth={1.75} aria-hidden="true" /> : <SquareMenu size={16} strokeWidth={1.75} aria-hidden="true" />}
            <span>{box.label}</span>
            <small>{box.styleLabel}</small>
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        ))}
        {onAddTemplateBox ? <TemplateBoxCreator existingLabels={existingBoxLabels} onAdd={onAddTemplateBox} /> : null}
      </div>
      {openBox ? <InspectorSubpage ref={boxSubpage} page="document" title={openBox.label} onBack={backBox}>
        <TemplateBoxSubpageHeader box={openBox} existingLabels={existingBoxLabels}
          onRename={onRenameTemplateBox ? next => onRenameTemplateBox(openBox.id, next) : undefined}
          onDelete={onDeleteTemplateBox ? () => onDeleteTemplateBox(openBox.id) : undefined}
          onChangeKeywords={onChangeTemplateBoxKeywords ? next => onChangeTemplateBoxKeywords(openBox.id, next) : undefined} />
        <ChalkLeeBoxProperties key={openBox.id} editor={editor} boxId={openBox.id}
          onPreview={style => onBoxPreview?.(openBox.id, style)} onNotice={onNotice} />
      </InspectorSubpage> : null}
    </section> : null}
  </>;
}

/** Shows how a box type matches document boxes on template apply, with editable keywords and rename/delete for named box types. */
function TemplateBoxSubpageHeader({ box, existingLabels, onRename, onDelete, onChangeKeywords }: {
  box: ChalkLeeTemplateBoxItem;
  existingLabels: readonly string[];
  onRename?(nextLabel: string): void;
  onDelete?(): void;
  onChangeKeywords?(keywords: readonly string[]): void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(box.label);
  const [error, setError] = useState<string | null>(null);
  const [addingKeyword, setAddingKeyword] = useState(false);
  const [keywordDraft, setKeywordDraft] = useState("");
  const keywordInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setRenaming(false); setDraft(box.label); setError(null);
    setAddingKeyword(false); setKeywordDraft("");
  }, [box.id, box.label]);
  useLayoutEffect(() => { if (addingKeyword) keywordInputRef.current?.focus(); }, [addingKeyword]);

  const commit = () => {
    const trimmed = draft.replace(/\s+/g, " ").trim();
    if (trimmed === box.label) { setRenaming(false); setError(null); return; }
    const problem = validateTemplateBoxName(trimmed, existingLabels, box.label);
    if (problem) { setError(problem); return; }
    setRenaming(false);
    setError(null);
    onRename?.(trimmed);
  };
  const commitKeyword = () => {
    const added = parseTemplateBoxKeywords(keywordDraft);
    setKeywordDraft("");
    setAddingKeyword(false);
    if (!added.length) return;
    onChangeKeywords?.([...box.keywords, ...added]);
  };
  const removeKeyword = (word: string) => {
    onChangeKeywords?.(box.keywords.filter(item => item !== word));
  };

  return (
    <div className="chalklee-template-box-meta">
      <div className="chalklee-property-card">
        {!box.isDefault && (onRename || onDelete) ? (
          renaming ? (
            <form className="chalklee-template-box-rename-form" onSubmit={event => { event.preventDefault(); commit(); }}>
              <input value={draft} maxLength={TEMPLATE_BOX_NAME_LIMIT} autoFocus aria-label="盒子标题"
                onFocus={event => event.currentTarget.select()}
                onChange={event => { setDraft(event.target.value); setError(null); }}
                onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setRenaming(false); setDraft(box.label); setError(null); } }} />
              <button type="submit" aria-label="确认改名" title="确认改名"><Check size={14} /></button>
              <button type="button" aria-label="取消改名" title="取消" onClick={() => { setRenaming(false); setDraft(box.label); setError(null); }}><X size={14} /></button>
            </form>
          ) : (
            <div className="chalklee-property-row chalklee-template-box-actions-row">
              <SquareMenu size={16} strokeWidth={1.75} aria-hidden="true" />
              <span>{box.label}</span>
              {onRename ? <button type="button" className="chalklee-template-box-action" title="修改盒子标题" onClick={() => { setDraft(box.label); setError(null); setRenaming(true); }}>
                <PencilLine size={13} aria-hidden="true" />改名
              </button> : null}
              {onDelete ? <button type="button" className="chalklee-template-box-action danger" title="从模板删除这种盒子（这类标题将改用默认盒子）" onClick={onDelete}>
                <Trash2 size={13} aria-hidden="true" />删除
              </button> : null}
            </div>
          )
        ) : null}
        {error ? <p className="chalklee-template-box-error" role="alert">{error}</p> : null}
        {box.isDefault ? (
          <p className="chalklee-template-box-rule">{chalkLeeBoxMatchDescription(box.label, true)}</p>
        ) : (
          <div className="chalklee-template-box-keywords">
            <span className="chalklee-template-box-keywords-caption">
              {box.keywords.length ? `套用时自动匹配标题为“${box.label}”或含以下词的盒子` : `套用时仅匹配标题为“${box.label}”的盒子`}
            </span>
            <div className="chalklee-template-box-keyword-list">
              {box.keywords.map(word => (
                <span key={word} className="chalklee-template-box-keyword-chip">
                  <span>{word}</span>
                  {onChangeKeywords ? <button type="button" aria-label={`移除关键词“${word}”`} title={`移除“${word}”`} onClick={() => removeKeyword(word)}>
                    <X size={11} aria-hidden="true" />
                  </button> : null}
                </span>
              ))}
              {onChangeKeywords && box.keywords.length < CHALKLEE_BOX_KEYWORD_LIMIT ? (
                addingKeyword ? (
                  <input ref={keywordInputRef} className="chalklee-template-box-keyword-input" value={keywordDraft}
                    maxLength={CHALKLEE_BOX_KEYWORD_MAX_LENGTH * 3}
                    aria-label="添加匹配关键词" placeholder="关键词，回车添加"
                    onChange={event => setKeywordDraft(event.target.value)}
                    onBlur={commitKeyword}
                    onKeyDown={event => {
                      if (event.key === "Enter") { event.preventDefault(); commitKeyword(); }
                      else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setKeywordDraft(""); setAddingKeyword(false); }
                    }} />
                ) : (
                  <button type="button" className="chalklee-template-box-keyword-add" title="添加更多可匹配的标题关键词（支持顿号或逗号分隔多个）" onClick={() => setAddingKeyword(true)}>
                    <Plus size={11} aria-hidden="true" />添加词
                  </button>
                )
              ) : null}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Inline creator at the foot of the template's 盒子 card: type any title or one-click a missing standard role. */
function TemplateBoxCreator({ existingLabels, onAdd }: {
  existingLabels: readonly string[];
  onAdd(options: { label: string; forQuestions: boolean }): void;
}) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [forQuestions, setForQuestions] = useState(false);
  const [manualToggle, setManualToggle] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { if (open) inputRef.current?.focus(); }, [open]);

  const existingKinds = new Set(existingLabels.map(item => chalkLeeLabelKind(item)).filter(Boolean));
  const missingStandard = CHALKLEE_STANDARD_SAMPLE_BOXES.filter(item => !existingLabels.includes(item.label) && !existingKinds.has(item.kind));

  const reset = () => { setOpen(false); setLabel(""); setForQuestions(false); setManualToggle(false); setError(null); };
  const submit = () => {
    const problem = validateTemplateBoxName(label, existingLabels);
    if (problem) { setError(problem); return; }
    const cleaned = label.replace(/\s+/g, " ").trim();
    reset();
    onAdd({ label: cleaned, forQuestions });
  };

  if (!open) {
    return (
      <button type="button" className="chalklee-property-row chalklee-property-link chalklee-option-add" onClick={() => setOpen(true)}>
        <Plus size={15} strokeWidth={2} aria-hidden="true" />
        <span>添加盒子类型</span>
      </button>
    );
  }
  return (
    <form className="chalklee-template-box-creator" onSubmit={event => { event.preventDefault(); submit(); }}
      onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); reset(); } }}>
      <input ref={inputRef} value={label} maxLength={TEMPLATE_BOX_NAME_LIMIT} aria-label="新盒子标题"
        placeholder="输入标题，如“实验步骤”“压轴题”"
        onChange={event => {
          const next = event.target.value;
          setLabel(next);
          setError(null);
          if (!manualToggle) setForQuestions(suggestQuestionBox(next));
        }} />
      {missingStandard.length ? (
        <div className="chalklee-template-box-presets" aria-label="常用盒子类型">
          {missingStandard.map(item => (
            <button key={item.label} type="button" onClick={() => { reset(); onAdd({ label: item.label, forQuestions: item.forQuestions }); }}>
              <Plus size={11} aria-hidden="true" />{item.label}
            </button>
          ))}
        </div>
      ) : null}
      <div className="chalklee-property-row chalklee-template-box-creator-option" title="用来框住题目时打开，可设置单独编号（如例1）和专属答案解析样式">
        <span>用于装题目</span>
        <SettingsSwitch label="用于装题目" checked={forQuestions} onChange={value => { setManualToggle(true); setForQuestions(value); }} />
      </div>
      {error ? <p className="chalklee-template-box-error" role="alert">{error}</p> : null}
      <div className="chalklee-template-box-creator-actions">
        <button type="button" className="is-quiet" onClick={reset}>取消</button>
        <button type="submit" className="primary" disabled={!label.trim()}>添加</button>
      </div>
    </form>
  );
}
