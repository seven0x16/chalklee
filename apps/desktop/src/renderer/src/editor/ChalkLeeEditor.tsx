import { keptPageHeading } from "../../../shared/conversion/tasks";
import { chalkLeeBoldActive, chalkLeeToggleBold } from "./boldToggle";
import { CHALKLEE_CROP_IMAGE_EVENT, CHALKLEE_REPLACE_IMAGE_EVENT, syncChalkLeeImagePairPagination } from "./imagePairs";
import { croppedFigure, figurePosition, newFigure, replaceFigureAsset } from "./figureEditing";
import { insertTableAtCaret } from "./caretInsertions";
import type { ChalkLeeCropRect } from "./ChalkLeeImageCrop";
import { rememberProjectedSolutions } from "./groupSolutions";
import { projectChalkLeeGroupSolutions } from "./groupSolutionContent";
import type { Editor, JSONContent } from "@tiptap/core";
import "mathlive/static.css";
import { useEditor } from "@tiptap/react";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { closeHistory, isHistoryTransaction } from "@tiptap/pm/history";
import { AddMarkStep, AttrStep, RemoveMarkStep, ReplaceAroundStep } from "@tiptap/pm/transform";
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Bold, ChevronDown, Columns2, Ellipsis, Eraser, FileDown, Highlighter, IndentDecrease, IndentIncrease, Italic, List, ListChecks, ListOrdered, ListPlus, Plus, Printer, Redo2, Save, Strikethrough, Subscript as SubscriptIcon, Superscript as SuperscriptIcon, Type, Underline as UnderlineIcon, Undo2, Wand2, X } from "lucide-react";
import { DatabaseSearch } from "../ui/lucideBackports";
import { memo, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CHALKLEE_CHINESE_FONT_VARIABLE, CHALKLEE_LATIN_FONT_VARIABLE, CHALKLEE_STANDARD_APPEARANCE, chalkLeeFrontPageCount, chalkLeeHeaderFooter, chalkLeeRunningLineVisible, chalkLeeStyleTableCss, chalkLeeUsedAssets, createChalkLeeArchive, compileChalkLeeDesignStyles, mergeChalkLeeDesignStyles, type ChalkLeeBoxStyle, type ChalkLeeDesign, pruneChalkLeeProvenance, openChalkLeeArchiveForEditing, validateChalkLeeSemantics, normalizeChalkLeeDocument, type EditableChalkLeeArchive, type ChalkLeeArchive, type ChalkLeeDocument, type ChalkLeePageAppearance, type ChalkLeeRootNode, type ChalkLeeSourceAnchor, type ChalkLeeTextAppearance, sameChalkLeeValue } from "@chalklee/format";
import type { WriteDocumentResult } from "../../../shared/contracts";
import type { ImageCaptureTarget, KnowledgeInsertionPlacement, OutlineItem, PreviewController, PreviewState, QuestionInsertionPlacement, QuestionInsertionResult, SourceCapturedImage, DocumentFrameBox, SourceFrameArea, SourceFrameChoice, SourceFrameOffer, SourceFrameShot, WordFrameBox, ZoomPoint } from "../viewers/types";
import { documentFrameReplacement, heldReplacement, sourceFrameNames, sourceFramePlaces, sourceFramePlacement, sourceFrameReplacement, sourceFrameSpan, joinedReplacement, type SourceFrameReplaced } from "./sourceFraming";
import { detectedPaperCitation, questionPaperDetected, questionPaperSettled, questionStageFrom, questionStageSubject, questionSubjectFrom, questionTypeCourseFrom, type QuestionSnapshot } from "../../../shared/questionBank/search";
import { workspaceRelativePath } from "../app/workspaceFiles";
import { keepReplacedQuestionPlace, prepareBasketInsertion, prepareQuestionInsertion, questionInsertionAnchorPosition, type BasketInsertionPart } from "./questionInsertion";
import { prepareKnowledgeInsertion } from "../../../shared/questionBank/questionCopy";
import type { KnowledgeSnapshot } from "../../../shared/questionBank/knowledge";
import { buildChalkLeeOutline } from "./outline";
import { virtualizePaper, paperViewport } from "./paperViewport";
import { paginateViewport, suspendPaperPagination } from "./paperPagination";
import { paperSnapshot, prepareOutlineTarget } from "./paperSession";
import { attachOverlayScrollbars } from "../viewers/overlayScrollbars";
import { chalkLeeElementScale } from "./viewport";
import { DOCUMENT_PAGE_GAP_PX } from "../viewers/pageAppearance";
import { fitWidthPercent, normalizeWheelDelta, paperCenteredZoomPoint, wheelZoomPercent } from "../viewers/zoomAnchor";
import { CHALKLEE_PENDING_EDITOR_DRAFT_EVENT, flushChalkLeePendingEditorDrafts, type ChalkLeePendingEditorDraftDetail } from "./mathEditing";
import { CHALKLEE_FREE_AUTHORING_STATUS_EVENT, CHALKLEE_REVEAL_QUESTION_REGION_META, type ChalkLeeFreeAuthoringStatusDetail } from "./extensions/authoringShared";
import { chalkLeePageGapSignature } from "./extensions/pageGaps";
import { ChalkLeeEditorSurface, installNodeViewPortals } from "./nodeViewPortals";
import { makeChalkLeeSequentialNumbersAuto } from "./extensions/questionCommands";
import { ChalkLeeQuestionProperties } from "./extensions/QuestionNodeView";
import { chalkLeeActiveBlockStyle, chalkLeeCanSetBlockStyle } from "./numberedBlocks";
import { chalkLeeImageExtension, chalkLeeTitleFromContent, createQuestionGroupTemplate, createQuestionTemplate, parseQuestionTextBatchDetailed, questionBatchReplacementContent, sanitizeChalkLeeEditorJson, snapshotChalkLeeEditorContent, yieldToEditorInput, type ParsedQuestionBatchSegment, type ParsedQuestionBatchResult, type ChalkLeeQuestionTemplate } from "./editing";
import type { ChalkLeeInsertCommandId } from "./insertCommands";
import { CHALKLEE_ANSWER_SPACE_SHOW_EVENT } from "./answerSpaceInsert";
import { ChalkLeeInsertGrid, chalkLeeMenuGridKeyTarget } from "./ChalkLeeInsertGrid";
import { ChalkLeeMathEditingHost } from "./ChalkLeeMathEditor";
import { requestChalkLeeMathEdit } from "./mathEditing";
import { chalkLeeDirectQuestionPasteTarget, chalkLeePristineBodySelectionPosition, chalkLeeSelectionControlsChanged, createChalkLeeFrameTaskScheduler, createChalkLeeReflowScheduler, isChalkLeeSafeDirectQuestionPaste, isChalkLeePlainTextClipboard, mergeChalkLeeSessionResources, recognitionReplacementWithOriginalParagraphs, setChalkLeeCaretAfterInsertedContent, setChalkLeeInsertedContentSelection, setChalkLeeInsertedQuestionRegionSelection } from "./editorWorkflow";
import { alignChalkLeePageGaps, chalkLeeColumnLayout, chalkLeeEditedInlineImageStem, chalkLeeEditedTopLevelStem, chalkLeeEditedTopLevelText, chalkLeeLayoutAssetsLoading, chalkLeePageContentClipPath, createChalkLeePaginationSettler, currentChalkLeeViewportPage, measureWithoutChalkLeePageGaps } from "./pagination";
import { CHALKLEE_FONT_SIZE_PRESETS, chalkLeeFontChoice, chalkLeeFontFamilyOptions, chalkLeeTextFontScript, normalizeChalkLeeFontSize, type ChalkLeeToolbarFlatItem, type ChalkLeeToolbarOverflowItem } from "./toolbar";
import { useLocalFontFamilies } from "./localFonts";
import { compressLargeDocumentEntry } from "./documentCompression";
import { CHALKLEE_AUTO_SAVE_EVENT, readChalkLeeAutoSavePreference, writeChalkLeeAutoSavePreference } from "./autoSave";
import { CHALKLEE_ACTIVE_QUESTION_EVENT, CHALKLEE_REVEAL_QUESTION_EVENT, findChalkLeeQuestionContext, findChalkLeeWholeQuestionContext, selectedChalkLeeQuestionContext } from "./editorContext";
import { CHALKLEE_PAPER_ELEMENT_NAMES, ChalkLeeInspectorContext, sameChalkLeeInspectorSubject, useChalkLeeInspector, type ChalkLeeInspectorBox, type ChalkLeeInspectorSubject } from "./inspectorContext";
import { InspectorSubpage } from "./InspectorSubpage";
import { CHALKLEE_LAYOUT_SAVED_EVENT, DEFAULT_SAMPLE_BOX_LABEL, findLayoutSampleTarget, isDefaultSampleBoxLabel, LayoutSampleBanner, LayoutSampleContext, layoutSampleOverlayRect, saveChalkLeeLayoutSample, type ChalkLeeLayoutSample, type ChalkLeeLayoutSavedDetail } from "./layoutSampleTab";
import { chalkLeeAddTemplateBoxTransaction, chalkLeeDeleteTemplateBoxTransaction, chalkLeeRenameTemplateBoxTransaction, chalkLeeTemplateBoxKeywordsTransaction } from "./templateBoxes";
import { trackChalkLeeQuestionSelection } from "./questionSelection";
import { chalkLeePageSettingsTransaction, type ChalkLeePagePatch } from "./pageSettings";
import { chalkLeeBodySettingsTransaction, type ChalkLeeBodyPatch } from "./bodySettings";
import { presentChalkLeePaper } from "./presentation";
import { ChalkLeePartDeleteButton } from "./ChalkLeePartDeleteButton";
import { ChalkLeeIndentRuler } from "./ChalkLeeIndentRuler";
import { ChalkLeeQuestionMergeButton } from "./ChalkLeeQuestionMergeButton";
import { ChalkLeeKnowledgeLayer } from "./ChalkLeeKnowledgeLayer";
import { ChalkLeeSelectionMarks } from "./ChalkLeeSelectionMarks";
import { ChalkLeeKnowledgeProperties } from "./ChalkLeeKnowledgeProperties";
import { chalkLeeInsertKnowledgeTransaction, chalkLeeKnowledgeAt, chalkLeeKnowledgeDocument, chalkLeeKnowledgeInsertPlan, chalkLeeKnowledgeMarksTransaction, chalkLeeKnowledgePairTransaction, chalkLeeKnowledgePieces, chalkLeeKnowledgeSpans, chalkLeeSelectKnowledgeTransaction, chalkLeeKnowledgeAfter, chalkLeeKnowledgeReplacePlan, type ChalkLeeKnowledgePiece } from "./knowledgePieces";
import { withKnowledgeDetails, withKnowledgeLevel, withKnowledgeRange, withoutKnowledge, type KnowledgeDetailsPatch, type KnowledgeMarkState } from "../../../shared/questionBank/knowledgeMarks";
import { chalkLeeQuestionNames } from "./questionNames";
import { chalkLeeLayoutWithPaperPreview, chalkLeePaperElements, chalkLeePaperElementsTransaction, type ChalkLeePaperElement, type ChalkLeePaperElementsPatch, type ChalkLeePaperStylePreview } from "./paperElements";
import { ChalkLeePaperElementProperties } from "./ChalkLeePaperElementProperties";
import { chalkLeeQuestionNumberPaperAttributes } from "./autoNumbers";
import { setChalkLeeQuestionTypeCourse } from "./questionTypeMarks";
import { ChalkLeeCoverLayer } from "./ChalkLeeCover";
import { ChalkLeeTableOfContentsLayer } from "./ChalkLeeTableOfContents";
import { chalkLeeEditorTocEntries } from "./tableOfContents";
import { CHALKLEE_QUESTION_NOTE_OPEN_EVENT, chalkLeeDocumentHasQuestionNotes } from "./ChalkLeeQuestionNote";
import { MIN_ISOLATED_PAPER_BLOCKS, chalkLeeDocumentHasStripeChoice, setChalkLeeQuestionStripes, useQuestionStripesPreference } from "./questionStripes";
import { chalkLeeDocumentHasCitations, chalkLeeDocumentHasDifficulty } from "./questionCitations";
import { chalkLeePaperLead, chalkLeePaperSettings, chalkLeePaperSettingsTransaction, withChalkLeePaperSettings, type ChalkLeePaperSettings } from "./paperSettings";
import { AppSelect } from "../ui/AppSelect";
import { ChalkLeeToolbarOverflowSlot, focusChalkLeeOverflowControl, useChalkLeeToolbarOverflow } from "./ChalkLeeToolbarOverflow";
import { useChalkLeeToolbarPopovers } from "./useChalkLeeToolbarPopovers";
import { ChalkLeeLineInsertMenu } from "./ChalkLeeLineInsertMenu";
import { resolveChalkLeeLineInsertTarget, type ChalkLeeLineInsertTarget } from "./lineInsert";
import { prepareWorkspaceEditors, registerWorkspaceEditor } from "../workspace/editorSessions";
import { ChalkLeeQuestionBasketBindingContext, QuestionBasketContext, type ChalkLeeQuestionBasketBinding, usePaperQuestionBasket } from "./questionBasket";
import { ChalkLeeQuestionPickBindingContext, QuestionPickContext, pickRange, type ChalkLeeQuestionPickBinding, type PickedQuestion } from "../questionBank/questionPicks";
import { ChalkLeeQuestionRemovalBindingContext, QuestionRemovalContext, type ChalkLeeQuestionRemovalBinding } from "../questionBank/questionRemoval";
import { chalkLeeIsPickPress, chalkLeePickClickQuestion, chalkLeePickableQuestionIds, chalkLeePickableQuestions } from "./questionPicking";
import { useChalkLeeBasketDrop } from "./basketDrop";
import type { FigureAgentRequest } from "../../../shared/redraw/figureAgent";
import { answerFigures, ChalkLeeFigureRedrawsContext, figureIds as chalkLeeFigureIds, figureInSight, figurePictures, FigureRedraws, type FigureActivity, type FigureHandOff } from "./figureRedraws";
import { FigureBatch, FigureBatchList } from "./FigureBatch";
import { ChalkLeeLineSteps } from "./ChalkLeeLineSteps";
import { ChalkLeeTypeCoverageDialog } from "./ChalkLeeTypeCoverage";
import { ChalkLeeFormatBasesDialog } from "./ChalkLeeFormatBases";
import { ChalkLeeSaveTemplateDialog } from "./ChalkLeeSaveTemplate";
import { CHALKLEE_SAVE_AS_TEMPLATE_EVENT, takeChalkLeeSaveAsTemplateRequest } from "./templateCommands";
import { chalkLeeLineHeightAtCaret, chalkLeeLineHeightTransaction, chalkLeeLineStyleKeyAtCaret } from "./lineHeightSteps";
import { chalkLeeStyleKeyLabel, chalkLeeStyleLookIn } from "./paragraphStyleEdits";
import { FigureRedrawPanel } from "./FigureRedrawPanel";
import { FigureHandOffContext, FigureHandOffOffer, figureHandOffText, type FigureHandOffApi } from "./FigureHandOff";
import { ChalkLeeImageAssistantBindingContext, ChalkLeeQuestionAssistantBindingContext, chalkLeeRecognizableImage, QuestionAssistantContext, type QuestionAssistantAction } from "./questionAssistant";
import { ChalkLeeQuestionWhiteboardBindingContext, QuestionWhiteboardContext } from "./questionWhiteboard";
import { ChalkLeeQuestionReplaceBindingContext, QuestionReplaceContext, chalkLeeQuestionReplaceRequest, type ChalkLeeQuestionReplaceBinding } from "./questionReplace";
import type { WhiteboardAssetBinary } from "../whiteboard/WhiteboardQuestionView";
import type { WhiteboardQuestionDescriptor } from "../whiteboard/WhiteboardOverlay";
import { CHALKLEE_REGION_ASSISTANT_EVENT, type ChalkLeeRegionAssistantDetail } from "./regionAssistant";
import { ChalkLeeFindBar } from "./ChalkLeeFindBar";
import { ChalkLeeTableSizePicker } from "./ChalkLeeTableSizePicker";
import { findChalkLeeConversionPlace } from "./conversionPlace";
import { chalkLeeHighlightShown, chalkLeeNodeHighlightTransaction, chalkLeeNodesHighlightTransaction, chalkLeeSearchHighlightKey, chalkLeeSearchHighlightTransaction } from "./searchHighlight";
import { inSourceSight, missingQuestionArea, questionPartOf, questionParts, sourceInsertionAfter, sourceNodeAt, sourcePlaceOf, sourcePlacesByNode, sourceQuestionRegion, withFigurePlaces, type QuestionPart, type SourceBox, type SourcePlace, type SourceRegionPart } from "./sourceLinks";
import { documentTextBlocks } from "./wordSourceLinks";
import type { SourceScrollBlock } from "../app/sourceScrollSync";
import type { DormantPaperView, PaperAgentConnection } from "./dormantPaper";
import type { AgentEditorRequest, AgentEditorSnapshot } from "../../../shared/agent/editing";
import { chalkLeeAgentAppearanceTransaction, chalkLeeAgentContentTransaction, chalkLeeAgentDocumentTransaction, chalkLeeAgentQuestionTransaction, chalkLeeAgentRunStep, chalkLeeEndsAgentRun, type ChalkLeeAgentRun } from "./agentTransaction";
import { chalkLeeDesignLayoutCss } from "./designLayout";
import { chalkLeeBoxLabel, chalkLeeBoxStyleName, chalkLeeEditorLayout, withChalkLeeEditorLayout, type ChalkLeeEditorLayout } from "./layoutAppearance";
import { chalkLeeInsertBoxTransaction, chalkLeeSelectBoxTransaction, findChalkLeeBox, selectedChalkLeeBox } from "./extensions/boxNodes";
import { ChalkLeeBoxProperties, chalkLeeBoxStyleTitle } from "./ChalkLeeBoxProperties";
import { ChalkLeeDocumentStyles, type ChalkLeeDocumentStylePart, type ChalkLeeTemplateBoxItem } from "./ChalkLeeDocumentStyles";
import { chalkLeeCurrentRunningPreset } from "../../../shared/document/paperPresets";
import type { ChalkLeeDocumentLooks } from "./ChalkLeeLayoutGallery";
import { chalkLeeCurrentLayoutName, chalkLeeHeadingLevelLookOf, chalkLeeHeadingLevelLookTransaction, chalkLeeLayoutLookPreview, chalkLeeLayoutTransaction, chalkLeeLooksLike, type ChalkLeeLookPreview } from "./documentLooks";
import type { ChalkLeeHeadingLevelLook } from "../../../shared/document/headingPresets";
import { chalkLeeDefaultBoxKeywords, chalkLeeLabelKind, chalkLeeLayoutAppliedBody, chalkLeeLayoutFromDocument, type ChalkLeeLayout } from "../../../shared/document/layouts";
import { chalkLeeLayoutFromSampleDocument } from "../../../shared/document/layoutSample";
import { CHALKLEE_BOX_STYLE_PREVIEW_NAME, ChalkLeeBoxStylePreviewContext, chalkLeeBoxStylesCss, type ChalkLeeBoxStylePreview } from "./boxStyles";
import { ChalkLeePageDecorationLayer, ChalkLeeRunningLines } from "./ChalkLeeRunningLines";
import { chalkLeeSequentialNumbersAsAuto } from "../../../shared/document/numbering";
import { SaveSplitControl, ChalkLeeToolbarCombo, ToolbarButton, ChalkLeeTextColorPalette, ChalkLeeHighlightColorPalette, LineHeightMenu, FontSettingMenuItem, ToolbarSplitMenu } from "./toolbarControls";
import { chalkLeeExtensions } from "./editorSchema";
import { prepareEditorContent, prepareInsertedEditorContent } from "./editorContent";
import { base64, ChalkLeeImageDisplayContext, chalkLeeImageClipboardExtension, createChalkLeeImageDisplayUrls } from "./imageDisplayUrls";
import { releaseChalkLeeHistoryCache } from "./historyCache";
import { pageStyle, pageBackgroundStyle, pageSizePx, pageContentHeightPx, type ChalkLeeZoomAnchor, captureChalkLeeZoomAnchor, restoreChalkLeeZoomAnchor, clampZoom } from "./pageView";
import { applyChalkLeeMeasuredGaps, discardChalkLeeColumnQuestionMeasurer, discardChalkLeeFlowMeasurements, fitChalkLeeWideFormulas, reflowChalkLeeColumns, measureChalkLeePagination, rememberChalkLeeDisplayedFlow, rememberIntactBlocks, intactBlockEditKeepsPagination, type IntactBlockMeasurements } from "./paginationMeasure";
import { createChalkLeePrintRoot } from "./printRoot";
import { chalkLeeContentHasMath, chalkLeeShownDocument, chalkLeeShownFontFamilies, chalkLeeWordDocument, useChalkLeeChineseFont, useChalkLeeLatinFont } from "./latinFont";
import { chalkLeePaperFontFamilies, chalkLeePaperFontStyle } from "../../../shared/document/bodyFonts";
import { createChalkLeePaginatedPrintRoot } from "./paginatedPrint";
import { decodeChalkLeePrintImages, PRINT_IMAGE_SELECTOR } from "./printImages";
import { DocumentOutputDialog, type DocumentOutputAction } from "./DocumentOutputDialog";
import { changePaperView, initialPaperView, paperViewFromOptions, paperViewOptions, revealPaperView, type PaperView, type TeacherContentPresent } from "./outputChoice";
import { chalkLeeAiSolutionsPresent, chalkLeeOwnAnswerSpacePresent, chalkLeeSolutionsPresent, editorQuestionStats } from "./paperSolutions";
import { chalkLeeLayoutLabels, chalkLeeLayoutReport } from "./layoutReport";
import { chalkLeePointedAt, chalkLeeSelectionDescription, sameChalkLeePointedAt } from "./selectionContext";
import { ASSISTANT_SOURCE_FRAME_PLACES, type AssistantPointedAt, type AssistantSourceFrame } from "../../../shared/agent/assistant";
import { normalizeOutputPages, outputAnswerSpaceByDefault, outputNotesPresent, outputSolutionEntries, outputSolutionsPresent, outputSolutionsTitle, type DocumentOutputOptions } from "../../../shared/document/output";
import { CHALKLEE_APPENDIX_READONLY_NOTICE_EVENT, CHALKLEE_EDIT_APPENDIX_QUESTION_EVENT, flushChalkLeeSolutionsAppendix, setChalkLeeSolutionsAppendix, type ChalkLeeSolutionsAppendixSource } from "./solutionsAppendix";
import { studentAnswerRooms } from "../../../shared/document/answerSpace";
import { CHALKLEE_TRANSIENT_ROOMS_META, flushChalkLeeTransientRooms, setChalkLeeAnswerSpaceSubject, setChalkLeeTransientRooms, type ChalkLeeTransientRooms } from "./transientAnswerSpace";
import { chalkLeeOutputBuffer } from "../../../shared/document/outputBuffer";
import { chalkLeeExistingPictureEdit } from "./paragraphEdits";
import { nextQuestionAmong, sameQuestionStats, type ChalkLeeQuestionStats } from "../../../shared/document/questionStats";
import { questionTemplateLabel, insertTopLevelContent, insertQuestionContent, chalkLeeBoxQuestionRange, insertContentsAt, topLevelInsertPosition, editorBlockInsertionDestination, captureEditorBlockInsertionBookmark, resolveEditorBlockInsertionBookmark, blockInsertionLocationLabel } from "./blockInsertion";
import { setSelectedBlockStyle, isTextAligned, activeTextAlignment, alignmentLabel, alignmentIcon, normalizeToolbarColor, setTextAlignment, currentTextBlock, setTextFontFamily, setTextStyleAttribute, activeListType, toggleSelectedListType, adjustSelectedBlockIndent } from "./textFormatting";
import { type ChalkLeeImageData, chalkLeeImageFiles, readChalkLeeImageFile } from "./imageFiles";

/**
 * One place framed on the original that ChalkLee AI reads from one picture: what of the document boxes drawn on it with
 * them hold (`chosen`), and the rest of them as printed: the boxes on a PDF, or what of the document Word boxes hold; with
 * where a box drawn on the document over nothing says what is read goes (`caret`).
 */
type FramedPlace = ({ parts: SourceRegionPart[]; sourceId?: string } | WordFrameBox) & { chosen: SourceFrameReplaced[]; caret?: { id?: string; index: number }; framed?: boolean };
/**
 * What ChalkLee AI reading one place framed does, with where its picture stands in the meantime and what it replaces, by
 * name; for a place framed on the document alone (`fix`), what it puts right and the pages of the original it is from.
 */
type FramePlace = Omit<SourceFrameOffer, "groups" | "places" | "fixes"> & { position?: number; empty?: boolean; parts?: { id: string; label: string }[]; pages?: number[] };
/** Where boxes are on the original's pages, as the teacher would say it: 第 6 页从上往下 12%～58%、70%～90%. */
function printedWhere(parts: readonly SourceRegionPart[]) {
  const pages = new Map<number, string[]>();
  for (const { page, box } of [...parts].sort((a, b) => a.page - b.page || a.box[1] - b.box[1])) {
    pages.set(page, [...pages.get(page) ?? [], `${Math.round(box[1] / 10)}%～${Math.round((box[1] + box[3]) / 10)}%`]);
  }
  return [...pages].map(([page, spans]) => `第 ${page} 页从上往下 ${spans.join("、")}`).join("，");
}
/** How many of the boxes framed are on the original; those on the document are counted after them. */
const originalCount = (area: SourceFrameArea) => "parts" in area ? area.parts.length : area.boxes.length;
/** The caret a box drawn on the document holding nothing stands for: after the top block the block above it is in. */
function afterCaret(doc: ProseMirrorNode, after: string | null | undefined): { id?: string; index: number } | undefined {
  if (after === undefined) return undefined;
  if (after === null) return { index: 0 };
  let found: { id?: string; index: number } | undefined;
  doc.forEach((node, _offset, index) => {
    if (found) return;
    let holds = node.attrs.id === after;
    if (!holds) node.descendants(inner => { if (!holds && inner.attrs.id === after) holds = true; return !holds; });
    if (holds) found = { index, ...(typeof node.attrs.id === "string" ? { id: node.attrs.id } : {}) };
  });
  return found;
}
/** Boxes on a page as it is read: by page, column by column, then down. */
const readingOrder = (a: SourceRegionPart, b: SourceRegionPart) => a.page - b.page
  || (a.box[0] + a.box[2] <= b.box[0] + 10 ? -1 : b.box[0] + b.box[2] <= a.box[0] + 10 ? 1 : a.box[1] - b.box[1]);
/**
 * The boxes (as indexes) of what is framed that make one place, as one: what boxes drawn on the document with them hold,
 * the rest as printed — a PDF's boxes, Word boxes' blocks together — and where a box on the document over nothing is.
 */
function framedPlace(doc: ProseMirrorNode, area: SourceFrameArea, boxes: readonly number[], choices: readonly (SourceFrameChoice | undefined)[]): FramedPlace {
  // A box on the document is what of it the place stands for, as a selection there would be.
  const count = originalCount(area), own = boxes.filter(index => index < count), framed = boxes.filter(index => index >= count).map(index => area.documents![index - count]);
  const selected = (index: number) => {
    if (index >= count) return documentFrameReplacement(doc, new Set(area.documents![index - count].blocks));
    const choice = choices[index];
    return choice ? joinedReplacement(doc, choice.selected) : [];
  };
  const chosen = joinedReplacement(doc, ...boxes.map(selected)), printed = own.filter(index => !selected(index).length);
  // A box drawn on the document where it has nothing says where what is read goes.
  const below = framed.find(box => !box.blocks.length && box.after !== undefined), at = below ? afterCaret(doc, below.after) : undefined;
  const picked = { chosen, ...(at ? { caret: at } : {}), ...(framed.length ? { framed: true } : {}) };
  if ("parts" in area) return { parts: printed.map(index => ({ page: area.parts[index].page, box: area.parts[index].box })), sourceId: area.sourceId, ...picked };
  const held = boxes.map(index => area.boxes[index]);
  return { blocks: [...new Set(printed.flatMap(index => area.boxes[index].blocks))], ...(held.some(box => box.after === undefined) ? {} : { after: held[0].after }), ...picked };
}
/** The top block of the document the caret was picked in for a box: by its id, else where it was; -1 where it is gone. */
function caretBlock(doc: ProseMirrorNode, caret: { id?: string; index: number }) {
  if (caret.id) {
    let found = -1;
    doc.forEach((node, _offset, index) => { if (found < 0 && node.attrs.id === caret.id) found = index; });
    if (found >= 0) return found;
  }
  return caret.index < doc.childCount ? caret.index : -1;
}

interface PendingPageLayout {
  doc: ProseMirrorNode;
  content: HTMLElement;
  width: number;
  scale: number;
  pagination: ReturnType<typeof measureChalkLeePagination>;
}

interface ChalkLeeEditorProps {
  filePath: string;
  modifiedAt: number | null;
  active: boolean;
  showToolbar?: boolean;
  /** The paper as an output shows it: a PDF exported, a print or ChalkLee AI's page preview. */
  initialSolutionVisibility?: DocumentOutputOptions;
  initialDormantView?: DormantPaperView;
  agentConnection?: PaperAgentConnection;
  banner?: ReactNode;
  /** A layout's sample paper: saving puts its look back into the layout, and nothing is written to a file. */
  layoutSample?: ChalkLeeLayoutSample;
  sourceCompare?: { shown: boolean; onToggle(): void };
  /** 分屏搜索 at the right end of the toolbar, beside the paper: to replace what the caret is in or put things in. */
  libraryBeside?: { shown: boolean; onToggle(): void };
  onController(controller: PreviewController | null): void;
  onState(state: Partial<PreviewState>): void;
  onOutline(items: OutlineItem[]): void;
  onError(message: string): void;
  onDirtyChange(dirty: boolean): void;
  onSaved(result: WriteDocumentResult, automatic: boolean, document: ChalkLeeDocument, savedArchive?: ChalkLeeArchive): void;
  /** How many pictures are being redrawn and how many drawings wait to be checked, for the document's tab. */
  onFigureActivity?(activity: FigureActivity): void;
  /** Opens the ChalkLee AI settings, from a notice that asks for a model. */
  onOpenAiSettings?(): void;
  /** Opens the settings page about outside connections, from what was handed to an AI app outside ChalkLee. */
  onOpenConnectionSettings?(): void;
}

const CHALKLEE_WHEEL_IDLE_MS = 180;
const CHALKLEE_AUTO_SAVE_DELAY_MS = 1200;
/** How long the first pagination waits for the pictures and fonts still loading. The paper shows after 4 seconds whatever happens. */
const LAYOUT_ASSETS_WAIT_MS = 1500;
/** The paragraph type menu's command that gives every heading of a level the look of the one formatted by hand. */
const HEADING_LOOK_EVERYWHERE = "heading-look-everywhere";

/** How the paragraph type keys are written: ⌘1 on a Mac, Ctrl+1 elsewhere. */
// The isolated print/preview window has no desktop API: the toolbar still draws there, as Ctrl+.
const blockStyleKey = (key: number) => `${window.chalkLee?.platform === "darwin" ? "⌘" : "Ctrl+"}${key}`;

/** The parts of questions a selection is in, innermost first, as `questionParts` gives them. */
function selectionQuestionParts(selection: EditorState["selection"]): QuestionPart[] {
  return questionParts(selection.$from.doc, selection.from, selection instanceof NodeSelection ? selection.node : null);
}

/** A place on a PDF original with the area of the innermost of these parts of questions that it prints, if any. */
function withQuestionRegion(place: SourcePlace, anchors: readonly ChalkLeeSourceAnchor[], parts: readonly QuestionPart[]): SourcePlace {
  for (const part of parts) {
    const region = sourceQuestionRegion(anchors, part, place.sourceId);
    if (region) return { ...place, region };
  }
  return place;
}

/**
 * Where a block the original does not locate is, by the question it is in: the area of that question, as for a line
 * written into the material of a question just put together. Undefined where no part of it is located either.
 */
function questionRegionPlace(anchors: readonly ChalkLeeSourceAnchor[], parts: readonly QuestionPart[], nodeId: string): SourcePlace | undefined {
  for (const part of parts) {
    const ids = new Set(part.ids);
    const located = anchors.find(anchor => ids.has(anchor.nodeId) && anchor.locator?.kind === "pdf");
    const region = located && sourceQuestionRegion(anchors, part, located.sourceId);
    if (located && region?.parts.length) return { nodeId, sourceId: located.sourceId, page: region.parts[0].page, region };
  }
  return undefined;
}

/** The ids of the nodes a selection is in, innermost first; a selected node itself before them. */
function selectionNodeIds(selection: EditorState["selection"]): string[] {
  const ids: string[] = [];
  if (selection instanceof NodeSelection && typeof selection.node.attrs?.id === "string" && selection.node.attrs.id) ids.push(selection.node.attrs.id);
  for (let depth = selection.$from.depth; depth >= 1; depth--) {
    const id = selection.$from.node(depth).attrs?.id;
    if (typeof id === "string" && id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

const QUESTION_PICK_ESCAPE_KEY = new PluginKey("chalkLeeQuestionPickEscape");

// Keep one physical sheet per page for scrolling, page lookup and print.
// When the page count changes React only reconciles the affected batches.
const SHEETS_PER_BATCH = 32;
const PaperSheets = memo(function PaperSheets({ start, count, background, height }: {
  start: number; count: number; background: React.CSSProperties; height: number;
}) {
  return <>{Array.from({ length: count }, (_, i) =>
    <div key={start + i} className="chalklee-paper-sheet" style={{ ...background, top: (start + i) * (height + DOCUMENT_PAGE_GAP_PX) }} />
  )}</>;
});

export const ChalkLeeEditorPane = memo(function ChalkLeeEditorPane({ data, onError, ...props }: ChalkLeeEditorProps & { data: ArrayBuffer }) {
  const [editableArchive, setEditableArchive] = useState<EditableChalkLeeArchive | null>(null);

  useEffect(() => {
    let disposed = false;
    void openChalkLeeArchiveForEditing(data)
      .then((result) => {
        if (!disposed) setEditableArchive(result);
      })
      .catch((error) => {
        if (!disposed) onError(errorMessage(error));
      });
    return () => { disposed = true; };
  }, [data, onError]);

  if (!editableArchive) return <div className="chalklee-editor-loading"><span className="loading-spinner" /><strong>正在打开结构化讲义…</strong></div>;
  return <LoadedChalkLeeEditor {...props} onError={onError} editableArchive={editableArchive} />;
});

/** Marks the step that gives a sample's whole heading level the look formatted on one of them. */
const SAMPLE_HEADING_LOOK = "chalkleeSampleHeadingLook";

export const LoadedChalkLeeEditor = memo(function LoadedChalkLeeEditor({
  editableArchive,
  filePath,
  modifiedAt,
  active,
  showToolbar = true,
  initialSolutionVisibility,
  initialDormantView,
  agentConnection,
  banner,
  layoutSample,
  sourceCompare,
  libraryBeside,
  onController,
  onState,
  onOutline,
  onError,
  onDirtyChange: reportDirtyChange,
  onSaved,
  onFigureActivity,
  onOpenAiSettings,
  onOpenConnectionSettings
}: ChalkLeeEditorProps & { editableArchive: EditableChalkLeeArchive }) {
  const { archive } = editableArchive;
  const archiveRef = useRef(archive);
  const inspector = useChalkLeeInspector();
  // A sample paper carries template: true so properties show only template settings, while keeping ChalkLee AI available.
  const sampleInspector = useMemo(() => layoutSample ? { ...inspector, template: true } : inspector, [inspector, layoutSample]);
  const [sampleTarget, setSampleTarget] = useState<ChalkLeeLayoutSample | null>(layoutSample ?? null);
  const sampleTargetRef = useRef(sampleTarget);
  const layoutSamples = useContext(LayoutSampleContext);
  const openLayoutSample = layoutSamples?.open;
  // A template's sample paper has changes to keep only when its template would change: the words only show the look,
  // so typing in them or formatting them is not an unsaved change, and closing or quitting does not ask about it.
  const isSample = useRef(Boolean(layoutSample)).current;
  const sampleBaselineRef = useRef<ChalkLeeLayout | null>(null);
  const sampleChangedRef = useRef(false);
  const [sampleChanged, setSampleChanged] = useState(false);
  const sampleLook = (currentEditor?: Editor | null) => {
    const document = currentEditor && !currentEditor.isDestroyed
      ? { ...archiveRef.current.document, content: sanitizeChalkLeeEditorJson(currentEditor.getJSON()) as ChalkLeeRootNode }
      : archiveRef.current.document;
    const activeLayout = (currentEditor && !currentEditor.isDestroyed
      ? currentEditor.state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null
      : null) ?? layoutRef.current;
    return chalkLeeLayoutFromSampleDocument(document, "", { boxKeywordsById: activeLayout?.templateBoxKeywords });
  };
  const trackSampleLook = (currentEditor?: Editor | null) => {
    if (!isSample) return;
    const look = sampleLook(currentEditor);
    if (!sampleBaselineRef.current) { sampleBaselineRef.current = look; return; }
    const changed = !sameChalkLeeValue(look, sampleBaselineRef.current);
    if (changed === sampleChangedRef.current) return;
    sampleChangedRef.current = changed;
    setSampleChanged(changed);
  };
  const onDirtyChange = useCallback((value: boolean) => { if (!isSample) reportDirtyChange(value); }, [isSample, reportDirtyChange]);
  useEffect(() => { if (isSample) reportDirtyChange(sampleChanged); }, [isSample, sampleChanged, reportDirtyChange]);
  const inspectorHostRef = useRef(inspector.host);
  inspectorHostRef.current = inspector.host;
  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(null);
  const modifiedAtRef = useRef(modifiedAt);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLElement>(null);
  const paperViewportRef = useRef<HTMLDivElement>(null);
  const scrollbarXRef = useRef<HTMLDivElement>(null);
  const scrollbarYRef = useRef<HTMLDivElement>(null);
  const saveMenuRef = useRef<HTMLDivElement>(null);
  const insertMenuRef = useRef<HTMLDivElement>(null);
  const formatMenuRef = useRef<HTMLDivElement>(null);
  const textColorMenuRef = useRef<HTMLDivElement>(null);
  const highlightColorMenuRef = useRef<HTMLDivElement>(null);
  const indentMenuRef = useRef<HTMLDivElement>(null);
  const alignmentMenuRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const toolbarRowRef = useRef<HTMLDivElement>(null);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const saveCompletionRef = useRef<{ promise: Promise<void>; resolve(): void } | null>(null);
  const fileOperationPausedRef = useRef(false);
  const [fileOperationPaused, setFileOperationPaused] = useState(false);
  const revisionRef = useRef(0);
  // Counts the teacher's edits only, not the room the paper puts in and takes away as it shows (see transientAnswerSpace.ts).
  const editRevisionRef = useRef(0);
  const lastEditAtRef = useRef(0);
  const textUiTimerRef = useRef<number | undefined>(undefined);
  const savedRevisionRef = useRef(0);
  const pendingEditorDraftsRef = useRef(new Set<string>());
  const [pendingEditorDraftCount, setPendingEditorDraftCount] = useState(0);
  const initialPristineFocusAppliedRef = useRef(Boolean(initialDormantView));
  const pageAppearanceRef = useRef(archive.document.appearance.page);
  const bodyAppearanceRef = useRef(archive.document.appearance.body);
  const [paperSettings, setPaperSettings] = useState(() => chalkLeePaperSettings(archive.document.metadata));
  const paperSettingsRef = useRef(paperSettings);
  const designRef = useRef(archive.document.appearance.design);
  const [design, setDesign] = useState(archive.document.appearance.design);
  const layoutRef = useRef<ChalkLeeEditorLayout>(chalkLeeEditorLayout(archive.document));
  const [layout, setLayout] = useState(layoutRef.current);
  // A cover, contents, header or footer selected on the paper, and a look previewed from its style panel.
  const [paperElement, setPaperElement] = useState<ChalkLeePaperElement | null>(null);
  const [paperStylePreview, setPaperStylePreview] = useState<ChalkLeePaperStylePreview | null>(null);
  // The sheet each top-level heading is on, for the page numbers in the contents.
  const [headingPages, setHeadingPages] = useState<Record<string, number>>({});
  // A whole layout or a heading look shown on the paper while its thumbnail is pointed at; never written.
  const [lookPreview, setLookPreview] = useState<ChalkLeeLookPreview | null>(null);
  const lookLayout = lookPreview?.layout ?? layout;
  const shownLayout = useMemo(() => chalkLeeLayoutWithPaperPreview(lookLayout, paperStylePreview), [lookLayout, paperStylePreview]);
  const questionNumberPaper = useMemo(() => chalkLeeQuestionNumberPaperAttributes(shownLayout.questionNumbering), [shownLayout.questionNumbering]);
  const [designLayoutCss, setDesignLayoutCss] = useState("");
  // The scope the paper carries and the scope its CSS is compiled under must be the same string for the whole life of
  // the editor: a fresh one on a later render would leave every rule written for the old scope matching nothing.
  const designScope = `doc-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  // The style sheet's rules go after the document's own CSS: the panel is the truth for what it sets, and the CSS
  // keeps what the panel cannot say — decorations, ::before, the paper around the words. The two are compiled apart
  // because the style sheet is the application's own and is the only writer of the `--chalklee-` variables the paper
  // reads back, while a document's CSS may only read them.
  const styleSource = useMemo(() => chalkLeeStyleTableCss(lookLayout.styles), [lookLayout.styles]);
  const designSource = useMemo(() => (lookPreview ? lookPreview.css : design?.css) ?? "", [lookPreview, design?.css]);
  const designStyles = useMemo(() => mergeChalkLeeDesignStyles(
    designSource.trim() ? compileChalkLeeDesignStyles(designSource, designScope) : null,
    styleSource.trim() ? compileChalkLeeDesignStyles(styleSource, designScope, { ownSheet: true }) : null
  ), [designSource, styleSource, designScope]);
  const designCss = designStyles?.css ?? "";
  // Each box style's own decoration CSS, and the style previewed on a box while its thumbnail is pointed at.
  const [boxStylePreview, setBoxStylePreview] = useState<{ boxId: string; style: ChalkLeeBoxStyle } | null>(null);
  const boxPreviews = useMemo<ChalkLeeBoxStylePreview | null>(() => boxStylePreview
    ? { [boxStylePreview.boxId]: { name: CHALKLEE_BOX_STYLE_PREVIEW_NAME, style: boxStylePreview.style } }
    : lookPreview?.boxes ?? null, [boxStylePreview, lookPreview]);
  const boxStylesCss = useMemo(() => {
    const root = `[data-chalklee-design="${designScope}"] .chalklee-editor-content`;
    const previewed = Object.fromEntries(Object.values(boxPreviews ?? {}).map(entry => [entry.name, entry.style]));
    return chalkLeeBoxStylesCss({ ...lookLayout.boxStyles, ...previewed }, root);
  }, [lookLayout.boxStyles, boxPreviews, designScope]);
  const pageMetricsRef = useRef({ currentPage: 1, pageCount: 1 });
  const paperSheetsRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(initialDormantView?.zoom ?? 100);
  const lastViewportScroll = useRef({ top: initialDormantView?.scrollTop ?? 0, left: initialDormantView?.scrollLeft ?? 0 });
  const restoredDormantScroll = useRef(false);
  const zoomGestureAnchorRef = useRef<ChalkLeeZoomAnchor | null>(null);
  const pendingZoomAnchorRef = useRef<ChalkLeeZoomAnchor | null>(null);
  const paginationSchedulerRef = useRef<{ schedule(reason?: "edit"): void; pending(): boolean } | null>(null);
  const paginatedDocRef = useRef<ProseMirrorNode | undefined>(undefined);
  const intactBlocksRef = useRef<IntactBlockMeasurements | undefined>(undefined);
  const paginationReadyRevisionRef = useRef(0);
  const paginationReadyRef = useRef(false);
  const settlePaginationRef = useRef(createChalkLeePaginationSettler());
  const appliedPageCountRef = useRef(1);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("已保存");
  const [editorNotice, setEditorNotice] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [saveMenuOpen, setSaveMenuOpen] = useState(false);
  // A sample paper is saved back into its layout only when the teacher says so.
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(() => !layoutSample && readChalkLeeAutoSavePreference());
  const autoSaveEnabledRef = useRef(autoSaveEnabled);
  useEffect(() => {
    const refresh = () => setAutoSaveEnabled(!layoutSample && readChalkLeeAutoSavePreference());
    window.addEventListener(CHALKLEE_AUTO_SAVE_EVENT, refresh);
    return () => window.removeEventListener(CHALKLEE_AUTO_SAVE_EVENT, refresh);
  }, []);
  // How the paper shows is what it prints and exports as: the version and its details, set under the paper and in the
  // output dialog alike. A paper whose answers or analysis show starts without its blanks; see initialPaperView.
  const [initialTeacherContent] = useState(() => ({
    ...outputSolutionsPresent(archive.document.content), notes: outputNotesPresent(archive.document.content)
  }));
  const [paperView, setPaperViewState] = useState<PaperView>(() => initialDormantView?.paperView
    ?? initialPaperView(initialTeacherContent, initialSolutionVisibility));
  const paperViewRef = useRef(paperView);
  paperViewRef.current = paperView;
  const solutionsPresentRef = useRef({ answers: initialTeacherContent.answers, analysis: initialTeacherContent.analysis });
  const teacherContentRef = useRef<TeacherContentPresent>(initialTeacherContent);
  /** Changes the paper; a function receives the paper as it is and what teacher-only content the document holds. */
  const updatePaperView = useCallback((next: (view: PaperView, present: TeacherContentPresent) => PaperView) => {
    const view = next(paperViewRef.current, teacherContentRef.current);
    if (view === paperViewRef.current) return;
    paperViewRef.current = view;
    setPaperViewState(view);
  }, []);
  // Alternate shading is one choice for every paper; a template's sample paper shows as it prints.
  const [stripePreference, setStripePreference] = useQuestionStripesPreference();
  const showStripes = !layoutSample && stripePreference;
  const [zoom, setZoom] = useState(initialDormantView?.zoom ?? 100);
  const zoomScheduler = useMemo(() => createChalkLeeFrameTaskScheduler(
    window.requestAnimationFrame.bind(window),
    window.cancelAnimationFrame.bind(window),
    () => setZoom(zoomRef.current)
  ), []);
  useEffect(() => {
    // Re-arm on every mount: a remount (StrictMode replays effects) cancels the pending frame,
    // and zoomRef already holds that zoom, so applyZoom alone would never commit it.
    zoomScheduler.schedule();
    return () => zoomScheduler.cancel();
  }, [zoomScheduler]);
  const [zoomMode, setZoomMode] = useState<PreviewState["zoomMode"]>(initialDormantView?.zoomMode ?? "fit-width");
  const [pageMetrics, setPageMetrics] = useState({ currentPage: 1, pageCount: 1 });
  const [partialPages, setPartialPages] = useState(false);
  const [paginationReady, setPaginationReady] = useState(false);
  const [fitReady, setFitReady] = useState(false);
  // The paper first shows once it is at its fitted width and paginated, instead of jumping from 100%.
  const [layoutVisible, setLayoutVisible] = useState(false);
  const [findRequest, setFindRequest] = useState<{ id: number; text: string } | null>(null);
  // Paste and drop handlers are fixed when the editor is created; they reach the current image logic here.
  const imageFilesRef = useRef<(files: File[]) => void>(() => undefined);
  const lastEditorStateRef = useRef<EditorState | null>(null);
  const [, refreshSelectionControls] = useState(0);
  // Until the teacher first puts the caret in the paper, its selection rests unseen at the top (usually a bold title),
  // so the toolbar shows no pressed formatting rather than the title's.
  const [caretPlaced, setCaretPlaced] = useState(initialDormantView?.caretPlaced ?? false);
  const [contentRevision, setContentRevision] = useState(0);
  const [insertMenuOpen, setInsertMenuOpen] = useState(false);
  // 段落类型清单：标好每段的类型，模板再统一调节。
  const [typeCoverageOpen, setTypeCoverageOpen] = useState(false);
  // 整理文档：照原稿的写法给题定类，删掉标记文字。
  const [formatBasesOpen, setFormatBasesOpen] = useState(false);
  // 另存为模板：文档现在的样子（以及连内容的样子），等老师起个名字。
  const [saveTemplateLayout, setSaveTemplateLayout] = useState<{ layout: ChalkLeeLayout; withContent: ChalkLeeLayout } | null>(null);
  const [tableSizePicking, setTableSizePicking] = useState(false);
  useEffect(() => { if (!insertMenuOpen) setTableSizePicking(false); }, [insertMenuOpen]);
  // Opened with the mouse, the menu leaves focus in the paper so the caret stays visible where the content goes;
  // opened from the keyboard, it takes focus at its first item.
  const insertMenuByKeyboardRef = useRef(false);
  useEffect(() => {
    if (insertMenuOpen && !tableSizePicking && insertMenuByKeyboardRef.current) insertMenuRef.current?.querySelector<HTMLButtonElement>(".chalklee-insert-item")?.focus();
  }, [insertMenuOpen, tableSizePicking]);
  const [formatMenuOpen, setFormatMenuOpen] = useState(false);
  const [textColorMenuOpen, setTextColorMenuOpen] = useState(false);
  const [highlightColorMenuOpen, setHighlightColorMenuOpen] = useState(false);
  const [penTextColor, setPenTextColor] = useState("#000000");
  const [penHighlightColor, setPenHighlightColor] = useState("#FFFF00");
  const [indentMenuOpen, setIndentMenuOpen] = useState(false);
  const [alignmentMenuOpen, setAlignmentMenuOpen] = useState(false);
  const [lastIndentAction, setLastIndentAction] = useState<"increase" | "decrease">("increase");
  const [lastAlignmentAction, setLastAlignmentAction] = useState<"left" | "center" | "right" | "justify">("center");
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false);
  const [overflowHost, setOverflowHost] = useState<HTMLDivElement | null>(null);
  const { hidden: toolbarOverflowHidden, level: toolbarCollapseLevel } = useChalkLeeToolbarOverflow(toolbarRef, toolbarRowRef, setOverflowMenuOpen, `${Boolean(sourceCompare)}:${Boolean(libraryBeside)}`);
  useChalkLeeToolbarPopovers(toolbarRef);
  const overflowFocusRef = useRef<"first" | "last" | null>(null);
  const overflowPanelId = useId();
  const [insertingImage, setInsertingImage] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingDocx, setExportingDocx] = useState(false);
  const [exportingMd, setExportingMd] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [outputAction, setOutputAction] = useState<DocumentOutputAction | null>(null);
  // The paper before the output dialog opened, shown again when it is cancelled; and whether the last file put out
  // brought the student's version too, which the dialog then starts with again.
  const outputDialogOpenedRef = useRef<PaperView | null>(null);
  const outputPairedRef = useRef(false);
  const openOutputDialog = useCallback((action: DocumentOutputAction) => {
    outputDialogOpenedRef.current = paperViewRef.current;
    setOutputAction(action);
  }, []);
  const [pageAppearance, setPageAppearance] = useState(archive.document.appearance.page);
  const [bodyAppearance, setBodyAppearance] = useState(archive.document.appearance.body);
  const [recognitionSuggestion, setRecognitionSuggestion] = useState<{
    result: ParsedQuestionBatchResult;
    replacement: JSONContent[];
    from: number;
    to: number;
    revision: number;
  } | null>(null);
  const readImageAsset = useCallback((id: string) => {
    const { assets, manifest } = archiveRef.current;
    const data = assets[id];
    const descriptor = data && manifest.assets.find(asset => asset.id === id);
    return descriptor ? { data, mediaType: descriptor.mediaType } : undefined;
  }, []);
  const [imageDisplayUrls] = useState(() => createChalkLeeImageDisplayUrls(readImageAsset));
  const redrawsBehindRef = useRef(false);
  const extensions = useMemo(() => [...chalkLeeExtensions, chalkLeeImageClipboardExtension(readImageAsset)], [readImageAsset]);
  const latinFont = useChalkLeeLatinFont();
  const chineseFont = useChalkLeeChineseFont();
  // A template pointed at in the gallery shows its body text on the paper too.
  const shownBodyAppearance = lookPreview?.body ?? bodyAppearance;
  // Whether the paper has formulas now, for the Latin face under “自动”: a blank document goes to Computer Modern once
  // a formula is typed or questions with formulas are inserted, as it would on opening again.
  const [contentHasMath, setContentHasMath] = useState(() => chalkLeeContentHasMath(archive.document.content));
  const layoutDocument = useMemo<ChalkLeeDocument>(() => chalkLeeShownDocument({
    ...archive.document,
    appearance: { ...archive.document.appearance, page: pageAppearance, body: shownBodyAppearance }
  }, latinFont, chineseFont, contentHasMath), [archive.document, pageAppearance, shownBodyAppearance, latinFont, chineseFont, contentHasMath]);
  const shownBodyFor = useCallback((body: ChalkLeeTextAppearance) => ({ ...body,
    fontFamilies: chalkLeeShownFontFamilies(body.fontFamilies, latinFont, chineseFont, latinFont === "auto" && contentHasMath) }), [latinFont, chineseFont, contentHasMath]);
  // The document's own body text as shown, not a template's pointed at, for the gallery's thumbnails.
  const documentBody = useMemo(() => shownBodyFor(bodyAppearance), [shownBodyFor, bodyAppearance]);
  // What 正文's 默认 is: the body of a document choosing no face of its own, as shown here.
  const defaultBodyFonts = useMemo(() => shownBodyFor(CHALKLEE_STANDARD_APPEARANCE.body).fontFamilies, [shownBodyFor]);
  const editorContent = useMemo(() => {
    // A paper numbered 1, 2, 3… follows its order from here on; saved with the next edit, not on open. So do boxes
    // titled 例1, 例2…: the box styles that now number them come with the editor's layout.
    return prepareEditorContent(chalkLeeSequentialNumbersAsAuto(archive.document));
  }, [archive.document]);
  useEffect(() => { modifiedAtRef.current = modifiedAt; }, [modifiedAt]);

  const outlinedDoc = useRef<ProseMirrorNode>();
  const reportOutline = useCallback((editor: Editor) => {
    const doc = paperSnapshot(editor);
    if (outlinedDoc.current === doc) return;
    outlinedDoc.current = doc;
    onOutline(buildChalkLeeOutline(doc));
  }, [onOutline]);
  useEffect(() => () => window.clearTimeout(textUiTimerRef.current), []);

  const editor = useEditor({
    injectCSS: false,
    // Start after React commits the tab. A suspended render can outlive Tiptap's initial destroy timer.
    immediatelyRender: false,
    extensions,
    content: editorContent,
    onBeforeCreate: ({ editor: nextEditor }) => {
      installNodeViewPortals(nextEditor);
      const layout = editorContent.attrs?.runtimeLayout;
      if (!isSample && !initialSolutionVisibility && !designSource && !layout?.cover && !layout?.tableOfContents
        && (editorContent.content?.length ?? 0) >= MIN_ISOLATED_PAPER_BLOCKS && chalkLeeColumnLayout(layoutDocument.appearance.page).count === 1)
        virtualizePaper(nextEditor, editorContent);
    },
    onDestroy: () => {
      // Pictures redrawn on after the document is closed still need their originals; they are let go of afterwards.
      if (!redrawsBehindRef.current) imageDisplayUrls.clear();
      releaseChalkLeeHistoryCache();
    },
    onCreate: ({ editor: nextEditor }) => {
      rememberProjectedSolutions(nextEditor.state.doc);
      if (initialDormantView) {
        try { nextEditor.view.dispatch(nextEditor.state.tr.setSelection(Selection.fromJSON(nextEditor.state.doc, initialDormantView.selection))); }
        catch { /* The unchanged archive normally has exactly the same positions. */ }
      }
      lastEditorStateRef.current = nextEditor.state;
      // Opening can number boxes titled 例1, 例2… by a style the editor's layout adds (see editorContent). The paper's
      // copy for exporting, printing and ChalkLee AI takes that layout now, as its content already has those boxes.
      let openedLayout = nextEditor.state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null;
      if (layoutSample?.boxKeywords && Object.keys(layoutSample.boxKeywords).length && openedLayout && !openedLayout.templateBoxKeywords) {
        openedLayout = { ...openedLayout, templateBoxKeywords: structuredClone(layoutSample.boxKeywords) };
        nextEditor.view.dispatch(nextEditor.state.tr.setDocAttribute("runtimeLayout", openedLayout).setMeta("addToHistory", false));
      }
      if (openedLayout && openedLayout !== layoutRef.current) {
        layoutRef.current = openedLayout;
        setLayout(openedLayout);
        archiveRef.current = { ...archiveRef.current, document: withChalkLeeEditorLayout(archiveRef.current.document, openedLayout) };
      }
      trackSampleLook(nextEditor);
      reportOutline(nextEditor);
    },
    onUpdate: ({ editor: nextEditor, transaction }) => {
      const nextDesign = nextEditor.state.doc.attrs.runtimeDesign ?? undefined;
      if (nextDesign !== designRef.current) {
        designRef.current = nextDesign;
        setDesign(nextDesign);
        archiveRef.current = { ...archiveRef.current, document: { ...archiveRef.current.document,
          appearance: { ...archiveRef.current.document.appearance, design: nextDesign } } };
      }
      const nextLayout = nextEditor.state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null;
      if (nextLayout && nextLayout !== layoutRef.current) {
        layoutRef.current = nextLayout;
        setLayout(nextLayout);
        archiveRef.current = { ...archiveRef.current, document: withChalkLeeEditorLayout(archiveRef.current.document, nextLayout) };
      }
      const nextPaper = nextEditor.state.doc.attrs.runtimeMetadata as ChalkLeePaperSettings | null;
      if (nextPaper && nextPaper !== paperSettingsRef.current) {
        paperSettingsRef.current = nextPaper;
        setPaperSettings(nextPaper);
        archiveRef.current = { ...archiveRef.current, document: { ...archiveRef.current.document,
          metadata: withChalkLeePaperSettings(archiveRef.current.document.metadata, nextPaper) } };
      }
      const nextPage = nextEditor.state.doc.attrs.runtimePage as typeof pageAppearance;
      if (nextPage && nextPage !== pageAppearanceRef.current) {
        pageAppearanceRef.current = nextPage;
        setPageAppearance(nextPage);
        archiveRef.current = {
          ...archiveRef.current,
          document: { ...archiveRef.current.document, appearance: { ...archiveRef.current.document.appearance, page: nextPage } }
        };
      }
      const nextBody = nextEditor.state.doc.attrs.runtimeBody as typeof bodyAppearance | null;
      if (nextBody && nextBody !== bodyAppearanceRef.current) {
        bodyAppearanceRef.current = nextBody;
        setBodyAppearance(nextBody);
        archiveRef.current = {
          ...archiveRef.current,
          document: { ...archiveRef.current.document, appearance: { ...archiveRef.current.document.appearance, body: nextBody } }
        };
      }
      trackSampleLook(nextEditor);
      const nextRevision = revisionRef.current + 1;
      revisionRef.current = nextRevision;
      // Room the paper gave or took away moves the pages, but is no edit to save.
      if (transaction.getMeta(CHALKLEE_TRANSIENT_ROOMS_META) === true) {
        setContentRevision(nextRevision);
        reportOutline(nextEditor);
        return;
      }
      editRevisionRef.current += 1;
      lastEditAtRef.current = performance.now();
      const nextDoc = nextEditor.state.doc;
      const pagination = paginationSchedulerRef.current;
      // ProseMirror updates an existing stem's text DOM before this callback.
      // Other revisions wait for the React commit to finish updating the paper.
      // A deletion can already be on screen while its pagination is pending. Classify the
      // keystroke against its own transaction; reflow compares against the last measured paper.
      const viewport = paperViewport(nextEditor);
      // Pictures do not contribute to section titles or question excerpts.
      // A pending text edit or an appended repair must still reach the rail.
      if (viewport && outlinedDoc.current === transaction.before && nextDoc === transaction.doc && chalkLeeExistingPictureEdit(transaction))
        outlinedDoc.current = nextDoc;
      const textEdit = !viewport && pagination && paginatedDocRef.current && !nextDesign?.css
        && paginationReadyRevisionRef.current === nextRevision - 1
        && chalkLeeEditedTopLevelStem(transaction.before, nextDoc) !== null;
      window.clearTimeout(textUiTimerRef.current);
      textUiTimerRef.current = undefined;
      const inlineImageEdit = !viewport && !textEdit && pagination && paginatedDocRef.current && !nextDesign?.css
        && nextDoc.childCount >= 128 && chalkLeeEditedInlineImageStem(transaction.before, nextDoc) !== null;
      const deferOutline = Boolean(viewport) || textEdit || inlineImageEdit || nextEditor.view.composing || transaction.getMeta("composition") != null
        || chalkLeeEditedTopLevelText(transaction.before, nextDoc) != null;
      if (deferOutline) {
        if (textEdit || pagination && viewport) {
          paginationReadyRevisionRef.current = nextRevision;
          pagination.schedule("edit");
        } else {
          // Keep the usual commit and pagination for other text and image
          // edits. Only the outline can wait until input settles.
          setContentRevision(nextRevision);
        }
        // The editable DOM and undo state are already current. Rebuilding the
        // surrounding React toolbars and outline on each character makes React
        // repeatedly save/restore a selection in the entire editable surface.
        // Publish the derived text UI after typing pauses; saving still uses
        // the live editor revision and the last actual edit time.
        textUiTimerRef.current = window.setTimeout(() => {
          textUiTimerRef.current = undefined;
          if (nextEditor.isDestroyed) return;
          setContentRevision(revisionRef.current);
          reportOutline(nextEditor);
        }, 120);
      } else {
        setContentRevision(nextRevision);
        reportOutline(nextEditor);
      }
      dirtyRef.current = true;
      setDirty(true);
      setSaveFailed(false);
      setSaveMessage(autoSaveEnabledRef.current ? "等待自动保存…" : "有未保存更改");
      onDirtyChange(true);
      setRecognitionSuggestion(null);
    },
    onTransaction: ({ editor: current, transaction }) => {
      const previous = lastEditorStateRef.current;
      const next = current.state;
      lastEditorStateRef.current = next;
      const textOnlyEdit = transaction.docChanged && (chalkLeeEditedTopLevelStem(transaction.before, next.doc) !== null
        || Boolean(paperViewport(current)) && chalkLeeEditedTopLevelText(transaction.before, next.doc) !== null);
      if (!previous || chalkLeeSelectionControlsChanged(previous, next, textOnlyEdit)) refreshSelectionControls(value => value + 1);
      const region = transaction.getMeta(CHALKLEE_REVEAL_QUESTION_REGION_META);
      if (region === "questionAnswer" || region === "questionAnalysis") {
        updatePaperView((view, present) => revealPaperView(view, region === "questionAnswer" ? "answers" : "analysis", present));
      }
    },
    onSelectionUpdate: ({ editor: current }) => {
      if (current.view.hasFocus()) setCaretPlaced(true);
    },
    onFocus: () => setCaretPlaced(true),
    editorProps: {
      attributes: {
        class: "chalklee-editor-content",
        spellcheck: isSample ? "false" : "true",
        "aria-label": isSample ? "模板样式预览区" : "ChalkLee 结构化文档编辑区"
      },
      handleTextInput: () => isSample,
      handleKeyDown: (_view, event) => {
        if (!isSample) return false;
        if (event.metaKey || event.ctrlKey || event.altKey) return false;
        if (["Backspace", "Delete", "Enter", "Tab"].includes(event.key)) { event.preventDefault(); return true; }
        return false;
      },
      handleDOMEvents: isSample ? {
        beforeinput: (_view, event) => { event.preventDefault(); return true; },
        compositionstart: (_view, event) => { event.preventDefault(); return true; }
      } : undefined,
      handleClick: (view, _position, event) => {
        if (isSample) return true;
        const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-chalklee-region][data-empty='true']") : null;
        if (!target) return false;
        const insertAt = view.posAtDOM(target, 0);
        const paragraph = view.state.schema.nodes.paragraph.create({ id: `node_${crypto.randomUUID()}` });
        const transaction = view.state.tr.insert(insertAt, paragraph);
        transaction.setSelection(TextSelection.near(transaction.doc.resolve(insertAt + 1)));
        view.dispatch(transaction.scrollIntoView());
        view.focus();
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        if (isSample) { event.preventDefault(); return true; }
        const images = moved ? [] : chalkLeeImageFiles(event.dataTransfer);
        if (!images.length) return false;
        event.preventDefault();
        const position = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        if (position != null) view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(position))));
        view.focus();
        imageFilesRef.current(images);
        return true;
      },
      handlePaste: (view, event) => {
        if (isSample) { event.preventDefault(); return true; }
        // A box selected whole takes only a pasted box style; its own plugin decides.
        if (selectedChalkLeeBox(view.state)) return false;
        const images = chalkLeeImageFiles(event.clipboardData);
        if (images.length) {
          event.preventDefault();
          imageFilesRef.current(images);
          return true;
        }
        const clipboard = event.clipboardData;
        if (!clipboard || !isChalkLeePlainTextClipboard(Array.from(clipboard.types), clipboard.files.length, clipboard.getData("text/html"))) return false;
        const text = clipboard.getData("text/plain").trim();
        if (!text) return false;
        const result = parseQuestionTextBatchDetailed(text);
        if (!result.drafts.length) return false;
        const target = chalkLeeDirectQuestionPasteTarget(
          view.state.doc,
          view.state.selection.from,
          view.state.selection.to
        );
        if (!target) {
          window.setTimeout(() => {
            setEditorNotice("当前位置已有内容，已按原文粘贴；在空白段落粘贴可自动整理为题目");
          }, 0);
          return false;
        }

        event.preventDefault();
        const recognizedContent = prepareInsertedEditorContent(
          questionBatchReplacementContent(result),
          archiveRef.current.document
        );
        if (isChalkLeeSafeDirectQuestionPaste(result)) {
          const replacement = recognizedContent.map((node) => view.state.schema.nodeFromJSON(node));
          let offset = 0;
          let lastQuestionAt: number | null = null;
          for (const node of replacement) {
            if (node.type.name === "question") lastQuestionAt = target.from + offset;
            offset += node.nodeSize;
          }
          const transaction = closeHistory(view.state.tr.replaceWith(target.from, target.to, replacement));
          // Pasted numbers that continue the paper's 1, 2, 3… follow later edits like typed ones.
          makeChalkLeeSequentialNumbersAuto(transaction, { from: target.from, to: target.from + offset });
          const caretInAnalysis = lastQuestionAt !== null
            && setChalkLeeInsertedQuestionRegionSelection(transaction, lastQuestionAt, "questionAnalysis");
          // Otherwise the caret goes after what was pasted, as with any paste.
          if (!caretInAnalysis) setChalkLeeCaretAfterInsertedContent(transaction, target.from + offset);
          updatePaperView((view, present) => revealPaperView(revealPaperView(view, "answers", { ...present, answers: true }), "analysis", { ...present, analysis: true }));
          paperRef.current?.classList.remove("hide-answers", "hide-analysis", "solutions-at-end");
          view.dispatch(transaction.scrollIntoView());
          view.dispatch(closeHistory(view.state.tr));
          view.focus();
          const optionCount = result.drafts.reduce((count, draft) => count + draft.optionCount, 0);
          const recognizedNumber = result.drafts[0].node.attrs?.number;
          const fixedNumberLabel = recognizedNumber
            && typeof recognizedNumber === "object"
            && recognizedNumber.mode === "fixed"
            ? String(recognizedNumber.label ?? "")
            : "";
          setRecognitionSuggestion(null);
          // Titles and section headings are ordinary text; only unclear items are worth mentioning.
          const unclear = result.unrecognizedSegments.filter((segment) => segment.reason === "unrecognized").length;
          const keptText = unclear ? `，${unclear} 段未能识别，已按原文保留` : "";
          setEditorNotice(result.drafts.length === 1
            ? `已自动整理为${fixedNumberLabel ? `第 ${fixedNumberLabel} 题` : "一道题"}${optionCount ? `，含 ${optionCount} 个选项` : ""}${keptText}${caretInAnalysis ? "；光标已进入解析" : ""}`
            : `已自动整理 ${result.drafts.length} 道题${keptText}${caretInAnalysis ? "；光标已进入最后一题解析" : ""}`);
          return true;
        }

        const paragraphs = text.split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => view.state.schema.nodes.paragraph.create(
            { id: `node_${crypto.randomUUID()}` },
            view.state.schema.text(line)
          ));
        const from = target.from;
        const to = from + paragraphs.reduce((size, paragraph) => size + paragraph.nodeSize, 0);
        const replacement = recognitionReplacementWithOriginalParagraphs(
          result.segments,
          paragraphs.map((paragraph) => paragraph.toJSON())
        ) ?? recognizedContent;
        const insertedRevision = revisionRef.current + 1;
        const transaction = closeHistory(view.state.tr.replaceWith(target.from, target.to, paragraphs));
        transaction.setSelection(TextSelection.near(transaction.doc.resolve(Math.max(from + 1, to - 1))));
        view.dispatch(transaction.scrollIntoView());
        window.setTimeout(() => {
          if (revisionRef.current !== insertedRevision) return;
          setRecognitionSuggestion({ result, replacement, from, to, revision: insertedRevision });
          setEditorNotice(result.unrecognizedSegments.length
            ? `已粘贴原文；识别 ${result.drafts.length} 道，${result.unrecognizedSegments.length} 段需保留检查`
            : `已粘贴原文，可转换为 ${result.drafts.length} 道结构化题`);
        }, 0);
        return true;
      }
    }
  });

  const background = pageAppearance.background;
  const backgroundUrl = editor && background.type === "image" ? imageDisplayUrls.getAsset(background.assetId) : undefined;
  const waitForPageBackground = useCallback(async () => {
    if (!backgroundUrl) return;
    const image = new Image();
    image.src = backgroundUrl;
    await image.decode().catch(() => undefined);
  }, [backgroundUrl]);

  useLayoutEffect(() => {
    setSelectedQuestionId(null);
    if (!editor || !active) return;
    return trackChalkLeeQuestionSelection(editor, () => inspectorHostRef.current, setSelectedQuestionId, event => {
      const binding = pickBindingRef.current;
      return Boolean(binding) && !editor.isDestroyed && chalkLeeIsPickPress(event, editor.view.dom, editor.state.doc, binding!.picking);
    });
  }, [active, editor]);

  useLayoutEffect(() => {
    const paper = paperRef.current;
    if (!paper || !designCss) { setDesignLayoutCss(""); return; }
    const sync = () => {
      setDesignLayoutCss(chalkLeeDesignLayoutCss(paper, designScope));
      paginationSchedulerRef.current?.schedule();
    };
    // React node views mount after the editor's initial layout effect, and can
    // replace their DOM after transactions. Reconcile once they are present.
    // Embedded/background browser views can pause animation frames. Semantic
    // label alignment must not depend on a frame becoming available.
    const observer = new MutationObserver(sync);
    observer.observe(paper, { childList: true, subtree: true });
    sync();
    return () => observer.disconnect();
  }, [designCss, designScope, editor]);

  const editorDoc = editor?.state.doc;
  // The same object while answers and analysis stay as written, so the switches under the paper are not told again.
  const solutionsPresent = useMemo(() => {
    const next = editorDoc ? chalkLeeSolutionsPresent(editorDoc) : solutionsPresentRef.current, last = solutionsPresentRef.current;
    return next.answers === last.answers && next.analysis === last.analysis ? last : next;
  }, [editorDoc]);
  solutionsPresentRef.current = solutionsPresent;
  // The note switch shows only on a paper whose questions have notes; a paper with notes also separates teacher/student versions.
  const hasQuestionNotes = useMemo(() => Boolean(editorDoc && chalkLeeDocumentHasQuestionNotes(editorDoc)), [editorDoc]);
  // The switch for the “（AI）” labels shows only while some answer or analysis ChalkLee AI wrote waits to be checked.
  const hasAiSolutions = useMemo(() => Boolean(editorDoc && chalkLeeAiSolutionsPresent(editorDoc)), [editorDoc]);
  const teacherContent = useMemo<TeacherContentPresent>(() => ({ ...solutionsPresent, notes: hasQuestionNotes, aiMarks: hasAiSolutions }),
    [solutionsPresent, hasQuestionNotes, hasAiSolutions]);
  teacherContentRef.current = teacherContent;
  // What the paper shows, as it prints and exports.
  const shownOutput = useMemo(() => paperViewOptions(paperView, teacherContent), [paperView, teacherContent]);
  const showAnswers = shownOutput.answers !== false, showAnalysis = shownOutput.analysis !== false;
  const showAnswerSpace = shownOutput.answerSpace !== false, showNotes = shownOutput.notes !== false;
  const showAiMarks = shownOutput.aiMarks !== false;
  // The room the paper gives worked questions while it prints no solutions under them, on the paper as it prints.
  const transientRoomsShown = showAnswerSpace && !layoutSample && outputAnswerSpaceByDefault(solutionsPresent, shownOutput);
  const transientRooms = useCallback<ChalkLeeTransientRooms>(doc => studentAnswerRooms(
    { ...archiveRef.current.document, content: sanitizeChalkLeeEditorJson(doc.toJSON()) as ChalkLeeRootNode }, { answers: false, analysis: false }), []);
  useEffect(() => {
    if (editor && !editor.isDestroyed) setChalkLeeTransientRooms(editor, transientRoomsShown ? transientRooms : null);
  }, [editor, transientRooms, transientRoomsShown]);
  // Answers and analysis collected at the end of the paper, on a page of their own after it, as they print.
  const solutionsAtEnd = shownOutput.solutionPlacement === "end" && !layoutSample;
  const solutionsAppendix = useMemo<ChalkLeeSolutionsAppendixSource | null>(() => {
    if (!solutionsAtEnd) return null;
    const options: DocumentOutputOptions = { solutionPlacement: "end", answers: showAnswers, analysis: showAnalysis };
    return doc => {
      const document = { ...archiveRef.current.document, content: sanitizeChalkLeeEditorJson(doc.toJSON()) as ChalkLeeRootNode };
      return { title: outputSolutionsTitle(options), answers: showAnswers, analysis: showAnalysis,
        entries: outputSolutionEntries(document, options).map(({ question, label, section }) => ({ questionId: question.attrs.id, label, section })) };
    };
  }, [showAnalysis, showAnswers, solutionsAtEnd]);
  useEffect(() => {
    if (editor && !editor.isDestroyed) setChalkLeeSolutionsAppendix(editor, solutionsAppendix);
  }, [editor, solutionsAppendix]);
  const questionContext = useMemo(() => active && editorDoc && selectedQuestionId
    ? findChalkLeeQuestionContext(editorDoc, selectedQuestionId) : null, [active, editorDoc, selectedQuestionId]);
  const questionId = questionContext?.id ?? null;
  // The question of the paper the caret is in, once the teacher has placed it, as an insertion goes after it: what a
  // question picked in the basket or the library replaces. Unlike the selected question, pressing the library or the
  // bar of picked questions leaves it.
  const [caretQuestionId, setCaretQuestionId] = useState<string | null>(null);
  const caretQuestionContext = useMemo(() => active && caretQuestionId && editorDoc ? findChalkLeeQuestionContext(editorDoc, caretQuestionId) : null, [active, caretQuestionId, editorDoc]);
  const caretQuestionLabel = caretQuestionContext?.label ?? null, caretQuestionFound = caretQuestionContext?.id ?? null;
  const caretQuestion = useMemo(() => caretQuestionFound && caretQuestionLabel ? { id: caretQuestionFound, label: caretQuestionLabel } : null, [caretQuestionFound, caretQuestionLabel]);
  // Counted again with each change while the properties show, so they follow typing and undo; the same counts keep
  // their object, so the properties stay as they are.
  const questionStatsRef = useRef<ChalkLeeQuestionStats>();
  const questionStats = useMemo(() => {
    if (!active || !editorDoc || !inspector.propertiesVisible) return undefined;
    const counted = editorQuestionStats(editorDoc);
    if (!sameQuestionStats(questionStatsRef.current, counted)) questionStatsRef.current = counted;
    return questionStatsRef.current;
  }, [active, editorDoc, inspector.propertiesVisible]);
  // The question each of “没有答案” and “没有解析” last went to.
  const lastWithoutRef = useRef<Record<"answer" | "analysis", string | null>>({ answer: null, analysis: null });
  const revealQuestion = useCallback((questionId: string, terms?: { words: readonly string[]; tokens: readonly string[] }) => {
    if (!editor) return;
    flushChalkLeePendingEditorDrafts(editor);
    const question = findChalkLeeQuestionContext(editor.state.doc, questionId);
    if (!question) return;
    editor.view.dispatch(chalkLeeSearchHighlightTransaction(editor.state, questionId, terms));
    editor.chain().setNodeSelection(question.position).focus(undefined, { scrollIntoView: false }).run();
    editor.view.dom.dispatchEvent(new CustomEvent(CHALKLEE_REVEAL_QUESTION_EVENT, { detail: { id: questionId } }));
    // Bring the first visible match into view; hidden answers fall back to the question's top.
    window.requestAnimationFrame(() => {
      const elements = Array.from(scrollerRef.current?.querySelectorAll<HTMLElement>("[data-node-id]") ?? []).filter(candidate => candidate.dataset.nodeId === questionId);
      const element = elements[0];
      const hit = elements.flatMap(element => Array.from(element.querySelectorAll<HTMLElement>(".chalklee-search-hit, .chalklee-search-hit-math"))).find(candidate => candidate.getClientRects().length > 0);
      if (hit && element && hit.getBoundingClientRect().bottom - element.getBoundingClientRect().top > (scrollerRef.current?.clientHeight ?? 0) * .6) hit.scrollIntoView({ block: "center", behavior: "smooth" });
      else element?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  }, [editor]);

  /**
   * The next question without an answer (or analysis) after the one last gone to: the properties show while no question
   * is selected, so going on from there passes each one in turn, and one given its answer meanwhile drops out.
   */
  const revealQuestionWithout = useCallback((region: "answer" | "analysis") => {
    if (!editor) return;
    const stats = editorQuestionStats(editor.state.doc);
    const id = nextQuestionAmong(stats, region === "answer" ? stats.withoutAnswerIds : stats.withoutAnalysisIds, lastWithoutRef.current[region]);
    if (!id) return;
    lastWithoutRef.current[region] = id;
    revealQuestion(id);
  }, [editor, revealQuestion]);

  const changePage = useCallback((patch: ChalkLeePagePatch) => {
    if (!editor) return;
    const transaction = chalkLeePageSettingsTransaction(editor.state, patch);
    if (!transaction) {
      const current = editor.state.doc.attrs.runtimePage as ChalkLeePageAppearance;
      const proposed = { ...current, ...patch, marginsPt: { ...current.marginsPt, ...patch.marginsPt } };
      if ((proposed.columnCount ?? 1) > chalkLeeColumnLayout(proposed).maxCount) setEditorNotice("栏宽不足，请先减少栏数、缩小栏间距或页边距。");
      return;
    }
    editor.view.dispatch(closeHistory(transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
  }, [editor]);
  const changeBody = useCallback((patch: ChalkLeeBodyPatch) => {
    const transaction = editor ? chalkLeeBodySettingsTransaction(editor.state, patch) : null;
    if (!editor || !transaction) return;
    editor.view.dispatch(closeHistory(transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
  }, [editor]);
  const changePaperElements = useCallback((patch: ChalkLeePaperElementsPatch) => {
    const transaction = editor ? chalkLeePaperElementsTransaction(editor.state, patch) : null;
    if (!editor || !transaction) return;
    editor.view.dispatch(closeHistory(transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
  }, [editor]);
  // Citations can be hidden once a question has one, or while they are hidden.
  const hasCitations = useMemo(() => Boolean(editorDoc && chalkLeeDocumentHasCitations(editorDoc)), [editorDoc]);
  // Difficulty can be printed once a question has one, or turned off while it is printed.
  const hasDifficulty = useMemo(() => Boolean(editorDoc && chalkLeeDocumentHasDifficulty(editorDoc)), [editorDoc]);
  const paperElements = useMemo(() => {
    const elements = chalkLeePaperElements(layout);
    return {
      ...elements,
      citations: hasCitations || !elements.citations ? elements.citations : null,
      difficulty: hasDifficulty || elements.difficulty ? elements.difficulty : null
    };
  }, [layout, hasCitations, hasDifficulty]);
  // An empty cover, contents, header or footer position adds one in its standard look and selects it.
  const addPaperElement = useCallback((element: ChalkLeePaperElement) => {
    changePaperElements(element === "cover" ? { cover: {} } : element === "toc" ? { tableOfContents: {} } : { [element]: true });
    setPaperElement(element);
  }, [changePaperElements]);
  // Gone from the paper (turned off, undone, emptied), it is no longer selected.
  const selectedPaperElement = paperElement && (paperElement === "toc" ? paperElements.tableOfContents : paperElements[paperElement]) ? paperElement : null;
  const selectCover = useCallback(() => setPaperElement("cover"), []);
  const selectToc = useCallback(() => setPaperElement("toc"), []);
  const hasOwnAnswerSpace = useMemo(() => Boolean(editorDoc && chalkLeeOwnAnswerSpacePresent(editorDoc)), [editorDoc]);
  // The shading switch shows once there are two questions to tell apart.
  const hasStripeChoice = useMemo(() => !layoutSample && Boolean(editorDoc && chalkLeeDocumentHasStripeChoice(editorDoc)), [editorDoc, layoutSample]);
  useEffect(() => {
    if (editor) setChalkLeeQuestionStripes(editor, showStripes);
  }, [editor, showStripes]);
  useEffect(() => {
    if (!editor) return;
    const dom = editor.view.dom;
    const show = () => updatePaperView((view, present) => revealPaperView(view, "notes", present));
    // An answer area added beside its question shows, also while the paper hides the empty ones.
    const showSpace = () => updatePaperView((view, present) => changePaperView(view, view.version === "student" ? { studentAnswerSpace: true } : { answerSpace: true }, present));
    const notifyAppendixReadOnly = () => setEditorNotice("文末汇总仅供查看；点题号旁的“去原题修改”回到原题编辑");
    const editAppendixQuestion = (event: Event) => {
      const id = (event as CustomEvent<{ questionId?: string }>).detail?.questionId;
      if (!id) return;
      updatePaperView((view, present) => changePaperView(view, { version: "teacher", placement: "after-question" }, present));
      paperRef.current?.classList.remove("solutions-at-end");
      window.requestAnimationFrame(() => {
        if (editor.isDestroyed) return;
        const context = findChalkLeeQuestionContext(editor.state.doc, id);
        if (context) {
          let targetPos: number | null = null;
          context.node.descendants((child, offset) => {
            if (targetPos !== null) return false;
            if (child.type.name === "questionAnswer" || child.type.name === "questionAnalysis") {
              targetPos = context.position + 1 + offset + 1;
              return false;
            }
            return true;
          });
          const selection = targetPos !== null
            ? TextSelection.near(editor.state.doc.resolve(targetPos), 1)
            : TextSelection.near(editor.state.doc.resolve(context.position + 1), 1);
          editor.view.dispatch(editor.state.tr.setSelection(selection));
          editor.view.focus();
        }
        const element = Array.from(scrollerRef.current?.querySelectorAll<HTMLElement>("[data-node-id]") ?? [])
          .find(candidate => candidate.dataset.nodeId === id);
        element?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
    };
    dom.addEventListener(CHALKLEE_QUESTION_NOTE_OPEN_EVENT, show);
    dom.addEventListener(CHALKLEE_ANSWER_SPACE_SHOW_EVENT, showSpace);
    dom.addEventListener(CHALKLEE_APPENDIX_READONLY_NOTICE_EVENT, notifyAppendixReadOnly);
    dom.addEventListener(CHALKLEE_EDIT_APPENDIX_QUESTION_EVENT, editAppendixQuestion);
    return () => {
      dom.removeEventListener(CHALKLEE_QUESTION_NOTE_OPEN_EVENT, show);
      dom.removeEventListener(CHALKLEE_ANSWER_SPACE_SHOW_EVENT, showSpace);
      dom.removeEventListener(CHALKLEE_APPENDIX_READONLY_NOTICE_EVENT, notifyAppendixReadOnly);
      dom.removeEventListener(CHALKLEE_EDIT_APPENDIX_QUESTION_EVENT, editAppendixQuestion);
    };
  }, [editor, updatePaperView]);
  const tocEntries = useMemo(() => editorDoc ? chalkLeeEditorTocEntries(editorDoc, layout) : [], [editorDoc, layout]);
  const frontPages = chalkLeeFrontPageCount({ page: pageAppearance, cover: layout.cover, tableOfContents: layout.tableOfContents }, tocEntries.length);
  // A contents entry clicked on the paper puts the caret at the start of its heading.
  const goToHeading = useCallback((id: string) => {
    if (!editor) return;
    let position: number | null = null;
    editor.state.doc.forEach((node, offset) => { if (position === null && node.type.name === "heading" && node.attrs.id === id) position = offset; });
    if (position === null) return;
    editor.chain().setTextSelection(position + 1).focus(undefined, { scrollIntoView: false }).run();
    Array.from(scrollerRef.current?.querySelectorAll<HTMLElement>("[data-node-id]") ?? []).find(element => element.dataset.nodeId === id)
      ?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [editor]);
  useEffect(() => {
    if (!editor || !selectedPaperElement) return;
    // Back in the body text, or Esc, ends the selection.
    const release = () => setPaperElement(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || (event.target instanceof HTMLElement && event.target.closest("input, textarea, [contenteditable]"))) return;
      release();
    };
    editor.on("focus", release);
    editor.on("selectionUpdate", release);
    document.addEventListener("keydown", onKey);
    return () => { editor.off("focus", release); editor.off("selectionUpdate", release); document.removeEventListener("keydown", onKey); };
  }, [editor, selectedPaperElement]);
  const changePaper = useCallback((patch: Partial<ChalkLeePaperSettings>) => {
    const transaction = editor ? chalkLeePaperSettingsTransaction(editor.state, patch) : null;
    if (!editor || !transaction) return;
    editor.view.dispatch(closeHistory(transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
  }, [editor]);
  const paperLead = useMemo(() => editorDoc ? chalkLeePaperLead(editorDoc, archive.document.metadata.title) : "", [editorDoc, archive.document.metadata.title]);
  // The title the header, footer and cover print: the paper's first title, as saving and exporting name the document.
  const paperTitle = useMemo(() => {
    const fallback = archiveRef.current.document.metadata.title;
    for (let index = 0; editorDoc && index < editorDoc.childCount; index++) {
      const node = editorDoc.child(index);
      if (node.type.name === "heading" && Number(node.attrs.level ?? 1) === 1) return chalkLeeTitleFromContent({ type: "doc", content: [node.toJSON()] }, fallback);
    }
    return fallback;
  }, [editorDoc, archive.document.metadata.title]);
  // The stage and subject decide the question types offered, a subject set in document properties outweighing what
  // the paper names. The editor knows the file but not the workspace, so only the file name and its two folders
  // count, as the library reads the path inside the workspace.
  const coursePath = filePath.split(/[\\/]/).slice(-3).join("/");
  const typeCourse = useMemo(() => questionTypeCourseFrom(paperLead, "", paperSettings.grade ?? undefined, coursePath, paperSettings.subject),
    [paperLead, paperSettings.grade, paperSettings.subject, coursePath]);
  const paperCourse = useMemo(() => {
    const stage = questionStageFrom(paperLead, "", paperSettings.grade ?? undefined, coursePath) ?? null;
    const subject = questionSubjectFrom(paperLead, "", coursePath);
    return { stage, subject: subject && questionStageSubject(subject, stage ?? undefined) };
  }, [paperLead, paperSettings.grade, coursePath]);
  useEffect(() => { if (editor && !editor.isDestroyed) setChalkLeeQuestionTypeCourse(editor.view, typeCourse); }, [editor, typeCourse]);
  // The room the paper gives is ruled for subjects answered in sentences. Not by the path, which printing and exporting
  // do not know, so the paper looks as it is put out.
  const answerSpaceSubject = paperSettings.subject ?? questionSubjectFrom(paperLead, "", "");
  useEffect(() => { if (editor && !editor.isDestroyed) setChalkLeeAnswerSpaceSubject(editor, answerSpaceSubject); }, [editor, answerSpaceSubject]);
  // The year, grade and citation the paper's questions take by default, read as document properties read them.
  const paperPath = inspector.workspaceRoot ? workspaceRelativePath(inspector.workspaceRoot, filePath) : filePath.split(/[\\/]/).pop() ?? "";
  const documentTags = archive.document.metadata.tags;
  const paperContext = useMemo(() => ({
    ...questionPaperSettled(questionPaperDetected(paperLead, paperPath, documentTags), paperSettings),
    citation: paperSettings.citation ?? detectedPaperCitation(paperLead, paperPath)
  }), [paperLead, paperPath, documentTags, paperSettings]);
  // The box the caret is in, or selected text, shows in ChalkLee AI's message box like a selected question.
  const [pointedAt, setPointedAt] = useState<AssistantPointedAt | null>(null);
  useEffect(() => {
    if (!editor) return;
    const sync = () => setPointedAt(current => {
      const next = chalkLeePointedAt(editor.state);
      return sameChalkLeePointedAt(current, next) ? current : next;
    });
    sync();
    editor.on("selectionUpdate", sync);
    editor.on("update", sync);
    return () => { editor.off("selectionUpdate", sync); editor.off("update", sync); };
  }, [editor]);
  // Formulas typed, inserted or deleted since opening, looked for once typing pauses: the first one ends the search.
  // Printing or exporting looks at once, so a formula just typed already sets the face it chooses.
  const lookForMathNowRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!editor) return;
    let timer: number | undefined;
    const look = () => {
      timer = undefined;
      let found = false;
      editor.state.doc.descendants(node => {
        if (found) return false;
        if (node.type.name === "mathInline" || node.type.name === "blockMath") found = true;
        return !found;
      });
      setContentHasMath(found);
    };
    const changed = ({ transaction }: { transaction: Transaction }) => {
      if (!transaction.docChanged) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(look, 300);
    };
    editor.on("update", changed);
    const now = () => { if (timer !== undefined) { window.clearTimeout(timer); look(); } };
    lookForMathNowRef.current = now;
    return () => {
      editor.off("update", changed); window.clearTimeout(timer);
      if (lookForMathNowRef.current === now) lookForMathNowRef.current = null;
    };
  }, [editor]);
  // A box selected whole (from its handle) shows its own properties.
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null);
  useEffect(() => {
    if (!editor) return;
    const sync = () => setSelectedBoxId(selectedChalkLeeBox(editor.state)?.id ?? null);
    sync();
    editor.on("selectionUpdate", sync);
    editor.on("update", sync);
    return () => { editor.off("selectionUpdate", sync); editor.off("update", sync); };
  }, [editor]);
  // The paper's knowledge as the question bank finds it, read again once typing stops; where its blocks are follows
  // the paper at once.
  const [knowledgePieces, setKnowledgePieces] = useState<ChalkLeeKnowledgePiece[]>([]);
  const knowledgeTitle = archive.document.metadata.title;
  const knowledgePath = inspector.workspaceRoot ? workspaceRelativePath(inspector.workspaceRoot, filePath) : filePath.split(/[\\/]/).pop() ?? "";
  const readKnowledge = useCallback(() => {
    if (!editor || editor.isDestroyed || isSample) return;
    const next = chalkLeeKnowledgePieces(editor.state.doc, knowledgeTitle, knowledgePath);
    setKnowledgePieces(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
  }, [editor, isSample, knowledgeTitle, knowledgePath]);
  useEffect(() => {
    if (!editor || isSample) { setKnowledgePieces(current => current.length ? [] : current); return; }
    if (!active) return;
    const timer = window.setTimeout(readKnowledge, paperViewport(editor) ? 800 : 300);
    return () => window.clearTimeout(timer);
  }, [active, editor, editor?.state.doc, isSample, readKnowledge]);
  const knowledgeSpansRef = useRef<ChalkLeeKnowledgePiece[]>([]);
  const knowledgeSpans = useMemo(() => {
    const next = editor ? chalkLeeKnowledgeSpans(editor.state.doc, knowledgePieces) : [];
    const previous = knowledgeSpansRef.current;
    if (previous.length === next.length && previous.every((span, index) => span === next[index])) return previous;
    knowledgeSpansRef.current = next;
    return next;
  }, [editor, editor?.state.doc, knowledgePieces]);
  // The piece of knowledge the caret is in, which the knowledge page shows.
  const [caretKnowledgeId, setCaretKnowledgeId] = useState<string | null>(null);
  useEffect(() => {
    if (!editor) return;
    const sync = () => setCaretKnowledgeId(chalkLeeKnowledgeAt(knowledgeSpansRef.current, editor.state.selection.$from.index(0))?.id ?? null);
    sync();
    editor.on("selectionUpdate", sync);
    editor.on("update", sync);
    return () => { editor.off("selectionUpdate", sync); editor.off("update", sync); };
  }, [editor, knowledgeSpans]);
  // The piece of knowledge the caret is in once the teacher has placed it, as for a question: what a piece picked in the
  // library beside the paper replaces.
  const [placedKnowledgeId, setPlacedKnowledgeId] = useState<string | null>(null);
  useEffect(() => {
    if (!editor || !active) { setPlacedKnowledgeId(null); return; }
    const sync = () => {
      if (editor.isDestroyed) return;
      setPlacedKnowledgeId(editorFocusedRef.current ? chalkLeeKnowledgeAt(knowledgeSpans, editor.state.selection.$from.index(0))?.id ?? null : null);
    };
    // Registered before the editor's own focus mark below, so it marks the caret placed itself.
    const focused = () => { editorFocusedRef.current = true; sync(); };
    sync();
    editor.on("focus", focused);
    editor.on("selectionUpdate", sync);
    editor.on("update", sync);
    return () => { editor.off("focus", focused); editor.off("selectionUpdate", sync); editor.off("update", sync); };
  }, [active, editor, knowledgeSpans]);
  const caretKnowledgeSpan = placedKnowledgeId ? knowledgeSpans.find(span => span.id === placedKnowledgeId) : undefined;
  const caretKnowledge = useMemo(() => caretKnowledgeSpan ? { id: caretKnowledgeSpan.id, label: caretKnowledgeSpan.title } : null, [caretKnowledgeSpan?.id, caretKnowledgeSpan?.title]);
  // A heading the caret is in, formatted by hand while others of its level are not: the paragraph type menu offers to
  // give them all its look, as Word updates a heading style to match the selection.
  const [handHeading, setHandHeading] = useState<{ level: number; look: ChalkLeeHeadingLevelLook } | null>(null);
  useEffect(() => {
    if (!editor) return;
    const sync = () => {
      const { $from, $to } = editor.state.selection;
      const heading = $from.parent.type.name === "heading" && $from.sameParent($to) ? $from.parent : null;
      let next: { level: number; look: ChalkLeeHeadingLevelLook } | null = null;
      if (heading) {
        const level = Number(heading.attrs.level);
        let others = 0;
        editor.state.doc.descendants(child => {
          if (others > 1) return false;
          if (child.type.name === "heading" && Number(child.attrs.level) === level) others++;
          return !child.isTextblock;
        });
        const look = others > 1 ? chalkLeeHeadingLevelLookOf(heading) : null;
        if (look) next = { level, look };
      }
      setHandHeading(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
    };
    sync();
    editor.on("selectionUpdate", sync);
    editor.on("update", sync);
    return () => { editor.off("selectionUpdate", sync); editor.off("update", sync); };
  }, [editor]);
  // On a template's sample paper a heading is there to show its level: formatting all of one by hand restyles the level
  // in the same undoable step, as the template keeps the level's look and not one heading's.
  useEffect(() => {
    if (!editor || !isSample) return;
    const restyle = ({ transaction }: { transaction: Transaction }) => {
      // Formatting only: typing, undoing and redoing leave the level as it is.
      if (transaction.getMeta(SAMPLE_HEADING_LOOK) || isHistoryTransaction(transaction)
        || !transaction.steps.some(step => step instanceof AddMarkStep || step instanceof RemoveMarkStep || step instanceof AttrStep || step instanceof ReplaceAroundStep)) return;
      const { $from, $to } = editor.state.selection;
      const heading = $from.parent.type.name === "heading" && $from.sameParent($to) ? $from.parent : null;
      const look = heading ? chalkLeeHeadingLevelLookOf(heading) : null;
      if (!heading || !look) return;
      // A heading formatted by hand before, as a new paper's title is, restyles its level once it is formatted anew.
      const before = transaction.before.nodeAt(transaction.mapping.invert().map($from.before()));
      if (before?.type.name === "heading" && JSON.stringify(chalkLeeHeadingLevelLookOf(before)) === JSON.stringify(look)) return;
      const level = Number(heading.attrs.level);
      queueMicrotask(() => {
        if (editor.isDestroyed) return;
        const { transaction: levelLook } = chalkLeeHeadingLevelLookTransaction(editor.state, level, look);
        editor.view.dispatch(levelLook.setMeta(SAMPLE_HEADING_LOOK, true).setMeta("appendedTransaction", transaction));
        setEditorNotice(`已把所有标题 ${level} 改成这样，可撤销`);
      });
    };
    editor.on("update", restyle);
    return () => { editor.off("update", restyle); };
  }, [editor, isSample]);
  const headingLookEverywhere = useCallback(() => {
    if (!editor || !handHeading) return;
    const { transaction } = chalkLeeHeadingLevelLookTransaction(editor.state, handHeading.level, handHeading.look);
    editor.view.dispatch(closeHistory(transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
    setEditorNotice(`已把所有标题 ${handHeading.level} 改成这样，可撤销`);
  }, [editor, handHeading]);
  // 行距按键改的是光标所在的那一类段落：标题、正文或题目的某一部分，全文这类一起变。
  const lineTargetKey = editor ? chalkLeeLineStyleKeyAtCaret(editor.state) : null;
  const lineTargetHeight = editor && lineTargetKey ? chalkLeeStyleLookIn(editor.state, lineTargetKey).lineHeight ?? null : null;
  const stepLineHeight = useCallback((direction: 1 | -1) => {
    if (!editor || !lineTargetKey) { setEditorNotice("把光标放到要调行距的段落上：标题、正文或题目的某一部分"); return; }
    const name = chalkLeeStyleKeyLabel(lineTargetKey);
    // 跟随模板时从纸上真在画的行距走起，不拿标准值当起点，免得“增大”反而变小。
    const shown = lineTargetHeight ?? chalkLeeLineHeightAtCaret(editor.view);
    const change = chalkLeeLineHeightTransaction(editor.state, lineTargetKey, direction, shown);
    if (!change) {
      setEditorNotice(`「${name}」的行距已经在${direction > 0 ? "最大" : "最小"}值${lineTargetHeight == null ? "" : ` ${lineTargetHeight} 倍`}，不能再${direction > 0 ? "增大" : "减小"}了`);
      return;
    }
    // 一次按键是一步：撤销退回原来的行距，全文这一类一起回去。
    editor.view.dispatch(closeHistory(change.transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
    setEditorNotice(`已把「${name}」的行距设为 ${change.lineHeight} 倍，全文这一类一起变，可撤销`);
  }, [editor, lineTargetKey, lineTargetHeight]);
  // The document's whole look: its layout, chosen in document properties.
  const currentDocument = useCallback(() => ({ ...archiveRef.current.document, content: sanitizeChalkLeeEditorJson(editor!.getJSON()) as ChalkLeeRootNode }), [editor]);
  const previewLayout = useCallback((chosen: ChalkLeeLayout | null, previous?: ChalkLeeLayout) => {
    if (!chosen || !editor) { setLookPreview(null); return; }
    setLookPreview(chalkLeeLayoutLookPreview(currentDocument(), chosen, previous));
  }, [editor, currentDocument]);
  const applyLayout = useCallback((chosen: ChalkLeeLayout, previous?: ChalkLeeLayout) => {
    if (!editor || !editor.isEditable) return;
    setLookPreview(null);
    flushChalkLeePendingEditorDrafts(editor);
    const before = currentDocument();
    const { document: next, transaction } = chalkLeeLayoutTransaction(editor.state, before, chosen,
      (nodes, document) => prepareInsertedEditorContent(nodes, document).map(node => projectChalkLeeGroupSolutions(node)), previous);
    // Choosing the layout the document is in again brings back its look where boxes were changed by hand.
    if (JSON.stringify({ a: next.appearance, c: next.content }) === JSON.stringify({ a: before.appearance, c: before.content })) {
      setEditorNotice(`已是“${chosen.name}”模板`);
      return;
    }
    editor.view.dispatch(closeHistory(transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
    setEditorNotice(chalkLeeCurrentLayoutName(before) === chosen.name ? `已恢复“${chosen.name}”模板的样子，可撤销` : `已换成“${chosen.name}”模板，可撤销恢复`);
  }, [editor, currentDocument]);
  // A document that never took a template is in the standard look by having none, and is not changed from it.
  const looksLike = useCallback((chosen: ChalkLeeLayout) => !editor || !archiveRef.current.document.appearance.design?.name?.trim()
    || chalkLeeLooksLike(currentDocument(), chosen), [editor, currentDocument]);
  // The document goes by the template its look was just saved as, or a new name of it; only a label, not an edit to undo.
  const adoptLayoutName = useCallback((name: string) => {
    if (!editor || editor.isDestroyed || !editor.isEditable) return;
    const design = editor.state.doc.attrs.runtimeDesign as ChalkLeeDesign | null;
    if (design?.name === name) return;
    editor.view.dispatch(editor.state.tr.setDocAttribute("runtimeDesign", { css: "", ...design, name }).setMeta("addToHistory", false));
  }, [editor]);
  // 「另存为模板」从文件树右键和工具栏叫进来时，这份文档现在长什么样只有编辑器知道，所以由它把样子交给对话框；
  // 存下之后文档就按这套模板走（只是名字，不是一次可撤销的编辑）。样张本身是模板，不再另存。
  const openSaveTemplate = useCallback(() => {
    const current = archiveRef.current.document;
    const name = chalkLeeCurrentLayoutName(current) ?? "";
    setSaveTemplateLayout({
      layout: chalkLeeLayoutFromDocument(current, name),
      // 连段落一起存的那一份：新建文档照它摆好。
      withContent: chalkLeeLayoutFromDocument(current, name, { keepContent: true })
    });
  }, []);
  useEffect(() => {
    if (!editor || isSample) return;
    const ask = (event: Event) => {
      const path = (event as CustomEvent<{ path?: string | null }>).detail?.path;
      // 指名的那一份由它自己答；没指名的只让眼下这份答，别的标签页里不弹。
      if (path ? path !== filePath : !active) return;
      openSaveTemplate();
    };
    window.addEventListener(CHALKLEE_SAVE_AS_TEMPLATE_EVENT, ask);
    // 文件树右键叫的那一份是刚打开的：编辑器起来后自己来取，不然这一声就落空了。
    if (takeChalkLeeSaveAsTemplateRequest(filePath)) openSaveTemplate();
    return () => window.removeEventListener(CHALKLEE_SAVE_AS_TEMPLATE_EVENT, ask);
  }, [editor, isSample, active, filePath, openSaveTemplate]);
  // Editing the template this document goes by, unchanged, from its own properties: the document follows what the
  // template becomes when it is saved, as one undoable step, and the sample's notice names it. A document changed
  // since keeps its own look, as do other documents in the template until it is chosen again.
  const followedTemplateRef = useRef<{ layout: ChalkLeeLayout; builtIn: boolean } | null>(null);
  const editTemplate = useCallback((chosen: ChalkLeeLayout, builtIn: boolean) => {
    followedTemplateRef.current = chalkLeeCurrentLayoutName(archiveRef.current.document) === chosen.name && looksLike(chosen) ? { layout: chosen, builtIn } : null;
    openLayoutSample?.(chosen, builtIn);
  }, [openLayoutSample, looksLike]);
  const createTemplate = useCallback(() => {
    followedTemplateRef.current = null;
    openLayoutSample?.({ name: "" }, false, { isNew: true });
  }, [openLayoutSample]);
  useEffect(() => {
    if (!editor || isSample) return;
    const follow = (event: Event) => {
      const detail = (event as CustomEvent<ChalkLeeLayoutSavedDetail>).detail;
      const followed = followedTemplateRef.current;
      if (!detail || !followed || followed.layout.name !== detail.from.name || followed.builtIn !== detail.from.builtIn) return;
      followedTemplateRef.current = null;
      if (editor.isDestroyed || !editor.isEditable || chalkLeeCurrentLayoutName(archiveRef.current.document) !== followed.layout.name || !looksLike(followed.layout)) return;
      applyLayout(detail.layout, followed.layout);
      followedTemplateRef.current = { layout: detail.layout, builtIn: false };
      setEditorNotice(`已换上${followed.builtIn ? "" : "更新后的"}“${detail.layout.name}”模板，可撤销`);
      detail.followed.push(filePath.split(/[\\/]/).pop()?.replace(/\.chalklee$/i, "") || "这份文档");
    };
    window.addEventListener(CHALKLEE_LAYOUT_SAVED_EVENT, follow);
    return () => window.removeEventListener(CHALKLEE_LAYOUT_SAVED_EVENT, follow);
  }, [editor, isSample, applyLayout, looksLike, filePath]);
  const looks = useMemo<ChalkLeeDocumentLooks | undefined>(() => editor ? {
    current: chalkLeeCurrentLayoutName(archiveRef.current.document),
    own: chalkLeeLayoutFromDocument(archiveRef.current.document, chalkLeeCurrentLayoutName(archiveRef.current.document) ?? ""),
    body: documentBody,
    bodyFor: (chosen, previous) => shownBodyFor(chalkLeeLayoutAppliedBody(bodyAppearance, chosen, previous)),
    preview: previewLayout, apply: applyLayout, looksLike, adopt: adoptLayoutName, notice: setEditorNotice,
    ...(sampleInspector.askAssistant ? { askAssistant: sampleInspector.askAssistant } : {}),
    ...(openLayoutSample ? { editSample: editTemplate, createSample: createTemplate } : {})
  // archiveRef follows design, layout and page, which are listed so the looks follow them.
  } : undefined, [editor, design, layout, pageAppearance, documentBody, bodyAppearance, shownBodyFor, previewLayout, applyLayout, looksLike, adoptLayoutName, sampleInspector.askAssistant, openLayoutSample, editTemplate, createTemplate]);
  // The properties' selection page shows what was selected last on the paper: a cover, contents, header or footer over
  // the caret's question or a box selected whole. Moving the caret on into headings or plain text keeps it, so the
  // properties do not change under the teacher while typing; only selecting something else does.
  const paperSubject: ChalkLeeInspectorSubject | null = selectedPaperElement ? { kind: "paperElement", element: selectedPaperElement }
    : questionId ? { kind: "question", id: questionId, label: null }
    : selectedBoxId ? { kind: "box", id: selectedBoxId }
    : caretKnowledgeId ? { kind: "knowledge", id: caretKnowledgeId } : null;
  const [heldSubject, setHeldSubject] = useState<ChalkLeeInspectorSubject | null>(null);
  // The question and box pages each keep the one selected last, so turning from one to the other finds it again.
  const [heldQuestionId, setHeldQuestionId] = useState<string | null>(null);
  const [heldBoxId, setHeldBoxId] = useState<string | null>(null);
  const [heldKnowledgeId, setHeldKnowledgeId] = useState<string | null>(null);
  // Which of the document's looks has its page open.
  const [openDocumentStyles, setOpenDocumentStyles] = useState<ChalkLeeDocumentStylePart | null>(null);
  // Template editing: which box's style page is open, and the part under the pointer on the sample paper.
  const [openTemplateBoxId, setOpenTemplateBoxId] = useState<string | null>(null);
  const [sampleHover, setSampleHover] = useState<{ label: string; rect: { top: number; left: number; width: number; height: number } } | null>(null);
  const closePaperSubpage = () => window.dispatchEvent(new CustomEvent("chalklee:close-paper-subpage"));
  const showSampleHover = useCallback((element: HTMLElement | null, label: string) => {
    if (!element || !paperRef.current) { setSampleHover(null); return; }
    const rect = layoutSampleOverlayRect(element, paperRef.current, zoom);
    setSampleHover(rect ? { label, rect } : null);
  }, [zoom]);
  const clearSampleBoxSelection = useCallback(() => {
    if (!editor || editor.isDestroyed || !selectedChalkLeeBox(editor.state)) return;
    editor.view.dispatch(editor.state.tr.setSelection(Selection.atStart(editor.state.doc)).setMeta("addToHistory", false));
  }, [editor]);
  const openTemplateBox = useCallback((id: string | null) => {
    setSampleHover(null);
    if (!id) {
      setOpenTemplateBoxId(null);
      clearSampleBoxSelection();
      return;
    }
    closePaperSubpage();
    setPaperElement(null);
    setOpenDocumentStyles(null);
    setOpenTemplateBoxId(id);
    if (editor && !editor.isDestroyed) {
      const transaction = chalkLeeSelectBoxTransaction(editor.state, id);
      if (transaction) editor.view.dispatch(transaction);
      const node = paperRef.current?.querySelector<HTMLElement>(`.chalklee-box[data-node-id="${CSS.escape(id)}"]`);
      node?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    inspector.showProperties("document");
  }, [editor, clearSampleBoxSelection, inspector.showProperties]);
  const openTemplateStylePart = useCallback((part: ChalkLeeDocumentStylePart | null) => {
    setSampleHover(null);
    if (part) {
      closePaperSubpage();
      setPaperElement(null);
      setOpenTemplateBoxId(null);
      clearSampleBoxSelection();
      inspector.showProperties("document");
    }
    setOpenDocumentStyles(part);
  }, [clearSampleBoxSelection, inspector.showProperties]);
  const openTemplateRunningElement = useCallback((element: "header" | "footer") => {
    setSampleHover(null);
    closePaperSubpage();
    setOpenDocumentStyles(null);
    setOpenTemplateBoxId(null);
    clearSampleBoxSelection();
    setPaperElementPageClosed(false);
    setPaperElement(element);
    inspector.showProperties("document");
  }, [clearSampleBoxSelection, inspector.showProperties]);
  const hoverTemplateBox = useCallback((id: string | null) => {
    if (!id || !paperRef.current) { setSampleHover(null); return; }
    const box = paperRef.current.querySelector<HTMLElement>(`.chalklee-box[data-node-id="${CSS.escape(id)}"]`);
    if (!box) { setSampleHover(null); return; }
    const title = box.querySelector(".chalklee-question-frame-label-text")?.textContent?.trim();
    showSampleHover(box, title ? `盒子：${title}` : "盒子");
  }, [showSampleHover]);
  if (paperSubject && !sameChalkLeeInspectorSubject(paperSubject, heldSubject)) setHeldSubject(paperSubject);
  if (paperSubject?.kind === "question" && paperSubject.id !== heldQuestionId) setHeldQuestionId(paperSubject.id);
  if (paperSubject?.kind === "box" && paperSubject.id !== heldBoxId) setHeldBoxId(paperSubject.id);
  if (paperSubject?.kind === "knowledge" && paperSubject.id !== heldKnowledgeId) setHeldKnowledgeId(paperSubject.id);
  // Gone from the paper (deleted, undone, turned off), it is no longer shown.
  const subjectQuestion = useMemo(() => !heldQuestionId || !editorDoc ? null
    : heldQuestionId === questionContext?.id ? questionContext : findChalkLeeQuestionContext(editorDoc, heldQuestionId), [heldQuestionId, editorDoc, questionContext]);
  const subjectBoxId = heldBoxId && editorDoc && findChalkLeeBox(editorDoc, heldBoxId) ? heldBoxId : null;
  const subjectKnowledge = heldKnowledgeId ? knowledgeSpans.find(span => span.id === heldKnowledgeId) ?? null : null;
  const subjectKnowledgeId = subjectKnowledge?.id ?? null;
  const subjectPaperElement = heldSubject?.kind === "paperElement"
    && (heldSubject.element === "toc" ? paperElements.tableOfContents : paperElements[heldSubject.element]) ? heldSubject.element : null;
  const subjectQuestionId = subjectQuestion?.id ?? null, subjectQuestionLabel = subjectQuestion?.label ?? null;
  // What was selected last, while it is still on the paper.
  const subject = useMemo<ChalkLeeInspectorSubject | null>(() => heldSubject?.kind === "question" ? subjectQuestionId === heldSubject.id ? { kind: "question", id: subjectQuestionId, label: subjectQuestionLabel } : null
    : heldSubject?.kind === "box" ? subjectBoxId === heldSubject.id ? { kind: "box", id: subjectBoxId } : null
    : heldSubject?.kind === "knowledge" ? subjectKnowledgeId === heldSubject.id ? { kind: "knowledge", id: subjectKnowledgeId } : null
    : subjectPaperElement ? { kind: "paperElement", element: subjectPaperElement } : null,
  [heldSubject, subjectQuestionId, subjectQuestionLabel, subjectBoxId, subjectKnowledgeId, subjectPaperElement]);
  const inspectorQuestion = useMemo(() => subjectQuestionId ? { id: subjectQuestionId, label: subjectQuestionLabel } : null, [subjectQuestionId, subjectQuestionLabel]);
  // The paper's boxes in order, named by their titles, or else by their place, for the box page to step through.
  const boxesRef = useRef<ChalkLeeInspectorBox[]>([]);
  const inspectorBoxes = useMemo(() => {
    const boxes: ChalkLeeInspectorBox[] = [];
    editorDoc?.forEach(node => {
      if (node.type.name === "box") boxes.push({ id: String(node.attrs.id), label: chalkLeeBoxLabel(layout, node.attrs).trim() || `第 ${boxes.length + 1} 个盒子` });
    });
    const previous = boxesRef.current;
    if (previous.length !== boxes.length || previous.some((box, index) => box.id !== boxes[index].id || box.label !== boxes[index].label)) boxesRef.current = boxes;
    return boxesRef.current;
  }, [editorDoc, layout]);
  const templateBoxes = useMemo<ChalkLeeTemplateBoxItem[] | undefined>(() => {
    if (!isSample || !editorDoc) return undefined;
    const styles = layout.boxStyles ?? {}, defaultName = layout.boxStyleRef;
    const customKeywords = layout.templateBoxKeywords;
    const claimedKinds = new Set<string>();
    const items: ChalkLeeTemplateBoxItem[] = [];
    editorDoc.forEach(node => {
      if (node.type.name !== "box") return;
      const id = String(node.attrs.id);
      const rawLabel = chalkLeeBoxLabel(layout, node.attrs).trim();
      const isDefault = isDefaultSampleBoxLabel(node.attrs.label);
      const label = isDefault ? DEFAULT_SAMPLE_BOX_LABEL : rawLabel || `第 ${items.length + 1} 个盒子`;
      const styleName = chalkLeeBoxStyleName(layout, node.attrs.styleRef);
      const style = styleName ? styles[styleName] : undefined;
      const styleLabel = styleName && style ? chalkLeeBoxStyleTitle(styleName, style, defaultName) : "默认";
      let keywords: string[] = [];
      if (!isDefault) {
        const kind = chalkLeeLabelKind(label);
        const firstOfKind = Boolean(kind && !claimedKinds.has(kind));
        if (kind) claimedKinds.add(kind);
        keywords = customKeywords && Object.prototype.hasOwnProperty.call(customKeywords, id)
          ? [...customKeywords[id]]
          : chalkLeeDefaultBoxKeywords(label, firstOfKind);
      }
      items.push({ id, label, styleLabel, isDefault, keywords });
    });
    // Always list 默认盒子 first so teachers immediately see the fallback rule vs dedicated titled box rules.
    items.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
    return items;
  }, [isSample, editorDoc, layout]);
  const changeTemplateBoxKeywords = useCallback((boxId: string, keywords: readonly string[]) => {
    if (!editor || editor.isDestroyed) return;
    const transaction = chalkLeeTemplateBoxKeywordsTransaction(editor.state, boxId, keywords);
    if (!transaction) return;
    editor.view.dispatch(closeHistory(transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
  }, [editor]);
  const addTemplateBox = useCallback((options: { label: string; forQuestions: boolean }) => {
    if (!editor || editor.isDestroyed) return;
    const created = chalkLeeAddTemplateBoxTransaction(editor.state, options);
    if (!created) return;
    editor.view.dispatch(closeHistory(created.transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
    setEditorNotice(`已添加“${options.label}”盒子类型，可直接挑选样式`);
    window.requestAnimationFrame(() => openTemplateBox(created.boxId));
  }, [editor, openTemplateBox]);
  const renameTemplateBox = useCallback((boxId: string, nextLabel: string) => {
    if (!editor || editor.isDestroyed) return;
    const transaction = chalkLeeRenameTemplateBoxTransaction(editor.state, boxId, nextLabel);
    if (!transaction) return;
    editor.view.dispatch(closeHistory(transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
    setEditorNotice(`已将盒子类型改名为“${nextLabel}”，可撤销`);
  }, [editor]);
  const deleteTemplateBox = useCallback((boxId: string) => {
    if (!editor || editor.isDestroyed) return;
    const box = findChalkLeeBox(editor.state.doc, boxId);
    const label = box ? chalkLeeBoxLabel(layout, box.node.attrs).trim() : "";
    const transaction = chalkLeeDeleteTemplateBoxTransaction(editor.state, boxId);
    if (!transaction) return;
    editor.view.dispatch(closeHistory(transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
    setOpenTemplateBoxId(null);
    setEditorNotice(label ? `已删除“${label}”盒子类型，这类标题将改用默认盒子，可撤销` : "已删除盒子类型，可撤销");
  }, [editor, layout]);
  const runningLabels = useMemo(() => {
    if (!isSample) return undefined;
    const headerFooter = chalkLeeHeaderFooter({ headerFooter: layout.headerFooter });
    return {
      header: chalkLeeRunningLineVisible(headerFooter.header) ? chalkLeeCurrentRunningPreset(headerFooter, headerFooter.header)?.name ?? "自定义" : null,
      footer: chalkLeeRunningLineVisible(headerFooter.footer) ? chalkLeeCurrentRunningPreset(headerFooter, headerFooter.footer)?.name ?? "自定义" : null
    };
  }, [isSample, layout.headerFooter]);
  const inspectorBox = subjectBoxId ? inspectorBoxes.find(box => box.id === subjectBoxId) ?? null : null;
  const inspectorKnowledge = useMemo(() => subjectKnowledge ? { id: subjectKnowledge.id, label: subjectKnowledge.title } : null, [subjectKnowledge]);
  const knowledgeListRef = useRef<Array<{ id: string; label: string }>>([]);
  const inspectorKnowledgePieces = useMemo(() => {
    const next = knowledgeSpans.map(span => ({ id: span.id, label: span.title }));
    const previous = knowledgeListRef.current;
    if (previous.length !== next.length || previous.some((item, index) => item.id !== next[index].id || item.label !== next[index].label)) knowledgeListRef.current = next;
    return knowledgeListRef.current;
  }, [knowledgeSpans]);
  // Marks changed on the paper by hand: one step the teacher can undo, with whether the paper's knowledge is marked.
  const applyKnowledgeMarks = useCallback((next: (document: ChalkLeeDocument) => KnowledgeMarkState | null, notice?: string) => {
    if (!editor || editor.isDestroyed || !editor.isEditable) return false;
    const state = next(chalkLeeKnowledgeDocument(editor.state.doc, knowledgeTitle));
    const transaction = state ? chalkLeeKnowledgeMarksTransaction(editor.state, state) : null;
    if (!transaction) return false;
    editor.view.dispatch(closeHistory(transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
    readKnowledge();
    if (notice) setEditorNotice(notice);
    return true;
  }, [editor, knowledgeTitle, readKnowledge]);
  const dismissKnowledge = useCallback((span: ChalkLeeKnowledgePiece) => {
    applyKnowledgeMarks(document => withoutKnowledge(document, knowledgePath, span.id), "已从知识中去掉，内容留在原处，可撤销");
  }, [applyKnowledgeMarks, knowledgePath]);
  const markKnowledge = useCallback((range: { firstId: string; lastId: string }) => {
    applyKnowledgeMarks(document => withKnowledgeRange(document, knowledgePath, range.firstId, range.lastId), "已设为知识，可在题库中搜到，可撤销");
  }, [applyKnowledgeMarks, knowledgePath]);
  const changeKnowledge = useCallback((id: string, patch: KnowledgeDetailsPatch) => {
    applyKnowledgeMarks(document => withKnowledgeDetails(document, knowledgePath, id, patch));
  }, [applyKnowledgeMarks, knowledgePath]);
  const heldForPropertiesRef = useRef<Record<"question" | "box" | "knowledge", string | null>>({ question: null, box: null, knowledge: null });
  heldForPropertiesRef.current = { question: subjectQuestionId, box: subjectBoxId, knowledge: subjectKnowledgeId };
  // A cover, contents, header or footer selected opens over the document's page; its way back closes it until it is
  // selected again.
  const [paperElementPageClosed, setPaperElementPageClosed] = useState(false);
  useEffect(() => {
    if (!selectedPaperElement) return;
    closePaperSubpage();
    setPaperElementPageClosed(false);
    setOpenDocumentStyles(null);
    setOpenTemplateBoxId(null);
  }, [selectedPaperElement]);
  const hasQuestions = Boolean(questionStats?.total);
  useLayoutEffect(() => {
    if (!editor || !active) return;
    inspector.updateTarget({ owner: editor.view.dom, filePath, questionId, questionLabel: questionId ? questionContext?.label ?? null : null, caretQuestion, caretKnowledge, subject,
      pointedAt: questionId ? null : pointedAt, page: pageAppearance, changePage,
      paperElements, changePaperElements,
      ...(isSample ? { runningLabels, openPaperElement: openTemplateRunningElement } : {}),
      paper: paperSettings, paperLead, documentTags: archive.document.metadata.tags, paperCourse, changePaper,
      question: inspectorQuestion, box: inspectorBox, boxes: inspectorBoxes, knowledge: inspectorKnowledge, knowledgePieces: inspectorKnowledgePieces, questionStats, revealQuestionWithout });
  }, [active, editor, filePath, questionId, questionContext?.label, caretQuestion, caretKnowledge, subject, pointedAt, pageAppearance, changePage, paperElements, changePaperElements, isSample, runningLabels, openTemplateRunningElement, paperSettings, paperLead, archive.document.metadata.tags, paperCourse, changePaper, inspectorQuestion, inspectorBox, inspectorBoxes, inspectorKnowledge, inspectorKnowledgePieces, questionStats, revealQuestionWithout, inspector.updateTarget]);

  useEffect(() => {
    if (!editor || !active) return;
    const onHistoryKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "z") return;
      if (!(event.target instanceof Element)) return;
      const inInspector = Boolean(inspectorHostRef.current?.closest(".workspace-inspector")?.contains(event.target));
      if (!inInspector && !isSample) return;
      if (isSample && !inInspector && (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable && !editor.view.dom.contains(event.target)))) return;
      if (event.target instanceof HTMLInputElement && event.target.matches("[data-chalklee-tags-draft]") && event.target.value) return;
      // The note box undoes its own typing; once kept, the note is a step of the paper's history.
      if (event.target instanceof HTMLTextAreaElement && event.target.matches("[data-chalklee-note]")) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) editor.commands.redo();
      else editor.commands.undo();
    };
    document.addEventListener("keydown", onHistoryKey, true);
    return () => document.removeEventListener("keydown", onHistoryKey, true);
  }, [active, editor, isSample]);

  useLayoutEffect(() => {
    if (!editor || !active) return;
    const owner = editor.view.dom;
    return () => inspector.releaseTarget(owner);
  }, [active, editor, inspector.releaseTarget]);

  useLayoutEffect(() => {
    if (!editor) return;
    editor.view.dom.dataset.chalkleeActiveQuestion = questionId ?? "";
    editor.view.dom.dispatchEvent(new CustomEvent(CHALKLEE_ACTIVE_QUESTION_EVENT, { detail: { id: questionId } }));
  }, [editor, questionId]);

  // A notice that comes while the document is in the background waits until it can be read.
  useEffect(() => {
    if (!editorNotice || !active || /(?:失败|失效|未插入|无法|错误|未记录)/.test(editorNotice)) return;
    const timer = window.setTimeout(() => setEditorNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [editorNotice, active]);

  useLayoutEffect(() => {
    // The paper stays hidden until its first layout, and hidden content cannot take focus.
    if (!editor || !active || !layoutVisible || initialPristineFocusAppliedRef.current) return;
    initialPristineFocusAppliedRef.current = true;
    if (archive.document.metadata.createdAt !== archive.document.metadata.updatedAt) return;
    const position = chalkLeePristineBodySelectionPosition(editor.state.doc);
    if (position === null) return;
    const transaction = editor.state.tr.setSelection(TextSelection.create(editor.state.doc, position));
    editor.view.dispatch(transaction);
    editor.view.focus();
  }, [active, archive.document.metadata.createdAt, archive.document.metadata.updatedAt, editor, layoutVisible]);

  useEffect(() => {
    if (!editor) return;
    const handleFreeAuthoringStatus = (event: Event) => {
      if (saveFailed || savingRef.current) return;
      const detail = (event as CustomEvent<ChalkLeeFreeAuthoringStatusDetail>).detail;
      if (detail?.state === "number-restored") {
        setEditorNotice(null);
        return;
      }
      const messages: Partial<Record<ChalkLeeFreeAuthoringStatusDetail["state"], string>> = {
        "question-created": "已开始一道新题；可在题目右侧添加选项、答案、解析，退格撤销识别",
        "list-created": "已开始有序列表；Enter 续项，空项 Enter 退出列表",
        "choice-created": "已整理为选择题；可直接输入当前选项",
        "next-question-created": "已新建下一题；可直接输入题干",
        "options-added": "已添加选项；Tab 到下一个选项，回车在选项内换行",
        "answer-space-added": "已添加作答区；回车加一行，退格减一行",
        "answer-space-styled": `自动留出的作答区都已改为${detail?.part ?? ""}；可撤销`,
        "answer-created": "已添加答案；回车在答案内换行，Tab 到下一部分",
        "analysis-entered": "已添加解析；回车在解析内换行，Tab 到下一部分",
        "answer-preserved": "已保留原答案；新输入会另起一段，也可直接点击原答案修改",
        "analysis-preserved": "已保留原解析；可在新段继续补充",
        "question-unwrapped": "已退出题目结构；可继续退格修改题号",
        "question-deleted": "已删除整道题；可撤销恢复",
        "part-deleted": `已删除${detail?.part ?? ""}；可撤销恢复`,
        "questions-merged": "已合成一道题；可撤销",
        "group-split": "已拆成单独的题；可撤销",
        "question-unmarked": "已改为正文，内容留在原处；可撤销",
        "question-category-set": `已设为${detail?.part ?? ""}；题号与样式随之跟上`,
        "question-category-cleared": "已取消题类；可撤销",
        "question-numbers-auto": detail?.part && detail.part !== "0" ? `已取消 ${detail.part} 道题的手动编号，改为自动编号；可撤销` : "选中的题目没有手动编号",
        "fill-blank-needed": "请先选中同一段落里的文字，再点变填空"
      };
      const message = detail ? messages[detail.state] ?? null : null;
      if (message) setEditorNotice(message);
    };
    editor.view.dom.addEventListener(CHALKLEE_FREE_AUTHORING_STATUS_EVENT, handleFreeAuthoringStatus);
    return () => editor.view.dom.removeEventListener(CHALKLEE_FREE_AUTHORING_STATUS_EVENT, handleFreeAuthoringStatus);
  }, [editor, saveFailed]);

  useEffect(() => {
    if (!editor) return;
    const handlePendingDraft = (event: Event) => {
      const detail = (event as CustomEvent<ChalkLeePendingEditorDraftDetail>).detail;
      if (!detail || typeof detail.key !== "string" || typeof detail.pending !== "boolean") return;
      if (detail.pending) {
        pendingEditorDraftsRef.current.add(detail.key);
        setPendingEditorDraftCount(pendingEditorDraftsRef.current.size);
        dirtyRef.current = true;
        setDirty(true);
        setSaveFailed(false);
        setSaveMessage(autoSaveEnabledRef.current ? "公式编辑中，完成后自动保存" : "公式有未保存更改");
        onDirtyChange(true);
        return;
      }
      pendingEditorDraftsRef.current.delete(detail.key);
      setPendingEditorDraftCount(pendingEditorDraftsRef.current.size);
      if (pendingEditorDraftsRef.current.size || editRevisionRef.current !== savedRevisionRef.current || savingRef.current) return;
      dirtyRef.current = false;
      setDirty(false);
      setSaveMessage("已保存");
      onDirtyChange(false);
    };
    editor.view.dom.addEventListener(CHALKLEE_PENDING_EDITOR_DRAFT_EVENT, handlePendingDraft);
    return () => editor.view.dom.removeEventListener(CHALKLEE_PENDING_EDITOR_DRAFT_EVENT, handlePendingDraft);
  }, [editor, onDirtyChange]);

  const save = useCallback(async (source: "manual" | "auto" | "workspace" = "manual") => {
    if (!editor || savingRef.current || (fileOperationPausedRef.current && source !== "workspace")) return;
    // Keep an open formula transactional: Escape cancels the whole draft, and
    // one document undo restores the previous formula. Manual save commits it.
    if (source === "auto" && pendingEditorDraftsRef.current.size) return;
    // Flush transient node-view drafts before taking the archive snapshot. Any
    // typing that happens while the write is in flight re-adds its pending key
    // and keeps the tab dirty for a follow-up save.
    pendingEditorDraftsRef.current.clear();
    if (source !== "auto") {
      inspectorHostRef.current?.closest(".workspace-inspector")?.querySelector<HTMLInputElement>("[data-chalklee-page-draft]:focus, [data-chalklee-tags-draft]:focus")?.blur();
    }
    if (source !== "auto") flushChalkLeePendingEditorDrafts(editor);
    if (!dirtyRef.current) return;
    // Only the sample's words changed: there is nothing of the template to keep.
    if (sampleTargetRef.current && !sampleChangedRef.current) return;
    savingRef.current = true;
    let completeSave!: () => void;
    saveCompletionRef.current = { promise: new Promise<void>(resolve => { completeSave = resolve; }), resolve: () => completeSave() };
    setSaving(true);
    setSaveFailed(false);
    setSaveMessage(source === "auto" ? "正在自动保存…" : "正在保存…");
    const savingRevision = editRevisionRef.current;
    const savingArchive = archiveRef.current;
    try {
      const now = new Date().toISOString();
      const snapshot = paperSnapshot(editor);
      const sample = sampleTargetRef.current;
      const nextContent = await snapshotChalkLeeEditorContent(snapshot) as ChalkLeeRootNode;
      // Deleted or undone nodes take their source anchors with them.
      const nextDocument: ChalkLeeDocument = pruneChalkLeeProvenance({
        ...savingArchive.document,
        metadata: {
          ...savingArchive.document.metadata,
          title: chalkLeeTitleFromContent(nextContent, savingArchive.document.metadata.title),
          updatedAt: now
        },
        content: nextContent
      });
      const pause = snapshot.content.size >= 32_768 || savingArchive.manifest.assets.length >= 128 ? yieldToEditorInput : undefined;
      const normalized = normalizeChalkLeeDocument(nextDocument);
      if (pause) await pause();
      const issues = validateChalkLeeSemantics(normalized, savingArchive.manifest);
      if (issues.length) throw new Error(`文档结构校验失败：${issues[0].message}`);
      if (sample) {
        const keywordsById = (snapshot.attrs.runtimeLayout as ChalkLeeEditorLayout | null)?.templateBoxKeywords;
        const { sample: target, layout: savedLayout } = await saveChalkLeeLayoutSample(nextDocument, sample, keywordsById);
        sampleTargetRef.current = target;
        setSampleTarget(target);
        if (target.name !== sample.name || target.builtIn !== sample.builtIn || Boolean(target.isNew) !== Boolean(sample.isNew)) {
          layoutSamples?.saved(filePath, target);
        }
        sampleBaselineRef.current = chalkLeeLayoutFromSampleDocument(nextDocument, "", { boxKeywordsById: keywordsById });
        trackSampleLook(editor);
        const hasNewerChanges = editRevisionRef.current !== savingRevision || pendingEditorDraftsRef.current.size > 0;
        savedRevisionRef.current = savingRevision;
        dirtyRef.current = hasNewerChanges;
        setDirty(hasNewerChanges);
        setSaveMessage(`已保存“${target.name}”`);
        const detail: ChalkLeeLayoutSavedDetail = { from: sample, layout: savedLayout, followed: [] };
        window.dispatchEvent(new CustomEvent(CHALKLEE_LAYOUT_SAVED_EVENT, { detail }));
        const followed = detail.followed.length === 1 ? `《${detail.followed[0]}》` : detail.followed.length ? `${detail.followed.length} 份文档` : "";
        setEditorNotice(sample.builtIn || sample.isNew
          ? followed ? `已存为我的模板“${target.name}”，${followed}已换上它` : `已存为我的模板“${target.name}”，任何文档都能在模板里选用`
          : followed ? `已保存“${target.name}”，${followed}已换上新样子` : `已保存“${target.name}”，用过它的文档在模板里再点一下就换上新样子`);
        return;
      }
      if (pause) await pause();
      const { data, canonical } = await editableArchive.prepareSave(nextDocument, chalkLeeUsedAssets(nextDocument, savingArchive.manifest.assets).map((asset) => ({
        id: asset.id,
        path: asset.path,
        mediaType: asset.mediaType,
        data: savingArchive.assets[asset.id]
      })), compressLargeDocumentEntry, pause);
      if (pause) await pause();
      const result = await window.chalkLee.writeDocument(filePath, data, modifiedAtRef.current);
      modifiedAtRef.current = result.modifiedAt;
      const hasNewerChanges = editRevisionRef.current !== savingRevision || pendingEditorDraftsRef.current.size > 0;
      savedRevisionRef.current = savingRevision;
      const sessionArchive = mergeChalkLeeSessionResources(canonical, archiveRef.current);
      archiveRef.current = hasNewerChanges ? {
        ...sessionArchive,
        document: withChalkLeeEditorLayout({
          ...sessionArchive.document,
          metadata: withChalkLeePaperSettings(sessionArchive.document.metadata, paperSettingsRef.current),
          appearance: { ...sessionArchive.document.appearance, page: pageAppearanceRef.current, body: bodyAppearanceRef.current, design: designRef.current },
          // Questions inserted while saving keep their source anchors.
          provenance: archiveRef.current.document.provenance
        }, layoutRef.current)
      } : sessionArchive;
      dirtyRef.current = hasNewerChanges;
      setDirty(hasNewerChanges);
      setSaveMessage(hasNewerChanges
        ? autoSaveEnabledRef.current ? "有新更改，等待自动保存…" : "有未保存更改"
        : source === "auto" ? "已自动保存" : "已保存");
      onSaved(result, source !== "manual", canonical.document, canonical);
      onDirtyChange(hasNewerChanges);
    } catch (error) {
      setSaveFailed(true);
      setSaveMessage(`保存失败：${errorMessage(error)}`);
      if (source === "workspace") throw error;
    } finally {
      savingRef.current = false;
      setSaving(false);
      saveCompletionRef.current?.resolve();
      saveCompletionRef.current = null;
    }
  }, [editor, editableArchive, filePath, onDirtyChange, onSaved, layoutSamples]);

  const basketContext = useContext(QuestionBasketContext);
  const basketControls = layoutSample ? null : basketContext;
  const basketBinding = useMemo<ChalkLeeQuestionBasketBinding | null>(() => basketControls ? {
    has: questionId => basketControls.contains(filePath, questionId),
    toggle: async questionId => {
      if (!basketControls.contains(filePath, questionId)) {
        // The basket refers to saved content: save first so it holds what is on the paper.
        await saveCompletionRef.current?.promise;
        if (dirtyRef.current) await save("workspace");
      }
      await basketControls.toggle(filePath, questionId);
    },
    hasKnowledge: knowledgeId => basketControls.containsKnowledge(filePath, knowledgeId),
    toggleKnowledge: async knowledgeId => {
      if (!basketControls.containsKnowledge(filePath, knowledgeId)) {
        await saveCompletionRef.current?.promise;
        if (dirtyRef.current) await save("workspace");
      }
      await basketControls.toggleKnowledge(filePath, knowledgeId);
    }
  } : null, [basketControls, filePath, save]);
  const basketDropLine = useChalkLeeBasketDrop(editor, scrollerRef, basketControls, filePath);

  // Ticking questions: the margin boxes, ⌘-click and Shift for a run, all through one binding per paper.
  const paperQuestionBasket = usePaperQuestionBasket(basketBinding);
  const pickContext = useContext(QuestionPickContext);
  const pickControls = layoutSample ? null : pickContext;
  const pickAnchorRef = useRef<string | null>(null);
  const pickBinding = useMemo<ChalkLeeQuestionPickBinding | null>(() => pickControls && editor ? {
    picking: pickControls.picking,
    has: questionId => pickControls.has(filePath, questionId),
    toggle: (questionId, range = false) => {
      if (editor.isDestroyed) return;
      const documentName = filePath.split(/[\\/]/).pop()?.replace(/\.chalklee$/i, "") ?? filePath;
      const questions = chalkLeePickableQuestions(editor.state.doc);
      const picked = (question: { id: string; label: string }): PickedQuestion => ({ path: filePath, questionId: question.id, label: question.label, document: documentName });
      const target = questions.find(question => question.id === questionId);
      if (!target) return;
      const run = range ? pickRange(questions, question => question.id, pickAnchorRef.current, questionId) : null;
      pickAnchorRef.current = questionId;
      pickControls.toggle(picked(target), run?.map(picked) ?? null);
    }
  } : null, [pickControls, editor, filePath]);
  const pickBindingRef = useRef(pickBinding);
  pickBindingRef.current = pickBinding;
  // 移出题库 from the question's menu: the library stops listing it, the paper keeps it.
  const removalContext = useContext(QuestionRemovalContext);
  const removalControls = layoutSample ? null : removalContext;
  const removalBinding = useMemo<ChalkLeeQuestionRemovalBinding | null>(() => removalControls ? {
    has: questionId => removalControls.has(filePath, questionId),
    set: (questionId, removed, label) => void removalControls.set([{ path: filePath, questionId }], removed, { label })
  } : null, [removalControls, filePath]);
  // 替换 from a question's menu: the caret goes into the question, and the library opens beside the paper to replace it.
  const replaceContext = useContext(QuestionReplaceContext);
  const replaceControls = layoutSample ? null : replaceContext;
  const replaceTargetId = replaceControls?.target?.path === filePath ? replaceControls.target.id : null;
  // 配题 on a piece of knowledge: the caret goes after its examples, and the library opens beside the paper with
  // questions on it, each put in after the last.
  const pairKnowledge = useCallback((span: ChalkLeeKnowledgePiece) => {
    if (!editor || editor.isDestroyed || !replaceControls?.pair) return;
    const { transaction, after } = chalkLeeKnowledgePairTransaction(editor.state, span);
    editor.view.dispatch(transaction);
    editorFocusedRef.current = true;
    editor.view.focus();
    replaceControls.pair(filePath, { title: span.title, tags: span.tags, after });
  }, [editor, replaceControls, filePath]);
  const replaceBinding = useMemo<ChalkLeeQuestionReplaceBinding | null>(() => replaceControls ? {
    target: replaceTargetId,
    open: request => {
      revealQuestion(request.id);
      replaceControls.open(filePath, request);
      // The paper narrows for the library and lays out again; the question is brought back into view once it has.
      window.setTimeout(() => {
        Array.from(scrollerRef.current?.querySelectorAll<HTMLElement>("[data-node-id]") ?? [])
          .find(element => element.dataset.nodeId === request.id)?.scrollIntoView({ block: "center", behavior: "smooth" });
      }, 260);
    }
  } : null, [replaceControls, replaceTargetId, filePath, revealQuestion]);
  // ⌘-click (Ctrl-click) anywhere on a question ticks it, as in Finder; the paper's own node selection gives way.
  useEffect(() => {
    const scroller = scrollerRef.current, content = editor?.view.dom;
    if (!scroller || !content || !pickControls) return;
    const onMouseDown = (event: MouseEvent) => {
      const binding = pickBindingRef.current;
      const id = binding && !editor!.isDestroyed ? chalkLeePickClickQuestion(event, content, editor!.state.doc) : null;
      if (!binding || !id) return;
      event.preventDefault();
      event.stopPropagation();
      binding.toggle(id, event.shiftKey);
    };
    scroller.addEventListener("mousedown", onMouseDown, true);
    return () => scroller.removeEventListener("mousedown", onMouseDown, true);
  }, [editor, pickControls]);
  // Esc on the paper clears the ticks, as the bar says, wherever they were made. ProseMirror takes every Esc for
  // itself, so this is the last key handler of the paper: whatever else Esc closes there (search marks) goes first.
  const pickControlsRef = useRef(pickControls);
  pickControlsRef.current = pickControls;
  useEffect(() => {
    if (!editor || layoutSample) return;
    editor.registerPlugin(new Plugin({
      key: QUESTION_PICK_ESCAPE_KEY,
      props: {
        handleKeyDown: (_view, event) => {
          const picks = pickControlsRef.current;
          if (event.key !== "Escape" || event.isComposing || !picks?.picking) return false;
          picks.clear();
          return true;
        }
      }
    }));
    return () => { if (!editor.isDestroyed) editor.unregisterPlugin(QUESTION_PICK_ESCAPE_KEY); };
  }, [editor, layoutSample]);
  // A ticked question deleted from the paper leaves the picks; one only moved keeps its tick. Only an edit that
  // takes a question away counts, so a paper still loading or reloading never drops ticks it does not show yet.
  const pickedHere = pickControls?.idsIn(filePath);
  useEffect(() => {
    if (!editor || !pickControls || !pickedHere?.size) return;
    const onTransaction = ({ transaction }: { transaction: Transaction }) => {
      if (!transaction.docChanged) return;
      const before = chalkLeePickableQuestionIds(transaction.before), after = chalkLeePickableQuestionIds(transaction.doc);
      const gone = [...pickedHere].filter(id => before.has(id) && !after.has(id));
      if (gone.length) pickControls.forget(filePath, gone);
    };
    editor.on("transaction", onTransaction);
    return () => { editor.off("transaction", onTransaction); };
  }, [editor, pickControls, pickedHere, filePath]);

  const assistantContext = useContext(QuestionAssistantContext);
  const askAssistant = layoutSample ? null : assistantContext;
  const whiteboardContext = useContext(QuestionWhiteboardContext);
  const openWhiteboard = layoutSample ? null : whiteboardContext;
  // The properties shown for a sample paper offer no ChalkLee AI either.
  const inspectorPortal = (node: ReactNode, host = inspector.host!) => createPortal(layoutSample
    ? <ChalkLeeInspectorContext.Provider value={sampleInspector}>{node}</ChalkLeeInspectorContext.Provider> : node, host);
  const stylesPortal = (node: ReactNode) => inspectorPortal(node, inspector.stylesHost!);
  const openDocumentQuestionInWhiteboard = useCallback((questionId: string | null, source: "document" | "presentation", onAfterClose?: () => void) => {
    if (!openWhiteboard || !editor) return;
    const content = sanitizeChalkLeeEditorJson(editor.getJSON()) as ChalkLeeRootNode;
    const documentTitle = chalkLeeTitleFromContent(content, archiveRef.current.document.metadata.title);
    const liveDocument = {
      ...archiveRef.current.document,
      metadata: { ...archiveRef.current.document.metadata, title: documentTitle },
      content
    };
    const liveAssets = new Map<string, WhiteboardAssetBinary>();
    for (const descriptor of archiveRef.current.manifest.assets) {
      const bytes = archiveRef.current.assets[descriptor.id];
      if (bytes) liveAssets.set(descriptor.id, { id: descriptor.id, mediaType: descriptor.mediaType, data: bytes, sha256: descriptor.sha256 });
    }
    const questionList: WhiteboardQuestionDescriptor[] = [];
    let autoCounter = 0;
    const collect = (nodes: unknown[]) => {
      for (const raw of nodes) {
        const node = raw as { type?: string; attrs?: { id?: string; number?: { mode?: string; label?: string } }; content?: unknown[] };
        if (node?.type === "box" && Array.isArray(node.content)) { collect(node.content); continue; }
        if ((node?.type === "question" || node?.type === "questionGroup") && typeof node.attrs?.id === "string") {
          autoCounter += 1;
          const numMode = node.attrs.number?.mode;
          const label = numMode === "fixed" && node.attrs.number?.label ? node.attrs.number.label : numMode === "none" ? undefined : String(autoCounter);
          questionList.push({ questionId: node.attrs.id, number: label });
        }
      }
    };
    collect(Array.isArray(content.content) ? content.content : []);
    const targetId = (questionId && questionList.some(q => q.questionId === questionId)) ? questionId : questionList[0]?.questionId;
    if (!targetId) {
      setEditorNotice("当前文档中还没有可讲解的题目");
      onAfterClose?.();
      return;
    }
    const targetNumber = questionList.find(q => q.questionId === targetId)?.number;
    openWhiteboard({
      source,
      documentPath: filePath,
      documentTitle: documentTitle || filePath.split(/[\\/]/).pop()?.replace(/\.chalklee$/i, "") || "未命名文档",
      questionId: targetId,
      questionNumber: targetNumber,
      liveDocument,
      liveAssets,
      questionList
    }, onAfterClose);
  }, [editor, filePath, openWhiteboard]);
  const whiteboardBinding = useMemo(
    () => (openWhiteboard ? (questionId: string) => openDocumentQuestionInWhiteboard(questionId, "document") : null),
    [openDocumentQuestionInWhiteboard, openWhiteboard]
  );
  const assistantBinding = useMemo(() => askAssistant
    ? (question: { id: string; label: string | null }, action: QuestionAssistantAction) => askAssistant({ filePath, question, action })
    : null, [askAssistant, filePath]);
  /** A picture's "识别题目": the picture goes along as it is on the paper, pointed at so the reply replaces it. */
  const imageAssistantBinding = useMemo(() => askAssistant && editor ? (imageId: string) => {
    const target = chalkLeeRecognizableImage(editor.state.doc, imageId);
    const assetId = target ? String(target.node.attrs.assetId ?? "") : "";
    const bytes = archiveRef.current.assets[assetId];
    const descriptor = archiveRef.current.manifest.assets.find(asset => asset.id === assetId);
    if (!target || !bytes || !descriptor) { setEditorNotice("找不到这张图片，请重新选择后再试"); return; }
    let page: number | null = null;
    try {
      const top = editor.view.coordsAtPos(target.position).top;
      const sheets = Array.from(paperRef.current?.querySelectorAll<HTMLElement>(".chalklee-paper-sheet") ?? []);
      sheets.forEach((sheet, index) => { if (sheet.getBoundingClientRect().top <= top + .5) page = index + 1; });
    } catch { /* not laid out yet */ }
    askAssistant({
      filePath,
      image: new File([bytes as BlobPart], String(target.node.attrs.alt || "图片"), { type: descriptor.mediaType }),
      selection: {
        page, range: true, blocks: [{ id: imageId, kind: "image", text: "" }],
        box: target.box ? { id: String(target.box.attrs.id), label: target.box.attrs.label || null } : null
      }
    });
  } : null, [askAssistant, editor, filePath]);

  // Redrawing calls the model from the desktop window; a document open in the browser has no such way.
  const [figureRedraws, setFigureRedraws] = useState<FigureRedraws | null>(null);
  // Asked to redraw without a model service: offered to an AI app outside ChalkLee, until something else is told.
  const [figureHandOff, setFigureHandOff] = useState<FigureHandOff | null>(null);
  useEffect(() => { if (editorNotice) setFigureHandOff(null); }, [editorNotice]);
  // A picture handed on comes back drawn: the notice of drawings to check takes over from here.
  useEffect(() => {
    if (!figureRedraws || !figureHandOff) return;
    const shown = (id: string) => figureRedraws.state(id).loaded ? figureRedraws.drawing(id)?.redraw.svg ?? null : undefined;
    const before = new Map(figureHandOff.figures.map(({ imageId }) => [imageId, shown(imageId)]));
    return figureRedraws.subscribe(() => {
      for (const [imageId, was] of before) {
        const now = shown(imageId);
        if (now === undefined) continue;
        if (was === undefined) before.set(imageId, now);
        else if (now !== was) { setFigureHandOff(null); return; }
      }
    });
  }, [figureRedraws, figureHandOff]);
  // A document that is renamed while it is open goes on under its new path.
  const redrawFilePathRef = useRef(filePath);
  redrawFilePathRef.current = filePath;
  const openAiSettingsRef = useRef(onOpenAiSettings), openConnectionSettingsRef = useRef(onOpenConnectionSettings);
  openAiSettingsRef.current = onOpenAiSettings;
  openConnectionSettingsRef.current = onOpenConnectionSettings;
  const figureHandOffApi = useMemo<FigureHandOffApi | null>(() => {
    const copy = window.chalkLee?.copyFigureInstruction;
    return copy ? {
      copy: handOff => copy(redrawFilePathRef.current, handOff.figures, handOff.said),
      ...(onOpenConnectionSettings ? { setUp: () => openConnectionSettingsRef.current?.() } : {}),
      ...(onOpenAiSettings ? { addModel: () => { setFigureHandOff(null); openAiSettingsRef.current?.(); } } : {})
    } : null;
  }, [Boolean(onOpenAiSettings), Boolean(onOpenConnectionSettings)]);
  const redrawActiveRef = useRef(active);
  redrawActiveRef.current = active;
  useEffect(() => {
    // A paper set out for printing or export has no bridge to the app, and nothing to redraw with.
    const bridge: Partial<typeof window.chalkLee> = window.chalkLee ?? {};
    const { redrawFigure, cancelFigureRedraw, readFigureSteps, figuresWithSteps, addFigureStep } = bridge;
    if (!editor || !redrawFigure || !cancelFigureRedraw || !readFigureSteps || !figuresWithSteps || !addFigureStep) return;
    const redraws = new FigureRedraws(editor, {
      redraw: redrawFigure, cancel: cancelFigureRedraw,
      readSteps: imageId => readFigureSteps(redrawFilePathRef.current, archiveRef.current.document.id, imageId),
      recorded: () => figuresWithSteps(archiveRef.current.document.id),
      addStep: (imageId, step) => addFigureStep(redrawFilePathRef.current, archiveRef.current.document.id, imageId, step)
    }, figurePictures, imageDisplayUrls.getAsset, setEditorNotice, {
      paper: () => redrawFilePathRef.current,
      handOff: handOff => { setEditorNotice(null); setFigureHandOff(handOff); },
      // A picture the teacher has left behind, in another tab or out of view, is not looked at when its drawing comes.
      seen: imageId => redrawActiveRef.current && figureInSight(editor.view.dom, imageId, scrollerRef.current)
    });
    setFigureRedraws(redraws);
    void redraws.restore();
    // Closed, or opened again from its file, the document goes on drawing what the teacher asked for; the originals made
    // for that are let go of once it is done.
    return () => {
      redrawsBehindRef.current = true;
      redraws.detach(() => { redrawsBehindRef.current = false; imageDisplayUrls.clear(); });
      setFigureRedraws(null);
    };
  }, [editor, imageDisplayUrls]);

  // The tab tells which documents have pictures being redrawn or drawings to check, wherever the teacher is.
  const figureActivityRef = useRef(onFigureActivity);
  figureActivityRef.current = onFigureActivity;
  useEffect(() => {
    if (!editor || !figureRedraws) return;
    // Told at once, so a tab opened again does not keep what it had before.
    let last: FigureActivity = { running: -1, pending: -1 }, timer = 0;
    const report = () => {
      const now = figureRedraws.activity();
      if (now.running === last.running && now.pending === last.pending) return;
      last = now;
      figureActivityRef.current?.(now);
    };
    const later = () => { if (!timer) timer = window.setTimeout(() => { timer = 0; report(); }, 200); };
    // Undoing in the document can take a drawing off the page, to wait again.
    const follow = ({ transaction }: { transaction: Transaction }) => { if (transaction.docChanged) later(); };
    // Told at once, so a paper that has just started redrawing is not taken for an idle one, as by a directory click.
    const off = figureRedraws.subscribe(report);
    editor.on("transaction", follow);
    report();
    return () => {
      off(); editor.off("transaction", follow); window.clearTimeout(timer);
      // Put to sleep, the document still has what waits; what ran is stopped.
      if (last.running > 0) figureActivityRef.current?.({ running: 0, pending: last.pending });
    };
  }, [editor, figureRedraws]);

  useEffect(() => {
    if (!editor || !assistantBinding) return;
    const ask = (event: Event) => {
      const detail = (event as CustomEvent<ChalkLeeRegionAssistantDetail>).detail;
      if (!detail?.questionId) return;
      const label = findChalkLeeQuestionContext(editor.state.doc, detail.questionId)?.label ?? null;
      assistantBinding({ id: detail.questionId, label }, detail.part);
    };
    const dom = editor.view.dom;
    dom.addEventListener(CHALKLEE_REGION_ASSISTANT_EVENT, ask);
    return () => dom.removeEventListener(CHALKLEE_REGION_ASSISTANT_EVENT, ask);
  }, [editor, assistantBinding]);

  useEffect(() => registerWorkspaceEditor(filePath, async (saveChanges, closing) => {
    if (fileOperationPausedRef.current) throw new Error("文档正在进行其他操作，请稍后重试。");
    fileOperationPausedRef.current = true;
    if (!closing) setFileOperationPaused(true);
    const pane = editor?.view.dom.closest<HTMLElement>(".cached-document-viewer");
    const properties = active ? inspectorHostRef.current : null;
    const wasInert = pane?.inert ?? false;
    const propertiesWereInert = properties?.inert ?? false;
    const wasEditable = editor?.isEditable ?? false;
    if (!closing && pane) pane.inert = true;
    if (!closing && properties) properties.inert = true;
    // Closing has already blocked window input. Avoid updating every
    // node view just to make a soon-to-be-destroyed editor read-only.
    if (!closing) editor?.setEditable(false, false);
    const release = () => {
      if (!closing && pane) pane.inert = wasInert;
      if (!closing && properties) properties.inert = propertiesWereInert;
      if (!closing && editor && !editor.isDestroyed) editor.setEditable(wasEditable, false);
      fileOperationPausedRef.current = false;
      if (!closing) setFileOperationPaused(false);
    };
    try {
      await saveCompletionRef.current?.promise;
      if (saveChanges) await save("workspace");
      return release;
    } catch (error) { release(); throw error; }
  }, () => (isSample ? sampleChangedRef.current : dirtyRef.current) || savingRef.current), [active, editor, filePath, save, isSample]);

  const agentRunRef = useRef<ChalkLeeAgentRun | null>(null);
  useEffect(() => {
    if (!editor) return;
    const onTransaction = ({ transaction }: { transaction: Transaction }) => { if (chalkLeeEndsAgentRun(transaction)) agentRunRef.current = null; };
    editor.on("transaction", onTransaction);
    return () => { editor.off("transaction", onTransaction); };
  }, [editor]);
  useEffect(() => {
    if (!editor || !window.chalkLee) return;
    const editorId = agentConnection?.id ?? crypto.randomUUID();
    let disposed = false;
    const cancelledLocks = new Set<string>();
    let lock: { id: string; release(): void; timer: ReturnType<typeof setTimeout> } | null = null;
    const release = () => { if (lock) { clearTimeout(lock.timer); lock.release(); lock = null; } };
    const snapshot = (includeResources = false): AgentEditorSnapshot => {
      const content = sanitizeChalkLeeEditorJson(editor.getJSON()) as ChalkLeeRootNode;
      return { document: { ...archiveRef.current.document, metadata: { ...archiveRef.current.document.metadata, title: chalkLeeTitleFromContent(content, archiveRef.current.document.metadata.title) }, content },
        modifiedAt: modifiedAtRef.current, dirty: dirtyRef.current,
        ...(includeResources ? { assets: archiveRef.current.manifest.assets.map(asset => ({ id: asset.id, path: asset.path, mediaType: asset.mediaType, dataBase64: base64(archiveRef.current.assets[asset.id]) })) } : {}) };
    };
    const handle = async (request: AgentEditorRequest) => {
      if (request.editorId !== editorId) return;
      try {
        if (request.action === "read") await saveCompletionRef.current?.promise;
        if (request.action === "prepare") {
          if (lock || !request.lockId) throw new Error("文档正在进行其他操作，请稍后重试。");
          const resume = await prepareWorkspaceEditors(filePath, false);
          if (disposed || cancelledLocks.has(request.lockId)) { resume(); throw new Error("编辑事务已取消。"); }
          lock = { id: request.lockId, release: resume, timer: setTimeout(release, 45_000) };
          inspectorHostRef.current?.closest(".workspace-inspector")?.querySelector<HTMLInputElement>("[data-chalklee-page-draft]:focus, [data-chalklee-tags-draft]:focus")?.blur();
          flushChalkLeePendingEditorDrafts(editor);
        } else if (request.action !== "read") {
          if (request.action === "release" && !lock) {
            if (request.lockId) cancelledLocks.add(request.lockId);
            await window.chalkLee.reportAgentEditorReply({ editorId, requestId: request.requestId }); return;
          }
          if (!lock || lock.id !== request.lockId) throw new Error("编辑事务已失效，请重新读取题目。");
          clearTimeout(lock.timer); lock.timer = setTimeout(release, 45_000);
          if (request.action === "save") await save("workspace");
          if (request.action === "commit") {
            if (!request.document || !request.saved || !request.questionIds) throw new Error("题目修改结果无效。");
            const nextDocument = request.document;
            // New pictures join the paper's resources, which keep the old ones that undo may bring back.
            const added = (request.assets ?? []).filter(asset => !archiveRef.current.assets[asset.id]).map(asset => ({ ...asset, data: Uint8Array.from(atob(asset.dataBase64), char => char.charCodeAt(0)) }));
            const prepareNodes = (nodes: JSONContent[]) => prepareInsertedEditorContent(nodes, nextDocument).map(node => projectChalkLeeGroupSolutions(node));
            // Every step of one ChalkLee AI run undoes as one, unless the paper changed in between.
            const join = Boolean(request.historyGroup && agentRunRef.current?.group === request.historyGroup);
            const transaction = request.mutation === "appearance" ? chalkLeeAgentAppearanceTransaction(editor.state, nextDocument, join)
              : request.mutation === "content" ? chalkLeeAgentContentTransaction(editor.state, nextDocument, prepareNodes, join)
              : request.mutation === "document" ? chalkLeeAgentDocumentTransaction(editor.state, nextDocument, prepareNodes, join)
              : chalkLeeAgentQuestionTransaction(editor.state, nextDocument, request.questionIds, prepareNodes, join);
            const run = request.historyGroup ? chalkLeeAgentRunStep(transaction, request.historyGroup, agentRunRef.current) : null;
            if (added.length) archiveRef.current = {
              ...archiveRef.current,
              manifest: { ...archiveRef.current.manifest, assets: [...archiveRef.current.manifest.assets, ...added.map(asset => ({ id: asset.id, path: asset.path, mediaType: asset.mediaType, byteLength: asset.data.byteLength, sha256: "pending-save" }))] },
              assets: { ...archiveRef.current.assets, ...Object.fromEntries(added.map(asset => [asset.id, asset.data])) }
            };
            // Retain the metadata/resources needed by undo, exactly as normal saves do.
            editor.view.dispatch(transaction);
            if (run) agentRunRef.current = run;
            else editor.view.dispatch(closeHistory(editor.state.tr));
            archiveRef.current = { ...archiveRef.current, document: nextDocument };
            if (isSample) {
              trackSampleLook(editor);
              setEditorNotice(request.notice ?? "已更新模板样式，满意后点保存，可撤销");
            } else {
              modifiedAtRef.current = request.saved.modifiedAt;
              savedRevisionRef.current = editRevisionRef.current;
              dirtyRef.current = false;
              setDirty(false); setSaveFailed(false); setSaveMessage("已保存");
              onSaved(request.saved, true, nextDocument); onDirtyChange(false);
              setEditorNotice(request.notice ?? (request.mutation === "appearance" ? "已更新文档排版，可撤销恢复" : request.mutation === "content" || request.mutation === "document" ? "已更新文档内容，可撤销恢复" : `已更新 ${request.questionIds.length} 道题，可撤销恢复`));
            }
          }
          if (request.action === "release") release();
        }
        await window.chalkLee.reportAgentEditorReply({ editorId, requestId: request.requestId, ...(request.action === "read" || request.action === "prepare" || request.action === "save" ? { snapshot: snapshot(request.includeResources) } : {}) });
      } catch (error) {
        if (request.action === "prepare") release();
        await window.chalkLee.reportAgentEditorReply({ editorId, requestId: request.requestId, error: errorMessage(error) }).catch(() => undefined);
      }
    };
    if (agentConnection) {
      const detach = agentConnection.attach(handle);
      return () => { disposed = true; detach(); release(); };
    }
    const remove = window.chalkLee.onAgentEditorRequest(request => { void handle(request); });
    const register = () => { if (!disposed) void window.chalkLee.registerAgentEditor(editorId, filePath).catch(() => undefined); };
    register();
    const heartbeat = setInterval(register, 5_000);
    const stop = () => {
      if (disposed) return;
      disposed = true; clearInterval(heartbeat); remove(); release(); void window.chalkLee.unregisterAgentEditor(editorId).catch(() => undefined);
    };
    window.addEventListener("pagehide", stop);
    return () => { window.removeEventListener("pagehide", stop); stop(); };
  }, [agentConnection, editor, filePath, onDirtyChange, onSaved, save]);

  useEffect(() => {
    if (!autoSaveEnabled || !dirty || saving || saveFailed || pendingEditorDraftCount || fileOperationPaused) return;
    let timer: number;
    const run = () => {
      const remaining = CHALKLEE_AUTO_SAVE_DELAY_MS - (performance.now() - lastEditAtRef.current);
      if (remaining > 0) timer = window.setTimeout(run, remaining);
      else void save("auto");
    };
    timer = window.setTimeout(run, CHALKLEE_AUTO_SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [autoSaveEnabled, contentRevision, dirty, save, saveFailed, saving, pendingEditorDraftCount, fileOperationPaused]);

  useEffect(() => {
    if (!active || !editor) return;
    const openFind = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLocaleLowerCase() !== "f") return;
      event.preventDefault();
      const { from, to } = editor.state.selection;
      const selected = editor.state.doc.textBetween(from, to, "\n");
      setFindRequest(current => ({ id: (current?.id ?? 0) + 1, text: selected && selected.length <= 80 && !selected.includes("\n") ? selected : "" }));
    };
    window.addEventListener("keydown", openFind);
    return () => window.removeEventListener("keydown", openFind);
  }, [active, editor]);

  useEffect(() => {
    if (!active) return;
    const handleSave = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLocaleLowerCase() !== "s") return;
      event.preventDefault();
      void save("manual");
    };
    window.addEventListener("keydown", handleSave);
    return () => window.removeEventListener("keydown", handleSave);
  }, [active, save]);

  useEffect(() => {
    if (!saveMenuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!saveMenuRef.current?.contains(event.target as Node)) setSaveMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSaveMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [saveMenuOpen]);

  useEffect(() => {
    if (!insertMenuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!insertMenuRef.current?.contains(event.target as Node)) setInsertMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setInsertMenuOpen(false);
        editor?.view.focus();
      }
    };
    // Typing on while the menu is open puts it away.
    const closeOnTyping = () => setInsertMenuOpen(false);
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    window.addEventListener("keydown", closeOnEscape);
    editor?.on("update", closeOnTyping);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      window.removeEventListener("keydown", closeOnEscape);
      editor?.off("update", closeOnTyping);
    };
  }, [editor, insertMenuOpen]);

  useEffect(() => {
    if (!formatMenuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!formatMenuRef.current?.contains(event.target as Node)) setFormatMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFormatMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [formatMenuOpen]);

  useEffect(() => {
    if (!textColorMenuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!textColorMenuRef.current?.contains(event.target as Node)) setTextColorMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTextColorMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [textColorMenuOpen]);

  useEffect(() => {
    if (!highlightColorMenuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!highlightColorMenuRef.current?.contains(event.target as Node)) setHighlightColorMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHighlightColorMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [highlightColorMenuOpen]);

  useEffect(() => {
    if (!indentMenuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!indentMenuRef.current?.contains(event.target as Node)) setIndentMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIndentMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [indentMenuOpen]);

  useEffect(() => {
    if (!alignmentMenuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!alignmentMenuRef.current?.contains(event.target as Node)) setAlignmentMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAlignmentMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [alignmentMenuOpen]);

  useEffect(() => {
    if (toolbarOverflowHidden.length === 0) setOverflowMenuOpen(false);
  }, [toolbarOverflowHidden]);

  useEffect(() => {
    setFormatMenuOpen(false);
    setIndentMenuOpen(false);
    setAlignmentMenuOpen(false);
  }, [toolbarCollapseLevel]);

  useLayoutEffect(() => {
    if (!overflowMenuOpen || !overflowHost || !overflowFocusRef.current) return;
    focusChalkLeeOverflowControl(overflowHost, overflowFocusRef.current === "last");
    overflowFocusRef.current = null;
  }, [overflowMenuOpen, overflowHost, toolbarOverflowHidden]);

  useEffect(() => {
    if (!overflowMenuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!toolbarRef.current?.contains(event.target as Node)) setOverflowMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Escape dismisses an open child menu first, then the extra tool rows.
      if (toolbarRef.current?.querySelector('[aria-expanded="true"]:not(.chalklee-toolbar-overflow-trigger)')) return;
      setOverflowMenuOpen(false);
      toolbarRef.current?.querySelector<HTMLButtonElement>(".chalklee-toolbar-overflow-trigger")?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [overflowMenuOpen]);

  const insertQuestionTemplate = useCallback((template: ChalkLeeQuestionTemplate, lineTarget?: ChalkLeeLineInsertTarget) => {
    if (!editor) return;
    const [content] = prepareInsertedEditorContent(
      [createQuestionTemplate(template)],
      archiveRef.current.document
    );
    if (content && insertQuestionContent(editor, content, "question-placeholder", lineTarget)) {
      setEditorNotice(`已插入${questionTemplateLabel(template)}；光标已进入题干，可直接输入`);
    }
    setInsertMenuOpen(false);
  }, [editor]);

  const insertQuestionGroup = useCallback((lineTarget?: ChalkLeeLineInsertTarget) => {
    if (!editor) return;
    const [content] = prepareInsertedEditorContent(
      [createQuestionGroupTemplate()],
      archiveRef.current.document
    );
    if (content && insertQuestionContent(editor, content, "question-placeholder", lineTarget)) {
      setEditorNotice("已插入题组；共用材料已选中，可直接输入");
    }
    setInsertMenuOpen(false);
  }, [editor]);

  /** A new table is ready for typing: the caret waits in its first cell. */
  const insertTable = useCallback((rows: number, columns: number, lineTarget?: ChalkLeeLineInsertTarget) => {
    if (!editor) return;
    const { inserted, notice } = insertTableAtCaret(editor, rows, columns, lineTarget);
    if (notice) setEditorNotice(notice);
    setInsertMenuOpen(false);
    if (!inserted) return;
    // After the menu closes and hands focus back, typing goes into the first cell.
    window.requestAnimationFrame(() => { if (!editor.isDestroyed) editor.view.focus(); });
  }, [editor]);

  /** Adds image bytes to the paper's assets and returns the new asset id. */
  const addImageAsset = useCallback((image: ChalkLeeImageData) => {
    const assetId = `asset_${crypto.randomUUID()}`;
    archiveRef.current = {
      ...archiveRef.current,
      manifest: {
        ...archiveRef.current.manifest,
        assets: [...archiveRef.current.manifest.assets, {
          id: assetId,
          path: `assets/${assetId}.${chalkLeeImageExtension(image.mediaType)}`,
          mediaType: image.mediaType,
          byteLength: image.data.byteLength,
          sha256: "pending-save"
        }]
      },
      assets: { ...archiveRef.current.assets, [assetId]: image.data }
    };
    return assetId;
  }, []);

  const insertImageData = useCallback((image: ChalkLeeImageData, bookmark: ReturnType<typeof captureEditorBlockInsertionBookmark>, lineTarget?: ChalkLeeLineInsertTarget) => {
    if (!editor) return false;
    const resolution = resolveEditorBlockInsertionBookmark(editor, bookmark, revisionRef.current);
    const resolvedLine = lineTarget ? resolveChalkLeeLineInsertTarget(editor.state.doc, lineTarget) : null;
    if (!resolution.ok || (lineTarget && !resolvedLine)) {
      setEditorNotice("图片未插入：原光标位置已失效，请重新选择位置后再试");
      return false;
    }
    const assetId = addImageAsset(image);
    insertContentsAt(editor, resolvedLine?.paragraphFrom ?? resolution.destination.position, [newFigure(assetId, image)], 0, "node", resolvedLine?.paragraphTo);
    setEditorNotice(resolvedLine ? "已在当前行插入图片，并已选中" : `已在${blockInsertionLocationLabel(resolution.destination)}插入图片，并已选中`);
    return true;
  }, [addImageAsset, editor]);

  /** A new picture in an existing figure keeps its size (unless `image.widthPt` says otherwise), layout and caption. */
  const replaceImageData = useCallback((nodeId: string, image: ChalkLeeImageData, notice = "已替换图片，大小和排版保持不变，可撤销") => {
    if (!editor || !figurePosition(editor.state.doc, nodeId)) return;
    replaceFigureAsset(editor, nodeId, addImageAsset(image), image.widthPt);
    setEditorNotice(notice);
  }, [addImageAsset, editor]);

  /** Cuts the kept part out of the figure's picture; it stays at the same scale on the page. */
  const cropImage = useCallback(async (nodeId: string, rect: ChalkLeeCropRect) => {
    if (!editor) return;
    let figure: ProseMirrorNode | null = null;
    editor.state.doc.descendants(node => {
      if (figure) return false;
      if ((node.type.name === "image" || node.type.name === "imageInline") && node.attrs.id === nodeId) figure = node;
    });
    const node = figure as ProseMirrorNode | null;
    const assetId = node ? String(node.attrs.assetId ?? "") : "";
    const bytes = archiveRef.current.assets[assetId];
    const descriptor = archiveRef.current.manifest.assets.find(asset => asset.id === assetId);
    if (!node || !bytes || !descriptor) { setEditorNotice("图片裁剪失败：找不到原图"); return; }
    try {
      replaceImageData(nodeId, await croppedFigure(node, bytes, descriptor.mediaType, rect), "已裁剪图片，可撤销");
    } catch (error) {
      setEditorNotice(`图片裁剪失败：${errorMessage(error)}`);
    }
  }, [editor, replaceImageData]);

  const insertImage = useCallback(async (lineTarget?: ChalkLeeLineInsertTarget) => {
    if (!editor || insertingImage) return;
    const bookmark = captureEditorBlockInsertionBookmark(editor, revisionRef.current);
    setInsertMenuOpen(false);
    setInsertingImage(true);
    try {
      const result = await window.chalkLee.chooseChalkLeeImage();
      if (result.canceled) return;
      insertImageData({ fileName: result.fileName, mediaType: result.mediaType, data: new Uint8Array(result.data) }, bookmark, lineTarget);
      setInsertMenuOpen(false);
    } catch (error) {
      setEditorNotice(`图片插入失败：${errorMessage(error)}`);
    } finally {
      setInsertingImage(false);
    }
  }, [editor, insertImageData, insertingImage]);

  /** Pasted or dropped pictures: a selected figure takes the first one; otherwise they go in at the caret, small inside options. */
  const insertImageFiles = useCallback(async (files: File[]) => {
    if (!editor) return;
    const { selection } = editor.state;
    const replacing = selection instanceof NodeSelection && ["image", "imageInline"].includes(selection.node.type.name) ? String(selection.node.attrs.id) : null;
    const inOption = Array.from({ length: selection.$from.depth + 1 }, (_, depth) => selection.$from.node(depth).type.name).includes("option");
    try {
      const images = await Promise.all(files.map(file => readChalkLeeImageFile(file, inOption ? 100 : 300)));
      if (replacing) { replaceImageData(replacing, images[0]); return; }
      // Each picture goes after the one before it, which is left selected.
      for (const image of images) if (!insertImageData(image, captureEditorBlockInsertionBookmark(editor, revisionRef.current))) return;
    } catch (error) {
      setEditorNotice(`图片插入失败：${errorMessage(error)}`);
    }
  }, [editor, insertImageData, replaceImageData]);
  imageFilesRef.current = files => { void insertImageFiles(files); };

  useEffect(() => {
    if (!editor) return;
    const dom = editor.view.dom;
    const replace = (event: Event) => {
      const nodeId = (event as CustomEvent<{ nodeId: string }>).detail.nodeId;
      void window.chalkLee.chooseChalkLeeImage().then(result => {
        if (!result.canceled) replaceImageData(nodeId, { fileName: result.fileName, mediaType: result.mediaType, data: new Uint8Array(result.data) });
      }).catch(error => setEditorNotice(`图片替换失败：${errorMessage(error)}`));
    };
    const crop = (event: Event) => {
      const { nodeId, rect } = (event as CustomEvent<{ nodeId: string; rect: ChalkLeeCropRect }>).detail;
      void cropImage(nodeId, rect);
    };
    dom.addEventListener(CHALKLEE_REPLACE_IMAGE_EVENT, replace);
    dom.addEventListener(CHALKLEE_CROP_IMAGE_EVENT, crop);
    return () => {
      dom.removeEventListener(CHALKLEE_REPLACE_IMAGE_EVENT, replace);
      dom.removeEventListener(CHALKLEE_CROP_IMAGE_EVENT, crop);
    };
  }, [cropImage, editor, replaceImageData]);

  const exportPdf = useCallback(async (options: DocumentOutputOptions) => {
    if (!editor || exportingPdf || exportingDocx || printing) return;
    setExportingPdf(true);
    setEditorNotice("正在生成 PDF…");
    try {
      flushChalkLeePendingEditorDrafts(editor);
      const { title, data } = await chalkLeeOutputArchive(editor, archiveRef.current, filePath);
      const result = await window.chalkLee.exportChalkLeePdf({
        sourcePath: filePath,
        suggestedName: `${title}.pdf`,
        page: archiveRef.current.document.appearance.page,
        view: options,
        data
      });
      setEditorNotice(result.canceled ? "已取消 PDF 导出" : `PDF 已导出：${fileNameFromPath(result.filePath)}${result.studentPath ? `、${fileNameFromPath(result.studentPath)}` : ""}`);
    } catch (error) {
      setEditorNotice(`PDF 导出失败：${errorMessage(error)}`);
    } finally {
      setExportingPdf(false);
    }
  }, [editor, exportingPdf, exportingDocx, printing, filePath]);

  const exportDocx = useCallback(async (options: DocumentOutputOptions) => {
    if (!editor || exportingDocx || exportingPdf || printing) return;
    setExportingDocx(true);
    setEditorNotice("正在生成 Word 文档…");
    try {
      await saveCompletionRef.current?.promise;
      flushChalkLeePendingEditorDrafts(editor);
      const { title, data } = await chalkLeeOutputArchive(editor, { ...archiveRef.current, document: chalkLeeWordDocument(archiveRef.current.document) }, filePath);
      const result = await window.chalkLee.exportChalkLeeDocx({ sourcePath: filePath, suggestedName: `${title}.docx`,
        data, ...options, answers: options.answers !== false, analysis: options.analysis !== false });
      setEditorNotice(result.canceled ? "已取消 Word 导出" : `Word 已导出：${fileNameFromPath(result.filePath)}${result.studentPath ? `、${fileNameFromPath(result.studentPath)}` : ""}`);
    } catch (error) { setEditorNotice(`Word 导出失败：${errorMessage(error)}`); }
    finally { setExportingDocx(false); }
  }, [editor, exportingDocx, exportingPdf, printing, filePath]);

  const exportMarkdown = useCallback(async (options: DocumentOutputOptions) => {
    if (!editor || exportingMd || exportingDocx || exportingPdf || printing) return;
    setExportingMd(true);
    setEditorNotice("正在生成 Markdown…");
    try {
      await saveCompletionRef.current?.promise;
      flushChalkLeePendingEditorDrafts(editor);
      const { title, data } = await chalkLeeOutputArchive(editor, archiveRef.current, filePath);
      const result = await window.chalkLee.exportChalkLeeMd({ sourcePath: filePath, suggestedName: `${title}.md`, data, ...options });
      setEditorNotice(result.canceled ? "已取消 Markdown 导出" : `Markdown 已导出：${fileNameFromPath(result.filePath)}`);
    } catch (error) { setEditorNotice(`Markdown 导出失败：${errorMessage(error)}`); }
    finally { setExportingMd(false); }
  }, [editor, exportingMd, exportingDocx, exportingPdf, printing, filePath]);

  const waitForPrintLayout = useCallback(async () => {
    if (editor && paperViewport(editor)) {
      paperViewport(editor)?.expand();
      paginationReadyRef.current = false;
      paginationSchedulerRef.current?.schedule();
    }
    lookForMathNowRef.current?.();
    if (editor) { flushChalkLeeTransientRooms(editor); flushChalkLeeSolutionsAppendix(editor); }
    await nextPaint();
    const paper = paperRef.current;
    if (!paper) throw new Error("预览卷面未生成。");
    const images = Array.from(paper.querySelectorAll<HTMLImageElement>(PRINT_IMAGE_SELECTOR));
    const assetsLoaded = document.fonts.status === "loaded" && images.every(image => image.complete);
    await Promise.all([document.fonts.ready, waitForPageBackground(), decodeChalkLeePrintImages(images)]);
    const pagination = paginationSchedulerRef.current;
    // Reuse the live paper only after the current editor revision has been paginated.
    const canReuse = assetsLoaded && paginationReadyRef.current && pagination
      && paginatedDocRef.current === editor?.state.doc
      && paginationReadyRevisionRef.current === revisionRef.current
      && !pagination.pending() && !zoomScheduler.pending()
      && !paper.querySelector(".chalklee-image-node:is(.is-resizing, .is-drag-source)");
    if (!canReuse) {
      paginationReadyRef.current = false;
      pagination?.schedule();
    }
    // A resize or an image moved into its new slot can request another pass.
    // Wait for two quiet checks, within the preview's maximum settling time.
    const deadline = performance.now() + 2200;
    let quietChecks = 0;
    do {
      await nextPaint();
      const sheets = paperSheetsRef.current?.querySelectorAll(":scope > .chalklee-paper-sheet").length;
      const ready = paginationReadyRef.current && document.fonts.status === "loaded"
        && !paginationSchedulerRef.current?.pending() && !zoomScheduler.pending() && sheets === pageMetricsRef.current.pageCount;
      quietChecks = ready ? quietChecks + 1 : 0;
      if (quietChecks === 2) return paper;
    } while (performance.now() < deadline);
    if (!paginationReadyRef.current) throw new Error("预览卷面未生成。");
    return paper;
  }, [editor, waitForPageBackground, zoomScheduler]);

  const printDocument = useCallback(async (options: DocumentOutputOptions) => {
    const paper = paperRef.current;
    if (!editor || !paper || printing || exportingPdf || exportingDocx) return;
    setPrinting(true);
    flushChalkLeePendingEditorDrafts(editor);
    // The room the paper gives is on the sheets printed, once it is in.
    const roomsMoved = [flushChalkLeeTransientRooms(editor), flushChalkLeeSolutionsAppendix(editor)].some(Boolean);
    const currentDocument = { ...archiveRef.current.document, content: sanitizeChalkLeeEditorJson(editor.getJSON()) as ChalkLeeRootNode };
    let printRoot: HTMLElement | undefined;
    const previousTitle = document.title;
    const printTitle = chalkLeeTitleFromContent(
      currentDocument.content,
      currentDocument.metadata.title || fileNameWithoutExtension(filePath)
    );
    try {
      if (paperViewport(editor) || roomsMoved || paginatedDocRef.current !== editor.state.doc || chalkLeeColumnLayout(currentDocument.appearance.page).count > 1) {
        await waitForPrintLayout();
      } else {
        // The pages on screen are the ones printed, so edits still waiting for a pause are paginated first.
        if (paginationSchedulerRef.current?.pending()) paginationSchedulerRef.current.schedule();
        await Promise.all([document.fonts.ready, waitForPageBackground()]);
        await nextPaint();
      }
      const sheetCount = paper.querySelectorAll(".chalklee-paper-sheets > .chalklee-paper-sheet").length;
      const pages = sheetCount > 0 ? normalizeOutputPages(options.pages, sheetCount) : undefined;
      const effectiveOptions = pages ? { ...options, pages } : { ...options, pages: undefined };
      // The sheets on screen are the pages printed, the room the paper gives included.
      const paginated = createChalkLeePaginatedPrintRoot(paper, currentDocument.appearance.page, effectiveOptions, { trimColumnFlow: true });
      printRoot = paginated ?? createChalkLeePrintRoot(paper, currentDocument.appearance.page, effectiveOptions, currentDocument);
      const images = paginated && !paper.querySelector(PRINT_IMAGE_SELECTOR)
        ? []
        : Array.from(printRoot.querySelectorAll<HTMLImageElement>(PRINT_IMAGE_SELECTOR));
      if (!paginated || images.some(image => image.loading === "lazy" || image.srcset || image.parentElement?.tagName === "PICTURE")) {
        document.body.append(printRoot);
      }
      await decodeChalkLeePrintImages(images);
      // Keep paginated copies with eager, fixed-source images off the screen until printing.
      if (printRoot.isConnected) await nextPaint();
      else document.body.append(printRoot);
      document.title = printTitle;
      document.documentElement.classList.add("chalklee-pdf-export");
      window.print();
      setEditorNotice("已打开打印窗口");
    } catch (error) {
      setEditorNotice(`打印失败：${errorMessage(error)}`);
    } finally {
      printRoot?.remove();
      document.documentElement.classList.remove("chalklee-pdf-export");
      document.title = previousTitle;
      setPrinting(false);
    }
  }, [editor, filePath, printing, exportingPdf, exportingDocx, waitForPageBackground, waitForPrintLayout]);

  useEffect(() => {
    if (!active) return;
    const handleExportShortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLocaleLowerCase() !== "p") return;
      event.preventDefault();
      if (!exportingPdf && !exportingDocx && !exportingMd && !printing) openOutputDialog(event.shiftKey ? "pdf" : "print");
    };
    window.addEventListener("keydown", handleExportShortcut);
    return () => window.removeEventListener("keydown", handleExportShortcut);
  }, [active, exportingPdf, exportingDocx, exportingMd, printing, openOutputDialog]);

  const applyRecognition = useCallback(() => {
    if (!editor || !recognitionSuggestion || recognitionSuggestion.revision !== revisionRef.current) {
      setRecognitionSuggestion(null);
      return;
    }
    const replacement = recognitionSuggestion.replacement
      .map((node) => editor.schema.nodeFromJSON(node));
    const selectedIndex = Math.max(0, replacement.findIndex((node) => node.type.name === "question" || node.type.name === "questionGroup"));
    const selectedAt = recognitionSuggestion.from + replacement.slice(0, selectedIndex).reduce((size, node) => size + node.nodeSize, 0);
    const transaction = closeHistory(editor.state.tr.replaceWith(recognitionSuggestion.from, recognitionSuggestion.to, replacement));
    makeChalkLeeSequentialNumbersAuto(transaction, { from: recognitionSuggestion.from, to: recognitionSuggestion.from + replacement.reduce((size, node) => size + node.nodeSize, 0) });
    setChalkLeeInsertedContentSelection(transaction, selectedAt, "question-caret");
    editor.view.dispatch(transaction.scrollIntoView());
    editor.view.dispatch(closeHistory(editor.state.tr));
    editor.view.focus();
    setEditorNotice(recognitionSuggestion.result.unrecognizedSegments.length
      ? `已转换 ${recognitionSuggestion.result.drafts.length} 道题，${recognitionSuggestion.result.unrecognizedSegments.length} 段保留为原文，请检查`
      : `已转换 ${recognitionSuggestion.result.drafts.length} 道结构化题`);
    setRecognitionSuggestion(null);
  }, [editor, recognitionSuggestion]);

  const executeInsertCommand = useCallback((commandId: ChalkLeeInsertCommandId, lineTarget?: ChalkLeeLineInsertTarget) => {
    if (!editor) return;
    setOverflowMenuOpen(false);
    switch (commandId) {
      case "question":
        insertQuestionTemplate("free-response", lineTarget);
        return;
      case "question-group":
        insertQuestionGroup(lineTarget);
        return;
      case "math":
        setInsertMenuOpen(false);
        requestChalkLeeMathEdit(editor, { kind: "insert-inline" });
        return;
      case "image":
        void insertImage(lineTarget);
        return;
      case "table":
        // The menu shows the size grid; inserting happens when a size is picked.
        setTableSizePicking(true);
        return;
      case "box": {
        setInsertMenuOpen(false);
        const transaction = chalkLeeInsertBoxTransaction(editor.state);
        if (!transaction) { setEditorNotice("盒子只能放在题目以外的正文中"); return; }
        editor.view.dispatch(closeHistory(transaction).scrollIntoView());
        editor.view.dispatch(closeHistory(editor.state.tr));
        editor.view.focus();
        return;
      }
      case "divider":
        insertTopLevelContent(editor, { type: "divider", attrs: { id: `node_${crypto.randomUUID()}` } }, "node", lineTarget);
        setEditorNotice(lineTarget ? "已在当前行插入分割线，并已选中" : "已在当前内容块后插入分割线，并已选中");
        setInsertMenuOpen(false);
        return;
      case "page-break":
        insertTopLevelContent(editor, { type: "pageBreak", attrs: { id: `node_${crypto.randomUUID()}` } }, "node", lineTarget);
        setEditorNotice(lineTarget ? "已在当前行插入分页符，并已选中" : "已在当前内容块后插入分页符，并已选中");
        setInsertMenuOpen(false);
        return;
      case "cover":
      case "toc":
      case "header":
      case "footer": {
        // Added in its standard look, or the one already there, selected and brought into view.
        setInsertMenuOpen(false);
        const element = commandId;
        const present = chalkLeePaperElements(editor.state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null);
        if (element === "toc" ? present.tableOfContents : present[element]) setPaperElement(element);
        else addPaperElement(element);
        window.requestAnimationFrame(() => {
          const scroller = scrollerRef.current;
          const selector = element === "cover" ? ".chalklee-cover" : element === "toc" ? ".chalklee-toc-page" : `.chalklee-running-line[data-place="${element}"]`;
          const target = paperRef.current?.querySelector<HTMLElement>(selector);
          if (!scroller || !target) return;
          const box = target.getBoundingClientRect();
          const view = scroller.getBoundingClientRect();
          // A footer comes into view at the bottom, everything else at the top.
          const offset = element === "footer" ? box.bottom - view.bottom + 14 : box.top - view.top - 14;
          scroller.scrollTo({ top: Math.max(0, scroller.scrollTop + offset), behavior: "smooth" });
        });
        return;
      }
    }
  }, [addPaperElement, editor, insertImage, insertQuestionGroup, insertQuestionTemplate]);

  const applyZoom = useCallback((value: number, point?: ZoomPoint, fixedAnchor?: ChalkLeeZoomAnchor | null) => {
    const nextZoom = clampZoom(value);
    if (nextZoom === zoomRef.current) return;
    const scroller = scrollerRef.current;
    const paper = paperRef.current;
    pendingZoomAnchorRef.current = fixedAnchor ?? (scroller && paper ? captureChalkLeeZoomAnchor(scroller, paper, point) : null);
    zoomRef.current = nextZoom;
    zoomScheduler.schedule();
  }, [zoomScheduler]);

  const fitPageToWidth = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller || scroller.clientWidth <= 0) return;
    const style = getComputedStyle(scroller);
    const nextZoom = clampZoom(fitWidthPercent(
      scroller.clientWidth,
      Number.parseFloat(style.paddingLeft) || 0,
      Number.parseFloat(style.paddingRight) || 0,
      pageSizePx(layoutDocument).width
    ));
    if (scroller.hasAttribute("data-layout-pending") && scroller.scrollTop === 0 && scroller.scrollLeft === 0) {
      // No visible position to preserve on the first fit.
      pendingZoomAnchorRef.current = null;
      zoomRef.current = nextZoom;
      setZoom(nextZoom);
    } else {
      applyZoom(nextZoom);
    }
    setFitReady(true);
  }, [applyZoom, layoutDocument]);

  useLayoutEffect(() => {
    if (layoutVisible || !paginationReady || (zoomMode === "fit-width" && !fitReady)) return;
    // Commit any queued zoom before the first visible paint.
    setZoom(zoomRef.current);
    setLayoutVisible(true);
  }, [fitReady, layoutVisible, paginationReady, zoomMode]);
  useEffect(() => {
    // Never keep the paper hidden, whatever delays layout.
    const timer = window.setTimeout(() => setLayoutVisible(true), 4000);
    return () => window.clearTimeout(timer);
  }, []);

  useLayoutEffect(() => {
    if (zoomMode === "fit-width") fitPageToWidth();
  }, [fitPageToWidth, zoomMode]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || zoomMode !== "fit-width") return;
    const observer = new ResizeObserver(fitPageToWidth);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [fitPageToWidth, zoomMode]);

  useEffect(() => {
    if (!active) return;
    const scroller = scrollerRef.current;
    const paper = paperRef.current;
    if (!scroller || !paper) return;
    let wheelRamp: { basePercent: number; cumulativeDelta: number; lastEventAt: number } | null = null;
    let wheelAnchor: ChalkLeeZoomAnchor | null = null;
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) {
        wheelRamp = null;
        wheelAnchor = null;
        return;
      }
      if (event.deltaY === 0) return;
      event.preventDefault();
      const pixelDelta = normalizeWheelDelta(event, scroller.clientHeight || 800);
      const point = paperCenteredZoomPoint(scroller, event.clientY);
      const now = performance.now();
      if (!wheelRamp || now - wheelRamp.lastEventAt > CHALKLEE_WHEEL_IDLE_MS) {
        wheelRamp = { basePercent: zoomRef.current, cumulativeDelta: 0, lastEventAt: now };
        wheelAnchor = captureChalkLeeZoomAnchor(scroller, paper, point);
      }
      wheelRamp.cumulativeDelta += pixelDelta;
      wheelRamp.lastEventAt = now;
      const unclamped = wheelZoomPercent(wheelRamp.basePercent, wheelRamp.cumulativeDelta);
      const target = clampZoom(unclamped);
      if (target !== unclamped) {
        wheelRamp.cumulativeDelta = -Math.log(target / wheelRamp.basePercent) / .001;
      }
      setZoomMode("manual");
      applyZoom(target, point, wheelAnchor);
    };
    scroller.addEventListener("wheel", handleWheel, { passive: false, capture: true });
    return () => scroller.removeEventListener("wheel", handleWheel, true);
  }, [active, applyZoom]);

  useEffect(() => {
    if (!layoutVisible) return;
    const scroller = scrollerRef.current;
    const paper = paperViewportRef.current;
    const scrollbarX = scrollbarXRef.current;
    const scrollbarY = scrollbarYRef.current;
    if (!scroller || !paper || !scrollbarX || !scrollbarY) return;
    const overlayScrollbars = attachOverlayScrollbars(scroller, paper, scrollbarX, scrollbarY);
    return () => overlayScrollbars.dispose();
  }, [layoutVisible]);

  const updateViewportPage = useCallback(() => {
    const scroller = scrollerRef.current;
    const paper = paperRef.current;
    // Before the paper is shown, only pagination needs to measure it. A
    // viewport read here can force layout at an intermediate zoom or page size.
    if (!scroller || !paper || scroller.hasAttribute("data-layout-pending")) return;
    const pageCount = pageMetricsRef.current.pageCount;
    let currentPage = 1;
    if (pageCount > 1) {
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) {
        currentPage = pageCount;
      } else {
        const sheets = paperSheetsRef.current?.getElementsByClassName("chalklee-paper-sheet");
        if (sheets && sheets.length > 1) {
          const { top, bottom } = scroller.getBoundingClientRect();
          const halfGap = DOCUMENT_PAGE_GAP_PX * chalkLeeElementScale(paper) / 2;
          currentPage = currentChalkLeeViewportPage(top, bottom, Math.min(pageCount, sheets.length),
            page => sheets[page - 1].getBoundingClientRect().top - halfGap);
        }
      }
    }
    pageMetricsRef.current = { currentPage, pageCount };
    setPageMetrics((current) => current.currentPage === currentPage && current.pageCount === pageCount
      ? current
      : { currentPage, pageCount });
  }, []);

  useEffect(() => {
    if (layoutVisible) updateViewportPage();
  }, [layoutVisible, updateViewportPage]);

  const reflowPagination = useCallback((onlyEdits: boolean, pending?: PendingPageLayout) => {
    const paper = paperRef.current;
    const content = paper?.querySelector<HTMLElement>(".chalklee-editor-content");
    if (!editor || !paper || !content || content.querySelector(".chalklee-image-node:is(.is-resizing, .is-drag-source)")) return;
    if (!content.getClientRects().length) return;
    const scale = chalkLeeElementScale(paper);
    const columns = chalkLeeColumnLayout(layoutDocument.appearance.page).count > 1;
    const ordinaryFlow = !columns && !designSource && !designRef.current?.css;
    if (paperViewport(editor)) {
      const layout = editor.state.doc.attrs.runtimeLayout;
      if (ordinaryFlow && !layout?.cover && !layout?.tableOfContents && !solutionsAtEnd) {
        if (paginateViewport(editor, layoutDocument, (pageCount, complete) => {
          if (editor.isDestroyed) return;
          setPartialPages(!complete);
          if (complete) paginatedDocRef.current = editor.state.doc;
          appliedPageCountRef.current = pageCount;
          paginationReadyRef.current = true;
          setPaginationReady(true);
          const currentPage = Math.min(pageCount, pageMetricsRef.current.currentPage);
          pageMetricsRef.current = { currentPage, pageCount };
          setPageMetrics(old => old.currentPage === currentPage && old.pageCount === pageCount ? old : { currentPage, pageCount });
        })) return;
      } else {
        paperViewport(editor)?.expand();
        return;
      }
    }
    const previous = paginatedDocRef.current;
    // Focus may have moved to the sidebar during the typing pause. A single
    // text line can still be checked against the geometry on the paper.
    if (onlyEdits && ordinaryFlow && (editor.isFocused || editor.state.selection.$from.depth === 1)
      && paginationReadyRef.current && previous && intactBlocksRef.current
      && intactBlockEditKeepsPagination(editor, content, scale, previous, intactBlocksRef.current)) {
      paginatedDocRef.current = editor.state.doc;
      return;
    }
    intactBlocksRef.current = undefined;
    const imagePair = content.querySelector(".chalklee-image-pair-row");
    const fitWithQuestion = onlyEdits && ordinaryFlow && editor.isFocused && paginationReadyRef.current
      && !imagePair && editor.state.doc.childCount >= 128;
    const formulasChanged = !fitWithQuestion && fitChalkLeeWideFormulas(content, scale);
    if (imagePair
      && measureWithoutChalkLeePageGaps(content, () => syncChalkLeeImagePairPagination(content, scale, pageContentHeightPx(layoutDocument)))) {
      requestAnimationFrame(() => paginationSchedulerRef.current?.schedule());
      return;
    }
    let pageCount: number;
    // Whether this pagination measured all of the layout and placed its page gaps.
    let measured = false;
    if (columns) {
      const sameDesign = designRef.current?.css === designSource;
      const customLayout = designStyles?.affectsLayout === true || !sameDesign;
      const previous = onlyEdits && !formulasChanged && sameDesign && designStyles?.measurementCss !== null && document.fonts?.status === "loaded"
        ? paginatedDocRef.current : undefined;
      const columns = reflowChalkLeeColumns(editor, content, layoutDocument, scale, {
        previous, customLayout, measurementCss: designStyles?.measurementCss ?? ""
      });
      pageCount = columns.pageCount;
      measured = !previous && !customLayout && !designSource;
    } else {
      // Measuring everything also keeps what each block measured, so that the first edit after opening the paper
      // or changing it from elsewhere measures only the blocks it changed.
      const flowMeasurement = !designSource && !designRef.current?.css
        ? editor.isFocused && onlyEdits && !formulasChanged ? "edit" : "full"
        : undefined;
      // Moving a page boundary can move hundreds of sheets. Let the browser
      // draw between computing the new breaks and placing them. A resize,
      // another edit or a new layout request invalidates the pending result.
      const reusable = pending && fitWithQuestion && pending.doc === editor.state.doc && pending.content === content
        && pending.scale === scale && pending.width === content.clientWidth;
      const pagination = reusable ? pending.pagination
        : measureChalkLeePagination(editor, content, layoutDocument, scale, flowMeasurement, fitWithQuestion);
      if (!pending && fitWithQuestion && pagination.pageCount >= 64 && pagination.pageCount !== appliedPageCountRef.current) {
        return { doc: editor.state.doc, content, width: content.clientWidth, scale, pagination };
      }
      if (settlePaginationRef.current([editor.state.doc, layoutDocument, paper.className, content.clientWidth, scale], chalkLeePageGapSignature(pagination.gaps))) {
        applyChalkLeeMeasuredGaps(editor, content, pagination.gaps);
        appliedPageCountRef.current = pagination.pageCount;
      }
      alignChalkLeePageGaps(paper, content, pageSizePx(layoutDocument).height, scale, ordinaryFlow && onlyEdits);
      pageCount = appliedPageCountRef.current;
      if (ordinaryFlow) {
        rememberChalkLeeDisplayedFlow(content);
        intactBlocksRef.current = rememberIntactBlocks(content, scale);
      }
      // After an edit too: the blocks it reused are those that kept their content and size.
      measured = true;
    }
    if (paginationReadyRevisionRef.current === revisionRef.current) paginatedDocRef.current = editor.state.doc;
    if ((editor.state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null)?.tableOfContents) {
      const paperTop = paper.getBoundingClientRect().top;
      const stride = (pageSizePx(layoutDocument).height + DOCUMENT_PAGE_GAP_PX) * scale;
      const pages: Record<string, number> = {};
      for (const heading of content.querySelectorAll<HTMLElement>(":scope > :is(h1, h2, h3, h4, h5, h6)[data-node-id]")) {
        pages[heading.dataset.nodeId!] = Math.max(0, Math.floor((heading.getBoundingClientRect().top - paperTop + 1) / stride));
      }
      setHeadingPages(current => JSON.stringify(current) === JSON.stringify(pages) ? current : pages);
    }
    const currentPage = Math.max(1, Math.min(pageCount, pageMetricsRef.current.currentPage));
    pageMetricsRef.current = { currentPage, pageCount };
    paginationReadyRef.current = true;
    setPaginationReady(true);
    setPartialPages(false);
    setPageMetrics((current) => current.currentPage === currentPage && current.pageCount === pageCount
      ? current
      : { currentPage, pageCount });
    // The chapter rail measures real geometry after a changed layout, not on
    // every text mutation whose page positions stayed the same.
    paper.dispatchEvent(new Event("chalklee:pagination-change"));
    return measured;
  }, [designSource, designStyles, editor, layoutDocument, solutionsAtEnd]);

  useLayoutEffect(() => {
    if (editor) suspendPaperPagination(editor, !active, () =>
      !pendingEditorDraftsRef.current.size && !fileOperationPausedRef.current && !savingRef.current &&
      !insertingImage && !printing && !exportingPdf && !exportingDocx && !exportingMd);
  }, [active, editor, insertingImage, printing, exportingPdf, exportingDocx, exportingMd]);

  useLayoutEffect(() => {
    if (contentRevision <= paginationReadyRevisionRef.current) return;
    paginationReadyRevisionRef.current = contentRevision;
    paginationSchedulerRef.current?.schedule("edit");
  }, [contentRevision]);

  useLayoutEffect(() => {
    paginationSchedulerRef.current?.schedule();
  }, [showAnalysis, showAnswers, showAnswerSpace, showNotes, showAiMarks, reflowPagination]);

  useLayoutEffect(() => {
    const anchor = pendingZoomAnchorRef.current;
    const scroller = scrollerRef.current;
    const paper = paperRef.current;
    if (anchor && scroller && paper) {
      // Another wheel frame can arrive before React commits this one.
      // Keep the anchor until we apply the last requested scale.
      if (zoom === zoomRef.current) pendingZoomAnchorRef.current = null;
      restoreChalkLeeZoomAnchor(scroller, paper, anchor);
    }
    paper?.dispatchEvent(new Event("chalklee:viewport-change"));
    updateViewportPage();
  }, [zoom, updateViewportPage]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    const paper = paperRef.current;
    if (!scroller || !paper) return;
    // Set by a pagination until the frame it ran in is drawn. The content resizes in that frame for the page gaps it
    // has just placed, which it measured already.
    let paginatedThisFrame = false;
    // The size each picture had when the pages were last measured. Loading changes a picture's height unless it was in already.
    const measuredImages = new WeakMap<HTMLImageElement, string>();
    const imageSize = (image: HTMLImageElement) => `${image.naturalWidth}x${image.naturalHeight}`;
    const imageLoaded = (event: Event) => {
      if (event.target instanceof HTMLImageElement && measuredImages.get(event.target) === imageSize(event.target)) return;
      pictureChanged();
    };
    // A picture placed, moved or loaded. Typing in a paragraph with pictures draws them again, and reflowing all of a
    // book for that on each key held typing up: an edit being drawn, or waiting for a pause, takes the picture in, as
    // its reflow measures again each block whose content or size changed.
    const pictureChanged = () => {
      if (reflowScheduler.waiting()) return;
      if (paginationReadyRevisionRef.current < revisionRef.current) schedule("edit");
      else scheduleFull();
    };
    // The first pages wait a little for the pictures and the fonts of formulas, which would move them again
    // as they come in. In a book each pagination takes about a second.
    let assetsSettled = paginationReadyRef.current, assetsTimer: number | undefined, disposed = false;
    const settleAssets = () => {
      if (assetsSettled || disposed) return;
      assetsSettled = true;
      window.clearTimeout(assetsTimer);
      schedule();
    };
    const viewportScheduler = createChalkLeeFrameTaskScheduler(
      window.requestAnimationFrame.bind(window),
      window.cancelAnimationFrame.bind(window),
      updateViewportPage
    );
    let onlyEdits = true;
    let pending: PendingPageLayout | undefined;
    const reflowScheduler = createChalkLeeReflowScheduler(
      window.requestAnimationFrame.bind(window),
      window.cancelAnimationFrame.bind(window),
      () => {
        // The next commit can supersede this request. Retain its reason so
        // a pending full reflow still runs once that revision is ready.
        const prepared = pending;
        pending = undefined;
        if (paginationReadyRevisionRef.current < revisionRef.current) return;
        if (!assetsSettled) {
          if (assetsTimer !== undefined) return;
          const content = paper.querySelector<HTMLElement>(".chalklee-editor-content");
          const loading = content && chalkLeeLayoutAssetsLoading(content);
          if (loading) {
            assetsTimer = window.setTimeout(settleAssets, LAYOUT_ASSETS_WAIT_MS);
            void loading.then(settleAssets);
            return;
          }
          assetsSettled = true;
        }
        const fromEdit = onlyEdits;
        onlyEdits = true;
        const measured = reflowPagination(fromEdit, prepared);
        if (typeof measured === "object") {
          pending = measured;
          reflowScheduler.schedule();
          return;
        }
        if (measured) {
          paginatedThisFrame = true;
          window.setTimeout(() => { paginatedThisFrame = false; });
          for (const image of paper.querySelectorAll<HTMLImageElement>(".chalklee-editor-content img")) {
            if (image.complete) measuredImages.set(image, imageSize(image));
          }
        }
        viewportScheduler.schedule();
      }
    );
    const schedule = (reason?: "edit") => {
      pending = undefined;
      onlyEdits &&= reason === "edit";
      if (reason === "edit") reflowScheduler.scheduleForEdit();
      else reflowScheduler.schedule();
    };
    const scheduleFull = () => schedule();
    paginationSchedulerRef.current = { schedule, pending: reflowScheduler.pending };
    const resizeObserver = new ResizeObserver(() => {
      // An observer reports its initial size even if nothing resized, and the
      // size the page gaps just gave the content: the pagination of this frame
      // already measured that box. Rects can't tell, divided by a scale taken
      // from whole pixels they are off by pixels in a book.
      if (paginatedThisFrame) {
        paginatedThisFrame = false;
        return;
      }
      // Typing a new line resizes the paper too. A reflow waiting for a pause takes it in: it measures again
      // every block whose size changed, whatever changed it.
      if (!reflowScheduler.waiting()) scheduleFull();
    });
    const viewportObserver = new ResizeObserver(viewportScheduler.schedule);
    viewportObserver.observe(scroller);
    // Observe unscaled content only: zoom and sidebars never change pagination.
    const content = paper.querySelector<HTMLElement>(".chalklee-editor-content");
    if (content) {
      resizeObserver.observe(content);
      content.addEventListener("chalklee:image-layout-ready", pictureChanged);
      content.addEventListener("chalklee:image-load", imageLoaded);
    }
    paper.addEventListener("chalklee:full-layout", scheduleFull);
    const columnFonts = document.fonts;
    columnFonts?.addEventListener("loadingdone", scheduleFull);
    const pane = scroller.closest<HTMLElement>(".chalklee-editor-pane");
    const syncScrolled = () => {
      if (!pane) return;
      const scrolled = scroller.scrollTop > 0;
      if (scrolled === pane.hasAttribute("data-scrolled")) return;
      if (scrolled) pane.setAttribute("data-scrolled", "true");
      else pane.removeAttribute("data-scrolled");
    };
    const handleScroll = () => {
      syncScrolled();
      viewportScheduler.schedule();
    };
    scroller.addEventListener("scroll", handleScroll, { passive: true });
    syncScrolled();
    scheduleFull();
    return () => {
      disposed = true;
      window.clearTimeout(assetsTimer);
      paginationSchedulerRef.current = null;
      intactBlocksRef.current = undefined;
      reflowScheduler.cancel();
      viewportScheduler.cancel();
      resizeObserver.disconnect();
      viewportObserver.disconnect();
      content?.removeEventListener("chalklee:image-layout-ready", pictureChanged);
      content?.removeEventListener("chalklee:image-load", imageLoaded);
      if (content) {
        discardChalkLeeColumnQuestionMeasurer(content);
        discardChalkLeeFlowMeasurements(content);
      }
      paper.removeEventListener("chalklee:full-layout", scheduleFull);
      columnFonts?.removeEventListener("loadingdone", scheduleFull);
      scroller.removeEventListener("scroll", handleScroll);
      pane?.removeAttribute("data-scrolled");
    };
  }, [layoutDocument.appearance.page, reflowPagination, updateViewportPage]);

  // Until the teacher places a caret, question-bank insertions go to the end of the paper.
  const editorFocusedRef = useRef(initialDormantView?.editorFocused ?? false);
  useEffect(() => {
    if (!editor) return;
    const markFocused = () => { editorFocusedRef.current = true; };
    editor.on("focus", markFocused);
    return () => { editor.off("focus", markFocused); };
  }, [editor]);
  useEffect(() => {
    if (!editor || !active) return;
    const sync = () => {
      if (editor.isDestroyed) return;
      const context = editorFocusedRef.current ? selectedChalkLeeQuestionContext(editor.state) : null;
      setCaretQuestionId(context ? findChalkLeeWholeQuestionContext(editor.state.doc, context.id)?.id ?? null : null);
    };
    sync();
    editor.on("focus", sync);
    editor.on("selectionUpdate", sync);
    editor.on("update", sync);
    return () => { editor.off("focus", sync); editor.off("selectionUpdate", sync); editor.off("update", sync); };
  }, [active, editor]);

  const insertQuestions = useCallback((snapshots: readonly QuestionSnapshot[], placement?: QuestionInsertionPlacement): QuestionInsertionResult => {
    if (!editor || editor.isDestroyed) throw new Error("文档尚未就绪，请稍后再试。");
    if (!snapshots.length) return { inserted: 0, appended: false, questionIds: [] };
    flushChalkLeePendingEditorDrafts(editor);
    const current = archiveRef.current;
    const prepared = prepareQuestionInsertion(snapshots, current);
    const nextArchive: ChalkLeeArchive = {
      ...current,
      manifest: {
        ...current.manifest,
        assets: [...current.manifest.assets, ...prepared.assets.map(asset => ({ id: asset.id, path: asset.path, mediaType: asset.mediaType, byteLength: asset.data.byteLength, sha256: asset.sha256 }))]
      },
      assets: { ...current.assets, ...Object.fromEntries(prepared.assets.map(asset => [asset.id, asset.data])) },
      document: { ...current.document, provenance: prepared.provenance }
    };
    const { doc } = editor.state;
    // Taking a question's place: the whole question, wherever it is (in a box too), goes in the same step.
    const replacing = placement && "replaceId" in placement ? findChalkLeeWholeQuestionContext(doc, placement.replaceId) : null;
    if (placement && "replaceId" in placement && !replacing) throw new Error("找不到要替换的题目，它可能已被删除。");
    if (replacing) keepReplacedQuestionPlace(prepared.nodes, { type: replacing.node.type.name, attrs: replacing.node.attrs });
    const content = prepareInsertedEditorContent(prepared.nodes, nextArchive.document);
    const inBox = editorFocusedRef.current && !placement ? chalkLeeBoxQuestionRange(editor.state.selection.$to) : null;
    let position = inBox?.to ?? topLevelInsertPosition(editor);
    let replacementEnd = position;
    let appended = position >= doc.content.size;
    if (replacing) {
      position = replacing.position;
      replacementEnd = position + replacing.node.nodeSize;
      appended = false;
    } else if (placement && !("atEnd" in placement) && !("replaceId" in placement)) {
      const anchor = questionInsertionAnchorPosition(doc, placement);
      if (anchor === null) throw new Error("找不到插入位置对应的题目或段落，请重新读取文档结构。");
      position = replacementEnd = anchor;
      appended = false;
    } else if (!editorFocusedRef.current || placement) {
      const last = doc.lastChild;
      position = replacementEnd = last?.type.name === "paragraph" && last.content.size === 0 ? doc.content.size - last.nodeSize : doc.content.size;
      appended = true;
    }
    archiveRef.current = nextArchive;
    if (!insertContentsAt(editor, position, content, 0, "node", replacementEnd)) throw new Error(replacing ? "题目替换失败，请重试。" : "题目插入失败，请重试。");
    setEditorNotice(replacing
      ? `已${content.length > 1 ? `用 ${content.length} 道题` : ""}替换${replacing.label}，可撤销`
      : `已插入 ${content.length} 道题${appended ? "到文末" : ""}，可撤销`);
    // The first inserted question is selected; show its properties as an outline jump would.
    const firstId = prepared.questionIds[0];
    editor.view.dom.dispatchEvent(new CustomEvent(CHALKLEE_REVEAL_QUESTION_EVENT, { detail: { id: firstId } }));
    // Pagination settles after the transaction; then bring it into view.
    window.setTimeout(() => {
      Array.from(scrollerRef.current?.querySelectorAll<HTMLElement>("[data-node-id]") ?? [])
        .find(element => element.dataset.nodeId === firstId)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 120);
    return { inserted: content.length, appended, questionIds: prepared.questionIds, ...(replacing ? { replaced: replacing.label } : {}) };
  }, [editor]);

  /**
   * Knowledge from the library goes where the caret is: in place of an empty line, else after the caret's block (after
   * its box, which cannot hold a heading); without a caret, at the end; for ChalkLee AI, after a block it names or at the
   * end. Its headings move to fit where it goes, and it stays one piece there: the paper's knowledge is marked as it shows
   * now, with this piece added, in the same step the teacher undoes. The caret is left at its end, so questions put in
   * next, from the library beside the paper, follow it.
   */
  const insertKnowledge = useCallback((snapshot: KnowledgeSnapshot, placement?: KnowledgeInsertionPlacement): { blockIds: string[] } => {
    if (!editor || editor.isDestroyed) throw new Error("文档尚未就绪，请稍后再试。");
    flushChalkLeePendingEditorDrafts(editor);
    const current = archiveRef.current;
    const prepared = prepareKnowledgeInsertion(snapshot, current);
    if (!prepared.nodes.length) return { blockIds: [] };
    const { doc, selection } = editor.state;
    // The paper's knowledge as it is now, not as last read once typing stopped.
    const spanOf = (id: string) => chalkLeeKnowledgeSpans(doc, chalkLeeKnowledgePieces(doc, knowledgeTitle, knowledgePath)).find(span => span.id === id);
    const replaced = placement && "replaceKnowledgeId" in placement ? spanOf(placement.replaceKnowledgeId) : null;
    if (placement && "replaceKnowledgeId" in placement && !replaced) throw new Error("文档里找不到要替换的知识，请在文档里重新点一下。");
    if (placement && "afterKnowledgeId" in placement) {
      const span = spanOf(placement.afterKnowledgeId);
      const afterId = span ? chalkLeeKnowledgeAfter(doc, span) : null;
      if (!afterId) throw new Error("文档里找不到这条知识，请在文档里重新点一下。");
      placement = { afterId };
    }
    let position: number, replacementEnd: number;
    const caretBlock = !placement && editorFocusedRef.current && selection.$from.depth >= 1 ? selection.$from.node(1) : null;
    const replacePlan = replaced ? chalkLeeKnowledgeReplacePlan(doc, knowledgeTitle, knowledgePath, replaced) : null;
    if (replacePlan) {
      position = replacePlan.from;
      replacementEnd = replacePlan.to;
    } else if (placement && "afterId" in placement) {
      const anchor = questionInsertionAnchorPosition(doc, placement);
      if (anchor === null) throw new Error("找不到插入位置对应的题目或段落，请重新读取文档结构。");
      position = replacementEnd = anchor;
    } else if (caretBlock?.type.name === "paragraph" && caretBlock.content.size === 0) {
      position = selection.$from.before(1);
      replacementEnd = selection.$from.after(1);
    } else if (caretBlock) {
      position = replacementEnd = topLevelInsertPosition(editor);
    } else {
      const last = doc.lastChild;
      position = replacementEnd = last?.type.name === "paragraph" && last.content.size === 0 ? doc.content.size - last.nodeSize : doc.content.size;
    }
    const plan = replacePlan ?? chalkLeeKnowledgeInsertPlan(doc, knowledgeTitle, knowledgePath, position);
    const placed = withKnowledgeLevel(prepared.nodes, plan.level);
    const nextArchive: ChalkLeeArchive = {
      ...current,
      manifest: {
        ...current.manifest,
        assets: [...current.manifest.assets, ...prepared.assets.map(asset => ({ id: asset.id, path: asset.path, mediaType: asset.mediaType, byteLength: asset.data.byteLength, sha256: asset.sha256 }))]
      },
      assets: { ...current.assets, ...Object.fromEntries(prepared.assets.map(asset => [asset.id, asset.data])) }
    };
    const content = prepareInsertedEditorContent(placed, nextArchive.document);
    const nodes = content.map(node => editor.schema.nodeFromJSON(node));
    const size = nodes.reduce((total, node) => total + node.nodeSize, 0);
    archiveRef.current = nextArchive;
    const transaction = closeHistory(chalkLeeInsertKnowledgeTransaction(editor.state, position, replacementEnd, nodes, plan.marks));
    const firstId = prepared.blockIds[0];
    const end = position + size, last = nodes[nodes.length - 1];
    // In its last line; a box, table or picture last is selected whole, so what comes next goes after it, not in it.
    if (last.isTextblock) transaction.setSelection(TextSelection.create(transaction.doc, end - 1));
    else if (last.type.spec.selectable !== false) transaction.setSelection(NodeSelection.create(transaction.doc, end - last.nodeSize));
    else transaction.setSelection(TextSelection.near(transaction.doc.resolve(end), -1));
    editor.view.dispatch(transaction);
    editor.view.dispatch(closeHistory(editor.state.tr));
    readKnowledge();
    if (!placement) {
      editorFocusedRef.current = true;
      editor.view.focus();
    }
    setEditorNotice(replaced && replaced.title !== snapshot.title ? `已用“${snapshot.title}”替换“${replaced.title}”，可撤销` : replaced ? `已替换“${snapshot.title}”，可撤销` : `已插入“${snapshot.title}”，可撤销`);
    window.setTimeout(() => {
      Array.from(scrollerRef.current?.querySelectorAll<HTMLElement>("[data-node-id]") ?? [])
        .find(element => element.dataset.nodeId === firstId)
        // In the middle, as questions put in are: at the top it would sit under the toolbar.
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 120);
    return { blockIds: prepared.blockIds };
  }, [editor, knowledgeTitle, knowledgePath, readKnowledge]);

  /**
   * The basket's questions and knowledge in its order as one undoable step: where questions alone would go (after the
   * question the caret is in, or by the block they were dropped next to), or in place of the empty line the caret is on.
   * Each piece of knowledge stays one piece, its headings beside the knowledge or under the heading before it, and the
   * paper's knowledge is marked as it shows now in the same step. Questions alone go in as {@link insertQuestions} puts them.
   */
  const insertBasket = useCallback((parts: readonly BasketInsertionPart[], placement?: QuestionInsertionPlacement): QuestionInsertionResult & { knowledge: number } => {
    if (!parts.some(part => part.kind === "knowledge")) return { ...insertQuestions(parts.map(part => part.snapshot as QuestionSnapshot), placement), knowledge: 0 };
    if (!editor || editor.isDestroyed) throw new Error("文档尚未就绪，请稍后再试。");
    if (placement && "replaceId" in placement) throw new Error("知识不能替换题目。");
    flushChalkLeePendingEditorDrafts(editor);
    const current = archiveRef.current;
    const { doc, selection } = editor.state;
    let position: number, replacementEnd: number, appended = false;
    const caretBlock = !placement && editorFocusedRef.current && selection.$from.depth >= 1 ? selection.$from.node(1) : null;
    if (placement && !("atEnd" in placement)) {
      const anchor = questionInsertionAnchorPosition(doc, placement);
      if (anchor === null) throw new Error("找不到插入位置对应的题目或段落，请重新读取文档结构。");
      position = replacementEnd = anchor;
    } else if (caretBlock?.type.name === "paragraph" && caretBlock.content.size === 0) {
      position = selection.$from.before(1);
      replacementEnd = selection.$from.after(1);
    } else if (caretBlock) {
      position = replacementEnd = topLevelInsertPosition(editor);
    } else {
      const last = doc.lastChild;
      position = replacementEnd = last?.type.name === "paragraph" && last.content.size === 0 ? doc.content.size - last.nodeSize : doc.content.size;
      appended = true;
    }
    const plan = chalkLeeKnowledgeInsertPlan(doc, knowledgeTitle, knowledgePath, position);
    const prepared = prepareBasketInsertion(parts, current);
    // The pieces are put in side by side, each at the level the first would take there.
    const placed = prepared.parts.flatMap(part => part.kind === "question" ? [part.node] : withKnowledgeLevel(part.nodes, plan.level));
    const nextArchive: ChalkLeeArchive = {
      ...current,
      manifest: {
        ...current.manifest,
        assets: [...current.manifest.assets, ...prepared.assets.map(asset => ({ id: asset.id, path: asset.path, mediaType: asset.mediaType, byteLength: asset.data.byteLength, sha256: asset.sha256 }))]
      },
      assets: { ...current.assets, ...Object.fromEntries(prepared.assets.map(asset => [asset.id, asset.data])) },
      document: { ...current.document, provenance: prepared.provenance }
    };
    const content = prepareInsertedEditorContent(placed, nextArchive.document);
    const nodes = content.map(node => editor.schema.nodeFromJSON(node));
    const size = nodes.reduce((total, node) => total + node.nodeSize, 0);
    archiveRef.current = nextArchive;
    const transaction = closeHistory(chalkLeeInsertKnowledgeTransaction(editor.state, position, replacementEnd, nodes, plan.marks));
    const end = position + size, last = nodes[nodes.length - 1];
    // At its end, so what is put in next follows it.
    if (last.isTextblock) transaction.setSelection(TextSelection.create(transaction.doc, end - 1));
    else if (last.type.spec.selectable !== false) transaction.setSelection(NodeSelection.create(transaction.doc, end - last.nodeSize));
    else transaction.setSelection(TextSelection.near(transaction.doc.resolve(end), -1));
    editor.view.dispatch(transaction);
    editor.view.dispatch(closeHistory(editor.state.tr));
    readKnowledge();
    const knowledge = prepared.parts.filter(part => part.kind === "knowledge").length, questions = prepared.questionIds.length;
    setEditorNotice(`已插入 ${knowledge} 条知识${questions ? `和 ${questions} 道题` : ""}${appended ? "到文末" : ""}，可撤销`);
    const firstId = String(placed[0]?.attrs?.id ?? "");
    window.setTimeout(() => {
      Array.from(scrollerRef.current?.querySelectorAll<HTMLElement>("[data-node-id]") ?? [])
        .find(element => element.dataset.nodeId === firstId)
        ?.scrollIntoView({ block: "start", behavior: "smooth" });
    }, 120);
    return { inserted: questions, appended, questionIds: prepared.questionIds, knowledge };
  }, [editor, insertQuestions, knowledgeTitle, knowledgePath, readKnowledge]);

  const present = useCallback(() => {
    if (paperRef.current && paginationReady) {
      presentChalkLeePaper(
        paperRef.current,
        pageSizePx(layoutDocument),
        pageMetricsRef.current.pageCount,
        pageMetricsRef.current.currentPage,
        undefined,
        openWhiteboard ? (questionId, resume) => openDocumentQuestionInWhiteboard(questionId, "presentation", resume) : undefined
      );
    }
  }, [layoutDocument, openDocumentQuestionInWhiteboard, openWhiteboard, paginationReady]);

  // Save the reading position while the pane is visible: a hidden pane may
  // temporarily report no layout. Recreate only a pristine, quiescent model.
  useLayoutEffect(() => {
    if (!active || !scrollerRef.current) return;
    const scroller = scrollerRef.current;
    const remember = () => { lastViewportScroll.current = { top: scroller.scrollTop, left: scroller.scrollLeft }; };
    scroller.addEventListener("scroll", remember, { passive: true });
    if (!initialDormantView || restoredDormantScroll.current) remember();
    return () => scroller.removeEventListener("scroll", remember);
  }, [active, initialDormantView]);
  useLayoutEffect(() => {
    if (!initialDormantView || restoredDormantScroll.current || !active || !layoutVisible || !paginationReady || partialPages || !scrollerRef.current) return;
    restoredDormantScroll.current = true;
    const scale = zoomRef.current / initialDormantView.zoom;
    const scroller = scrollerRef.current;
    scroller.scrollTop = initialDormantView.scrollTop * scale;
    scroller.scrollLeft = initialDormantView.scrollLeft * scale;
    lastViewportScroll.current = { top: scroller.scrollTop, left: scroller.scrollLeft };
    updateViewportPage();
  }, [active, initialDormantView, layoutVisible, paginationReady, partialPages, updateViewportPage]);
  const captureDormantView = useRef<() => DormantPaperView | null>(() => null);
  captureDormantView.current = () => {
    if (!editor || editor.isDestroyed || !paginationReadyRef.current || editRevisionRef.current !== 0 || dirtyRef.current || savingRef.current
      || fileOperationPausedRef.current || pendingEditorDraftsRef.current.size || editor.view.composing
      || editor.can().undo() || editor.can().redo() || insertingImage || exportingPdf || exportingDocx || exportingMd || printing || outputAction
      // Sleeping closes the editor: the pictures being redrawn would go on out of sight of the tab.
      || figureRedraws?.busy()
      || recognitionSuggestion || findRequest || selectedPaperElement || paperStylePreview || boxStylePreview
      || chalkLeeSearchHighlightKey.getState(editor.state)?.find().length) return null;
    return { zoom: zoomRef.current, zoomMode, scrollTop: lastViewportScroll.current.top, scrollLeft: lastViewportScroll.current.left,
      paperView, selection: editor.state.selection.toJSON(), caretPlaced, editorFocused: editorFocusedRef.current };
  };
  const imageCaptureTarget = useCallback((): ImageCaptureTarget => {
    if (!editor || editor.isDestroyed) return { mode: "copy", label: "复制" };
    const { selection } = editor.state;
    if (selection instanceof NodeSelection && (selection.node.type.name === "image" || selection.node.type.name === "imageInline")) {
      return { mode: "replace", label: "替换所选图片" };
    }
    if (editorFocusedRef.current && !(selection instanceof NodeSelection) && editorBlockInsertionDestination(editor).scope !== "unsupported") {
      return { mode: "insert", label: "插入到光标处" };
    }
    return { mode: "copy", label: "复制" };
  }, [editor]);

  const applyCapturedImage = useCallback((image: SourceCapturedImage, mode: "replace" | "insert"): boolean => {
    if (!editor || editor.isDestroyed) return false;
    const { selection } = editor.state;
    if (mode === "replace") {
      if (!(selection instanceof NodeSelection) || (selection.node.type.name !== "image" && selection.node.type.name !== "imageInline")) return false;
      const nodeId = String(selection.node.attrs.id ?? "");
      if (!nodeId) return false;
      replaceImageData(nodeId, { fileName: image.fileName, mediaType: image.mediaType, data: image.data });
      editor.view.focus();
      return true;
    }
    const inOption = Array.from({ length: selection.$from.depth + 1 }, (_, depth) => selection.$from.node(depth).type.name).includes("option");
    const maxWidthPt = inOption ? 100 : 300;
    const widthPt = Math.round(Math.min(maxWidthPt, Math.max(24, image.widthPt || maxWidthPt)) * 10) / 10;
    return insertImageData({ fileName: image.fileName, mediaType: image.mediaType, data: image.data, widthPt }, captureEditorBlockInsertionBookmark(editor, revisionRef.current));
  }, [editor, insertImageData, replaceImageData]);

  // Comparing with the original: told each block of the original the caret moves into, once per block, with the area of
  // the question it is in; with a Word original, the blocks the caret is in and its parts of questions, once each time
  // they change.
  const sourcePlaceListenerRef = useRef<((place: SourcePlace) => void) | null>(null);
  const lastSourcePlaceRef = useRef("");
  const sourceNodesListenerRef = useRef<((ids: readonly string[]) => void) | null>(null);
  const lastSourceNodesRef = useRef("");
  // Where the document's nodes are printed on its PDF originals, a row of pictures by each of them once that is known.
  const placedAnchorsRef = useRef<{ doc: ProseMirrorNode; anchors: readonly ChalkLeeSourceAnchor[]; placed: readonly ChalkLeeSourceAnchor[] } | null>(null);
  const placedAnchors = useCallback((): readonly ChalkLeeSourceAnchor[] => {
    const anchors = archiveRef.current.document.provenance?.anchors ?? [];
    if (!editor || editor.isDestroyed) return anchors;
    const doc = editor.state.doc, cached = placedAnchorsRef.current;
    if (cached && cached.doc === doc && cached.anchors === anchors) return cached.placed;
    const placed = withFigurePlaces(doc, anchors);
    placedAnchorsRef.current = { doc, anchors, placed };
    return placed;
  }, [editor]);
  /**
   * Where a place to check is in the document: its paragraph or picture, the question it is about where it is about a whole
   * question, else the question with its number converted from its page. Null where the document has none of these, as a
   * question that was not converted.
   */
  const conversionPlacePosition = useCallback((place: { question?: string; page?: number; nodeId?: string; assetId?: string; whole?: boolean }): number | null => {
    if (!editor || editor.isDestroyed) return null;
    const { doc } = editor.state;
    let position = findChalkLeeConversionPlace(doc, { nodeId: place.nodeId, assetId: place.assetId });
    if (position !== null && place.whole) {
      const $position = doc.resolve(position);
      for (let depth = $position.depth; depth > 0; depth -= 1) if (["question", "questionGroup"].includes($position.node(depth).type.name)) { position = $position.before(depth); break; }
    }
    if (position === null && place.question) {
      // Of the questions with its number, the one converted from the page the place is on.
      const pages = new Map((archiveRef.current.document.provenance?.anchors ?? []).flatMap(anchor => anchor.locator?.kind === "pdf" ? [[anchor.nodeId, anchor.locator.page] as const] : []));
      const ids = buildChalkLeeOutline(doc).flatMap(item => item.kind === "question" && item.number === place.question ? [item.id] : []);
      const id = ids.find(candidate => place.page !== undefined && pages.get(candidate) === place.page) ?? ids[0];
      if (id) doc.descendants((node, at) => { if (position === null && node.attrs.id === id) position = at; return position === null; });
    }
    return position;
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    const tell = () => {
      if ((!sourceNodesListenerRef.current && !sourcePlaceListenerRef.current) || editor.isDestroyed || !editorFocusedRef.current) return;
      const { selection } = editor.state, ids = selectionNodeIds(selection), nodesListener = sourceNodesListenerRef.current;
      if (nodesListener && ids.join(" ") !== lastSourceNodesRef.current) {
        lastSourceNodesRef.current = ids.join(" ");
        nodesListener(ids);
      }
      const listener = sourcePlaceListenerRef.current;
      if (!listener) return;
      const anchors = placedAnchors();
      const parts = selectionQuestionParts(selection), found = sourcePlaceOf(anchors, ids);
      const place = found ? withQuestionRegion(found, anchors, parts) : questionRegionPlace(anchors, parts, ids[0] ?? "");
      const key = place ? `${place.nodeId}:${place.sourceId}:${place.page}:${JSON.stringify(place.region?.parts ?? null)}` : "";
      if (!place || key === lastSourcePlaceRef.current) return;
      lastSourcePlaceRef.current = key;
      listener(place);
    };
    editor.on("selectionUpdate", tell);
    editor.on("focus", tell);
    return () => { editor.off("selectionUpdate", tell); editor.off("focus", tell); };
  }, [editor]);

  // Framing on the original: told as the document changes, a frame late at most, as what the same boxes stand for can change.
  const documentChangeListenerRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!editor) return;
    let pending = 0;
    const tell = () => {
      if (!documentChangeListenerRef.current || pending) return;
      pending = window.requestAnimationFrame(() => {
        pending = 0;
        documentChangeListenerRef.current?.();
      });
    };
    editor.on("update", tell);
    return () => { editor.off("update", tell); window.cancelAnimationFrame(pending); };
  }, [editor]);

  const sourcePlace = useCallback((): { page?: number; sourceText?: string; box?: SourceBox; sourceId?: string } | null => {
    if (!editor || editor.isDestroyed || !editorFocusedRef.current) return null;
    const { selection } = editor.state;
    const candidateIds: string[] = [];
    let questionNode: ProseMirrorNode | null = null;
    let paragraphText = "";
    if (selection instanceof NodeSelection) {
      const id = selection.node.attrs?.id;
      if (typeof id === "string" && id) candidateIds.push(id);
      if (selection.node.type.name === "question" || selection.node.type.name === "questionGroup") questionNode = selection.node;
    }
    for (let depth = selection.$from.depth; depth >= 1; depth--) {
      const node = selection.$from.node(depth);
      const id = node.attrs?.id;
      if (typeof id === "string" && id && !candidateIds.includes(id)) candidateIds.push(id);
      if (!questionNode && (node.type.name === "question" || node.type.name === "questionGroup")) questionNode = node;
      if (!paragraphText && node.type.name === "paragraph") paragraphText = node.textContent;
    }
    const place = sourcePlaceOf(archiveRef.current.document.provenance?.anchors ?? [], candidateIds);
    const page = place?.page, box = place?.box, sourceId = place?.sourceId;
    let rawSnippet = "";
    if (questionNode) {
      questionNode.descendants(child => {
        if (rawSnippet) return false;
        if (child.type.name === "questionStem" || child.type.name === "questionMaterial") {
          const text = child.textContent.replace(/\s+/g, " ").trim();
          if (text.length >= 6) rawSnippet = text;
          return false;
        }
        return true;
      });
    }
    if (!rawSnippet && paragraphText) {
      const text = paragraphText.replace(/\s+/g, " ").trim();
      if (text.length >= 6) rawSnippet = text;
    }
    const sourceText = rawSnippet ? rawSnippet.slice(0, 32).trim() : undefined;
    return page !== undefined || sourceText ? { page, sourceText, ...(box ? { box } : {}), ...(sourceId ? { sourceId } : {}) } : null;
  }, [editor]);

  /** What each box framed stands for in the document, where a box drawn on the document after it said: none for those on the document. */
  const frameChoices = (area: SourceFrameArea): (SourceFrameChoice | undefined)[] => [
    ...("parts" in area ? area.parts : area.boxes).map(box => box.choice),
    ...(area.documents ?? []).map(() => undefined)
  ];

  /**
   * The places the boxes framed on the original are, as indexes of them: boxes over what follows on in the document are
   * one place, as `sourceFramePlaces` reads them, where a box is in the document being what a box drawn on the document
   * after it says, else what is printed in it, else after what is printed before it. On a PDF a place's boxes, and the
   * places by their first, go as the page is read.
   */
  const frameGroups = useCallback((area: SourceFrameArea): number[][] => {
    const count = originalCount(area) + (area.documents?.length ?? 0);
    if (!editor || editor.isDestroyed || count < 2) return count ? [[...Array(count).keys()]] : [];
    const { doc } = editor.state, anchors = placedAnchors(), choices = frameChoices(area);
    const tops: string[][] = [];
    doc.forEach(node => {
      const ids = typeof node.attrs.id === "string" ? [node.attrs.id] : [];
      node.descendants(child => { if (typeof child.attrs.id === "string") ids.push(child.attrs.id); return true; });
      tops.push(ids);
    });
    const spanOf = (choice: SourceFrameChoice | undefined, replaced: SourceFrameReplaced[], after: () => number | undefined) => {
      const chosen = choice ? sourceFrameSpan(doc, choice.selected, undefined) : null;
      if (chosen) return chosen;
      return replaced.length ? sourceFrameSpan(doc, replaced, undefined) : sourceFrameSpan(doc, [], after());
    };
    const afterOf = (box: { after?: string | null }) => {
      const found = typeof box.after === "string" ? tops.findIndex(ids => ids.includes(box.after as string)) : -1;
      return box.after === null ? -1 : box.after === undefined || found < 0 ? undefined : found;
    };
    // A box on the document is in it where the blocks in it are, else after the block above it.
    const framed = (area.documents ?? []).map(box => spanOf(undefined, documentFrameReplacement(doc, new Set(box.blocks)), () => afterOf(box)));
    if ("parts" in area) {
      const spans = area.parts.map(({ page, box }, index) => {
        const part = { page, box }, { replaced, unplaced } = sourceFrameReplacement(doc, anchors, [part], area.sourceId);
        return spanOf(choices[index], replaced, () => unplaced ? undefined : sourceInsertionAfter(tops, anchors, [part], area.sourceId));
      });
      const own = area.parts.length;
      const order = (a: number, b: number) => a < own && b < own ? readingOrder(area.parts[a], area.parts[b]) : Number(a >= own) - Number(b >= own) || a - b;
      const groups = sourceFramePlaces([...spans, ...framed]).map(group => group.sort(order));
      // Boxes on the original alone go as it is read; with boxes on the document too, as the document goes.
      return framed.length ? groups : groups.sort((a, b) => order(a[0], b[0]));
    }
    const words = new Set(documentTextBlocks(doc).filter(block => !block.answer).map(block => block.nodeId));
    return sourceFramePlaces([...area.boxes.map((box, index) => spanOf(choices[index], heldReplacement(doc, new Set(box.blocks), words), () => afterOf(box))), ...framed]);
  }, [editor, placedAnchors]);

  /**
   * ChalkLee AI reading one place framed on the original: what of the document it stands for, to replace — what the
   * teacher selected in the document for it, else the questions and lines printed in it — with where the screenshot of it
   * stands until ChalkLee AI puts what it reads there: before what it replaces. Where the document has none of it, where
   * a box drawn on the document says, else after the block printed before it. On a page the conversion kept no places
   * for, ChalkLee AI finds where it is in the document itself (`unplaced`). Null where ChalkLee AI is not at hand.
   */
  const framePlace = useCallback((area: FramedPlace): FramePlace | null => {
    const { chosen, caret: picked } = area;
    if (!editor || editor.isDestroyed || !editor.isEditable || !askAssistant || "parts" in area && !area.parts.length && !chosen.length && !picked) return null;
    const anchors = placedAnchors();
    const { doc } = editor.state;
    const names = chalkLeeQuestionNames(doc);
    const printed = "parts" in area ? area.parts.length ? sourceFrameReplacement(doc, anchors, area.parts, area.sourceId) : { replaced: [], unplaced: false }
      // On a Word original every block of words is found printed, or put between those found around it.
      : { replaced: heldReplacement(doc, new Set(area.blocks), new Set(documentTextBlocks(doc).filter(block => !block.answer).map(block => block.nodeId))), unplaced: false };
    // On a page whose places are not known, what is found in a box (a picture cut) is not all it holds.
    const replaced = joinedReplacement(doc, chosen, printed.unplaced ? [] : printed.replaced), unplaced = printed.unplaced && !chosen.length;
    if (replaced.length) {
      const position = sourceFramePlacement(doc, replaced);
      if (position === null) return null;
      const named = sourceFrameNames(doc, replaced, names);
      // What the teacher selected alone is named so; with what is printed by it, by what it all is.
      return { ids: replaced.map(item => item.id), replacing: chosen.length && !printed.replaced.length ? area.framed ? "文档里框出的内容" : "文档里选中的内容" : named.all, ...(chosen.length ? { chosen: true } : {}), position, parts: named.parts };
    }
    const blocks: { node: ProseMirrorNode; offset: number; ids: string[] }[] = [];
    doc.forEach((node, offset) => {
      const ids = typeof node.attrs.id === "string" ? [node.attrs.id] : [];
      node.descendants(child => { if (typeof child.attrs.id === "string") ids.push(child.attrs.id); return true; });
      blocks.push({ node, offset, ids });
    });
    const atCaret = (index: number) => {
      const block = blocks[index];
      if (!block) return { ids: [], position: doc.content.size, place: "文档末尾" };
      const empty = block.node.type.name === "paragraph" && block.node.content.size === 0;
      return { ids: [], position: empty ? block.offset : block.offset + block.node.nodeSize, empty, place: "光标处" };
    };
    // A click in the document for the box says where it goes, before where the original prints it.
    const caret = picked ? caretBlock(doc, picked) : -1;
    if (caret >= 0) return atCaret(caret);
    const after = "parts" in area ? (unplaced ? undefined : sourceInsertionAfter(blocks.map(block => block.ids), anchors, area.parts, area.sourceId))
      : area.after === undefined ? undefined : area.after === null ? -1 : blocks.findIndex(block => block.ids.includes(area.after!));
    if (after !== undefined && (after === -1 || blocks[after])) {
      const block = blocks[after];
      if (!block) return { ids: [], position: 0, place: "文档开头" };
      const name = names.get(String(block.node.attrs.id));
      return { ids: [], position: block.offset + block.node.nodeSize, place: name ? `${name}后面` : "原稿中前一段的后面" };
    }
    return { ids: [], unplaced: true, ...("parts" in area && area.parts.length ? { pages: [...new Set(area.parts.map(part => part.page))].sort((a, b) => a - b), where: printedWhere(area.parts) } : {}) };
  }, [askAssistant, editor, placedAnchors]);

  /**
   * A place framed on the document alone, for ChalkLee AI to put right against the original: what of the document is in
   * its boxes, else where they are, after the block above them; with the pages of the original that holds them.
   */
  const fixPlace = useCallback((boxes: readonly DocumentFrameBox[]): FramePlace | null => {
    if (!editor || editor.isDestroyed || !editor.isEditable || !askAssistant) return null;
    const { doc } = editor.state, names = chalkLeeQuestionNames(doc);
    const replaced = joinedReplacement(doc, ...boxes.map(box => documentFrameReplacement(doc, new Set(box.blocks))));
    // The pages the conversion says the blocks are printed on, of the original beside the document.
    const ids = new Set<string>();
    const wanted = new Set(replaced.length ? replaced.map(item => item.id) : boxes.flatMap(box => typeof box.after === "string" ? [box.after] : []));
    doc.descendants(node => {
      if (typeof node.attrs.id !== "string" || !wanted.has(node.attrs.id)) return true;
      ids.add(node.attrs.id);
      node.descendants(inner => { if (typeof inner.attrs.id === "string") ids.add(inner.attrs.id); return true; });
      return false;
    });
    const pages = [...new Set(placedAnchors().flatMap(anchor => ids.has(anchor.nodeId) && anchor.locator?.kind === "pdf" && anchor.locator.page ? [anchor.locator.page] : []))].sort((a, b) => a - b);
    const found = pages.length ? { pages } : {};
    if (replaced.length) {
      const named = sourceFrameNames(doc, replaced, names);
      return { ids: replaced.map(item => item.id), replacing: named.all, fix: true, parts: named.parts, ...found };
    }
    const after = boxes.find(box => box.after !== undefined)?.after;
    const caret = afterCaret(doc, after), block = caret && caret.index < doc.childCount ? doc.child(caret.index) : null;
    const name = block && typeof block.attrs.id === "string" ? names.get(block.attrs.id) : undefined;
    return { ids: [], fix: true, place: after === null ? "文档开头" : name ? `${name}后面` : "框出的地方", ...found };
  }, [askAssistant, editor, placedAnchors]);

  /**
   * ChalkLee AI reading what is framed, place by place, as `framePlace` and `fixPlace` read each, with the teacher's notes
   * on each place's boxes. Null where ChalkLee AI is not at hand.
   */
  const sourceFrame = useCallback((area: SourceFrameArea): { offer: SourceFrameOffer; places: FramePlace[]; notes: string[] } | null => {
    const groups = frameGroups(area);
    if (!groups.length || !editor || editor.isDestroyed) return null;
    const choices = frameChoices(area), count = originalCount(area), given = [...("parts" in area ? area.parts : area.boxes), ...(area.documents ?? [])];
    const places: FramePlace[] = [];
    for (const group of groups) {
      // Framed on the document alone, a place is put right against the original; with boxes on the original, read from them.
      const place = group.every(index => index >= count) ? fixPlace(group.map(index => area.documents![index - count]))
        : framePlace(framedPlace(editor.state.doc, area, group, choices));
      if (!place) return null;
      // Where on the original a place is framed, for an AI app outside ChalkLee to look at.
      const printed = "parts" in area ? group.filter(index => index < count).map(index => area.parts[index]) : [];
      places.push(place.pages || !printed.length ? place
        : { ...place, pages: [...new Set(printed.map(part => part.page))].sort((a, b) => a - b), where: place.where ?? printedWhere(printed) });
    }
    const notes = groups.map(group => group.map(index => given[index].note?.trim() ?? "").filter(Boolean).join("；"));
    if (places.length === 1) {
      const { position: _position, empty: _empty, parts: _parts, pages: _pages, ...offer } = places[0];
      return { offer: { ...offer, groups }, places, notes };
    }
    const reason = places.length > ASSISTANT_SOURCE_FRAME_PLACES ? `一次最多处理 ${ASSISTANT_SOURCE_FRAME_PLACES} 处，先删掉几个框`
      : places.find(place => place.reason)?.reason;
    const fixes = places.filter(place => place.fix).length;
    return {
      offer: {
        ids: places.flatMap(place => place.ids), groups,
        places: places.map(place => place.fix ? place.ids.length ? `修改${place.replacing}` : `在${place.place}补上漏掉的内容`
          : place.ids.length ? `替换${place.replacing}` : place.unplaced ? `改正原稿${place.where ?? ""}对应的内容` : `放在${place.place}`),
        ...(fixes ? { fixes } : {}), ...(reason ? { reason } : {})
      },
      places, notes
    };
  }, [editor, fixPlace, framePlace, frameGroups]);

  /** Marks what an action on the original changes, scrolled into sight when it is out of it and the marks are new. */
  const sourceTargetsRef = useRef("");
  const showSourceTargets = useCallback((ids: readonly string[]) => {
    if (!editor || editor.isDestroyed) return;
    const key = ids.join(" "), known = key === sourceTargetsRef.current;
    // Marks the document let go of as it changed are put back.
    if (known && (!key || chalkLeeHighlightShown(editor.state))) return;
    const before = new Set(sourceTargetsRef.current.split(" ").filter(Boolean));
    sourceTargetsRef.current = key;
    const wanted = new Set(ids), positions: number[] = [], fresh: number[] = [];
    editor.state.doc.descendants((node, position) => {
      if (typeof node.attrs.id !== "string" || !wanted.has(node.attrs.id)) return true;
      positions.push(position);
      if (!before.has(node.attrs.id)) fresh.push(position);
      return false;
    });
    editor.view.dispatch(chalkLeeNodesHighlightTransaction(editor.state, positions));
    const scroller = scrollerRef.current;
    if (known || !scroller) return;
    // Only what is newly marked is brought into sight, where none of it is in sight yet: the place the teacher has just
    // framed on the document stays where it is as the others stay marked.
    const doms = fresh.flatMap(position => { const dom = editor.view.nodeDOM(position); return dom instanceof HTMLElement ? [dom] : []; });
    const view = scroller.getBoundingClientRect();
    const inSight = (dom: HTMLElement) => { const rect = dom.getBoundingClientRect(); return rect.bottom >= view.top + 24 && rect.top <= view.bottom - 24; };
    if (doms.length && !doms.some(inSight)) doms[0].scrollIntoView({ block: "center", behavior: "smooth" });
  }, [editor]);

  // Read as the export dialog opens, not with each edit behind it.
  const outputDialogOpen = outputAction !== null;
  const outputDialogSolutions = useMemo(() => outputDialogOpen ? solutionsPresentRef.current : undefined, [outputDialogOpen]);

  /**
   * The places framed, for ChalkLee AI or an AI app outside ChalkLee to read: the picture of each place on the original put
   * where what is read from it goes, before what it replaces; where that is no place for a picture, as between the
   * questions of a group, after the block it is in. A picture of the document, or of a place the document keeps no place
   * for, goes only with the message. Null where the places are no longer those the pictures are of.
   */
  const placeFrameShots = useCallback((shots: SourceFrameShot[], area: SourceFrameArea) => {
    const found = sourceFrame(area);
    if (!editor || editor.isDestroyed || !found || found.offer.reason) return null;
    const { offer, places, notes } = found;
    if (shots.length !== places.length || shots.some((shot, index) => shot.boxes.join(" ") !== offer.groups[index].join(" "))) return null;
    const { state } = editor;
    const made = places.flatMap((place, index) => {
      if (place.fix || place.position === undefined) return [];
      const { image } = shots[index], id = `node_${crypto.randomUUID()}`;
      const assetId = addImageAsset({ fileName: image.fileName, mediaType: image.mediaType, data: image.data });
      const widthPt = Math.round(Math.min(300, Math.max(24, image.widthPt || 300)) * 10) / 10;
      const picture = editor.schema.nodeFromJSON({ type: "image", attrs: { id, assetId, alt: image.fileName, widthPt, textAlign: "center" } });
      let position = place.position;
      const $position = state.doc.resolve(position);
      if (!place.empty && !$position.parent.canReplaceWith($position.index(), $position.index(), picture.type)) position = $position.after(1);
      return [{ index, id, picture, position, empty: Boolean(place.empty) }];
    });
    // From the last place to the first, so that where each goes stays where it was found.
    let transaction = state.tr;
    for (const item of [...made].sort((a, b) => b.position - a.position || b.index - a.index)) {
      transaction = item.empty ? transaction.replaceWith(item.position, item.position + transaction.doc.nodeAt(item.position)!.nodeSize, item.picture)
        : transaction.insert(item.position, item.picture);
    }
    if (made.length) {
      const first = Math.min(...made.map(item => item.position));
      editor.view.dispatch(closeHistory(transaction.setSelection(NodeSelection.create(transaction.doc, first)).scrollIntoView()));
      editor.view.dispatch(closeHistory(editor.state.tr));
    }
    const screenshots = new Map(made.map(item => [item.index, item.id]));
    const frames: AssistantSourceFrame[] = places.map((place, index) => place.fix
      ? { fix: true, replace: place.parts ?? [], ...(place.pages ? { pages: place.pages } : {}), ...(place.ids.length ? {} : { place: place.place }) }
      : screenshots.has(index) ? { screenshot: screenshots.get(index)!, replace: place.parts ?? [], ...(place.pages ? { pages: place.pages } : {}), ...(place.where ? { where: place.where } : {}) }
        : { find: true, replace: [], ...(place.pages ? { pages: place.pages } : {}), ...(place.where ? { where: place.where } : {}) });
    return { frames, notes, replacing: places.length === 1 ? places[0].replacing : undefined };
  }, [addImageAsset, editor, sourceFrame]);

  const controller = useMemo<PreviewController>(() => ({
    captureDormantView: () => captureDormantView.current(),
    insertQuestions,
    insertKnowledge,
    insertBasket,
    pickableQuestions: () => editor && !editor.isDestroyed ? chalkLeePickableQuestions(editor.state.doc) : [],
    ...(figureRedraws ? { figures: (request: FigureAgentRequest) => answerFigures(figureRedraws, request) } : {}),
    present,
    waitForPrintLayout,
    imageCaptureTarget,
    applyCapturedImage,
    sourcePlace,
    setSourcePlaceListener: listener => { sourcePlaceListenerRef.current = listener; lastSourcePlaceRef.current = ""; },
    setSourceNodesListener: listener => { sourceNodesListenerRef.current = listener; lastSourceNodesRef.current = ""; },
    setDocumentChangeListener: listener => { documentChangeListenerRef.current = listener; },
    undo: () => Boolean(editor && !editor.isDestroyed && editor.can().undo() && editor.commands.undo()),
    redo: () => Boolean(editor && !editor.isDestroyed && editor.can().redo() && editor.commands.redo()),
    sourceFrameGroups: area => frameGroups(area),
    sourceFrameOffer: area => sourceFrame(area)?.offer ?? null,
    recognizeSourceFrame: (shots, area, follow) => {
      const placed = askAssistant ? placeFrameShots(shots, area) : null;
      if (!placed || !askAssistant) return false;
      askAssistant({
        filePath,
        images: shots.map(({ image }) => new File([image.data as BlobPart], image.fileName, { type: image.mediaType })),
        sourceFrames: placed.frames,
        notes: placed.notes,
        ...(placed.replacing ? { replacing: placed.replacing } : {}),
        ...(area.said?.trim() ? { said: area.said.trim() } : {}),
        ...(follow ? { follow } : {})
      });
      return true;
    },
    handOffSourceFrame: (shots, area) => {
      const placed = placeFrameShots(shots, area);
      return placed && { frames: placed.frames, notes: placed.notes, ...(area.said?.trim() ? { said: area.said.trim() } : {}) };
    },
    showSourceTargets,
    documentFrameBlocks: rect => {
      const blocks: string[] = [];
      if (!editor || editor.isDestroyed) return { blocks, after: null, bounds: null };
      const { view } = editor, right = rect.left + rect.width, bottom = rect.top + rect.height;
      let after: string | null = null, above = -Infinity;
      let bounds: { left: number; top: number; right: number; bottom: number } | null = null;
      const range = document.createRange();
      editor.state.doc.descendants((node, position) => {
        if (!(node.isTextblock || node.isBlock && node.isAtom || node.type.name === "table")) return true;
        const id = node.attrs.id, dom = view.nodeDOM(position), element = dom instanceof HTMLElement ? dom : null;
        if (typeof id !== "string" || !id || !element) return false;
        // Where the block prints, as the teacher sees it: across, its words, not the width of the line they are on; down, its
        // lines, which hold its pictures and tall formulas whole where the words' own box is only as tall as the type.
        let box = element.getBoundingClientRect();
        if (node.isTextblock && node.content.size) {
          range.selectNodeContents(element);
          const ink = range.getBoundingClientRect();
          if (ink.width && ink.height) box = new DOMRect(ink.left, Math.min(ink.top, box.top), ink.width, Math.max(ink.bottom, box.bottom) - Math.min(ink.top, box.top));
        }
        if (!box.width || !box.height) return false;
        const across = Math.min(right, box.right) - Math.max(rect.left, box.left), down = Math.min(bottom, box.bottom) - Math.max(rect.top, box.top);
        // At least half of it down the box, and across as much as half of it or of the box: a line beside it is not in it.
        if (down >= box.height / 2 && across >= Math.min(box.width, rect.width) / 2) {
          blocks.push(id);
          // A question's number is printed before its first line's words, and is framed with them.
          if (node.isTextblock && /counter\(/.test(getComputedStyle(element, "::before").content)) {
            const line = element.getBoundingClientRect();
            box = new DOMRect(line.left, box.top, box.right - line.left, box.height);
          }
          bounds = bounds ? { left: Math.min(bounds.left, box.left), top: Math.min(bounds.top, box.top), right: Math.max(bounds.right, box.right), bottom: Math.max(bounds.bottom, box.bottom) }
            : { left: box.left, top: box.top, right: box.right, bottom: box.bottom };
        } else if (box.bottom <= rect.top + 2 && box.bottom > above && across > 0) { above = box.bottom; after = id; }
        return false;
      });
      // Room beside the words, little above and below them: lines are close, and the next one is not framed.
      const room = 4, edge = 1, found = bounds as { left: number; top: number; right: number; bottom: number } | null;
      return { blocks, after, bounds: found && { left: found.left - room, top: found.top - edge, width: found.right - found.left + room * 2, height: found.bottom - found.top + edge * 2 } };
    },
    documentFrameChoice: blocks => {
      if (!editor || editor.isDestroyed) return null;
      const selected = documentFrameReplacement(editor.state.doc, new Set(blocks));
      return selected.length ? { selected } : null;
    },
    sourceFramePlaced: (part, sourceId) => {
      if (!editor || editor.isDestroyed) return false;
      return !sourceFrameReplacement(editor.state.doc, placedAnchors(), [part], sourceId).unplaced;
    },
    placeDocumentCaret: ({ x, y }) => {
      if (!editor || editor.isDestroyed) return;
      const { view } = editor, found = view.posAtCoords({ left: x, top: y });
      if (!found) return;
      const { doc } = editor.state, inside = found.inside >= 0 ? doc.nodeAt(found.inside) : null;
      // A picture clicked is selected, as for a screenshot to replace it; anywhere else the caret goes there.
      const selection = inside && inside.isAtom && NodeSelection.isSelectable(inside) ? NodeSelection.create(doc, found.inside) : TextSelection.near(doc.resolve(found.pos));
      view.focus();
      view.dispatch(editor.state.tr.setSelection(selection));
    },
    documentCaretRect: () => {
      if (!editor || editor.isDestroyed || imageCaptureTarget().mode !== "insert") return null;
      const scroller = scrollerRef.current;
      if (!scroller) return null;
      try {
        const coords = editor.view.coordsAtPos(editor.state.selection.from);
        const view = scroller.getBoundingClientRect();
        return {
          left: coords.left - view.left + scroller.scrollLeft,
          top: coords.top - view.top + scroller.scrollTop,
          height: Math.max(16, Math.round(coords.bottom - coords.top))
        };
      } catch {
        return null;
      }
    },
    conversionPlaceFound: place => conversionPlacePosition(place) !== null,
    missingQuestionArea: (number, sourceId) => {
      if (!editor || editor.isDestroyed) return null;
      const { doc } = editor.state, nodes = new Map<string, ProseMirrorNode>();
      doc.descendants(node => { if (typeof node.attrs.id === "string") nodes.set(node.attrs.id, node); return true; });
      const questions = buildChalkLeeOutline(doc).flatMap(item => {
        const node = item.kind === "question" && item.number ? nodes.get(item.id) : undefined;
        return node ? [{ number: item.number!, ids: questionPartOf(node).ids }] : [];
      });
      return missingQuestionArea(placedAnchors(), questions, number, sourceId) ?? null;
    },
    printedBoxes: (page, sourceId) => {
      if (!editor || editor.isDestroyed) return [];
      // Of what the document still has: a block taken out may still be in what the conversion recorded.
      const present = new Set<string>();
      editor.state.doc.descendants(node => { if (typeof node.attrs.id === "string") present.add(node.attrs.id); return true; });
      return placedAnchors().flatMap(anchor => anchor.locator?.kind === "pdf" && anchor.locator.page === page && anchor.locator.box && anchor.sourceId === sourceId && present.has(anchor.nodeId) ? [anchor.locator.box as SourceBox] : []);
    },
    conversionPlaceRect: place => {
      if (!editor || editor.isDestroyed) return null;
      const position = conversionPlacePosition(place);
      const dom = position === null ? null : editor.view.nodeDOM(position), element = dom instanceof HTMLElement ? dom : dom?.parentElement;
      if (!element?.getClientRects().length) return null;
      element.scrollIntoView({ block: "center" });
      const box = element.getBoundingClientRect();
      return { left: box.left, top: box.top, width: box.width, height: box.height };
    },
    revealSourcePoint: (point, sourceId) => {
      if (!editor) return undefined;
      const order: string[] = [];
      editor.state.doc.descendants(node => { if (typeof node.attrs?.id === "string") order.push(node.attrs.id); return true; });
      const anchors = placedAnchors();
      const found = sourceNodeAt(anchors, point, order, sourceId);
      if (!found || !controller.revealSourceNode?.(found.nodeId)) return undefined;
      const place = withQuestionRegion(found, anchors, controller.questionParts?.(found.nodeId) ?? []);
      // Gone to by the original: telling the original about it again would only turn it back to the same place.
      lastSourcePlaceRef.current = `${place.nodeId}:${place.sourceId}:${place.page}:${JSON.stringify(place.region?.parts ?? null)}`;
      return place;
    },
    revealSourceNode: nodeId => {
      if (!editor || editor.isDestroyed) return false;
      // A block already in sight, as when scrolling with the original keeps the two level, is only marked.
      const exact = findChalkLeeConversionPlace(editor.state.doc, { nodeId }), scroller = scrollerRef.current;
      const dom = exact === null ? null : editor.view.nodeDOM(exact), rect = dom instanceof HTMLElement ? dom.getBoundingClientRect() : null;
      const frame = scroller?.getBoundingClientRect();
      if (exact !== null && rect && frame && rect.height > 0 && inSourceSight(rect.top, rect.bottom, frame.top, frame.bottom)) {
        editor.view.dispatch(chalkLeeNodeHighlightTransaction(editor.state, exact));
      } else if (!controller.revealConversionPlace?.({ nodeId })) return false;
      lastSourceNodesRef.current = selectionNodeIds(editor.state.selection).join(" ");
      return true;
    },
    questionParts: nodeId => {
      if (!editor || editor.isDestroyed) return [];
      const position = findChalkLeeConversionPlace(editor.state.doc, { nodeId });
      return position === null ? [] : questionParts(editor.state.doc, position, editor.state.doc.nodeAt(position));
    },
    documentTextBlocks: () => editor && !editor.isDestroyed ? documentTextBlocks(editor.state.doc) : [],
    nodeTops: ids => {
      const scroller = scrollerRef.current;
      if (!editor || editor.isDestroyed || !scroller) return ids.map(() => undefined);
      const positions = new Map(documentTextBlocks(editor.state.doc).map(block => [block.nodeId, block.position]));
      const frame = scroller.getBoundingClientRect();
      return ids.map(id => {
        const position = positions.get(id);
        const dom = position === undefined ? null : editor.view.nodeDOM(position), rect = dom instanceof HTMLElement ? dom.getBoundingClientRect() : null;
        // Hidden, as answers are while the teacher hides them.
        return rect?.height ? rect.top - frame.top + scroller.scrollTop : undefined;
      });
    },
    sourceScrollBlocks: sourceId => {
      const scroller = scrollerRef.current;
      if (!editor || editor.isDestroyed || !scroller) return [];
      const places = sourcePlacesByNode(archiveRef.current.document.provenance?.anchors ?? [], sourceId);
      if (!places.size) return [];
      const frame = scroller.getBoundingClientRect(), blocks: SourceScrollBlock[] = [];
      editor.state.doc.descendants((node, position) => {
        const place = typeof node.attrs?.id === "string" ? places.get(node.attrs.id) : undefined;
        if (!place) return true;
        const dom = editor.view.nodeDOM(position), rect = dom instanceof HTMLElement ? dom.getBoundingClientRect() : null;
        // Hidden, as answers are while the teacher hides them.
        if (!rect?.height) return true;
        const $position = editor.state.doc.resolve(position);
        let answer = node.type.name === "questionAnswer" || node.type.name === "questionAnalysis";
        for (let depth = $position.depth; depth > 0 && !answer; depth--) answer = ["questionAnswer", "questionAnalysis"].includes($position.node(depth).type.name);
        blocks.push({ y: rect.top - frame.top + scroller.scrollTop, page: place.page, ...(place.box ? { box: place.box } : {}), answer });
        return true;
      });
      return blocks;
    },
    layoutReport: () => editor && paperRef.current ? chalkLeeLayoutReport(paperRef.current, pageAppearanceRef.current, chalkLeeLayoutLabels(editor.state.doc)) : null,
    describeSelection: () => {
      if (!editor || editor.isDestroyed) return null;
      let page: number | null = null;
      try {
        const top = editor.view.coordsAtPos(editor.state.selection.from).top;
        const sheets = Array.from(paperRef.current?.querySelectorAll<HTMLElement>(".chalklee-paper-sheet") ?? []);
        sheets.forEach((sheet, index) => { if (sheet.getBoundingClientRect().top <= top + .5) page = index + 1; });
      } catch { /* not laid out yet */ }
      return { ...chalkLeeSelectionDescription(editor.state), page };
    },
    zoomIn: (point) => {
      setZoomMode("manual");
      zoomGestureAnchorRef.current = null;
      applyZoom(zoomRef.current + 10, point);
    },
    zoomOut: (point) => {
      setZoomMode("manual");
      zoomGestureAnchorRef.current = null;
      applyZoom(zoomRef.current - 10, point);
    },
    beginZoomGesture: (point) => {
      setZoomMode("manual");
      const scroller = scrollerRef.current;
      const paper = paperRef.current;
      zoomGestureAnchorRef.current = scroller && paper ? captureChalkLeeZoomAnchor(scroller, paper, point) : null;
    },
    setZoom: (value, point) => {
      setZoomMode("manual");
      applyZoom(value, point, zoomGestureAnchorRef.current);
    },
    endZoomGesture: () => { zoomGestureAnchorRef.current = null; },
    fitWidth: () => {
      zoomGestureAnchorRef.current = null;
      setZoomMode("fit-width");
      fitPageToWidth();
    },
    changePaperView: change => updatePaperView((view, present) => changePaperView(view, change, present)),
    showOutput: options => updatePaperView((view, present) => paperViewFromOptions(view, options, present)),
    setQuestionStripesVisible: setStripePreference,
    goToPage: (requestedPage) => {
      const scroller = scrollerRef.current;
      const paper = paperRef.current;
      if (!scroller || !paper) return;
      const page = Math.max(1, Math.min(pageMetricsRef.current.pageCount, Math.round(requestedPage)));
      const scrollerRect = scroller.getBoundingClientRect();
      const sheet = paper.querySelectorAll<HTMLElement>(".chalklee-paper-sheet")[page - 1];
      if (!sheet) return;
      const pageTopInScroll = scroller.scrollTop + sheet.getBoundingClientRect().top - scrollerRect.top;
      scroller.scrollTo({ top: Math.max(0, pageTopInScroll - 14), behavior: "smooth" });
    },
    revealQuestion,
    questionReplaceRequest: (questionId: string) => editor && !editor.isDestroyed ? chalkLeeQuestionReplaceRequest(editor.state, questionId) : null,
    knowledgeReplaceRequest: (knowledgeId: string) => {
      const span = knowledgeSpansRef.current.find(item => item.id === knowledgeId);
      return span ? { id: span.id, title: span.title, tags: [...span.tags] } : null;
    },
    revealConversionPlace: ({ question, page, nodeId, assetId, whole }) => {
      if (!editor) return false;
      // The picture or paragraph itself, while the teacher has it; else its question.
      const exact = findChalkLeeConversionPlace(editor.state.doc, { nodeId, assetId });
      // A note about a whole question, as its options left in its stem, selects the question the paragraph is in.
      const owner = exact !== null && whole ? (() => {
        const at = editor.state.doc.resolve(exact);
        for (let depth = at.depth; depth > 0; depth -= 1) {
          const node = at.node(depth);
          if (["question", "questionGroup"].includes(node.type.name) && typeof node.attrs.id === "string") return node.attrs.id as string;
        }
        return undefined;
      })() : undefined;
      if (owner) {
        editor.view.dispatch(chalkLeeNodeHighlightTransaction(editor.state, null));
        controller.goToOutline(owner);
        return true;
      }
      if (exact !== null) {
        // Marked before scrolling: an update after it would stop the smooth scroll where it started.
        editor.view.dispatch(chalkLeeNodeHighlightTransaction(editor.state, exact));
        const dom = editor.view.nodeDOM(exact), element = dom instanceof HTMLElement ? dom : dom?.parentElement;
        if (element?.getClientRects().length) { element.scrollIntoView({ block: "center", behavior: "smooth" }); return true; }
      }
      const heading = keptPageHeading(page);
      // A number can come again in one document, as in a workbook numbering each part from 1: of the questions with
      // it, the one converted from the page the place is on comes first.
      const pages = new Map((archiveRef.current.document.provenance?.anchors ?? []).flatMap(anchor => anchor.locator?.kind === "pdf" ? [[anchor.nodeId, anchor.locator.page] as const] : []));
      const first = (ids: string[]) => ids.find(candidate => page !== undefined && pages.get(candidate) === page) ?? ids[0];
      // Most questions are numbered by their place on the paper, so the number is the one the outline shows.
      let id = question ? first(buildChalkLeeOutline(editor.state.doc).flatMap(item => item.kind === "question" && item.number === question ? [item.id] : [])) : undefined;
      if (!id) {
        const found: string[] = [];
        editor.state.doc.descendants(node => {
          const matches = question ? ["question", "questionGroup"].includes(node.type.name) && node.attrs.number?.label === question
            : node.type.name === "heading" && node.textContent === heading;
          if (matches) found.push(node.attrs.id);
          return true;
        });
        id = first(found);
      }
      if (!id) return false;
      // A question answered at its blank has no height of its own; going to it as an outline item lands on the blank,
      // which is marked so it stands out in the passage around it.
      // A page kept as its image is found by its heading, which is in no question.
      const context = findChalkLeeQuestionContext(editor.state.doc, id);
      const blankId = context && editor.state.doc.nodeAt(context.position)?.attrs.sourceBlankId;
      let blank: number | null = null;
      if (typeof blankId === "string") editor.state.doc.descendants((node, position) => {
        if (blank === null && node.type.name === "blank" && node.attrs.id === blankId) blank = position;
        return blank === null;
      });
      // Marked before scrolling: an update after it would stop the smooth scroll where it started.
      editor.view.dispatch(chalkLeeNodeHighlightTransaction(editor.state, blank));
      controller.goToOutline(id);
      return true;
    },
    scrollElement: () => scrollerRef.current,
    selectForProperties: (kind, id, options) => {
      const scroller = scrollerRef.current;
      // A document in a tab behind the shown one has no part in the properties.
      if (!editor || !scroller?.getClientRects().length) return false;
      const view = scroller.getBoundingClientRect();
      if (kind === "knowledge") {
        const spans = knowledgeSpansRef.current;
        const firstOf = (span: ChalkLeeKnowledgePiece) => {
          let position = 0;
          for (let index = 0; index < span.from; index++) position += editor.state.doc.child(index).nodeSize;
          const dom = editor.view.nodeDOM(position);
          return dom instanceof HTMLElement ? dom : null;
        };
        const wanted = id ?? heldForPropertiesRef.current.knowledge;
        // The one asked for or selected last; else the first in view, the next one down, or the last above.
        const chosen = spans.find(span => span.id === wanted) ?? spans.find(span => {
          const rect = firstOf(span)?.getBoundingClientRect();
          return rect && rect.bottom > view.top && rect.top < view.bottom;
        }) ?? spans.find(span => (firstOf(span)?.getBoundingClientRect().top ?? -Infinity) >= view.bottom) ?? spans.at(-1);
        if (!chosen) return false;
        if (options?.quiet) { setHeldKnowledgeId(chosen.id); return true; }
        flushChalkLeePendingEditorDrafts(editor);
        const transaction = chalkLeeSelectKnowledgeTransaction(editor.state, chosen);
        if (transaction) editor.view.dispatch(transaction);
        setHeldKnowledgeId(chosen.id);
        const first = firstOf(chosen), rect = first?.getBoundingClientRect();
        if (first && rect && (rect.top < view.top || rect.top > view.bottom - 40)) first.scrollIntoView({ block: "start", behavior: "smooth" });
        return true;
      }
      const selector = kind === "box" ? ".chalklee-box[data-node-id]" : ".chalklee-question-object[data-node-id]";
      const found = (scope: ParentNode) => Array.from(scope.querySelectorAll<HTMLElement>(selector)).filter(element => element.getClientRects().length);
      const shown = (element: HTMLElement) => { const rect = element.getBoundingClientRect(); return Math.min(rect.bottom, view.bottom) - Math.max(rect.top, view.top); };
      // Showing at least half of itself, or filling half the view: not just the end of one scrolled past.
      const inView = (element: HTMLElement) => shown(element) >= Math.min(element.getBoundingClientRect().height, view.height) / 2;
      // The one asked for, else the one selected last while it is still on the paper.
      const wanted = id ?? heldForPropertiesRef.current[kind];
      let chosen = wanted ? found(scroller).find(element => element.dataset.nodeId === wanted) : undefined;
      if (!chosen) {
        // The topmost in view; a question begun above the view, as a passage, gives way to its own question in view.
        chosen = found(scroller).find(inView);
        while (kind === "question" && chosen && chosen.getBoundingClientRect().top < view.top) {
          const inner = found(chosen).find(inView);
          if (!inner) break;
          chosen = inner;
        }
        // Two long ones each showing a part of itself: the one showing more.
        chosen ??= found(scroller).filter(element => shown(element) > 0).sort((a, b) => shown(b) - shown(a))[0];
        // None in view, as over a long passage: the next one down the paper, else the last above.
        if (!chosen) {
          const all = found(scroller);
          chosen = all.find(element => element.getBoundingClientRect().top >= view.bottom) ?? all.at(-1);
        }
      }
      const chosenId = chosen?.dataset.nodeId;
      if (!chosen || !chosenId) return false;
      if (options?.quiet) {
        if (kind === "box" ? !findChalkLeeBox(editor.state.doc, chosenId) : !findChalkLeeQuestionContext(editor.state.doc, chosenId)) return false;
        (kind === "box" ? setHeldBoxId : setHeldQuestionId)(chosenId);
        return true;
      }
      // Scrolled to unless half of it shows already.
      const away = inView(chosen) ? undefined : chosen;
      if (kind === "box") {
        if (!findChalkLeeBox(editor.state.doc, chosenId)) return false;
        flushChalkLeePendingEditorDrafts(editor);
        const transaction = chalkLeeSelectBoxTransaction(editor.state, chosenId);
        if (transaction) editor.view.dispatch(transaction);
      } else {
        const question = findChalkLeeQuestionContext(editor.state.doc, chosenId);
        if (!question) return false;
        flushChalkLeePendingEditorDrafts(editor);
        editor.chain().setNodeSelection(question.position).run();
        editor.view.dom.dispatchEvent(new CustomEvent(CHALKLEE_REVEAL_QUESTION_EVENT, { detail: { id: chosenId } }));
      }
      away?.scrollIntoView({ block: "start", behavior: "smooth" });
      return true;
    },
    goToOutline: async (target) => {
      if (typeof target !== "string") return;
      const pending = editor && prepareOutlineTarget(editor, target);
      if (pending && !(await pending)) return;
      if (editor && findChalkLeeQuestionContext(editor.state.doc, target)) {
        flushChalkLeePendingEditorDrafts(editor);
        const question = findChalkLeeQuestionContext(editor.state.doc, target);
        if (question) {
          editor.chain().setNodeSelection(question.position).focus(undefined, { scrollIntoView: false }).run();
          editor.view.dom.dispatchEvent(new CustomEvent(CHALKLEE_REVEAL_QUESTION_EVENT, { detail: { id: target } }));
        }
      }
      const byId = (id: string) => Array.from(editor?.view.dom.querySelectorAll<HTMLElement>("[data-node-id]") ?? [])
        .find((candidate) => candidate.dataset.nodeId === id);
      const element = byId(target);
      if (element?.getClientRects().length) { element.scrollIntoView({ block: "start", behavior: "smooth" }); return; }
      // A passage question answered only at its blank (cloze, sentence completion) shows as that blank.
      const context = editor ? findChalkLeeQuestionContext(editor.state.doc, target) : null;
      const sourceBlankId = context ? editor!.state.doc.nodeAt(context.position)?.attrs.sourceBlankId : null;
      const blank = typeof sourceBlankId === "string" ? byId(sourceBlankId) : undefined;
      blank?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }), [addImageAsset, applyCapturedImage, applyZoom, askAssistant, conversionPlacePosition, editor, figureRedraws, filePath, frameGroups, fitPageToWidth, imageAssistantBinding, imageCaptureTarget, insertBasket, insertKnowledge, insertQuestions, present, placeFrameShots, placedAnchors, revealQuestion, setStripePreference, showSourceTargets, sourceFrame, sourcePlace, waitForPrintLayout]);

  useLayoutEffect(() => {
    // The preview pane publishes this controller only while its tab is active.
    if (!editor) return;
    onController(controller);
    return () => onController(null);
  }, [controller, editor, onController]);

  useLayoutEffect(() => {
    if (active) onState({ zoom, zoomMode, partialPages, currentPage: pageMetrics.currentPage, pageCount: paginationReady ? pageMetrics.pageCount : 0,
      paperView, solutionsPresent, notesPresent: hasQuestionNotes, aiMarksPresent: hasAiSolutions, answerSpacePresent: hasOwnAnswerSpace, showQuestionStripes: hasStripeChoice ? showStripes : undefined });
  }, [active, onState, pageMetrics, paginationReady, partialPages, paperView, solutionsPresent, hasQuestionNotes, hasAiSolutions, hasOwnAnswerSpace, showStripes, hasStripeChoice, zoom, zoomMode]);

  const page = pageStyle(layoutDocument, pageMetrics.pageCount);
  const { width: pageWidth, height: pageHeight } = pageSizePx(layoutDocument);
  const columnCount = chalkLeeColumnLayout(layoutDocument.appearance.page).count;
  const pageMarginTop = layoutDocument.appearance.page.marginsPt.top * 4 / 3;
  // Changing the page count updates the surface without invalidating inherited
  // styles for every text run and formula in the editor.
  const editorSurfaceStyle = useMemo(() => ({ clipPath: `var(--chalklee-mounted-pages, ${chalkLeePageContentClipPath(pageHeight, pageMarginTop, pageMetrics.pageCount)})` }),
    [pageHeight, pageMarginTop, pageMetrics.pageCount]);
  const pageBackground = useMemo(() => pageBackgroundStyle(layoutDocument, backgroundUrl), [layoutDocument, backgroundUrl]);
  const sheets = useMemo(() => Array.from({ length: Math.ceil(pageMetrics.pageCount / SHEETS_PER_BATCH) }, (_, index) => {
    const start = index * SHEETS_PER_BATCH;
    return <PaperSheets key={start} start={start} count={Math.min(SHEETS_PER_BATCH, pageMetrics.pageCount - start)}
      background={pageBackground} height={pageHeight} />;
  }), [pageMetrics.pageCount, pageBackground, pageHeight]);
  const { families: localFontFamilies, load: loadLocalFontFamilies } = useLocalFontFamilies();
  const activeTextStyle = editor?.getAttributes("textStyle") ?? {};
  const activeFontFamily = typeof activeTextStyle.fontFamily === "string" ? activeTextStyle.fontFamily : "";
  const activeFontSize = activeTextStyle.fontSizePt == null ? "" : String(activeTextStyle.fontSizePt);
  // Faces the document CSS sets on the whole page are what unmarked text shows in, so the font box names them.
  const pageFontFamilies = useMemo(() => chalkLeePaperFontFamilies(documentBody.fontFamilies, design?.css), [documentBody.fontFamilies, design?.css]);
  // The header, footer and contents follow a :root font that takes effect, as the body text does.
  const runningBody = useMemo(() => {
    const body = layoutDocument.appearance.body, fontFamilies = chalkLeePaperFontFamilies(body.fontFamilies, design?.css);
    return fontFamilies === body.fontFamilies ? body : { ...body, fontFamilies: [...fontFamilies] };
  }, [layoutDocument.appearance.body, design?.css]);
  // Thumbnails in the properties, of box styles and question numbers, draw their words in the paper's faces.
  useEffect(() => {
    if (!active) return;
    const faces = chalkLeePaperFontStyle(runningBody.fontFamilies);
    for (const host of [inspector.host, inspector.stylesHost]) {
      for (const name of [CHALKLEE_LATIN_FONT_VARIABLE, CHALKLEE_CHINESE_FONT_VARIABLE]) host?.style.setProperty(name, faces[name]);
    }
  }, [active, inspector.host, inspector.stylesHost, runningBody.fontFamilies]);
  // What the font box shows for the caret: the script it is on, as Word tells them apart, and the face of its paragraph,
  // which unmarked text shows: a heading given a face for every heading of its level, a template's heading look, a box
  // set in 楷体. Read as the caret moves, which renders nothing else: kept only when it changes, so typing renders
  // nothing new either.
  const [caretFace, setCaretFace] = useState<{ script: "chinese" | "latin"; block: string[] | null; style: string }>({ script: "chinese", block: null, style: "" });
  useEffect(() => {
    const keep = (next: { script: "chinese" | "latin"; block: string[] | null; style: string }) => setCaretFace(current =>
      current.script === next.script && current.style === next.style && current.block?.join() === next.block?.join() ? current : next);
    if (!editor || !caretPlaced) { keep({ script: "chinese", block: null, style: "" }); return; }
    let lastBlock: Element | null | undefined, lastFaces: string[] | null = null;
    const sync = () => {
      if (editor.isDestroyed) return;
      const { doc, selection } = editor.state, { $from } = selection;
      const selectedText = selection.empty ? "" : doc.textBetween(selection.from, selection.to, " ");
      const beforeText = $from.parent.isTextblock ? $from.parent.textBetween(0, $from.parentOffset, " ") : "";
      const afterText = $from.parent.isTextblock ? $from.parent.textBetween($from.parentOffset, $from.parent.content.size, " ") : "";
      const dom = $from.depth > 0 ? editor.view.nodeDOM($from.before($from.depth)) : null;
      const block = dom instanceof HTMLElement && dom.isConnected ? dom : null;
      if (block !== lastBlock) {
        lastBlock = block;
        const own = block ? getComputedStyle(block).fontFamily : "";
        lastFaces = own && own !== getComputedStyle(editor.view.dom).fontFamily ? own.split(",").map(name => name.trim().replace(/^(['"])(.*)\1$/, "$2")).filter(Boolean) : null;
      }
      keep({ script: chalkLeeTextFontScript(beforeText, afterText, selectedText), block: lastFaces, style: JSON.stringify(editor.getAttributes("textStyle")) });
    };
    // A transaction can emit both events before React commits the updated paper. Read its
    // computed font once after that paint so a toolbar update never forces layout mid-edit.
    let frame = 0, timer = 0;
    const schedule = () => {
      if (!frame && !timer) frame = requestAnimationFrame(() => {
        frame = 0;
        timer = window.setTimeout(() => { timer = 0; sync(); }, 0);
      });
    };
    schedule();
    editor.on("selectionUpdate", schedule);
    editor.on("update", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      editor.off("selectionUpdate", schedule);
      editor.off("update", schedule);
    };
  }, [editor, caretPlaced, design?.css, pageFontFamilies]);
  const caretFontFamilies = caretFace.block ?? pageFontFamilies;
  const defaultFontFamily = caretFontFamilies.join(", ");
  const selectionFontScript = caretFace.script;
  const { options: fontFamilyOptions, selectedValue: displayedFontFamily } = useMemo(
    () => chalkLeeFontFamilyOptions(caretFontFamilies, activeFontFamily, localFontFamilies, selectionFontScript),
    [caretFontFamilies, activeFontFamily, localFontFamilies, selectionFontScript]
  );
  const defaultFontSize = String(documentBody.fontSizePt);
  const displayedFontSize = activeFontSize || defaultFontSize;
  const fontSizeOptions = Array.from(new Set([defaultFontSize, ...CHALKLEE_FONT_SIZE_PRESETS.map(String), displayedFontSize]))
    .sort((left, right) => Number(left) - Number(right));
  const activeTextColor = typeof activeTextStyle.color === "string" ? normalizeToolbarColor(activeTextStyle.color) : null;
  const activeHighlightColor = typeof activeTextStyle.backgroundColor === "string" ? normalizeToolbarColor(activeTextStyle.backgroundColor) : null;
  const activeBlock = editor ? currentTextBlock(editor) : null;
  const toolbarAlignment = editor ? activeTextAlignment(editor) : lastAlignmentAction;
  const markActive = (mark: string) => Boolean(caretPlaced && editor?.isActive(mark));
  const additionalFontStyleActive = ["italic", "underline", "strike", "superscript", "subscript"].some(markActive);
  const activeLineHeight = activeBlock?.attrs.lineHeight == null
    ? ""
    : String(activeBlock.attrs.lineHeight);
  const toolbarOverflowHiddenSet = useMemo(() => new Set(toolbarOverflowHidden), [toolbarOverflowHidden]);
  const collapsedTriggerLevel: Partial<Record<ChalkLeeToolbarOverflowItem, number>> = { alignment: 1, indent: 2, fontSettings: 3 };
  const toolbarSlot = (id: ChalkLeeToolbarOverflowItem, children: React.ReactNode, panelEligible = true) => {
    const triggerLevel = collapsedTriggerLevel[id];
    const levelHidden = triggerLevel != null && toolbarCollapseLevel < triggerLevel;
    return (
      <ChalkLeeToolbarOverflowSlot
        id={id}
        hidden={toolbarOverflowHiddenSet.has(id) || levelHidden}
        panelEligible={panelEligible && !levelHidden}
        menuOpen={overflowMenuOpen}
        host={overflowHost}
      >{children}</ChalkLeeToolbarOverflowSlot>
    );
  };
  // Flat variants fill the second row when their collapsed trigger overflows.
  const flatSlot = (id: ChalkLeeToolbarFlatItem, counterpart: ChalkLeeToolbarOverflowItem, flatThroughLevel: number, children: React.ReactNode) => (
    <ChalkLeeToolbarOverflowSlot
      id={id}
      hidden={toolbarCollapseLevel > flatThroughLevel}
      panelEligible={toolbarCollapseLevel === 3 && toolbarOverflowHiddenSet.has(counterpart)}
      menuOpen={overflowMenuOpen}
      host={overflowHost}
    >{children}</ChalkLeeToolbarOverflowSlot>
  );
  const noticeHasError = Boolean(editorNotice && /(?:失败|失效|未插入|无法|错误|未记录)/.test(editorNotice));
  return (
    <section className="chalklee-editor-pane">
      {outputAction ? <DocumentOutputDialog action={outputAction}
        view={outputDialogOpenedRef.current ?? paperView}
        paired={outputPairedRef.current}
        solutionsPresent={outputDialogSolutions}
        withNotes={hasQuestionNotes}
        withAiMarks={hasAiSolutions}
        withAnswerSpace={hasOwnAnswerSpace}
        pageCount={paginationReady ? pageMetrics.pageCount : undefined}
        currentPage={paginationReady ? pageMetrics.currentPage : undefined}
        note={outputAction === "docx" && editor && chalkLeeWordLeavesOutLook(editor.state.doc.attrs) ? "Word 只保留内容和基础样式，完整外观请导出 PDF。" : null}
        onView={view => updatePaperView(() => view)}
        onClose={() => {
          // Cancelled: the paper shows as it did before.
          const opened = outputDialogOpenedRef.current;
          if (opened) updatePaperView(() => opened);
          outputDialogOpenedRef.current = null;
          setOutputAction(null);
        }} onConfirm={(options, choice) => {
          outputDialogOpenedRef.current = null;
          if (outputAction === "pdf" || outputAction === "docx") outputPairedRef.current = choice.pair;
          setOutputAction(null);
          if (outputAction === "print") void printDocument(options);
          else if (outputAction === "docx") void exportDocx(options);
          else if (outputAction === "md") void exportMarkdown(options);
          else void exportPdf(options);
        }} /> : null}
      {active && editor && subjectQuestion && inspector.selectionTab !== "box" && inspector.selectionTab !== "knowledge" && inspector.host && inspector.propertiesVisible ? inspectorPortal(
        <ChalkLeeQuestionProperties
          key={subjectQuestion.id}
          editor={editor}
          context={subjectQuestion}
          typeCourse={typeCourse}
          paperContext={paperContext}
        />
      ) : null}
      {active && editor && subjectPaperElement && !paperElementPageClosed && inspector.propertiesVisible ? (
        <InspectorSubpage page="document" title={CHALKLEE_PAPER_ELEMENT_NAMES[subjectPaperElement]} paperElement onBack={() => setPaperElementPageClosed(true)}>
          <ChalkLeePaperElementProperties key={subjectPaperElement} editor={editor} layout={layout} element={subjectPaperElement} onPreview={setPaperStylePreview} />
        </InspectorSubpage>
      ) : null}
      {active && editor && subjectKnowledge && inspector.selectionTab === "knowledge" && inspector.host && inspector.propertiesVisible ? inspectorPortal(
        <ChalkLeeKnowledgeProperties key={subjectKnowledge.id} piece={subjectKnowledge} paperGrades={paperContext.grades}
          onChange={patch => changeKnowledge(subjectKnowledge.id, patch)} onDismiss={() => dismissKnowledge(subjectKnowledge)} />
      ) : null}
      {active && editor && subjectBoxId && inspector.selectionTab === "box" && inspector.host && inspector.propertiesVisible ? inspectorPortal(
        <ChalkLeeBoxProperties key={subjectBoxId} editor={editor} boxId={subjectBoxId}
          onPreview={style => setBoxStylePreview(style ? { boxId: subjectBoxId, style } : null)} onNotice={setEditorNotice} />
      ) : null}
      {active && editor && editor.isEditable && inspector.stylesHost && inspector.propertiesVisible ? stylesPortal(
        <ChalkLeeDocumentStyles editor={editor} design={design} layout={layout} body={documentBody} documentBody={bodyAppearance} defaultFonts={defaultBodyFonts} onBodyChange={changeBody} looks={layoutSample ? undefined : looks} hasQuestions={hasQuestions}
          open={openDocumentStyles} onOpenChange={isSample ? openTemplateStylePart : setOpenDocumentStyles}
          onHeadingPreview={css => setLookPreview(css === null ? null : { css })}
          onNumberingPreview={numbering => setPaperStylePreview(numbering ? { element: "questionNumbering", style: numbering } : null)}
          onNotice={setEditorNotice}
          templateBoxes={templateBoxes}
          openBoxId={openTemplateBoxId}
          onOpenBoxChange={openTemplateBox}
          onHoverBox={hoverTemplateBox}
          onBoxPreview={(boxId, style) => setBoxStylePreview(style ? { boxId, style } : null)}
          onAddTemplateBox={isSample ? addTemplateBox : undefined}
          onRenameTemplateBox={isSample ? renameTemplateBox : undefined}
          onDeleteTemplateBox={isSample ? deleteTemplateBox : undefined}
          onChangeTemplateBoxKeywords={isSample ? changeTemplateBoxKeywords : undefined} />
      ) : null}
      {showToolbar && !isSample ? <div
        ref={toolbarRef}
        className="chalklee-editor-toolbar"
        role="toolbar"
        aria-label="ChalkLee 编辑工具栏"
        data-overflow-hidden={toolbarOverflowHidden.join(" ")}
        onKeyDown={(event) => {
          const panel = (event.target as HTMLElement).closest(".chalklee-toolbar-overflow-panel");
          if (!panel) return;
          if (event.target instanceof HTMLInputElement || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
          if ((event.target as HTMLElement).closest('[role="menu"], [role="listbox"], [role="dialog"]')) return;
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          const controls = Array.from(panel.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)"))
            .filter(element => element.getClientRects().length && !element.closest("[popover]"));
          if (!controls.length) return;
          event.preventDefault();
          const index = controls.indexOf(event.target as HTMLElement);
          const next = event.key === "Home" ? 0 : event.key === "End" ? controls.length - 1
            : (index + (event.key === "ArrowLeft" ? -1 : 1) + controls.length) % controls.length;
          controls[next]?.focus({ preventScroll: true });
        }}
      >
        <div ref={toolbarRowRef} className="chalklee-toolbar-primary-row">
        <div className="chalklee-toolbar-group chalklee-toolbar-file-group">
          <SaveSplitControl menuRef={saveMenuRef} open={saveMenuOpen} saving={saving} dirty={isSample ? sampleChanged : dirty} failed={saveFailed}
            message={isSample && !saving && !saveFailed ? sampleChanged ? "模板有未保存的修改" : "模板没有新的修改" : saveMessage} autoSave={autoSaveEnabled}
            onSave={() => {
              setSaveMenuOpen(false);
              void save("manual");
            }}
            onToggle={() => {
              setSaveMenuOpen((value) => !value);
              setInsertMenuOpen(false);
              setFormatMenuOpen(false);
              setTextColorMenuOpen(false);
              setHighlightColorMenuOpen(false);
              setIndentMenuOpen(false);
              setAlignmentMenuOpen(false);
              setOverflowMenuOpen(false);
            }}
            onAutoSave={(nextValue) => {
              autoSaveEnabledRef.current = nextValue;
              setAutoSaveEnabled(nextValue);
              writeChalkLeeAutoSavePreference(nextValue);
              if (dirtyRef.current && !savingRef.current && !saveFailed) {
                setSaveMessage(nextValue ? "等待自动保存…" : "有未保存更改");
              }
            }} />
          <AppSelect className="chalklee-export-select" value="" label="导出" placeholder="导出" menuWidth="fit"
            disabled={!editor || exportingPdf || exportingDocx || exportingMd || printing}
            title={exportingPdf || exportingDocx || exportingMd ? "生成中" : "导出"}
            triggerIcon={<FileDown size={15} />}
            options={[{ value: "pdf", label: "PDF 文档" }, { value: "docx", label: "Word 文档（.docx）" }, { value: "md", label: "Markdown（.md）" }]}
            onChange={format => openOutputDialog(format === "docx" || format === "md" ? format : "pdf")} />
          <button type="button" className="chalklee-print-button" disabled={!editor || exportingPdf || exportingDocx || exportingMd || printing} title="打印（⌘/Ctrl + P）" onClick={() => openOutputDialog("print")}><Printer size={15} /><span>打印</span></button>
        </div>
        <div className="chalklee-toolbar-group chalklee-toolbar-history-group">
          <i className="chalklee-toolbar-separator" aria-hidden="true" />
          <ToolbarButton label="撤销" disabled={!editor?.can().undo()} active={false} onClick={() => editor?.chain().focus().undo().run()}><Undo2 size={15} /></ToolbarButton>
          <ToolbarButton label="重做" disabled={!editor?.can().redo()} active={false} onClick={() => editor?.chain().focus().redo().run()}><Redo2 size={15} /></ToolbarButton>
        </div>
        <div className="chalklee-toolbar-group chalklee-toolbar-add-group">
          <i className="chalklee-toolbar-separator" data-toolbar-sep="add" />
          {toolbarSlot("add", (
          <div ref={insertMenuRef} className="chalklee-insert-menu">
            <button type="button" className="chalklee-add-question" aria-label="插入内容" aria-haspopup="menu" aria-expanded={insertMenuOpen} title="插入内容" onMouseDown={(event) => event.preventDefault()} onClick={(event) => {
              insertMenuByKeyboardRef.current = event.detail === 0;
              setInsertMenuOpen((value) => !value);
              setSaveMenuOpen(false);
              setFormatMenuOpen(false);
              setTextColorMenuOpen(false);
              setHighlightColorMenuOpen(false);
              setIndentMenuOpen(false);
              setAlignmentMenuOpen(false);
            }}><Plus size={15} /></button>
            {insertMenuOpen ? (
              <div className="chalklee-insert-popover chalklee-insert-panel" role="menu" aria-label="插入内容" onKeyDown={(event) => {
                const next = chalkLeeMenuGridKeyTarget(event.currentTarget, event.target as Element, event.key);
                if (!next) return;
                event.preventDefault();
                next.focus();
              }} onBlur={(event) => {
                if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) setInsertMenuOpen(false);
              }}>
                {tableSizePicking ? <ChalkLeeTableSizePicker
                  onBack={() => setTableSizePicking(false)}
                  onPick={(rows, columns) => {
                    setTableSizePicking(false);
                    insertTable(rows, columns);
                  }} /> : <ChalkLeeInsertGrid itemRole="menuitem" imageBusy={insertingImage} onPick={(command) => executeInsertCommand(command)} />}
              </div>
            ) : null}
          </div>
          ))}
        </div>
        <div className="chalklee-toolbar-group chalklee-toolbar-block-style-group">
          <i className="chalklee-toolbar-separator" data-toolbar-sep="blockStyle" />
          {toolbarSlot("blockStyle", (<>
            <AppSelect
              className="chalklee-block-style-select"
              label="段落类型"
              title={`段落类型：正文、题目或列表；${blockStyleKey(1)}~${blockStyleKey(6)} 直接把选中的段落设为标题 ${blockStyleKey(0)} 设回正文`}
              menuWidth={handHeading ? "fit" : 108}
              disabled={!editor || !chalkLeeCanSetBlockStyle(editor.state)}
              value={editor ? chalkLeeActiveBlockStyle(editor.state) : "paragraph"}
              onChange={value => {
                if (value === HEADING_LOOK_EVERYWHERE) { headingLookEverywhere(); return; }
                if (editor) setSelectedBlockStyle(editor, value);
                if (!saveFailed) setEditorNotice(null);
              }}
              onOpen={() => {
                setSaveMenuOpen(false); setInsertMenuOpen(false); setFormatMenuOpen(false);
                setTextColorMenuOpen(false); setHighlightColorMenuOpen(false); setIndentMenuOpen(false); setAlignmentMenuOpen(false);
              }}
              options={[
                { value: "paragraph", label: "正文", meta: blockStyleKey(0), title: `把选中的段落设回正文（${blockStyleKey(0)}）` },
                { value: "question", label: "题目", disabled: !editor || !chalkLeeCanSetBlockStyle(editor.state, "question") },
                { value: "ordered", label: "有序列表" }, { value: "bullet", label: "无序列表" },
                ...[1, 2, 3, 4, 5, 6].map(level => ({
                  value: `heading-${level}`, label: `标题 ${level}`, meta: blockStyleKey(level),
                  title: `把选中的段落设为标题 ${level}（${blockStyleKey(level)}）`,
                  disabled: !editor || !chalkLeeCanSetBlockStyle(editor.state, `heading-${level}`)
                })),
                ...handHeading ? [{ value: HEADING_LOOK_EVERYWHERE, label: `所有标题 ${handHeading.level} 都改成这样`, group: "", action: true }] : []
              ]}
            />
            <ChalkLeeLineSteps target={lineTargetKey} lineHeight={lineTargetHeight} onStep={stepLineHeight} />
            <ToolbarButton label="段落类型清单" active={typeCoverageOpen} disabled={!editor} onClick={() => setTypeCoverageOpen(true)}><ListChecks size={15} /></ToolbarButton>
            <ToolbarButton label="整理文档" active={formatBasesOpen} disabled={!editor} onClick={() => setFormatBasesOpen(true)}><Wand2 size={15} /></ToolbarButton>
            <ToolbarButton label="另存为模板" active={Boolean(saveTemplateLayout)} disabled={!editor} onClick={openSaveTemplate}><Save size={15} /></ToolbarButton>
          </>))}
        </div>
        <div className="chalklee-toolbar-group chalklee-toolbar-font-family-group">
          <i className="chalklee-toolbar-separator" data-toolbar-sep="fontFamily" />
          {toolbarSlot("fontFamily", (
          <ChalkLeeToolbarCombo
            className="chalklee-font-family"
            label="字体类型"
            value={displayedFontFamily}
            options={fontFamilyOptions}
            disabled={!editor}
            renderOptionStyle={(option) => ({ fontFamily: option.value })}
            onOpen={() => {
              loadLocalFontFamilies();
              setSaveMenuOpen(false);
              setInsertMenuOpen(false);
              setFormatMenuOpen(false);
              setTextColorMenuOpen(false);
              setHighlightColorMenuOpen(false);
              setIndentMenuOpen(false);
              setAlignmentMenuOpen(false);
            }}
            onCommit={(value) => {
              if (!editor) return;
              const { choice, script } = chalkLeeFontChoice(value, fontFamilyOptions, defaultFontFamily);
              setTextFontFamily(editor, choice, script);
            }}
          />
          ))}
        </div>
        <div className="chalklee-toolbar-group chalklee-toolbar-text-group">
          <i className="chalklee-toolbar-separator" data-toolbar-sep="text" />
          {toolbarSlot("fontSize", (
          <ChalkLeeToolbarCombo
            className="chalklee-font-size"
            label="字体大小"
            value={displayedFontSize}
            options={fontSizeOptions.map((value) => ({ value, label: value }))}
            disabled={!editor}
            inputMode="decimal"
            onOpen={() => {
              setSaveMenuOpen(false);
              setInsertMenuOpen(false);
              setFormatMenuOpen(false);
              setTextColorMenuOpen(false);
              setHighlightColorMenuOpen(false);
              setIndentMenuOpen(false);
              setAlignmentMenuOpen(false);
            }}
            onCommit={(value) => {
              const size = normalizeChalkLeeFontSize(value);
              if (editor && size != null) setTextStyleAttribute(editor, "fontSizePt", size);
            }}
          />
          ))}
          {toolbarSlot("bold", (
          <ToolbarButton label="加粗" active={Boolean(caretPlaced && editor && chalkLeeBoldActive(editor.state))} onClick={() => editor?.chain().focus().command(({ state, dispatch }) => chalkLeeToggleBold(state, dispatch)).run()}><Bold size={15} /></ToolbarButton>
          ))}
          {flatSlot("italic", "fontSettings", 2, (
            <ToolbarButton label="斜体" active={markActive("italic")} disabled={!editor} onClick={() => editor?.chain().focus().toggleItalic().run()}><Italic size={15} /></ToolbarButton>
          ))}
          {flatSlot("underline", "fontSettings", 2, (
            <ToolbarButton label="下划线" active={markActive("underline")} disabled={!editor} onClick={() => editor?.chain().focus().toggleUnderline().run()}><UnderlineIcon size={15} /></ToolbarButton>
          ))}
          {flatSlot("strike", "fontSettings", 2, (
            <ToolbarButton label="删除线" active={markActive("strike")} disabled={!editor} onClick={() => editor?.chain().focus().toggleStrike().run()}><Strikethrough size={15} /></ToolbarButton>
          ))}
          {flatSlot("superscript", "fontSettings", 2, (
            <ToolbarButton label="上标" active={markActive("superscript")} disabled={!editor} onClick={() => editor?.chain().focus().toggleSuperscript().run()}><SuperscriptIcon size={15} /></ToolbarButton>
          ))}
          {flatSlot("subscript", "fontSettings", 2, (
            <ToolbarButton label="下标" active={markActive("subscript")} disabled={!editor} onClick={() => editor?.chain().focus().toggleSubscript().run()}><SubscriptIcon size={15} /></ToolbarButton>
          ))}
          {toolbarSlot("fontSettings", (
          <div ref={formatMenuRef} className="chalklee-font-settings-menu">
            <button
              type="button"
              className={`chalklee-font-settings-trigger${formatMenuOpen || additionalFontStyleActive ? " active" : ""}`}
              title="更多字体设置"
              aria-label="更多字体设置"
              aria-haspopup="menu"
              aria-expanded={formatMenuOpen}
              aria-pressed={additionalFontStyleActive}
              disabled={!editor}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setFormatMenuOpen((value) => !value);
                setSaveMenuOpen(false);
                setInsertMenuOpen(false);
                setTextColorMenuOpen(false);
                setHighlightColorMenuOpen(false);
                setIndentMenuOpen(false);
                setAlignmentMenuOpen(false);
              }}
            ><Type size={15} className="chalklee-font-settings-icon" aria-hidden="true" /><ChevronDown size={12} /></button>
            {formatMenuOpen && editor ? (
              <div className="chalklee-font-settings-popover" role="menu" aria-label="更多字体设置">
                <FontSettingMenuItem label="斜体" active={markActive("italic")} icon={<Italic size={15} />} onClick={() => editor.chain().focus().toggleItalic().run()} />
                <FontSettingMenuItem label="下划线" active={markActive("underline")} icon={<UnderlineIcon size={15} />} onClick={() => editor.chain().focus().toggleUnderline().run()} />
                <FontSettingMenuItem label="删除线" active={markActive("strike")} icon={<Strikethrough size={15} />} onClick={() => editor.chain().focus().toggleStrike().run()} />
                <FontSettingMenuItem label="上标" active={markActive("superscript")} icon={<SuperscriptIcon size={15} />} onClick={() => editor.chain().focus().toggleSuperscript().run()} />
                <FontSettingMenuItem label="下标" active={markActive("subscript")} icon={<SubscriptIcon size={15} />} onClick={() => editor.chain().focus().toggleSubscript().run()} />
              </div>
            ) : null}
          </div>
          ), false)}
        </div>
        <div className="chalklee-toolbar-group chalklee-toolbar-color-group">
          <i className="chalklee-toolbar-separator" data-toolbar-sep="color" />
          {toolbarSlot("textColor", (
          <div ref={textColorMenuRef} className="chalklee-toolbar-color-menu">
            <div className={`chalklee-toolbar-color-control${textColorMenuOpen ? " active" : ""}`}>
              <button
                type="button"
                className="chalklee-text-color-trigger"
                title="应用文字颜色"
                aria-label="应用文字颜色"
                disabled={!editor}
                style={{ "--chalklee-text-color": penTextColor } as React.CSSProperties}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => editor && setTextStyleAttribute(editor, "color", penTextColor === "#000000" ? null : penTextColor)}
              ><span aria-hidden="true">A</span></button>
              <button
                type="button"
                className="chalklee-toolbar-color-caret"
                title="文字颜色选项"
                aria-label="文字颜色选项"
                aria-haspopup="dialog"
                aria-expanded={textColorMenuOpen}
                disabled={!editor}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setTextColorMenuOpen((value) => !value);
                  setSaveMenuOpen(false);
                  setInsertMenuOpen(false);
                  setFormatMenuOpen(false);
                  setHighlightColorMenuOpen(false);
                  setIndentMenuOpen(false);
                  setAlignmentMenuOpen(false);
                }}
              ><ChevronDown size={12} /></button>
            </div>
            {textColorMenuOpen && editor ? (
              <ChalkLeeTextColorPalette current={activeTextColor} onPick={(color) => {
                setPenTextColor(color ?? "#000000");
                setTextStyleAttribute(editor, "color", !color || color === "#000000" ? null : color);
                setTextColorMenuOpen(false);
              }} />
            ) : null}
          </div>
          ))}
          {toolbarSlot("highlight", (
          <div ref={highlightColorMenuRef} className="chalklee-toolbar-color-menu">
            <div className={`chalklee-toolbar-color-control${highlightColorMenuOpen ? " active" : ""}`}>
              <button
                type="button"
                className={`chalklee-highlight-color-trigger${activeHighlightColor ? " active" : ""}`}
                title="应用高亮颜色"
                aria-label="应用高亮颜色"
                aria-pressed={Boolean(activeHighlightColor)}
                disabled={!editor}
                style={{ "--chalklee-highlight-color": penHighlightColor } as React.CSSProperties}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => editor && setTextStyleAttribute(
                  editor,
                  "backgroundColor",
                  activeHighlightColor === penHighlightColor ? null : penHighlightColor
                )}
              ><span className="chalklee-highlight-color-icon" aria-hidden="true"><Highlighter size={14} /></span></button>
              <button
                type="button"
                className="chalklee-toolbar-color-caret"
                title="高亮颜色选项"
                aria-label="高亮颜色选项"
                aria-haspopup="dialog"
                aria-expanded={highlightColorMenuOpen}
                disabled={!editor}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setHighlightColorMenuOpen((value) => !value);
                  setSaveMenuOpen(false);
                  setInsertMenuOpen(false);
                  setFormatMenuOpen(false);
                  setTextColorMenuOpen(false);
                  setIndentMenuOpen(false);
                  setAlignmentMenuOpen(false);
                }}
              ><ChevronDown size={12} /></button>
            </div>
            {highlightColorMenuOpen && editor ? (
              <ChalkLeeHighlightColorPalette current={activeHighlightColor} onPick={(color) => {
                if (color) setPenHighlightColor(color);
                setTextStyleAttribute(editor, "backgroundColor", color);
                setHighlightColorMenuOpen(false);
              }} />
            ) : null}
          </div>
          ))}
        </div>
        <div className="chalklee-toolbar-group chalklee-toolbar-list-group">
          <i className="chalklee-toolbar-separator" data-toolbar-sep="list" />
          {toolbarSlot("bulletList", (
          <ToolbarButton label="无序列表" active={activeListType(editor, "bullet")} onClick={() => {
            if (editor) toggleSelectedListType(editor, "bullet");
            if (!saveFailed) setEditorNotice(null);
          }}><List size={15} /></ToolbarButton>
          ))}
          {toolbarSlot("orderedList", (
          <ToolbarButton label="有序列表" active={activeListType(editor, "ordered")} onClick={() => {
            if (editor) toggleSelectedListType(editor, "ordered");
            if (!saveFailed) setEditorNotice(null);
          }}><ListOrdered size={15} /></ToolbarButton>
          ))}
        </div>
        <div className="chalklee-toolbar-group chalklee-toolbar-paragraph-group">
          <i className="chalklee-toolbar-separator" data-toolbar-sep="paragraph" />
          {toolbarSlot("lineHeight", (
          <LineHeightMenu editor={editor} activeLineHeight={activeLineHeight} />
          ))}
          <span className="chalklee-toolbar-item chalklee-toolbar-sub-separator" data-toolbar-item="lineIndentDivider" hidden={toolbarCollapseLevel > 1} aria-hidden="true" />
          {flatSlot("indentIncrease", "indent", 1, (
            <ToolbarButton label="增加缩进" active={false} disabled={!editor} onClick={() => {
              setLastIndentAction("increase");
              if (editor) adjustSelectedBlockIndent(editor, 18);
            }}><IndentIncrease size={15} /></ToolbarButton>
          ))}
          {flatSlot("indentDecrease", "indent", 1, (
            <ToolbarButton label="减少缩进" active={false} disabled={!editor} onClick={() => {
              setLastIndentAction("decrease");
              if (editor) adjustSelectedBlockIndent(editor, -18);
            }}><IndentDecrease size={15} /></ToolbarButton>
          ))}
          <span className="chalklee-toolbar-item chalklee-toolbar-sub-separator" data-toolbar-item="indentAlignDivider" hidden={toolbarCollapseLevel > 1} aria-hidden="true" />
          {toolbarSlot("indent", (
          <ToolbarSplitMenu
            menuRef={indentMenuRef}
            open={indentMenuOpen}
            label={lastIndentAction === "increase" ? "增加缩进" : "减少缩进"}
            icon={lastIndentAction === "increase" ? <IndentIncrease size={15} /> : <IndentDecrease size={15} />}
            disabled={!editor}
            onMainClick={() => editor && adjustSelectedBlockIndent(editor, lastIndentAction === "increase" ? 18 : -18)}
            onToggle={() => {
              setIndentMenuOpen((value) => !value);
              setSaveMenuOpen(false);
              setAlignmentMenuOpen(false);
              setFormatMenuOpen(false);
              setInsertMenuOpen(false);
              setTextColorMenuOpen(false);
              setHighlightColorMenuOpen(false);
            }}
          >
            <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => {
              setLastIndentAction("increase");
              if (editor) adjustSelectedBlockIndent(editor, 18);
              setIndentMenuOpen(false);
            }}><IndentIncrease size={15} /><span>增加缩进</span></button>
            <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => {
              setLastIndentAction("decrease");
              if (editor) adjustSelectedBlockIndent(editor, -18);
              setIndentMenuOpen(false);
            }}><IndentDecrease size={15} /><span>减少缩进</span></button>
          </ToolbarSplitMenu>
          ), false)}
          {(["left", "center", "right", "justify"] as const).map((alignment) => flatSlot(
            `align${alignment[0].toUpperCase()}${alignment.slice(1)}` as ChalkLeeToolbarFlatItem,
            "alignment",
            0,
            <ToolbarButton key={alignment} label={alignmentLabel(alignment)} active={isTextAligned(editor, alignment)} disabled={!editor} onClick={() => {
              setLastAlignmentAction(alignment);
              if (editor) setTextAlignment(editor, alignment);
            }}>{alignmentIcon(alignment)}</ToolbarButton>
          ))}
          {toolbarSlot("alignment", (
          <ToolbarSplitMenu
            menuRef={alignmentMenuRef}
            open={alignmentMenuOpen}
            label={alignmentLabel(toolbarAlignment)}
            icon={alignmentIcon(toolbarAlignment)}
            disabled={!editor}
            onMainClick={() => editor && setTextAlignment(editor, toolbarAlignment)}
            onToggle={() => {
              setAlignmentMenuOpen((value) => !value);
              setSaveMenuOpen(false);
              setIndentMenuOpen(false);
              setFormatMenuOpen(false);
              setInsertMenuOpen(false);
              setTextColorMenuOpen(false);
              setHighlightColorMenuOpen(false);
            }}
          >
            {(["left", "center", "right", "justify"] as const).map((alignment) => (
              <button key={alignment} type="button" className={isTextAligned(editor, alignment) ? "active" : ""} onMouseDown={(event) => event.preventDefault()} onClick={() => {
                setLastAlignmentAction(alignment);
                if (editor) setTextAlignment(editor, alignment);
                setAlignmentMenuOpen(false);
              }}>
                {alignmentIcon(alignment)}
                <span>{alignmentLabel(alignment)}</span>
              </button>
            ))}
          </ToolbarSplitMenu>
          ), false)}
        </div>
        <span className="chalklee-toolbar-spacer" />
        <div className="chalklee-toolbar-overflow-menu">
          <button
            type="button"
            className={`chalklee-toolbar-overflow-trigger${overflowMenuOpen ? " active" : ""}`}
            title="更多编辑工具"
            aria-label="更多编辑工具"
            aria-expanded={overflowMenuOpen}
            aria-controls={overflowPanelId}
            onMouseDown={(event) => event.preventDefault()}
            onKeyDown={(event) => {
              if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
              event.preventDefault();
              if (overflowMenuOpen) focusChalkLeeOverflowControl(overflowHost, event.key === "ArrowUp");
              else {
                overflowFocusRef.current = event.key === "ArrowUp" ? "last" : "first";
                setOverflowMenuOpen(true);
              }
            }}
            onClick={() => {
              setOverflowMenuOpen((value) => !value);
              setSaveMenuOpen(false);
              setInsertMenuOpen(false);
              setFormatMenuOpen(false);
              setTextColorMenuOpen(false);
              setHighlightColorMenuOpen(false);
              setIndentMenuOpen(false);
              setAlignmentMenuOpen(false);
            }}
          ><Ellipsis size={16} /></button>
        </div>
        {sourceCompare || libraryBeside ? (
          <div className="chalklee-toolbar-group chalklee-toolbar-source-group">
            <i className="chalklee-toolbar-separator" aria-hidden="true" />
            <div className={`chalklee-toolbar-split-tray${libraryBeside && sourceCompare ? "" : " is-single"}`}>
              {libraryBeside ? (
                <button
                  type="button"
                  className={`chalklee-toolbar-source-trigger${libraryBeside.shown ? " active" : ""}`}
                  aria-label={libraryBeside.shown ? "关闭分屏搜索" : "分屏搜索"}
                  aria-pressed={libraryBeside.shown}
                  title="分屏搜索"
                  onMouseDown={event => event.preventDefault()}
                  onClick={libraryBeside.onToggle}
                >
                  <DatabaseSearch size={15} aria-hidden="true" />
                </button>
              ) : null}
              {sourceCompare ? (
                <button
                  type="button"
                  className={`chalklee-toolbar-source-trigger${sourceCompare.shown ? " active" : ""}`}
                  aria-label={sourceCompare.shown ? "关闭原稿" : "对比原稿"}
                  aria-pressed={sourceCompare.shown}
                  title={sourceCompare.shown ? "关闭原稿" : "对比原稿"}
                  onMouseDown={event => event.preventDefault()}
                  onClick={sourceCompare.onToggle}
                >
                  <Columns2 size={15} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
        </div>
        <div id={overflowPanelId} className="chalklee-toolbar-overflow-panel" role="group" aria-label="更多编辑工具"
          hidden={!overflowMenuOpen || toolbarOverflowHidden.length === 0}
        >
          <div ref={setOverflowHost} className="chalklee-toolbar-overflow-items" />
        </div>
      </div> : null}
      {sampleTarget ? <LayoutSampleBanner sample={sampleTarget} saving={saving} dirty={sampleChanged}
        canUndo={Boolean(editor?.can().undo())} canRedo={Boolean(editor?.can().redo())}
        onUndo={() => editor?.chain().undo().run()} onRedo={() => editor?.chain().redo().run()}
        onSave={() => void save("manual")} /> : null}
      {banner ?? null}
      {/* Notices stand one above the other, so one that waits for the teacher does not cover another. */}
      <div className="chalklee-editor-notices">
      {!saveFailed && !editorNotice && figureHandOff && figureHandOffApi ? <div className="chalklee-editor-status figure-hand-off-bar" data-state="notice" role="status" aria-live="polite" aria-atomic="true">
        <FigureHandOffOffer handOff={figureHandOff} api={figureHandOffApi} offer={figureHandOffText(figureHandOff)} onDismiss={() => setFigureHandOff(null)} />
      </div> : null}
      {saveFailed || editorNotice ? <div className="chalklee-editor-status" data-state={saveFailed || noticeHasError ? "error" : "notice"} role="status" aria-live={saveFailed || noticeHasError ? "assertive" : "polite"} aria-atomic="true">
        <span className="chalklee-editor-status-dot" aria-hidden="true" />
        <span>{saveFailed ? saveMessage : editorNotice}</span>
        {!saveFailed && onOpenAiSettings && editorNotice?.includes("设置的“ChalkLee AI”") ? <button type="button" className="chalklee-status-retry"
          onClick={() => { setEditorNotice(null); onOpenAiSettings(); }}>打开设置</button> : null}
        {saveFailed ? <button type="button" className="chalklee-status-retry" disabled={saving} onClick={() => void save("manual")}>重试保存</button>
          : <button type="button" className="chalklee-status-dismiss" aria-label="关闭提示" onClick={() => setEditorNotice(null)}><X size={13} /></button>}
      </div> : null}
      {editor && figureRedraws && active ? <FigureBatch editor={editor} redraws={figureRedraws} scroller={scrollerRef} /> : null}
      {editor && typeCoverageOpen ? <ChalkLeeTypeCoverageDialog editor={editor} onClose={() => setTypeCoverageOpen(false)} /> : null}
      {editor && formatBasesOpen ? <ChalkLeeFormatBasesDialog editor={editor} onClose={() => setFormatBasesOpen(false)} /> : null}
      {editor && saveTemplateLayout ? <ChalkLeeSaveTemplateDialog layout={saveTemplateLayout.layout} contentLayout={saveTemplateLayout.withContent}
        onSaved={name => {
          setSaveTemplateLayout(null);
          adoptLayoutName(name);
          setEditorNotice(`已存为我的模板“${name}”，以后新建文档或换模板时能选它`);
        }}
        onClose={() => setSaveTemplateLayout(null)} /> : null}
      </div>
      {editor && figureRedraws && active ? <FigureBatchList editor={editor} redraws={figureRedraws} original={imageDisplayUrls.getAsset} /> : null}
      {recognitionSuggestion ? (
        <div className="chalklee-recognition-prompt" role="status">
          <span className="chalklee-recognition-icon"><ListPlus size={15} /></span>
          <span className="chalklee-recognition-copy">
            <strong>
              {recognitionSuggestion.result.unrecognizedSegments.length
                ? `识别 ${recognitionSuggestion.result.drafts.length} 道，${recognitionSuggestion.result.unrecognizedSegments.length} 段需保留检查`
                : recognitionSuggestion.result.drafts.length > 1
                  ? `粘贴内容可识别为 ${recognitionSuggestion.result.drafts.length} 道结构化题`
                  : `粘贴内容可识别为${recognitionSuggestion.result.drafts[0].optionCount ? "一道选择题" : "一道解答题"}`}
            </strong>
            <small>
              {recognitionSuggestion.result.drafts[0].stemPreview}
              {recognitionSuggestion.result.drafts.length > 1 ? ` 等 ${recognitionSuggestion.result.drafts.length} 题` : ""}
              {recognitionSuggestion.result.drafts.reduce((count, draft) => count + draft.optionCount, 0)
                ? ` · 共 ${recognitionSuggestion.result.drafts.reduce((count, draft) => count + draft.optionCount, 0)} 个选项` : ""}
              {recognitionSuggestion.result.drafts.every((draft) => draft.hasAnswer) ? " · 均含答案" : ""}
              {recognitionSuggestion.result.drafts.every((draft) => draft.hasAnalysis) ? " · 均含解析" : ""}
              {recognitionSuggestion.result.unrecognizedSegments.length
                ? ` · ${recognitionTextSegmentDetail(recognitionSuggestion.result.unrecognizedSegments[0]).lineLabel}：${recognitionTextSegmentDetail(recognitionSuggestion.result.unrecognizedSegments[0]).reason}，将按原文保留`
                : ""}
            </small>
          </span>
          <button type="button" className="primary" onClick={applyRecognition}>
            {recognitionSuggestion.result.unrecognizedSegments.length
              ? "转换已识别题目"
              : recognitionSuggestion.result.drafts.length > 1 ? "批量转换" : "粘贴为整题"}
          </button>
          <button type="button" onClick={() => setRecognitionSuggestion(null)}>保留原文</button>
        </div>
      ) : null}
      {editor ? <ChalkLeeMathEditingHost editor={editor} active={active} onSave={() => void save("manual")} onNotice={setEditorNotice} /> : null}
      <div className="chalklee-editor-scroll-shell">
        {!layoutVisible ? <div className="chalklee-editor-loading chalklee-editor-layout-pending" aria-hidden="true"><span className="loading-spinner" /></div> : null}
        {editor && findRequest ? <ChalkLeeFindBar editor={editor} request={findRequest} onClose={() => setFindRequest(null)} /> : null}
        <div ref={scrollerRef} className="chalklee-editor-scroll" data-layout-pending={layoutVisible ? undefined : "true"} style={{ paddingBlock: DOCUMENT_PAGE_GAP_PX * zoom / 100 }}
          onPointerDown={(event) => {
            // Clicking the blank area around the paper ends a cover, contents, header or footer selection.
            if (event.button === 0 && (event.target === event.currentTarget || event.target === paperViewportRef.current)) setPaperElement(null);
          }}>
          <div ref={paperViewportRef} className="chalklee-paper-viewport" style={{
            // Isolate movement of the page margins from the wrapped column fragments.
            willChange: columnCount > 1 ? "transform" : undefined,
            width: pageWidth * zoom / 100,
            height: (pageMetrics.pageCount * pageHeight + (pageMetrics.pageCount - 1) * DOCUMENT_PAGE_GAP_PX) * zoom / 100
          }}>
            <article
              ref={paperRef}
              data-chalklee-design={designScope}
              data-layout-sample={isSample ? "true" : undefined}
              className={`chalklee-paper${solutionsAtEnd ? " solutions-at-end" : ""}${showAnswers ? "" : " hide-answers"}${showAnalysis ? "" : " hide-analysis"}${showAnswerSpace ? "" : " hide-answer-space"}${showNotes ? "" : " hide-notes"}${showAiMarks ? "" : " hide-ai-marks"}${layout?.hideCitations ? " hide-citations" : ""}`}
              style={{
                ...page,
                ...questionNumberPaper.style,
                transform: `scale(${zoom / 100})`
              } as React.CSSProperties}
              {...questionNumberPaper.attributes}
              data-zoom={zoom / 100}
              data-column-count={columnCount}
              data-isolate-offscreen-questions={!designSource && columnCount === 1 && editor && editor.state.doc.childCount >= MIN_ISOLATED_PAPER_BLOCKS ? "" : undefined}
              data-column-layout-pending={columnCount > 1 && !paginationReady && !layoutVisible && !designSource && !designStyles ? "true" : undefined}
              data-heading-numbering={shownLayout.headingNumbering?.style}
              data-side-decorations={shownLayout.pageDecorations?.some(decoration => decoration.place !== "content") ? "true" : undefined}
              data-heading-from={shownLayout.headingNumbering ? shownLayout.headingNumbering.fromLevel ?? 2 : undefined}
              data-pristine={editor && chalkLeePristineBodySelectionPosition(editor.state.doc) !== null ? "true" : undefined}
              data-assistant={assistantBinding ? "true" : undefined}
              onPointerMove={isSample ? (event) => {
                const found = findLayoutSampleTarget(event.target, editor?.view.dom ?? null);
                showSampleHover(found?.element ?? null, found?.label ?? "");
              } : undefined}
              onPointerLeave={isSample ? () => setSampleHover(null) : undefined}
              onPointerDown={(event) => {
                if (isSample) {
                  if (event.button !== 0) return;
                  const found = findLayoutSampleTarget(event.target, editor?.view.dom ?? null);
                  if (!found) return;
                  event.preventDefault();
                  if (found.kind === "box") openTemplateBox(found.id);
                  else openTemplateStylePart(found.part);
                  return;
                }
                // Clicking blank paper below the last line puts the caret at the end, as in a
                // word processor, so what is typed or inserted next lands there.
                const target = event.target as HTMLElement;
                const blankPaper = target === event.currentTarget
                  || target.matches(".chalklee-paper-sheets, .chalklee-paper-sheet, .chalklee-editor-surface");
                if (!editor || (paperViewport(editor)?.end ?? editor.state.doc.content.size) < editor.state.doc.content.size || event.button !== 0 || !blankPaper || event.clientY < editor.view.dom.getBoundingClientRect().bottom) return;
                const { state } = editor.view;
                const end = Selection.atEnd(state.doc);
                editor.view.dispatch(state.tr.setSelection(event.shiftKey ? TextSelection.between(state.selection.$anchor, end.$head) : end));
                editor.view.focus();
              }}
            >
              {designCss ? <style data-chalklee-design-layout="">{designLayoutCss}</style> : null}
              {designCss ? <style data-chalklee-design-sheet="">{designCss}</style> : null}
              {boxStylesCss ? <style data-chalklee-box-styles="">{boxStylesCss}</style> : null}
              <div ref={paperSheetsRef} className="chalklee-paper-sheets" aria-hidden="true">
                {sheets}
                <ChalkLeePageDecorationLayer layout={shownLayout} page={layoutDocument.appearance.page} title={paperTitle}
                  pageCount={pageMetrics.pageCount} front={frontPages} pageHeightPx={pageHeight} places={["left", "right"]} />
              </div>
              <ChalkLeeInspectorContext.Provider value={sampleInspector}>
              <ChalkLeeQuestionPickBindingContext.Provider value={pickBinding}>
              <ChalkLeeQuestionRemovalBindingContext.Provider value={removalBinding}>
              <ChalkLeeQuestionReplaceBindingContext.Provider value={replaceBinding}>
              <ChalkLeeQuestionBasketBindingContext.Provider value={paperQuestionBasket}>
                <ChalkLeeQuestionWhiteboardBindingContext.Provider value={whiteboardBinding}>
                <ChalkLeeQuestionAssistantBindingContext.Provider value={assistantBinding}>
                  <ChalkLeeImageAssistantBindingContext.Provider value={imageAssistantBinding}>
                    <ChalkLeeBoxStylePreviewContext.Provider value={boxPreviews}>
                      <ChalkLeeImageDisplayContext.Provider value={imageDisplayUrls}>
                        <ChalkLeeFigureRedrawsContext.Provider value={figureRedraws}>
                          <ChalkLeeEditorSurface style={editorSurfaceStyle} editor={editor} />
                        </ChalkLeeFigureRedrawsContext.Provider>
                        {editor && figureRedraws && active ? <FigureHandOffContext.Provider value={figureHandOffApi}>
                          <FigureRedrawPanel editor={editor} redraws={figureRedraws} original={imageDisplayUrls.getAsset} />
                        </FigureHandOffContext.Provider> : null}
                      </ChalkLeeImageDisplayContext.Provider>
                    </ChalkLeeBoxStylePreviewContext.Provider>
                  </ChalkLeeImageAssistantBindingContext.Provider>
                </ChalkLeeQuestionAssistantBindingContext.Provider>
                </ChalkLeeQuestionWhiteboardBindingContext.Provider>
              </ChalkLeeQuestionBasketBindingContext.Provider>
              </ChalkLeeQuestionReplaceBindingContext.Provider>
              </ChalkLeeQuestionRemovalBindingContext.Provider>
              </ChalkLeeQuestionPickBindingContext.Provider>
              </ChalkLeeInspectorContext.Provider>
              {isSample && sampleHover ? <div className="chalklee-sample-hover-box" aria-hidden="true" style={{
                top: sampleHover.rect.top - 4, left: sampleHover.rect.left - 6,
                width: sampleHover.rect.width + 12, height: sampleHover.rect.height + 8
              }}><span>{sampleHover.label}</span></div> : null}
              {editor && !isSample && knowledgeSpans.length ? <ChalkLeeKnowledgeLayer editor={editor} spans={knowledgeSpans} scale={zoom / 100} active={active}
                paperRef={paperRef} onSelect={span => setHeldKnowledgeId(span.id)} onDismiss={dismissKnowledge} onPair={replaceControls?.pair ? pairKnowledge : undefined} basket={basketBinding} onNotice={setEditorNotice} /> : null}
              <ChalkLeeRunningLines editor={editor} editable={Boolean(editor?.isEditable)} layout={shownLayout} body={runningBody}
                selected={selectedPaperElement} onSelect={isSample ? openTemplateRunningElement : setPaperElement}
                title={paperTitle} pageCount={pageMetrics.pageCount} front={frontPages}
                pageWidthPx={pageWidth} pageHeightPx={pageHeight}
                page={layoutDocument.appearance.page} />
              <ChalkLeeCoverLayer editor={editor} cover={shownLayout.cover} page={layoutDocument.appearance.page}
                title={paperTitle}
                pageWidthPx={pageWidth} pageHeightPx={pageHeight}
                selected={selectedPaperElement === "cover"} onSelect={selectCover} />
              <ChalkLeeTableOfContentsLayer editor={editor} toc={shownLayout.tableOfContents} entries={tocEntries} page={layoutDocument.appearance.page}
                firstPage={layout.cover ? 1 : 0} bodyStart={frontPages} headingPages={headingPages} fontFamilies={runningBody.fontFamilies}
                pageWidthPx={pageWidth} pageHeightPx={pageHeight}
                selected={selectedPaperElement === "toc"} onSelect={selectToc} onGoTo={goToHeading} />
            </article>
          </div>
        </div>
        {basketDropLine ? <div className="chalklee-basket-drop-line" style={basketDropLine} aria-hidden="true" /> : null}
        {editor && !isSample ? <ChalkLeeLineInsertMenu editor={editor} active={active} imageBusy={insertingImage} onInsert={executeInsertCommand}
          onInsertTable={(rows, columns, target) => insertTable(rows, columns, target)} /> : null}
        {editor && !isSample ? <ChalkLeePartDeleteButton editor={editor} active={active} /> : null}
        {editor && !isSample ? <ChalkLeeIndentRuler editor={editor} active={active && layoutVisible} paperRef={paperRef} /> : null}
        {editor && !isSample ? <ChalkLeeQuestionMergeButton editor={editor} active={active} /> : null}
        {editor && !isSample ? <ChalkLeeSelectionMarks editor={editor} active={active} spans={knowledgeSpans} onMarkKnowledge={markKnowledge} onNotice={setEditorNotice} /> : null}
        <div ref={scrollbarYRef} className="chalklee-overlay-scrollbar chalklee-overlay-scrollbar-y" aria-hidden="true" />
        <div ref={scrollbarXRef} className="chalklee-overlay-scrollbar chalklee-overlay-scrollbar-x" aria-hidden="true" />
      </div>
    </section>
  );
});

function recognitionTextSegmentDetail(segment: Extract<ParsedQuestionBatchSegment, { kind: "text" }>) {
  const { start, end } = segment.lineRange;
  return {
    lineLabel: start === end ? `第 ${start} 行` : `第 ${start}–${end} 行`,
    reason: segment.reasonDetail,
    preview: segment.preview
  };
}

async function chalkLeeOutputArchive(editor: Editor, archive: ChalkLeeArchive, filePath: string) {
  const content = sanitizeChalkLeeEditorJson(editor.getJSON()) as ChalkLeeRootNode;
  const title = chalkLeeTitleFromContent(content, archive.document.metadata.title || fileNameWithoutExtension(filePath));
  const document = { ...archive.document, content, metadata: { ...archive.document.metadata, title } };
  const bytes = await createChalkLeeArchive(document, chalkLeeUsedAssets(document, archive.manifest.assets)
    .map(asset => ({ ...asset, data: archive.assets[asset.id] })), { storeCompressedImages: true });
  return { title, data: chalkLeeOutputBuffer(bytes) };
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

/** A design sheet or page decorations show in the PDF only; Word gets the content and basic styles. */
function chalkLeeWordLeavesOutLook(attrs: Record<string, any>) {
  return Boolean(attrs.runtimeDesign?.css?.trim() || attrs.runtimeLayout?.pageDecorations?.length);
}

function fileNameFromPath(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || filePath;
}

function fileNameWithoutExtension(filePath: string): string {
  return fileNameFromPath(filePath).replace(/\.chalklee$/i, "");
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
