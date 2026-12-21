import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { NodeSelection, TextSelection, type Transaction } from "@tiptap/pm/state";
import { Check, ChevronDown, Code2, X } from "lucide-react";
import { convertLatexToMarkup, type MathfieldElement } from "mathlive";
import { useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from "react";
import { chalkLeeInlineMathEditingKey, chalkLeeInlineMathEditingPlugin, chalkLeeInlineMathSelectedSource } from "./inlineMathEditing";
import {
  CHALKLEE_FLUSH_PENDING_EDITOR_DRAFTS_EVENT, CHALKLEE_MATH_EDIT_REQUEST_EVENT, CHALKLEE_MATH_HOST_ATTRIBUTE, CHALKLEE_PENDING_EDITOR_DRAFT_EVENT,
  chalkLeeInlineMathKeyAction, chalkLeeMathCommitTransaction, chalkLeeMathDraftIsPending, chalkLeeMathEditorKeyAction, chalkLeeMathEditorShouldStopKeyPropagation, chalkLeeMathPopoverPosition,
  chalkLeeMathTarget, mapChalkLeeMathTarget, readChalkLeeMathFieldValue, setChalkLeeMathFieldValue,
  type ChalkLeeMathEditRequest, type ChalkLeeMathTarget
} from "./mathEditing";

// The stylesheet serves the bundled fonts. Set this before creating a math field.
const mathField = globalThis.customElements?.get("math-field") as typeof MathfieldElement | undefined;
if (mathField) mathField.fontsDirectory = null;

/** `inPlace`: an inline formula, written in the line itself; `replaced`: selected text the new formula starts from and replaces. */
type Session = { key: string; target: ChalkLeeMathTarget; initialLatex: string; inPlace: boolean; replaced: { from: number; to: number } | null };

/** One editor per document, outside paper zoom and ProseMirror's editable DOM. */
export function ChalkLeeMathEditingHost({ editor, active, onSave, onNotice }: {
  editor: Editor; active: boolean; onSave(): void; onNotice(message: string): void;
}) {
  const [session, setSession] = useState<Session | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const draftRef = useRef("");
  const readDraftRef = useRef<(() => string) | null>(null);
  const callbacks = useRef({ finish, open });
  callbacks.current = { finish, open };

  function notify(pending: boolean, key = sessionRef.current?.key) {
    if (key && !editor.isDestroyed) editor.view.dom.dispatchEvent(new CustomEvent(CHALKLEE_PENDING_EDITOR_DRAFT_EVENT, { detail: { key, pending } }));
  }

  function finish(apply: boolean, focus: boolean, value = readDraftRef.current?.() ?? draftRef.current, side: "after" | "before" = "after") {
    const current = sessionRef.current;
    if (!current || editor.isDestroyed) return;
    sessionRef.current = null;
    setSession(null);
    // A formula emptied is removed, as deleting its last character in the line would.
    const transaction = apply ? chalkLeeMathCommitTransaction(editor.state, current.target, value, focus, { side, removeEmpty: true }) : null;
    if (transaction) {
      transaction.setMeta(chalkLeeInlineMathEditingKey, null);
      editor.view.dispatch(focus ? transaction.scrollIntoView() : transaction);
      if (transaction.docChanged) editor.view.dispatch(closeHistory(editor.state.tr));
    } else {
      if (apply && value.trim()) onNotice("原公式位置已变化，请重新选择位置后编辑");
      const clear = editor.state.tr.setMeta(chalkLeeInlineMathEditingKey, null);
      if (focus) {
        const target = current.target;
        const node = target.kind === "edit" ? editor.state.doc.nodeAt(target.position) : null;
        // Leaving a formula in the line puts the caret beside it, so typing goes on instead of replacing it.
        const selection = target.kind === "edit" && node?.type.name === target.nodeType
          ? current.inPlace ? TextSelection.create(editor.state.doc, side === "before" ? target.position : target.position + node.nodeSize)
            : NodeSelection.create(editor.state.doc, target.position)
          : target.bookmark.resolve(editor.state.doc);
        clear.setSelection(selection);
      }
      if (chalkLeeInlineMathEditingKey.getState(editor.state) || focus) editor.view.dispatch(clear);
    }
    notify(false, current.key);
    if (focus) window.requestAnimationFrame(() => { if (!editor.isDestroyed && activeRef.current) editor.view.focus(); });
  }

  function open(request: ChalkLeeMathEditRequest) {
    if (!active) return;
    finish(true, false);
    // Asking for a formula while one is selected edits it instead of writing a new one over it.
    const selection = editor.state.selection;
    if (request.kind === "insert-inline" && selection instanceof NodeSelection && selection.node.type.name === "mathInline") request = { kind: "edit", position: selection.from };
    const target = chalkLeeMathTarget(editor.state, request);
    if (!target) return;
    const inPlace = target.kind === "insert-inline" || (target.kind === "edit" && target.nodeType === "mathInline");
    // Text selected before asking for a formula is its starting source, as when a formula was typed as plain text.
    const selected = inPlace && target.kind === "insert-inline" ? chalkLeeInlineMathSelectedSource(editor.state) : null;
    const initialLatex = target.kind === "edit" ? target.originalLatex : selected?.text ?? "";
    const next = { key: `math_${crypto.randomUUID()}`, target, initialLatex, inPlace, replaced: selected ? { from: selected.from, to: selected.to } : null };
    draftRef.current = initialLatex;
    sessionRef.current = next;
    setSession(next);
  }

  // The field written in the line is shown by a decoration; nothing enters the document until the formula is done.
  useLayoutEffect(() => {
    if (editor.isDestroyed) return;
    editor.registerPlugin(chalkLeeInlineMathEditingPlugin());
    const dom = editor.view.dom;
    dom.setAttribute(CHALKLEE_MATH_HOST_ATTRIBUTE, "");
    return () => {
      dom.removeAttribute(CHALKLEE_MATH_HOST_ATTRIBUTE);
      if (!editor.isDestroyed) editor.unregisterPlugin(chalkLeeInlineMathEditingKey);
    };
  }, [editor]);

  useLayoutEffect(() => {
    const dom = editor.view.dom;
    const request = (event: Event) => callbacks.current.open((event as CustomEvent<ChalkLeeMathEditRequest>).detail);
    const flush = () => callbacks.current.finish(true, active);
    const map = ({ transaction }: { transaction: Transaction }) => {
      const current = sessionRef.current;
      if (!current || !transaction.docChanged) return;
      const target = mapChalkLeeMathTarget(current.target, transaction);
      if (target) current.target = target;
      else callbacks.current.finish(false, false);
    };
    dom.addEventListener(CHALKLEE_MATH_EDIT_REQUEST_EVENT, request);
    dom.addEventListener(CHALKLEE_FLUSH_PENDING_EDITOR_DRAFTS_EVENT, flush);
    editor.on("transaction", map);
    return () => {
      dom.removeEventListener(CHALKLEE_MATH_EDIT_REQUEST_EVENT, request);
      dom.removeEventListener(CHALKLEE_FLUSH_PENDING_EDITOR_DRAFTS_EVENT, flush);
      editor.off("transaction", map);
    };
  }, [editor, active]);

  useEffect(() => { if (!active) callbacks.current.finish(true, false); }, [active]);

  if (!session) return null;
  const target = session.target;
  if (session.inPlace) {
    return <InlineMathSession key={session.key} editor={editor} sessionKey={session.key} initialLatex={session.initialLatex}
      editing={target.kind === "edit"} replaced={session.replaced} caret={target.kind === "edit" ? target.caret ?? "end" : "end"}
      position={() => {
        const current = sessionRef.current?.target;
        if (!current) return null;
        return current.kind === "edit" ? current.position : current.bookmark.resolve(editor.state.doc).from;
      }}
      readDraftRef={readDraftRef}
      onChange={value => {
        if (sessionRef.current?.key !== session.key) return;
        draftRef.current = value;
        notify(chalkLeeMathDraftIsPending(value, session.initialLatex));
      }}
      onCommit={(value, focus, side) => finish(true, focus, value, side)} onCancel={() => finish(false, true)} onSave={onSave} />;
  }
  const inline = target.kind === "insert-inline" || (target.kind === "edit" && target.nodeType === "mathInline");
  return <MathEditorPanel key={session.key} initialLatex={session.initialLatex} inline={inline} inserting={target.kind !== "edit"} readDraftRef={readDraftRef}
    getAnchor={() => {
      const current = sessionRef.current?.target;
      if (!current || editor.isDestroyed) return null;
      if (current.kind === "edit") {
        const dom = editor.view.nodeDOM(current.position) as HTMLElement | null;
        if (dom?.getBoundingClientRect) return dom.getBoundingClientRect();
      }
      const position = current.kind === "insert-block" ? current.position : current.bookmark.resolve(editor.state.doc).from;
      return editor.view.coordsAtPos(position);
    }}
    getText={() => {
      const current = sessionRef.current?.target;
      if (!current || editor.isDestroyed) return null;
      if (current.kind === "edit") {
        const dom = editor.view.nodeDOM(current.position);
        if (dom instanceof Element) return dom;
      }
      const position = current.kind === "insert-block" ? current.position : current.bookmark.resolve(editor.state.doc).from;
      const { node } = editor.view.domAtPos(position);
      return node instanceof Element ? node : node.parentElement;
    }}
    onChange={value => {
      if (sessionRef.current?.key !== session.key) return;
      draftRef.current = value;
      notify(chalkLeeMathDraftIsPending(value, session.initialLatex));
    }}
    onCommit={(value, focus) => finish(true, focus, value)} onCancel={() => finish(false, true)} onSave={onSave} />;
}

const structures = [
  { label: "分数", preview: "\\frac{a}{b}", latex: "\\frac{#0}{#?}" },
  { label: "根式", preview: "\\sqrt{x}", latex: "\\sqrt{#0}" },
  { label: "上标", preview: "x^n", latex: "#0^{#?}" },
  { label: "下标", preview: "a_n", latex: "#0_{#?}" },
  { label: "绝对值", preview: "\\left|x\\right|", latex: "\\left|#0\\right|" },
  { label: "方程组", preview: "\\begin{cases}x\\\\y\\end{cases}", latex: "\\begin{cases}#0\\\\#?\\end{cases}" }
].map(item => ({ ...item, markup: convertLatexToMarkup(item.preview) }));

const symbols = [
  ["正负", "\\pm", "±"], ["乘号", "\\times", "×"], ["除号", "\\div", "÷"], ["不等于", "\\ne", "≠"],
  ["小于等于", "\\le", "≤"], ["大于等于", "\\ge", "≥"], ["圆周率", "\\pi", "π"], ["度", "^{\\circ}", "°"],
  ["无穷大", "\\infty", "∞"], ["箭头", "\\to", "→"], ["空格", "\\quad", "␣"],
  ["阿尔法", "\\alpha", "α"], ["贝塔", "\\beta", "β"], ["西塔", "\\theta", "θ"], ["德尔塔", "\\Delta", "Δ"],
  ["角", "\\angle", "∠"], ["垂直", "\\perp", "⊥"], ["平行", "\\parallel", "∥"], ["属于", "\\in", "∈"],
  ["求和", "\\sum_{#?}^{#?}", "∑"], ["积分", "\\int_{#?}^{#?}", "∫"]
];

let mathFacesSheet: CSSStyleSheet | null | undefined;

/**
 * A field being edited sets its words in the faces of the text the formula is in, and so Chinese written outside
 * \text, as the formula shows it once it is done (`chineseAsText`): the field's own math faces, in its shadow root,
 * have no Chinese and would leave it to the system's sans-serif.
 */
function withTextFaces(field: MathfieldElement, text: Element | null) {
  if (!text) return;
  const faces = getComputedStyle(text).fontFamily;
  field.style.setProperty("--text-font-family", faces);
  field.style.setProperty("--chalklee-chinese-font", faces);
  try {
    if (mathFacesSheet === undefined) {
      mathFacesSheet = new CSSStyleSheet();
      mathFacesSheet.replaceSync(".ML__cmr, .ML__mathbf { font-family: KaTeX_Main, var(--chalklee-chinese-font, serif); } .ML__mathit { font-family: KaTeX_Math, var(--chalklee-chinese-font, serif); }");
    }
    const root = field.shadowRoot;
    if (root && mathFacesSheet && !root.adoptedStyleSheets.includes(mathFacesSheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, mathFacesSheet];
  } catch { mathFacesSheet = null; }
}

function MathEditorPanel({ initialLatex, inline, inserting, readDraftRef, getAnchor, getText, onChange, onCommit, onCancel, onSave }: {
  initialLatex: string; inline: boolean; inserting: boolean;
  readDraftRef: MutableRefObject<(() => string) | null>;
  getAnchor(): { left: number; top: number; bottom: number } | null;
  /** The text the formula is in, for its faces. */
  getText(): Element | null;
  onChange(value: string): void; onCommit(value: string, focus: boolean): void; onCancel(): void; onSave(): void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<MathfieldElement | null>(null);
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);
  const sourceToggleRef = useRef<HTMLButtonElement>(null);
  const lastSurface = useRef<"visual" | "source">("visual");
  const syncedVisual = useRef({ source: initialLatex, canonical: "" });
  const [draft, setDraft] = useState(initialLatex);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [symbolsOpen, setSymbolsOpen] = useState(false);
  const current = useRef({ draft, getAnchor, onCommit, onCancel, readDraft });
  current.current = { draft, getAnchor, onCommit, onCancel, readDraft };
  const id = useRef(`chalklee-math-${crypto.randomUUID()}`).current;

  function readDraft() {
    if (lastSurface.current === "source" && sourceRef.current) return sourceRef.current.value;
    if (!fieldRef.current) return current.current.draft;
    const value = readChalkLeeMathFieldValue(fieldRef.current);
    // Merely opening a formula must not normalize or discard its original source.
    return value === syncedVisual.current.canonical ? syncedVisual.current.source : value;
  }

  function syncVisual(value: string) {
    if (!fieldRef.current) return;
    setChalkLeeMathFieldValue(fieldRef.current, value);
    syncedVisual.current = { source: value, canonical: readChalkLeeMathFieldValue(fieldRef.current) };
  }

  const change = (value: string) => { current.current.draft = value; setDraft(value); onChange(value); };
  useLayoutEffect(() => {
    const panel = panelRef.current, field = fieldRef.current;
    if (!panel || !field) return;
    readDraftRef.current = () => current.current.readDraft();
    panel.popover = "manual";
    panel.showPopover();
    field.mathVirtualKeyboardPolicy = "manual";
    field.menuItems = [];
    field.popoverPolicy = "off";
    field.setAttribute("placeholder", "\\text{输入公式}");
    withTextFaces(field, getText());
    syncVisual(initialLatex);
    const position = () => {
      const anchor = current.current.getAnchor();
      if (!anchor) return;
      const rect = chalkLeeMathPopoverPosition(anchor, { width: window.innerWidth, height: window.innerHeight }, panel.offsetHeight || 340);
      Object.assign(panel.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, maxHeight: `${rect.maxHeight}px` });
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(panel);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    const outside = (event: PointerEvent) => {
      if (!event.composedPath().includes(panel)) current.current.onCommit(current.current.readDraft(), false);
    };
    document.addEventListener("pointerdown", outside, true);
    const focusOut = (event: Event) => {
      event.preventDefault();
      if ((event as CustomEvent<{ direction: string }>).detail.direction === "backward") panel.querySelector<HTMLButtonElement>(".chalklee-math-more-symbols")?.focus();
      else sourceToggleRef.current?.focus();
    };
    field.addEventListener("focus-out", focusOut);
    const frame = window.requestAnimationFrame(() => { field.focus(); field.position = field.lastOffset; });
    return () => {
      readDraftRef.current = null;
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      document.removeEventListener("pointerdown", outside, true);
      field.removeEventListener("focus-out", focusOut);
      if (panel.matches(":popover-open")) panel.hidePopover();
    };
  }, []);

  function insert(latex: string) {
    const field = fieldRef.current;
    if (!field) return;
    // Source mode keeps its own text selection; visual mode keeps MathLive's cursor.
    if (lastSurface.current === "source" && sourceRef.current) {
      const source = sourceRef.current;
      const from = source.selectionStart, to = source.selectionEnd;
      const selected = source.value.slice(from, to);
      const fragment = latex.replace(/#0/g, () => selected).replace(/#\?/g, "");
      const value = source.value.slice(0, from) + fragment + source.value.slice(to);
      change(value);
      syncVisual(value);
      window.requestAnimationFrame(() => {
        source.focus();
        const empty = fragment.indexOf("{}");
        const caret = from + (empty >= 0 ? empty + 1 : fragment.length);
        source.setSelectionRange(caret, caret);
      });
      return;
    }
    field.insert(latex, { format: "latex", selectionMode: "placeholder", focus: true, feedback: false });
    change(readDraft());
  }

  return <div ref={panelRef} id={id} className="chalklee-math-editor" role="dialog" aria-labelledby={`${id}-title`}
    onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as globalThis.Node)) onCommit(readDraft(), false);
    }}
    onKeyDownCapture={event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault(); event.stopPropagation(); onSave();
      }
    }}
    onKeyDown={event => {
      if (chalkLeeMathEditorShouldStopKeyPropagation(event.nativeEvent)) event.stopPropagation();
      if (event.key === "Escape" && !event.nativeEvent.isComposing && event.keyCode !== 229) {
        event.preventDefault(); onCancel();
      }
    }}>
    <div className="chalklee-math-editor-header">
      <strong id={`${id}-title`}>{inserting ? "插入公式" : "编辑公式"}</strong>
      <span className="chalklee-math-kind">{inline ? "行内公式" : "独立公式"}</span>
      <button type="button" className="chalklee-math-close" aria-label="取消公式编辑" title="取消（Esc）" onClick={onCancel}><X size={16} /></button>
    </div>
    <div className="chalklee-math-structures" role="group" aria-label="常用公式结构">
      {structures.map(item => <button key={item.label} type="button" aria-label={`插入${item.label}`} title={item.label}
        onMouseDown={event => event.preventDefault()} onClick={() => insert(item.latex)}>
        <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: item.markup }} /><span>{item.label}</span>
      </button>)}
    </div>
    <div className="chalklee-math-symbols" role="group" aria-label="常用数学符号">
      {symbols.slice(0, symbolsOpen ? symbols.length : 11).map(([label, latex, glyph]) => <button key={label} type="button" aria-label={`插入${label}`} title={label}
        onMouseDown={event => event.preventDefault()} onClick={() => insert(latex)}>{glyph}</button>)}
      <button type="button" className="chalklee-math-more-symbols" aria-label={symbolsOpen ? "收起更多符号" : "更多数学符号"} aria-expanded={symbolsOpen}
        onMouseDown={event => event.preventDefault()} onClick={() => setSymbolsOpen(!symbolsOpen)}><ChevronDown size={14} /></button>
    </div>
    <math-field ref={element => { fieldRef.current = element as MathfieldElement | null; }}
      aria-label="可视化公式输入" aria-describedby={`${id}-hint`} tabIndex={0}
      onFocus={() => { lastSurface.current = "visual"; }}
      onInput={() => change(readDraft())}
      onKeyDownCapture={event => {
        const field = fieldRef.current;
        if (field?.mode === "latex" && !event.metaKey && !event.ctrlKey) return;
        const action = chalkLeeMathEditorKeyAction(event.nativeEvent, "visual");
        if (!action) return;
        event.preventDefault(); event.stopPropagation();
        if (action === "cancel") onCancel();
        else if (!inserting || readDraft().trim()) onCommit(readDraft(), true);
      }} />
    <div className="chalklee-math-input-hint" id={`${id}-hint`}>直接输入公式，Tab 切换占位 · Alt+Enter 添加方程组行</div>
    <button ref={sourceToggleRef} type="button" className="chalklee-math-source-toggle" aria-expanded={sourceOpen} aria-controls={`${id}-source`}
      onClick={() => {
        setSourceOpen(!sourceOpen);
        window.requestAnimationFrame(() => { if (!sourceOpen) sourceRef.current?.focus(); else fieldRef.current?.focus(); });
      }}><Code2 size={14} />LaTeX 源码<ChevronDown size={13} /></button>
    {sourceOpen ? <label className="chalklee-math-latex-source" id={`${id}-source`}>
      <textarea ref={sourceRef} aria-label="LaTeX 源码" spellCheck={false} autoCapitalize="off" autoComplete="off" rows={3} value={draft}
        onFocus={() => { lastSurface.current = "source"; }}
        onChange={event => { change(event.target.value); syncVisual(event.target.value); }}
        onKeyDown={event => {
          const action = chalkLeeMathEditorKeyAction(event.nativeEvent, "source");
          if (!action) return;
          event.preventDefault(); event.stopPropagation();
          if (action === "cancel") onCancel(); else if (!inserting || draft.trim()) onCommit(event.currentTarget.value, true);
        }} />
    </label> : null}
    <div className="chalklee-math-editor-actions">
      <span>{sourceOpen ? "⌘/Ctrl+Enter 完成" : "Enter 完成"} · Esc 取消</span>
      <button type="button" onClick={onCancel}>取消</button>
      <button ref={doneRef} type="button" className="primary" disabled={inserting && !draft.trim()} onClick={() => onCommit(readDraft(), true)}><Check size={14} />完成</button>
    </div>
  </div>;
}

/**
 * An inline formula written where it stands in the line: the math field takes the formula's place on the paper, at
 * the paper's size, and a slim bar of structures and symbols floats above it. Enter, Tab or an arrow key past either
 * end goes back to the text on that side; Escape leaves the formula as it was; Backspace in an empty field removes it.
 */
function InlineMathSession({ editor, sessionKey, initialLatex, editing, replaced, caret, position, readDraftRef, onChange, onCommit, onCancel, onSave }: {
  editor: Editor; sessionKey: string; initialLatex: string; editing: boolean; replaced: { from: number; to: number } | null; caret: "start" | "end";
  position(): number | null;
  readDraftRef: MutableRefObject<(() => string) | null>;
  onChange(value: string): void; onCommit(value: string, focus: boolean, side?: "after" | "before"): void; onCancel(): void; onSave(): void;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const [wrapper] = useState(() => {
    const element = document.createElement("span");
    element.className = "chalklee-inline-math-editing";
    element.contentEditable = "false";
    element.append(document.createElement("math-field"));
    return element;
  });
  const field = wrapper.firstElementChild as MathfieldElement;
  const lastSurface = useRef<"visual" | "source">("visual");
  const synced = useRef({ source: initialLatex, canonical: "" });
  const [draft, setDraft] = useState(initialLatex);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [symbolsOpen, setSymbolsOpen] = useState(false);
  const current = useRef({ draft, onCommit, onCancel, onSave, onChange, readDraft });
  current.current = { draft, onCommit, onCancel, onSave, onChange, readDraft };

  function readDraft() {
    if (lastSurface.current === "source" && sourceRef.current) return sourceRef.current.value;
    const value = readChalkLeeMathFieldValue(field);
    // Opening a formula must not rewrite its source; an untouched field keeps it as written.
    return value === synced.current.canonical ? synced.current.source : value;
  }
  function syncVisual(value: string) {
    setChalkLeeMathFieldValue(field, value);
    synced.current = { source: value, canonical: readChalkLeeMathFieldValue(field) };
  }
  const change = (value: string) => { current.current.draft = value; setDraft(value); current.current.onChange(value); };

  useLayoutEffect(() => {
    const bar = barRef.current;
    const at = position();
    if (!bar || at === null) return;
    // The field is configured once it is in the line: MathLive works only on a mounted field.
    editor.view.dispatch(editor.state.tr.setMeta(chalkLeeInlineMathEditingKey, { key: sessionKey, position: at, editing, replaced, element: wrapper }));
    if (!wrapper.isConnected) { current.current.onCancel(); return; }
    try {
      field.mathVirtualKeyboardPolicy = "manual";
      field.menuItems = [];
      field.popoverPolicy = "off";
      field.setAttribute("aria-label", editing ? "编辑公式" : "输入公式");
      field.setAttribute("placeholder", "\\text{公式}");
      // Words in the formula keep the face of the line around it while it is edited, as they show once it is done.
      withTextFaces(field, wrapper);
      syncVisual(initialLatex);
    } catch { current.current.onCancel(); return; }
    readDraftRef.current = () => current.current.readDraft();

    bar.popover = "manual";
    bar.showPopover();
    const place = () => {
      if (!wrapper.isConnected) return;
      const rect = wrapper.getBoundingClientRect(), height = bar.offsetHeight, width = bar.offsetWidth, gap = 8, margin = 8;
      const above = rect.top - gap - height;
      const top = above >= margin ? above : Math.min(rect.bottom + gap, window.innerHeight - margin - height);
      const left = Math.max(margin, Math.min(rect.left - 6, window.innerWidth - margin - width));
      Object.assign(bar.style, { top: `${top}px`, left: `${left}px` });
    };
    const resize = new ResizeObserver(place);
    resize.observe(wrapper);
    resize.observe(bar);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);

    const leave = (side: "after" | "before") => current.current.onCommit(current.current.readDraft(), true, side);
    const keys = (event: KeyboardEvent) => {
      // The document's own shortcuts stay out of the formula; saving still saves.
      event.stopPropagation();
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") { event.preventDefault(); current.current.onSave(); return; }
      if (field.mode === "latex" && event.key !== "Escape") return;
      const action = chalkLeeInlineMathKeyAction(event, !readChalkLeeMathFieldValue(field).trim());
      if (!action) return;
      event.preventDefault();
      if (action === "cancel") current.current.onCancel();
      else if (action === "remove") current.current.onCommit("", true, "before");
      else leave("after");
    };
    const moveOut = (event: Event) => {
      event.preventDefault();
      leave((event as CustomEvent<{ direction?: string }>).detail?.direction === "backward" ? "before" : "after");
    };
    const focusOut = (event: Event) => {
      event.preventDefault();
      leave((event as CustomEvent<{ direction?: string }>).detail?.direction === "backward" ? "before" : "after");
    };
    const input = () => { lastSurface.current = "visual"; change(readDraft()); };
    const outside = (event: PointerEvent) => {
      const path = event.composedPath();
      if (!path.includes(wrapper) && !path.includes(bar)) current.current.onCommit(current.current.readDraft(), false);
    };
    wrapper.addEventListener("keydown", keys);
    field.addEventListener("move-out", moveOut);
    field.addEventListener("focus-out", focusOut);
    field.addEventListener("input", input);
    document.addEventListener("pointerdown", outside, true);
    const frame = window.requestAnimationFrame(() => {
      place();
      field.focus();
      field.position = caret === "start" ? 0 : field.lastOffset;
    });
    return () => {
      readDraftRef.current = null;
      window.cancelAnimationFrame(frame);
      resize.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      wrapper.removeEventListener("keydown", keys);
      field.removeEventListener("move-out", moveOut);
      field.removeEventListener("focus-out", focusOut);
      field.removeEventListener("input", input);
      document.removeEventListener("pointerdown", outside, true);
      if (bar.matches(":popover-open")) bar.hidePopover();
      if (!editor.isDestroyed && chalkLeeInlineMathEditingKey.getState(editor.state)?.key === sessionKey) {
        editor.view.dispatch(editor.state.tr.setMeta(chalkLeeInlineMathEditingKey, null));
      }
    };
  }, []);

  function insert(latex: string) {
    if (lastSurface.current === "source" && sourceRef.current) {
      const source = sourceRef.current;
      const from = source.selectionStart, to = source.selectionEnd;
      const fragment = latex.replace(/#0/g, () => source.value.slice(from, to)).replace(/#\?/g, "");
      const value = source.value.slice(0, from) + fragment + source.value.slice(to);
      change(value);
      syncVisual(value);
      window.requestAnimationFrame(() => {
        source.focus();
        const empty = fragment.indexOf("{}");
        const at = from + (empty >= 0 ? empty + 1 : fragment.length);
        source.setSelectionRange(at, at);
      });
      return;
    }
    field.insert(latex, { format: "latex", selectionMode: "placeholder", focus: true, feedback: false });
    change(readDraft());
  }

  return <div ref={barRef} className="chalklee-inline-math-bar" role="toolbar" aria-label="公式结构与符号"
    onMouseDown={event => { if (!(event.target instanceof HTMLTextAreaElement)) event.preventDefault(); }}
    onKeyDown={event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") { event.preventDefault(); onSave(); }
      event.stopPropagation();
    }}>
    <div className="chalklee-inline-math-bar-row">
      {structures.map(item => <button key={item.label} type="button" className="chalklee-inline-math-structure" aria-label={`插入${item.label}`} title={item.label}
        onClick={() => insert(item.latex)}><span aria-hidden="true" dangerouslySetInnerHTML={{ __html: item.markup }} /></button>)}
      <span className="chalklee-inline-math-bar-divider" aria-hidden="true" />
      {symbols.slice(0, symbolsOpen ? symbols.length : 11).map(([label, latex, glyph]) => <button key={label} type="button" aria-label={`插入${label}`} title={label}
        onClick={() => insert(latex)}>{glyph}</button>)}
      <button type="button" className="chalklee-inline-math-more" aria-label={symbolsOpen ? "收起更多符号" : "更多数学符号"} title={symbolsOpen ? "收起" : "更多符号"} aria-expanded={symbolsOpen}
        onClick={() => setSymbolsOpen(!symbolsOpen)}><ChevronDown size={15} strokeWidth={1.9} /></button>
      <span className="chalklee-inline-math-bar-divider" aria-hidden="true" />
      <button type="button" className="chalklee-inline-math-source-toggle" aria-pressed={sourceOpen} title="LaTeX 源码"
        onClick={() => {
          const open = !sourceOpen;
          setSourceOpen(open);
          if (!open) { lastSurface.current = "visual"; window.requestAnimationFrame(() => field.focus()); }
          else window.requestAnimationFrame(() => sourceRef.current?.focus());
        }}><Code2 size={15} strokeWidth={1.9} /></button>
    </div>
    {sourceOpen ? <textarea ref={sourceRef} className="chalklee-inline-math-source" aria-label="LaTeX 源码" spellCheck={false} autoCapitalize="off" autoComplete="off" rows={2} value={draft}
      onFocus={() => { lastSurface.current = "source"; }}
      onChange={event => { change(event.target.value); syncVisual(event.target.value); }}
      onKeyDown={event => {
        const action = chalkLeeMathEditorKeyAction(event.nativeEvent, "source");
        if (!action) return;
        event.preventDefault();
        if (action === "cancel") onCancel(); else onCommit(event.currentTarget.value, true);
      }} /> : null}
  </div>;
}
