import type { Editor } from "@tiptap/core";
import { Bold, ChevronDown, Highlighter, Italic, Plus, Redo2, Space, SpellCheck2, Strikethrough, Subscript as SubscriptIcon, Superscript as SuperscriptIcon, Underline as UnderlineIcon, Undo2 } from "lucide-react";
import { useEffect, useReducer, useRef, useState, type CSSProperties } from "react";
import { chalkLeeBlankButtonLabel, chalkLeeCanMakeBlank, makeChalkLeeBlank } from "../editor/blankTyping";
import { chalkLeeBoldActive, chalkLeeToggleBold } from "../editor/boldToggle";
import { insertTableAtCaret } from "../editor/caretInsertions";
import { ChalkLeeInsertGrid, chalkLeeMenuGridKeyTarget } from "../editor/ChalkLeeInsertGrid";
import { ChalkLeeTableSizePicker } from "../editor/ChalkLeeTableSizePicker";
import { CHALKLEE_INSERT_COMMANDS, type ChalkLeeInsertCommandId } from "../editor/insertCommands";
import { requestChalkLeeMathEdit } from "../editor/mathEditing";
import { chalkLeeEmphasisActive, chalkLeeUnderlineActive, normalizeToolbarColor, setTextStyleAttribute, toggleChalkLeeEmphasis, toggleChalkLeeWavyUnderline } from "../editor/textFormatting";
import { EmphasisDot } from "../ui/lucideBackports";
import { ChalkLeeHighlightColorPalette, ChalkLeeTextColorPalette, ToolbarButton } from "../editor/toolbarControls";

/**
 * What goes inside one question. The rest of the insert menu makes new blocks or belongs to the page, as an area for
 * writing does: a card leaves blank lines out.
 */
const CARD_INSERT_COMMANDS = CHALKLEE_INSERT_COMMANDS.filter(command => ["math", "image", "table"].includes(command.id));
const MARKS = [
  { mark: "italic", label: "斜体", Icon: Italic },
  { mark: "underline", label: "下划线", Icon: UnderlineIcon },
  { mark: "wavy", label: "波浪线", Icon: SpellCheck2 },
  { mark: "emphasis", label: "着重号", Icon: EmphasisDot },
  { mark: "strike", label: "删除线", Icon: Strikethrough },
  { mark: "superscript", label: "上标", Icon: SuperscriptIcon },
  { mark: "subscript", label: "下标", Icon: SubscriptIcon }
] as const;
type CardMark = typeof MARKS[number]["mark"];
const markActive = (editor: Editor, mark: CardMark) => mark === "wavy" || mark === "underline" ? chalkLeeUnderlineActive(editor, mark === "wavy")
  : mark === "emphasis" ? chalkLeeEmphasisActive(editor) : editor.isActive(mark);
const toggleMark = (editor: Editor, mark: CardMark) => mark === "wavy" ? toggleChalkLeeWavyUnderline(editor)
  : mark === "underline" ? editor.chain().focus().toggleUnderline().run() : mark === "emphasis" ? toggleChalkLeeEmphasis(editor)
  : editor.chain().focus().toggleMark(mark).run();
type Menu = "insert" | "table" | "color" | "highlight" | null;

/**
 * The paper's toolbar for a question edited on its library card: the same buttons for what is written in it. The
 * document's own look (fonts, sizes, spacing, lists and alignment) stays as the document sets it.
 */
export function QuestionCardToolbar({ editor, label = "题目编辑工具栏", imageBusy, onInsertImage, onNotice }: {
  editor: Editor;
  label?: string;
  imageBusy: boolean;
  onInsertImage(): void;
  onNotice(notice: string): void;
}) {
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    editor.on("transaction", refresh);
    return () => { editor.off("transaction", refresh); };
  }, [editor]);
  const [menu, setMenu] = useState<Menu>(null);
  const [penColor, setPenColor] = useState("#000000");
  const [penHighlight, setPenHighlight] = useState("#FFFF00");
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const outside = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setMenu(null); };
    // The caret stays in the question while a menu is open: Esc closes the menu before the card takes it as done.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault(); event.stopPropagation();
      setMenu(null);
      editor.view.focus();
    };
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", escape, true);
    return () => { document.removeEventListener("pointerdown", outside, true); window.removeEventListener("keydown", escape, true); };
  }, [menu, editor]);

  const toggle = (next: Exclude<Menu, null>) => setMenu(current => current === next ? null : next);
  const textStyle = editor.getAttributes("textStyle");
  const color = typeof textStyle.color === "string" ? normalizeToolbarColor(textStyle.color) : null;
  const highlight = typeof textStyle.backgroundColor === "string" ? normalizeToolbarColor(textStyle.backgroundColor) : null;
  const shown = (result: { notice: string | null }) => { if (result.notice) onNotice(result.notice); };
  const insert = (command: ChalkLeeInsertCommandId) => {
    if (command === "table") { setMenu("table"); return; }
    setMenu(null);
    if (command === "math") requestChalkLeeMathEdit(editor, { kind: "insert-inline" });
    else if (command === "image") onInsertImage();
  };

  return (
    <div ref={rootRef} className="chalklee-editor-toolbar question-card-toolbar" role="toolbar" aria-label={label}>
      <div className="chalklee-toolbar-group">
        <ToolbarButton label="撤销" active={false} disabled={!editor.can().undo()} onClick={() => editor.chain().focus().undo().run()}><Undo2 size={15} /></ToolbarButton>
        <ToolbarButton label="重做" active={false} disabled={!editor.can().redo()} onClick={() => editor.chain().focus().redo().run()}><Redo2 size={15} /></ToolbarButton>
      </div>
      <i className="chalklee-toolbar-separator" aria-hidden="true" />
      <div className="chalklee-insert-menu">
        <button type="button" className={`chalklee-add-question${menu === "insert" || menu === "table" ? " active" : ""}`} aria-label="插入内容" title="插入内容"
          aria-haspopup="menu" aria-expanded={menu === "insert" || menu === "table"} onMouseDown={event => event.preventDefault()}
          onClick={() => setMenu(current => current === "insert" || current === "table" ? null : "insert")}><Plus size={15} /></button>
        {menu === "insert" || menu === "table" ? (
          <div className="chalklee-insert-popover chalklee-insert-panel" role="menu" aria-label="插入内容" onKeyDown={event => {
            const next = chalkLeeMenuGridKeyTarget(event.currentTarget, event.target as Element, event.key);
            if (!next) return;
            event.preventDefault();
            next.focus();
          }}>
            {menu === "table"
              ? <ChalkLeeTableSizePicker onBack={() => setMenu("insert")} onPick={(rows, columns) => {
                setMenu(null);
                shown(insertTableAtCaret(editor, rows, columns));
                window.requestAnimationFrame(() => { if (!editor.isDestroyed) editor.view.focus(); });
              }} />
              : <ChalkLeeInsertGrid commands={CARD_INSERT_COMMANDS} itemRole="menuitem" imageBusy={imageBusy} onPick={insert} />}
          </div>
        ) : null}
      </div>
      <i className="chalklee-toolbar-separator" aria-hidden="true" />
      <div className="chalklee-toolbar-group chalklee-toolbar-text-group">
        <ToolbarButton label="加粗" active={chalkLeeBoldActive(editor.state)} onClick={() => editor.chain().focus().command(({ state, dispatch }) => chalkLeeToggleBold(state, dispatch)).run()}><Bold size={15} /></ToolbarButton>
        {MARKS.map(({ mark, label, Icon }) => (
          <ToolbarButton key={mark} label={label} active={markActive(editor, mark)} onClick={() => toggleMark(editor, mark)}><Icon size={15} /></ToolbarButton>
        ))}
        <ToolbarButton label={chalkLeeBlankButtonLabel(editor.state)} active={false} disabled={!chalkLeeCanMakeBlank(editor.state)} onClick={() => makeChalkLeeBlank(editor.view)}><Space size={15} /></ToolbarButton>
      </div>
      <i className="chalklee-toolbar-separator" aria-hidden="true" />
      <div className="chalklee-toolbar-group chalklee-toolbar-color-group">
        <div className="chalklee-toolbar-color-menu">
          <div className={`chalklee-toolbar-color-control${menu === "color" ? " active" : ""}`}>
            <button type="button" className="chalklee-text-color-trigger" title="应用文字颜色" aria-label="应用文字颜色"
              style={{ "--chalklee-text-color": penColor } as CSSProperties} onMouseDown={event => event.preventDefault()}
              onClick={() => setTextStyleAttribute(editor, "color", penColor === "#000000" ? null : penColor)}><span aria-hidden="true">A</span></button>
            <button type="button" className="chalklee-toolbar-color-caret" title="文字颜色选项" aria-label="文字颜色选项" aria-haspopup="dialog" aria-expanded={menu === "color"}
              onMouseDown={event => event.preventDefault()} onClick={() => toggle("color")}><ChevronDown size={12} /></button>
          </div>
          {menu === "color" ? <ChalkLeeTextColorPalette current={color} onPick={picked => {
            setPenColor(picked ?? "#000000");
            setTextStyleAttribute(editor, "color", !picked || picked === "#000000" ? null : picked);
            setMenu(null);
          }} /> : null}
        </div>
        <div className="chalklee-toolbar-color-menu">
          <div className={`chalklee-toolbar-color-control${menu === "highlight" ? " active" : ""}`}>
            <button type="button" className={`chalklee-highlight-color-trigger${highlight ? " active" : ""}`} title="应用高亮颜色" aria-label="应用高亮颜色" aria-pressed={Boolean(highlight)}
              style={{ "--chalklee-highlight-color": penHighlight } as CSSProperties} onMouseDown={event => event.preventDefault()}
              onClick={() => setTextStyleAttribute(editor, "backgroundColor", highlight === penHighlight ? null : penHighlight)}>
              <span className="chalklee-highlight-color-icon" aria-hidden="true"><Highlighter size={14} /></span>
            </button>
            <button type="button" className="chalklee-toolbar-color-caret" title="高亮颜色选项" aria-label="高亮颜色选项" aria-haspopup="dialog" aria-expanded={menu === "highlight"}
              onMouseDown={event => event.preventDefault()} onClick={() => toggle("highlight")}><ChevronDown size={12} /></button>
          </div>
          {menu === "highlight" ? <ChalkLeeHighlightColorPalette current={highlight} onPick={picked => {
            if (picked) setPenHighlight(picked);
            setTextStyleAttribute(editor, "backgroundColor", picked);
            setMenu(null);
          }} /> : null}
        </div>
      </div>
    </div>
  );
}
