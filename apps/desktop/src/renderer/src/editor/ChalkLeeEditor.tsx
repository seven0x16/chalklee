import { chalkLeeInlineMathEditingKey } from "./inlineMathEditing";
import { splitChalkLeeQuestionRegionMarkerPaste } from "./extensions/regionMarkers";
import { paperPasteSource, pastePaperSource } from "./paperPaste";
import { withSourceFormulas } from "./formulaSource";
import { keptPageHeading } from "../../../shared/conversion/tasks";
import { chalkLeeBlankButtonLabel, chalkLeeCanMakeBlank, makeChalkLeeBlank } from "./blankTyping";
import { chalkLeeBoldActive, chalkLeeToggleBold } from "./boldToggle";
import { CHALKLEE_CROP_IMAGE_EVENT, CHALKLEE_IMAGE_BACKGROUND_EVENT, CHALKLEE_REPLACE_IMAGE_EVENT, syncChalkLeeImagePairPagination, type ChalkLeeImageBackgroundRequest } from "./imagePairs";
import { captureFigureInsertion, changeFigureBackgrounds, croppedFigure, figurePosition, insertFigures, pasteFigureFiles, replaceFigureAsset } from "./figureEditing";
import { insertTableAtCaret } from "./caretInsertions";
import type { ChalkLeeCropRect } from "./ChalkLeeImageCrop";
import { rememberProjectedSolutions, showSubquestionSolutions } from "./groupSolutions";
import { chalkLeeSolutionsUnderEach, projectChalkLeeGroupSolutions } from "./groupSolutionContent";
import type { Editor, JSONContent } from "@tiptap/core";
import "mathlive/static.css";
import { useEditor } from "@tiptap/react";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { closeHistory, isHistoryTransaction, undoDepth } from "@tiptap/pm/history";
import { AddMarkStep, AttrStep, RemoveMarkStep, ReplaceAroundStep } from "@tiptap/pm/transform";
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Bold, ChevronDown, Columns2, Ellipsis, FileDown, Highlighter, IndentDecrease, IndentIncrease, Italic, List, ListOrdered, ListPlus, Plus, Printer, Redo2, Space, SpellCheck2, Strikethrough, Subscript as SubscriptIcon, Superscript as SuperscriptIcon, Type, Underline as UnderlineIcon, Undo2, WandSparkles, X } from "lucide-react";
import { DatabaseSearch, EmphasisDot, FirstLineIndent } from "../ui/lucideBackports";
import { memo, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { CHALKLEE_CHINESE_FONT_VARIABLE, chalkLeeCssDeclarations, type ChalkLeeTableOfContents, CHALKLEE_LATIN_FONT_VARIABLE, CHALKLEE_ORDINARY_CATEGORY, CHALKLEE_STANDARD_APPEARANCE, chalkLeeFrontPageCount, chalkLeeHeaderFooter, chalkLeeOwnLookCss, chalkLeeQuestionCategoryOf, chalkLeeRunningHeadings, chalkLeeRunningLineVisible, chalkLeeStyleTableCss, chalkLeeUsedAssets, createChalkLeeArchive, compileChalkLeeDesignStyles, mergeChalkLeeDesignStyles, type ChalkLeeBoxStyle, type ChalkLeeDesign, pruneChalkLeeProvenance, openChalkLeeArchiveForEditing, validateChalkLeeSemantics, normalizeChalkLeeDocument, type EditableChalkLeeArchive, type ChalkLeeArchive, type ChalkLeeDocument, type ChalkLeePageAppearance, type ChalkLeeRootNode, type ChalkLeeSourceAnchor, type ChalkLeeTextAppearance, sameChalkLeeValue } from "@chalklee/format";
import type { WriteDocumentResult } from "../../../shared/contracts";
import type { ImageCaptureTarget, KnowledgeInsertionPlacement, OutlineItem, PreviewController, PreviewState, QuestionInsertionPlacement, QuestionInsertionResult, SourceCapturedImage, DocumentFrameBox, SourceFrameArea, SourceFrameChoice, SourceFrameOffer, SourceFrameShot, WordFrameBox, ZoomPoint } from "../viewers/types";
import { documentFrameReplacement, heldReplacement, sourceFrameNames, sourceFramePlaces, sourceFramePlacement, sourceFrameReplacement, sourceFrameSpan, joinedReplacement, type SourceFrameReplaced } from "./sourceFraming";
import { isQuestionCollectionPath, resolvePaperSource, questionPaperDetected, questionPaperSettled, questionStageFrom, questionStageSubject, questionSubjectFrom, questionTypeCourseFrom, type QuestionSnapshot } from "../../../shared/questionBank/search";
import { workspaceRelativePath } from "../app/workspaceFiles";
import { keepReplacedQuestionPlace, liveQuestionFace, replacementQuestion, snapshotDeletedQuestion, snapshotPaperQuestion, prepareBasketInsertion, prepareQuestionInsertion, questionInsertionAnchorPosition, type BasketInsertionPart } from "./questionInsertion";
import { prepareKnowledgeInsertion, questionOriginIn, withQuestionOrigins } from "../../../shared/questionBank/questionCopy";
import type { ChalkLeeCopyFile } from "./clipboardAttributes";
import { ArchiveDeletedAction, useQuestionArchive } from "../questionBank/QuestionArchive";
import { DocumentQuestionWhereabouts } from "../questionBank/QuestionWhereabouts";
import type { KnowledgeSnapshot } from "../../../shared/questionBank/knowledge";
import { buildChalkLeeOutline } from "./outline";
import { headingTitleSource } from "../../../shared/document/titleMath";
import { chalkLeeTitlePreviewTransaction } from "./titleAcross";
import { attachPaperViewport, deferPaperSelectionScroll, needsPaperViewport, virtualizePaper, paperViewport } from "./paperViewport";
import { canPaginateColumns, openColumnPrintLayout, paginateViewport, suspendPaperPagination } from "./paperPagination";
import { independentColumnStyles } from "./paperColumns";
import { chalkLeeBlankPagesShown, setChalkLeeBlankPageOutput } from "./trailingBlankPages";
import { pauseQuestionRangeOnListScroll } from "./paperTextSelection";
import { paperSnapshot, preparePaperTarget } from "./paperSession";
import { attachOverlayScrollbars } from "../viewers/overlayScrollbars";
import { chalkLeeElementScale, notePaperScroll, PAPER_LAYOUT_DENSITY, usePaperDisplayStyle } from "./viewport";
import { DOCUMENT_PAGE_GAP_PX } from "../viewers/pageAppearance";
import { fitWidthPercent, normalizeWheelDelta, paperCenteredZoomPoint, wheelZoomPercent } from "../viewers/zoomAnchor";
import { CHALKLEE_PENDING_EDITOR_DRAFT_EVENT, flushChalkLeePendingEditorDrafts, type ChalkLeePendingEditorDraftDetail } from "./mathEditing";
import { CHALKLEE_FREE_AUTHORING_STATUS_EVENT, CHALKLEE_REVEAL_QUESTION_REGION_META, type ChalkLeeFreeAuthoringStatusDetail } from "./extensions/authoringShared";
import { chalkLeePageGapSignature } from "./extensions/pageGaps";
import { ChalkLeeEditorSurface, installNodeViewPortals } from "./nodeViewPortals";
import { makeChalkLeeSequentialNumbersAuto } from "./extensions/questionCommands";
import { ChalkLeeQuestionProperties } from "./extensions/QuestionNodeView";
import { chalkLeeStyleKeyLabel } from "./paragraphStyleEdits";
import { chalkLeeCategoryCounts,
  chalkLeeCategoryFirstNumber, chalkLeeCategoryNameIn, chalkLeeClassKey, chalkLeeClassKind, chalkLeeClassOfKind, chalkLeeDocumentCategories, chalkLeeSetQuestionsCategoryTransaction
} from "./questionCategories";
import { chalkLeeImageExtension, chalkLeeTitleFromContent, createQuestionGroupTemplate, createQuestionTemplate, parseQuestionTextBatchDetailed, questionBatchReplacementContent, chalkLeeContentForLayout, sanitizeChalkLeeEditorJson, snapshotChalkLeeEditorContent, yieldToEditorInput, type ParsedQuestionBatchSegment, type ParsedQuestionBatchResult, type ChalkLeeQuestionTemplate } from "./editing";
import { CHALKLEE_INSERT_COMMANDS, chalkLeeInsertCommandsWithColumn, type ChalkLeeInsertCommandId } from "./insertCommands";
import { chalkLeeCaretNextColumn, chalkLeeColumnSnapshot, chalkLeeOnlyMovedColumnCaret, insertChalkLeeColumnStart } from "./columnStart";
import { CHALKLEE_QUESTION_ROOM_SHOW_EVENT } from "./questionRoom";
import { ChalkLeeQuestionRoomLayer } from "./ChalkLeeQuestionRoomLayer";
import { ChalkLeeInsertGrid, chalkLeeMenuGridKeyTarget } from "./ChalkLeeInsertGrid";
import { ChalkLeeKnowledgeKindPicker } from "./ChalkLeeKnowledgeKindPicker";
import { ChalkLeeMathEditingHost } from "./ChalkLeeMathEditor";
import { requestChalkLeeMathEdit } from "./mathEditing";
import { followSelectedPicture } from "./imageAnchors";
import { blockContentKinds, FREE } from "./blockContent";
import { chalkLeeDirectQuestionPasteTarget, chalkLeePristineBodySelectionPosition, chalkLeeSelectionControlsChanged, createChalkLeeFrameTaskScheduler, createChalkLeeReflowScheduler, isChalkLeeSafeDirectQuestionPaste, mergeChalkLeeSessionResources, recognitionReplacementWithOriginalParagraphs, setChalkLeeCaretAfterInsertedContent, setChalkLeeInsertedContentSelection, setChalkLeeInsertedQuestionRegionSelection } from "./editorWorkflow";
import { alignChalkLeePageGaps, chalkLeeColumnLayout, chalkLeeEditedInlineImageStem, chalkLeeEditedTopLevelStem, chalkLeeEditedTopLevelText, chalkLeeLayoutAssetsLoading, chalkLeePageContentClipPath, createChalkLeePaginationSettler, currentChalkLeeViewportPage, measureWithoutChalkLeePageGaps } from "./pagination";
import { CHALKLEE_FONT_SIZE_PRESETS, chalkLeeFontChoice, chalkLeeFontFamilyOptions, chalkLeeTextFontScript, normalizeChalkLeeFontSize, type ChalkLeeToolbarFlatItem, type ChalkLeeToolbarOverflowItem } from "./toolbar";
import { useLocalFontFamilies } from "./localFonts";
import { compressLargeDocumentEntry } from "./documentCompression";
import { CHALKLEE_AUTO_SAVE_EVENT, readChalkLeeAutoSavePreference, writeChalkLeeAutoSavePreference } from "./autoSave";
import { CHALKLEE_ACTIVE_QUESTION_EVENT, CHALKLEE_REVEAL_QUESTION_EVENT, findChalkLeeQuestionContext, findChalkLeeWholeQuestionContext, selectedChalkLeeQuestionContext } from "./editorContext";
import { CHALKLEE_PAPER_ELEMENT_NAMES, ChalkLeeInspectorContext, chalkLeeLayPageOf, sameChalkLeeInspectorSubject, useChalkLeeInspector, type ChalkLeeInspectorBox, type ChalkLeeInspectorSubject, type ChalkLeeLayPage } from "./inspectorContext";
import { InspectorSubpage } from "./InspectorSubpage";
import { CHALKLEE_LAYOUT_SAVED_EVENT, DEFAULT_SAMPLE_BOX_LABEL, findLayoutSampleTarget, isDefaultSampleBoxLabel, LayoutSampleBanner, LayoutSampleContext, layoutSampleOverlayRect, saveChalkLeeLayoutSample, type ChalkLeeLayoutSample, type ChalkLeeLayoutSavedDetail } from "./layoutSampleTab";
import { chalkLeeAddTemplateBoxTransaction, chalkLeeDeleteTemplateBoxTransaction, chalkLeeRenameTemplateBoxTransaction, chalkLeeTemplateBoxKeywordsTransaction } from "./templateBoxes";
import { trackChalkLeeQuestionSelection } from "./questionSelection";
import { chalkLeePageSettingsTransaction, type ChalkLeePagePatch } from "./pageSettings";
import { chalkLeeBodySettingsTransaction, type ChalkLeeBodyPatch } from "./bodySettings";
import { presentChalkLeePaper } from "./presentation";
import { onPress } from "./press";
import { useTouchWriting } from "./touchWriting";
import { ChalkLeePartDeleteButton } from "./ChalkLeePartDeleteButton";
import { ChalkLeeRuler } from "./ChalkLeeRuler";
import { useRulerPreference } from "./ruler";
import { ChalkLeeColumnsMenu } from "./ChalkLeeColumnsMenu";
import { chalkLeeBlocksColumnsTransaction, chalkLeeColumnsOfScope, chalkLeePaperInColumns, chalkLeeTickedRanges } from "./columnRegions";
import { ChalkLeeEqualsButton } from "./ChalkLeeEqualsButton";
import { ChalkLeeFirstLineIndentButton } from "./ChalkLeeFirstLineIndent";
import { toggleChalkLeeFirstLineIndent } from "./firstLineIndent";
import { ChalkLeeQuestionMergeButton } from "./ChalkLeeQuestionMergeButton";
import { ChalkLeeKnowledgeLayer } from "./ChalkLeeKnowledgeLayer";
import { ChalkLeePutIntoQuestion } from "./ChalkLeePutIntoQuestion";
import { ChalkLeeBlockTypeTag, chalkLeeCaretTypesetPick, chalkLeeTypesetPickAt, type ChalkLeeTypesetPick } from "./ChalkLeeBlockTypeTag";
import { CHALKLEE_FRAME_CAPTION_OPEN_EVENT, FrameLabelWidthContext } from "./ChalkLeeFrameLabel";
import { frameLabelText } from "./frameLabelWidths";
import { titleWithMath } from "../ui/titleMath";
import { ChalkLeeKnowledgeProperties } from "./ChalkLeeKnowledgeProperties";
import { chalkLeeFrameKnowledgeTransaction, chalkLeeInsertKnowledgeTransaction, chalkLeeKnowledgeAt, chalkLeeKnowledgeDocument, chalkLeeKnowledgeInsertPlan, chalkLeeKnowledgeMarksTransaction, chalkLeeKnowledgePairTransaction, chalkLeeKnowledgePieces, chalkLeeKnowledgeSpans, chalkLeeSelectKnowledgeTransaction, chalkLeeKnowledgeAfter, chalkLeeKnowledgeReplacePlan, chalkLeeUnframedKnowledge, type ChalkLeeKnowledgePiece } from "./knowledgePieces";
import { withKnowledgeDetails, withKnowledgeLevel, withKnowledgeRemoved, withoutKnowledge, type KnowledgeDetailsPatch, type KnowledgeMarkState } from "../../../shared/questionBank/knowledgeMarks";
import { chalkLeeQuestionNames } from "./questionNames";
import { PictureLinksContext, usePaperPictureLinks } from "./questionPictures";
import { chalkLeeLayoutWithPaperPreview, chalkLeePaperElements, chalkLeePaperElementsTransaction, type ChalkLeePaperElement, type ChalkLeePaperElementsPatch, type ChalkLeePaperStylePreview } from "./paperElements";
import { ChalkLeePaperElementProperties } from "./ChalkLeePaperElementProperties";
import { chalkLeeQuestionNumberPaperAttributes } from "./autoNumbers";
import { setChalkLeeQuestionTypeCourse } from "./questionTypeMarks";
import { ChalkLeeCoverLayer } from "./ChalkLeeCover";
import { ChalkLeeTableOfContentsLayer } from "./ChalkLeeTableOfContents";
import { chalkLeeEditorContentsPages, chalkLeeTocListingTransaction } from "./tableOfContents";
import { CHALKLEE_QUESTION_NOTE_OPEN_EVENT, chalkLeeDocumentHasQuestionNotes } from "./ChalkLeeQuestionNote";
import { MIN_ISOLATED_PAPER_BLOCKS, chalkLeeDocumentHasStripeChoice, setChalkLeeQuestionStripes, useQuestionStripesPreference } from "./questionStripes";
import { chalkLeeDocumentHasCitations, chalkLeeDocumentHasDifficulty } from "./questionCitations";
import { chalkLeePaperLead, chalkLeePaperSettings, chalkLeePaperSettingsTransaction, withChalkLeePaperSettings, type ChalkLeePaperSettings } from "./paperSettings";
import { AppSelect } from "../ui/AppSelect";
import { ChalkLeeToolbarOverflowSlot, focusChalkLeeOverflowControl, useChalkLeeToolbarOverflow } from "./ChalkLeeToolbarOverflow";
import { useChalkLeeToolbarPopovers } from "./useChalkLeeToolbarPopovers";
import { ChalkLeeLineInsertMenu } from "./ChalkLeeLineInsertMenu";
import type { ChalkLeeLineInsertTarget } from "./lineInsert";
import { prepareWorkspaceEditors, registerWorkspaceEditor } from "../workspace/editorSessions";
import { connectAgentEditor } from "../workspace/agentEditor";
import { ChalkLeeQuestionBasketBindingContext, QuestionBasketContext, type ChalkLeeQuestionBasketBinding, usePaperQuestionBasket } from "./questionBasket";
import { ChalkLeeQuestionPickBindingContext, QuestionPickContext, pickRange, type ChalkLeeQuestionPickBinding, type PickedQuestion } from "../questionBank/questionPicks";
import { ChalkLeeQuestionRemovalBindingContext, QuestionRemovalContext, type ChalkLeeQuestionRemovalBinding } from "../questionBank/questionRemoval";
import { chalkLeeIsPickPress, chalkLeePickClickQuestion, chalkLeePickableQuestionIds, chalkLeePickableQuestions } from "./questionPicking";
import { chalkLeePickedNumbers, chalkLeeSetPickedNumbersTransaction } from "./pickedNumbers";
import { useChalkLeeBasketDrop } from "./basketDrop";
import type { FigureAgentRequest } from "../../../shared/redraw/figureAgent";
import { answerFigures, ChalkLeeFigureRedrawsContext, errorText, figureIds as chalkLeeFigureIds, figureInSight, figurePictures, FigureRedraws, type FigureActivity, type FigureHandOff } from "./figureRedraws";
import { FigureBatch, FigureBatchList } from "./FigureBatch";
import { FigureRedrawPanel } from "./FigureRedrawPanel";
import { FigureHandOffContext, FigureHandOffOffer, figureHandOffText, type FigureHandOffApi } from "./FigureHandOff";
import { ChalkLeeImageRecognitionContext, type ImageRecognition, imageRecognitionNotice, ChalkLeeImageAssistantBindingContext, ChalkLeeQuestionAssistantBindingContext, chalkLeeRecognizableImage, QuestionAssistantContext, type QuestionAssistantAction } from "./questionAssistant";
import { ChalkLeePictureOriginalsContext, PictureOriginalPanel, type PictureOriginals } from "./PictureOriginal";
import type { PictureOriginal } from "../../../shared/recognize/pictureQuestions";
import { ChalkLeeQuestionWhiteboardBindingContext, QuestionWhiteboardContext } from "./questionWhiteboard";
import { ChalkLeeQuestionReplaceBindingContext, QuestionReplaceContext, chalkLeeQuestionReplaceRequest, usePaperQuestionReplace, type ChalkLeeQuestionReplaceBinding } from "./questionReplace";
import type { WhiteboardAssetBinary } from "../whiteboard/WhiteboardQuestionView";
import { WHITEBOARD_BLANK } from "../../../shared/whiteboard/types";
import { whiteboardQuestionAt, whiteboardQuestionInView, whiteboardStops } from "../whiteboard/questionList";
import { CHALKLEE_REGION_ASSISTANT_EVENT, type ChalkLeeRegionAssistantDetail } from "./regionAssistant";
import { ChalkLeeFindBar } from "./ChalkLeeFindBar";
import { ChalkLeeTableSizePicker } from "./ChalkLeeTableSizePicker";
import { conversionPageStart, findChalkLeeConversionPlace } from "./conversionPlace";
import { followUpItemAnswerWaiting, followUpItemLeftAsWords, followUpItemThrough } from "../../../shared/conversion/tasks";
import { chalkLeeMissedQuestions } from "./questionMarking";
import { chalkLeePlacedAnswers, chalkLeeSureAnswers, chalkLeeWaitingAnswers, chalkLeeWaitingOf } from "./answerPlacing";
import { chalkLeePlaceWaiting } from "./waitingAnswerActions";
import { chalkLeeMakeMissedWords, chalkLeeMakePlaceQuestion, chalkLeePlaceToQuestion } from "./wordsToQuestions";
import { chalkLeeHighlightShown, chalkLeeNodeHighlightTransaction, chalkLeeNodesHighlightTransaction, chalkLeeSearchHighlightKey, chalkLeeSearchHighlightTransaction } from "./searchHighlight";
import { inSourceSight, missingQuestionArea, questionPartOf, questionParts, sourceInsertionAfter, sourceNodeAt, sourcePlaceOf, sourcePlacesByNode, sourceQuestionRegion, withFigurePlaces, type QuestionPart, type SourceBox, type SourcePlace, type SourceRegionPart } from "./sourceLinks";
import { documentTextBlocks } from "./wordSourceLinks";
import type { SourceScrollBlock } from "../app/sourceScrollSync";
import type { DormantPaperView, PaperAgentConnection } from "./dormantPaper";
import type { AgentEditorRequest, AgentEditorSnapshot } from "../../../shared/agent/editing";
import { chalkLeeAgentAppearanceTransaction, chalkLeeAgentContentTransaction, chalkLeeAgentDocumentTransaction, chalkLeeAgentQuestionTransaction, chalkLeeAgentRunStep, chalkLeeEndsAgentRun, type ChalkLeeAgentRun } from "./agentTransaction";
import { chalkLeeDesignLayoutCss, designLabelsChanged } from "./designLayout";
import { chalkLeeBoxLabel, chalkLeeBoxStyleName, chalkLeeEditorLayout, withChalkLeeEditorLayout, type ChalkLeeEditorLayout } from "./layoutAppearance";
import { chalkLeeInsertBoxTransaction, chalkLeeSelectBoxTransaction, findChalkLeeBox, selectedChalkLeeBox } from "./extensions/boxNodes";
import { ChalkLeeBoxProperties, ChalkLeeStyleAsk, chalkLeeBoxStyleTitle } from "./ChalkLeeBoxProperties";
import { ChalkLeeTidyCard, ChalkLeeTypesetHint } from "./ChalkLeeTidyCard";
import { ChalkLeeTidyQuestions } from "./ChalkLeeTidyQuestions";
import { ChalkLeeRulesPanel } from "./ChalkLeeRulesPanel";
import { chalkLeeTidyIndexAt, chalkLeeTidyKey, chalkLeeTidyShow } from "./tidyMode";
import { ChalkLeeCategoryDetail, ChalkLeeStyleDetail } from "./ChalkLeeParagraphStyles";
import { ChalkLeeQuestionNumberingStyles } from "./ChalkLeeQuestionNumbering";
import { isWaitingAnswerButton, useTypesetGuard } from "./typesetGuard";
import { CHALKLEE_TYPESET_BOX, CHALKLEE_TYPESET_NUMBERS, chalkLeeTypesetSelectionCss, chalkLeeTypesetTableId, chalkLeeTypesetSelector, chalkLeeTypesetTarget } from "./typesetTargets";
import { chalkLeeBoxKindMembers, chalkLeeBoxKinds, chalkLeeBoxPick, chalkLeeIsBoxKind } from "./boxKinds";
import { chalkLeeOwnLookOf, chalkLeeOwnLooksIn, chalkLeeQuestionAt, groupQuestionLooks, type ChalkLeeOwnLookEntry } from "./questionOwnLook";
import { StudentSolutionPreviewContext } from "./StudentSolutionPreview";
import { ChalkLeeNumberPrefix } from "./ChalkLeeNumberPrefix";
import { ChalkLeeNoneInDocument, ChalkLeeTypesetPlaces } from "./ChalkLeeTypesetPlaces";
import { ChalkLeeDocumentStyles, type ChalkLeeDocumentStylePart, type ChalkLeeTemplateBoxItem } from "./ChalkLeeDocumentStyles";
import { ChalkLeeTableStyles } from "./ChalkLeeTableStyles";
import { chalkLeeCurrentCoverPreset, chalkLeeCurrentRunningPreset, chalkLeeCurrentTocPreset } from "../../../shared/document/paperPresets";
import { chalkLeeDecorationItems } from "../../../shared/document/pageDrawings";
import { CHALKLEE_SEAL_LOOKS, chalkLeeVisiblePaperLayout, chalkLeeSealOf, chalkLeeWatermarkOf } from "../../../shared/document/paperMarks";
import { CHALKLEE_DIFFICULTY_LOOKS } from "../../../shared/document/printedDifficulty";
import { CHALKLEE_CITATION_LOOKS } from "../../../shared/document/citation";
import { chalkLeeSolutionLabelVariables, chalkLeeSolutionLabelWordsSet } from "../../../shared/document/solutionLabels";
import { chalkLeeTableStyleAttributes, chalkLeeTableStyleVariables } from "../../../shared/document/tableLooks";
import { ChalkLeeSaveAsTemplate, type ChalkLeeDocumentLooks } from "./ChalkLeeLayoutGallery";
import { chalkLeeCurrentLayoutName, chalkLeeHeadingLevelLookOf, chalkLeeFollowsLayout, chalkLeeHeadingLevelLookTransaction, chalkLeeLayoutLookPreview, chalkLeeRestoresLayout, chalkLeeLayoutTransaction, chalkLeeLooksLike, chalkLeePaletteLookPreview, chalkLeePaletteTransaction, type ChalkLeeLookPreview } from "./documentLooks";
import { chalkLeeTakenTemplate, useChalkLeeSavedLayouts } from "./savedLayouts";
import { chalkLeeLookHasColours, chalkLeePaletteOf, chalkLeeTemplateInPalette, type ChalkLeePalette } from "../../../shared/document/palettes";
import type { ChalkLeeHeadingPreview } from "./ChalkLeeHeadingStyles";
import { chalkLeeCaretIn, chalkLeeCaretKindLookTransaction, chalkLeeKindLookWords, chalkLeeOneHeadingLook } from "./kindLook";
import { chalkLeeDefaultBoxKeywords, chalkLeeLabelKind, chalkLeeLayoutAppliedBody, chalkLeeLayoutFromDocument, type ChalkLeeLayout } from "../../../shared/document/layouts";
import { chalkLeeLayoutFromSampleDocument } from "../../../shared/document/layoutSample";
import { CHALKLEE_BOX_STYLE_PREVIEW_NAME, ChalkLeeBoxStylePreviewContext, chalkLeeBoxKindPreview, chalkLeeBoxStylesCss, type ChalkLeeBoxStylePreview } from "./boxStyles";
import { ChalkLeeColumnRules, ChalkLeePageDecorationLayer, ChalkLeePaperSheets, ChalkLeeRunningLines, chalkLeeLayoutNamesHeadings, chalkLeeSheetShiftPx, usePaperPageRange, type ChalkLeeRunningHeadings } from "./ChalkLeeRunningLines";
import { chalkLeeSequentialNumbersAsAuto } from "../../../shared/document/numbering";
import { SaveSplitControl, ChalkLeeToolbarCombo, ToolbarButton, ChalkLeeTextColorPalette, ChalkLeeHighlightColorPalette, LineHeightMenu, FontSettingMenuItem, ToolbarSplitMenu } from "./toolbarControls";
import { chalkLeeExtensions } from "./editorSchema";
import { ChalkLeeQuestionKeysExtension } from "./questionKeys";
import { prepareEditorContent, prepareInsertedEditorContent } from "./editorContent";
import { base64, ChalkLeeImageDisplayContext, chalkLeeClipboardExtension, createChalkLeeImageDisplayUrls } from "./imageDisplayUrls";
import { chalkLeeHeadingLevelsNumberedApart } from "./headingNumberSplit";
import { releaseChalkLeeHistoryCache } from "./historyCache";
import { paperSheetGeometry, pageStyle, pageBackgroundStyle, pageSizePx, pageContentHeightPx, type ChalkLeeZoomAnchor, captureChalkLeeZoomAnchor, restoreChalkLeeZoomAnchor, keepChalkLeeColumnPosition, clampZoom } from "./pageView";
import { applyChalkLeeMeasuredGaps, discardChalkLeeColumnQuestionMeasurer, discardChalkLeeFlowMeasurements, fitChalkLeeWideFormulas, reflowChalkLeeColumns, type ChalkLeeColumnRuleStretch, measureChalkLeePagination, rememberChalkLeeDisplayedFlow, rememberIntactBlocks, intactBlockEditKeepsPagination, type IntactBlockMeasurements } from "./paginationMeasure";
import { createChalkLeePrintRoot } from "./printRoot";
import { chalkLeeContentHasMath, chalkLeeShownDocument, chalkLeeShownFontFamilies, chalkLeeWordDocument, useChalkLeeChineseFont, useChalkLeeLatinFont } from "./latinFont";
import { chalkLeePaperFontFamilies, chalkLeePaperFontStyle } from "../../../shared/document/bodyFonts";
import { createChalkLeePaginatedPrintRoot, printScaleOf } from "./paginatedPrint";
import { prepareSelectedColumnPrint } from "./selectedColumnPrint";
import { withChalkLeePrintRoot } from "./printSnapshot";
import { decodeChalkLeePrintImages, PRINT_IMAGE_SELECTOR } from "./printImages";
import { DocumentOutputDialog, type DocumentOutputAction } from "./DocumentOutputDialog";
import { fitSolutionColumns, solutionStartPage } from "./solutionLayout";
import { changePaperView, initialPaperView, paperViewFromOptions, paperViewOptions, revealPaperView, type PaperView, type TeacherContentPresent } from "./outputChoice";
import { chalkLeeAiSolutionsPresent, chalkLeeOwnAnswerSpacePresent, chalkLeeSolutionsPresent, editorQuestionStats, hasSubquestionSolutions } from "./paperSolutions";
import { chalkLeeLayoutLabels, chalkLeeLayoutReport } from "./layoutReport";
import { chalkLeePointedAt, chalkLeeSelectionDescription, sameChalkLeePointedAt } from "./selectionContext";
import { ASSISTANT_SOURCE_FRAME_PLACES, type AssistantPointedAt, type AssistantSourceFrame } from "../../../shared/agent/assistant";
import { WSD_EXPORT_ENABLED, normalizeOutputPages, outputAnswerSpaceByDefault, outputNotesPresent, outputSolutionEntries, outputSolutionsPresent, outputSolutionsTitle, type DocumentOutputOptions } from "../../../shared/document/output";
import { CHALKLEE_APPENDIX_READONLY_NOTICE_EVENT, CHALKLEE_EDIT_APPENDIX_QUESTION_EVENT, CHALKLEE_OUTPUT_APPENDIX_OUTLINE_ID, flushChalkLeeSolutionsAppendix, setChalkLeeSolutionsAppendix, type ChalkLeeSolutionsAppendixSource } from "./solutionsAppendix";
import { studentAnswerRooms } from "../../../shared/document/answerSpace";
import { CHALKLEE_TRANSIENT_ROOMS_META, flushChalkLeeTransientRooms, initialPaperWithRooms, setChalkLeeAnswerSpaceSubject, setChalkLeeTransientRooms, type ChalkLeeTransientRooms } from "./transientAnswerSpace";
import { chalkLeeOutputBuffer } from "../../../shared/document/outputBuffer";
import { chalkLeeExistingPictureEdit } from "./paragraphEdits";
import { nextQuestionAmong, sameQuestionStats, type ChalkLeeQuestionStats } from "../../../shared/document/questionStats";
import { questionTemplateLabel, insertTopLevelContent, insertQuestionContent, chalkLeeBoxQuestionRange, insertContentsAt, topLevelInsertPosition } from "./blockInsertion";
import { isTextAligned, activeTextAlignment, alignmentLabel, alignmentIcon, normalizeToolbarColor, setTextAlignment, currentTextBlock, chalkLeeEmphasisActive, chalkLeeUnderlineActive, toggleChalkLeeEmphasis, toggleChalkLeeWavyUnderline, setTextFontFamily, chalkLeeSelectsLettersOnly, setTextStyleAttribute, activeListType, toggleSelectedListType, adjustSelectedBlockIndent } from "./textFormatting";
import { type ChalkLeeImageData, chalkLeeImageFiles } from "./imageFiles";
import { chalkLeeHeadingLevelName } from "../../../shared/document/specialParagraphs";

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
  /** The document the window's keys, properties and toolbar requests go to. */
  active: boolean;
  /** Laid out on screen; in a split, a document beside the active one is too. The active one when left out. */
  visible?: boolean;
  showToolbar?: boolean;
  /** The paper as an output shows it: a PDF exported, a print or ChalkLee AI's page preview. */
  initialSolutionVisibility?: DocumentOutputOptions;
  initialDormantView?: DormantPaperView;
  agentConnection?: PaperAgentConnection;
  banner?: ReactNode;
  /** A layout's sample paper: saving puts its look back into the layout, and nothing is written to a file. */
  layoutSample?: ChalkLeeLayoutSample;
  split?: { shown: boolean; onToggle(): void };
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
const LONG_COLUMN_PAGES = 32;
/** How a notice ends when the step it tells of can be undone; the button beside it then says so. */
const NOTICE_UNDO = /，可撤销(?:恢复)?$/;
/** Said by 设为题目 of the words made questions. */
const NOTICE_WORDS_MADE = /^已设为/;
/** Said after an answer left waiting went into its question. */
const NOTICE_ANSWER_PLACED = /^已放(?:进(?!.*的(?:题干|材料|选项)，)|好)|，答案也已放进去/;
/** What 排版's first page asks ChalkLee AI about: the whole paper. */
const CHALKLEE_AUTO_SAVE_DELAY_MS = 1200;
/** How long the first pagination waits for the pictures and fonts still loading. The paper shows after 4 seconds whatever happens. */
const LAYOUT_ASSETS_WAIT_MS = 1500;

/** The print preview mounts the editor without the desktop bridge. */
const modAltKey = (key: number | string) => `${window.chalkLee?.platform === "darwin" ? "⌥⌘" : "Ctrl+Alt+"}${key}`;
const typesetKey = () => modAltKey("L");
const questionKindKey = (digit: number) => `${window.chalkLee?.platform === "darwin" ? "⌥" : "Alt+"}${digit}`;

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
  visible = active,
  showToolbar = true,
  initialSolutionVisibility,
  initialDormantView,
  agentConnection,
  banner,
  layoutSample,
  split,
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
  // A box's 样式 button on a paper begins 排版 with the box's kind picked; set once the editor can pick.
  const typesetBoxRef = useRef<((position: number) => void) | null>(null);
  const typesetBox = useCallback((position: number) => typesetBoxRef.current?.(position), []);
  const sampleInspector = useMemo(() => layoutSample ? { ...inspector, template: true } : { ...inspector, typesetBox }, [inspector, layoutSample, typesetBox]);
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
      ? { ...archiveRef.current.document, content: chalkLeeCurrentContent(currentEditor) }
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
  const previewHeading = (preview: ChalkLeeHeadingPreview | null) => setLookPreview(preview && { css: preview.css, layout: { ...layout, styles: preview.styles } });
  const shownLayout = useMemo(() => chalkLeeVisiblePaperLayout(chalkLeeLayoutWithPaperPreview(lookLayout, paperStylePreview)), [lookLayout, paperStylePreview]);
  // A drawing being dragged, the watermark or a 装饰 picture, is drawn where the pointer takes it, not also where it was.
  const [movingDecoration, setMovingDecoration] = useState<number | null>(null);
  const inkLayout = useMemo(() => movingDecoration !== null ? { ...shownLayout, pageDecorations: shownLayout.pageDecorations?.filter((_, index) => index !== movingDecoration) } : shownLayout,
    [movingDecoration, shownLayout]);
  // The 装饰 picture chosen on its page or on the paper, by its place among the page's drawings.
  const [paperPicture, setPaperPicture] = useState<number | null>(null);
  useEffect(() => { if (paperElement !== "decoration") setPaperPicture(null); }, [paperElement]);
  const questionNumberPaper = useMemo(() => chalkLeeQuestionNumberPaperAttributes(shownLayout.questionNumbering), [shownLayout.questionNumbering]);
  const designLayoutSheet = useRef<HTMLStyleElement>(null);
  // The scope the paper carries and the scope its CSS is compiled under must be the same string for the whole life of
  // the editor: a fresh one on a later render would leave every rule written for the old scope matching nothing.
  const designScope = `doc-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  // The style sheet's rules go after the document's own CSS: the panel is the truth for what it sets, and the CSS
  // keeps what the panel cannot say — decorations, ::before, the paper around the words. The two are compiled apart
  // because the style sheet is the application's own and is the only writer of the `--chalklee-` variables the paper
  // reads back, while a document's CSS may only read them.
  // The questions drawn their own way, 只这一道, whose rules go with the sheet's, over their kinds'.
  const [ownLooks, setOwnLooks] = useState<readonly ChalkLeeOwnLookEntry[]>([]);
  const styleSource = useMemo(() => [
    chalkLeeStyleTableCss(lookLayout.styles, { numberedFrom: lookLayout.headingNumbering ? lookLayout.headingNumbering.fromLevel ?? 2 : undefined }),
    ...groupQuestionLooks(ownLooks).map(item => chalkLeeOwnLookCss(lookLayout.styles, item.category, item.own, item.ids))
  ].filter(Boolean).join("\n"), [lookLayout.styles, lookLayout.headingNumbering, ownLooks]);
  const designSource = useMemo(() => (lookPreview ? lookPreview.css : design?.css) ?? "", [lookPreview, design?.css]);
  const headingsApart = useMemo(() => chalkLeeHeadingLevelsNumberedApart(designSource), [designSource]);
  const documentSheet = useMemo(() => designSource.trim() ? compileChalkLeeDesignStyles(designSource, designScope, { panelCss: styleSource }) : null, [designSource, designScope, styleSource]);
  const designStyles = useMemo(() => mergeChalkLeeDesignStyles(
    documentSheet,
    styleSource.trim() ? compileChalkLeeDesignStyles(styleSource, designScope, { ownSheet: true }) : null
  ), [documentSheet, styleSource, designScope]);
  const designCss = designStyles?.css ?? "";
  const localColumns = !documentSheet?.needsContext && independentColumnStyles(lookLayout.styles);
  const plainColumns = !designSource && !ownLooks.length && localColumns;
  // Each box style's own decoration CSS, and the style previewed on a box while its thumbnail is pointed at.
  // A style pointed at for one box, or in 排版 for every box of its kind, shown as `boxes` has it.
  const [boxStylePreview, setBoxStylePreview] = useState<{ boxId: string; style: ChalkLeeBoxStyle; boxes?: ChalkLeeBoxStylePreview } | null>(null);
  const boxPreviews = useMemo<ChalkLeeBoxStylePreview | null>(() => boxStylePreview
    ? boxStylePreview.boxes ?? { [boxStylePreview.boxId]: { name: CHALKLEE_BOX_STYLE_PREVIEW_NAME, style: boxStylePreview.style } }
    : lookPreview?.boxes ?? null, [boxStylePreview, lookPreview]);
  const boxStylesCss = useMemo(() => {
    const root = `[data-chalklee-design="${designScope}"] .chalklee-editor-content`;
    if (!boxStylePreview) return chalkLeeBoxStylesCss(lookLayout.boxStyles, root);
    const previewed = Object.fromEntries(Object.values(boxPreviews ?? {}).map(entry => [entry.name, entry.style]));
    return chalkLeeBoxStylesCss({ ...lookLayout.boxStyles, ...previewed }, root);
  }, [lookLayout.boxStyles, boxPreviews, boxStylePreview, designScope]);
  // An unused inherited width would restyle all the text and formulas in
  // every new frame a second time while scrolling.
  const needsLabelWidth = useMemo(() => designCss.includes("--chalklee-frame-label-width")
    || boxStylesCss.includes("--chalklee-frame-label-width"), [designCss, boxStylesCss]);
  const pageMetricsRef = useRef({ currentPage: 1, pageCount: 1 });
  const paperSheetsRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(initialDormantView?.zoom ?? 100);
  const lastViewportScroll = useRef({ top: initialDormantView?.scrollTop ?? 0, left: initialDormantView?.scrollLeft ?? 0 });
  const restoredDormantScroll = useRef(false);
  const zoomGestureAnchorRef = useRef<ChalkLeeZoomAnchor | null>(null);
  const pendingZoomAnchorRef = useRef<ChalkLeeZoomAnchor | null>(null);
  /** Where the teacher was reading when the paper went out of sight as it was being fitted to a narrower pane. */
  const hiddenZoomAnchorRef = useRef<ChalkLeeZoomAnchor | null>(null);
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
  const [inspectorSolutionsHidden, setInspectorSolutionsHidden] = useState(false);
  const solutionsPresentRef = useRef<TeacherContentPresent>({ answers: initialTeacherContent.answers, analysis: initialTeacherContent.analysis });
  const teacherContentRef = useRef<TeacherContentPresent>(initialTeacherContent);
  /** Changes the paper; a function receives the paper as it is and what teacher-only content the document holds. */
  const updatePaperView = useCallback((next: (view: PaperView, present: TeacherContentPresent) => PaperView) => {
    const view = next(paperViewRef.current, teacherContentRef.current);
    if (view === paperViewRef.current) return;
    if (view.version === "teacher") setInspectorSolutionsHidden(false);
    paperViewRef.current = view;
    setPaperViewState(view);
  }, []);
  // Alternate shading is one choice for every paper; a template's sample paper shows as it prints.
  const [stripePreference, setStripePreference] = useQuestionStripesPreference();
  const showStripes = !layoutSample && stripePreference;
  const [rulerPreference, setRulerPreference] = useRulerPreference();
  const [zoom, setZoom] = useState(initialDormantView?.zoom ?? 100);
  const displayStyle = usePaperDisplayStyle(zoom / 100);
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
  const [appendixPage, setAppendixPage] = useState<number>();
  const [columnRules, setColumnRules] = useState<ChalkLeeColumnRuleStretch[] | null>(null);
  const [partialPages, setPartialPages] = useState(false);
  const [paginationReady, setPaginationReady] = useState(false);
  const [fitReady, setFitReady] = useState(false);
  // The paper first shows once it is at its fitted width and paginated, instead of jumping from 100%.
  const [layoutVisible, setLayoutVisible] = useState(false);
  const [findRequest, setFindRequest] = useState<{ id: number; text: string } | null>(null);
  // 排版: the paper is laid out by kinds rather than written; the words hold still while it is on.
  const [typesetting, setTypesetting] = useState(false);
  const typesettingRef = useRef(false);
  /** The zoom the paper was read at when 排版 began: fitted to a wider desk it never grows past it. */
  const typesetZoomCapRef = useRef<number | null>(null);
  typesettingRef.current = typesetting;
  const [typesetKind, setTypesetKind] = useState<ChalkLeeTypesetPick | null>(null);
  const typesetKindRef = useRef(typesetKind);
  typesetKindRef.current = typesetKind;
  // Paste and drop handlers are fixed when the editor is created; they reach the current image logic here.
  const imageFilesRef = useRef<(files: File[]) => void>(() => undefined);
  const lastEditorStateRef = useRef<EditorState | null>(null);
  const [, refreshSelectionControls] = useState(0);
  // Until the teacher first puts the caret in the paper, its selection rests unseen at the top (usually a bold title),
  // so the toolbar shows no pressed formatting rather than the title's.
  const [caretPlaced, setCaretPlaced] = useState(initialDormantView?.caretPlaced ?? false);
  const [contentRevision, setContentRevision] = useState(0);
  const [insertMenuOpen, setInsertMenuOpen] = useState(false);
  // What the menu asks before inserting: a table's size, or which kind of knowledge.
  const [insertPicking, setInsertPicking] = useState<"table" | "knowledge" | null>(null);
  useEffect(() => { if (!insertMenuOpen) setInsertPicking(null); }, [insertMenuOpen]);
  // Opened with the mouse, the menu leaves focus in the paper so the caret stays visible where the content goes;
  // opened from the keyboard, it takes focus at its first item.
  const insertMenuByKeyboardRef = useRef(false);
  useEffect(() => {
    if (insertMenuOpen && !insertPicking && insertMenuByKeyboardRef.current) insertMenuRef.current?.querySelector<HTMLButtonElement>(".chalklee-insert-item")?.focus();
  }, [insertMenuOpen, insertPicking]);
  const [formatMenuOpen, setFormatMenuOpen] = useState(false);
  const [textColorMenuOpen, setTextColorMenuOpen] = useState(false);
  const [highlightColorMenuOpen, setHighlightColorMenuOpen] = useState(false);
  const [penTextColor, setPenTextColor] = useState("#000000");
  const [penHighlightColor, setPenHighlightColor] = useState("#FFFF00");
  const [indentMenuOpen, setIndentMenuOpen] = useState(false);
  const [alignmentMenuOpen, setAlignmentMenuOpen] = useState(false);
  const [lastIndentAction, setLastIndentAction] = useState<"first" | "increase" | "decrease">("increase");
  const [lastAlignmentAction, setLastAlignmentAction] = useState<"left" | "center" | "right" | "justify">("center");
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false);
  const [overflowHost, setOverflowHost] = useState<HTMLDivElement | null>(null);
  /** Where a formula being written shows its tools, over the text tools it has no use for. */
  const [mathToolbarSlot, setMathToolbarSlot] = useState<HTMLDivElement | null>(null);
  const { hidden: toolbarOverflowHidden, level: toolbarCollapseLevel } = useChalkLeeToolbarOverflow(toolbarRef, toolbarRowRef, setOverflowMenuOpen, `${Boolean(split)}:${Boolean(libraryBeside)}`);
  useChalkLeeToolbarPopovers(toolbarRef);
  const overflowFocusRef = useRef<"first" | "last" | null>(null);
  const overflowPanelId = useId();
  const [insertingImage, setInsertingImage] = useState(false);
  const [pdfStatus, setPdfStatus] = useState<string | null>(null);
  const exportingPdf = pdfStatus !== null;
  const [editableFormat, setEditableFormat] = useState<"wsd" | "docx" | null>(null);
  const exportingEditable = editableFormat !== null;
  const [exportingMd, setExportingMd] = useState(false);
  const exportStatus = pdfStatus ?? (editableFormat ? `正在导出 ${editableFormat === "wsd" ? "EE" : "Word"} 文档…` : exportingMd ? "正在导出 Markdown…" : null);
  const [printing, setPrinting] = useState(false);
  const [outputAction, setOutputAction] = useState<DocumentOutputAction | null>(null);
  // The paper before the output dialog opened, shown again when it is cancelled; and whether the last file put out
  // brought the student's version too, which the dialog then starts with again.
  const outputDialogOpenedRef = useRef<PaperView | null>(null);
  const outputPairedRef = useRef(false);
  const openOutputDialog = useCallback((action: DocumentOutputAction) => {
    if (action === "wsd" && !WSD_EXPORT_ENABLED) return;
    // A keyboard shortcut can open the dialog without moving the caret out of a title.
    // Finish the source edit before the print layout is measured and copied.
    paperRef.current?.querySelector<HTMLElement>(":is([data-chalklee-frame-label] [role=textbox], .chalklee-cover-field, .chalklee-toc-title):focus")?.blur();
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
  // Its file in the workspace, which a question copied out of it is known to come from; a sample paper has none.
  const copyFileRef = useRef<ChalkLeeCopyFile | null>(null);
  copyFileRef.current = !isSample && inspector.workspaceRoot && filePath.startsWith(inspector.workspaceRoot) && /\.chalklee$/i.test(filePath)
    ? { path: filePath, relativePath: workspaceRelativePath(inspector.workspaceRoot, filePath) } : null;
  const extensions = useMemo(() => [...chalkLeeExtensions, ChalkLeeQuestionKeysExtension, chalkLeeClipboardExtension(readImageAsset, {
    appearance: () => archiveRef.current.document.appearance,
    pictures: () => archiveRef.current.manifest.assets.flatMap(({ id }) => { const picture = readImageAsset(id); return picture ? [[id, picture] as const] : []; }),
    addPicture: picture => addImageAsset({ fileName: "粘贴的图片", ...picture }),
    file: () => copyFileRef.current,
    originOf: id => questionOriginIn(archiveRef.current.document.provenance, id),
    noteOrigin: (nodeId, origin) => {
      const { document } = archiveRef.current;
      archiveRef.current = { ...archiveRef.current, document: { ...document, provenance: withQuestionOrigins(document.provenance, [{ nodeId, origin }], () => `source_${crypto.randomUUID()}`) } };
    }
  })], [readImageAsset]);
  const latinFont = useChalkLeeLatinFont();
  const chineseFont = useChalkLeeChineseFont();
  // A template pointed at in the gallery shows its page geometry (columns, facing margins, paper size) and body text too.
  const shownPageAppearance = lookPreview?.page ?? pageAppearance;
  const shownBodyAppearance = lookPreview?.body ?? bodyAppearance;
  // Whether the paper has formulas now, for the Latin face under “自动”: a blank document goes to Computer Modern once
  // a formula is typed or questions with formulas are inserted, as it would on opening again.
  const [contentHasMath, setContentHasMath] = useState(() => chalkLeeContentHasMath(archive.document.content));
  const layoutDocument = useMemo<ChalkLeeDocument>(() => chalkLeeShownDocument({
    ...archive.document,
    appearance: { ...archive.document.appearance, page: shownPageAppearance, body: shownBodyAppearance }
  }, latinFont, chineseFont, contentHasMath), [archive.document, shownPageAppearance, shownBodyAppearance, latinFont, chineseFont, contentHasMath]);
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
  const longPaper = useMemo(() => needsPaperViewport(editorContent), [editorContent]);
  const interactivePaper = !isSample && (!initialSolutionVisibility || !!agentConnection);
  useEffect(() => { modifiedAtRef.current = modifiedAt; }, [modifiedAt]);

  const outlinedDoc = useRef<ProseMirrorNode>();
  const reportOutline = useCallback((editor: Editor) => {
    const doc = paperSnapshot(editor);
    if (outlinedDoc.current === doc) return;
    outlinedDoc.current = doc;
    onOutline(buildChalkLeeOutline(doc));
  }, [onOutline]);
  useEffect(() => () => window.clearTimeout(textUiTimerRef.current), []);

  // How much room as the paper on screen says now, not as last saved.
  const transientRooms = useCallback<ChalkLeeTransientRooms>(doc => {
    const document = archiveRef.current.document, { answerSpaceAmount: _saved, ...appearance } = document.appearance;
    const amount = (doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null)?.answerSpaceAmount;
    return studentAnswerRooms({ ...document, appearance: { ...appearance, ...(amount ? { answerSpaceAmount: amount } : {}) }, content: chalkLeeContentForLayout(doc) as ChalkLeeRootNode },
      { answers: false, analysis: false });
  }, []);
  const editor = useEditor({
    injectCSS: false,
    // Start after React commits the tab. A suspended render can outlive Tiptap's initial destroy timer.
    immediatelyRender: false,
    extensions,
    content: editorContent,
    onBeforeCreate: ({ editor: nextEditor }) => {
      installNodeViewPortals(nextEditor);
      // An interactive tab can start on a specific paper version and still paginate on demand.
      if (interactivePaper && longPaper && documentSheet?.measurementCss !== null
        && (chalkLeeColumnLayout(layoutDocument.appearance.page).count === 1 || localColumns)) {
        const output = paperViewOptions(paperView, initialTeacherContent);
        const giveRoom = !layoutSample && output.answerSpace !== false && outputAnswerSpaceByDefault(initialTeacherContent, output);
        virtualizePaper(nextEditor, editorContent, giveRoom ? (doc, plugins) => initialPaperWithRooms(doc, plugins, transientRooms,
          paperSettings.subject ?? questionSubjectFrom(chalkLeePaperLead(doc, archive.document.metadata.title), "", "")) : undefined);
      }
    },
    onDestroy: () => {
      // Pictures redrawn on after the document is closed still need their originals; they are let go of afterwards.
      if (!redrawsBehindRef.current) imageDisplayUrls.clear();
      releaseChalkLeeHistoryCache();
    },
    onCreate: ({ editor: nextEditor }) => {
      if (!paperViewRef.current.subquestionSolutions) rememberProjectedSolutions(nextEditor.state.doc);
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
    onUpdate: ({ editor: nextEditor, transaction, appendedTransactions }) => {
      const nextDesign = nextEditor.state.doc.attrs.runtimeDesign ?? undefined;
      if (nextDesign !== designRef.current) {
        designRef.current = nextDesign;
        setDesign(nextDesign);
        archiveRef.current = { ...archiveRef.current, document: { ...archiveRef.current.document,
          appearance: { ...archiveRef.current.document.appearance, design: nextDesign } } };
      }
      const nextLayout = nextEditor.state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null;
      if (nextLayout && nextLayout !== layoutRef.current) {
        if (nextLayout.subquestionSolutions !== layoutRef.current.subquestionSolutions && paperViewRef.current.subquestionSolutions) {
          updatePaperView(view => ({ ...view, subquestionSolutions: undefined }));
        }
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
      // Temporary answer placement, answer space and the caret in an empty column affect layout only.
      if (transaction.getMeta(CHALKLEE_TRANSIENT_ROOMS_META) === true || chalkLeeOnlyMovedColumnCaret(transaction, appendedTransactions)) {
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
    // Keep pane resizing and page counter renders from reapplying the editor's
    // props and recalculating decorations for the same document and selection.
    editorProps: useMemo<Editor["options"]["editorProps"]>(() => ({
      attributes: {
        class: "chalklee-editor-content",
        spellcheck: isSample ? "false" : "true",
        "aria-label": isSample ? "模板样式预览区" : "ChalkLee 结构化文档编辑区"
      },
      handleScrollToSelection: deferPaperSelectionScroll,
      handleTextInput: () => isSample || typesettingRef.current,
      handleKeyDown: (_view, event) => {
        if (!isSample && typesettingRef.current) {
          // Laid out, the paper is looked at, not typed in: moving about, undo, save, print, copy and find still work.
          if (event.key === "Escape") { typesetBackRef.current(); return true; }
          if (/^(Arrow|Page|Home|End)/.test(event.key) || event.key === "Shift" || event.key === "Meta" || event.key === "Control" || event.key === "Alt") return false;
          return !((event.metaKey || event.ctrlKey) && !event.altKey && ["z", "y", "s", "p", "c", "a", "f"].includes(event.key.toLowerCase()));
        }
        if (!isSample) return false;
        if (event.metaKey || event.ctrlKey || event.altKey) return false;
        if (["Backspace", "Delete", "Enter", "Tab"].includes(event.key)) { event.preventDefault(); return true; }
        return false;
      },
      handleDOMEvents: {
        beforeinput: (_view, event) => { if (!isSample && !typesettingRef.current) return false; event.preventDefault(); return true; },
        compositionstart: (_view, event) => { if (!isSample && !typesettingRef.current) return false; event.preventDefault(); return true; },
        cut: (_view, event) => { if (!isSample && !typesettingRef.current) return false; event.preventDefault(); return true; }
      },
      handleClick: (view, _position, event) => {
        if (isSample || typesettingRef.current) return true;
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
        if (isSample || typesettingRef.current) { event.preventDefault(); return true; }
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
        if (isSample || typesettingRef.current) { event.preventDefault(); return true; }
        // A box selected whole takes only a pasted box style; its own plugin decides.
        if (selectedChalkLeeBox(view.state)) return false;
        const images = chalkLeeImageFiles(event.clipboardData);
        if (images.length) {
          event.preventDefault();
          imageFilesRef.current(images);
          return true;
        }
        const source = event.clipboardData && paperPasteSource(event.clipboardData);
        if (!source) return false;
        const text = source.trim();
        const result = parseQuestionTextBatchDetailed(text);
        const target = chalkLeeDirectQuestionPasteTarget(
          view.state.doc,
          view.state.selection.from,
          view.state.selection.to
        );
        if (!target || !result.drafts.length) {
          // A single marked answer or analysis still belongs to the question above it.
          if (splitChalkLeeQuestionRegionMarkerPaste(source)) return false;
          const paste = pastePaperSource(view.state, source, target);
          if (paste) {
            event.preventDefault();
            view.dispatch(paste);
            view.dispatch(closeHistory(view.state.tr));
            return true;
          }
          if (!result.drafts.length) return false;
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
          const replacement = recognizedContent.map(node => withSourceFormulas(view.state.schema.nodeFromJSON(node)));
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
    }), [isSample, updatePaperView])
  });

  const background = shownPageAppearance.background;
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
    const paper = paperRef.current, sheet = designLayoutSheet.current;
    if (!paper || !designCss || !sheet) return;
    // A measurement batch has its own label rules. Its temporary nodes must
    // not rewrite the live sheet and schedule another layout on every batch.
    const content = editor && paperViewport(editor) ? editor.view.dom : paper;
    const sync = () => {
      // Updating the labels of newly mounted questions need not render
      // the whole editor on every turn of the page.
      const css = chalkLeeDesignLayoutCss(content, designScope);
      if (sheet.textContent !== css) sheet.textContent = css;
      paginationSchedulerRef.current?.schedule();
    };
    // React node views mount after the editor's initial layout effect, and can
    // replace their DOM after transactions. Reconcile once they are present.
    // Embedded/background browser views can pause animation frames. Semantic
    // label alignment must not depend on a frame becoming available.
    const observer = new MutationObserver(records => {
      // Custom sheets can style the label based on arbitrary neighbours.
      if (documentSheet?.measurementCss === null || designLabelsChanged(records)) sync();
    });
    observer.observe(content, { childList: true, subtree: true });
    sync();
    return () => observer.disconnect();
  }, [designCss, designScope, documentSheet, editor]);

  const editorDoc = editor?.state.doc;
  useLayoutEffect(() => {
    const next = editorDoc ? chalkLeeOwnLooksIn(editorDoc) : [];
    setOwnLooks(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
  }, [editorDoc]);
  // The same object while answers and analysis stay as written, so the switches under the paper are not told again.
  const solutionsPresent = useMemo(() => {
    const last = solutionsPresentRef.current;
    if (!editorDoc) return last;
    const next = chalkLeeSolutionsPresent(editorDoc);
    const subquestionSolutions: PaperView["subquestionSolutions"] = !isSample && hasSubquestionSolutions(editorDoc)
      ? layout.subquestionSolutions ?? "together" : undefined;
    return next.answers === last.answers && next.analysis === last.analysis && subquestionSolutions === last.subquestionSolutions
      ? last : { ...next, subquestionSolutions };
  }, [editorDoc, isSample, layout.subquestionSolutions]);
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
  const subquestionSolutions = shownOutput.subquestionSolutions;
  useLayoutEffect(() => {
    if (!editor) return;
    // Formula and picture views may mount synchronously when a region moves.
    // Finish React's commit before changing the editable tree.
    let current = true;
    queueMicrotask(() => {
      if (!current || editor.isDestroyed) return;
      const change = showSubquestionSolutions(editor.state, subquestionSolutions);
      if (change) editor.view.dispatch(change);
    });
    return () => { current = false; };
  }, [editor, subquestionSolutions]);
  // The room the paper gives worked questions while it prints no solutions under them, on the paper as it prints.
  const transientRoomsShown = showAnswerSpace && !layoutSample && outputAnswerSpaceByDefault(solutionsPresent, shownOutput);
  useEffect(() => {
    if (editor && !editor.isDestroyed) setChalkLeeTransientRooms(editor, transientRoomsShown ? transientRooms : null);
  }, [editor, transientRooms, transientRoomsShown]);
  // Answers and analysis collected at the end of the paper, on a page of their own after it, as they print.
  const solutionsAtEnd = shownOutput.solutionPlacement === "end" && !layoutSample;
  const solutionColumns = solutionsAtEnd ? shownOutput.solutionColumns ?? 1 : 1;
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
      if (patch.marginsPt?.left === 0 && chalkLeePaperElements(editor.state.doc.attrs.runtimeLayout).seal) setEditorNotice("密封线需要左页边距，请先关闭密封线。");
      else if ((proposed.columnCount ?? 1) > chalkLeeColumnLayout(proposed).maxCount) setEditorNotice("栏宽不足，请先减少栏数、缩小栏间距或页边距。");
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
    if (!editor) return;
    const transaction = chalkLeePaperElementsTransaction(editor.state, patch);
    if (!transaction) {
      if (patch.seal) setEditorNotice("左侧没有空间放密封线，请先调整页边距或栏数。");
      return;
    }
    editor.view.dispatch(closeHistory(transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
  }, [editor]);
  // 排版 lists 题目出处 and 题目难度 whether a question has one or not, and says where none has.
  const hasCitations = useMemo(() => Boolean(editorDoc && chalkLeeDocumentHasCitations(editorDoc)), [editorDoc]);
  const hasDifficulty = useMemo(() => Boolean(editorDoc && chalkLeeDocumentHasDifficulty(editorDoc)), [editorDoc]);
  const paperElements = useMemo(() => {
    const none = [...hasCitations ? [] : ["citations" as const], ...hasDifficulty ? [] : ["difficulty" as const]];
    return { ...chalkLeePaperElements(layout), ...none.length ? { none } : {} };
  }, [layout, hasCitations, hasDifficulty]);
  // An empty cover, contents, header or footer position adds one in its standard look and selects it.
  // A contents page added later takes the template's look of one, as one there when the template was taken did.
  const templateContentsRef = useRef<ChalkLeeTableOfContents>({});
  const addPaperElement = useCallback((element: ChalkLeePaperElement) => {
    changePaperElements(element === "cover" ? { cover: {} } : element === "toc" ? { tableOfContents: templateContentsRef.current } : { [element]: true });
    setPaperElement(element);
  }, [changePaperElements]);
  // Gone from the paper (turned off, undone, emptied), it is no longer selected.
  const paperElementOn = (element: ChalkLeePaperElement) => Boolean(element === "toc" ? paperElements.tableOfContents
    : element === "watermark" ? paperElements.watermark || paperElements.watermarkImage : paperElements[element]);
  // 排版 and a template open a part's page from its row whether it is on or not: its switch is there.
  const selectedPaperElement = paperElement && (paperElementOn(paperElement) || typesetting || isSample) ? paperElement : null;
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
    // Room given to a question shows, also while the paper leaves it out.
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
    dom.addEventListener(CHALKLEE_QUESTION_ROOM_SHOW_EVENT, showSpace);
    dom.addEventListener(CHALKLEE_APPENDIX_READONLY_NOTICE_EVENT, notifyAppendixReadOnly);
    dom.addEventListener(CHALKLEE_EDIT_APPENDIX_QUESTION_EVENT, editAppendixQuestion);
    return () => {
      dom.removeEventListener(CHALKLEE_QUESTION_NOTE_OPEN_EVENT, show);
      dom.removeEventListener(CHALKLEE_QUESTION_ROOM_SHOW_EVENT, showSpace);
      dom.removeEventListener(CHALKLEE_APPENDIX_READONLY_NOTICE_EVENT, notifyAppendixReadOnly);
      dom.removeEventListener(CHALKLEE_EDIT_APPENDIX_QUESTION_EVENT, editAppendixQuestion);
    };
  }, [editor, updatePaperView]);
  const contentsPages = useMemo(() => editorDoc ? chalkLeeEditorContentsPages(editorDoc, shownLayout, shownPageAppearance) : [], [editorDoc, shownLayout, shownPageAppearance]);
  const frontPages = chalkLeeFrontPageCount(shownLayout, Math.max(1, contentsPages.length));
  // How far a book's left-hand sheets stand aside from its right-hand ones; the paper is as wide as both together.
  const sheetsAsidePx = pageMetrics.pageCount - frontPages > 1 ? chalkLeeSheetShiftPx(layoutDocument.appearance.page, frontPages + 1, frontPages) : 0;
  // A contents entry clicked on the paper puts the caret at the start of its heading.
  const goToHeading = useCallback(async (id: string) => {
    if (!editor) return;
    const ready = preparePaperTarget(editor, id);
    if (ready && !await ready) return;
    let position: number | null = null;
    editor.state.doc.forEach((node, offset) => { if (position === null && node.type.name === "heading" && node.attrs.id === id) position = offset; });
    // The solutions collected at the end are only shown.
    if (position === null && id !== CHALKLEE_OUTPUT_APPENDIX_OUTLINE_ID) return;
    if (position !== null) editor.chain().setTextSelection(position + 1).focus(undefined, { scrollIntoView: false }).run();
    editor.view.dom.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ block: "start", behavior: ready ? "instant" : "smooth" });
  }, [editor]);
  const omitFromContents = useCallback((id: string) => {
    const transaction = editor ? chalkLeeTocListingTransaction(editor.state, id, false) : null;
    if (!editor || !transaction) return;
    // The contents is selected, so the panel shows where to list the heading again.
    setPaperElement("toc");
    editor.view.dispatch(closeHistory(transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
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
  // The cover keeps formulas from the first heading. File metadata and drawing placeholders use its plain name.
  const { paperTitle, coverTitle } = useMemo(() => {
    const fallback = archiveRef.current.document.metadata.title;
    for (let index = 0; editorDoc && index < editorDoc.childCount; index++) {
      const node = editorDoc.child(index);
      if (node.type.name !== "heading" || Number(node.attrs.level ?? 1) !== 1) continue;
      const heading = node.toJSON();
      const paperTitle = chalkLeeTitleFromContent({ type: "doc", content: [heading] }, fallback);
      return { paperTitle, coverTitle: headingTitleSource(heading) || paperTitle };
    }
    return { paperTitle: fallback, coverTitle: fallback };
  }, [editorDoc, archive.document.metadata.title]);
  const paperLead = useMemo(() => editorDoc ? chalkLeePaperLead(editorDoc, paperTitle) : "", [editorDoc, paperTitle]);
  // The chapter and section each page is in, for a header or drawing that names them; kept while they read the same.
  const runningHeadingsRef = useRef<ChalkLeeRunningHeadings | undefined>(undefined);
  const runningHeadings = useMemo(() => {
    if (!editorDoc || !chalkLeeLayoutNamesHeadings(lookLayout)) return undefined;
    const headings: { level: number; text: string; page: number }[] = [];
    editorDoc.forEach(node => {
      const level = Number(node.attrs.level ?? 1);
      const sheet = node.type.name === "heading" && level <= 2 ? headingPages[String(node.attrs.id)] : undefined;
      if (sheet !== undefined) headings.push({ level, text: node.textContent.replace(/\s+/g, " ").trim(), page: sheet - frontPages + 1 });
    });
    const next = chalkLeeRunningHeadings(headings, Math.max(1, pageMetrics.pageCount - frontPages));
    const previous = runningHeadingsRef.current;
    return runningHeadingsRef.current = previous && JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
  }, [editorDoc, lookLayout, headingPages, frontPages, pageMetrics.pageCount]);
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
  const paperContext = useMemo(() => {
    const { region, citation } = resolvePaperSource(paperLead, paperPath, paperSettings);
    return { ...questionPaperSettled(questionPaperDetected(paperLead, paperPath, documentTags), paperSettings), region, citation };
  }, [paperLead, paperPath, documentTags, paperSettings]);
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
    if (!visible) return;
    const timer = window.setTimeout(readKnowledge, paperViewport(editor) ? 800 : 300);
    return () => window.clearTimeout(timer);
  }, [visible, editor, editor?.state.doc, isSample, readKnowledge]);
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
    const sync = () => setCaretKnowledgeId(chalkLeeKnowledgeAt(knowledgeSpansRef.current, editor.state.selection.$from)?.id ?? null);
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
      setPlacedKnowledgeId(editorFocusedRef.current ? chalkLeeKnowledgeAt(knowledgeSpans, editor.state.selection.$from)?.id ?? null : null);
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
  // F3, as teachers know it: the paragraph the caret is in, formatted by hand, gives its look to every paragraph of its
  // kind — the same step as 所有标题 2 都改成这样 in its tag's menu.
  useEffect(() => {
    if (!editor) return;
    const dom = editor.view.dom;
    const spread = (event: KeyboardEvent) => {
      if (event.key !== "F3" || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || !editor.isEditable) return;
      event.preventDefault();
      const result = chalkLeeCaretKindLookTransaction(editor.state);
      if (!result) return;
      editor.view.dispatch(closeHistory(result.transaction));
      editor.view.dispatch(closeHistory(editor.state.tr));
      setEditorNotice(chalkLeeKindLookWords(result.label).done);
    };
    dom.addEventListener("keydown", spread);
    return () => dom.removeEventListener("keydown", spread);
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
        setEditorNotice(`已把所有${chalkLeeHeadingLevelName(level)}改成这样，可撤销`);
      });
    };
    editor.on("update", restyle);
    return () => { editor.off("update", restyle); };
  }, [editor, isSample]);
  // The document's whole look: its layout, chosen in document properties.
  useLayoutEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const transaction = chalkLeeTitlePreviewTransaction(editor.state, lookPreview?.page);
    if (transaction) editor.view.dispatch(transaction);
  }, [editor, lookPreview?.page]);
  const currentDocument = useCallback(() => ({ ...archiveRef.current.document, content: chalkLeeContentForLayout(editor!.state.doc) as ChalkLeeRootNode }), [editor]);
  const previewLayout = useCallback((chosen: ChalkLeeLayout | null, previous?: ChalkLeeLayout) => {
    if (!chosen || !editor) { setLookPreview(null); return; }
    setLookPreview(chalkLeeLayoutLookPreview(currentDocument(), chosen, previous));
  }, [editor, currentDocument]);
  // Choosing the template the document is in takes it back to that template; a new version of it, when not `restore`, is
  // taken like any other.
  const applyLayout = useCallback((chosen: ChalkLeeLayout, previous?: ChalkLeeLayout, restore = chalkLeeRestoresLayout(chosen, previous)) => {
    if (!editor || !editor.isEditable) return;
    setLookPreview(null);
    flushChalkLeePendingEditorDrafts(editor);
    const before = currentDocument();
    const { document: next, transaction } = chalkLeeLayoutTransaction(editor.state, before, chosen,
      (nodes, document) => prepareInsertedEditorContent(nodes, document).map(node => projectChalkLeeGroupSolutions(node, undefined, chalkLeeSolutionsUnderEach(document.appearance))), previous, restore);
    if (JSON.stringify(next.appearance) === JSON.stringify(before.appearance) && JSON.stringify(next.content) === JSON.stringify(before.content)) {
      setEditorNotice(`已是“${chosen.name}”模板`);
      return;
    }
    editor.view.dispatch(closeHistory(transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
    setEditorNotice(chalkLeeCurrentLayoutName(before) === chosen.name ? `已恢复“${chosen.name}”模板的样子，可撤销` : `已换成“${chosen.name}”模板，可撤销恢复`);
  }, [editor, currentDocument]);
  // 配色: the same look in other colours. A template changed afterwards keeps the colours chosen here.
  const palette = useMemo(() => chalkLeePaletteOf(design?.css), [design?.css]);
  // The template the document is in, in its colours: whose looks its kinds may take, and what a template saved from it
  // keeps of.
  const [savedLayouts] = useChalkLeeSavedLayouts(!isSample);
  // archiveRef follows design and layout, so this is the template taken last, not the one the document was opened in.
  const templateName = useMemo(() => chalkLeeCurrentLayoutName(archiveRef.current.document), [archive.document, design, layout]);
  const documentTemplate = useMemo(() => isSample ? undefined : chalkLeeTakenTemplate(templateName, savedLayouts, palette), [isSample, templateName, savedLayouts, palette]);
  templateContentsRef.current = documentTemplate?.tableOfContentsStyle ? { style: documentTemplate.tableOfContentsStyle } : {};
  const inPalette = useCallback((chosen: ChalkLeeLayout) => chalkLeeTemplateInPalette(chosen, palette), [palette]);
  const previewPalette = useCallback((chosen: ChalkLeePalette | null | undefined, template?: ChalkLeeLayout) => {
    if (!editor || chosen === undefined) { setLookPreview(null); return; }
    setLookPreview(chalkLeePaletteLookPreview(currentDocument(), chosen, template));
  }, [editor, currentDocument]);
  const applyPalette = useCallback((chosen: ChalkLeePalette | null, template?: ChalkLeeLayout) => {
    if (!editor || !editor.isEditable) return;
    setLookPreview(null);
    flushChalkLeePendingEditorDrafts(editor);
    const before = currentDocument();
    const { document: next, transaction } = chalkLeePaletteTransaction(editor.state, before, chosen, template,
      (nodes, document) => prepareInsertedEditorContent(nodes, document).map(node => projectChalkLeeGroupSolutions(node, undefined, chalkLeeSolutionsUnderEach(document.appearance))));
    if (JSON.stringify(next.appearance) === JSON.stringify(before.appearance)) return;
    setEditorNotice(null);
    editor.view.dispatch(closeHistory(transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
  }, [editor, currentDocument]);
  // A document that never took a template is in the standard look by having none, and is not changed from it.
  const looksLike = useCallback((chosen: ChalkLeeLayout) => !editor || !archiveRef.current.document.appearance.design?.name?.trim()
    || chalkLeeLooksLike(currentDocument(), chosen), [editor, currentDocument]);
  // One that keeps to its template goes along when that template is edited, with what the teacher set besides.
  const followsTemplate = useCallback((chosen: ChalkLeeLayout) => !editor || !archiveRef.current.document.appearance.design?.name?.trim()
    || chalkLeeFollowsLayout(currentDocument(), chosen), [editor, currentDocument]);
  // The document goes by the template its look was just saved as, or a new name of it; only a label, not an edit to undo.
  const adoptLayoutName = useCallback((name: string) => {
    if (!editor || editor.isDestroyed || !editor.isEditable) return;
    const design = editor.state.doc.attrs.runtimeDesign as ChalkLeeDesign | null;
    if (design?.name === name) return;
    editor.view.dispatch(editor.state.tr.setDocAttribute("runtimeDesign", { css: "", ...design, name }).setMeta("addToHistory", false));
  }, [editor]);
  // Editing the template this document goes by, unchanged, from its own properties: the document follows what the
  // template becomes when it is saved, as one undoable step, and the sample's notice names it. A document changed
  // since keeps its own look, as do other documents in the template until it is chosen again.
  const followedTemplateRef = useRef<{ layout: ChalkLeeLayout; builtIn: boolean } | null>(null);
  const editTemplate = useCallback((chosen: ChalkLeeLayout, builtIn: boolean) => {
    followedTemplateRef.current = chalkLeeCurrentLayoutName(archiveRef.current.document) === chosen.name && followsTemplate(inPalette(chosen)) ? { layout: chosen, builtIn } : null;
    openLayoutSample?.(chosen, builtIn);
  }, [openLayoutSample, followsTemplate, inPalette]);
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
      if (editor.isDestroyed || !editor.isEditable || chalkLeeCurrentLayoutName(archiveRef.current.document) !== followed.layout.name || !followsTemplate(inPalette(followed.layout))) return;
      applyLayout(inPalette(detail.layout), inPalette(followed.layout), false);
      followedTemplateRef.current = { layout: detail.layout, builtIn: false };
      setEditorNotice(`已换上${followed.builtIn ? "" : "更新后的"}“${detail.layout.name}”模板，可撤销`);
      detail.followed.push(filePath.split(/[\\/]/).pop()?.replace(/\.chalklee$/i, "") || "这份文档");
    };
    window.addEventListener(CHALKLEE_LAYOUT_SAVED_EVENT, follow);
    return () => window.removeEventListener(CHALKLEE_LAYOUT_SAVED_EVENT, follow);
  }, [editor, isSample, applyLayout, followsTemplate, inPalette, filePath]);
  const [savingTemplate, setSavingTemplate] = useState(false);
  // Which style each kind of block is drawn in is said by the blocks, not the layout.
  const kindLooks = editor ? JSON.stringify(chalkLeeBoxKinds(editor.state.doc).map(kind => [kind.key, kind.style])) : "";
  const looks = useMemo<ChalkLeeDocumentLooks | undefined>(() => editor ? {
    current: chalkLeeCurrentLayoutName(archiveRef.current.document),
    own: chalkLeeLayoutFromDocument(archiveRef.current.document, chalkLeeCurrentLayoutName(archiveRef.current.document) ?? "", documentTemplate ? { parent: documentTemplate } : {}),
    kept: () => chalkLeeLayoutFromDocument(currentDocument(), chalkLeeCurrentLayoutName(archiveRef.current.document) ?? "", documentTemplate ? { parent: documentTemplate } : {}),
    body: documentBody,
    bodyFor: (chosen, previous) => shownBodyFor(chalkLeeLayoutAppliedBody(bodyAppearance, chosen, previous)),
    palette, coloured: chalkLeeLookHasColours(archiveRef.current.document.appearance), previewPalette, applyPalette,
    preview: previewLayout, apply: applyLayout, looksLike, adopt: adoptLayoutName, notice: setEditorNotice,
    ...(sampleInspector.askAssistant ? { askAssistant: sampleInspector.askAssistant } : {}),
    ...(openLayoutSample ? { editSample: editTemplate, createSample: createTemplate } : {}),
    // A sample paper is a template already: it is not kept again with its words, nor made into new documents.
    ...(isSample ? {} : { withContent: () => chalkLeeLayoutFromDocument(currentDocument(), "", { keepContent: true }) }),
    ...(!isSample && layoutSamples?.newDocument ? { newDocument: (chosen: ChalkLeeLayout) => layoutSamples.newDocument?.(chosen, filePath) } : {})
  // archiveRef follows design, layout and page, which are listed so the looks follow them.
  } : undefined, [editor, kindLooks, design, layout, documentTemplate, pageAppearance, documentBody, bodyAppearance, shownBodyFor, palette, previewPalette, applyPalette, previewLayout, applyLayout, looksLike, adoptLayoutName, sampleInspector.askAssistant, openLayoutSample, editTemplate, createTemplate, isSample, currentDocument, layoutSamples, filePath]);
  // The properties' selection page shows what was selected last on the paper: a cover, contents, header or footer over
  // the caret's question or a box selected whole. Moving the caret on into headings or plain text keeps it, so the
  // properties do not change under the teacher while typing; only selecting something else does.
  const paperSubject: ChalkLeeInspectorSubject | null = selectedPaperElement ? { kind: "paperElement", element: selectedPaperElement }
    : questionId ? { kind: "question", id: questionId, label: null }
    : selectedBoxId && selectedBoxId !== caretKnowledgeId ? { kind: "box", id: selectedBoxId }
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
  const showSampleHover = useCallback((element: HTMLElement | null, label: string) => {
    if (!element || !paperRef.current) { setSampleHover(null); return; }
    const rect = layoutSampleOverlayRect(element, paperRef.current, zoom);
    setSampleHover(rect ? { label, rect } : null);
  }, [zoom]);
  const clearSampleBoxSelection = useCallback(() => {
    if (!editor || editor.isDestroyed || !selectedChalkLeeBox(editor.state)) return;
    editor.view.dispatch(editor.state.tr.setSelection(Selection.atStart(editor.state.doc)).setMeta("addToHistory", false));
  }, [editor]);
  // A class's question on the sample paper opens its class's page, where its numbers, frame and looks are.
  const [sampleKind, setSampleKind] = useState<{ key: string | null } | null>(null);
  const openTemplateBox = useCallback((id: string | null) => {
    setSampleHover(null);
    if (!id) {
      setOpenTemplateBoxId(null);
      clearSampleBoxSelection();
      return;
    }
    setPaperElement(null);
    setOpenDocumentStyles(null);
    setSampleKind({ key: null });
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
      setPaperElement(null);
      setOpenTemplateBoxId(null);
      clearSampleBoxSelection();
      inspector.showProperties("document");
      setSampleKind({ key: null });
    }
    setOpenDocumentStyles(part);
  }, [clearSampleBoxSelection, inspector.showProperties]);
  const openTemplateKind = useCallback((key: string) => {
    openTemplateStylePart(null);
    setSampleHover(null);
    setPaperElement(null);
    setOpenTemplateBoxId(null);
    clearSampleBoxSelection();
    inspector.showProperties("document");
    setSampleKind({ key });
  }, [openTemplateStylePart, clearSampleBoxSelection, inspector.showProperties]);
  const openTemplateRunningElement = useCallback((element: ChalkLeePaperElement) => {
    setSampleHover(null);
    setOpenDocumentStyles(null);
    setOpenTemplateBoxId(null);
    setSampleKind({ key: null });
    clearSampleBoxSelection();
    setPaperElementPageClosed(false);
    setPaperElement(element);
    inspector.showProperties("document");
  }, [clearSampleBoxSelection, inspector.showProperties]);
  const hoverTemplateBox = useCallback((id: string | null) => {
    if (!id || !paperRef.current) { setSampleHover(null); return; }
    const box = paperRef.current.querySelector<HTMLElement>(`.chalklee-box[data-node-id="${CSS.escape(id)}"]`);
    if (!box) { setSampleHover(null); return; }
    const title = frameLabelText(box);
    showSampleHover(box, title || DEFAULT_SAMPLE_BOX_LABEL);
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
    && (paperElementOn(heldSubject.element) || typesetting || isSample) ? heldSubject.element : null;
  const choosingDecoration = subjectPaperElement === "decoration" && paperElements.decoration === null;
  const subjectQuestionId = subjectQuestion?.id ?? null, subjectQuestionLabel = subjectQuestion?.label ?? null;
  const provenance = archiveRef.current.document.provenance;
  const questionSourcePath = useMemo(() => subjectQuestionId ? questionOriginIn(provenance, subjectQuestionId)?.relativePath : undefined,
    [provenance, subjectQuestionId]);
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
      if (node.type.name === "box") boxes.push({ id: String(node.attrs.id), label: chalkLeeBoxLabel(layout, node.attrs).trim() || `第 ${boxes.length + 1} 个框` });
    });
    const previous = boxesRef.current;
    if (previous.length !== boxes.length || previous.some((box, index) => box.id !== boxes[index].id || box.label !== boxes[index].label)) boxesRef.current = boxes;
    return boxesRef.current;
  }, [editorDoc, layout]);
  const templateBoxes = useMemo<ChalkLeeTemplateBoxItem[] | undefined>(() => {
    if (!isSample || !editorDoc) return undefined;
    const customKeywords = layout.templateBoxKeywords;
    const claimedKinds = new Set<string>();
    const items: ChalkLeeTemplateBoxItem[] = [];
    editorDoc.forEach(node => {
      if (node.type.name !== "box") return;
      const id = String(node.attrs.id);
      const rawLabel = chalkLeeBoxLabel(layout, node.attrs).trim();
      const isDefault = isDefaultSampleBoxLabel(node.attrs.label);
      const label = isDefault ? DEFAULT_SAMPLE_BOX_LABEL : rawLabel || `第 ${items.length + 1} 种`;
      let keywords: string[] = [];
      if (!isDefault) {
        const kind = chalkLeeLabelKind(label);
        const firstOfKind = Boolean(kind && !claimedKinds.has(kind));
        if (kind) claimedKinds.add(kind);
        keywords = customKeywords && Object.prototype.hasOwnProperty.call(customKeywords, id)
          ? [...customKeywords[id]]
          : chalkLeeDefaultBoxKeywords(label, firstOfKind);
      }
      items.push({ id, label, isDefault, keywords });
    });
    // 默认, for every other name, comes last.
    items.sort((a, b) => Number(a.isDefault) - Number(b.isDefault));
    return items;
  }, [isSample, editorDoc, layout]);
  const templateBoxesRef = useRef(templateBoxes);
  templateBoxesRef.current = templateBoxes;
  const changeTemplateBoxKeywords = useCallback((boxId: string, keywords: readonly string[]) => {
    if (!editor || editor.isDestroyed) return;
    const transaction = chalkLeeTemplateBoxKeywordsTransaction(editor.state, boxId, keywords, templateBoxesRef.current);
    if (!transaction) return;
    editor.view.dispatch(closeHistory(transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
  }, [editor]);
  const addTemplateBox = useCallback((label: string) => {
    if (!editor || editor.isDestroyed) return;
    const created = chalkLeeAddTemplateBoxTransaction(editor.state, label);
    if (!created) return;
    editor.view.dispatch(closeHistory(created.transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
    setEditorNotice(`已添加“${label}”，可直接挑选样式`);
    window.requestAnimationFrame(() => openTemplateBox(created.boxId));
  }, [editor, openTemplateBox]);
  const renameTemplateBox = useCallback((boxId: string, nextLabel: string) => {
    if (!editor || editor.isDestroyed) return;
    const transaction = chalkLeeRenameTemplateBoxTransaction(editor.state, boxId, nextLabel);
    if (!transaction) return;
    editor.view.dispatch(closeHistory(transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
    setEditorNotice(`已改名为“${nextLabel}”，可撤销`);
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
    setEditorNotice(label ? `已删除“${label}”，叫这些名称的改用默认样式，可撤销` : "已删除，可撤销");
  }, [editor, layout]);
  const paperLabels = useMemo(() => {
    if (!isSample && !typesetting) return undefined;
    const headerFooter = chalkLeeHeaderFooter({ headerFooter: layout.headerFooter });
    return {
      cover: chalkLeeCurrentCoverPreset(layout.cover)?.name ?? null,
      toc: chalkLeeCurrentTocPreset(layout.tableOfContents)?.name ?? null,
      header: chalkLeeCurrentRunningPreset(headerFooter, headerFooter.header)?.name ?? null,
      footer: chalkLeeCurrentRunningPreset(headerFooter, headerFooter.footer)?.name ?? null,
      seal: CHALKLEE_SEAL_LOOKS.find(look => look.id === chalkLeeSealOf(layout.pageDecorations)?.look)?.name ?? null,
      watermark: ((watermark) => watermark?.kind === "image" ? "图片" : watermark?.text ?? null)(chalkLeeWatermarkOf(layout.pageDecorations)),
      decoration: ((items) => items.length > 1 ? `${items.length} 个` : items[0]?.name ?? null)(chalkLeeDecorationItems(layout.pageDecorations)),
      citations: CHALKLEE_CITATION_LOOKS.find(look => look.id === (layout.citationStyle?.look ?? "paren"))?.name ?? null,
      difficulty: CHALKLEE_DIFFICULTY_LOOKS.find(look => look.id === (layout.difficultyStyle?.look ?? "stars"))?.name ?? null
    };
  }, [isSample, typesetting, layout.headerFooter, layout.cover, layout.tableOfContents, layout.pageDecorations, layout.citationStyle, layout.difficultyStyle]);
  const [layPageSeq, setLayPageSeq] = useState(0);
  const [requestedLayPage, setRequestedLayPage] = useState<ChalkLeeLayPage | null>(null);
  const requestLayPage = useCallback((page: ChalkLeeLayPage) => {
    setRequestedLayPage(page);
    setLayPageSeq(seq => seq + 1);
  }, []);
  // 排版's 版面: a part of the paper that is on opens its settings, as a click on it on the paper does.
  const openPaperElementPage = useCallback((element: ChalkLeePaperElement) => {
    setPaperElementPageClosed(false);
    setPaperElement(element);
    requestLayPage(chalkLeeLayPageOf(element));
  }, [requestLayPage]);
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
  // Out of the question bank and back in it: the words stay on the paper as they are.
  const dismissKnowledge = useCallback((span: ChalkLeeKnowledgePiece) => {
    applyKnowledgeMarks(document => withoutKnowledge(document, knowledgePath, span.id), "已移出题库，内容留在原处，可撤销");
  }, [applyKnowledgeMarks, knowledgePath]);
  // Knowledge with no frame, as an older document has it: 排版 says how many and frames them all.
  const unframedKnowledge = useMemo(() => editor && typesetting && !isSample ? chalkLeeUnframedKnowledge(editor.state.doc, knowledgeSpans).length : 0, [editor, typesetting, isSample, knowledgeSpans]);
  const frameKnowledge = useCallback(() => {
    if (!editor || editor.isDestroyed || !editor.isEditable) return;
    const transaction = chalkLeeFrameKnowledgeTransaction(editor.state, knowledgeTitle, knowledgePath);
    if (!transaction) return;
    editor.view.dispatch(closeHistory(transaction));
    editor.view.dispatch(closeHistory(editor.state.tr));
    readKnowledge();
    setEditorNotice("已改成知识要点，标题留在外面，可撤销");
  }, [editor, knowledgeTitle, knowledgePath, readKnowledge]);
  const restoreKnowledge = useCallback((span: ChalkLeeKnowledgePiece) => {
    applyKnowledgeMarks(document => withKnowledgeRemoved(document, [span.id], false), "已放回题库");
  }, [applyKnowledgeMarks]);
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
    setPaperElementPageClosed(false);
    setOpenDocumentStyles(null);
    setOpenTemplateBoxId(null);
  }, [selectedPaperElement]);
  useTypesetGuard(editor, typesetting && !isSample);
  const changeTypesetting = useCallback((on: boolean) => {
    if (on === typesettingRef.current) return;
    // The panes make room and the paper stays the size it was read at.
    typesetZoomCapRef.current = on ? zoomRef.current : null;
    setTypesetting(on);
    if (on) setFindRequest(null);
    inspector.typesetSide?.(on);
  }, [inspector.typesetSide]);
  // A kind of box picked in 排版 opens the box page, for all boxes of the kind: the one picked stands for them.
  /** A table picked by itself, drawn its own way or the document's. */
  const typesetTableId = chalkLeeTypesetTableId(typesetKind?.kind);
  const typesetBoxId = typesetKind && chalkLeeIsBoxKind(typesetKind.kind) && typeof typesetKind.at === "number" && editor
    ? (() => { const node = editor.state.doc.nodeAt(typesetKind.at); return node?.type.name === "box" ? String(node.attrs.id) : null; })() : null;
  // The page of a whole kind reads its look from one that has no look of its own, where the one picked has.
  const typesetKindBoxId = typesetBoxId && editor ? chalkLeeBoxKindMembers(editor.state.doc, typesetKind!.kind).find(member => !member.alone)?.id ?? null : null;
  // A class or a part of a question picked in 排版 opens the class's page of numbering and looks, on that part.
  // The paper's numbers are 普通题's: picked, they open its page, where they are chosen.
  const typesetClass = typesetKind ? typesetKind.kind === CHALKLEE_TYPESET_NUMBERS ? { category: CHALKLEE_ORDINARY_CATEGORY, part: "" as const }
    : chalkLeeClassOfKind(typesetKind.kind) : null;
  // Called by the class's current name, which its page can change (a new prefix renames nothing, but a part's name follows).
  // A class, and a special paragraph renamed while picked (说明 → 提示), go by the name the style sheet gives them now.
  const typesetLabel = (typesetClass || typesetKind?.kind.startsWith("role.")) && editor
    ? chalkLeeStyleKeyLabel(typesetKind!.kind, (editor.state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null)?.styles) : typesetKind?.label ?? null;
  // 只这一道, 只这一处: the question or block picked, changed by itself. Picking one that has a look of its own turns to it.
  const typesetAlone = Boolean(typesetKind?.alone);
  const setTypesetAlone = useCallback((alone: boolean) => setTypesetKind(current => current && { ...current, alone }), []);
  const typesetAloneAt = useCallback((kind: string, at: number | null) => {
    if (!editor || editor.isDestroyed || at === null) return false;
    if (chalkLeeIsBoxKind(kind)) return editor.state.doc.nodeAt(at)?.attrs.ownStyle === true;
    if (/^h[1-6]$/.test(kind)) return chalkLeeOneHeadingLook(editor.state, at)?.changed === true;
    return chalkLeeClassOfKind(kind)?.part === "" && Boolean(chalkLeeOwnLookOf(chalkLeeQuestionAt(editor.state.doc, at)?.node));
  }, [editor]);
  const typesetQuestion = (() => {
    if (!typesetClass || typesetClass.part || !editor) return null;
    const found = chalkLeeQuestionAt(editor.state.doc, typesetKind?.at);
    return found && chalkLeeQuestionCategoryOf(found.node.attrs.category) === typesetClass.category ? { id: String(found.node.attrs.id), ownLook: chalkLeeOwnLookOf(found.node) } : null;
  })();
  const typesetQuestionMany = Boolean(typesetQuestion && editor && (chalkLeeCategoryCounts(editor.state.doc).get(typesetClass!.category) ?? 0) > 1);
  // The heading picked, changed by itself where the paper has others of its level or it was formatted by hand.
  const typesetHeading = (() => {
    if (!typesetKind || !editor || typeof typesetKind.at !== "number" || !/^h[1-6]$/.test(typesetKind.kind)) return null;
    const own = chalkLeeOneHeadingLook(editor.state, typesetKind.at);
    const level = Number(typesetKind.kind.slice(1)), node = own ? editor.state.doc.nodeAt(typesetKind.at)! : null;
    if (!own || Number(node!.attrs.level) !== level) return null;
    let others = false;
    editor.state.doc.forEach(other => { if (other !== node && other.type.name === "heading" && Number(other.attrs.level) === level) others = true; });
    return others || own.changed ? { at: typesetKind.at, id: String(node!.attrs.id), changed: own.changed, alone: typesetAlone, onAlone: setTypesetAlone } : null;
  })();
  // What shows as picked: every place of the kind, or the one changed alone.
  const typesetAloneId = typesetAlone ? typesetBoxId ?? typesetQuestion?.id ?? typesetHeading?.id ?? null : null;
  const typesetSelector = !typesetKind || !editor ? null : typesetAloneId !== null
    ? `:is(.chalklee-box, .chalklee-question-object, [data-pstyle])[data-node-id="${typesetAloneId.replace(/["\\]/g, "\\$&")}"]` : chalkLeeTypesetSelector(typesetKind.kind, editor.state.doc);
  /** A kind picked on the laid-out paper: every place of it shows, and its look opens beside the paper. */
  const pickTypesetKind = useCallback((found: ChalkLeeTypesetPick) => {
    setSampleHover(null);
    setPaperElement(current => current && chalkLeeLayPageOf(current) === "styles" ? null : current);
    setTypesetKind({ kind: found.kind, label: found.label, at: found.at ?? null, alone: found.alone ?? typesetAloneAt(found.kind, found.at ?? null) });
    // The caret goes there too, which 这道题 and 这个标题 said to ChalkLee AI are read from.
    const caret = editor && !editor.isDestroyed && typeof found.at === "number" ? chalkLeeCaretIn(editor.state, found.at) : null;
    if (caret) editor!.view.dispatch(editor!.state.tr.setSelection(caret).setMeta("addToHistory", false));
    // 正文 has a page of its own already, with the looks to choose from.
    setOpenDocumentStyles(found.kind === "body" || found.kind === "subNumbers" ? found.kind : null);
    requestLayPage("styles");
  }, [editor, typesetAloneAt, requestLayPage]);
  /** 排版 opened on a kind from the paper while writing: its look beside the paper, every place of it shown. */
  const typesetPick = useCallback((pick: ChalkLeeTypesetPick) => {
    changeTypesetting(true);
    pickTypesetKind(pick);
  }, [changeTypesetting, pickTypesetKind]);
  // The key into 排版 opens it on the kind the caret is in, and leaves it again.
  useEffect(() => {
    if (!active || !editor || isSample) return;
    const toggle = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || !event.altKey || event.shiftKey || event.code !== "KeyL" || event.isComposing) return;
      event.preventDefault();
      if (typesettingRef.current) { changeTypesetting(false); return; }
      const pick = chalkLeeCaretTypesetPick(editor.state);
      changeTypesetting(true);
      if (pick) pickTypesetKind(pick);
    };
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, [active, editor, isSample, changeTypesetting, pickTypesetKind]);
  typesetBoxRef.current = (position: number) => {
    const pick = editor && !editor.isDestroyed ? chalkLeeBoxPick(editor.state.doc, position) : null;
    if (!pick) return;
    changeTypesetting(true);
    pickTypesetKind(pick);
  };
  // The block a kind was picked on stays the same block as 整理 adds or takes away paragraphs before it.
  useEffect(() => {
    if (!editor || !typesetting) return;
    const follow = ({ transaction }: { transaction: Transaction }) => {
      if (!transaction.docChanged) return;
      setTypesetKind(current => {
        if (!current || typeof current.at !== "number") return current;
        // Mapped from before the block: a change to the block itself, as of its type or 题类, keeps it where it is.
        const mapped = transaction.mapping.mapResult(current.at, -1);
        const gone = mapped.deletedAfter && !transaction.doc.nodeAt(mapped.pos)?.isBlock;
        if (gone) return chalkLeeIsBoxKind(current.kind) ? null : { ...current, at: null };
        // A kind of box is its style and title: a new look for it is still the same boxes, under a new name.
        if (chalkLeeIsBoxKind(current.kind)) {
          const box = chalkLeeBoxPick(transaction.doc, mapped.pos);
          if (!box) return null;
          // Given a look of its own, or its kind's again, it is changed as the page says.
          return box.kind === current.kind && box.at === current.at ? current : { ...box, alone: current.alone };
        }
        return mapped.pos === current.at ? current : { ...current, at: mapped.pos };
      });
    };
    editor.on("transaction", follow);
    return () => { editor.off("transaction", follow); };
  }, [editor, typesetting]);
  /** Esc in 排版 steps back: from a picked kind to the whole layout, from there to writing. */
  const typesetBack = () => {
    if (typesetKindRef.current) { setTypesetKind(null); setOpenDocumentStyles(null); }
    else changeTypesetting(false);
  };
  const typesetBackRef = useRef(typesetBack);
  typesetBackRef.current = typesetBack;
  useEffect(() => {
    if (!typesetting || !active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(".modal-overlay, [role='dialog'], [role='menu'], [role='listbox'], .app-select-menu, .chalklee-style-color-popover, input, textarea, select")) return;
      event.preventDefault();
      typesetBackRef.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [typesetting, active]);
  // A click beside the paper, on the desk around it, lets go of what was picked as blank paper does.
  useEffect(() => {
    if (!typesetting || !active || !editor || editor.isDestroyed) return;
    const scroller = (editor.view.dom as HTMLElement).closest<HTMLElement>(".chalklee-editor-scroll");
    if (!scroller) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || !typesetKindRef.current) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || target.closest(".chalklee-paper, button, [role='menu'], [role='listbox'], .app-select-menu")) return;
      setTypesetKind(null);
      setOpenDocumentStyles(null);
    };
    scroller.addEventListener("pointerdown", onPointerDown);
    return () => scroller.removeEventListener("pointerdown", onPointerDown);
  }, [typesetting, active, editor]);
  // Another document or place taken up ends 排版 here, the pane given back.
  useEffect(() => { if (!active) changeTypesetting(false); }, [active, changeTypesetting]);
  // Leaving 排版 leaves nothing of it behind: no kind picked, no outline, no page of a look still open.
  useEffect(() => {
    if (typesetting) return;
    setTypesetKind(null);
    setSampleHover(null);
    setOpenDocumentStyles(null);
  }, [typesetting]);
  // Which page of 排版 the settings open over it belong to, and closing them per tab (or all).
  const fallbackLayPage = !isSample && !typesetting ? null : subjectPaperElement && !paperElementPageClosed ? chalkLeeLayPageOf(subjectPaperElement)
    : typesetKind || openDocumentStyles || openTemplateBoxId !== null || sampleKind?.key ? "styles" : null;
  const layPage = !isSample && !typesetting ? null : requestedLayPage ?? fallbackLayPage;
  const closeLayPages = useCallback((onlyPage?: ChalkLeeLayPage) => {
    if (!onlyPage || onlyPage === "styles") {
      setTypesetKind(null);
      setOpenDocumentStyles(null);
      setOpenTemplateBoxId(null);
      setSampleKind({ key: null });
      setPaperElement(current => current && chalkLeeLayPageOf(current) === "styles" ? null : current);
    }
    if (!onlyPage || onlyPage === "page") {
      setPaperElementPageClosed(true);
    }
  }, []);
  const togglePaperElement = useCallback((element: ChalkLeePaperElement, on: boolean) => {
    changePaperElements(
      element === "cover" ? { cover: on ? {} : null }
      : element === "toc" ? { tableOfContents: on ? templateContentsRef.current : null }
      : element === "watermark" ? { watermark: on ? "内部资料" : "" }
      : { [element]: on }
    );
  }, [changePaperElements]);
  const typeset = useMemo(() => isSample ? undefined : { on: typesetting, set: changeTypesetting },
    [isSample, typesetting, changeTypesetting]);
  useLayoutEffect(() => {
    if (!editor || !active) return;
    inspector.updateTarget({ owner: editor.view.dom, filePath, questionId, questionLabel: questionId ? questionContext?.label ?? null : null, caretQuestion, caretKnowledge, subject,
      pointedAt: questionId ? null : pointedAt, page: pageAppearance, changePage,
      paperElements, changePaperElements,
      ...(isSample || typesetting ? { paperLabels, openPaperElement: isSample ? openTemplateRunningElement : openPaperElementPage, togglePaperElement, layPage, layPageSeq, closeLayPages } : {}),
      paper: paperSettings, paperLead, documentTags: archive.document.metadata.tags, paperCourse, changePaper,
      question: inspectorQuestion, box: inspectorBox, boxes: inspectorBoxes, knowledge: inspectorKnowledge, knowledgePieces: inspectorKnowledgePieces, questionStats, revealQuestionWithout,
      ...(typeset ? { typeset } : {}) });
  }, [active, editor, filePath, questionId, questionContext?.label, caretQuestion, caretKnowledge, subject, pointedAt, pageAppearance, changePage, paperElements, changePaperElements, isSample, typesetting, paperLabels, openTemplateRunningElement, openPaperElementPage, togglePaperElement, layPage, layPageSeq, closeLayPages, paperSettings, paperLead, archive.document.metadata.tags, paperCourse, changePaper, inspectorQuestion, inspectorBox, inspectorBoxes, inspectorKnowledge, inspectorKnowledgePieces, questionStats, revealQuestionWithout, typeset, inspector.updateTarget]);

  useEffect(() => {
    if (!editor || !active) return;
    const onHistoryKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || !(event.target instanceof Element)) return;
      const key = event.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      // The columns dialog takes focus to keep Enter and arrow keys out of the paper.
      // Its buttons still act on the paper's history. An in-progress gap has its own undo.
      const columns = event.target instanceof HTMLButtonElement && toolbarRef.current?.contains(event.target)
        && event.target.closest(".chalklee-columns-panel, .chalklee-columns-menu, .chalklee-toolbar-overflow-trigger");
      if (key === "y" && (!columns || !event.ctrlKey)) return;
      const inInspector = Boolean(inspectorHostRef.current?.closest(".workspace-inspector")?.contains(event.target)) || typesettingRef.current && Boolean(event.target.closest(".is-typeset-pane"));
      // Laid out, the paper is not focused: a step just taken is undone from wherever the pointer left the focus.
      if (!columns && !inInspector && !isSample && !typesettingRef.current) return;
      if ((isSample || typesettingRef.current) && !inInspector && (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable && !editor.view.dom.contains(event.target)))) return;
      if (event.target instanceof HTMLInputElement && event.target.matches("[data-chalklee-tags-draft]") && event.target.value) return;
      // The note box undoes its own typing; once kept, the note is a step of the paper's history.
      if (event.target instanceof HTMLTextAreaElement && event.target.matches("[data-chalklee-note]")) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey || key === "y") editor.commands.redo();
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

  // A notice of a step that can be undone undoes it right there, as long as it is the last one taken.
  const [noticeUndo, setNoticeUndo] = useState(false);
  const [deletedQuestion, setDeletedQuestion] = useState<{
    before: NonNullable<ChalkLeeFreeAuthoringStatusDetail["deleted"]>;
    archive: typeof archive;
    path: string;
    notice: string;
  } | null>(null);
  useEffect(() => {
    if (deletedQuestion && (editorNotice !== deletedQuestion.notice || filePath !== deletedQuestion.path)) setDeletedQuestion(null);
  }, [deletedQuestion, editorNotice, filePath]);
  /** After words were made a question: how many others printed as questions are still words, to make at once. */
  const [noticeMissed, setNoticeMissed] = useState(0);
  /** After an answer went into its question: the others waiting that have one to go into, to place at once. */
  const [noticeWaiting, setNoticeWaiting] = useState<readonly string[]>([]);
  useEffect(() => {
    setNoticeMissed(0);
    setNoticeWaiting([]);
    if (!editor || editor.isDestroyed || !editorNotice || !NOTICE_UNDO.test(editorNotice) || !editor.can().undo()) { setNoticeUndo(false); return; }
    setNoticeUndo(true);
    if (NOTICE_WORDS_MADE.test(editorNotice)) setNoticeMissed(chalkLeeMissedQuestions(editor.state.doc).length);
    if (NOTICE_ANSWER_PLACED.test(editorNotice)) setNoticeWaiting(chalkLeeSureAnswers(editor.state.doc).map(({ id }) => id));
    // Told by the history, which numbering and pagination settling after the step do not touch.
    const depth = undoDepth(editor.state);
    const follow = () => { if (undoDepth(editor.state) !== depth) setNoticeUndo(false); };
    editor.on("transaction", follow);
    return () => { editor.off("transaction", follow); };
  }, [editor, editorNotice, deletedQuestion]);
  // A notice that comes while the document is in the background waits until it can be read.
  useEffect(() => {
    if (!editorNotice || !visible || /(?:失败|失效|未插入|无法|错误|未记录)/.test(editorNotice)) return;
    const timer = window.setTimeout(() => setEditorNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [editorNotice, visible, deletedQuestion]);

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
        "question-created": "已开始一道新题；可在题目工具条添加选项、答案、解析，退格撤销识别",
        "list-created": "已开始有序列表；Enter 续项，空项 Enter 退出列表",
        "choice-created": "已整理为选择题；可直接输入当前选项",
        "next-question-created": "已新建下一题；可直接输入题干",
        "options-added": "已添加选项；Tab 到下一个选项，回车在选项内换行",
        "answer-space-added": "已添加留白；上下拖动可调整高度",
        "answer-space-styled": `自动留白都已改为${detail?.part ?? ""}；可撤销`,
        "answer-created": "已添加答案；回车在答案内换行，Tab 到下一部分",
        "analysis-entered": "已添加解析；回车在解析内换行，Tab 到下一部分",
        "answer-preserved": "已保留原答案；新输入会另起一段，也可直接点击原答案修改",
        "analysis-preserved": "已保留原解析；可在新段继续补充",
        "question-unwrapped": "已退出题目结构；可继续退格修改题号",
        "question-deleted": isQuestionCollectionPath(paperPath)
          ? "已从归档删除整道题。若无其他副本，搜题时将找不到这道题，可撤销恢复"
          : "已删除整道题，可撤销恢复",
        "part-deleted": `已删除${detail?.part ?? ""}；可撤销恢复`,
        "questions-merged": "已合成一道题；可撤销",
        "group-split": "已拆成单独的题；可撤销",
        "numbers-restarted": "已从 1 重新编号；可撤销",
        "numbers-continued": "已接着前面编号；可撤销",
        "question-unmarked": "已改为正文，内容留在原处；可撤销",
        "words-to-questions": detail?.part,
        "answers-placed": detail?.part,
        "manual-numbers-cleared": detail?.part === "1" ? "已取消手动编号；可撤销" : `已取消 ${detail?.part} 道题的手动编号；可撤销`,
        "pictures-aligned": `已对齐 ${detail?.part} 张图片；可撤销`,
        "tables-aligned": `已对齐 ${detail?.part} 张表格；可撤销`,
        "manual-numbers-none": detail?.part === "1" ? "这道题没有手动编号" : "选中的题没有手动编号"
      };
      const message = detail ? messages[detail.state] ?? null : null;
      if (detail?.state === "question-deleted") {
        setDeletedQuestion(message && detail.deleted && !isQuestionCollectionPath(paperPath)
          ? { before: detail.deleted, archive: archiveRef.current, path: filePath, notice: message } : null);
      }
      if (message) setEditorNotice(message);
    };
    editor.view.dom.addEventListener(CHALKLEE_FREE_AUTHORING_STATUS_EVENT, handleFreeAuthoringStatus);
    return () => editor.view.dom.removeEventListener(CHALKLEE_FREE_AUTHORING_STATUS_EVENT, handleFreeAuthoringStatus);
  }, [editor, saveFailed, filePath, paperPath]);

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
      paperRef.current?.querySelector<HTMLElement>(":is(.chalklee-cover-field, .chalklee-toc-title)[data-editing]:focus")?.blur();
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
      const snapshot = chalkLeeColumnSnapshot(editor.state, paperSnapshot(editor));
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
      // A few full-resolution figures can cost more to pack than hundreds of small ones.
      // Let the archive writer yield between its 4 MiB batches during the same save.
      const assets = savingArchive.manifest.assets;
      const pause = snapshot.content.size >= 32_768 || assets.length >= 128
        || assets.reduce((sum, asset) => sum + asset.byteLength, 0) >= 4 * 1024 * 1024 ? yieldToEditorInput : undefined;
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
  const tickedWith = useCallback((questionId: string) => pickControls?.has(filePath, questionId) && editor && !editor.isDestroyed
    ? chalkLeePickableQuestions(editor.state.doc).filter(question => question.id !== questionId && pickControls.has(filePath, question.id)).map(question => question.id) : [],
  [pickControls, filePath, editor]);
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
  const archiveQuestion = useQuestionArchive();
  const removalContext = useContext(QuestionRemovalContext);
  const removalControls = layoutSample ? null : removalContext;
  const removalBinding = useMemo<ChalkLeeQuestionRemovalBinding | null>(() => removalControls ? {
    archive: archiveQuestion && !isQuestionCollectionPath(paperPath) ? questionId => archiveQuestion([{ path: filePath, questionId }]) : undefined,
    has: questionId => removalControls.has(filePath, questionId),
    set: (questionId, removed, label) => void removalControls.set([{ path: filePath, questionId }], removed, { label })
  } : null, [removalControls, filePath, archiveQuestion, paperPath]);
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
  const paperQuestionReplace = usePaperQuestionReplace(replaceBinding);
  // ⌘-click (Ctrl-click) anywhere on a question ticks it, as in Finder; the paper's own node selection gives way.
  useEffect(() => {
    const scroller = scrollerRef.current, content = editor?.view.dom;
    if (!scroller || !content || !pickControls) return;
    const onPick = (event: MouseEvent) => {
      // A picture normally starts dragging on pointerdown and selects itself on click.
      // Let a press that ticks its question reach mousedown without either side effect.
      if (event.type !== "mousedown" && !(event.target instanceof HTMLImageElement)) return;
      const binding = pickBindingRef.current;
      const id = binding && !editor!.isDestroyed ? chalkLeePickClickQuestion(event, content, editor!.state.doc) : null;
      if (!binding || !id) return;
      event.stopPropagation();
      if (event.type !== "mousedown") return;
      event.preventDefault();
      binding.toggle(id, event.shiftKey);
    };
    const events = ["pointerdown", "mousedown", "click"] as const;
    for (const event of events) scroller.addEventListener(event, onPick, true);
    return () => { for (const event of events) scroller.removeEventListener(event, onPick, true); };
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
  const pictureLinks = usePaperPictureLinks(visible && !typesetting ? editor : null, questionId, pickedHere);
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
    const content = chalkLeeCurrentContent(editor);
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
    const questionList = whiteboardStops(liveDocument);
    const targetId = questionId && questionList.some(q => q.questionId === questionId) ? questionId : WHITEBOARD_BLANK;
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
  const openWhiteboardHere = useMemo(() => openWhiteboard && editor ? () => {
    const scroller = scrollerRef.current;
    const questions = Array.from(scroller?.querySelectorAll<HTMLElement>(".chalklee-question-object[data-node-id]") ?? [])
      .filter(element => !element.parentElement?.closest(".chalklee-question-object") && element.getClientRects().length)
      .map(element => { const { top, bottom } = element.getBoundingClientRect(); return { id: element.dataset.nodeId!, top, bottom }; });
    openDocumentQuestionInWhiteboard(scroller ? whiteboardQuestionInView(questions, scroller.getBoundingClientRect(), whiteboardQuestionAt(editor.state.selection)) : null, "document");
  } : undefined, [editor, openDocumentQuestionInWhiteboard, openWhiteboard]);
  const whiteboardBinding = useMemo(
    () => (openWhiteboard ? (questionId: string) => openDocumentQuestionInWhiteboard(questionId, "document") : null),
    [openDocumentQuestionInWhiteboard, openWhiteboard]
  );
  const assistantBinding = useMemo(() => askAssistant
    ? (question: { id: string; label: string | null }, action: QuestionAssistantAction) => askAssistant({ filePath, question, action })
    : null, [askAssistant, filePath]);
  /**
   * A picture's "识别题目" in ChalkLee AI's panel: the picture goes along as it is on the paper, pointed at so the reply
   * replaces it. Used where the picture cannot be read in one request here, as in a browser or without a model service.
   */
  const askImageInPanel = useMemo(() => askAssistant && editor ? (imageId: string) => {
    const target = chalkLeeRecognizableImage(editor.state.doc, imageId);
    const assetId = target ? String(target.node.attrs.assetId ?? "") : "";
    const bytes = archiveRef.current.assets[assetId];
    const descriptor = archiveRef.current.manifest.assets.find(asset => asset.id === assetId);
    if (!target || !bytes || !descriptor) { setEditorNotice("找不到这张图片，请重新选择后再试"); return; }
    let page: number | null = null;
    try {
      const top = editor.view.coordsAtPos(target.position).top;
      const paper = paperRef.current;
      if (paper) page = paperSheetGeometry(paper, pageAppearanceRef.current, pageMetricsRef.current.pageCount).pageAt(top);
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
  const [recognizing, setRecognizing] = useState<ReadonlySet<string>>(() => new Set());
  // The pictures questions here were recognized from, to check them against while they are still kept.
  const [pictureOriginals, setPictureOriginals] = useState<PictureOriginal[]>([]), [shownOriginal, setShownOriginal] = useState<PictureOriginal | null>(null);
  const [noticeOriginal, setNoticeOriginal] = useState<{ notice: string; original: PictureOriginal } | null>(null);
  const documentId = archive.document.id;
  useEffect(() => {
    let stale = false;
    setPictureOriginals([]); setShownOriginal(null);
    void window.chalkLee?.listPictureOriginals?.(documentId).then(found => { if (!stale) setPictureOriginals(found); }, () => undefined);
    return () => { stale = true; };
  }, [documentId]);
  const pictureOriginalsApi = useMemo<PictureOriginals>(() => ({
    shown: shownOriginal?.id ?? null, of: questionId => pictureOriginals.findLast(({ blocks }) => blocks.includes(questionId)),
    toggle: original => setShownOriginal(current => current?.id === original.id ? null : original)
  }), [pictureOriginals, shownOriginal]);
  const readShownOriginal = useCallback(async () => shownOriginal ? await window.chalkLee.readPictureOriginal?.(documentId, shownOriginal.id) ?? null : null, [documentId, shownOriginal]);
  const checkShownOriginal = useMemo(() => askAssistant && editor && shownOriginal ? () => {
    const questions = shownOriginal.blocks.flatMap(id => { const found = findChalkLeeWholeQuestionContext(editor.state.doc, id); return found?.id === id ? [found] : []; });
    if (!questions.length) { setEditorNotice("这张图识别出的题目已不在文档中"); return; }
    askAssistant({ filePath, question: { id: questions[0].id, label: questions[0].label }, others: questions.length - 1, check: "picture" });
  } : null, [askAssistant, editor, filePath, shownOriginal]);
  const imageRecognition = useMemo<ImageRecognition>(() => ({
    running: recognizing, stop: imageId => { void window.chalkLee.cancelPictureQuestions?.(imageId); }
  }), [recognizing]);
  const imageAssistantBinding = useMemo(() => askImageInPanel ? (imageId: string) => {
    const recognize = window.chalkLee.recognizePictureQuestions;
    if (!recognize) { askImageInPanel(imageId); return; }
    setEditorNotice(null);
    setRecognizing(current => new Set(current).add(imageId));
    void recognize({ path: filePath, imageId }).then(result => {
      if (result.status === "ask-assistant") { askImageInPanel(imageId); return; }
      const notice = imageRecognitionNotice(result);
      setEditorNotice(notice);
      if (result.status === "done" && result.original) {
        const original = result.original;
        setPictureOriginals(current => [...current, original]);
        setNoticeOriginal(notice ? { notice, original } : null);
      }
      // The button pressed went away with the picture: with nothing focused, the undo shortcut would do nothing.
      if (editor && !editor.isDestroyed && document.activeElement === document.body && editor.view.dom.getClientRects().length) editor.view.focus();
    }, error => setEditorNotice(`识别失败：${errorText(error)}`)).finally(() => setRecognizing(current => { const next = new Set(current); next.delete(imageId); return next; }));
  } : null, [askImageInPanel, editor, filePath]);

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
  const redrawActiveRef = useRef(visible);
  redrawActiveRef.current = visible;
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
  }, () => (isSample ? sampleChangedRef.current : dirtyRef.current) || savingRef.current, id => {
    // Never commit a draft in another tab just to check a copy.
    if (!editor || editor.isDestroyed || editor.view.composing || pendingEditorDraftsRef.current.size) return;
    const question = findChalkLeeWholeQuestionContext(paperSnapshot(editor), id);
    if (question?.id === id) return liveQuestionFace(question.node, archiveRef.current);
  }), [active, editor, filePath, save, isSample]);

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
      const content = chalkLeeCurrentContent(editor);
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
            const prepareNodes = (nodes: JSONContent[]) => prepareInsertedEditorContent(nodes, nextDocument).map(node => projectChalkLeeGroupSolutions(node, undefined, chalkLeeSolutionsUnderEach(nextDocument.appearance)));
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
        throw error;
      }
    };
    if (agentConnection) {
      const detach = agentConnection.attach(handle);
      return () => { disposed = true; detach(); release(); };
    }
    return connectAgentEditor(editorId, filePath, handle, () => { disposed = true; release(); });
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

  const insertImageData = useCallback((images: ChalkLeeImageData[], bookmark: ReturnType<typeof captureFigureInsertion> | "end", lineTarget?: ChalkLeeLineInsertTarget) => {
    if (!editor) return false;
    const notice = insertFigures(editor, images, addImageAsset, bookmark, revisionRef.current, { lineTarget });
    setEditorNotice(notice || "图片未插入，原光标位置已失效，请重新选择位置后再试");
    return !!notice;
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
    const bookmark = captureFigureInsertion(editor, revisionRef.current);
    setInsertMenuOpen(false);
    setInsertingImage(true);
    try {
      const result = await window.chalkLee.chooseChalkLeeImage();
      if (result.canceled) return;
      insertImageData([{ fileName: result.fileName, mediaType: result.mediaType, data: new Uint8Array(result.data) }], bookmark, lineTarget);
      setInsertMenuOpen(false);
    } catch (error) {
      setEditorNotice(`图片插入失败：${errorMessage(error)}`);
    } finally {
      setInsertingImage(false);
    }
  }, [editor, insertImageData, insertingImage]);

  imageFilesRef.current = files => {
    if (editor) void pasteFigureFiles(editor, files, addImageAsset, revisionRef, setEditorNotice);
  };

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
    const background = (event: Event) => {
      void changeFigureBackgrounds(editor, (event as CustomEvent<ChalkLeeImageBackgroundRequest>).detail, assetId => {
        const data = archiveRef.current.assets[assetId], mediaType = archiveRef.current.manifest.assets.find(asset => asset.id === assetId)?.mediaType;
        return data && mediaType ? { data, mediaType } : undefined;
      }, addImageAsset, setEditorNotice);
    };
    dom.addEventListener(CHALKLEE_REPLACE_IMAGE_EVENT, replace);
    dom.addEventListener(CHALKLEE_CROP_IMAGE_EVENT, crop);
    dom.addEventListener(CHALKLEE_IMAGE_BACKGROUND_EVENT, background);
    return () => {
      dom.removeEventListener(CHALKLEE_REPLACE_IMAGE_EVENT, replace);
      dom.removeEventListener(CHALKLEE_CROP_IMAGE_EVENT, crop);
      dom.removeEventListener(CHALKLEE_IMAGE_BACKGROUND_EVENT, background);
    };
  }, [addImageAsset, cropImage, editor, replaceImageData]);

  const exportEditable = useCallback(async (format: "docx" | "wsd", options: DocumentOutputOptions) => {
    if (!editor || exportingEditable || exportingPdf || printing) return;
    const label = format === "wsd" ? "EE" : "Word";
    setEditableFormat(format);
    setEditorNotice(null);
    try {
      await saveCompletionRef.current?.promise;
      flushChalkLeePendingEditorDrafts(editor);
      const { title, data } = await chalkLeeOutputArchive(editor, { ...archiveRef.current, document: chalkLeeWordDocument(archiveRef.current.document) }, filePath);
      const save = format === "wsd" ? window.chalkLee.exportChalkLeeWsd : window.chalkLee.exportChalkLeeDocx;
      const result = await save({ sourcePath: filePath, suggestedName: `${title}.${format}`,
        data, ...options, answers: options.answers !== false, analysis: options.analysis !== false });
      setEditorNotice(result.canceled ? `已取消 ${label} 导出` : `${label} 已导出：${fileNameFromPath(result.filePath)}${result.studentPath ? `、${fileNameFromPath(result.studentPath)}` : ""}`);
    } catch (error) { setEditorNotice(`${label} 导出失败：${errorMessage(error)}`); }
    finally { setEditableFormat(null); }
  }, [editor, exportingEditable, exportingPdf, printing, filePath]);

  const exportMarkdown = useCallback(async (options: DocumentOutputOptions) => {
    if (!editor || exportingMd || exportingEditable || exportingPdf || printing) return;
    setExportingMd(true);
    setEditorNotice(null);
    try {
      await saveCompletionRef.current?.promise;
      flushChalkLeePendingEditorDrafts(editor);
      const { title, data } = await chalkLeeOutputArchive(editor, archiveRef.current, filePath);
      const result = await window.chalkLee.exportChalkLeeMd({ sourcePath: filePath, suggestedName: `${title}.md`, data, ...options });
      setEditorNotice(result.canceled ? "已取消 Markdown 导出" : `Markdown 已导出：${fileNameFromPath(result.filePath)}`);
    } catch (error) { setEditorNotice(`Markdown 导出失败：${errorMessage(error)}`); }
    finally { setExportingMd(false); }
  }, [editor, exportingMd, exportingEditable, exportingPdf, printing, filePath]);

  const waitForPrintLayout = useCallback(async (keepRange = false) => {
    const viewport = editor && paperViewport(editor);
    if (viewport && !keepRange) {
      if (viewport.pages) viewport.expand();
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

  const outputPaper = useCallback(async (action: "print" | "pdf", options: DocumentOutputOptions, onlySolutions = false) => {
    if (!editor || printing || exportingPdf || exportingEditable) return;
    const pdf = action === "pdf";
    if (pdf) {
      setEditorNotice(null);
      setPdfStatus("正在准备卷面…");
    } else setPrinting(true);
    const savePdf = async (prepared?: { title: string; pages: number; scale: number }) => {
      // Only a different version, an unmounted book or a browser session needs
      // a separate editor. The paired student copy uses the same edit revision.
      const archive = archiveRef.current;
      const { title, data } = prepared && !options.studentCopy
        ? { title: prepared.title, data: undefined }
        : await chalkLeeOutputArchive(editor, archive, filePath);
      if (window.chalkLee.browser) setPdfStatus(options.studentCopy ? "正在生成教师版和学生版 PDF…" : "正在生成 PDF…");
      const result = await window.chalkLee.exportChalkLeePdf({
        sourcePath: filePath,
        suggestedName: `${title}.pdf`,
        page: archive.document.appearance.page,
        view: options,
        preparedPages: prepared?.pages,
        printScale: prepared?.scale,
        data
      }, setPdfStatus);
      setEditorNotice(result.canceled ? "已取消 PDF 导出" : `PDF 已导出：${fileNameFromPath(result.filePath)}${result.studentPath ? `、${fileNameFromPath(result.studentPath)}` : ""}`);
    };
    let columnPrint: ReturnType<typeof openColumnPrintLayout>;
    let selection: Awaited<ReturnType<typeof prepareSelectedColumnPrint>>;
    try {
      flushChalkLeePendingEditorDrafts(editor);
      const revision = editRevisionRef.current;
      // Completed column layouts can use the current paper for either
      // output without opening a second editor or losing the reading range.
      if (!pdf || !window.chalkLee.browser) {
        if (!onlySolutions && plainColumns && options.pages?.length && !options.studentCopy) {
          selection = await prepareSelectedColumnPrint(editor, layoutDocument, options, pdf, waitForPrintLayout);
          if (revision !== editRevisionRef.current) throw new Error("文档已变化，请重新确认卷面。");
        }
        if (!selection) columnPrint = openColumnPrintLayout(editor);
      }
      if (!onlySolutions && pdf && !selection && (window.chalkLee.browser || paperViewport(editor)?.pages)) {
        await savePdf();
        return;
      }
      const paper = selection?.paper ?? await waitForPrintLayout();
      if (!paper.isConnected || !paper.getBoundingClientRect().height || revision !== editRevisionRef.current) {
        throw new Error("文档已变化，请重新确认卷面。");
      }
      const current = { ...archiveRef.current.document, content: chalkLeeCurrentContent(editor) };
      const title = chalkLeeTitleFromContent(current.content, current.metadata.title || fileNameWithoutExtension(filePath));
      const sheetCount = selection?.count ?? paper.querySelectorAll(".chalklee-paper-sheets > .chalklee-paper-sheet").length;
      if (onlySolutions) {
        // Never let a late reflow turn an appendix-only request into pages of questions.
        const first = solutionStartPage(paper, current.appearance.page, sheetCount);
        if (!first || first < 2 || !options.pages || first !== options.pages[0] || options.pages.at(-1) !== sheetCount) {
          throw new Error("答案页已变化，请重新确认页码。");
        }
        if (pdf && window.chalkLee.browser) { await savePdf(); return; }
      }
      const pages = normalizeOutputPages(options.studentCopy ? undefined : options.pages, sheetCount);
      const effectiveOptions = { ...options, pages };
      // A PDF's pages are shrunk by the printer; the print dialog takes the paper as it is drawn.
      const paginated = selection?.root ?? createChalkLeePaginatedPrintRoot(paper, current.appearance.page, effectiveOptions, {
        trimColumnFlow: true, printerScales: pdf,
        columnRows: columnPrint?.pages.doc === editor.state.doc ? columnPrint.pages : undefined
      });
      if (onlySolutions && !paginated) throw new Error("答案页尚未排好，请稍后重试。");
      if (pdf && !paginated) {
        await savePdf();
        return;
      }
      const root = paginated ?? createChalkLeePrintRoot(paper, current.appearance.page, effectiveOptions, current);
      await withChalkLeePrintRoot(root, title, async () => {
        if (revision !== editRevisionRef.current) throw new Error("文档已变化，请重新确认卷面。");
        if (pdf) await savePdf({ title, pages: pages?.length ?? sheetCount, scale: printScaleOf(root) });
        else {
          window.print();
          setEditorNotice("已打开打印窗口");
        }
      });
    } catch (error) {
      setEditorNotice(`${pdf ? "PDF 导出" : "打印"}失败：${errorMessage(error)}`);
    } finally {
      if (pdf) setPdfStatus(null);
      else setPrinting(false);
      selection?.finish();
      columnPrint?.finish();
    }
  }, [editor, filePath, printing, exportingPdf, exportingEditable, plainColumns, layoutDocument, waitForPrintLayout]);

  useEffect(() => {
    if (!active) return;
    const handleExportShortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLocaleLowerCase() !== "p") return;
      event.preventDefault();
      if (!exportingPdf && !exportingEditable && !exportingMd && !printing) openOutputDialog(event.shiftKey ? "pdf" : "print");
    };
    window.addEventListener("keydown", handleExportShortcut);
    return () => window.removeEventListener("keydown", handleExportShortcut);
  }, [active, exportingPdf, exportingEditable, exportingMd, printing, openOutputDialog]);

  const applyRecognition = useCallback(() => {
    if (!editor || !recognitionSuggestion || recognitionSuggestion.revision !== revisionRef.current) {
      setRecognitionSuggestion(null);
      return;
    }
    const replacement = recognitionSuggestion.replacement
      .map(node => withSourceFormulas(editor.schema.nodeFromJSON(node)));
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

  const insertKnowledgeBlock = useCallback((word: string) => {
    if (!editor) return;
    setInsertMenuOpen(false);
    const transaction = chalkLeeInsertBoxTransaction(editor.state, word);
    if (!transaction) { setEditorNotice("题目和已有的知识里不能再加知识"); return; }
    editor.view.dispatch(closeHistory(transaction).scrollIntoView());
    editor.view.dispatch(closeHistory(editor.state.tr));
    editor.view.focus();
  }, [editor]);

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
        setInsertPicking("table");
        return;
      case "box":
        // Its kinds show in the menu; inserting happens when one is picked.
        setInsertPicking("knowledge");
        return;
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
      case "column-start":
        insertChalkLeeColumnStart(editor.view, lineTarget?.from ?? topLevelInsertPosition(editor), lineTarget?.to);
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
    const nextZoom = clampZoom(Math.min(typesetZoomCapRef.current ?? Infinity, fitWidthPercent(
      scroller.clientWidth,
      Number.parseFloat(style.paddingLeft) || 0,
      Number.parseFloat(style.paddingRight) || 0,
      pageSizePx(layoutDocument).width + Math.abs(sheetsAsidePx)
    )));
    if (scroller.hasAttribute("data-layout-pending") && scroller.scrollTop === 0 && scroller.scrollLeft === 0) {
      // No visible position to preserve on the first fit.
      pendingZoomAnchorRef.current = null;
      zoomRef.current = nextZoom;
      setZoom(nextZoom);
    } else {
      // Fitted to a wider or narrower pane, a paper read from its top stays at its top.
      const atTop = paperRef.current && scroller.scrollTop <= (Number.parseFloat(style.paddingTop) || 0)
        ? { ...captureChalkLeeZoomAnchor(scroller, paperRef.current), pinTop: true } : null;
      const reading = hiddenZoomAnchorRef.current ?? atTop;
      hiddenZoomAnchorRef.current = null;
      if (reading && paperRef.current && nextZoom === zoomRef.current) restoreChalkLeeZoomAnchor(scroller, paperRef.current, reading);
      else applyZoom(nextZoom, undefined, reading);
    }
    setFitReady(true);
  }, [applyZoom, layoutDocument, sheetsAsidePx]);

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
    if (!visible) return;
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
  }, [visible, applyZoom]);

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
        const sheets = paperSheetGeometry(paper, pageAppearanceRef.current, pageCount);
        const { top, bottom } = scroller.getBoundingClientRect();
        const halfGap = DOCUMENT_PAGE_GAP_PX * sheets.scale / 2;
        currentPage = currentChalkLeeViewportPage(top, bottom, pageCount, page => sheets.top(page - 1) - halfGap);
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

  const preparingOutput = outputAction !== null || printing || exportingPdf;
  // A small document can grow into a book in a single paste. The measured
  // length also catches layouts with very few, unusually tall blocks.
  const pageOnDemand = interactivePaper && (longPaper || pageMetrics.pageCount >= 64);
  const reflowPagination = useCallback((onlyEdits: boolean, pending?: PendingPageLayout) => {
    const paper = paperRef.current;
    const content = paper?.querySelector<HTMLElement>(".chalklee-editor-content");
    if (!editor || !paper || !content || content.querySelector(".chalklee-image-node:is(.is-resizing, .is-drag-source)")) return;
    if (!content.getClientRects().length) return;
    const scale = chalkLeeElementScale(paper);
    const columns = chalkLeeColumnLayout(layoutDocument.appearance.page).count > 1;
    const ordinaryFlow = solutionColumns === 1 && !columns && !designSource && !designRef.current?.css;
    if (solutionColumns === 1 && paper.dataset.solutionColumns) fitSolutionColumns(content, 1, scale, pageContentHeightPx(layoutDocument));
    const viewport = paperViewport(editor);
    if (viewport?.pages || !viewport && pageOnDemand && !preparingOutput) {
      const supported = documentSheet?.measurementCss !== null && !solutionsAtEnd && solutionColumns === 1
        && (!columns || localColumns && canPaginateColumns(editor.state.doc));
      if (viewport && !supported) {
        viewport.expand();
        paginationSchedulerRef.current?.schedule();
        return;
      }
      if (!viewport && supported) attachPaperViewport(editor);
    }
    if (paperViewport(editor)?.pages) {
      const layout = editor.state.doc.attrs.runtimeLayout;
      paginateViewport(editor, layoutDocument, (pageCount, complete, pageAt, rules) => {
        if (editor.isDestroyed) return;
        setColumnRules(current => JSON.stringify(current) === JSON.stringify(rules) ? current : rules);
        if (complete && (layout?.tableOfContents || chalkLeeLayoutNamesHeadings(lookLayout))) {
          const pages: Record<string, number> = {};
          editor.state.doc.forEach((node, pos) => {
            if (node.type.name === "heading" && node.attrs.id) pages[node.attrs.id] = pageAt(pos + 1);
          });
          setHeadingPages(current => sameChalkLeeValue(current, pages) ? current : pages);
        }
        setPartialPages(!complete);
        if (complete) paginatedDocRef.current = editor.state.doc;
        appliedPageCountRef.current = pageCount;
        paginationReadyRef.current = true;
        setPaginationReady(true);
        const currentPage = Math.min(pageCount, pageMetricsRef.current.currentPage);
        pageMetricsRef.current = { currentPage, pageCount };
        setPageMetrics(old => old.currentPage === currentPage && old.pageCount === pageCount ? old : { currentPage, pageCount });
      }, lookPreview ?? boxStylePreview);
      return;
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
    if (solutionColumns > 1) fitSolutionColumns(content, solutionColumns, scale, pageContentHeightPx(layoutDocument));
    const formulasChanged = !fitWithQuestion && fitChalkLeeWideFormulas(content, scale);
    if (imagePair
      && measureWithoutChalkLeePageGaps(content, () => syncChalkLeeImagePairPagination(content, scale, pageContentHeightPx(layoutDocument)))) {
      requestAnimationFrame(() => paginationSchedulerRef.current?.schedule());
      return;
    }
    let pageCount: number;
    // Whether this pagination measured all of the layout and placed its page gaps.
    let measured = false, rules: ChalkLeeColumnRuleStretch[] | null = null;
    if (columns) {
      const sameDesign = (designRef.current?.css ?? "") === designSource;
      const customLayout = designStyles?.affectsLayout === true || !sameDesign;
      const previous = onlyEdits && !formulasChanged && sameDesign && designStyles?.measurementCss !== null && document.fonts?.status === "loaded"
        ? paginatedDocRef.current : undefined;
      const columns = reflowChalkLeeColumns(editor, content, layoutDocument, scale, {
        previous, customLayout, measurementCss: designStyles?.measurementCss ?? ""
      });
      pageCount = columns.pageCount;
      rules = columns.rules;
      measured = !previous && !customLayout && !designSource;
    } else {
      // Measuring everything also keeps what each block measured, so that the first edit after opening the paper
      // or changing it from elsewhere measures only the blocks it changed.
      const flowMeasurement = ordinaryFlow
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
      if (settlePaginationRef.current([editor.state.doc, layoutDocument, paper.className, solutionColumns, content.clientWidth, scale, chalkLeeBlankPagesShown(editor)], chalkLeePageGapSignature(pagination.gaps))) {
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
    setAppendixPage(solutionsAtEnd ? solutionStartPage(paper, layoutDocument.appearance.page, pageCount) : undefined);
    setColumnRules(current => JSON.stringify(current) === JSON.stringify(rules) ? current : rules);
    if (paginationReadyRevisionRef.current === revisionRef.current) paginatedDocRef.current = editor.state.doc;
    const measuredLayout = editor.state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null;
    if (measuredLayout?.tableOfContents || chalkLeeLayoutNamesHeadings(measuredLayout)) {
      const paperTop = paper.getBoundingClientRect().top;
      const stride = (pageSizePx(layoutDocument).height + DOCUMENT_PAGE_GAP_PX) * scale;
      const pages: Record<string, number> = {};
      for (const heading of content.querySelectorAll<HTMLElement>(":scope > :is(h1, h2, h3, h4, h5, h6, [data-chalklee-output-appendix])[data-node-id]")) {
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
  }, [designSource, designStyles, documentSheet, localColumns, editor, layoutDocument, solutionsAtEnd, solutionColumns, lookLayout, lookPreview, boxStylePreview, pageOnDemand, preparingOutput]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current, paper = paperRef.current;
    if (visible && editor && scroller && paper) return keepChalkLeeColumnPosition(editor, scroller, paper);
  }, [editor, visible]);

  useLayoutEffect(() => {
    if (editor) setChalkLeeBlankPageOutput(editor, preparingOutput);
  }, [editor, preparingOutput]);

  useLayoutEffect(() => {
    if (editor) suspendPaperPagination(editor, !visible, () =>
      !pendingEditorDraftsRef.current.size && !fileOperationPausedRef.current && !savingRef.current &&
      !insertingImage && !printing && !exportingPdf && !exportingEditable && !exportingMd);
  }, [visible, editor, insertingImage, printing, exportingPdf, exportingEditable, exportingMd]);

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
      // Out of sight nothing has a place to go back to; the first of several sizes passed through is where the teacher was.
      if (scroller.clientWidth) restoreChalkLeeZoomAnchor(scroller, paper, anchor);
      else hiddenZoomAnchorRef.current ??= anchor;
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
      // Text already wraps beside a floating picture in the current frame. If repaginating the
      // entire paper takes another frame, let repeated nudges and typing finish first.
      if (reason === "edit") {
        const floating = editor && (blockContentKinds(editor.state.doc) & FREE);
        reflowScheduler.scheduleForEdit(floating ? 1000 / 60 : undefined);
      } else reflowScheduler.schedule();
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
      // Native columns can change the paper height before React publishes
      // the edit. The pending edit will measure it at the same column width.
      if (paginationReadyRevisionRef.current < revisionRef.current && paper.hasAttribute("data-column-blocks")) return;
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
      notePaperScroll(scroller);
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

  // Coming back from the paper beside, or from a panel: focusing the page puts the browser's caret at its start, and a
  // click right on the caret left here changes nothing that would move it back. So the caret goes in first.
  useEffect(() => {
    if (!editor) return;
    const { dom } = editor.view;
    const comeBack = (event: MouseEvent) => {
      if (event.button !== 0 || !editor.isEditable || editor.view.hasFocus() || dom.contains(document.activeElement)) return;
      const target = event.target instanceof Element ? event.target : null;
      const apart = target?.closest("[contenteditable='false'], button, input, textarea, select, math-field");
      if (!apart || !dom.contains(apart)) editor.view.focus();
    };
    return onPress(dom, comeBack);
  }, [editor]);

  useTouchWriting(isSample ? null : editor, () => scrollerRef.current);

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
    const scroll = scrollerRef.current;
    const reveal = replacing && paperRef.current?.hasAttribute("data-column-blocks") ? "afterLayout" : "immediate";
    const before = reveal === "afterLayout" ? scroll?.scrollTop : undefined;
    if (!insertContentsAt(editor, position, content, 0, "node", replacementEnd, reveal)) throw new Error(replacing ? "题目替换失败，请重试。" : "题目插入失败，请重试。");
    setEditorNotice(replacing
      ? `已${content.length > 1 ? `用 ${content.length} 道题` : ""}替换${replacing.label}，${placement && "replaceId" in placement && placement.kept ? "原题已归档，" : ""}可撤销`
      : `已插入 ${content.length} 道题${appended ? "到文末" : ""}，可撤销`);
    // The first inserted question is selected; show its properties as an outline jump would.
    const firstId = prepared.questionIds[0];
    editor.view.dom.dispatchEvent(new CustomEvent(CHALKLEE_REVEAL_QUESTION_EVENT, { detail: { id: firstId } }));
    // A visible replacement stays in place. Do not pull the paper back if
    // the teacher has already started scrolling to the next question.
    const top = before ?? scroll?.scrollTop;
    window.setTimeout(() => {
      if (!scroll || scroll !== scrollerRef.current || editor.isDestroyed || !firstId) return;
      if (replacing && (scroll.scrollTop !== top || editor.state.selection.from !== position)) return;
      const target = editor.view.dom.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(firstId)}"]`);
      if (!target) return;
      if (replacing) {
        const view = scroll.getBoundingClientRect(), rect = target.getBoundingClientRect();
        if (rect.top >= view.top && rect.top < view.bottom) return;
      }
      target.scrollIntoView({ block: "center", behavior: "smooth" });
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
      assets: { ...current.assets, ...Object.fromEntries(prepared.assets.map(asset => [asset.id, asset.data])) },
      document: { ...current.document, provenance: prepared.provenance }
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
        () => {
          // The projection can still be shared when the overlay leaves. Hide the answers before the next paint.
          if (paperViewRef.current.version === "student") flushSync(() => setInspectorSolutionsHidden(true));
        },
        openWhiteboard ? (questionId, resume) => openDocumentQuestionInWhiteboard(questionId, "presentation", resume) : undefined,
        editor ? paperViewport(editor)?.present : undefined
      );
    }
  }, [editor, layoutDocument, openDocumentQuestionInWhiteboard, openWhiteboard, paginationReady]);

  // Save the reading position while the pane is visible: a hidden pane may
  // temporarily report no layout. Recreate only a pristine, quiescent model.
  useLayoutEffect(() => {
    if (!visible || !scrollerRef.current) return;
    const scroller = scrollerRef.current;
    const remember = () => { lastViewportScroll.current = { top: scroller.scrollTop, left: scroller.scrollLeft }; };
    scroller.addEventListener("scroll", remember, { passive: true });
    if (!initialDormantView || restoredDormantScroll.current) remember();
    return () => scroller.removeEventListener("scroll", remember);
  }, [visible, initialDormantView]);
  useLayoutEffect(() => {
    if (!initialDormantView || restoredDormantScroll.current || !visible || !layoutVisible || !paginationReady || partialPages || !scrollerRef.current) return;
    restoredDormantScroll.current = true;
    const scale = zoomRef.current / initialDormantView.zoom;
    const scroller = scrollerRef.current;
    scroller.scrollTop = initialDormantView.scrollTop * scale;
    scroller.scrollLeft = initialDormantView.scrollLeft * scale;
    lastViewportScroll.current = { top: scroller.scrollTop, left: scroller.scrollLeft };
    updateViewportPage();
  }, [visible, initialDormantView, layoutVisible, paginationReady, partialPages, updateViewportPage]);
  const captureDormantView = useRef<() => DormantPaperView | null>(() => null);
  captureDormantView.current = () => {
    if (!editor || editor.isDestroyed || !paginationReadyRef.current || editRevisionRef.current !== 0 || dirtyRef.current || savingRef.current
      || fileOperationPausedRef.current || pendingEditorDraftsRef.current.size || editor.view.composing
      || editor.can().undo() || editor.can().redo() || insertingImage || exportingPdf || exportingEditable || exportingMd || printing || outputAction
      // Sleeping closes the editor: the pictures being redrawn would go on out of sight of the tab.
      || figureRedraws?.busy()
      || recognitionSuggestion || findRequest || selectedPaperElement || paperStylePreview || boxStylePreview
      || chalkLeeSearchHighlightKey.getState(editor.state)?.find().length) return null;
    return { zoom: zoomRef.current, zoomMode, scrollTop: lastViewportScroll.current.top, scrollLeft: lastViewportScroll.current.left,
      paperView, selection: editor.state.selection.toJSON(), caretPlaced, editorFocused: editorFocusedRef.current };
  };
  // Screenshots taken one after another line up: the one just put in, left selected, is replaced only once clicked.
  const lastCaptureRef = useRef<string | null>(null);
  useEffect(() => {
    if (!editor) return;
    const { dom } = editor.view;
    const picked = () => { lastCaptureRef.current = null; };
    dom.addEventListener("pointerdown", picked, true);
    return () => dom.removeEventListener("pointerdown", picked, true);
  }, [editor]);
  const imageCaptureTarget = useCallback((): ImageCaptureTarget => {
    if (!editor || editor.isDestroyed) return { mode: "copy", label: "复制" };
    const { selection } = editor.state;
    if (selection instanceof NodeSelection && (selection.node.type.name === "image" || selection.node.type.name === "imageInline")) {
      return selection.node.attrs.id === lastCaptureRef.current ? { mode: "insert", label: "插入到上一张后面" } : { mode: "replace", label: "替换所选图片" };
    }
    if (!editorFocusedRef.current && editor.isEditable) return { mode: "insert", label: "插入到文档末尾", atEnd: true };
    if (editorFocusedRef.current && !(selection instanceof NodeSelection)) {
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
    const picture = { fileName: image.fileName, mediaType: image.mediaType, data: image.data, widthPt };
    const inserted = insertImageData([picture], editorFocusedRef.current ? captureFigureInsertion(editor, revisionRef.current) : "end");
    const placed = editor.state.selection;
    if (!inserted || !(placed instanceof NodeSelection)) return inserted;
    const id = lastCaptureRef.current = String(placed.node.attrs.id ?? "") || null;
    // Once laid out, the paper shows where the picture went, unless the teacher is already looking there.
    window.setTimeout(() => {
      const scroll = scrollerRef.current, target = id && !editor.isDestroyed ? editor.view.dom.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(id)}"]`) ?? editor.view.dom.querySelector<HTMLElement>(".ProseMirror-selectednode") : null;
      if (!scroll || !target) return;
      const view = scroll.getBoundingClientRect(), rect = target.getBoundingClientRect();
      if (rect.top < view.top || rect.bottom > view.bottom) target.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 120);
    return true;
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
  const answersPlacedListenerRef = useRef<Parameters<NonNullable<PreviewController["setAnswersPlacedListener"]>>[0]>(null);
  useEffect(() => {
    if (!editor) return;
    const tell = ({ transaction }: { transaction: Transaction }) => {
      const placed = chalkLeePlacedAnswers(transaction);
      if (!placed.length || !answersPlacedListenerRef.current) return;
      const ids = new Set(placed.map(({ id }) => id)), left = new Set(chalkLeeWaitingAnswers(editor.state.doc).map(({ path }) => path[0]));
      const numbers = new Set(placed.map(({ number }) => number).filter(number => !left.has(number)));
      answersPlacedListenerRef.current(place => Boolean(place.nodeId && ids.has(place.nodeId) || place.question && numbers.has(place.question)));
    };
    editor.on("transaction", tell);
    return () => { editor.off("transaction", tell); };
  }, [editor]);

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
      // Still words, it is known by its answer waiting under it.
      if (position === null) position = chalkLeeWaitingOf(doc, place)?.place.words?.from ?? null;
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
    async readPaperQuestion(source) {
      if (!editor || editor.isDestroyed || source.path !== filePath) throw new Error("文档已切换，请重新选择题目。");
      flushChalkLeePendingEditorDrafts(editor);
      const doc = paperSnapshot(editor);
      const snapshot = await snapshotPaperQuestion(doc, archiveRef.current, source);
      if (editor.isDestroyed || paperSnapshot(editor) !== doc) throw new Error("卷面已改动，请重新选择题目。");
      return snapshot;
    },
    questionToReplace(id, incoming, removed) {
      if (!editor || editor.isDestroyed) throw new Error("文档已切换，请重新选择题目。");
      flushChalkLeePendingEditorDrafts(editor);
      const doc = paperSnapshot(editor);
      const target = findChalkLeeWholeQuestionContext(doc, id);
      if (!target) throw new Error("找不到要替换的题目，请重新选择。");
      return {
        label: target.label,
        question: replacementQuestion(chalkLeeContentForLayout(doc), archiveRef.current, filePath, paperPath, target.id, incoming, removed),
        current: () => !editor.isDestroyed && Boolean(findChalkLeeWholeQuestionContext(paperSnapshot(editor), id)?.node.eq(target.node)),
        savedAt: () => dirtyRef.current || savingRef.current ? null : modifiedAtRef.current
      };
    },
    insertQuestions,
    insertKnowledge,
    insertBasket,
    pickableQuestions: () => editor && !editor.isDestroyed ? chalkLeePickableQuestions(editor.state.doc) : [],
    questionCategories: () => editor && !editor.isDestroyed
      ? chalkLeeDocumentCategories(editor.state.doc).map(category => ({
        category, name: chalkLeeCategoryNameIn(editor.state.doc, category), meta: chalkLeeCategoryFirstNumber(editor.state.doc, category)
      })) : [],
    setQuestionCategory: (ids, category) => {
      if (!editor || editor.isDestroyed) return 0;
      const set = chalkLeeSetQuestionsCategoryTransaction(editor.state, new Set(ids), category);
      if (!set) return 0;
      editor.view.dispatch(set.transaction);
      editor.view.dispatch(closeHistory(editor.state.tr));
      return set.changed;
    },
    questionNumberSelection: ids => editor?.isEditable && !editor.isDestroyed ? chalkLeePickedNumbers(editor.state.doc, ids) : null,
    setQuestionNumbers: (ids, mode) => {
      if (!editor || editor.isDestroyed || !editor.isEditable) return 0;
      const set = chalkLeeSetPickedNumbersTransaction(editor.state, ids, mode);
      if (!set) return 0;
      editor.view.dispatch(set.transaction);
      editor.view.dispatch(closeHistory(editor.state.tr));
      return set.changed;
    },
    questionColumnSelection: ids => {
      if (!editor || editor.isDestroyed || !editor.isEditable || chalkLeePaperInColumns(editor.state)) return null;
      const picked = new Set(ids);
      const { total, boxed, ids: together } = chalkLeeTickedRanges(editor.state, id => picked.has(id));
      return total > 1 && total > boxed ? { total, boxed, together: together.length } : null;
    },
    setQuestionColumns: (ids, count) => {
      if (!editor || editor.isDestroyed || !editor.isEditable || chalkLeePaperInColumns(editor.state)) return { ids: [], changed: false };
      const picked = new Set(ids), { ranges, ids: together } = chalkLeeTickedRanges(editor.state, id => picked.has(id), count === 1);
      const now = chalkLeeColumnsOfScope(editor.state, { kind: "blocks", ranges, label: "" }).columns;
      const transaction = chalkLeeBlocksColumnsTransaction(editor.state, ranges, count > 1 ? { ...now, count } : null);
      if (transaction) {
        editor.view.dispatch(transaction);
        editor.view.dispatch(closeHistory(editor.state.tr));
      }
      return { ids: together, changed: Boolean(transaction) };
    },
    ...(figureRedraws ? { figures: (request: FigureAgentRequest) => answerFigures(figureRedraws, request) } : {}),
    present,
    openWhiteboard: openWhiteboardHere,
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
      if (!editor || editor.isDestroyed || imageCaptureTarget().mode !== "insert" || !editorFocusedRef.current || editor.state.selection instanceof NodeSelection) return null;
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
    setAnswersPlacedListener: listener => { answersPlacedListenerRef.current = listener; },
    conversionPlaceFix: place => {
      if (!editor || editor.isDestroyed || !editor.isEditable) return null;
      const waiting = followUpItemAnswerWaiting(place) ? chalkLeeWaitingOf(editor.state.doc, place) : null;
      if (waiting) return {
        ...waiting.place.words ? { label: "设为题目并放进答案", reason: "这道题还是正文，答案也没有放进去" } : { label: `放进${waiting.place.name}` },
        apply: () => { const now = chalkLeeWaitingOf(editor.state.doc, place); return now !== null && chalkLeePlaceWaiting(editor.view, now.ids); }
      };
      if (!place.nodeId || !followUpItemLeftAsWords(place)) return null;
      const through = followUpItemThrough(place), at = () => findChalkLeeConversionPlace(editor.state.doc, { nodeId: place.nodeId });
      const position = at(), fix = position === null ? null : chalkLeePlaceToQuestion(editor.state, position, through);
      return fix && { label: fix.label, apply: () => { const now = at(); return now !== null && chalkLeeMakePlaceQuestion(editor.view, now, through); } };
    },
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
    layoutReport: () => editor && paperRef.current ? chalkLeeLayoutReport(paperRef.current, pageAppearanceRef.current, pageMetricsRef.current.pageCount, chalkLeeLayoutLabels(editor.state.doc)) : null,
    describeSelection: () => {
      if (!editor || editor.isDestroyed) return null;
      let page: number | null = null;
      try {
        const top = editor.view.coordsAtPos(editor.state.selection.from).top;
        const paper = paperRef.current;
        if (paper) page = paperSheetGeometry(paper, pageAppearanceRef.current, pageMetricsRef.current.pageCount).pageAt(top);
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
      typesetZoomCapRef.current = null;
      setZoomMode("fit-width");
      fitPageToWidth();
    },
    changePaperView: change => {
      const apply = () => updatePaperView((view, present) => changePaperView(view, change, present));
      if (editor && change.version && change.version !== paperViewRef.current.version) followSelectedPicture(editor.view, apply);
      else apply();
    },
    showOutput: options => updatePaperView((view, present) => paperViewFromOptions(view, options, present)),
    setQuestionStripesVisible: setStripePreference,
    setRulerVisible: setRulerPreference,
    goToPage: (requestedPage) => {
      const scroller = scrollerRef.current;
      const paper = paperRef.current;
      if (!scroller || !paper) return;
      const page = Math.max(1, Math.min(pageMetricsRef.current.pageCount, Math.round(requestedPage)));
      const scrollerRect = scroller.getBoundingClientRect();
      const sheets = paperSheetGeometry(paper, pageAppearanceRef.current, pageMetricsRef.current.pageCount);
      const pageTopInScroll = scroller.scrollTop + sheets.top(page - 1) - scrollerRect.top;
      // A distant page is mounted at its destination. Animating across unmounted sheets leaves the pane blank.
      const top = Math.max(0, pageTopInScroll - 14);
      scroller.scrollTo({ top, behavior: Math.abs(top - scroller.scrollTop) > scroller.clientHeight * 1.5 ? "instant" : "smooth" });
    },
    revealQuestion,
    ...(isSample ? {} : { saveAsTemplate: () => setSavingTemplate(true) }),
    questionReplaceRequest: (questionId: string) => editor && !editor.isDestroyed ? chalkLeeQuestionReplaceRequest(editor.state, questionId) : null,
    knowledgeReplaceRequest: (knowledgeId: string) => {
      const span = knowledgeSpansRef.current.find(item => item.id === knowledgeId);
      return span ? { id: span.id, title: span.title, tags: [...span.tags] } : null;
    },
    revealConversionPlace: ({ question, page, sourceId, nodeId, assetId, whole }) => {
      if (!editor || editor.isDestroyed) return false;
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
      const show = (position: number, block: "center" | "start") => {
        const scroll = () => {
          const dom = editor.view.nodeDOM(position), element = dom instanceof HTMLElement ? dom : dom?.parentElement;
          if (!element?.getClientRects().length) return false;
          element.scrollIntoView({ block, behavior: "smooth" });
          return true;
        };
        const pending = preparePaperTarget(editor, position);
        if (pending) {
          void pending.then(ready => { if (ready) scroll(); });
          return true;
        }
        return scroll();
      };
      if (exact !== null) {
        // Marked before scrolling: an update after it would stop the smooth scroll where it started.
        editor.view.dispatch(chalkLeeNodeHighlightTransaction(editor.state, exact));
        if (show(exact, "center")) return true;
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
      if (!id) {
        editor.view.dispatch(chalkLeeNodeHighlightTransaction(editor.state, null));
        const source = sourceId ?? archiveRef.current.document.provenance?.sources[0]?.id;
        if (source && page !== undefined) {
          const start = conversionPageStart(editor.state.doc, placedAnchors(), page, source);
          if (start !== null) show(start, "start");
        }
        return false;
      }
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
      const pending = editor && preparePaperTarget(editor, target);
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
  }), [addImageAsset, applyCapturedImage, applyZoom, askAssistant, conversionPlacePosition, editor, figureRedraws, filePath, frameGroups, fitPageToWidth, imageAssistantBinding, imageCaptureTarget, insertBasket, insertKnowledge, insertQuestions, openWhiteboardHere, paperPath, present, placeFrameShots, placedAnchors, revealQuestion, setStripePreference, showSourceTargets, sourceFrame, sourcePlace, waitForPrintLayout]);

  useLayoutEffect(() => {
    // The preview pane publishes this controller only while its tab is active.
    if (!editor) return;
    onController(controller);
    return () => onController(null);
  }, [controller, editor, onController]);

  useLayoutEffect(() => {
    if (visible) onState({ zoom, zoomMode, partialPages, currentPage: pageMetrics.currentPage, pageCount: paginationReady ? pageMetrics.pageCount : 0,
      paperView, solutionsPresent, notesPresent: hasQuestionNotes, aiMarksPresent: hasAiSolutions, answerSpacePresent: hasOwnAnswerSpace, showQuestionStripes: hasStripeChoice ? showStripes : undefined,
      showRuler: isSample ? undefined : rulerPreference });
  }, [visible, onState, pageMetrics, paginationReady, partialPages, paperView, solutionsPresent, hasQuestionNotes, hasAiSolutions, hasOwnAnswerSpace, showStripes, hasStripeChoice, isSample, rulerPreference, zoom, zoomMode]);

  const page = pageStyle(layoutDocument, pageMetrics.pageCount);
  const { width: pageWidth, height: pageHeight } = pageSizePx(layoutDocument);
  const columnCount = chalkLeeColumnLayout(layoutDocument.appearance.page).count;
  useEffect(() => {
    if (active && editor && !editor.isDestroyed && columnCount > 1 && replaceTargetId) {
      return pauseQuestionRangeOnListScroll(editor, replaceTargetId);
    }
  }, [active, editor, columnCount, replaceTargetId]);
  const pageMarginTop = layoutDocument.appearance.page.marginsPt.top * 4 / 3;
  const pageMarginBottom = layoutDocument.appearance.page.marginsPt.bottom * 4 / 3;
  const roomPage = useMemo(() => ({ heightPx: pageHeight, marginBottomPx: pageMarginBottom }), [pageHeight, pageMarginBottom]);
  // Changing the page count updates the surface without invalidating inherited
  // styles for every text run and formula in the editor.
  const sheetRange = usePaperPageRange(editor);
  const windowed = Boolean(sheetRange);
  const editorSurfaceStyle = useMemo(() => ({ clipPath: windowed
    ? "var(--chalklee-mounted-pages, none)" : chalkLeePageContentClipPath(pageHeight, pageMarginTop, pageMetrics.pageCount) }),
    [windowed, pageHeight, pageMarginTop, pageMetrics.pageCount]);
  const pageBackground = useMemo(() => pageBackgroundStyle(layoutDocument, backgroundUrl), [layoutDocument, backgroundUrl]);
  const { families: localFontFamilies, load: loadLocalFontFamilies } = useLocalFontFamilies();
  const activeTextStyle = editor?.getAttributes("textStyle") ?? {};
  const activeFontFamily = typeof activeTextStyle.fontFamily === "string" ? activeTextStyle.fontFamily : "";
  const activeFontSize = activeTextStyle.fontSizePt == null ? "" : String(activeTextStyle.fontSizePt);
  // Faces the document CSS sets on the whole page are what unmarked text shows in, so the font box names them.
  const pageFontFamilies = useMemo(() => chalkLeePaperFontFamilies(documentBody.fontFamilies, design?.css), [documentBody.fontFamilies, design?.css]);
  // The header, footer and contents follow a :root font that takes effect, as the body text does.
  const runningBody = useMemo(() => {
    const body = layoutDocument.appearance.body, fontFamilies = chalkLeePaperFontFamilies(body.fontFamilies, designSource);
    return fontFamilies === body.fontFamilies ? body : { ...body, fontFamilies: [...fontFamilies] };
  }, [layoutDocument.appearance.body, designSource]);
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
  const underlineActive = Boolean(caretPlaced && editor && chalkLeeUnderlineActive(editor, false));
  const wavyActive = Boolean(caretPlaced && editor && chalkLeeUnderlineActive(editor, true));
  const emphasisActive = Boolean(caretPlaced && editor && chalkLeeEmphasisActive(editor));
  const blankOffered = Boolean(caretPlaced && editor && chalkLeeCanMakeBlank(editor.state));
  const blankLabel = chalkLeeBlankButtonLabel(editor?.state);
  const additionalFontStyleActive = ["italic", "underline", "strike", "superscript", "subscript"].some(markActive) || emphasisActive;
  const activeLineHeight = activeBlock?.attrs.lineHeight == null
    ? ""
    : String(activeBlock.attrs.lineHeight);
  const toolbarOverflowHiddenSet = useMemo(() => new Set(toolbarOverflowHidden), [toolbarOverflowHidden]);
  const collapsedTriggerLevel: Partial<Record<ChalkLeeToolbarOverflowItem, number>> = { alignment: 1, indent: 2, fontSettings: 3 };
  const indentSelection = (action: typeof lastIndentAction) => {
    setLastIndentAction(action);
    if (!editor) return;
    if (action === "first") toggleChalkLeeFirstLineIndent(editor);
    else adjustSelectedBlockIndent(editor, action === "increase" ? 18 : -18);
  };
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
    <section className="chalklee-editor-pane" onPasteCapture={event => {
      // A whole question pasted into a just-inserted empty field belongs on the paper.
      // Never redirect a single expression, a draft, or a paste over an existing formula.
      if (!editor || isSample || typesetting || !(event.target instanceof Element) || !event.target.matches("math-field")) return;
      const session = chalkLeeInlineMathEditingKey.getState(editor.state);
      if (!session || session.editing || session.replaced || session.element.dataset.latex || !session.element.contains(event.target)) return;
      const { doc, selection } = editor.state;
      if (!chalkLeeDirectQuestionPasteTarget(doc, selection.from, selection.to)) return;
      const source = paperPasteSource(event.clipboardData);
      if (!source || !isChalkLeeSafeDirectQuestionPaste(parseQuestionTextBatchDetailed(source))) return;
      event.preventDefault();
      event.stopPropagation();
      flushChalkLeePendingEditorDrafts(editor);
      editor.view.pasteText(source, event.nativeEvent);
    }}>
      {outputAction ? <DocumentOutputDialog action={outputAction}
        view={outputDialogOpenedRef.current ?? paperView}
        paired={outputPairedRef.current}
        solutionsPresent={outputDialogSolutions}
        withNotes={hasQuestionNotes}
        withAiMarks={hasAiSolutions}
        withAnswerSpace={hasOwnAnswerSpace}
        pageCount={paginationReady ? pageMetrics.pageCount : undefined}
        currentPage={paginationReady ? pageMetrics.currentPage : undefined}
        appendixPage={paginationReady && solutionsAtEnd ? appendixPage : undefined}
        note={outputAction === "wsd" ? "EE 版会重新分页，复杂图形保留为图片，暂不支持的公式保留为 LaTeX 文本。"
          : outputAction === "docx" && editor && chalkLeeWordLeavesOutLook(editor.state.doc.attrs) ? "Word 保留字体和颜色，斜角、密封线、水印等装饰只在 PDF 中有。" : null}
        onView={view => updatePaperView(() => view)}
        onClose={() => {
          // Cancelled: the paper shows as it did before.
          const opened = outputDialogOpenedRef.current;
          if (opened) updatePaperView(() => opened);
          outputDialogOpenedRef.current = null;
          setOutputAction(null);
        }} onConfirm={(options, choice, onlySolutions) => {
          outputDialogOpenedRef.current = null;
          if (outputAction === "pdf" || outputAction === "docx" || outputAction === "wsd") outputPairedRef.current = choice.pair;
          setOutputAction(null);
          if (outputAction === "print") void outputPaper("print", options, onlySolutions);
          else if (outputAction === "docx" || outputAction === "wsd") void exportEditable(outputAction, options);
          else if (outputAction === "md") void exportMarkdown(options);
          else void outputPaper("pdf", options, onlySolutions);
        }} /> : null}
      {active && editor && subjectQuestion && inspector.selectionTab !== "box" && inspector.selectionTab !== "knowledge" && inspector.host && inspector.propertiesVisible ? inspectorPortal(
        <ChalkLeeQuestionProperties
          key={subjectQuestion.id}
          editor={editor}
          context={subjectQuestion}
          onRevealSolutions={inspectorSolutionsHidden ? () => setInspectorSolutionsHidden(false) : undefined}
          typeCourse={typeCourse}
          paperContext={paperContext}
          sourcePath={questionSourcePath}
          whereabouts={!isSample && inspector.openQuestion ? <DocumentQuestionWhereabouts key={subjectQuestion.id} filePath={filePath} questionId={subjectQuestion.id} onOpen={inspector.openQuestion} /> : null}
        />
      ) : null}
      {active && editor && subjectPaperElement && !paperElementPageClosed && inspector.propertiesVisible ? (
        <InspectorSubpage page="document" layPage={chalkLeeLayPageOf(subjectPaperElement)} title={CHALKLEE_PAPER_ELEMENT_NAMES[subjectPaperElement]} paperElement
          action={paperElements.none?.some(item => item === subjectPaperElement) ? <ChalkLeeNoneInDocument /> : undefined} onBack={() => setPaperElementPageClosed(true)}>
          <ChalkLeePaperElementProperties key={subjectPaperElement} editor={editor} layout={layout} element={subjectPaperElement} onPreview={setPaperStylePreview}
            differentOddEven={Boolean(pageAppearance.differentOddEven)} onDifferentOddEven={apart => changePage({ differentOddEven: apart || undefined })}
            picture={paperPicture} onPicture={setPaperPicture}
            on={choosingDecoration || paperElementOn(subjectPaperElement)} onSwitch={choosingDecoration ? undefined : on => togglePaperElement(subjectPaperElement, on)} />
        </InspectorSubpage>
      ) : null}
      {active && editor && subjectKnowledge && inspector.selectionTab === "knowledge" && inspector.host && inspector.propertiesVisible ? inspectorPortal(
        <ChalkLeeKnowledgeProperties key={subjectKnowledge.id} piece={subjectKnowledge} paperGrades={paperContext.grades}
          onChange={patch => changeKnowledge(subjectKnowledge.id, patch)} onRemove={() => dismissKnowledge(subjectKnowledge)} onRestore={() => restoreKnowledge(subjectKnowledge)}
          onShowInBank={inspector.showKnowledgeInBank ? () => inspector.showKnowledgeInBank!(subjectKnowledge.title) : undefined} />
      ) : null}
      {active && editor && subjectBoxId && inspector.selectionTab === "box" && inspector.host && inspector.propertiesVisible ? inspectorPortal(
        <ChalkLeeBoxProperties key={subjectBoxId} editor={editor} boxId={subjectBoxId} body={bodyAppearance} css={design?.css}
          onPreview={style => setBoxStylePreview(style ? { boxId: subjectBoxId, style } : null)} onNotice={setEditorNotice} />
      ) : null}
      {active && editor && typesetting && !isSample && typesetKind && typesetKind.kind !== "body" && typesetKind.kind !== "subNumbers" && inspector.propertiesVisible ? (
        <InspectorSubpage page="document" layPage="styles" title={typesetKind.kind === CHALKLEE_TYPESET_NUMBERS ? chalkLeeCategoryNameIn(editor.state.doc, CHALKLEE_ORDINARY_CATEGORY)
          : typesetClass ? chalkLeeCategoryNameIn(editor.state.doc, typesetClass.category)
          : typesetLabel ?? typesetKind.label}
          action={typesetTableId !== null ? undefined : <ChalkLeeTypesetPlaces editor={editor} kind={typesetKind.kind} at={typesetKind.at ?? null} doc={editor.state.doc}
            // Keep 只这一道 locked while stepping through questions via ^/v so the teacher does not accidentally edit all questions.
            onPick={at => setTypesetKind(current => current && { ...current, at, alone: current.alone || typesetAloneAt(current.kind, at) })} />}
          // Flat 2-level navigation: back always returns to the root layout list in one click.
          onBack={() => setTypesetKind(null)}>
          {typesetBoxId || typesetTableId !== null ? null : <ChalkLeeTypesetHint editor={editor} kind={typesetKind.kind} />}
          {typesetTableId !== null ? <div className="chalklee-look-choices">
            {inspector.askAssistant ? <ChalkLeeStyleAsk scope="这张表格" onAsk={wish => inspector.askAssistant?.(`给这张表格（id ${typesetTableId}）设计一个新样式：${wish}`)} /> : null}
            <ChalkLeeTableStyles key={typesetTableId} editor={editor} layout={layout} body={documentBody} css={design?.css} tableId={typesetTableId} onPreview={() => undefined} />
          </div>
          : typesetBoxId ? <ChalkLeeBoxProperties key={typesetBoxId} editor={editor} boxId={typesetAlone ? typesetBoxId : typesetKindBoxId ?? typesetBoxId} kind templateName={documentTemplate?.name}
            scope={{ alone: typesetAlone, onAlone: setTypesetAlone }} body={bodyAppearance} css={design?.css}
            onOpenCategory={category => pickTypesetKind({ kind: chalkLeeClassKind(category), label: chalkLeeCategoryNameIn(editor.state.doc, category) })}
            onPreview={style => setBoxStylePreview(style ? { boxId: typesetBoxId, style, boxes: typesetAlone ? undefined : chalkLeeBoxKindPreview(editor.state, typesetBoxId, style) } : null)}
            onNotice={setEditorNotice} />
            : typesetClass ? <ChalkLeeCategoryDetail key={typesetClass.category} editor={editor} body={bodyAppearance} css={design?.css} category={typesetClass.category}
            part={typesetClass.part} look={documentTemplate}
            question={typesetQuestion && (typesetQuestionMany || typesetQuestion.ownLook) ? { ...typesetQuestion, alone: typesetAlone, onAlone: setTypesetAlone } : null} onRemoved={() => setTypesetKind(null)}
            onOpenPart={part => pickTypesetKind({ kind: chalkLeeClassKind(typesetClass.category, part), label: chalkLeeStyleKeyLabel(chalkLeeClassKind(typesetClass.category, part),
              (editor.state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null)?.styles) })}
            numbers={typesetClass.category === CHALKLEE_ORDINARY_CATEGORY ? <ChalkLeeQuestionNumberingStyles editor={editor}
              numbering={(editor.state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null)?.questionNumbering} css={design?.css}
              onPreview={numbering => setPaperStylePreview(numbering ? { element: "questionNumbering", style: numbering } : null)} row /> : undefined} />
            : <ChalkLeeStyleDetail key={typesetKind.kind} editor={editor} body={bodyAppearance} css={design?.css} styleKey={typesetKind.kind} one={typesetHeading}
              onLookPreview={previewHeading} onNotice={setEditorNotice} />}
        </InspectorSubpage>
      ) : null}
      {active && editor && typesetting && !isSample && inspector.tidyHost && inspector.propertiesVisible ? inspectorPortal(
        <>
          <ChalkLeeTidyCard editor={editor} shown={Boolean(inspector.tidyShown) && !inspector.rulesHost} onNotice={setEditorNotice} />
          <ChalkLeeTidyQuestions editor={editor} course={typeCourse} knowledge={knowledgeSpans} onOpenRules={inspector.openRules} onNotice={setEditorNotice} />
        </>, inspector.tidyHost
      ) : null}
      {active && editor && editor.isEditable && !isSample && inspector.rulesHost && inspector.closeRules
        ? createPortal(<ChalkLeeRulesPanel editor={editor} onNotice={setEditorNotice} onClose={inspector.closeRules} />, inspector.rulesHost) : null}
      {active && editor && editor.isEditable && inspector.stylesHost && inspector.propertiesVisible ? stylesPortal(<>
        <ChalkLeeDocumentStyles editor={editor} design={design} layout={layout} body={documentBody} documentBody={bodyAppearance} defaultFonts={defaultBodyFonts} onBodyChange={changeBody} template={documentTemplate} looks={layoutSample ? undefined : looks}
          typesetHome={typesetting && !isSample}
          printed={typesetting && !isSample ? { elements: paperElements, labels: paperLabels, open: openPaperElementPage, toggle: togglePaperElement } : undefined}
          palettes={isSample && chalkLeeLookHasColours({ ...(design ? { design } : {}) }) ? { palette, preview: previewPalette, apply: applyPalette } : undefined}
          open={openDocumentStyles} onOpenChange={isSample ? openTemplateStylePart : part => {
            if (typesetKind?.kind === "subNumbers" && part !== "subNumbers") setTypesetKind(null);
            setOpenDocumentStyles(part);
            if (part) requestLayPage("styles");
          }}
          onPickKind={typesetting && !isSample ? (kind, label, at) => pickTypesetKind({ kind, label, at }) : undefined}
          unframed={unframedKnowledge ? { count: unframedKnowledge, frame: frameKnowledge } : undefined}
          openKind={sampleKind}
          onHeadingPreview={previewHeading}
          onSubNumberPreview={setLookPreview}
          onNumberingPreview={numbering => setPaperStylePreview(numbering ? { element: "questionNumbering", style: numbering } : null)}
          onTablePreview={style => setPaperStylePreview(style === null ? null : { element: "tables", style })}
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
      </>) : null}
      {showToolbar && !isSample ? <div
        ref={toolbarRef}
        className="chalklee-editor-toolbar"
        role="toolbar"
        aria-label="ChalkLee 编辑工具栏"
        data-overflow-hidden={toolbarOverflowHidden.join(" ")}
        data-typesetting={typesetting ? "true" : undefined}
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
            disabled={!editor || exportingPdf || exportingEditable || exportingMd || printing}
            title={exportStatus ?? "导出"}
            triggerIcon={<FileDown size={15} />}
            options={[
              { value: "pdf", label: "PDF 文档" },
              { value: "docx", label: "Word 文档（.docx）" },
              ...(WSD_EXPORT_ENABLED ? [{ value: "wsd", label: "EE 文档（.wsd）" }] : []),
              { value: "md", label: "Markdown（.md）" }
            ]}
            onChange={format => openOutputDialog(format === "docx" || format === "wsd" || format === "md" ? format : "pdf")} />
          <button type="button" className="chalklee-print-button" disabled={!editor || exportingPdf || exportingEditable || exportingMd || printing} title="打印（⌘/Ctrl + P）" onClick={() => openOutputDialog("print")}><Printer size={15} /><span>打印</span></button>
        </div>
        <div className="chalklee-toolbar-group chalklee-toolbar-history-group">
          <i className="chalklee-toolbar-separator" aria-hidden="true" />
          <ToolbarButton label="撤销" disabled={!editor?.can().undo()} active={false} onClick={() => (typesetting ? editor?.chain() : editor?.chain().focus())?.undo().run()}><Undo2 size={15} /></ToolbarButton>
          <ToolbarButton label="重做" disabled={!editor?.can().redo()} active={false} onClick={() => (typesetting ? editor?.chain() : editor?.chain().focus())?.redo().run()}><Redo2 size={15} /></ToolbarButton>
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
                {insertPicking === "table" ? <ChalkLeeTableSizePicker
                  onBack={() => setInsertPicking(null)}
                  onPick={(rows, columns) => {
                    setInsertPicking(null);
                    insertTable(rows, columns);
                  }} /> : insertPicking === "knowledge" ? <ChalkLeeKnowledgeKindPicker editor={editor!} byKeyboard={insertMenuByKeyboardRef.current}
                  onBack={() => setInsertPicking(null)} onPick={insertKnowledgeBlock} /> : <ChalkLeeInsertGrid commands={chalkLeeInsertCommandsWithColumn(CHALKLEE_INSERT_COMMANDS, editor ? chalkLeeCaretNextColumn(editor.view) : null)} itemRole="menuitem" imageBusy={insertingImage} onPick={(command) => executeInsertCommand(command)} />}
              </div>
            ) : null}
          </div>
          ))}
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
              const { choice, script } = chalkLeeFontChoice(value, fontFamilyOptions, defaultFontFamily, chalkLeeSelectsLettersOnly(editor.state));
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
            <ToolbarButton label="下划线" active={underlineActive} disabled={!editor} onClick={() => editor?.chain().focus().toggleUnderline().run()}><UnderlineIcon size={15} /></ToolbarButton>
          ))}
          {flatSlot("wavy", "fontSettings", 2, (
            <ToolbarButton label="波浪线" active={wavyActive} disabled={!editor} onClick={() => editor && toggleChalkLeeWavyUnderline(editor)}><SpellCheck2 size={15} /></ToolbarButton>
          ))}
          {flatSlot("emphasis", "fontSettings", 2, (
            <ToolbarButton label="着重号" active={emphasisActive} disabled={!editor} onClick={() => editor && toggleChalkLeeEmphasis(editor)}><EmphasisDot size={15} /></ToolbarButton>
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
                <FontSettingMenuItem label="下划线" active={underlineActive} icon={<UnderlineIcon size={15} />} onClick={() => editor.chain().focus().toggleUnderline().run()} />
                <FontSettingMenuItem label="波浪线" active={wavyActive} icon={<SpellCheck2 size={15} />} onClick={() => toggleChalkLeeWavyUnderline(editor)} />
                <FontSettingMenuItem label="着重号" active={emphasisActive} icon={<EmphasisDot size={15} />} onClick={() => toggleChalkLeeEmphasis(editor)} />
                <FontSettingMenuItem label="删除线" active={markActive("strike")} icon={<Strikethrough size={15} />} onClick={() => editor.chain().focus().toggleStrike().run()} />
                <FontSettingMenuItem label="上标" active={markActive("superscript")} icon={<SuperscriptIcon size={15} />} onClick={() => editor.chain().focus().toggleSuperscript().run()} />
                <FontSettingMenuItem label="下标" active={markActive("subscript")} icon={<SubscriptIcon size={15} />} onClick={() => editor.chain().focus().toggleSubscript().run()} />
              </div>
            ) : null}
          </div>
          ), false)}
          {toolbarSlot("blank", (
          <ToolbarButton label={blankLabel} active={false} disabled={!blankOffered} onClick={() => editor && makeChalkLeeBlank(editor.view)}><Space size={15} /></ToolbarButton>
          ))}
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
          {flatSlot("firstLineIndent", "indent", 1, <ChalkLeeFirstLineIndentButton editor={editor} onClick={() => indentSelection("first")} />)}
          {flatSlot("indentIncrease", "indent", 1, (
            <ToolbarButton label="增加缩进" active={false} disabled={!editor} onClick={() => indentSelection("increase")}><IndentIncrease size={15} /></ToolbarButton>
          ))}
          {flatSlot("indentDecrease", "indent", 1, (
            <ToolbarButton label="减少缩进" active={false} disabled={!editor} onClick={() => indentSelection("decrease")}><IndentDecrease size={15} /></ToolbarButton>
          ))}
          <span className="chalklee-toolbar-item chalklee-toolbar-sub-separator" data-toolbar-item="indentAlignDivider" hidden={toolbarCollapseLevel > 1} aria-hidden="true" />
          {toolbarSlot("indent", (
          <ToolbarSplitMenu
            menuRef={indentMenuRef}
            open={indentMenuOpen}
            label={{ first: "首行缩进", increase: "增加缩进", decrease: "减少缩进" }[lastIndentAction]}
            icon={lastIndentAction === "first" ? <FirstLineIndent size={15} /> : lastIndentAction === "increase" ? <IndentIncrease size={15} /> : <IndentDecrease size={15} />}
            disabled={!editor}
            onMainClick={() => indentSelection(lastIndentAction)}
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
            <ChalkLeeFirstLineIndentButton menu editor={editor} onClick={() => { indentSelection("first"); setIndentMenuOpen(false); }} />
            <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { indentSelection("increase"); setIndentMenuOpen(false); }}><IndentIncrease size={15} /><span>增加缩进</span></button>
            <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { indentSelection("decrease"); setIndentMenuOpen(false); }}><IndentDecrease size={15} /><span>减少缩进</span></button>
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
          {flatSlot("alignEquals", "alignment", 0, <ChalkLeeEqualsButton editor={editor} />)}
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
            <ChalkLeeEqualsButton editor={editor} onClose={() => setAlignmentMenuOpen(false)} />
          </ToolbarSplitMenu>
          ), false)}
          {toolbarSlot("columns", <ChalkLeeColumnsMenu editor={editor} scale={zoom / 100} onOpen={() => setOverflowMenuOpen(false)} onPageChange={changePage} ticked={pickBinding?.picking ? pickBinding.has : undefined} />)}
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
        {/* The paper's side, one at a time: 排版 with its panel, the library to search, or another document. */}
        {!isSample || split || libraryBeside ? (
        <div className="chalklee-toolbar-group chalklee-toolbar-source-group chalklee-toolbar-mode-group">
          <i className="chalklee-toolbar-separator" aria-hidden="true" />
          <div className={`chalklee-toolbar-split-tray${[!isSample, libraryBeside, split].filter(Boolean).length > 1 ? "" : " is-single"}`}>
            {isSample ? null : (
              <button
                type="button"
                className={`chalklee-toolbar-source-trigger${typesetting ? " active" : ""}`}
                aria-label={typesetting ? "退出排版模式" : "排版模式"}
                aria-pressed={typesetting}
                title={typesetting ? `退出排版模式（Esc 或 ${typesetKey()}）` : `排版模式（${typesetKey()}）`}
                disabled={!editor}
                onMouseDown={event => event.preventDefault()}
                onClick={() => changeTypesetting(!typesetting)}
              >
                <WandSparkles size={15} aria-hidden="true" />
              </button>
            )}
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
            {split ? (
              <button
                type="button"
                className={`chalklee-toolbar-source-trigger${split.shown ? " active" : ""}`}
                aria-label={split.shown ? "关闭分屏" : "分屏文档"}
                aria-pressed={split.shown}
                title={split.shown ? "关闭分屏" : "分屏文档"}
                onMouseDown={event => event.preventDefault()}
                onClick={split.onToggle}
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
        <div ref={setMathToolbarSlot} className="chalklee-toolbar-math-slot" />
      </div> : null}
      {sampleTarget ? <LayoutSampleBanner sample={sampleTarget} saving={saving} dirty={sampleChanged}
        canUndo={Boolean(editor?.can().undo())} canRedo={Boolean(editor?.can().redo())}
        onUndo={() => editor?.chain().undo().run()} onRedo={() => editor?.chain().redo().run()}
        onSave={() => void save("manual")} /> : null}
      {banner ?? null}
      {/* Notices stand one above the other, so one that waits for the teacher does not cover another. */}
      <div className="chalklee-editor-notices">
      {exportStatus ? <div className="chalklee-editor-status" data-state="notice" role="status" aria-live="polite" aria-atomic="true">
        <span className="loading-spinner" aria-hidden="true" />
        <span>{exportStatus}</span>
      </div> : null}
      {!saveFailed && !editorNotice && figureHandOff && figureHandOffApi ? <div className="chalklee-editor-status figure-hand-off-bar" data-state="notice" role="status" aria-live="polite" aria-atomic="true">
        <FigureHandOffOffer handOff={figureHandOff} api={figureHandOffApi} offer={figureHandOffText(figureHandOff)} onDismiss={() => setFigureHandOff(null)} />
      </div> : null}
      {saveFailed || editorNotice ? <div className="chalklee-editor-status" data-state={saveFailed || noticeHasError ? "error" : "notice"} role="status" aria-live={saveFailed || noticeHasError ? "assertive" : "polite"} aria-atomic="true">
        <span className="chalklee-editor-status-dot" aria-hidden="true" />
        <span>{saveFailed ? saveMessage : noticeUndo ? editorNotice?.replace(NOTICE_UNDO, "") : editorNotice}</span>
        {!saveFailed && noticeOriginal && editorNotice === noticeOriginal.notice ? <button type="button" className="chalklee-status-retry"
          onClick={() => setShownOriginal(noticeOriginal.original)}>对照原图</button> : null}
        {!saveFailed && noticeUndo ? <button type="button" className="chalklee-status-retry"
          onClick={() => { setEditorNotice(null); if (editorNotice === noticeOriginal?.notice) setShownOriginal(null); editor?.commands.undo(); }}>撤销</button> : null}
        {!saveFailed && noticeUndo && deletedQuestion && editorNotice === deletedQuestion.notice && deletedQuestion.path === filePath &&
          archiveQuestion && removalControls && !removalControls.has(filePath, deletedQuestion.before.questionId) &&
          window.chalkLee.archiveDeletedQuestion && <ArchiveDeletedAction
            onArchive={async () => {
              const { before, archive } = deletedQuestion;
              const copy = await snapshotDeletedQuestion(before.doc, archive, filePath, paperPath, before.questionId);
              if (!editor || editor.isDestroyed) throw new Error("原文档已经关闭。");
              return window.chalkLee.archiveDeletedQuestion!(copy);
            }}
            onResult={message => {
              setDeletedQuestion(current => current === deletedQuestion ? null : current);
              setEditorNotice(current => current === deletedQuestion.notice ? message : current);
            }} />}
        {!saveFailed && noticeUndo && noticeMissed && editor ? <button type="button" className="chalklee-status-retry" title={`文档里还有 ${noticeMissed} 道题是正文`}
          onClick={() => chalkLeeMakeMissedWords(editor.view)}>其余 {noticeMissed} 道也设为题目</button> : null}
        {!saveFailed && noticeUndo && noticeWaiting.length && !noticeMissed && editor ? <button type="button" className="chalklee-status-retry" title={`文档里还有 ${noticeWaiting.length} 处答案没放进题目`}
          onClick={() => chalkLeePlaceWaiting(editor.view, noticeWaiting)}>其余 {noticeWaiting.length} 处也放好</button> : null}
        {!saveFailed && onOpenAiSettings && editorNotice?.includes("设置的“ChalkLee AI”") ? <button type="button" className="chalklee-status-retry"
          onClick={() => { setEditorNotice(null); onOpenAiSettings(); }}>打开设置</button> : null}
        {saveFailed ? <button type="button" className="chalklee-status-retry" disabled={saving} onClick={() => void save("manual")}>重试保存</button>
          : <button type="button" className="chalklee-status-dismiss" aria-label="关闭提示" onClick={() => setEditorNotice(null)}><X size={13} /></button>}
      </div> : null}
      {looks && savingTemplate ? <ChalkLeeSaveAsTemplate looks={looks} onClose={() => setSavingTemplate(false)} /> : null}
      {editor && figureRedraws && visible ? <FigureBatch editor={editor} redraws={figureRedraws} scroller={scrollerRef} /> : null}
      </div>
      {shownOriginal && visible ? <PictureOriginalPanel key={shownOriginal.id} read={readShownOriginal} area={scrollerRef} onAsk={checkShownOriginal} onClose={() => setShownOriginal(null)} /> : null}
      {editor && figureRedraws && visible ? <FigureBatchList editor={editor} redraws={figureRedraws} original={imageDisplayUrls.getAsset} /> : null}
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
      {editor ? <ChalkLeeMathEditingHost editor={editor} active={active && !typesetting} toolbar={mathToolbarSlot} onSave={() => void save("manual")} onNotice={setEditorNotice} /> : null}
      {editor && !isSample && rulerPreference && !typesetting ? <ChalkLeeRuler editor={editor} active={active && layoutVisible} paperRef={paperRef} /> : null}
      <div className="chalklee-editor-scroll-shell">
        {!layoutVisible ? <div className="chalklee-editor-loading chalklee-editor-layout-pending" aria-hidden="true"><span className="loading-spinner" /></div> : null}
        {editor && findRequest ? <ChalkLeeFindBar editor={editor} request={findRequest} onNotice={setEditorNotice} onClose={() => setFindRequest(null)} /> : null}
        <div ref={scrollerRef} className="chalklee-editor-scroll" tabIndex={typesetting ? -1 : undefined} data-layout-pending={layoutVisible ? undefined : "true"} style={{
          paddingBlock: DOCUMENT_PAGE_GAP_PX * zoom / 100,
          // Keep the paper's own scroll position while switching to and from full column flow.
          overflowAnchor: windowed || pageOnDemand ? "none" : undefined
        }}
          onPointerDown={(event) => {
            // A click anywhere but on the selected cover, contents, header or footer ends its selection: the blank
            // around the paper, its margins, and its words, even where the caret does not move.
            if (event.button === 0 && !(event.target instanceof Element && event.target.closest(".chalklee-running-line, .chalklee-cover, .chalklee-toc-page, .chalklee-seal-target, .chalklee-watermark-frame"))) setPaperElement(null);
          }}>
          <div ref={paperViewportRef} className="chalklee-paper-viewport" style={{
            // Only a full column flow needs a permanent layer for its margins.
            // A windowed paper can release the layer after the divider stops.
            willChange: columnCount > 1 && !windowed ? "transform" : undefined,
            // A book's left-hand sheets stand aside from the right-hand ones: the two together are centred.
            width: (pageWidth + Math.abs(sheetsAsidePx)) * zoom / 100,
            ...sheetsAsidePx < 0 ? { "--chalklee-paper-left": `${-sheetsAsidePx * zoom / 100}px` } as React.CSSProperties : {},
            height: (pageMetrics.pageCount * pageHeight + (pageMetrics.pageCount - 1) * DOCUMENT_PAGE_GAP_PX) * zoom / 100
          }}>
            <article
              ref={paperRef}
              data-chalklee-design={designScope}
              data-layout-sample={isSample ? "true" : undefined}
              data-typesetting={typesetting && !isSample ? "true" : undefined}
              data-difficulty-look={shownLayout.difficultyStyle?.look && shownLayout.difficultyStyle.look !== "stars" ? shownLayout.difficultyStyle.look : undefined}
              data-difficulty-color-by={shownLayout.difficultyStyle?.colorBy}
              data-math-font={shownLayout.mathFont}
              data-math-line={shownLayout.mathLine}
              data-solution-labels={shownLayout.solutionLabels?.place}
              data-solution-label-words={chalkLeeSolutionLabelWordsSet(shownLayout.solutionLabels)}
              data-solutions-under={subquestionSolutions === "together" ? undefined : subquestionSolutions ?? shownLayout.subquestionSolutions}
              data-citation-look={shownLayout.citationStyle?.look && shownLayout.citationStyle.look !== "paren" ? shownLayout.citationStyle.look : undefined}
              {...chalkLeeTableStyleAttributes(shownLayout.tableStyle)}
              className={`chalklee-paper${solutionsAtEnd ? " solutions-at-end" : ""}${showAnswers ? "" : " hide-answers"}${showAnalysis ? "" : " hide-analysis"}${showAnswerSpace ? "" : " hide-answer-space"}${showNotes ? "" : " hide-notes"}${showAiMarks ? "" : " hide-ai-marks"}${layout?.hideCitations ? " hide-citations" : ""}`}
              style={{
                ...page,
                ...questionNumberPaper.style,
                ...(shownLayout.difficultyStyle?.color ? { "--chalklee-difficulty-color": shownLayout.difficultyStyle.color } : {}),
                ...(shownLayout.citationStyle?.color ? { "--chalklee-citation-color": shownLayout.citationStyle.color } : {}),
                ...chalkLeeTableStyleVariables(shownLayout.tableStyle),
                ...chalkLeeSolutionLabelVariables(shownLayout.solutionLabels),
                ...(shownLayout.answersInStem?.fontWeight === "normal" ? { "--chalklee-answer-in-stem-weight": "400" } : {}),
                ...(shownLayout.answersInStem?.color ? { "--chalklee-answer-in-stem-color": shownLayout.answersInStem.color } : {}),
                ...displayStyle
              } as React.CSSProperties}
              {...questionNumberPaper.attributes}
              data-zoom={zoom / 100}
              data-layout-density={PAPER_LAYOUT_DENSITY}
              data-column-count={columnCount}
              data-column-rules={columnCount > 1 && columnRules ? "drawn" : undefined}
              data-long-columns={columnCount > 1 && pageMetrics.pageCount >= LONG_COLUMN_PAGES ? "" : undefined}
              data-isolate-offscreen-questions={!designSource && columnCount === 1 && editor && editor.state.doc.childCount >= MIN_ISOLATED_PAPER_BLOCKS ? "" : undefined}
              data-column-blocks={columnCount > 1 && plainColumns ? "" : undefined}
              data-column-layout-pending={columnCount > 1 && !windowed && !paginationReady && !layoutVisible && plainColumns ? "true" : undefined}
              data-heading-numbering={shownLayout.headingNumbering?.style}
              data-heading-apart={headingsApart}
              data-side-decorations={shownLayout.pageDecorations?.some(decoration => decoration.place === "left" || decoration.place === "right") ? "true" : undefined}
              data-mirror-margins={layoutDocument.appearance.page.differentOddEven && layoutDocument.appearance.page.marginsPt.left !== layoutDocument.appearance.page.marginsPt.right ? "true" : undefined}
              data-heading-from={shownLayout.headingNumbering ? shownLayout.headingNumbering.fromLevel ?? 2 : undefined}
              data-pristine={editor && chalkLeePristineBodySelectionPosition(editor.state.doc) !== null ? "true" : undefined}
              data-assistant={assistantBinding ? "true" : undefined}
              onPointerMove={isSample ? (event) => {
                const found = findLayoutSampleTarget(event.target, editor?.view.dom ?? null, event);
                showSampleHover(found?.element ?? null, found?.label ?? "");
              } : typesetting ? (event) => {
                if (isWaitingAnswerButton(event.target)) { setSampleHover(null); return; }
                const found = chalkLeeTypesetTarget(event.target, editor?.view.dom ?? null, (editor?.state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null)?.styles, typesetKindRef.current?.kind, event);
                showSampleHover(found?.element ?? null, found?.label ?? "");
              } : undefined}
              onPointerLeave={isSample || typesetting ? () => setSampleHover(null) : undefined}
              // 排版 takes a click on the paper before anything on it does (an image's drag, a formula): it picks a kind.
              onPointerDownCapture={typesetting && !isSample ? (event) => {
                  if (event.button !== 0 || !editor || isWaitingAnswerButton(event.target)) return;
                  // A framed question's 小标题 is typed where it prints: the click picks its class and goes on to the
                  // title, an empty one opening as it does from 添加 › 小标题.
                  const caption = event.target instanceof Element
                    ? event.target.closest(".chalklee-question-frame-label")?.querySelector<HTMLElement>(":scope > [data-chalklee-frame-caption]") : null;
                  if (caption) {
                    const owner = chalkLeeTypesetTarget(caption.closest(".chalklee-question-object"), editor.view.dom, (editor.state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null)?.styles, null);
                    if (owner && typesetKindRef.current?.kind !== owner.kind) pickTypesetKind({ kind: owner.kind, label: owner.label, at: chalkLeeTypesetPickAt(editor, owner.element) });
                    event.preventDefault();
                    event.stopPropagation();
                    // The caret goes where the title was clicked; an empty one, or one clicked beside, opens at its end.
                    const point = document.caretRangeFromPoint(event.clientX, event.clientY);
                    if (caption.dataset.empty || caption.querySelector(".chalklee-title-math") || !point || !caption.contains(point.startContainer)) caption.dispatchEvent(new Event(CHALKLEE_FRAME_CAPTION_OPEN_EVENT));
                    else {
                      caption.focus();
                      document.getSelection()?.removeAllRanges();
                      document.getSelection()?.addRange(point);
                    }
                    return;
                  }
                  // A mark 整理 left on the paper is the place to look at, not the kind to restyle.
                  const tidy = chalkLeeTidyKey.getState(editor.state);
                  if (tidy?.items.length && event.target instanceof Element && event.target.closest(".chalklee-tidy-hit, .chalklee-tidy-question")) {
                    const at = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
                    const index = at ? chalkLeeTidyIndexAt(editor.state, at.pos) : -1;
                    if (index >= 0) {
                      event.preventDefault();
                      event.stopPropagation();
                      editor.view.dispatch(chalkLeeTidyShow(editor.state, tidy.items, index));
                      return;
                    }
                  }
                  const found = chalkLeeTypesetTarget(event.target, editor?.view.dom ?? null, (editor?.state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null)?.styles, typesetKindRef.current?.kind, event);
                  // Blank paper lets go of what was picked, back to the whole layout.
                  if (!found) { if (typesetKindRef.current) { setTypesetKind(null); setOpenDocumentStyles(null); } return; }
                  event.preventDefault();
                  event.stopPropagation();
                  const at = chalkLeeTypesetPickAt(editor, found.element);
                  // A box is picked as its kind, read from its style and title.
                  const box = found.kind === CHALKLEE_TYPESET_BOX ? typeof at === "number" ? chalkLeeBoxPick(editor.state.doc, at) : null : undefined;
                  if (box === null) return;
                  pickTypesetKind(box ?? { kind: found.kind, label: found.label, at });
              } : undefined}
              onPointerDown={(event) => {
                if (typesetting && !isSample) return;
                if (isSample) {
                  if (event.button !== 0) return;
                  const found = findLayoutSampleTarget(event.target, editor?.view.dom ?? null, event);
                  if (!found) return;
                  event.preventDefault();
                  if (found.kind === "box") openTemplateBox(found.id);
                  else if (found.part === "numbers") openTemplateKind(chalkLeeClassKey(found.category ?? CHALKLEE_ORDINARY_CATEGORY));
                  else if (found.part === "solutions") openTemplateKind(chalkLeeClassKind(found.category ?? 1, found.region ?? "answer"));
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
              {designCss ? <style ref={designLayoutSheet} data-chalklee-design-layout="" /> : null}
              {designCss ? <style data-chalklee-design-sheet="">{designCss}</style> : null}
              {boxStylesCss ? <style data-chalklee-box-styles="">{boxStylesCss}</style> : null}
              <div ref={paperSheetsRef} className="chalklee-paper-sheets" aria-hidden="true">
                <ChalkLeePaperSheets editor={editor} pageCount={pageMetrics.pageCount} background={pageBackground} height={pageHeight}
                  page={layoutDocument.appearance.page} front={frontPages} />
                {columnCount > 1 && columnRules ? <ChalkLeeColumnRules page={layoutDocument.appearance.page} stretches={columnRules} /> : null}
                <ChalkLeePageDecorationLayer range={sheetRange} layout={shownLayout} page={layoutDocument.appearance.page} title={paperTitle} headings={runningHeadings}
                  pageCount={pageMetrics.pageCount} front={frontPages} pageHeightPx={pageHeight} places={["left", "right"]} />
              </div>
              <ChalkLeeInspectorContext.Provider value={sampleInspector}>
              <ChalkLeeQuestionPickBindingContext.Provider value={pickBinding}>
              <ChalkLeeQuestionRemovalBindingContext.Provider value={removalBinding}>
              <ChalkLeeQuestionReplaceBindingContext.Provider value={paperQuestionReplace}>
              <ChalkLeeQuestionBasketBindingContext.Provider value={paperQuestionBasket}>
                <ChalkLeeQuestionWhiteboardBindingContext.Provider value={whiteboardBinding}>
                <ChalkLeeQuestionAssistantBindingContext.Provider value={assistantBinding}>
                  <ChalkLeeImageAssistantBindingContext.Provider value={imageAssistantBinding}>
                  <ChalkLeeImageRecognitionContext.Provider value={imageRecognition}>
                  <ChalkLeePictureOriginalsContext.Provider value={pictureOriginalsApi}>
                    <ChalkLeeBoxStylePreviewContext.Provider value={boxPreviews}>
                      <ChalkLeeImageDisplayContext.Provider value={imageDisplayUrls}>
                        <ChalkLeeFigureRedrawsContext.Provider value={figureRedraws}>
                          <PictureLinksContext.Provider value={pictureLinks}>
                            <FrameLabelWidthContext.Provider value={needsLabelWidth}>
                              <StudentSolutionPreviewContext.Provider value={active && visible && !layoutSample && !preparingOutput && shownOutput.version === "student"}>
                                <ChalkLeeEditorSurface style={editorSurfaceStyle} editor={editor} />
                              </StudentSolutionPreviewContext.Provider>
                            </FrameLabelWidthContext.Provider>
                          </PictureLinksContext.Provider>
                        </ChalkLeeFigureRedrawsContext.Provider>
                        {editor && figureRedraws && visible ? <FigureHandOffContext.Provider value={figureHandOffApi}>
                          <FigureRedrawPanel editor={editor} redraws={figureRedraws} original={imageDisplayUrls.getAsset} />
                        </FigureHandOffContext.Provider> : null}
                      </ChalkLeeImageDisplayContext.Provider>
                    </ChalkLeeBoxStylePreviewContext.Provider>
                  </ChalkLeePictureOriginalsContext.Provider>
                  </ChalkLeeImageRecognitionContext.Provider>
                  </ChalkLeeImageAssistantBindingContext.Provider>
                </ChalkLeeQuestionAssistantBindingContext.Provider>
                </ChalkLeeQuestionWhiteboardBindingContext.Provider>
              </ChalkLeeQuestionBasketBindingContext.Provider>
              </ChalkLeeQuestionReplaceBindingContext.Provider>
              </ChalkLeeQuestionRemovalBindingContext.Provider>
              </ChalkLeeQuestionPickBindingContext.Provider>
              </ChalkLeeInspectorContext.Provider>
              {typesetting && !isSample && typesetKind && editor && typesetSelector ? <style>{
                // Only on screen: a copy printed while a kind is picked does not show it picked.
                `.chalklee-paper[data-typesetting="true"]:not(:is(#chalklee-print-root, #chalklee-paginated-print-root) *) .chalklee-editor-content :is(${typesetSelector}) { ${chalkLeeTypesetSelectionCss(typesetKind.kind)} }`
              }</style> : null}
              {(isSample || typesetting) && sampleHover ? <div className="chalklee-sample-hover-box" aria-hidden="true" style={{
                top: sampleHover.rect.top - 4, left: sampleHover.rect.left - 6,
                width: sampleHover.rect.width + 12, height: sampleHover.rect.height + 8
              }}><span>{titleWithMath(sampleHover.label)}</span></div> : null}
              {editor && !isSample && knowledgeSpans.length ? <ChalkLeeKnowledgeLayer editor={editor} spans={knowledgeSpans} scale={zoom / 100} active={visible}
                paperRef={paperRef} onSelect={span => setHeldKnowledgeId(span.id)} onPair={replaceControls?.pair ? pairKnowledge : undefined} basket={basketBinding} onNotice={setEditorNotice} /> : null}
              {editor && !isSample && !typesetting ? <ChalkLeeQuestionRoomLayer editor={editor} active={visible && editor.isEditable} paperRef={paperRef}
                page={roomPage} ticked={tickedWith} onNotice={setEditorNotice} /> : null}
              {/* A watermark over the body or the whole page is printed into the paper: multiplied over the text, the page
                  breaks' blank and the margins, it reads as under them all, and stays under the header and footer. */}
              <ChalkLeePageDecorationLayer range={sheetRange} layout={inkLayout} page={layoutDocument.appearance.page} title={paperTitle} headings={runningHeadings}
                pageCount={pageMetrics.pageCount} front={frontPages} pageHeightPx={pageHeight} places={["page", "content"]} />
              <ChalkLeeRunningLines editor={editor} editable={Boolean(editor?.isEditable)} layout={shownLayout} body={runningBody}
                selected={selectedPaperElement} onSelect={isSample ? openTemplateRunningElement : setPaperElement} guides={Boolean(typesetting || isSample)}
                picture={paperPicture} onPicture={setPaperPicture} onMoving={setMovingDecoration}
                title={paperTitle} headings={runningHeadings} pageCount={pageMetrics.pageCount} front={frontPages}
                pageWidthPx={pageWidth} pageHeightPx={pageHeight}
                page={layoutDocument.appearance.page} />
              <ChalkLeeCoverLayer editor={editor} cover={shownLayout.cover} page={layoutDocument.appearance.page}
                title={paperTitle} coverTitle={coverTitle}
                pageWidthPx={pageWidth} pageHeightPx={pageHeight}
                selected={selectedPaperElement === "cover"} onSelect={selectCover} />
              <ChalkLeeTableOfContentsLayer editor={editor} toc={shownLayout.tableOfContents} pages={contentsPages} page={layoutDocument.appearance.page}
                primary={chalkLeeCssDeclarations(layoutDocument.appearance.design?.css, [":root"]).get("--design-primary")?.trim()}
                firstPage={layout.cover ? 1 : 0} bodyStart={frontPages} headingPages={headingPages} fontFamilies={runningBody.fontFamilies}
                pageWidthPx={pageWidth} pageHeightPx={pageHeight}
                selected={selectedPaperElement === "toc"} onSelect={selectToc} onGoTo={goToHeading} onOmit={omitFromContents} />
            </article>
          </div>
          {editor ? <ChalkLeeNumberPrefix editor={editor} paperRef={paperRef} active={active} sample={isSample} /> : null}
          {editor && !isSample ? <ChalkLeeBlockTypeTag editor={editor} active={active} typesetting={typesetting} pick={typesetting ? typesetKind : null}
            shortcut={modAltKey} kindShortcut={questionKindKey} typesetKey={typesetKey()} onTypeset={typesetPick}
            onRepick={next => { if (next) pickTypesetKind(next); else setTypesetKind(null); }} onNotice={setEditorNotice} /> : null}
          {editor && !isSample ? <ChalkLeePutIntoQuestion editor={editor} active={active} onNotice={setEditorNotice} /> : null}
        </div>
        {basketDropLine ? <div className="chalklee-basket-drop-line" style={basketDropLine} aria-hidden="true" /> : null}
        {editor && !isSample ? <ChalkLeeLineInsertMenu editor={editor} active={active} imageBusy={insertingImage} onInsert={executeInsertCommand}
          onInsertTable={(rows, columns, target) => insertTable(rows, columns, target)} onInsertKnowledge={insertKnowledgeBlock} /> : null}
        {editor && !isSample && !typesetting ? <ChalkLeePartDeleteButton editor={editor} active={active} /> : null}
        {editor && !isSample && !typesetting ? <ChalkLeeQuestionMergeButton editor={editor} active={active} onNotice={setEditorNotice} /> : null}
        <div key="scrollbar-y" ref={scrollbarYRef} className="chalklee-overlay-scrollbar chalklee-overlay-scrollbar-y" aria-hidden="true" />
        <div key="scrollbar-x" ref={scrollbarXRef} className="chalklee-overlay-scrollbar chalklee-overlay-scrollbar-x" aria-hidden="true" />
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

function chalkLeeCurrentContent(editor: Editor): ChalkLeeRootNode {
  return sanitizeChalkLeeEditorJson(chalkLeeColumnSnapshot(editor.state).toJSON()) as ChalkLeeRootNode;
}

async function chalkLeeOutputArchive(editor: Editor, archive: ChalkLeeArchive, filePath: string) {
  const content = chalkLeeCurrentContent(editor);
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
  return Boolean(attrs.runtimeDesign?.css?.trim() || chalkLeeVisiblePaperLayout(attrs.runtimeLayout ?? {}).pageDecorations?.length);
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
