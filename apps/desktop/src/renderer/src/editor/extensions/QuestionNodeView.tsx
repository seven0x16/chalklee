import type { Editor } from "@tiptap/core";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { ChalkLeeNodeViewContent } from "../ChalkLeeNodeViewContent";
import { ChalkLeeObjectActions } from "../ChalkLeeObjectActions";
import { chalkLeeMoveQuestionOutOfBoxTransaction, chalkLeePutQuestionInBoxTransaction } from "./boxNodes";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeSelection } from "@tiptap/pm/state";
import { ArchiveRestore, ArchiveX, ArrowDown, ArrowUp, Award, BookOpen, Check, CircleCheck, Copy, CopyPlus, Eraser, Gauge, GripVertical, Hash, LayoutGrid, MessageSquareText, MoreHorizontal, PanelTop, PenLine, Pilcrow, Presentation, Replace, Settings2, Shapes, ShoppingBasket, SquareArrowOutUpRight, SquareCheck, Plus, SlidersHorizontal, Tag, TextCursorInput, Trash2, TrendingDown, TrendingUp, Ungroup, X, type LucideIcon } from "lucide-react";
import { observePaperQuestionViewport } from "../questionStripes";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { chalkLeeChoiceAnswerLabels } from "../editing";
import { observeActiveQuestion, chalkLeeQuestionRegionTransaction, findChalkLeeQuestionContext, indexedRootQuestion, selectedChalkLeeQuestionContext, type ChalkLeeQuestionContext } from "../editorContext";
import { usePaperToolScale } from "../viewport";
import { useChalkLeeQuestionBasket } from "../questionBasket";
import { isPickModifier, pickModifierLabel, useChalkLeeQuestionPicks } from "../../questionBank/questionPicks";
import { useChalkLeeQuestionRemoval } from "../../questionBank/questionRemoval";
import { chalkLeeQuestionReplaceRequest, useChalkLeeQuestionReplace } from "../questionReplace";
import { useChalkLeeQuestionAssistant, type QuestionAssistantAction } from "../questionAssistant";
import { useChalkLeeQuestionWhiteboard } from "../questionWhiteboard";
import { chalkLeePressOnQuestionNumber } from "../questionDrag";
import { useChalkLeePropertiesToggle } from "../inspectorContext";
import { CHALKLEE_CIRCLED_NUMBER_MAX, CHALKLEE_DIFFICULTIES, CHALKLEE_DIFFICULTY_LABELS, CHALKLEE_QUESTION_CATEGORIES, chalkLeeNumberingFrame, chalkLeeQuestionLabelValue, chalkLeeQuestionNumberName } from "@chalklee/format";
import { chalkLeeFrameNumberOf } from "../autoNumbers";
import { chalkLeeGroupAnswerColumns, chalkLeeQuestionWithSolutions, chalkLeeSolutionForQuestion } from "../groupSolutions";
import { AI_SOLUTION, blockContentKinds } from "../blockContent";
import { chalkLeeConfirmAiSolutionsTransaction } from "../aiSolutions";
import { chalkLeeCanSplitGroupNode, chalkLeeSplitQuestionGroupTransaction } from "../questionMerging";
import { chalkLeeCanUnmarkQuestion, chalkLeeUnmarkQuestionTransaction } from "../questionMarking";
import { CHALKLEE_QUESTION_NOTE_OPEN_EVENT, ChalkLeeQuestionNote } from "../ChalkLeeQuestionNote";
import { CHALKLEE_ANSWER_SPACE_SHOW_EVENT, chalkLeeAddAnswerSpaceTransaction, chalkLeeQuestionOffersAnswerSpace } from "../answerSpaceInsert";
import { AppSelect } from "../../ui/AppSelect";
import type { QuestionTypeRole } from "../../../../shared/questionBank/questionTypes";
import { chalkLeeCategoryNumber } from "../../../../shared/document/numbering";
import { chalkLeeQuestionTypeMark, chalkLeeQuestionTypeMarkOf } from "../questionTypeMarks";
import { chalkLeeQuestionTypeChoice, type ChalkLeeQuestionTypeChoice } from "../questionTypeChoice";
import { ChalkLeeQuestionTags } from "../ChalkLeeQuestionTags";
import { ChalkLeeCitationField } from "../ChalkLeeCitationField";
import { ChalkLeeQuestionContextRows } from "../ChalkLeeQuestionContext";
import { chalkLeeQuestionContextTransaction, chalkLeeQuestionTagsTransaction, type ChalkLeeTagChange } from "../tags";
import { isQuestionContextTag, questionContextOf, type QuestionContext } from "../../../../shared/questionBank/search";
import { CHALKLEE_REVEAL_QUESTION_REGION_META, chalkLeeContentPreviewParts, chalkLeeTypingInControls, dispatchChalkLeeFreeAuthoringStatus } from "./authoringShared";
import { renderChalkLeeMathMarkup } from "../mathMarkup";
import { chalkLeeAddOptionTransaction, moveQuestion, questionOutsideGapPosition, selectQuestionOutsideGap, questionMoveAvailability, setQuestionRegion, duplicateQuestion, deleteQuestion, setQuestionOptionLayout, addQuestionOption, moveQuestionOption, deleteQuestionOption, setQuestionChoiceAnswer, chalkLeeChoiceAnswerIsMultiple } from "./questionCommands";
import { fillChalkLeeSelectionBlank } from "../blankTyping";
import { clearChalkLeeManualNumbers } from "../clearManualNumbers";

/** A group whose questions carry their own answers shows them together under it, so it is not offered one of its own. */
const answeredByParts = (group: ProseMirrorNode) => group.type.name === "questionGroup" && group.content.content.some(child => child.type.name === "subQuestionList"
  && child.content.content.some(question => question.content.content.some(region => region.type.name === "questionAnswer")));

export function chalkLeeQuestionStemPresentation(node: ProseMirrorNode) {
  const sourceBlankId = typeof node.attrs.sourceBlankId === "string" ? node.attrs.sourceBlankId : "";
  let ownsSourceBlank = false;
  node.descendants((child) => {
    if (child.type.name === "blank" && child.attrs.id === sourceBlankId) ownsSourceBlank = true;
  });
  const hasOptions = node.content.content.some((child) => child.type.name === "optionGroup" && child.childCount > 0);
  const stem = node.content.content.find((child) => child.type.name === "questionStem");
  const stemEmpty = !stem?.textContent.trim()
    && !stem?.content.content.some((child) => child.type.name !== "paragraph" || child.childCount > 0);
  const hasSourceBlank = Boolean(sourceBlankId);
  return {
    sourceBlankId,
    hasSourceBlank,
    ownsSourceBlank,
    hasOptions,
    stemEmpty,
    linkedPlaceholder: hasSourceBlank && stemEmpty && !hasOptions
  };
}

/** A subquestion, which the library lists with its group. */
function isNestedQuestion(editor: Editor, position: number) {
  const resolved = editor.state.doc.resolve(position);
  for (let depth = resolved.depth; depth > 0; depth--) {
    const type = resolved.node(depth).type.name;
    if (type === "question" || type === "questionGroup") return true;
  }
  return false;
}

/**
 * Whether a subquestion means something by itself, so it can go into the basket alone with its group's material,
 * as each of 1. 选一选's (1)(2)(3) does; one answered in a blank of the material or sharing the group's options does
 * not (see groupPart).
 */
function subquestionStandsAloneAt(editor: Editor, position: number, node: ProseMirrorNode) {
  const resolved = editor.state.doc.resolve(position);
  for (let depth = resolved.depth; depth > 0; depth--) {
    const ancestor = resolved.node(depth);
    if (ancestor.type.name === "question") return false;
    if (ancestor.type.name !== "questionGroup") continue;
    let sharesOptions = false;
    ancestor.forEach(child => { if (child.type.name === "optionGroup" && child.childCount) sharesOptions = true; });
    return !sharesOptions && !(typeof node.attrs.sourceBlankId === "string" && node.attrs.sourceBlankId);
  }
  return false;
}

export function QuestionNodeView({ editor, node: publishedNode, getPos, selected, decorations }: NodeViewProps) {
  const { basket, inBasket } = useChalkLeeQuestionBasket(String(publishedNode.attrs.id));
  const picks = useChalkLeeQuestionPicks();
  const removal = useChalkLeeQuestionRemoval();
  const replace = useChalkLeeQuestionReplace();
  const askAssistant = useChalkLeeQuestionAssistant();
  const openWhiteboard = useChalkLeeQuestionWhiteboard();
  const root = indexedRootQuestion(editor.state.doc, publishedNode);
  const resolvedPosition = root?.position ?? (typeof getPos === "function" ? getPos() : undefined);
  const position = typeof resolvedPosition === "number" ? resolvedPosition : false;
  // Plain text changes do not rebuild the React wrapper. Always resolve
  // actions against the current model rather than a previously rendered size
  // or position, particularly after a question above this one was edited.
  const currentPosition = () => {
    const value = getPos();
    return typeof value === "number" && editor.state.doc.nodeAt(value)?.attrs.id === publishedNode.attrs.id ? value : null;
  };
  const withPosition = (action: (position: number) => void) => {
    const value = currentPosition();
    if (value !== null) action(value);
  };
  const selectWholeQuestion = () => {
    const at = currentPosition();
    if (at === null) return false;
    const current = editor.state.selection;
    if (!(current instanceof NodeSelection && current.from === at)) {
      editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, at)));
    }
    return true;
  };
  const liveNode = root?.node ?? (position === false ? null : editor.state.doc.nodeAt(position));
  const node = liveNode?.type === publishedNode.type && liveNode.attrs.id === publishedNode.attrs.id ? liveNode : publishedNode;
  const wholeQuestion = !!root || position !== false && !isNestedQuestion(editor, position);
  const takenAlone = !wholeQuestion && position !== false && Boolean(basket) && subquestionStandsAloneAt(editor, position, node);
  const basketAvailable = Boolean(basket) && (wholeQuestion || takenAlone);
  const [basketBusy, setBasketBusy] = useState(false);
  // Whole questions and groups can be ticked, like basket entries; once anything is ticked every one shows its box.
  const pickable = Boolean(picks) && wholeQuestion;
  const picked = pickable && picks!.has(String(node.attrs.id));
  const picking = pickable && picks!.picking;
  // Whole questions and groups go out of the library and back, as the library lists them.
  const removable = Boolean(removal) && wholeQuestion;
  const removedFromLibrary = removable && removal!.has(String(node.attrs.id));
  // A whole question or group can be replaced by one from the library; a subquestion goes with its group.
  const replaceable = Boolean(replace) && wholeQuestion;
  const replaceTarget = Boolean(replace?.target) && replace!.target === node.attrs.id;
  const toggleBasket = () => {
    if (!basket || basketBusy) return;
    setBasketBusy(true);
    void basket.toggle(String(node.attrs.id)).finally(() => setBasketBusy(false));
  };
  // With a gap-enabled document, two isolating siblings always admit a gap cursor.
  // Unusual boundaries and actual clicks use the editor's full validity check.
  const hasOutsideGap = root?.betweenIsolatingBlocks && editor.state.doc.type.spec.allowGapCursor === true
    || position !== false && questionOutsideGapPosition(editor, position, node.nodeSize) !== null;
  const isGroup = node.type.name === "questionGroup";
  // The question a numbered box names has its name in the box's title (例1) and no number before the stem.
  const frameNumber = chalkLeeFrameNumberOf(decorations);
  const typeMark = chalkLeeQuestionTypeMarkOf(decorations);
  const numberMode = frameNumber ? "none" : questionNumberMode(node.attrs.number, node.type.name === "questionGroup");
  const questionLabel = frameNumber ? frameNumber.name : formatQuestionLabel(node.attrs.number, isGroup);
  const fixedNumber = numberMode === "fixed" && node.attrs.number && typeof node.attrs.number === "object"
    ? String((node.attrs.number as { label?: unknown }).label ?? "")
    : "";
  const {
    hasSourceBlank,
    ownsSourceBlank,
    stemEmpty,
    linkedPlaceholder
  } = chalkLeeQuestionStemPresentation(node);
  const showsHeadNumber = !isGroup && numberMode !== "none" && !ownsSourceBlank;
  // A teacher's own number, typed as "3", "(3)" or "③", is written in the paper's style; "例1" as it is.
  const fixedValue = numberMode === "fixed" ? chalkLeeQuestionLabelValue(fixedNumber) : null;
  const numberStyle = numberMode !== "fixed" ? {}
    : fixedValue !== null ? { "--chalklee-number-value": String(fixedValue) }
      : { "--chalklee-number-text": JSON.stringify(fixedNumber.trim()) };
  const materialStart = isGroup ? node.content.content.find(child => child.type.name === "questionMaterial")?.firstChild?.textContent.trimStart() ?? "" : "";
  const materialHasNumber = isGroup && !!fixedNumber && [".", "．", "、"].some(mark => materialStart.startsWith(`${fixedNumber}${mark}`));
  const [actionsOpen, setActionsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  // The bar shows only on the question being worked on, which alone needs to know where it can move.
  const barShown = editing || selected || actionsOpen || replaceTarget;
  const moveAvailability = !barShown || position === false
    ? null
    : questionMoveAvailability(editor, position);
  const properties = useChalkLeePropertiesToggle();
  // The icon tools come first, the basket leading: it is the one used most, and it keeps its place whether replace shows or not.
  const leadingTools = replaceable || (basketAvailable && !picks?.picking) || properties.propertiesAvailable !== false;
  // A question on the page itself can go into a box; one in a box can come out. Subquestions stay in their group.
  const canPutInBox = actionsOpen && position !== false && !!editor.schema.nodes.box && editor.state.doc.resolve(position).depth === 0;
  const inBox = actionsOpen && position !== false && editor.state.doc.resolve(position).parent.type.name === "box";
  // Questions on shared material, put together as one, can be taken apart again; a question in parts cannot.
  const canSplit = actionsOpen && isGroup && editor.isEditable && chalkLeeCanSplitGroupNode(node);
  // Read as a question by mistake, as a handout's "1.一次函数综合" can be: it goes back to words, its number in them.
  const unmarkable = actionsOpen && editor.isEditable && wholeQuestion && position !== false && chalkLeeCanUnmarkQuestion(editor.state, position);
  const [deletePreview, setDeletePreview] = useState(false);
  const controlsRef = useRef<HTMLDivElement>(null);
  usePaperToolScale(editor, controlsRef, barShown);
  useEffect(() => {
    const wrapper = controlsRef.current?.parentElement?.parentElement;
    if (wrapper) return observePaperQuestionViewport(editor, wrapper, getPos);
  }, [editor, getPos]);
  useEffect(() => observeActiveQuestion(editor.view.dom, String(node.attrs.id), setEditing), [editor, node.attrs.id]);
  // While the teacher types, the bars step aside: they ride over the lines around the question, and would catch a click
  // meant for them. Moving the pointer brings them back.
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (!editing) { setTyping(false); return; }
    const dom = editor.view.dom;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || ["Shift", "Alt", "Meta", "Control", "CapsLock", "Escape"].includes(event.key)) return;
      setTyping(true);
    };
    const onPointer = () => setTyping(false);
    dom.addEventListener("keydown", onKey);
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("pointerdown", onPointer, { passive: true });
    return () => {
      dom.removeEventListener("keydown", onKey);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [editor, editing]);
  useEffect(() => {
    if (!actionsOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (controlsRef.current?.contains(event.target as globalThis.Node)) return;
      setActionsOpen(false);
    };
    document.addEventListener("pointerdown", dismiss, true);
    return () => document.removeEventListener("pointerdown", dismiss, true);
  }, [actionsOpen]);
  // Options, answer and analysis are added here rather than recognized from typed text; the buttons
  // show only for the question being edited, so pointing around the paper leaves the margin quiet.
  // "选项" stays while more options fit.
  const offering = editing && !linkedPlaceholder;
  const solutions = offering ? chalkLeeQuestionWithSolutions(editor.state.doc, node) : node;
  const optionCount = solutions.content.content.find(child => child.type.name === "optionGroup")?.childCount ?? 0;
  const missingParts = offering ? ([
    ["optionGroup", "选项"], ["questionAnswer", "答案"], ["questionAnalysis", "解析"]
  ] as const).filter(([part]) => part === "optionGroup"
    ? !isGroup && optionCount < 8
    : !solutions.content.content.some(child => child.type.name === part) && !(part === "questionAnswer" && answeredByParts(solutions))) : [];
  // An answer ChalkLee AI wrote says “答案（AI）” until the teacher, working on this question, says it is right.
  // The restored question already includes its summary and its children's
  // solutions. Resolving their document positions can wait for the click.
  const aiToCheck = offering && Boolean(blockContentKinds(solutions) & AI_SOLUTION);
  // A whole question can carry the teacher's note, a slip under it; a group's note speaks for its subquestions.
  const hasNote = typeof node.attrs.note === "string" && node.attrs.note.length > 0;
  const [noteOpen, setNoteOpen] = useState(false);
  useEffect(() => { if (hasNote) setNoteOpen(false); }, [hasNote]);
  const noteOffered = offering && !hasNote && !noteOpen && wholeQuestion;
  // Room to write in belongs to the question written out: it goes at the end of its stem.
  const spaceOffered = offering && chalkLeeQuestionOffersAnswerSpace(node);
  const nextOption = String.fromCharCode(65 + optionCount);
  // The label says what is added ("选项 A–D", "选项 E"), so the buttons need no tooltip.
  const addLabel = (part: (typeof missingParts)[number][0], label: string) => part !== "optionGroup" ? label
    : optionCount ? `${label} ${nextOption}` : `${label} A–D`;
  // Pointing at an add button marks where the new part will appear with a line across the question.
  const [addPreview, setAddPreview] = useState<number | null>(null);
  useEffect(() => { if (!offering) setAddPreview(null); }, [offering]);
  // 变填空 is always offered while editing, so it can be found beside the add buttons even when nothing is missing.
  const hasAddItems = missingParts.length > 0 || aiToCheck || spaceOffered || noteOffered || offering;
  const previewAdd = (part: (typeof missingParts)[number][0] | "note" | "answerSpace") => {
    setAddPreview(chalkLeeAddPreviewTop(controlsRef.current?.parentElement ?? null, part,
      (part === "questionAnswer" || part === "questionAnalysis") && chalkLeeSolutionForQuestion(editor.state.doc, String(node.attrs.id)) !== null));
  };
  const addSpace = () => {
    setAddPreview(null);
    const transaction = chalkLeeAddAnswerSpaceTransaction(editor.state, String(node.attrs.id));
    if (!transaction) return;
    editor.view.dispatch(transaction);
    editor.view.dispatch(closeHistory(editor.state.tr));
    editor.view.dom.dispatchEvent(new CustomEvent(CHALKLEE_ANSWER_SPACE_SHOW_EVENT));
    editor.view.focus();
    dispatchChalkLeeFreeAuthoringStatus(editor.view, "answer-space-added");
  };
  const addNote = () => {
    setAddPreview(null);
    setNoteOpen(true);
    // Notes hidden on the paper show again, so the new one is seen as it is written.
    editor.view.dom.dispatchEvent(new CustomEvent(CHALKLEE_QUESTION_NOTE_OPEN_EVENT));
  };
  const addPart = (part: (typeof missingParts)[number][0]) => {
    setAddPreview(null);
    const id = String(node.attrs.id);
    const transaction = part === "optionGroup"
      ? chalkLeeAddOptionTransaction(editor.state, id)
      : chalkLeeQuestionRegionTransaction(editor.state, id, part)?.setMeta(CHALKLEE_REVEAL_QUESTION_REGION_META, part);
    if (!transaction) return;
    editor.view.dispatch(transaction);
    editor.view.dispatch(closeHistory(editor.state.tr));
    editor.view.focus();
    dispatchChalkLeeFreeAuthoringStatus(editor.view, part === "optionGroup" ? "options-added" : part === "questionAnswer" ? "answer-created" : "analysis-entered");
  };
  // Focusing an already focused ProseMirror view forces a second native
  // selection write, even when deletion just placed the caret correctly.
  const returnFocus = () => {
    if (!editor.isDestroyed && !editor.view.hasFocus()) editor.view.focus();
  };
  const run = (action: () => void, dismiss = false, focusEditor = dismiss) => (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (dismiss) {
      setActionsOpen(false);
    }
    action();
    if (focusEditor) window.requestAnimationFrame(returnFocus);
  };

  return (
    <NodeViewWrapper
      as="section"
      className={`chalklee-question-object${selected ? " selected" : ""}${isGroup ? " group" : ""}${linkedPlaceholder ? " linked-placeholder" : ""}${actionsOpen ? " menu-open" : ""}${editing ? " is-editing" : ""}${picking ? " is-picking" : ""}${picked ? " is-picked" : ""}${replaceTarget ? " is-replace-target" : ""}${deletePreview ? " is-delete-preview" : ""}`}
      data-node-id={node.attrs.id}
      data-typing={typing ? "true" : undefined}
      data-chalklee-question={isGroup ? undefined : ""}
      data-chalklee-question-group={isGroup ? "" : undefined}
      data-chalklee-category={node.attrs.category ?? undefined}
      data-question-style={typeof node.attrs.styleRef === "string" ? node.attrs.styleRef : undefined}
      data-question-role={typeMark?.role ?? undefined}
      data-question-type={typeMark?.type ?? undefined}
      data-question-number-mode={numberMode}
      data-frame-named={frameNumber ? "true" : undefined}
      data-stem-empty={stemEmpty ? "true" : "false"}
      data-source-blank={hasSourceBlank ? "true" : "false"}
      data-inline-number={ownsSourceBlank ? "true" : "false"}
      data-material-number={materialHasNumber ? "true" : "false"}
      data-linked-placeholder={linkedPlaceholder ? "true" : "false"}
      data-answer-columns={isGroup ? chalkLeeGroupAnswerColumns(node) || undefined : undefined}
      data-number-large={(fixedValue ?? 0) > CHALKLEE_CIRCLED_NUMBER_MAX ? "true" : undefined}
      data-number-written={numberMode === "fixed" && fixedValue === null && fixedNumber.trim() || node.attrs.category ? "true" : undefined}
      style={{ ...node.attrs.runtimeStyle, ...numberStyle }}
      onMouseDown={(event: React.MouseEvent<HTMLElement>) => {
        if (event.button !== 0 || event.shiftKey || isPickModifier(event) || !editor.isEditable) return;
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (selectWholeQuestion()) editor.view.focus();
      }}
      onPointerDown={(event: React.PointerEvent<HTMLElement>) => {
        // A click on the printed number takes the whole question, as on its margin.
        if (event.button !== 0 || event.shiftKey || event.altKey || isPickModifier(event) || !editor.isEditable) return;
        if (!chalkLeePressOnQuestionNumber(event.currentTarget, event.target, event.clientX, event.clientY)) return;
        event.preventDefault();
        if (selectWholeQuestion()) editor.view.focus();
      }}
    >
      {/* Keep the editable text before its absolute-positioned controls in DOM order.
          Chromium can lose the first composition range after a leading noneditable header. */}
      <ChalkLeeNodeViewContent nodeView={{ editor, node, getPos }} className="chalklee-question-object-content" />
      {picked ? <span className="chalklee-question-pick-tint" aria-hidden="true" contentEditable={false} /> : null}
      <div ref={controlsRef} className="chalklee-question-object-head" contentEditable={false} onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          setActionsOpen(false);
          editor.view.focus();
          return;
        }
        if ((event.key === "Backspace" || event.key === "Delete")
          && !event.nativeEvent.isComposing
          && event.keyCode !== 229
          && editor.isEditable
          && !chalkLeeTypingInControls(event)) {
          event.preventDefault();
          event.stopPropagation();
          setActionsOpen(false);
          withPosition(value => {
            deleteQuestion(editor, value);
            dispatchChalkLeeFreeAuthoringStatus(editor.view, "question-deleted");
            window.requestAnimationFrame(returnFocus);
          });
          return;
        }
        if (actionsOpen && (event.key === "Enter" || event.key === " ") && event.target instanceof HTMLButtonElement) {
          event.preventDefault();
          event.stopPropagation();
          event.target.click();
          return;
        }
        if (!actionsOpen || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const buttons = [...(controlsRef.current?.querySelectorAll<HTMLButtonElement>(".chalklee-question-object-actions button:not(:disabled)") ?? [])];
        const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
          : (current + (event.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length;
        buttons[next]?.focus();
      }}>
        <span
          data-number-mode={numberMode}
          onMouseDown={(event) => {
            if (event.button !== 0 || event.shiftKey || isPickModifier(event) || !editor.isEditable || !showsHeadNumber) return;
            event.preventDefault();
            event.stopPropagation();
            if (selectWholeQuestion()) editor.view.focus();
          }}
        >{showsHeadNumber ? <span className="chalklee-question-number" data-chalklee-question-number="" /> : null}</span>
        {node.attrs.score != null ? <small>{node.attrs.score} 分</small> : null}
        {picking ? <button
          type="button"
          className={`chalklee-question-pick${picked ? " selected" : ""}`}
          role="checkbox"
          aria-checked={picked}
          aria-label={picked ? `取消选择${questionLabel}` : `选择${questionLabel}`}
          title={picked ? "取消选择，Shift 点击连选" : "选择，Shift 点击连选"}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => { event.preventDefault(); event.stopPropagation(); picks!.toggle(String(node.attrs.id), event.shiftKey); }}
        >{picked ? <Check size={11} strokeWidth={3.2} /> : null}</button> : null}
        {/* Keep inactive toolbars out of the paper's layout and paint layers. */}
        {barShown ? <div className="chalklee-question-bar" role="toolbar" aria-label={`${questionLabel}操作`}>
          {basketAvailable && !picks?.picking ? <button
            type="button"
            className={`chalklee-question-basket-mark${inBasket ? " selected" : ""}`}
            title={inBasket ? "已在选题篮，点击移出" : takenAlone ? "单独加入选题篮，题组的材料一起带上" : "加入选题篮，之后可插入其他文档"}
            aria-label={inBasket ? "已在选题篮，点击移出" : "加入选题篮"}
            aria-pressed={inBasket}
            disabled={basketBusy}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => { event.preventDefault(); event.stopPropagation(); toggleBasket(); }}
          /> : null}
          {replaceable ? <button
            type="button"
            className={`chalklee-question-bar-replace${replaceTarget ? " selected" : ""}`}
            title="搜题替换：在旁边打开题库挑一道题替换它"
            aria-label="搜题替换"
            aria-pressed={replaceTarget}
            onMouseDown={(event) => event.preventDefault()}
            onClick={run(() => {
              const request = chalkLeeQuestionReplaceRequest(editor.state, String(node.attrs.id));
              if (request) replace!.open(request);
            }, true, false)}
          ><Replace size={14} strokeWidth={1.9} /></button> : null}
          {properties.propertiesAvailable !== false ? <button
            type="button"
            className={properties.shownTab === "question" ? "selected" : undefined}
            title="题目属性" aria-label="题目属性" aria-pressed={properties.shownTab === "question"}
            onMouseDown={(event) => event.preventDefault()}
            onClick={run(() => properties.showProperties("question"), true)}
          ><SlidersHorizontal size={14} strokeWidth={1.9} /></button> : null}
          {editor.isEditable ? <>
            {leadingTools ? <i className="chalklee-question-bar-divider" aria-hidden="true" /> : null}
            <button type="button" className="text" title="移到上一道题前面" aria-label={`上移${questionLabel}`} disabled={!moveAvailability?.up}
              onMouseDown={(event) => event.preventDefault()}
              onClick={run(() => withPosition(value => moveQuestion(editor, value, -1)), true)}><ArrowUp size={14} strokeWidth={1.9} aria-hidden="true" />上移</button>
            <button type="button" className="text" title="移到下一道题后面" aria-label={`下移${questionLabel}`} disabled={!moveAvailability?.down}
              onMouseDown={(event) => event.preventDefault()}
              onClick={run(() => withPosition(value => moveQuestion(editor, value, 1)), true)}><ArrowDown size={14} strokeWidth={1.9} aria-hidden="true" />下移</button>
            <i className="chalklee-question-bar-divider" aria-hidden="true" />
          </> : null}
          {editor.isEditable ? <button
            type="button"
            className="chalklee-question-bar-delete"
            title="删除整道题（可撤销）"
            aria-label={`删除${questionLabel}`}
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => setDeletePreview(true)}
            onMouseLeave={() => setDeletePreview(false)}
            onFocus={() => setDeletePreview(true)}
            onBlur={() => setDeletePreview(false)}
            onClick={run(() => {
              setDeletePreview(false);
              withPosition(value => {
                deleteQuestion(editor, value);
                dispatchChalkLeeFreeAuthoringStatus(editor.view, "question-deleted");
              });
            }, true)}
          ><Trash2 size={14} strokeWidth={1.9} /></button> : null}
          <button
            type="button"
            className="chalklee-question-bar-more"
            aria-label={`${questionLabel}更多操作`}
            aria-expanded={actionsOpen}
            title="更多操作"
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              selectWholeQuestion();
              const nextOpen = !actionsOpen;
              setActionsOpen(nextOpen);
              if (!nextOpen) editor.view.focus();
            }}
          ><MoreHorizontal size={15} strokeWidth={1.9} /></button>
        </div> : null}
        {hasAddItems ? <div className="chalklee-question-add" role="group" aria-label="添加题目内容"
          onMouseLeave={() => setAddPreview(null)}>
          {missingParts.map(([part, label]) => (
            <button key={part} type="button" aria-label={`添加${addLabel(part, label)}`}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => previewAdd(part)} onFocus={() => previewAdd(part)} onBlur={() => setAddPreview(null)}
              onClick={run(() => addPart(part))}><Plus size={14} strokeWidth={1.9} /><span>{addLabel(part, label)}</span></button>
          ))}
          {spaceOffered ? <button type="button" className="chalklee-question-add-extra" aria-label="添加作答区"
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => previewAdd("answerSpace")} onFocus={() => previewAdd("answerSpace")} onBlur={() => setAddPreview(null)}
            onClick={run(addSpace)}><Plus size={14} strokeWidth={1.9} /><span>作答区</span></button> : null}
          {noteOffered ? <button type="button" className="chalklee-question-add-note chalklee-question-add-extra" aria-label="添加备注"
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => previewAdd("note")} onFocus={() => previewAdd("note")} onBlur={() => setAddPreview(null)}
            onClick={run(addNote)}><Plus size={14} strokeWidth={1.9} /><span>备注</span></button> : null}
          {offering ? <button type="button" className="chalklee-question-add-extra" aria-label="变填空"
            title="把选中的文字变成填空线，可撤销（Ctrl+Shift+U）"
            onMouseDown={(event) => event.preventDefault()}
            onClick={run(() => {
              if (!fillChalkLeeSelectionBlank(editor.view)) dispatchChalkLeeFreeAuthoringStatus(editor.view, "fill-blank-needed");
            }, false, true)}><TextCursorInput size={14} strokeWidth={1.9} /><span>变填空</span></button> : null}
          {aiToCheck ? <button type="button" aria-label="核对无误，去掉答案的 AI 标记"
            onMouseDown={(event) => event.preventDefault()}
            onClick={run(() => {
              const transaction = chalkLeeConfirmAiSolutionsTransaction(editor.state, String(node.attrs.id));
              if (transaction) editor.view.dispatch(transaction);
            })}><Check size={14} strokeWidth={1.9} /><span>核对无误</span></button> : null}
        </div> : null}
        {actionsOpen ? <ChalkLeeObjectActions label={`${questionLabel}操作`} anchorSelector=".chalklee-question-bar-more" onClose={() => setActionsOpen(false)}>
          <button type="button" title="复制整题" aria-label="复制整题" onClick={run(() => withPosition(value => duplicateQuestion(editor, value)), true)}><Copy size={14} /><span>复制</span></button>
          {pickable && !picking ? (
            <button type="button" title={`${pickModifierLabel()} 点击题目也可多选`} aria-label="多选"
              onClick={run(() => picks!.toggle(String(node.attrs.id)), true, false)}>
              <SquareCheck size={14} /><span>多选</span>
            </button>
          ) : null}
          {canSplit ? <button type="button" title="拆成单独的题，材料留在原处，题号不变" aria-label="拆开" onClick={run(() => withPosition(value => {
            const transaction = chalkLeeSplitQuestionGroupTransaction(editor.state, value);
            if (!transaction) return;
            editor.view.dispatch(closeHistory(transaction));
            editor.view.dispatch(closeHistory(editor.state.tr));
            dispatchChalkLeeFreeAuthoringStatus(editor.view, "group-split");
          }), true)}><Ungroup size={14} /><span>拆开</span></button> : null}
          {numberMode === "fixed" ? <button type="button" title="取消手动题号，改由题类或顺序自动编号，可撤销" aria-label="取消手动编号" onClick={run(() => withPosition(value => {
            clearChalkLeeManualNumbers(editor.view, [value]);
          }), true)}><Eraser size={14} /><span>取消手动编号</span></button> : null}
          {canPutInBox || inBox || (openWhiteboard && wholeQuestion) || removable || unmarkable
            ? <div className="chalklee-question-actions-divider" role="separator" /> : null}
          {canPutInBox ? <button type="button" title="放进盒子" aria-label="放进盒子" onClick={run(() => withPosition(value => {
            const transaction = chalkLeePutQuestionInBoxTransaction(editor.state, value);
            if (transaction) editor.view.dispatch(transaction);
          }), true)}><PanelTop size={14} /><span>放进盒子</span></button> : null}
          {inBox ? <button type="button" title="移出盒子" aria-label="移出盒子" onClick={run(() => withPosition(value => {
            const transaction = chalkLeeMoveQuestionOutOfBoxTransaction(editor.state, value);
            if (transaction) editor.view.dispatch(transaction);
          }), true)}><SquareArrowOutUpRight size={14} /><span>移出盒子</span></button> : null}
          {openWhiteboard && wholeQuestion ? (
            <button type="button" title="讲解白板" aria-label="讲解白板" onClick={run(() => openWhiteboard(String(node.attrs.id)), true)}>
              <Presentation size={14} /><span>讲解白板</span>
            </button>
          ) : null}
          {removable ? (
            <button type="button" title={removedFromLibrary ? "放回题库，搜题时又能找到" : "移出题库，文档里的题不变"} aria-label={removedFromLibrary ? "放回题库" : "移出题库"}
              onClick={run(() => {
                const auto = numberMode === "auto" ? controlsRef.current?.closest("[data-chalklee-auto-number]")?.getAttribute("data-chalklee-auto-number") : null;
                removal!.set(String(node.attrs.id), !removedFromLibrary, auto ? chalkLeeQuestionNumberName(auto, isGroup)
                  : numberMode === "fixed" || frameNumber ? questionLabel : isGroup ? "这道题组" : "这道题");
              }, true)}>
              {removedFromLibrary ? <ArchiveRestore size={14} /> : <ArchiveX size={14} />}<span>{removedFromLibrary ? "放回题库" : "移出题库"}</span>
            </button>
          ) : null}
          {unmarkable ? (
            <button type="button" title="不再算作题目，题号和内容留在原处" aria-label="不是题目"
              onClick={run(() => withPosition(value => {
                const transaction = chalkLeeUnmarkQuestionTransaction(editor.state, value);
                if (!transaction) return;
                editor.view.dispatch(closeHistory(transaction));
                editor.view.dispatch(closeHistory(editor.state.tr));
                dispatchChalkLeeFreeAuthoringStatus(editor.view, "question-unmarked");
              }), true)}>
              <Pilcrow size={14} /><span>不是题目</span>
            </button>
          ) : null}
          {askAssistant ? (
            <div className="chalklee-question-assistant-actions" role="group" aria-label="ChalkLee AI">
              <small>ChalkLee AI</small>
              {([
                ["similar", CopyPlus, "出相似题"],
                ["easier", TrendingDown, "降低题目难度"],
                ["harder", TrendingUp, "提高题目难度"],
                ["solution", PenLine, "写答案与解析"]
              ] as const).map(([action, Icon, label]) => (
                <button key={action} type="button" title={`用 ChalkLee AI ${label}`} aria-label={`用 ChalkLee AI ${label}`}
                  onClick={run(() => askAssistant({ id: String(node.attrs.id), label: findChalkLeeQuestionContext(editor.state.doc, String(node.attrs.id))?.label ?? null }, action as QuestionAssistantAction), true, false)}>
                  <Icon size={14} /><span>{label}</span>
                </button>
              ))}
            </div>
          ) : null}
        </ChalkLeeObjectActions> : null}
      </div>
      {addPreview !== null ? <span className="chalklee-question-add-preview" style={{ top: addPreview }} aria-hidden="true" contentEditable={false} /> : null}
      {hasNote || noteOpen ? <ChalkLeeQuestionNote editor={editor} questionId={String(node.attrs.id)} note={hasNote ? String(node.attrs.note) : null}
        autoFocus={noteOpen && !hasNote} onClose={() => setNoteOpen(false)} /> : null}
      {hasOutsideGap ? (
        <span
          className="chalklee-question-outside-gap-target"
          contentEditable={false}
          aria-hidden="true"
          onMouseDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            withPosition(value => {
              const size = editor.state.doc.nodeAt(value)?.nodeSize;
              const gap = size ? questionOutsideGapPosition(editor, value, size) : null;
              if (gap !== null) selectQuestionOutsideGap(editor, gap);
            });
          }}
        />
      ) : null}
    </NodeViewWrapper>
  );
}

/** One inspector per active editor, independent of the question's DOM node view. */
export function ChalkLeeQuestionProperties({ editor, context, typeCourse = null, paperContext }: {
  editor: Editor;
  context: ChalkLeeQuestionContext;
  /** The paper's stage and subject (初中物理), which decides the types offered. */
  typeCourse?: string | null;
  /** The paper's years, grades and citation, set in its properties or read from it. */
  paperContext?: QuestionContext & { citation?: string | null };
}) {
  const withQuestion = (action: (position: number, node: ProseMirrorNode) => void) => {
    const current = findChalkLeeQuestionContext(editor.state.doc, context.id);
    if (current) action(current.position, current.node);
  };
  const parent = editor.state.doc.resolve(Math.min(context.position, editor.state.doc.content.size)).parent;
  const paperLevel = ["doc", "box"].includes(parent.type.name);
  // The question a box numbered by its title holds alone is named by the box (例1).
  let boxQuestions = 0;
  if (parent.type.name === "box") parent.forEach(child => { if (["question", "questionGroup"].includes(child.type.name)) boxQuestions++; });
  const framedName = boxQuestions === 1 && chalkLeeNumberingFrame({ type: "box", attrs: parent.attrs }) ? context.label : undefined;
  const isGroup = context.node.type.name === "questionGroup";
  // Subquestions take their group's type, as the question bank lists them.
  const questionType = paperLevel ? chalkLeeQuestionTypeChoice(editor.state.doc, context.position, context.node, typeCourse) : undefined;
  return <QuestionSettings
    ownerNodeId={context.id}
    framedName={framedName}
    node={chalkLeeQuestionWithSolutions(editor.state.doc, context.node)}
    isGroup={isGroup}
    questionType={questionType}
    // Setting a 题类 lets it name the question's number (例1, 练习1): a manual number written by hand is cleared with it.
    onChange={attributes => withQuestion((position, node) => editor.view.dispatch(editor.state.tr.setNodeMarkup(position, undefined, {
      ...node.attrs, ...attributes,
      ...("category" in attributes ? { number: chalkLeeCategoryNumber(node.attrs.number, attributes.category) } : {})
    })))}
    onTypeChange={typeName => withQuestion((position, node) => editor.view.dispatch(editor.state.tr.setNodeMarkup(position, undefined, { ...node.attrs, typeName })))}
    // Subquestions share their group's citation, year and grade.
    paperCitation={paperContext?.citation}
    yearAndGrade={paperLevel && paperContext ? questionContextOf(Array.isArray(context.node.attrs.tags) ? context.node.attrs.tags : [], context.node.attrs.citation, paperContext) : undefined}
    onYearOrGradeChange={(kind, value) => {
      if (editor.isDestroyed) return;
      const transaction = chalkLeeQuestionContextTransaction(editor.state, context.id, kind, value);
      if (!transaction) return;
      editor.view.dispatch(closeHistory(transaction));
      editor.view.dispatch(closeHistory(editor.state.tr));
    }}
    onCitationChange={paperLevel ? citation => withQuestion((position, node) => {
      editor.view.dispatch(closeHistory(editor.state.tr.setNodeMarkup(position, undefined, { ...node.attrs, citation })));
      editor.view.dispatch(closeHistory(editor.state.tr));
    }) : undefined}
    role={chalkLeeQuestionTypeMark(editor.state, context.id)?.role ?? null}
    onTagsChange={change => {
      if (editor.isDestroyed) return;
      const transaction = chalkLeeQuestionTagsTransaction(editor.state, context.id, change);
      if (!transaction) return;
      editor.view.dispatch(closeHistory(transaction));
      editor.view.dispatch(closeHistory(editor.state.tr));
    }}
    onAnswerToggle={label => withQuestion(position => setQuestionChoiceAnswer(editor, position, label))}
    onRegionToggle={(region, present) => withQuestion(position => setQuestionRegion(editor, position, region, present))}
    onOptionLayoutChange={layout => withQuestion(position => setQuestionOptionLayout(editor, position, layout))}
    onOptionAdd={() => withQuestion(position => addQuestionOption(editor, position))}
    onOptionMove={(index, direction) => withQuestion(position => moveQuestionOption(editor, position, index, direction))}
    onOptionDelete={index => withQuestion(position => deleteQuestionOption(editor, position, index))}
    onReturnToEditor={() => editor.view.focus()}
  />;
}

/**
 * The question's own settings, in the same titled cards as the document properties: number, difficulty, score and
 * tags; its options; its answer and analysis; its number. The looks of every question of the document are in the
 * document properties' “样式”.
 */
function QuestionSettings({
  ownerNodeId,
  framedName,
  node,
  isGroup,
  onChange,
  onTagsChange,
  onAnswerToggle,
  onRegionToggle,
  onOptionLayoutChange,
  onOptionAdd,
  onOptionMove,
  onOptionDelete,
  onReturnToEditor,
  questionType,
  onTypeChange,
  paperCitation,
  onCitationChange,
  yearAndGrade,
  onYearOrGradeChange,
  role
}: {
  ownerNodeId: string;
  /** For the question a numbered box names, its name (例1): the number row only says so. */
  framedName?: string;
  node: NodeViewProps["node"];
  isGroup: boolean;
  onChange(attributes: Record<string, unknown>): void;
  onTagsChange(change: ChalkLeeTagChange): void;
  onAnswerToggle(label: string): void;
  onRegionToggle(region: "questionAnswer" | "questionAnalysis", present: boolean): void;
  onOptionLayoutChange(layout: string): void;
  onOptionAdd(): void;
  onOptionMove(index: number, direction: -1 | 1): void;
  onOptionDelete(index: number): void;
  onReturnToEditor(): void;
  /** Shown for a question of the paper, not for a subquestion. */
  questionType?: ChalkLeeQuestionTypeChoice;
  onTypeChange?(typeName: string | null): void;
  paperCitation?: string | null;
  /** Shown for a question of the paper, not for a subquestion. */
  onCitationChange?(citation: string | null): void;
  /** For a question of the paper: the years and grades it is tagged with, and what it takes without such tags. */
  yearAndGrade?: { own: QuestionContext; auto: QuestionContext };
  onYearOrGradeChange?(kind: "year" | "grade", value: number | null): void;
  /** What the question's type means for answering, as a 多选题 taking several letters. */
  role: QuestionTypeRole | null;
}) {
  const [pendingRegionDelete, setPendingRegionDelete] = useState<"questionAnswer" | "questionAnalysis" | null>(null);
  const number = node.attrs.number && typeof node.attrs.number === "object"
    ? node.attrs.number as { mode: "auto" | "fixed" | "none" | "continue"; label?: string }
    : { mode: "auto" as const };
  const optionGroup = node.content.content.find((child) => child.type.name === "optionGroup");
  const optionItems: Array<{ label: string; preview: ReturnType<typeof chalkLeeContentPreviewParts> }> = [];
  optionGroup?.forEach((option) => optionItems.push({
    label: String(option.attrs.label ?? ""),
    preview: chalkLeeContentPreviewParts(option)
  }));
  const optionLabels = optionItems.map((option) => option.label);
  const answerNode = node.content.content.find((child) => child.type.name === "questionAnswer");
  const analysisNode = node.content.content.find((child) => child.type.name === "questionAnalysis");
  const selectedAnswers = chalkLeeChoiceAnswerLabels(answerNode?.toJSON(), optionLabels);
  const toggleRegion = (region: "questionAnswer" | "questionAnalysis", present: boolean, hasContent: boolean) => {
    if (!present) {
      setPendingRegionDelete(null);
      onRegionToggle(region, true);
      return;
    }
    if (hasContent && pendingRegionDelete !== region) {
      setPendingRegionDelete(region);
      return;
    }
    setPendingRegionDelete(null);
    onRegionToggle(region, false);
  };
  // Present, a part reads as what it says, and can be removed (asking once when it has content); absent, added.
  const regionRow = (region: "questionAnswer" | "questionAnalysis", name: string, Icon: LucideIcon, part: ProseMirrorNode | undefined) => {
    const confirming = pendingRegionDelete === region;
    if (!part) return <div className="chalklee-property-row">
      <Icon size={16} strokeWidth={1.75} aria-hidden="true" /><span>{name}</span>
      <button type="button" className="chalklee-property-action" title={`添加${name}`} onClick={() => toggleRegion(region, false, false)}>
        <Plus size={12} aria-hidden="true" />添加
      </button>
    </div>;
    const preview = chalkLeeContentPreviewParts(part);
    return <div className="chalklee-property-row chalklee-region-row">
      <Icon size={16} strokeWidth={1.75} aria-hidden="true" /><span>{name}</span>
      <ContentPreview parts={preview} empty="未填写" />
      <button type="button" className={`chalklee-property-action danger${confirming ? " confirm" : " icon"}`} title={`删除${name}`} aria-label={confirming ? `确认删除${name}` : `删除${name}`}
        onClick={() => toggleRegion(region, true, preview.length > 0)}>
        {confirming ? "确认删除" : <Trash2 size={13} aria-hidden="true" />}
      </button>
    </div>;
  };
  return (
    <div
      className="chalklee-question-settings chalklee-question-settings-panel chalklee-selection-properties"
      data-question-settings-owner={ownerNodeId}
      role="group"
      aria-label={isGroup ? "题组属性" : "题目属性"}
      contentEditable={false}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setPendingRegionDelete(null);
        onReturnToEditor();
      }
    }}>
      <section className="chalklee-property-group" aria-label="常用设置">
        <div className="chalklee-property-card">
          {questionType && onTypeChange ? <div className="chalklee-property-row">
            <Shapes size={16} strokeWidth={1.75} aria-hidden="true" /><span>题型</span>
            <AppSelect className="chalklee-property-select" label="题型" menuWidth="fit" menuAlign="end" value={questionType.own ? questionType.shown : ""}
              onChange={value => onTypeChange(value || null)}
              options={[
                { value: "", label: questionType.own ? "自动识别" : questionType.auto },
                ...questionType.choices.filter(name => questionType.own || name !== questionType.auto).map(name => ({ value: name, label: name }))
              ]} />
          </div> : null}
          <div className="chalklee-property-row" title="讲义里这一题是随讲随练的例题、当堂练习，还是课后作业；模板可以给三类各设一套样式，也各带一套编号。光标在题里时按空格+1/2/3 也可以直接设">
            <BookOpen size={16} strokeWidth={1.75} aria-hidden="true" /><span>题类</span>
            <AppSelect className="chalklee-property-select" label="题类" menuWidth="fit" menuAlign="end" value={node.attrs.category ?? ""}
              onChange={value => onChange({ category: value || null })}
              options={[{ value: "", label: "未设置" }, ...CHALKLEE_QUESTION_CATEGORIES.map((item, index) => ({ value: item.id, label: item.name, meta: `空格${index + 1}` }))]} />
          </div>
          <div className="chalklee-property-row">
            <Gauge size={16} strokeWidth={1.75} aria-hidden="true" /><span>难度</span>
            <AppSelect className="chalklee-property-select" label="题目难度" menuWidth="fit" menuAlign="end" value={node.attrs.difficulty ?? ""} onChange={value => onChange({ difficulty: value || null })}
            options={[{ value: "", label: "未设置" }, ...CHALKLEE_DIFFICULTIES.map(value => ({ value, label: CHALKLEE_DIFFICULTY_LABELS[value] }))]} />
          </div>
          <div className="chalklee-property-row">
            <Award size={16} strokeWidth={1.75} aria-hidden="true" /><span>分值</span>
            <span className="chalklee-paper-number-input chalklee-property-input"><input aria-label="题目分值" type="number" min="0" step="0.5" value={node.attrs.score ?? ""} placeholder="—"
              onChange={event => onChange({ score: event.target.value === "" ? null : Math.max(0, Number(event.target.value)) })} /><small>分</small></span>
          </div>
          {yearAndGrade && onYearOrGradeChange ? <ChalkLeeQuestionContextRows own={yearAndGrade.own} auto={yearAndGrade.auto} onChange={onYearOrGradeChange} /> : null}
          {onCitationChange ? <ChalkLeeCitationField value={typeof node.attrs.citation === "string" ? node.attrs.citation : null} inherited={paperCitation} empty="未设置" label="题目出处"
            title="单独填写的出处印在题号后面，如 2018 蛟川二模" onChange={onCitationChange} /> : null}
          {/* Year and grade tags show as the rows above. */}
          <ChalkLeeQuestionTags tags={(Array.isArray(node.attrs.tags) ? node.attrs.tags as string[] : []).filter(tag => !yearAndGrade || !isQuestionContextTag(tag))} isGroup={isGroup}
            onChange={onTagsChange} icon={<Tag size={16} strokeWidth={1.75} aria-hidden="true" />} />
        </div>
      </section>
      {/* Answers belong to the question, not to its options: a group of their own, before the options' list. */}
      <section className="chalklee-property-group" aria-label="答案与解析">
        <header>答案与解析</header>
        <div className="chalklee-property-card">
          {optionLabels.length ? (
            <div className="chalklee-property-row chalklee-answer-picker" role="group" aria-label="正确答案">
              <SquareCheck size={16} strokeWidth={1.75} aria-hidden="true" /><span>正确答案{chalkLeeChoiceAnswerIsMultiple(role, selectedAnswers) ? "（可多选）" : ""}</span>
              <span className="chalklee-answer-picker-options">
                {optionLabels.map((label) => (
                  <button key={label} type="button" aria-pressed={selectedAnswers.includes(label.toLocaleUpperCase())}
                    onClick={() => onAnswerToggle(label)}>{label}</button>
                ))}
              </span>
            </div>
          ) : null}
          {answerNode || !answeredByParts(node) ? regionRow("questionAnswer", "答案", CircleCheck, answerNode) : null}
          {regionRow("questionAnalysis", "解析", MessageSquareText, analysisNode)}
        </div>
      </section>
      {optionGroup ? <section className="chalklee-property-group" aria-label="选项">
        <header>选项</header>
        <div className="chalklee-property-card">
          <div className="chalklee-property-row">
            <LayoutGrid size={16} strokeWidth={1.75} aria-hidden="true" /><span>排列</span>
            <AppSelect className="chalklee-property-select" label="选项排列" menuWidth="fit" menuAlign="end" value={optionGroup.attrs.layout ?? "auto"} onChange={onOptionLayoutChange}
              options={[{ value: "auto", label: "自动排列" }, { value: "inline", label: "行内排列" }, { value: "one-column", label: "一行一项" }, { value: "two-column", label: "一行两项" }, { value: "four-column", label: "一行四项" }]} />
          </div>
          {optionItems.map((option, index) => (
            <div key={`${option.label}-${index}`} className="chalklee-property-row chalklee-option-row" role="group" aria-label={`选项 ${option.label}`}>
              <strong>{option.label}</strong>
              <ContentPreview parts={option.preview} empty="待填写选项" />
              <button type="button" title={`上移选项 ${option.label}`} aria-label={`上移选项 ${option.label}`} disabled={index === 0} onClick={() => onOptionMove(index, -1)}><ArrowUp size={12} /></button>
              <button type="button" title={`下移选项 ${option.label}`} aria-label={`下移选项 ${option.label}`} disabled={index === optionItems.length - 1} onClick={() => onOptionMove(index, 1)}><ArrowDown size={12} /></button>
              <button type="button" className="danger" title={`删除选项 ${option.label}`} aria-label={`删除选项 ${option.label}`} disabled={optionItems.length <= 2} onClick={() => onOptionDelete(index)}><Trash2 size={12} /></button>
            </div>
          ))}
          <button type="button" className="chalklee-property-row chalklee-property-link chalklee-option-add" disabled={optionItems.length >= 8} onClick={onOptionAdd}>
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" /><span>添加选项</span>
          </button>
        </div>
      </section> : null}
      {/* How the question shows on the paper, seldom changed: its number, or the box that names it instead. */}
      <section className="chalklee-property-group" aria-label="题号">
        <header>题号</header>
        <div className="chalklee-property-card">
          <div className="chalklee-property-row">
            <Hash size={16} strokeWidth={1.75} aria-hidden="true" /><span>题号</span>
            {framedName ? <AppSelect className="chalklee-property-select" label="题号方式" value="frame" disabled onChange={() => undefined}
              title="由所在盒子按标题编号，可在盒子属性中关闭“单独编号”" options={[{ value: "frame", label: `${framedName}（盒子编号）` }]} />
            : <AppSelect className="chalklee-property-select" label="题号方式" menuWidth="fit" menuAlign="end" value={number.mode} onChange={value => {
              const mode = value as "auto" | "fixed" | "none" | "continue";
              onChange({ number: mode === "fixed" ? { mode, label: number.label || "1" } : { mode } });
            }} options={[{ value: "auto", label: "自动编号" }, { value: "fixed", label: "手动编号" }, { value: "none", label: "不显示" },
              // A reading passage's questions run on from the paper's numbers.
              ...isGroup ? [{ value: "continue", label: "小题接着编号" }] : []]} />}
          </div>
          {!framedName && number.mode === "fixed" ? <div className="chalklee-property-row">
            <TextCursorInput size={16} strokeWidth={1.75} aria-hidden="true" /><span>编号</span>
            <span className="chalklee-paper-number-input chalklee-property-input"><input aria-label="题目编号" value={number.label ?? ""} onChange={event => onChange({ number: { mode: "fixed", label: event.target.value } })} /></span>
          </div> : null}
        </div>
      </section>
    </div>
  );
}

/** One line of an option, answer or analysis, its formulas drawn as on the paper; cut short where the row ends. */
function ContentPreview({ parts, empty }: { parts: ReturnType<typeof chalkLeeContentPreviewParts>; empty: string }) {
  if (!parts.length) return <span className="chalklee-content-preview" data-empty="">{empty}</span>;
  return <span className="chalklee-content-preview" title={parts.some(part => part.latex) ? undefined : parts.map(part => part.text).join("")}>
    {parts.map((part, index) => {
      if (!part.latex) return <Fragment key={index}>{part.text}</Fragment>;
      let markup = "";
      try { markup = renderChalkLeeMathMarkup(part.text, "inline-math"); } catch { /* shown as written */ }
      return markup
        ? <span key={index} className="chalklee-content-preview-math" role="math" aria-label={part.text}><span aria-hidden="true" dangerouslySetInnerHTML={{ __html: markup }} /></span>
        : <Fragment key={index}>{part.text}</Fragment>;
    })}
  </span>;
}

function formatQuestionLabel(number: unknown, isGroup: boolean) {
  if (number && typeof number === "object" && "mode" in number) {
    const value = number as { mode: string; label?: string };
    if (value.mode === "fixed" && value.label) return chalkLeeQuestionNumberName(value.label, isGroup);
    if (value.mode === "none") return isGroup ? "题组" : "题目";
  }
  return isGroup ? "题组" : "自动编号题";
}

/** A group may leave its numbers to its subquestions (`continue`); a question reads that as automatic. */
function questionNumberMode(number: unknown, isGroup: boolean): "auto" | "fixed" | "none" | "continue" {
  if (number && typeof number === "object" && "mode" in number) {
    const mode = (number as { mode?: unknown }).mode;
    if (mode === "fixed" || mode === "none") return mode;
    if (mode === "continue" && isGroup) return mode;
  }
  return "auto";
}

/**
 * Where a part added from the margin will appear, in the question's own (unzoomed) pixels: options
 * after the stem or the last option, room to write in at the end of the stem, an answer before the
 * analysis, otherwise the end of the question. Answers kept elsewhere (at the end of the paper, or in
 * a group's summary) have no preview.
 */
function chalkLeeAddPreviewTop(question: HTMLElement | null, part: "optionGroup" | "questionAnswer" | "questionAnalysis" | "note" | "answerSpace", solutionElsewhere: boolean) {
  const content = question?.querySelector<HTMLElement>(":scope > .chalklee-question-object-content > [data-node-view-content-react]");
  if (!question || !content || solutionElsewhere || question.parentElement?.closest(".chalklee-question-object")) return null;
  const box = question.getBoundingClientRect();
  const scale = box.height / (question.offsetHeight || 1) || 1;
  const offset = (y: number) => Math.round((y - box.top) / scale);
  const visible = [...content.children].filter((child): child is HTMLElement => child instanceof HTMLElement && child.getClientRects().length > 0);
  const summary = visible.find(child => child.classList.contains("chalklee-group-solution"));
  const own = visible.filter(child => !child.classList.contains("chalklee-group-solution"));
  const below = (element: HTMLElement | undefined) => element ? offset(element.getBoundingClientRect().bottom) + 4 : null;
  if (part === "optionGroup") return below(own.find(child => child.querySelector("[data-chalklee-options]")) ?? own[0]);
  if (part === "answerSpace") return below(own.find(child => child.dataset.chalkleeRegion === "stem") ?? own[0]);
  // A note goes under everything the question shows, its answers included.
  if (part === "note") return below(visible.at(-1));
  const analysis = part === "questionAnswer" ? own.find(child => child.dataset.chalkleeRegion === "analysis") : undefined;
  const before = analysis ?? summary;
  if (before) return offset(before.getBoundingClientRect().top) - 4;
  return below(own.at(-1));
}
