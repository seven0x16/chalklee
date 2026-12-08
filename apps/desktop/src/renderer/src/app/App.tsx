import { AlertCircle, ChevronDown, CircleCheck, FilePlus2, Plus, FileText, FolderOpen, FolderPlus, LoaderCircle, Palette, PanelLeft, PanelRight, Search, Settings, SlidersHorizontal, SquareDashedMousePointer, X, Link2 } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { chalkLeeQuestionNumberName, createChalkLeeArchive, openChalkLeeArchiveForEditing, type ChalkLeeDocument } from "@chalklee/format";
import type { WorkspaceFileNode, WorkspaceNode, WorkspaceSnapshot, WorkspaceFileClipboard, WorkspaceFileMutation, WorkspaceCombineResult, WriteDocumentResult, DesktopDocumentOpenRequest, RecentWorkspace } from "../../../shared/contracts";
import { IconTooltipLayer } from "../ui/IconTooltipLayer";
import { DocumentFileIcon } from "../ui/DocumentFileIcon";
import { useTabReorder } from "./useTabReorder";
import { ListChevronsDownUp, ListChevronsUpDown } from "../ui/lucideBackports";
import { RailSectionIcon } from "../ui/RailSectionIcon";
import { libraryConditionLabels, questionKey as questionKeyOf, useQuestionLibrary } from "../questionBank/useQuestionLibrary";
import { QuestionLibraryInspector } from "../questionBank/QuestionLibraryInspector";
import { hasQuestionCardEdit } from "../questionBank/questionCardEdits";
import { basketItemKey, questionBankHighlight, questionLocationOf, type QuestionBankHighlight, type QuestionReplaceTarget } from "../questionBank/questionPresentation";
import { QuestionPickContext, addPicked, pickKey, removePicked, togglePicked, type PickedQuestion, type QuestionPickControls } from "../questionBank/questionPicks";
import { QuestionPickBar } from "../questionBank/QuestionPickBar";
import { QuestionRemovalContext, removalChangeText, useQuestionRemovals } from "../questionBank/questionRemoval";
import type { QuestionBasketInsertTarget } from "../questionBank/QuestionBasketPanel";
import type { AssistantPanelRequest } from "../assistant/AssistantPanel";
import { similarBasketSourceLabel, type SimilarQuestionsCardCallbacks } from "../assistant/SimilarQuestions";
import { useAssistantUiActions, waitUntil } from "../assistant/useAssistantUiActions";
import { useAssistantActivity } from "../assistant/useAssistant";
import type { AssistantQuestionSearch, AssistantSimilarQuestion, AssistantSimilarQuestionSource, AssistantUiAction, AssistantUiContext, OrganizeRecord } from "../../../shared/agent/assistant";
import { AI_SIMILAR_BASKET_PATH, QUESTION_COLLECTION_FOLDER, draftQuestionSnapshot, extractDraftQuestionEntry, joinWorkspacePath, type QuestionAttributePatch, type QuestionBankLocation, type QuestionBankResult, type QuestionBasketItem, type QuestionBasketReference, type QuestionSnapshot } from "../../../shared/questionBank/search";
import { QuestionBasketContext, type QuestionBasketControls } from "../editor/questionBasket";
import { IMAGE_ASSISTANT_PROMPT, QUESTION_ASSISTANT_PROMPTS, QuestionAssistantContext, questionAssistantUsesDraft, sourceFrameAssistantPrompt, type PaperAssistantRequest } from "../editor/questionAssistant";
import { QuestionWhiteboardContext, type OpenWhiteboardSession } from "../editor/questionWhiteboard";
import type { WhiteboardSession } from "../whiteboard/WhiteboardOverlay";
import { Inspector } from "../inspector/Inspector";
import { AppSelect } from "../ui/AppSelect";
import { PaneResizer } from "../ui/PaneResizer";
import { SplitPaneResizer } from "../ui/SplitPaneResizer";
import { WorkspaceTree } from "../workspace/WorkspaceTree";
import { useConvertingTreePaths } from "../workspace/convertingPaths";
import { useWorkspaceOverview, WorkspaceOverview } from "../workspace/WorkspaceOverview";
import type { WorkspaceContextMenuActions } from "../workspace/contextMenuItems";
import { WorkspaceSortMenu } from "../workspace/WorkspaceSortMenu";
import { WorkspaceSwitcher } from "../workspace/WorkspaceSwitcher";
import { loadWorkspaceSort, WORKSPACE_SORT_KEY } from "../workspace/sorting";
import type { WorkspaceTreeCreation } from "../workspace/WorkspaceTreeCreateRow";
import type { WorkspaceCreationKind } from "../../../shared/workspace/names";
import { addWorkspaceEntry, defaultWorkspaceEntryName, workspaceCreationDirectory } from "../workspace/creation";
import { relocateWorkspacePath, workspaceOriginalOf, workspaceOriginalsOf, workspacePathContains } from "../../../shared/workspace/paths";
import { relocateAcross, relocateWorkspaceFile, workspaceMutationSnapshot } from "../workspace/mutations";
import { prepareWorkspaceEditors, workspaceEditorDirty } from "../workspace/editorSessions";
import { nextPaint } from "./afterNextPaint";
import { useUnsavedClose } from "./UnsavedClose";
import { SingleImportControls } from "../conversion/SingleImport";
import { SettingsDialog } from "../settings/SettingsDialog";
import type { SettingsPage } from "../settings/settingsSearch";
import { hasUnseenAppUpdate, type AppUpdateState } from "../../../shared/settings/app";
import { OCR_NONE } from "../../../shared/settings/ocr";
import { topUpPlace, type TopUpPlace } from "../conversion/topUp";
import { sourceFocus, type SourceBox } from "../editor/sourceLinks";
import { attachSourceScrollSync } from "./sourceScrollSync";
import { linkWordSource, wordNodeAt, wordPlaceOf, wordPlacesOf, type DocumentTextBlock, type WordSourceBlock, type WordSourceLink } from "../editor/wordSourceLinks";
import { useImportHistory } from "../conversion/useImportHistory";
import { ConversionTasksPanel, ConversionTasksToggle, useConversionTasks } from "../conversion/ConversionTasks";
import { externalConnectionOf, SourceConversionBanner } from "../conversion/SourceConversionBanner";
import { RuleConversionPanel, type RulePanelPoint } from "../conversion/RuleConversionPanel";
import { setConversionMethod } from "../conversion/conversionMethod";
import { ProofreadBanner, proofreadTaskFor } from "../conversion/ProofreadBanner";
import { ConversionUnfinishedBanner, unfinishedConversionFor } from "../conversion/ConversionUnfinishedBanner";
import { SourceCaptureOverlay } from "../conversion/SourceCaptureOverlay";
import { SourceQuestionFrames, type FollowUpFrameRequest } from "../conversion/SourceQuestionFrames";
import { WordSourceFrames } from "../conversion/WordSourceFrames";
import type { FrameHandOffApi } from "../conversion/FrameSendBar";
import { BatchConversionDialog, conversionTargets, convertingPaths, importedConversionTargets, selectedConversionTargets, type ConversionTargets } from "../conversion/folderConversion";
import { conversionItemFor, type ConversionItem } from "../../../shared/conversion/answerConversions";
import { OrganizeNotice } from "../workspace/OrganizeNotice";
import { ImportedOriginalsNotice } from "../workspace/ImportedOriginalsNotice";
import { DocumentVersionsControls } from "../workspace/DocumentVersions";
import { isConvertibleKind, isOriginalKind, isHtmlKind, isLatexKind, isMarkdownKind, isOpenableKind } from "../../../shared/document/kinds";
import type { ImportFollowUpItem } from "../../../shared/conversion/types";
import type { MarkdownConversion } from "../markdown/MarkdownToolbar";
import { conversionBatchEndedText, conversionBatchSummary, conversionFollowUp, conversionFollowUpText, conversionForFile, conversionIsActive, conversionOpenTarget, conversionStoppedByService, conversionUnfinished, draftOpening, type ConversionPartRequest, type ConversionTask, type StartConversionRequest, followUpPlacesLeft } from "../../../shared/conversion/tasks";
import { createEmptyChalkLeeDocument } from "../editor/editing";
import type { ChalkLeeLayout } from "../../../shared/document/layouts";
import { chalkLeeLayoutSampleDocument, chalkLeeSampleBoxKeywords } from "../../../shared/document/layoutSample";
import { LAYOUT_SAMPLE_PREFIX, LayoutSampleContext, layoutSampleTabName } from "../editor/layoutSampleTab";
import { activeChalkLeeInspectorTarget, chalkLeeSelectionMade, chalkLeeSubjectTab, ChalkLeeInspectorContext, ChalkLeePropertiesToggleContext, updateChalkLeeInspectorTarget, type ChalkLeeInspectorPage, type ChalkLeeInspectorTab, type ChalkLeeInspectorTarget } from "../editor/inspectorContext";
import { QuestionRail } from "../outline/QuestionRail";
import type { WorkspaceTreeRevealRequest } from "../workspace/WorkspaceTree";
import { clampSidebarWidth, DEFAULT_SIDEBAR_WIDTHS, fitSidebarWidths, FIXED_LAYOUT_WIDTH, inspectorCrowdsDocument, MIN_DOCUMENT_WIDTH, SIDEBAR_COLLAPSE_THRESHOLDS, SIDEBAR_LIMITS } from "./sidebarSizing";
import type { SidebarSide, SidebarWidths } from "./sidebarSizing";
import { canFitSourceBeside, clampSourceSplitRatio, loadSourceSplitRatio, planSourceBesideSidebar, saveSourceSplitRatio, SOURCE_BESIDE_GUTTER, SOURCE_BESIDE_MIN_TOTAL, SOURCE_SPLIT_DEFAULT } from "./sourceBesideLayout";
import { mergePreviewState, outlinesEqual } from "../viewers/types";
import type { OutlineItem, PreviewController, PreviewState, QuestionInsertionPlacement, SourceCaptureRect, WordFrameBox } from "../viewers/types";
import { findWorkspaceDirectoryTrail, findWorkspaceNode } from "../workspace/breadcrumbs";
import { createQuestionPaper } from "../editor/questionInsertion";
import { applyTheme, getThemeColorOption, getThemeVariant, getThemedLogoSource, loadThemePreference, resolveAppearance } from "../theme/themes";
import type { ThemeColor, ThemeMode } from "../theme/themes";
import type { FigureActivity } from "../editor/figureRedraws";
import { onFigureBackground } from "../editor/figureBackground";
import { type WorkspacePlace, type OpenTab, type TabContent, type RecentDocument, type ActivePreviewRuntime, DEFAULT_PREVIEW_STATE, BLANK_TAB_ID, createTab, isSavedTab, withoutDocumentExtension, updateWorkspaceFile } from "./tabs";
import { SESSION_KEY, EXPANDED_KEY, RECENT_DOCUMENTS_KEY, SIDEBAR_WIDTHS_KEY, MAX_RECENT_DOCUMENTS, loadSession, loadRecentDocuments, loadSidebarWidths, loadExpanded } from "./session";
import { basketItemPath, listedWorkspaceFile, movedWorkspaceFiles, workspaceEntries, workspaceRelativePath } from "./workspaceFiles";
import type { AssistantRunFollow } from "../assistant/assistantRunFollower";
import { skillFoldersOf } from "../../../shared/skills";
import { ThemeMenu } from "./ThemeMenu";
import { DocumentPreviewPane, prepareDocumentViewer } from "./DocumentPreviewPane";
import { SourceChangeBanner, LoadingState, ErrorState } from "./viewStates";
import { PluginRemoveDialog, PluginReviewDialog } from "../plugins/PluginDialogs";
import { usePluginCenter } from "../plugins/usePluginCenter";
import { PluginCenterSidebar, PluginCenterView } from "../plugins/PluginCenter";
import { SearchTabMenu } from "./SearchTabMenu";
import { TabManagerMenu } from "./TabManagerMenu";
import { GlobalStatusBar, DocumentViewControls } from "./DocumentViewControls";
import { StartPage } from "./StartPage";
import { FirstRunTip } from "./FirstRunTip";
import { currentTip, useFirstRunTips } from "./firstRunTips";

const QuestionTagTreePanel = lazy(() => import("../questionBank/QuestionTagTreePanel").then(module => ({ default: module.QuestionTagTreePanel })));
const QuestionLibraryView = lazy(() => import("../questionBank/QuestionLibraryView").then(module => ({ default: module.QuestionLibraryView })));
const QuestionBasketPanel = lazy(() => import("../questionBank/QuestionBasketPanel").then(module => ({ default: module.QuestionBasketPanel })));
const AssistantPanel = lazy(() => import("../assistant/AssistantPanel").then(module => ({ default: module.AssistantPanel })));
const WhiteboardOverlay = lazy(() => import("../whiteboard/WhiteboardOverlay").then(module => ({ default: module.WhiteboardOverlay })));
const NO_PICKED_IDS: ReadonlySet<string> = new Set();
/** The first of the ticked questions one message names; more are counted. */
const ASSISTANT_PICKS_SENT = 100;

const INSPECTOR_COLLAPSE_MEDIA = "(max-width: 1060px)";
const SIDEBAR_RESIZE_TARGETS = {
  left: ":scope > .app-titlebar > .app-titlebar-left, :scope > .app-body > .workspace-left-column",
  right: ":scope > .app-titlebar > .app-titlebar-right, :scope > .app-body > :is(.assistant-sidebar, .right-tool-sidebar, .workspace-inspector)"
};
type RightPanel = "inspector" | "assistant" | "basket" | "tasks" | "rules";

/** The provider can outlive the render that created it. Capture only the basket data and live actions. */
function createQuestionBasketControls(
  root: string, basket: readonly QuestionBasketItem[],
  toggle: { current: QuestionBasketControls["toggle"] },
  accepts: { current: QuestionBasketControls["accepts"] },
  insert: { current(keys: readonly string[], placement: QuestionInsertionPlacement): Promise<void> }
): QuestionBasketControls {
  const keys = new Set(basket.map(item => `${basketItemPath(root, item)}\u0000${item.questionId}`));
  return {
    contains: (filePath, questionId) => keys.has(`${filePath}\u0000${questionId}`),
    toggle: (filePath, questionId) => toggle.current(filePath, questionId),
    accepts: filePath => accepts.current(filePath),
    insert: (filePath, keys, placement) => {
      if (accepts.current(filePath)) void insert.current(keys, placement);
    }
  };
}

/** Whether the original beside a document and the document scroll together. */
const SOURCE_SCROLL_LINKED_KEY = "chalklee.sourceScrollLinked";

export function App({ documentOnly = false }: { documentOnly?: boolean }) {
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(true);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [recentWorkspaces, setRecentWorkspaces] = useState<RecentWorkspace[]>([]);
  /** The tree's context menu opens the header's workspace menu. */
  const [workspaceMenuRequest, setWorkspaceMenuRequest] = useState<number | null>(null);
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const openTabContents = useRef<Set<TabContent>>();
  useEffect(() => {
    const contents = new Set<TabContent>();
    for (const tab of tabs) if (tab.content) contents.add(tab.content);
    // Event handlers can keep older tab snapshots. Release the bytes once the
    // committed tabs no longer use them, even if those snapshots are still live.
    for (const content of openTabContents.current ?? []) {
      if (!contents.has(content)) content.value = null;
    }
    openTabContents.current = contents;
  }, [tabs]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;
  const [blankTabOpen, setBlankTabOpen] = useState(false);
  const replaceTabRequestRef = useRef(0);
  // The directory click whose file is about to take the current tab's place: its row is current and a spinner covers the paper meanwhile.
  const [replacingTab, setReplacingTab] = useState<{ request: number; path: string } | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [treeFilterFocus, setTreeFilterFocus] = useState(0);
  // The toolbar turns into the file-name filter while it is focused or still filtering;
  // switching to another app keeps it open.
  const [treeFilterOpen, setTreeFilterOpen] = useState(false);
  const treeFilterShown = treeFilterOpen || query !== "";
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  // 文档 and 题库 are places: they fill the left pane, the middle and the inspector. The assistant, the basket and the
  // conversion tasks are switches that take the whole right pane in either place.
  const [place, setPlace] = useState<WorkspacePlace>("documents");
  const placeRef = useRef(place);
  placeRef.current = place;
  const [rightPanel, setRightPanel] = useState<RightPanel>("inspector");
  const [inspectorExplicitOpen, setInspectorExplicitOpen] = useState(false);
  const [inspectorNarrow, setInspectorNarrow] = useState(() => window.matchMedia(INSPECTOR_COLLAPSE_MEDIA).matches);
  const [questionSettingsHost, setQuestionSettingsHost] = useState<HTMLDivElement | null>(null);
  const [documentStylesHost, setDocumentStylesHost] = useState<HTMLDivElement | null>(null);
  const [subpageHosts, setSubpageHostsState] = useState<Record<ChalkLeeInspectorPage, HTMLDivElement | null>>({ document: null, selection: null });
  const setSubpageHosts = useMemo(() => {
    const set = (page: ChalkLeeInspectorPage) => (host: HTMLDivElement | null) => setSubpageHostsState(current => current[page] === host ? current : { ...current, [page]: host });
    return { document: set("document"), selection: set("selection") };
  }, []);
  // The properties' page, kept across documents; the paper's "属性" and "样式" open the question's and box's pages.
  // Until the teacher chooses the document page or works on it, selecting a question or box on the paper turns to its
  // page, so its properties show where the teacher looks for them; once chosen, the document page stays while the
  // teacher selects on. From the question's or box's page, selecting the other kind turns to its page, and a cover,
  // contents, header or footer to the document's, where it opens over it.
  const [inspectorPage, setInspectorPage] = useState<ChalkLeeInspectorTab>("document");
  const inspectorPageRef = useRef(inspectorPage);
  inspectorPageRef.current = inspectorPage;
  const documentPageKept = useRef(false);
  const chooseInspectorPage = useCallback((page: ChalkLeeInspectorTab) => {
    documentPageKept.current = page === "document";
    setInspectorPage(page);
  }, []);
  const keepDocumentPage = useCallback(() => { documentPageKept.current = true; }, []);
  // Where the version history and the conversion's rows go in the document's properties.
  const [versionsHost, setVersionsHost] = useState<HTMLDivElement | null>(null);
  const [conversionHost, setConversionHost] = useState<HTMLDivElement | null>(null);
  const propertyRowHosts = useMemo(() => ({ versions: setVersionsHost, conversion: setConversionHost }), []);
  const [publishedInspectorTarget, setPublishedInspectorTarget] = useState<ChalkLeeInspectorTarget | null>(null);
  const previousInspectorTarget = useRef<ChalkLeeInspectorTarget | null>(null);
  useEffect(() => {
    const previous = previousInspectorTarget.current;
    previousInspectorTarget.current = publishedInspectorTarget;
    const subject = publishedInspectorTarget?.subject;
    if (!subject || !chalkLeeSelectionMade(previous, publishedInspectorTarget)) return;
    const tab = chalkLeeSubjectTab(subject);
    if (tab !== "document" && inspectorPageRef.current === "document" && documentPageKept.current) return;
    setInspectorPage(tab);
  }, [publishedInspectorTarget]);
  const updateInspectorTarget = useCallback((target: ChalkLeeInspectorTarget) => {
    setPublishedInspectorTarget(current => updateChalkLeeInspectorTarget(current, target));
  }, []);
  const releaseInspectorTarget = useCallback((owner: HTMLElement) => {
    setPublishedInspectorTarget(current => current?.owner === owner ? null : current);
  }, []);
  const showQuestionProperties = useCallback((kind: ChalkLeeInspectorTab) => {
    chooseInspectorPage(kind);
    setRightPanel("inspector");
    setInspectorOpen(true);
    setInspectorExplicitOpen(true);
  }, [chooseInspectorPage]);
  useEffect(() => {
    const media = window.matchMedia(INSPECTOR_COLLAPSE_MEDIA);
    const update = () => setInspectorNarrow(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    // Files dropped where nothing takes them must not replace the window with the file; editors keep their own drops.
    const unhandled = (event: DragEvent) => Boolean(event.dataTransfer?.types.includes("Files")) && !event.defaultPrevented
      && !(event.target instanceof Element && event.target.closest("[contenteditable='true']"));
    const onDragOver = (event: DragEvent) => { if (unhandled(event)) { event.preventDefault(); event.dataTransfer!.dropEffect = "none"; } };
    const onDrop = (event: DragEvent) => { if (unhandled(event)) event.preventDefault(); };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => { window.removeEventListener("dragover", onDragOver); window.removeEventListener("drop", onDrop); };
  }, []);
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [previewState, setPreviewState] = useState<PreviewState>(DEFAULT_PREVIEW_STATE);
  const [viewerController, setViewerController] = useState<PreviewController | null>(null);
  // A place to check the document has nothing of, as a question not converted: the banner says so.
  const conversionPlaceMissing = useCallback((place: ImportFollowUpItem) => !!viewerController?.conversionPlaceFound && !viewerController.conversionPlaceFound(place), [viewerController]);
  const [viewerOwnerId, setViewerOwnerId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; alert: boolean } | null>(null);
  const [tabScrollMetrics, setTabScrollMetrics] = useState({ scrollLeft: 0, scrollWidth: 0, clientWidth: 0 });
  const [tabScrollbarDragging, setTabScrollbarDragging] = useState(false);
  const [tabMenuOpen, setTabMenuOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [themePreference, setThemePreference] = useState(loadThemePreference);
  const [systemPrefersDark, setSystemPrefersDark] = useState(() => (
    typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches
  ));
  const [recentDocuments, setRecentDocuments] = useState<RecentDocument[]>(loadRecentDocuments);
  const [treeRevealRequest, setTreeRevealRequest] = useState<WorkspaceTreeRevealRequest | null>(null);
  const [treeSort, setTreeSort] = useState(loadWorkspaceSort);
  useEffect(() => {
    if (documentOnly) return;
    try { localStorage.setItem(WORKSPACE_SORT_KEY, JSON.stringify(treeSort)); }
    catch { /* Sorting still works when preference storage is unavailable. */ }
  }, [documentOnly, treeSort]);
  const [sidebarWidths, setSidebarWidths] = useState<SidebarWidths>(loadSidebarWidths);
  const [bodyWidth, setBodyWidth] = useState(() => window.innerWidth);
  const [assistantFocus, setAssistantFocus] = useState(0);
  const [assistantRequest, setAssistantRequest] = useState<AssistantPanelRequest | null>(null);
  const [aiSettingsRevision, setAiSettingsRevision] = useState(0);
  const [sidebarDragPreview, setSidebarDragPreview] = useState<{ side: SidebarSide; collapsed: boolean } | null>(null);
  const resizingSidebar = sidebarDragPreview?.side ?? null;
  const sidebarResizeActiveRef = useRef(false);
  const sidebarPreviewElementsRef = useRef(new Set<HTMLElement>());
  const deferredPreviewRuntimeRef = useRef<ActivePreviewRuntime | null>(null);
  const [treeCreation, setTreeCreation] = useState<WorkspaceTreeCreation | null>(null);
  const [treeRename, setTreeRename] = useState<{ id: number; node: WorkspaceNode } | null>(null);
  const [fileClipboard, setFileClipboard] = useState<WorkspaceFileClipboard | null>(null);
  const [fileMutationBusy, setFileMutationBusy] = useState(false);
  const fileMutationRef = useRef(false);
  const invalidateWorkspaceRefreshRef = useRef(() => {});
  const [treeSelectedPath, setTreeSelectedPath] = useState<string | null>(null);
  const [creatingEntry, setCreatingEntry] = useState(false);
  const creatingEntryRef = useRef(false);
  const workspaceRootRef = useRef(workspace?.root.path);
  workspaceRootRef.current = workspace?.root.path;
  /** The latest snapshot, for file operations run one after another within the same handler. */
  const workspaceSnapshotRef = useRef(workspace);
  workspaceSnapshotRef.current = workspace;
  const [settingsPage, setSettingsPage] = useState<SettingsPage | null>(null);
  const [settingsAiSection, setSettingsAiSection] = useState<"search" | "ocr" | undefined>();
  // The long scan whose page choice sent the teacher to set up OCR: asked again once OCR is chosen.
  const ocrReturnRef = useRef<string>();
  const [settingsConversionGuide, setSettingsConversionGuide] = useState(false);
  /** What was waiting for a model when settings opened to set one up, carried on once one can convert; absent, settings stay open as usual. */
  const [settingsAfterSetup, setSettingsAfterSetup] = useState<{ run(displayName?: string): void } | null>(null);
  const [appUpdate, setAppUpdate] = useState<AppUpdateState | null>(null);
  useEffect(() => {
    if (documentOnly) return;
    let current = true;
    window.chalkLee.getAppUpdateState().then(state => { if (current) setAppUpdate(state); }).catch(() => undefined);
    const unsubscribe = window.chalkLee.onAppUpdateState(state => { if (current) setAppUpdate(state); });
    return () => { current = false; unsubscribe(); };
  }, [documentOnly]);
  const updateNoticeVersion = hasUnseenAppUpdate(appUpdate) ? appUpdate?.release?.version : undefined;
  const settingsButtonTitle = updateNoticeVersion ? `设置（发现新版本 ${updateNoticeVersion}）` : "设置";
  const aboutBrandTitle = updateNoticeVersion ? `关于 ChalkLee（发现新版本 ${updateNoticeVersion}）` : "关于 ChalkLee";
  // The theme menu belongs to the top bar behind the settings window.
  useEffect(() => { if (settingsPage) setThemeMenuOpen(false); }, [settingsPage]);
  // The originals a folder or the task list offers to convert together, with the model they will use.
  const [batchConversion, setBatchConversion] = useState<{ targets: ConversionTargets; model?: string } | null>(null);
  // The latest organisation in this workspace, by the assistant or an external agent, until undone, dismissed or a file is handled by hand.
  const [organizeNotice, setOrganizeNotice] = useState<OrganizeRecord | null>(null);
  const conversionTasks = useConversionTasks(workspace?.root.path, message => notify(message), (finished, all) => {
    // A finished conversion or first draft opens by itself; only one comes to the front.
    let activePath = activeTab?.file.path;
    const opened = new Map<string, "front" | "background">();
    // An external AI application's result shows here the same way; the application itself gets a browser link.
    if (!documentOnly) for (const task of finished.filter(item => (item.status === "drafted" && !item.agent || item.status === "completed" && item.phase !== "proofread") && item.result)) {
      const opening = draftOpening(task.agent ? { ...task, requested: true } : task, activePath);
      // Away from the original, the result only takes over the original's own tab; no tab is added.
      if (!opening || opening === "background" && !originalTabOf(task)) continue;
      opened.set(task.id, opening);
      if (opening === "front") activePath = task.result!.file.path;
      void openConversionTask(task, "result", opening === "background");
    }
    const [task] = finished, proofread = task.phase === "proofread", opening = opened.get(task.id);
    // A batch tells how far it has come rather than each original's next step; its card in the task list has the buttons.
    const batch = task.batchId && finished.every(item => item.batchId === task.batchId) ? conversionBatchSummary(all, task.batchId) : undefined;
    if (batch && batch.total > 1) {
      const converting = batch.running + batch.waiting + batch.proofreading;
      notify(converting ? `批量转换 · 已转换 ${batch.converted} / ${batch.total} 份${finished.length === 1 ? ` · ${task.source.name}${task.status === "failed" || task.status === "draft" || conversionStoppedByService(task) ? "未完成" : proofread ? "校对完成" : task.status === "drafted" ? "完成初稿" : "转换完成"}` : ""}`
        : `批量转换已结束：${conversionBatchEndedText(all, batch.id)}${batch.undecided ? "，可在转换任务中一次决定是否校对" : ""}`, !converting && batch.unfinished > 0);
      return;
    }
    notify(finished.length === 1
      ? `${task.source.name} · ${task.status === "failed" && proofread ? "校对未完成，可在转换任务中继续"
        : task.status === "failed" || task.status === "draft" ? `转换未完成，${conversionUnfinished(task).detail}`
        : conversionStoppedByService(task) ? `转换未完成，${conversionFollowUpText(conversionFollowUp(task)!)}`
        : task.status === "drafted" ? opening === "front" ? "初稿已打开，看过后可在上方选择是否让 AI 校对" : opening ? "初稿完成，已在原稿的标签页打开" : "初稿完成，打开看看，再决定是否让 AI 校对"
        : proofread ? "校对完成" : opening === "front" ? "转换完成，已打开" : opening ? "转换完成，已在原稿的标签页打开" : "转换完成，可在转换任务中打开"}`
      : `${finished.length} 份转换任务已结束${opened.size ? `，已打开 ${opened.size} 份` : ""}，可在右上角转换任务中查看`, finished.some(item => item.status === "failed" || item.status === "draft" || conversionStoppedByService(item)));
  });
  // Originals the empty task list offers to convert in one go.
  const workspaceConvertible = useMemo(() => workspace ? conversionTargets(workspace.root, conversionTasks).start.length : 0, [workspace, conversionTasks]);
  const convertingTreePaths = useConvertingTreePaths(workspace?.root, conversionTasks);
  // Originals just dragged into the tree, offered for conversion where they arrived until none is left to convert.
  const [importedEntries, setImportedEntries] = useState<{ root: string; paths: string[] } | null>(null);
  const importedTargets = useMemo(() => workspace && importedEntries?.root === workspace.root.path
    ? importedConversionTargets(workspace.root, importedEntries.paths, conversionTasks) : null, [workspace, importedEntries, conversionTasks]);
  const [sourcePageRequest, setSourcePageRequest] = useState<{ fileId: string; page?: number; text?: string } | null>(null);
  // The original open beside its document while the teacher checks places against it.
  const [sourceBeside, setSourceBeside] = useState<SourceBeside | null>(null);
  const [besideRuntime, setBesideRuntime] = useState<ActivePreviewRuntime | null>(null);
  const [sourceCaptureActive, setSourceCaptureActive] = useState(false);
  const [sourceSplitRatio, setSourceSplitRatio] = useState(loadSourceSplitRatio);
  const [resizingSourceSplit, setResizingSourceSplit] = useState(false);
  const documentFrameRef = useRef<HTMLElement>(null);
  const sourceFrameRef = useRef<HTMLElement>(null);
  const frameDockRefs = useMemo(() => ({ document: documentFrameRef, source: sourceFrameRef }), []);
  const prevBesideSidebarsRef = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });
  // Scrolling, or clicking, either side moves the other to the same place, unless the teacher turned that off to look
  // at two places at once; going to a place to check still turns both.
  const [sourceScrollLinked, setSourceScrollLinked] = useState(() => localStorage.getItem(SOURCE_SCROLL_LINKED_KEY) !== "false");
  useEffect(() => { localStorage.setItem(SOURCE_SCROLL_LINKED_KEY, String(sourceScrollLinked)); }, [sourceScrollLinked]);
  const besideRequestRef = useRef(0);
  const besideShownRequestRef = useRef(0);
  // A place to check framed on the document for ChalkLee AI, and the places it is putting right now.
  const [followUpFrame, setFollowUpFrame] = useState<FollowUpFrameRequest | null>(null);
  const followUpFrameSeq = useRef(0);
  const [fixingPlaces, setFixingPlaces] = useState<readonly string[]>([]);
  // Framing ended, a place to check framed then is not framed again when it starts anew.
  useEffect(() => { if (!sourceCaptureActive) setFollowUpFrame(null); }, [sourceCaptureActive]);
  const [questionRevealRequest, setQuestionRevealRequest] = useState<{ fileId: string; questionId: string; terms?: QuestionBankHighlight } | null>(null);
  const [questionBasket, setQuestionBasket] = useState<QuestionBasketItem[]>([]);
  const questionBasketVersionRef = useRef(0);
  // Latest basket for async additions that finish after other edits.
  const questionBasketRef = useRef<QuestionBasketItem[]>([]);
  questionBasketRef.current = questionBasket;
  const toggleDocumentQuestionRef = useRef(toggleDocumentQuestionInBasket);
  toggleDocumentQuestionRef.current = toggleDocumentQuestionInBasket;
  const insertBasketQuestionsRef = useRef(insertBasketQuestions);
  insertBasketQuestionsRef.current = insertBasketQuestions;
  const basketDropAcceptsRef = useRef<(filePath: string) => boolean>(() => false);
  const [questionBankFocus, setQuestionBankFocus] = useState(0);
  const [expandSourcesRequest, setExpandSourcesRequest] = useState(0);
  const [insertingQuestions, setInsertingQuestions] = useState(false);
  const treeFilterInputRef = useRef<HTMLInputElement>(null);
  const treeFilterToggleRef = useRef<HTMLButtonElement>(null);
  const appShellRef = useRef<HTMLElement>(null);
  const productBodyRef = useRef<HTMLElement>(null);
  const tabStripRef = useRef<HTMLDivElement>(null);
  const activeTabElementRef = useRef<HTMLDivElement>(null);
  const tabMenuRef = useRef<HTMLDivElement>(null);
  const tabMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const themeMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const tabScrollbarDragRef = useRef<{ startX: number; startScrollLeft: number } | null>(null);
  const initializedRef = useRef(false);
  const desktopOpenHandlerRef = useRef<(request: DesktopDocumentOpenRequest) => void>(() => {});
  desktopOpenHandlerRef.current = openDesktopDocument;

  useEffect(() => {
    if (documentOnly || workspaceLoading) return;
    return window.chalkLee.onDocumentOpenRequest(request => desktopOpenHandlerRef.current(request));
  }, [documentOnly, workspaceLoading]);
  // A click on the system notification opens the ended conversion's document, or the task list for several.
  const conversionRevealRef = useRef<(taskId: string | null) => void>(() => {});
  conversionRevealRef.current = taskId => {
    const task = conversionTasks.find(item => item.id === taskId);
    if (task) showPlace("documents");
    if (task) void openConversionTask(task, conversionOpenTarget(task));
    else { setRightPanel("tasks"); showRightPane(); }
  };
  useEffect(() => window.chalkLee.onConversionReveal(taskId => conversionRevealRef.current(taskId)), []);

  useLayoutEffect(() => {
    if (!fileMutationBusy) return;
    const inspector = productBodyRef.current?.querySelector<HTMLElement>(".workspace-inspector");
    if (!inspector) return;
    const wasInert = inspector.inert;
    inspector.inert = true;
    return () => { inspector.inert = wasInert; };
  }, [fileMutationBusy]);

  const activeTab = tabs.find((tab) => tab.file.fileId === activeTabId) ?? null;
  /** Open Markdown notes by whether they read like a paper for students (MarkdownEditor), for ChalkLee AI's suggestions. */
  const [paperNotes, setPaperNotes] = useState<Record<string, boolean>>({});
  const handleMarkdownPaper = useCallback((filePath: string, paper: boolean) => {
    setPaperNotes(current => current[filePath] === paper ? current : { ...current, [filePath]: paper });
  }, []);
  /** The original or note whose markers the teacher is checking before converting by rules. */
  // Converting by rules is tried in the right pane beside its original; the pane gives back what it showed before.
  const [rulesFor, setRulesFor] = useState<{ path: string; restore: { panel: Exclude<RightPanel, "rules">; open: boolean } }>();
  const [rulesPoint, setRulesPoint] = useState<RulePanelPoint>();
  const rulesPointSeq = useRef(0);
  // A template's sample paper is no file: it has no conversion record or versions to read.
  const importHistory = useImportHistory(activeTab && !activeTab.layoutSample ? activeTab.file : null, fileMutationBusy);
  // Asks the open document's conversion controls to show its record, from the version history.
  const [conversionRecordRequests, setConversionRecordRequests] = useState(0);
  const sourceConversion = activeTab ? conversionForFile(conversionTasks, activeTab.file.path) : undefined;
  // A conversion speaks for the original as it was converted: once the file has changed since, its banner offers to convert
  // again. Only a copy kept under .chalklee/sources by older versions is shown as it was, whatever its time.
  const keptCopy = !!sourceConversion && sourceConversion.snapshot.path !== sourceConversion.source.path && sourceConversion.snapshot.path === activeTab?.file.path;
  const currentSourceConversion = sourceConversion && (keptCopy || sourceConversion.source.modifiedAt === (activeTab?.loadedModifiedAt ?? activeTab?.file.modifiedAt)) ? sourceConversion : undefined;
  // A converted paper whose first draft still waits for the teacher's decision, or is being proofread.
  const proofreadTask = activeTab?.file.extension === "chalklee" ? proofreadTaskFor(conversionTasks, activeTab.file.path) : undefined;
  // A document whose conversion stopped short, or is continuing into it.
  // The PDF whose pages the teacher chose, from its menu, to convert only some of.
  const [partAskedFor, setPartAskedFor] = useState<string>();
  const unfinishedTask = activeTab?.file.extension === "chalklee" ? unfinishedConversionFor(conversionTasks, activeTab.file.path) : undefined;
  const unfinishedTaskRef = useRef(unfinishedTask);
  unfinishedTaskRef.current = unfinishedTask;
  // Closing the notice does not settle what it listed: the places stay one click away in the document's properties.
  const closedPlaces = activeTab?.file.extension === "chalklee" && !unfinishedTask
    ? [...conversionTasks].reverse().find(task => task.result?.file.path === activeTab.file.path && task.phase !== "proofread" && !!task.dismissed && followUpPlacesLeft(task) > 0) : undefined;
  // Named on the built-in conversion button's tooltip; re-read when an original is shown or settings close.
  const [conversionModel, setConversionModel] = useState<string>();
  const [conversionModelId, setConversionModelId] = useState<string>();
  /** Where the conversion model's balance is topped up, when the model stops for want of it. */
  const [conversionTopUp, setConversionTopUp] = useState<TopUpPlace>();
  const [ocrMissing, setOcrMissing] = useState(false);
  const showsSource = !documentOnly && !!activeTab && isOriginalKind(activeTab.file.extension);
  const usesConversionModel = showsSource || !!unfinishedTask;
  useEffect(() => {
    if (!usesConversionModel) return;
    let current = true;
    window.chalkLee.getAiSettings().then(({ ready, model, serviceName, provider }) => { if (current) { setConversionModel(ready ? serviceName || model : undefined); setConversionModelId(ready ? model : undefined); setConversionTopUp(topUpPlace(provider)); } }).catch(() => undefined);
    window.chalkLee.getOcrSettings().then(({ choice }) => { if (current) setOcrMissing(choice === OCR_NONE); }).catch(() => undefined);
    return () => { current = false; };
  }, [usesConversionModel, activeTab?.file.path, aiSettingsRevision]);
  const sidebarPreviewOpen = sidebarDragPreview?.side === "left" ? !sidebarDragPreview.collapsed : sidebarOpen;
  const inspectorPreviewOpen = sidebarDragPreview?.side === "right" ? !sidebarDragPreview.collapsed : inspectorOpen;
  const inspectorPreviewExplicitOpen = sidebarDragPreview && !sidebarDragPreview.collapsed
    ? sidebarDragPreview.side === "right"
    : inspectorExplicitOpen;
  // Each side has one width, shared by all of its content.
  const assistantSection = !documentOnly && rightPanel === "assistant";
  // The library list replaces the paper in the middle, with its tag tree on the left.
  const libraryPlace = !documentOnly && place === "library";
  // The plugin center fills the left pane and the middle; it has no outline or properties of its own.
  const pluginsPlace = !documentOnly && place === "plugins";
  const rightPaneAvailable = !pluginsPlace || rightPanel !== "inspector";
  const [pluginCenterVisited, setPluginCenterVisited] = useState(false);
  if (pluginsPlace && !pluginCenterVisited) setPluginCenterVisited(true);
  const rightWidth = sidebarWidths.right;
  // When the paper would get too narrow the inspector makes way, keeping its edge handle, and comes back
  // once there is room; opening it by hand keeps it. Judged before a drag so panes never flicker mid-gesture.
  const inspectorCrowdedRef = useRef(false);
  if (!resizingSidebar) inspectorCrowdedRef.current = !documentOnly && inspectorCrowdsDocument(bodyWidth, sidebarPreviewOpen ? sidebarWidths.left : 0);
  const inspectorVisible = !documentOnly && rightPaneAvailable && inspectorPreviewOpen
    && (!(inspectorNarrow || inspectorCrowdedRef.current) || inspectorPreviewExplicitOpen);
  const sidebarVisible = !documentOnly && sidebarPreviewOpen && !(inspectorNarrow && inspectorVisible);
  // The right pane shows the conversation, the basket, the task list, or the properties.
  const assistantShown = assistantSection && inspectorVisible;
  const basketShown = !documentOnly && rightPanel === "basket" && inspectorVisible;
  const tasksShown = !documentOnly && rightPanel === "tasks" && inspectorVisible;
  const rulesShown = !documentOnly && rightPanel === "rules" && inspectorVisible && place === "documents" && !!rulesFor && activeTab?.file.path === rulesFor.path;
  const inspectorShown = rightPanel === "inspector" && inspectorVisible;
  const besideShown = !!sourceBeside && sourceBeside.ownerId === activeTabId && place === "documents";
  const minCenterWidth = besideShown ? SOURCE_BESIDE_MIN_TOTAL : MIN_DOCUMENT_WIDTH;
  // Mounted on first use, then kept so a running conversation and its scroll position survive switching panes.
  const [assistantMounted, setAssistantMounted] = useState(false);
  if (assistantSection && !assistantMounted) setAssistantMounted(true);
  // The library takes the middle and right panes too; the papers stay open behind it.
  const library = useQuestionLibrary({ workspaceRoot: documentOnly ? null : workspace?.root.path ?? null, active: libraryPlace, notify });
  const [libraryMounted, setLibraryMounted] = useState(false);
  if (libraryPlace && !libraryMounted) setLibraryMounted(true);
  // The strip holds the papers in 文档 and the searches in 本地搜题; each place reorders its own tabs.
  const tabReorder = useTabReorder(tabStripRef, libraryPlace ? library.searches.map(search => search.id) : tabs.map(tab => tab.viewId), (id, beforeId) => {
    if (libraryPlace) { library.reorderSearch(id, beforeId); return; }
    setTabs(current => {
      const tab = current.find(tab => tab.viewId === id);
      if (!tab || (beforeId !== null && !current.some(tab => tab.viewId === beforeId))) return current;
      const next = current.filter(tab => tab.viewId !== id);
      const index = beforeId === null ? next.length : next.findIndex(tab => tab.viewId === beforeId);
      next.splice(index, 0, tab);
      return next.every((tab, index) => tab === current[index]) ? current : next;
    });
  });
  const assistantActivity = useAssistantActivity(documentOnly ? null : workspace?.root.path ?? null);
  const inspectorTarget = activeChalkLeeInspectorTarget(publishedInspectorTarget, activeTab?.file.path, activeTab?.file.extension);
  // Defined further down; the inspector context reaches it through this ref.
  const askAssistantRef = useRef<((text: string, options?: { draft?: boolean }) => void) | null>(null);
  const pluginCenter = usePluginCenter({ notify: message => notify(message), onInstalled: id => { pluginCenter.setSelectedId(id); showPlaceRef.current("plugins"); } });
  const questionInspector = useMemo(() => ({
    host: questionSettingsHost,
    setHost: setQuestionSettingsHost,
    stylesHost: documentStylesHost,
    setStylesHost: setDocumentStylesHost,
    subpageHosts,
    setSubpageHosts,
    updateTarget: updateInspectorTarget,
    releaseTarget: releaseInspectorTarget,
    propertiesVisible: inspectorShown && !libraryPlace,
    selectionTab: inspectorPage === "box" ? "box" as const : "question" as const,
    propertiesAvailable: !documentOnly,
    showProperties: showQuestionProperties,
    askAssistant: documentOnly ? undefined : (text: string, options?: { draft?: boolean }) => askAssistantRef.current?.(text, options)
  }), [documentOnly, questionSettingsHost, documentStylesHost, subpageHosts, setSubpageHosts, updateInspectorTarget, releaseInspectorTarget, inspectorShown, libraryPlace, inspectorPage, showQuestionProperties]);
  // The paper's "属性" and "样式" stay offered until the question's or box's page itself shows.
  const propertiesToggle = useMemo(() => ({ shownTab: inspectorShown && !libraryPlace ? inspectorPage : null, propertiesAvailable: !documentOnly, showProperties: showQuestionProperties }),
    [documentOnly, inspectorShown, libraryPlace, inspectorPage, showQuestionProperties]);
  const basketWorkspaceRoot = documentOnly ? null : workspace?.root.path ?? null;
  const questionBasketControls = useMemo(() => basketWorkspaceRoot
    ? createQuestionBasketControls(basketWorkspaceRoot, questionBasket, toggleDocumentQuestionRef, basketDropAcceptsRef, insertBasketQuestionsRef)
    : null, [basketWorkspaceRoot, questionBasket]);
  // 多选: questions ticked on papers and in the library, kept for this workspace and session only.
  const [questionPicks, setQuestionPicks] = useState<PickedQuestion[]>([]);
  const [pickBusy, setPickBusy] = useState(false);
  useEffect(() => { setQuestionPicks([]); }, [basketWorkspaceRoot]);
  const pickedKeys = useMemo(() => new Set(questionPicks.map(item => pickKey(item.path, item.questionId))), [questionPicks]);
  // Esc with nothing in particular focused (after the bar's own button went away, say) clears the ticks too; the
  // paper, the cards and the bar handle Esc where they hold the focus.
  const hasPicks = questionPicks.length > 0;
  useEffect(() => {
    if (!hasPicks) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (document.activeElement && document.activeElement !== document.body) return;
      setQuestionPicks([]);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [hasPicks]);
  const pickedIdsByPath = useMemo(() => {
    const byPath = new Map<string, Set<string>>();
    for (const item of questionPicks) {
      const ids = byPath.get(item.path) ?? new Set<string>();
      ids.add(item.questionId);
      byPath.set(item.path, ids);
    }
    return byPath;
  }, [questionPicks]);
  const questionPickControls = useMemo<QuestionPickControls | null>(() => basketWorkspaceRoot ? {
    picking: pickedKeys.size > 0,
    has: (path, questionId) => pickedKeys.has(pickKey(path, questionId)),
    toggle: (question, range) => setQuestionPicks(current => range?.length ? addPicked(current, range) : togglePicked(current, question)),
    forget: (path, questionIds) => setQuestionPicks(current => removePicked(current, new Set(questionIds.map(id => pickKey(path, id))))),
    clear: () => setQuestionPicks([]),
    idsIn: path => pickedIdsByPath.get(path) ?? NO_PICKED_IDS
  } : null, [basketWorkspaceRoot, pickedKeys, pickedIdsByPath]);
  // 移出题库: questions the teacher took out of the library. Open papers are saved first, as for the basket, so every
  // copy of each question is known; the library reports what happened above its list, elsewhere a toast does.
  const libraryPlaceRef = useRef(libraryPlace);
  libraryPlaceRef.current = libraryPlace;
  const questionRemovals = useQuestionRemovals(basketWorkspaceRoot, async paths => {
    const releases: Array<() => void> = [];
    try {
      for (const path of paths) if (workspaceEditorDirty(path, false)) releases.push(await prepareWorkspaceEditors(path, true));
    } catch (error) {
      releases.reverse().forEach(release => release());
      throw error;
    }
    return () => releases.reverse().forEach(release => release());
  }, change => { if (!libraryPlaceRef.current) notify(removalChangeText(change), Boolean(change.error)); });
  const workspaceIndex = workspaceEntries(workspace?.root);
  const skillFolders = useMemo(() => workspace ? skillFoldersOf(workspaceIndex.files
    .filter(file => /[/\\]skill\.md$/i.test(file.path))
    .map(file => workspaceRelativePath(workspace.root.path, file.path))) : [], [workspaceIndex, workspace?.root.path]);
  const workspaceOverview = useWorkspaceOverview(documentOnly ? null : workspace?.root.path ?? null, place === "documents" && !activeTab);
  const overview = <WorkspaceOverview overview={workspaceOverview} onOpenLibrary={() => selectPlace("library")} />;
  const recentFiles = useMemo(() => {
    const openPaths = new Set(tabs.map(tab => tab.file.path));
    return recentDocuments.flatMap(recent => {
      const file = workspaceIndex.byPath.get(recent.path);
      return file && !openPaths.has(file.path) ? [{ file, openedAt: recent.openedAt }] : [];
    });
  }, [workspaceIndex, tabs, recentDocuments]);
  const startPage = <StartPage overview={overview} recent={recentFiles} rootPath={workspace?.root.path ?? ""} hasWorkspace={Boolean(workspace)}
    loading={workspaceLoading} error={workspaceError} canCreate={Boolean(workspace) && !creatingEntry}
    onCreate={() => startTreeCreation("chalklee")} onOpen={openFile} onOpenWorkspace={() => void chooseWorkspaceFolder()} />;
  const treeDirectoryPaths = workspaceIndex.directoryPaths;
  const anyTreeDirectoryExpanded = useMemo(() => treeDirectoryPaths.some(path => expanded.has(path)), [treeDirectoryPaths, expanded]);
  const effectiveAppearance = resolveAppearance(themePreference.mode, systemPrefersDark);
  const selectedTheme = getThemeColorOption(themePreference.color);
  const themedLogoSource = useMemo(
    () => getThemedLogoSource(selectedTheme, effectiveAppearance, documentOnly ? "mark" : "full"),
    [documentOnly, effectiveAppearance, selectedTheme]
  );

  const updateTabScrollMetrics = useCallback(() => {
    const element = tabStripRef.current;
    if (!element || sidebarResizeActiveRef.current) return;
    const next = {
      scrollLeft: element.scrollLeft,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth
    };
    setTabScrollMetrics((current) => current.scrollLeft === next.scrollLeft
      && current.scrollWidth === next.scrollWidth
      && current.clientWidth === next.clientWidth
      ? current
      : next);
  }, []);

  const readTab = useCallback(async (file: WorkspaceFileNode) => {
    setTabs((current) => current.map((tab) => tab.file.fileId === file.fileId
      ? { ...tab, file, loading: true, error: null, missing: false }
      : tab));
    try {
      const [{ data, size, modifiedAt }] = await Promise.all([window.chalkLee.readDocument(file.path), prepareDocumentViewer(file.extension)]);
      // Keep the editable archive, so the original file buffer can be released.
      const content: TabContent = { value: file.extension === "chalklee" ? { archive: await openChalkLeeArchiveForEditing(data) } : { bytes: data } };
      setTabs((current) => current.map((tab) => tab.file.fileId === file.fileId
        ? {
            ...tab,
            file: { ...file, size, modifiedAt },
            content,
            loadedModifiedAt: modifiedAt,
            loading: false,
            error: null,
            stale: false,
            missing: false,
            dirty: false,
            loadRevision: tab.loadRevision + 1
          }
        : tab));
    } catch (error) {
      setTabs((current) => current.map((tab) => tab.file.fileId === file.fileId
        ? { ...tab, loading: false, error: errorMessage(error) }
        : tab));
    }
  }, []);

  const handleChalkLeeDirtyChange = useCallback((fileId: string, dirty: boolean) => {
    setTabs(current => {
      const index = current.findIndex(tab => tab.file.fileId === fileId);
      if (index < 0 || current[index].dirty === dirty) return current;
      const next = current.slice();
      next[index] = { ...current[index], dirty };
      return next;
    });
  }, []);

  const handleFigureActivity = useCallback((fileId: string, figures: FigureActivity) => {
    const tab = tabsRef.current.find(item => item.file.fileId === fileId), before = tab?.figures;
    // Done while the teacher is in another document or place, it is told as a finished conversion is; the tab and the
    // document's own notice tell the rest.
    if (tab && before?.running && !figures.running && !(activeTabIdRef.current === fileId && placeRef.current === "documents")) {
      const name = withoutDocumentExtension(tab.file.name), drawn = figures.pending > before.pending;
      notify(drawn ? `《${name}》有 ${figures.pending} 张重画图待核对` : `《${name}》的题图没有画成，仍是原图`, !drawn);
    }
    setTabs(current => {
      const index = current.findIndex(tab => tab.file.fileId === fileId), now = current[index]?.figures;
      if (index < 0 || (now?.running ?? 0) === figures.running && (now?.pending ?? 0) === figures.pending) return current;
      const next = current.slice();
      next[index] = { ...current[index], figures };
      return next;
    });
  }, []);

  const openAiSettings = useCallback(() => { setSettingsAiSection(undefined); setSettingsPage("ai"); }, []);
  const openConnectionSettings = useCallback(() => setSettingsPage("mcp"), []);

  // Pictures go on being redrawn for a closed document; the window says so, and tells when they are done unless the
  // document is open again, whose tab then tells. Records of a workspace left behind can no longer be written, so what
  // is drawn for it stops. The tree shows which closed documents are still being drawn for.
  const figureBackgroundStops = useRef(new Map<() => void, string>());
  const [figuresBehind, setFiguresBehind] = useState<readonly string[]>([]);
  useEffect(() => onFigureBackground(event => {
    const root = workspaceRootRef.current?.replaceAll("\\", "/"), path = event.path.replaceAll("\\", "/");
    const inside = Boolean(root && path.startsWith(`${root}/`)), opened = tabsRef.current.some(tab => tab.file.path === event.path);
    const name = withoutDocumentExtension(path.slice(path.lastIndexOf("/") + 1));
    if (event.kind === "left") {
      if (!inside) { event.stop(); return; }
      figureBackgroundStops.current.set(event.stop, event.path);
      setFiguresBehind([...figureBackgroundStops.current.values()]);
      if (!opened) notify(`《${name}》还有 ${event.count} 张题图在后台重画，画好后打开文档核对`);
      return;
    }
    if (figureBackgroundStops.current.delete(event.stop)) setFiguresBehind([...figureBackgroundStops.current.values()]);
    if (!inside || opened) return;
    if (event.drawn) notify(`《${name}》有 ${event.drawn} 张重画图画好了，打开文档核对`);
    else if (event.failed) notify(`《${name}》的题图没有画成，仍是原图`, true);
  }), []);
  useEffect(() => () => {
    const stops = [...figureBackgroundStops.current.keys()];
    figureBackgroundStops.current.clear();
    setFiguresBehind([]);
    for (const stop of stops) stop();
  }, [workspace?.root.path]);
  // Open or closed, a document with pictures being redrawn turns in the tree, as one being converted does.
  const redrawingTreePaths = useMemo<ReadonlySet<string>>(() => {
    const paths = new Set(figuresBehind);
    for (const tab of tabs) if (tab.figures?.running) paths.add(tab.file.path);
    return paths;
  }, [figuresBehind, tabs]);

  const handleChalkLeeSaved = useCallback((fileId: string, result: WriteDocumentResult, automatic: boolean) => {
    setTabs((current) => current.map((tab) => tab.file.fileId === fileId ? {
      ...tab,
      file: { ...tab.file, modifiedAt: result.modifiedAt, size: result.size, ...(result.identity ? { identity: result.identity } : {}), ...(result.skill ? { skill: result.skill } : {}) },
      loadedModifiedAt: result.modifiedAt,
      dirty: false,
      stale: false,
      missing: false
    } : tab));
    setWorkspace((current) => current ? updateWorkspaceFile(current, fileId, result) : current);
    if (!automatic) notify("已保存");
  }, []);

  const restoreTabs = useCallback((snapshot: WorkspaceSnapshot) => {
    const { byPath } = workspaceEntries(snapshot.root);
    const requestedPath = new URLSearchParams(window.location.search).get("file");
    const requestedFile = requestedPath ? byPath.get(requestedPath) : undefined;
    if (documentOnly) {
      // Source snapshots are intentionally absent from the visible workspace tree.
      const retainedSource = requestedPath?.replaceAll("\\", "/").startsWith(`${snapshot.root.path.replaceAll("\\", "/")}/.chalklee/sources/`);
      const sourceExtension = requestedPath?.match(/\.(pdf|docx?|tex|md|markdown)$/i)?.[1].toLowerCase() as "pdf" | "doc" | "docx" | "tex" | "md" | "markdown" | undefined;
      const file = requestedFile ?? (retainedSource && sourceExtension && requestedPath ? {
        kind: "file" as const, id: requestedPath, fileId: requestedPath, path: requestedPath,
        name: requestedPath.split(/[\\/]/).pop()!, extension: sourceExtension,
        size: 0, modifiedAt: 0, status: "unparsed" as const
      } : undefined);
      setTabs(file ? [createTab(file)] : []);
      setActiveTabId(file?.fileId ?? null);
      if (file) void readTab(file);
      else setWorkspaceError("未找到指定文档，请确认文件仍在当前工作区中，或重新获取文档链接。");
      return;
    }
    const saved = loadSession(snapshot.root.path);
    const restoredFiles = saved.paths
      .map(savedPath => byPath.get(savedPath))
      .filter((file): file is WorkspaceFileNode => Boolean(file));
    if (requestedFile && !restoredFiles.some(file => file.fileId === requestedFile.fileId)) restoredFiles.push(requestedFile);
    const initialTabs = restoredFiles.map(createTab);
    setTabs(initialTabs);
    const activeFile = requestedFile ?? restoredFiles.find((file) => file.path === saved.activePath) ?? restoredFiles[0];
    setActiveTabId(activeFile?.fileId ?? null);
    if (activeFile) void readTab(activeFile);
  }, [documentOnly, readTab]);

  useEffect(() => {
    let disposed = false;
    // Load the last active viewer while the main process restores the directory.
    // The first paint can happen before evaluating the heavier editor modules.
    const activePath = new URLSearchParams(window.location.search).get("file") ?? loadSession().activePath;
    const prewarm = activePath?.toLowerCase().endsWith(".chalklee") ? window.requestAnimationFrame(() => {
      if (!disposed) void prepareDocumentViewer("chalklee")?.catch(() => undefined);
    }) : undefined;
    void window.chalkLee.restoreWorkspace()
      .then((snapshot) => {
        if (disposed) return;
        if (snapshot) {
          setWorkspace(snapshot);
          setExpanded(loadExpanded(snapshot.root.path));
          restoreTabs(snapshot);
        }
      })
      .catch((error) => {
        if (!disposed) setWorkspaceError(errorMessage(error));
      })
      .finally(() => {
        if (!disposed) {
          initializedRef.current = true;
          setWorkspaceLoading(false);
        }
      });
    return () => { disposed = true; if (prewarm !== undefined) window.cancelAnimationFrame(prewarm); };
  }, [restoreTabs]);

  const sessionRoot = workspace?.root.path ?? null;
  useEffect(() => {
    if (documentOnly || !initializedRef.current) return;
    const activePath = tabs.find((tab) => tab.file.fileId === activeTabId)?.file.path ?? null;
    const session = { paths: tabs.filter(tab => !tab.layoutSample).map((tab) => tab.file.path), activePath };
    localStorage.setItem(SESSION_KEY, JSON.stringify({ root: sessionRoot ?? undefined, ...session }));
    if (sessionRoot) localStorage.setItem(`${SESSION_KEY}:${sessionRoot}`, JSON.stringify(session));
    // Also once the first restore finishes, so the workspace has its own record before the teacher switches away.
  }, [documentOnly, activeTabId, tabs, sessionRoot, workspaceLoading]);

  useEffect(() => {
    if (!documentOnly) return;
    document.title = activeTab ? `${activeTab.dirty ? "• " : ""}${activeTab.file.name} · ChalkLee` : "文档预览 · ChalkLee";
  }, [documentOnly, activeTab?.file.name, activeTab?.dirty]);

  // The desktop app asks in its own dialog before closing; this guard keeps a reload or a browser tab from dropping edits.
  const unsavedCloseDialog = useUnsavedClose(tabs);
  useEffect(() => {
    const warnBeforeClose = (event: BeforeUnloadEvent) => {
      if (!tabs.some(tab => workspaceEditorDirty(tab.file.path, tab.dirty)) && !hasQuestionCardEdit()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeClose);
    return () => window.removeEventListener("beforeunload", warnBeforeClose);
  }, [tabs]);

  useEffect(() => {
    if (documentOnly || !workspace) return;
    localStorage.setItem(`${EXPANDED_KEY}:${workspace.root.path}`, JSON.stringify([...expanded]));
  }, [documentOnly, expanded, workspace]);

  useEffect(() => {
    if (documentOnly) return;
    localStorage.setItem(RECENT_DOCUMENTS_KEY, JSON.stringify(recentDocuments));
  }, [documentOnly, recentDocuments]);

  useEffect(() => {
    if (documentOnly || resizingSidebar) return;
    localStorage.setItem(SIDEBAR_WIDTHS_KEY, JSON.stringify(sidebarWidths));
  }, [documentOnly, sidebarWidths, resizingSidebar]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const updateSystemAppearance = (event: MediaQueryListEvent) => setSystemPrefersDark(event.matches);
    setSystemPrefersDark(mediaQuery.matches);
    mediaQuery.addEventListener("change", updateSystemAppearance);
    return () => mediaQuery.removeEventListener("change", updateSystemAppearance);
  }, []);

  useLayoutEffect(() => {
    applyTheme(themePreference, effectiveAppearance);
  }, [effectiveAppearance, themePreference]);

  useLayoutEffect(() => {
    if (documentOnly) return;
    const body = productBodyRef.current;
    if (!body) return;

    const fitToAvailableWidth = () => {
      const width = body.clientWidth;
      setBodyWidth(width);
      if (sidebarResizeActiveRef.current) return;
      const visibility = { left: sidebarVisible, right: inspectorVisible };
      setSidebarWidths((current) => {
        const next = fitSidebarWidths(current, width, visibility, SIDEBAR_LIMITS, minCenterWidth);
        return next.left === current.left && next.right === current.right ? current : next;
      });
    };

    const resizeObserver = new ResizeObserver(fitToAvailableWidth);
    resizeObserver.observe(body);
    fitToAvailableWidth();
    return () => resizeObserver.disconnect();
  }, [documentOnly, inspectorVisible, sidebarVisible, resizingSidebar, minCenterWidth]);

  const clearSidebarWidthPreview = useCallback(() => {
    for (const element of sidebarPreviewElementsRef.current) {
      element.style.removeProperty("min-width");
      element.style.removeProperty("max-width");
    }
    sidebarPreviewElementsRef.current.clear();
  }, []);

  useLayoutEffect(() => {
    if (resizingSidebar) return;
    clearSidebarWidthPreview();
    updateTabScrollMetrics();
  }, [resizingSidebar, clearSidebarWidthPreview, updateTabScrollMetrics]);

  useEffect(() => {
    if (!tabMenuOpen) return;

    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!tabMenuRef.current?.contains(event.target as Node)) setTabMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setTabMenuOpen(false);
      tabMenuTriggerRef.current?.focus();
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [tabMenuOpen]);

  useEffect(() => {
    if (!themeMenuOpen) return;

    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!themeMenuRef.current?.contains(event.target as Node)) setThemeMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setThemeMenuOpen(false);
      themeMenuTriggerRef.current?.focus();
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer, true);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer, true);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [themeMenuOpen]);

  useEffect(() => window.chalkLee.organize?.onChange(record => {
    setOrganizeNotice(current => record.undone ? (current?.id === record.id ? null : current) : record.single ? current : record);
  }), []);
  useEffect(() => setOrganizeNotice(null), [workspace?.root.path]);

  useEffect(() => {
    let timer: number | undefined;
    // Null means a change arrived while the initial workspace was still loading.
    let pendingRoot: string | null | undefined;
    let running = false;
    let revision = 0;
    const clearTimer = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = undefined;
    };
    const invalidate = () => {
      revision++;
      pendingRoot = undefined;
      clearTimer();
    };
    invalidateWorkspaceRefreshRef.current = invalidate;

    async function scanPending() {
      if (running || timer !== undefined || pendingRoot === undefined) return;
      const root = pendingRoot ?? workspaceRootRef.current;
      pendingRoot = undefined;
      if (fileMutationRef.current || root !== workspaceRootRef.current) return;
      const scannedRevision = revision;
      const isCurrent = () => scannedRevision === revision && (root === undefined || root === workspaceRootRef.current) && !fileMutationRef.current;
      running = true;
      try {
        const snapshot = await window.chalkLee.refreshWorkspace();
        if (!isCurrent() || snapshot.root.path !== workspaceRootRef.current) return;
        setWorkspace(snapshot);
        const entries = workspaceEntries(snapshot.root);
        // Files moved or renamed outside ChalkLee keep their tab, unsaved changes and undo history, as a move here would.
        const moved = movedWorkspaceFiles(entries, tabsRef.current.map(tab => tab.file));
        if (moved.size) {
          setActiveTabId(current => (current && moved.get(current)?.fileId) || current);
          setTreeSelectedPath(current => (current && moved.get(current)?.path) || current);
          setRecentDocuments(current => current.map(item => moved.has(item.path) ? { ...item, path: moved.get(item.path)!.path } : item));
        }
        setTabs((current) => current.map((tab) => {
          // A layout's sample paper is no workspace file.
          if (tab.layoutSample) return tab;
          const match = listedWorkspaceFile(entries, tab.file) ?? moved.get(tab.file.path);
          // Retained originals live outside the visible workspace tree.
          if (!match && tab.file.path.replaceAll("\\", "/").startsWith(`${snapshot.root.path.replaceAll("\\", "/")}/.chalklee/sources/`)) return tab;
          if (!match) return { ...tab, missing: true, stale: true };
          return {
            ...tab,
            file: match,
            missing: false,
            stale: tab.loadedModifiedAt !== null && match.modifiedAt !== tab.loadedModifiedAt
          };
        }));
      } catch (error) {
        if (isCurrent()) setWorkspaceError(errorMessage(error));
      } finally {
        running = false;
        // A burst arriving during a scan leaves only one rescan after the quiet period.
        void scanPending();
      }
    }

    const unsubscribe = window.chalkLee.onWorkspaceChange((change) => {
      if (fileMutationRef.current) return;
      revision++;
      pendingRoot = workspaceRootRef.current ?? null;
      if (change.kind === "removed") {
        setTabs(current => current.some(tab => tab.file.path === change.path && (!tab.stale || !tab.missing))
          ? current.map(tab => tab.file.path === change.path ? { ...tab, stale: true, missing: true } : tab)
          : current);
      }
      clearTimer();
      timer = window.setTimeout(() => {
        timer = undefined;
        void scanPending();
      }, 280);
    });
    return () => {
      unsubscribe();
      invalidate();
      invalidateWorkspaceRefreshRef.current = () => {};
    };
  }, []);

  // A page holds no unsaved edits, so a newer version on disk, such as one ChalkLee AI wrote, replaces it at once.
  useEffect(() => {
    for (const tab of tabs) if (tab.stale && !tab.missing && !tab.loading && !tab.error && (isHtmlKind(tab.file.extension) || isMarkdownKind(tab.file.extension) && !tab.dirty)) void readTab(tab.file);
  }, [readTab, tabs]);

  useEffect(() => {
    activeTabElementRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeTabId, libraryPlace, library.currentSearchId]);

  useEffect(() => {
    const element = tabStripRef.current;
    if (!element) return;
    const resizeObserver = new ResizeObserver(updateTabScrollMetrics);
    resizeObserver.observe(element);
    element.addEventListener("scroll", updateTabScrollMetrics, { passive: true });
    updateTabScrollMetrics();
    return () => {
      resizeObserver.disconnect();
      element.removeEventListener("scroll", updateTabScrollMetrics);
    };
  }, [updateTabScrollMetrics]);

  useEffect(() => {
    updateTabScrollMetrics();
  }, [tabs.length, libraryPlace, library.searches.length, updateTabScrollMetrics]);

  function moveTabScrollbar(event: React.PointerEvent<HTMLSpanElement>) {
    const drag = tabScrollbarDragRef.current;
    const scroller = tabStripRef.current;
    const track = event.currentTarget.parentElement;
    if (!drag || !scroller || !track) return;
    const thumbWidth = track.clientWidth * scroller.clientWidth / scroller.scrollWidth;
    const thumbTravel = Math.max(1, track.clientWidth - thumbWidth);
    const scrollTravel = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    scroller.scrollLeft = drag.startScrollLeft + (event.clientX - drag.startX) * scrollTravel / thumbTravel;
  }

  function stopTabScrollbarDrag(event: React.PointerEvent<HTMLSpanElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    tabScrollbarDragRef.current = null;
    setTabScrollbarDragging(false);
  }

  useEffect(() => {
    if (documentOnly) return;
    const focusTreeFilter = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLocaleLowerCase() !== "k") return;
      event.preventDefault();
      showTreeFilterRef.current();
    };
    window.addEventListener("keydown", focusTreeFilter);
    return () => window.removeEventListener("keydown", focusTreeFilter);
  }, [documentOnly]);

  // The filter lives in the file sidebar, which mounts in the same render that ⌘K opens it.
  useEffect(() => {
    if (!treeFilterFocus) return;
    treeFilterInputRef.current?.focus();
    treeFilterInputRef.current?.select();
  }, [treeFilterFocus]);

  // Hiding the file sidebar unmounts a focused filter without a blur event.
  useEffect(() => {
    if (place !== "documents" || !sidebarVisible) setTreeFilterOpen(false);
  }, [place, sidebarVisible]);

  const handleActivePreviewRuntime = useCallback((runtime: ActivePreviewRuntime) => {
    if (sidebarResizeActiveRef.current) {
      deferredPreviewRuntimeRef.current = runtime;
      return;
    }
    setViewerOwnerId(runtime.fileId);
    setPreviewState((current) => mergePreviewState(current, runtime.state));
    setViewerController((current) => current === runtime.controller ? current : runtime.controller);
    setOutline((current) => outlinesEqual(current, runtime.outline) ? current : runtime.outline);
  }, []);

  /** Asks for a folder first, so cancelling leaves the open documents as they are, saved or not. */
  async function chooseWorkspaceFolder() {
    if (fileMutationRef.current || creatingEntryRef.current) { notify("请等待当前文件操作完成后再切换工作区"); return; }
    try {
      const folder = await window.chalkLee.chooseWorkspaceFolder();
      if (folder) await openWorkspaceFolder(folder);
    } catch (error) {
      notify(errorMessage(error));
    }
  }

  /**
   * Every open document is saved before the workspace changes; one that cannot be saved keeps the current workspace
   * and its tabs. The workspace opened brings back the tabs it had last time.
   */
  async function openWorkspaceFolder(folder: string) {
    if (folder === workspaceRootRef.current) return;
    if (fileMutationRef.current || creatingEntryRef.current) { notify("请等待当前文件操作完成后再切换工作区"); return; }
    let release: (() => void) | undefined;
    fileMutationRef.current = true;
    setFileMutationBusy(true);
    try {
      const root = workspaceRootRef.current;
      if (root) release = await prepareWorkspaceEditors(root, true);
      if (workspaceRootRef.current !== root) return;
      const snapshot = await window.chalkLee.openWorkspaceFolder(folder);
      invalidateWorkspaceRefreshRef.current();
      setWorkspace(snapshot);
      setWorkspaceError(null);
      if (snapshot.root.path === root) return;
      workspaceRootRef.current = snapshot.root.path;
      tabsRef.current = [];
      setExpanded(loadExpanded(snapshot.root.path));
      setTreeSelectedPath(null);
      setBlankTabOpen(false);
      setOutline([]);
      setPreviewState(DEFAULT_PREVIEW_STATE);
      setViewerController(null);
      setTabMenuOpen(false);
      restoreTabs(snapshot);
    } catch (error) {
      notify(errorMessage(error));
    } finally {
      release?.();
      fileMutationRef.current = false;
      setFileMutationBusy(false);
    }
  }

  /** The file tree and the tag tree share the header title; only the file tree's opens from its context menu. */
  function renderWorkspaceSwitcher(fileTree: boolean) {
    return <WorkspaceSwitcher current={workspace ? { path: workspace.root.path, name: workspace.root.name } : null} recent={recentWorkspaces}
      openRequest={fileTree ? workspaceMenuRequest : null} onOpenRequestHandled={() => setWorkspaceMenuRequest(null)}
      onMenuOpen={refreshRecentWorkspaces} onOpenFolder={folder => { void openWorkspaceFolder(folder); }} onChooseFolder={() => { void chooseWorkspaceFolder(); }} />;
  }

  function openWorkspaceMenu() {
    // The filter takes the header's place; closing it here leaves focus with the menu.
    setQuery("");
    setTreeFilterOpen(false);
    setWorkspaceMenuRequest(Date.now());
  }

  /** Keeps an original for reading, out of conversion counts and batches, or brings it back. */
  async function setOriginalConversionNeeded(path: string, needed: boolean) {
    setWorkspace(await window.chalkLee.setOriginalConversionNeeded(path, needed));
  }

  /** Only a refresh the teacher asked for says so; the catch-up after a file operation keeps that operation's message. */
  async function refreshWorkspace({ announce = false } = {}) {
    if (!workspace) return;
    try {
      const snapshot = await window.chalkLee.refreshWorkspace();
      setWorkspace(snapshot);
      if (announce) notify("目录已刷新");
    } catch (error) {
      setWorkspaceError(errorMessage(error));
    }
  }

  const startTreeCreation = useCallback((kind: WorkspaceCreationKind, targetPath?: string) => {
    if (!workspace || creatingEntryRef.current || fileMutationRef.current || treeRename) return;
    setSidebarOpen(true);
    if (inspectorNarrow) setInspectorOpen(false);
    setQuery("");
    setTreeRevealRequest(null);
    if (treeCreation) {
      setTreeCreation({ ...treeCreation });
      return;
    }
    const directory = workspaceCreationDirectory(workspace.root, targetPath ?? treeSelectedPath ?? activeTab?.file.path ?? null);
    setExpanded(current => new Set([...current, ...(findWorkspaceDirectoryTrail(workspace.root, directory.path) ?? [])]));
    setTreeCreation({ id: Date.now(), kind, directoryPath: directory.path, initialName: defaultWorkspaceEntryName(directory, kind) });
  }, [workspace, treeSelectedPath, activeTab?.file.path, treeCreation, treeRename, inspectorNarrow]);

  function startTreeRename(node: WorkspaceNode) {
    if (!workspace || treeCreation || treeRename || fileMutationRef.current || creatingEntryRef.current) return;
    setSidebarOpen(true);
    if (inspectorNarrow) setInspectorOpen(false);
    setQuery("");
    setTreeRevealRequest(null);
    setTreeSelectedPath(node.path);
    const ancestors = (findWorkspaceDirectoryTrail(workspace.root, node.path) ?? []).filter(path => path !== node.path);
    setExpanded(current => new Set([...current, ...ancestors]));
    setTreeRename({ id: Date.now(), node });
  }

  /** `message` returning null leaves the notice to the caller, e.g. for one entry of several. */
  async function mutateTreeEntry<T extends WorkspaceFileMutation>(sourcePath: string, saveChanges: boolean, operation: () => Promise<T>, message?: (result: T) => string | null): Promise<T | undefined> {
    const workspace = workspaceSnapshotRef.current;
    if (!workspace || fileMutationRef.current || creatingEntryRef.current) throw new Error("请等待当前文件操作完成。");
    const rootPath = workspace.root.path;
    fileMutationRef.current = true;
    setFileMutationBusy(true);
    invalidateWorkspaceRefreshRef.current();
    let release = () => {};
    try {
      if (tabsRef.current.some(tab => workspacePathContains(sourcePath, tab.file.path) && tab.loading)) throw new Error("文档正在打开，请稍后重试。");
      release = await prepareWorkspaceEditors(sourcePath, saveChanges);
      // A Markdown hidden behind a ChalkLee goes along with it: saved first, so one with edits not yet saved stays behind.
      for (const note of /\.chalklee$/i.test(sourcePath) ? workspaceOriginalsOf(workspaceEntries(workspace.root).files, sourcePath).filter(file => isMarkdownKind(file.extension)) : []) {
        const releaseDocument = release, releaseNote = await prepareWorkspaceEditors(note.path, true);
        release = () => { releaseNote(); releaseDocument(); };
      }
      const result = await operation();
      if (workspaceRootRef.current !== rootPath) return;
      const nextSnapshot = workspaceMutationSnapshot(workspace, result);
      const moving = result.kind === "move" || result.kind === "rename";
      // Originals that went along with a moved ChalkLee keep their open previews and recent entries too.
      const moves = moving ? [{ sourcePath: result.sourcePath, targetPath: result.targetPath! }, ...(result.attached ?? [])] : [];
      const nextTabs = tabsRef.current.flatMap(tab => {
        const original = result.attached?.find(move => move.sourcePath === tab.file.path);
        if (original) return [{ ...tab, file: relocateWorkspaceFile(tab.file, original.sourcePath, original.targetPath, moves), missing: false }];
        if (!workspacePathContains(result.sourcePath, tab.file.path) || result.kind === "copy") return [tab];
        if (result.kind === "trash") return [];
        return [{ ...tab, file: relocateWorkspaceFile(tab.file, result.sourcePath, result.targetPath!, result.attached), missing: false }];
      });
      const currentActive = activeTabIdRef.current;
      const nextActive = currentActive && moving ? relocateAcross(currentActive, moves) : currentActive;
      const active = currentActive === BLANK_TAB_ID ? null : nextTabs.find(tab => tab.file.fileId === nextActive) ?? nextTabs[Math.min(Math.max(0, tabsRef.current.findIndex(tab => tab.file.fileId === currentActive)), nextTabs.length - 1)];
      // Keep editors mounted, then resume saves only after their new paths are committed.
      flushSync(() => {
        setWorkspace(nextSnapshot);
        setTabs(nextTabs);
        if (currentActive !== BLANK_TAB_ID) setActiveTabId(active?.file.fileId ?? null);
        setFileClipboard(result.clipboard);
        setTreeRename(null);
        setExpanded(current => new Set([...current].filter(value => result.kind !== "trash" || !workspacePathContains(result.sourcePath, value)).map(value =>
          moving ? relocateWorkspacePath(value, result.sourcePath, result.targetPath!) : value)));
        setRecentDocuments(current => current.filter(item => result.kind !== "trash" || !workspacePathContains(result.sourcePath, item.path)).map(item =>
          moving ? { ...item, path: relocateAcross(item.path, moves) } : item));
        if (result.targetPath) {
          setQuery("");
          setTreeSelectedPath(result.targetPath);
          setExpanded(current => new Set([...current, ...(findWorkspaceDirectoryTrail(nextSnapshot.root, result.targetPath!) ?? [])]));
          setTreeRevealRequest(current => ({ id: (current?.id ?? 0) + 1, path: result.targetPath! }));
        } else setTreeSelectedPath(nextSnapshot.root.path);
      });
      if (active && !active.content && !active.loading) void readTab(active.file);
      if (!active) { setPreviewState(DEFAULT_PREVIEW_STATE); setViewerController(null); setOutline([]); }
      // Handling a file moves on from the last organisation (an organisation's own moves come before its notice); its undo stays on its card.
      // An import's own offer to convert is set by its message, after this.
      setOrganizeNotice(null); setImportedEntries(null);
      const keptNames = result.kept?.map(item => `《${item.split(/[\\/]/).pop()}》`).join("、");
      const text = message ? message(result) : result.kind === "trash" ? (window.chalkLee.platform === "darwin" ? "已移到废纸篓，可在 Finder 中恢复" : "已移到回收站")
        : result.kind === "copy" ? "副本已创建" : result.kind === "rename" ? "已重命名" : keptNames ? `已移动；原稿${keptNames}没能一起移动，仍在原文件夹` : "已移动";
      if (text !== null) notify(text);
      if (!result.snapshot) void refreshWorkspace();
      return result;
    } finally {
      release();
      fileMutationRef.current = false;
      setFileMutationBusy(false);
    }
  }

  /**
   * Several selected entries, moved or trashed one after another by the same rules as one, with one notice at the end.
   * Stops at the first that fails; an original that already went along with its ChalkLee is not handled again.
   */
  async function mutateTreeEntries(nodes: WorkspaceNode[], kind: "move" | "trash", operation: (path: string) => Promise<WorkspaceFileMutation>) {
    const handled = new Set<string>();
    const kept: string[] = [];
    let count = 0;
    const trash = window.chalkLee.platform === "darwin" ? "废纸篓" : "回收站";
    const summary = () => {
      const keptNames = kept.map(item => `《${item.split(/[\\/]/).pop()}》`).join("、");
      return kind === "trash" ? `已将 ${count} 项移到${trash}${window.chalkLee.platform === "darwin" ? "，可在 Finder 中恢复" : ""}`
        : `已移动 ${count} 项${keptNames ? `；原稿${keptNames}没能一起移动，仍在原文件夹` : ""}`;
    };
    const rootPath = workspaceSnapshotRef.current?.root.path;
    for (const node of nodes) {
      if (handled.has(node.path)) continue;
      try {
        const result = await mutateTreeEntry(node.path, kind === "trash", () => operation(node.path), () => null);
        if (!result || workspaceRootRef.current !== rootPath) return;
        count++;
        for (const move of result.attached ?? []) handled.add(move.sourcePath);
        kept.push(...(result.kept ?? []));
      } catch (error) {
        const reason = `《${node.name}》未能${kind === "trash" ? `移到${trash}` : "移动"}：${errorMessage(error)}`;
        notify(count ? `${summary()}；${reason}` : reason);
        return;
      }
    }
    notify(summary());
  }

  /**
   * A merge or split writes new files beside its source and changes nothing else; every open document is saved
   * first so the files read are what the teacher sees. The first new file is opened.
   */
  async function combineTreeEntries(kind: "merge" | "split", operation: () => Promise<WorkspaceCombineResult>) {
    const rootPath = workspaceSnapshotRef.current?.root.path;
    if (!rootPath) throw new Error("请先打开工作区。");
    const name = (file: string) => `《${file.split(/[\\/]/).pop()}》`;
    const result = await mutateTreeEntry(rootPath, true, operation, done => kind === "merge" ? `已合并为${name(done.created[0])}，原文件保留`
      : done.created.length === 1 ? `已另存为${name(done.created[0])}，原文件保留` : `已拆成 ${done.created.length} 份，原文件保留`);
    const first = result?.created[0];
    const file = first && result.snapshot ? workspaceEntries(result.snapshot.root).byPath.get(first) : undefined;
    if (file) openFile(file);
    return result;
  }

  async function copyTreeEntry(node: WorkspaceNode, operation: "copy" | "cut") {
    if (fileMutationRef.current) return;
    setFileClipboard(await window.chalkLee.setWorkspaceFileClipboard(node.path, operation));
    notify(operation === "cut" ? "已剪切，请在目标文件夹中粘贴；Esc 可取消" : "已复制，可在目标文件夹中粘贴");
  }

  /** Files dropped from Finder: copied in, sources kept; anything inside the workspace is saved first. */
  async function importTreeEntries(paths: string[], directoryPath: string) {
    const rootPath = workspace?.root.path;
    const inside = rootPath ? paths.some(item => workspacePathContains(rootPath, item)) : false;
    await mutateTreeEntry(inside ? rootPath! : paths[0], inside, () => window.chalkLee.importWorkspaceEntries(paths, directoryPath), result => {
      if (rootPath) setImportedEntries({ root: rootPath, paths: result.imported });
      return `已导入 ${result.imported.length} 项${result.skipped.length ? `；${result.skipped.slice(0, 3).join("、")}${result.skipped.length > 3 ? ` 等 ${result.skipped.length} 项` : ""}未导入，只导入 PDF、Word、Markdown、HTML 和 ChalkLee 文档` : ""}`;
    });
  }

  async function pasteTreeEntry(directoryPath: string) {
    const clipboard = await window.chalkLee.getWorkspaceFileClipboard();
    if (!clipboard) return;
    await mutateTreeEntry(clipboard.path, clipboard.operation === "copy", () => window.chalkLee.pasteWorkspaceEntry(directoryPath));
  }

  async function createTreeEntry(name: string) {
    if (!workspace || !treeCreation || creatingEntryRef.current) return;
    const creation = treeCreation;
    const rootPath = workspace.root.path;
    creatingEntryRef.current = true;
    setCreatingEntry(true);
    try {
      let entry: WorkspaceNode;
      if (creation.kind === "chalklee") {
        const document = createEmptyChalkLeeDocument(name.replace(/\.chalklee$/i, ""));
        const bytes = await createChalkLeeArchive(document);
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        entry = await window.chalkLee.createChalkLee(creation.directoryPath, name, buffer);
      } else {
        entry = await window.chalkLee.createDirectory(creation.directoryPath, name);
      }
      if (workspaceRootRef.current !== rootPath) return;
      setWorkspace(current => current?.root.path === rootPath ? addWorkspaceEntry(current, creation.directoryPath, entry) : current);
      setTreeCreation(null);
      setOrganizeNotice(null); setImportedEntries(null);
      setTreeSelectedPath(entry.path);
      setExpanded(current => new Set([...current, creation.directoryPath, ...(entry.kind === "directory" ? [entry.path] : [])]));
      // A new ChalkLee opens ready for typing, so the tree only scrolls to it.
      setTreeRevealRequest(current => ({ id: (current?.id ?? 0) + 1, path: entry.path, focus: entry.kind !== "file" }));
      if (entry.kind === "file") void openFileInCurrentTab(entry);
    } finally {
      creatingEntryRef.current = false;
      setCreatingEntry(false);
    }
  }

  useEffect(() => {
    setTreeCreation(null);
    setTreeRename(null);
    setTreeSelectedPath(null);
    void window.chalkLee.getWorkspaceFileClipboard().then(setFileClipboard).catch(error => notify(errorMessage(error)));
  }, [workspace?.root.path]);

  /** Opens ChalkLee AI settings to set up a model; once one can convert, settings close and `after` carries on. */
  function setUpModel(after: (displayName?: string) => void, conversion = true) {
    setSettingsConversionGuide(conversion);
    setSettingsAfterSetup({ run: after });
    setSettingsPage("ai");
  }

  function closeSettings() {
    setSettingsPage(null); setSettingsAiSection(undefined); setSettingsConversionGuide(false); setSettingsAfterSetup(null);
    setAiSettingsRevision(value => value + 1);
    // Back from setting up OCR for a long scan: its pages are asked again, now to be read by OCR.
    const back = ocrReturnRef.current;
    ocrReturnRef.current = undefined;
    if (back) void window.chalkLee.getOcrSettings().then(({ choice }) => { if (choice !== OCR_NONE) setPartAskedFor(back); }).catch(() => undefined);
  }

  /** More of a long PDF for the document it is being converted into, or its last part again. */
  async function convertPart(task: ConversionTask, part: ConversionPartRequest) {
    await startConversion({ sourcePath: task.source.path, part, priority: true, ...(task.result ? { into: task.result.file.path } : {}) });
  }

  async function startConversion(request: StartConversionRequest) {
    // Converting by rules asks no model.
    if (request.method !== "rules") {
      const settings = await window.chalkLee.getAiSettings();
      if (!settings.ready) { setUpModel(() => void startConversion(request).catch(error => notify(errorMessage(error)))); return; }
    }
    await window.chalkLee.startConversion(withAnswerFile(request));
  }

  /**
   * A paper started by itself takes its answer file beside it along, and an answer file goes after its paper. The rules
   * convert the original they are given, alone.
   */
  function withAnswerFile(request: StartConversionRequest): StartConversionRequest {
    const file = workspaceIndex.byPath.get(request.sourcePath);
    if (!file || request.method === "rules" || request.joined || request.part !== undefined || request.batch || request.retryOf) return request;
    const item = conversionItemFor(file, workspaceIndex.files, convertingPaths(conversionTasks));
    if (!item.joined) return request;
    const moved = item.file.path !== file.path;
    return { ...request, sourcePath: item.file.path, joined: [item.joined.path], ...(moved ? { expectedModifiedAt: item.file.modifiedAt } : {}),
      ...(item.into && !request.into ? { into: item.into } : {}), ...(moved && item.into ? { fromJoined: true } : {}) };
  }

  /** A note converts what is on disk, so its edits are saved first; any time it was saved at is the one converted. */
  async function startSavedConversion(request: StartConversionRequest) {
    if (!isMarkdownKind(request.sourcePath.split(".").pop()?.toLowerCase() ?? "")) return startConversion(request);
    const release = await prepareWorkspaceEditors(request.sourcePath, true);
    release();
    await startConversion({ ...request, expectedModifiedAt: undefined });
  }

  /**
   * A note never converted nor kept as a note opens with the offer to convert in place of its toolbar, as an original
   * does; "不需要转换" brings the toolbar. One converted as it is now is an original, read only with the way to its
   * ChalkLee. A skill is a way of working, not a paper to convert.
   */
  function markdownOffersConversion(tab: OpenTab): boolean {
    if (!workspace || documentOnly || !isMarkdownKind(tab.file.extension) || tab.file.skill) return false;
    const file = workspaceIndex.byPath.get(tab.file.path);
    if (markdownConverted(tab)) return true;
    if (!file || file.noConversion || file.markdownConversions?.length) return false;
    const task = conversionForFile(conversionTasks, tab.file.path);
    if (!(task?.result && (task.status === "completed" || task.status === "drafted"))) return true;
    // Converted just now, before the scan names the result. One deleted or moved since offers to convert again, as an
    // original's banner does.
    const result = workspaceIndex.byPath.get(task.result.file.path);
    return !(workspace.scannedAt < (task.finishedAt ?? 0) || (result && !result.unreadable));
  }

  /** A Markdown hidden behind the ChalkLee converted from it as it is now: the teacher edits that ChalkLee, not this. */
  function markdownConverted(tab: OpenTab): boolean {
    // Edits not yet saved keep it editable, to be saved: it is then no longer what was converted.
    return !documentOnly && isMarkdownKind(tab.file.extension) && !tab.dirty && !!workspaceIndex.byPath.get(tab.file.path)?.convertedTo?.length;
  }

  /**
   * The original's own tab, which its finished ChalkLee takes over; one with unsaved edits keeps its place, and so does a
   * Markdown edited while it was being converted.
   */
  function originalTabOf(task: ConversionTask) {
    const note = isMarkdownKind(task.source.path.split(".").pop()?.toLowerCase() ?? "");
    return tabsRef.current.find(tab => (tab.file.path === task.source.path || tab.file.path === task.snapshot.path) && !tab.dirty
      && (!note || (tab.loadedModifiedAt ?? tab.file.modifiedAt) === task.source.modifiedAt));
  }

  /** A Markdown's way to a printable ChalkLee, from its own toolbar: convert, follow it, then open the result. */
  /** The ChalkLee a Markdown note in the tree was converted to, for its properties. */
  function markdownResultsOf(path: string | undefined) {
    const file = path ? workspaceIndex.byPath.get(path) : undefined;
    return file?.markdownConversions?.flatMap(entry => {
      const result = workspaceIndex.byPath.get(entry.path);
      return result ? [{ file: result, edited: !!entry.edited }] : [];
    });
  }

  function markdownConversionOf(tab: OpenTab): MarkdownConversion | undefined {
    if (!workspace || documentOnly) return undefined;
    const file = workspaceIndex.byPath.get(tab.file.path);
    const task = conversionForFile(conversionTasks, tab.file.path), converting = !!task && conversionIsActive(task);
    // The scan names what the note as it is now was converted to; until it catches up, a conversion just finished does.
    const done = !converting && task?.result && (task.status === "completed" || task.status === "drafted") && file && task.source.modifiedAt === file.modifiedAt;
    const linked = file?.markdownConversions?.find(entry => !entry.edited)?.path ?? (done ? task.result!.file.path : null);
    const result = linked ? workspaceIndex.byPath.get(linked) : undefined;
    return {
      state: converting ? "converting" : result ? "converted" : "idle",
      convert: modifiedAt => void startConversion({ sourcePath: tab.file.path, expectedModifiedAt: modifiedAt ?? file?.modifiedAt ?? undefined, priority: true }).catch(error => notify(errorMessage(error))),
      openResult: () => { if (result) openFile(result); else notify("找不到转换后的文档，请刷新目录后重试"); }
    };
  }

  /**
   * A finished result takes over its original's tab, in front or, while the teacher works on another document,
   * without switching to it: the directory shows the ChalkLee in place of the original too. `background` without
   * that tab opens nothing.
   */
  async function openConversionTask(task: ConversionTask, target: "source" | "result", background = false) {
    if (fileMutationRef.current) { notify("请等待当前文件操作完成"); return; }
    try {
      if (workspace?.root.path !== task.workspaceRoot && tabs.some(tab => tab.dirty)) {
        notify("请先保存当前工作区的修改，再打开其他工作区的转换文档");
        return;
      }
      const { snapshot, file } = await window.chalkLee.openConversionTask(task.id, target);
      const openingResult = target === "result" && file.path === task.result?.file.path;
      const original = openingResult && workspace?.root.path === snapshot.root.path && !tabsRef.current.some(tab => tab.file.fileId === file.fileId) ? originalTabOf(task) : undefined;
      if (original) {
        setWorkspace(snapshot);
        const front = !background || activeTabIdRef.current === original.file.fileId;
        const replacement = createTab(file);
        setTabs(current => current.map(tab => tab.viewId === original.viewId ? replacement : tab));
        if (front) {
          setTreeSelectedPath(file.path);
          rememberRecentFiles([file]);
          setExpanded(current => new Set([...current, snapshot.root.path, ...(findWorkspaceDirectoryTrail(snapshot.root, file.path) ?? [])]));
          setActiveTabId(file.fileId);
        }
        void readTab(file);
        return;
      }
      if (background && workspace?.root.path === snapshot.root.path) { setWorkspace(snapshot); return; }
      if (workspace?.root.path !== snapshot.root.path) { setTabs([]); setActiveTabId(null); setBlankTabOpen(false); }
      setWorkspace(snapshot);
      setExpanded(current => new Set([...current, snapshot.root.path, ...(findWorkspaceDirectoryTrail(snapshot.root, file.path) ?? [])]));
      openFile(file);
    } catch (error) { notify(errorMessage(error)); }
  }

  async function resumeConversion(id: string) {
    const settings = await window.chalkLee.getAiSettings();
    if (!settings.ready) { setUpModel(() => void resumeConversion(id).catch(error => notify(errorMessage(error)))); return; }
    await window.chalkLee.resumeConversion(id);
  }

  /**
   * A conversion that did not finish, taken back: the unfinished document it left goes to the trash first, the way the file
   * tree trashes one, then the conversion is forgotten and its original shows as never converted. ChalkLee AI and external
   * agents delete one through here too. Null when the workspace changed before the document was trashed.
   */
  async function deleteConversion(id: string): Promise<{ trashed: string | null } | null> {
    const leftover = await window.chalkLee.unfinishedConversionDocument(id);
    if (leftover) {
      const trash = window.chalkLee.platform === "darwin" ? "废纸篓，可在 Finder 中恢复" : "回收站";
      const trashed = await mutateTreeEntry(leftover, true, () => window.chalkLee.trashWorkspaceEntry(leftover), () => `未完成的《${leftover.split(/[\\/]/).pop()}》已移到${trash}`);
      if (!trashed) return null;
    }
    await window.chalkLee.deleteConversion(id);
    return { trashed: leftover };
  }

  async function proofreadConversion(id: string) {
    const settings = await window.chalkLee.getAiSettings();
    if (!settings.ready) { setUpModel(() => void proofreadConversion(id).catch(error => notify(errorMessage(error)))); return; }
    await window.chalkLee.proofreadConversion(id);
  }

  async function skipProofread(id: string) {
    await window.chalkLee.skipProofread(id);
  }

  useEffect(() => {
    if (sourcePageRequest && !activeTab?.loading && activeTab?.content && activeTabId === sourcePageRequest.fileId && viewerOwnerId === sourcePageRequest.fileId && viewerController && previewState.pageCount > 0) {
      const found = !!sourcePageRequest.text && !!viewerController.goToText?.(sourcePageRequest.text);
      if (!found && sourcePageRequest.page) viewerController.goToPage(sourcePageRequest.page);
      setSourcePageRequest(null);
    }
  }, [sourcePageRequest, activeTab?.loading, activeTab?.content, activeTabId, viewerOwnerId, viewerController, previewState.pageCount]);

  const handleBesideRuntime = useCallback((runtime: ActivePreviewRuntime) => setBesideRuntime(runtime), []);
  // Each place asked for turns the original to it once its pages are laid out.
  useEffect(() => {
    const request = sourceBeside?.place, controller = besideRuntime?.controller;
    if (!request || request.seq === besideShownRequestRef.current || !controller || besideRuntime.fileId !== sourceBeside.tab.file.fileId || !besideRuntime.state.pageCount) return;
    besideShownRequestRef.current = request.seq;
    const found = !!request.text && !!controller.goToText?.(request.text);
    if (!found && request.page) {
      if (request.box && controller.showSourceRegion) controller.showSourceRegion({ page: request.page, box: request.box });
      else controller.goToPage(request.page);
    }
    // Opening the original narrows the document and lays it out again, which stops a jump made before; it is made now.
    const reveal = request.reveal;
    if (reveal) requestAnimationFrame(() => viewerControllerRef.current?.revealConversionPlace?.(reveal));
  }, [sourceBeside, besideRuntime]);
  // It belongs to the document it was opened from, and restores hidden sidebars when that document is left.
  useEffect(() => {
    if (sourceBeside && !besideShown) closeSourceBeside();
  }, [besideShown]);
  // Trying rules belongs to its original: leaving it, or choosing another pane, ends it.
  useEffect(() => {
    if (!rulesFor) return;
    if (rightPanel !== "rules") setRulesFor(undefined);
    else if (place !== "documents" || activeTab?.file.path !== rulesFor.path) closeRulesPanel();
  }, [rulesFor, rightPanel, place, activeTab?.file.path]);
  // A click on the PDF original finds its line in the rules panel.
  useEffect(() => {
    const controller = rulesShown && viewerOwnerId === activeTab?.file.fileId ? viewerController : null;
    if (!controller?.setSourcePointListener) return;
    controller.setSourcePointListener(point => setRulesPoint({ ...point, seq: ++rulesPointSeq.current }));
    return () => controller.setSourcePointListener?.(null);
  }, [rulesShown, viewerController, viewerOwnerId, activeTab?.file.fileId]);
  // While comparing, opening a sidebar on demand keeps it open: both stay where all four panes fit, otherwise the
  // opposite sidebar makes way; only when even one sidebar crowds the pair does the original close.
  useEffect(() => {
    if (!besideShown || resizingSidebar) {
      prevBesideSidebarsRef.current = { left: sidebarVisible, right: inspectorVisible };
      return;
    }
    const prev = prevBesideSidebarsRef.current;
    prevBesideSidebarsRef.current = { left: sidebarVisible, right: inspectorVisible };
    const rightOpened = inspectorVisible && !prev.right;
    const leftOpened = sidebarVisible && !prev.left;
    if (!rightOpened && !leftOpened) return;
    const openedSide: SidebarSide = rightOpened ? "right" : "left";
    // The teacher took over this sidebar during comparison, so closing comparison keeps their choice.
    setSourceBeside(current => current ? {
      ...current,
      restoreLeft: leftOpened ? false : current.restoreLeft,
      restoreRight: rightOpened ? null : current.restoreRight
    } : current);
    const width = productBodyRef.current?.clientWidth ?? bodyWidth;
    const action = planSourceBesideSidebar({
      bodyWidth: width,
      openedSide,
      leftVisible: sidebarVisible,
      rightVisible: inspectorVisible,
      leftWidth: sidebarWidths.left,
      rightWidth
    });
    if (action === "collapse-other") {
      if (openedSide === "right") setSidebarOpen(false);
      else hideRightPane();
    } else if (action === "close-beside") {
      closeSourceBeside(false);
    }
  }, [besideShown, sidebarVisible, inspectorVisible, resizingSidebar, bodyWidth, sidebarWidths.left, rightWidth]);

  /**
   * Opens the original beside the document, at a page or the passage printed there; a tab where there is no room for both.
   * `reveal` is the place to show in the document too, as the banner's places are; the properties' 原稿 row has none.
   */
  const openSourceBesideRef = useRef(openSourceBeside);
  openSourceBesideRef.current = openSourceBeside;
  function openSourceBeside(owner: OpenTab, file: WorkspaceFileNode, place: { page?: number; sourceText?: string; box?: SourceBox }, reveal?: ImportFollowUpItem) {
    const { page, sourceText: text, box } = place, request = { page, text, ...(box ? { box } : {}), seq: ++besideRequestRef.current };
    // Already open beside this document: only turn it to the place.
    if (besideShown && sourceBeside.ownerId === owner.file.fileId && sourceBeside.tab.file.fileId === file.fileId) {
      setSourceBeside({ ...sourceBeside, place: request });
      return;
    }
    // Without room for both, the original opens in its own tab.
    if (!fitsBeside(file)) {
      openFile(file);
      if (page || text) setSourcePageRequest({ fileId: file.fileId, page, text });
      return;
    }
    const tab: OpenTab = { ...createTab(file), loading: true };
    const switchingOriginal = besideShown && sourceBeside.ownerId === owner.file.fileId;
    setSourceCaptureActive(false);
    setSourceBeside({
      ownerId: owner.file.fileId, tab, place: { ...request, ...(reveal ? { reveal } : {}) },
      restoreLeft: switchingOriginal ? sourceBeside.restoreLeft : sidebarVisible,
      restoreRight: switchingOriginal ? sourceBeside.restoreRight : (inspectorVisible ? { explicit: inspectorExplicitOpen } : null)
    });
    setBesideRuntime(null);
    if (!switchingOriginal) {
      // Give the document and its original the full window first; either sidebar can be opened on demand.
      prevBesideSidebarsRef.current = { left: false, right: false };
      if (sidebarVisible) setSidebarOpen(false);
      if (inspectorVisible) hideRightPane();
    }
    void loadSourceBeside(tab);
  }

  /** Whether an original, or a Markdown converted, can open beside the document once both sidebars step aside. */
  function fitsBeside(file: WorkspaceFileNode) {
    return !documentOnly && isConvertibleKind(file.extension) && canFitSourceBeside(productBodyRef.current?.clientWidth ?? bodyWidth);
  }

  async function loadSourceBeside(tab: OpenTab) {
    const update = (change: Partial<OpenTab>) => setSourceBeside(current => current?.tab.viewId === tab.viewId ? { ...current, tab: { ...current.tab, ...change } } : current);
    update({ loading: true, error: null });
    try {
      const [{ data, size, modifiedAt }] = await Promise.all([window.chalkLee.readDocument(tab.file.path), prepareDocumentViewer(tab.file.extension, true)]);
      update({ file: { ...tab.file, size, modifiedAt }, content: { value: { bytes: data } }, loadedModifiedAt: modifiedAt, loading: false, error: null, loadRevision: tab.loadRevision + 1 });
    } catch (error) {
      update({ loading: false, error: errorMessage(error) });
    }
  }

  const activeSourceOriginal = useMemo(() => {
    if (documentOnly || !activeTab || activeTab.file.extension !== "chalklee" || activeTab.loading || activeTab.stale || activeTab.missing) return null;
    // A Markdown it was made from is its original too, still found after it is edited.
    const kept = importHistory?.history?.source ?? importHistory?.history?.editedSource;
    if (!kept || !isConvertibleKind(kept.extension)) return null;
    return workspaceOriginalOf(workspaceIndex.files, activeTab.file.path, kept.name) ?? workspaceIndex.byPath.get(kept.path) ?? kept;
  }, [activeTab, documentOnly, importHistory, workspaceIndex]);
  /** The document's originals by their id in it: the paper, and the answer files converted with it. */
  const activeSourceOriginals = useMemo(() => {
    const originals = new Map<string, WorkspaceFileNode>();
    if (!activeSourceOriginal || !activeTab) return originals;
    originals.set("original", activeSourceOriginal);
    importHistory?.history?.joined?.forEach((kept, index) => {
      if (kept && isConvertibleKind(kept.extension)) originals.set(`joined_${index + 1}`, workspaceOriginalOf(workspaceIndex.files, activeTab.file.path, kept.name) ?? workspaceIndex.byPath.get(kept.path) ?? kept);
    });
    return originals;
  }, [activeSourceOriginal, activeTab, importHistory, workspaceIndex]);
  const activeSourceOriginalOptions = useMemo(() => {
    if (activeSourceOriginals.size < 2) return null;
    const files = new Map<string, WorkspaceFileNode>();
    const options = [...activeSourceOriginals.entries()].map(([id, file]) => {
      files.set(file.fileId, file);
      return { value: file.fileId, label: file.name, title: file.name, meta: id === "original" ? "原卷" : "答案" };
    });
    return { options, files };
  }, [activeSourceOriginals]);
  const splitAvailableWidth = besideShown
    ? Math.max(0, bodyWidth - FIXED_LAYOUT_WIDTH - SOURCE_BESIDE_GUTTER - (sidebarVisible ? sidebarWidths.left : 0) - (inspectorVisible ? rightWidth : 0))
    : 0;
  const activeSplitRatio = besideShown ? clampSourceSplitRatio(sourceSplitRatio, splitAvailableWidth) : SOURCE_SPLIT_DEFAULT;
  useLayoutEffect(() => {
    if (resizingSourceSplit || !besideShown) return;
    if (documentFrameRef.current) documentFrameRef.current.style.flexGrow = String(activeSplitRatio);
    if (sourceFrameRef.current) sourceFrameRef.current.style.flexGrow = String(1 - activeSplitRatio);
  }, [resizingSourceSplit, besideShown, activeSplitRatio]);
  const originalOf = (sourceId?: string) => (sourceId ? activeSourceOriginals.get(sourceId) : undefined) ?? activeSourceOriginal;
  // A PDF original beside its document goes where the teacher goes: to the block the caret moves into, and the document to
  // the block printed where the teacher clicks the original. Scrolling either one scrolls the other, level by the blocks
  // the conversion knows the place of; answers gathered at the original's back do not pull it there and back.
  const besidePdf = besideShown && sourceBeside.tab.file.extension === "pdf" && besideRuntime?.fileId === sourceBeside.tab.file.fileId ? besideRuntime.controller : null;
  useEffect(() => {
    const original = besidePdf;
    const document = viewerController;
    if (!original?.showSourceRegion || !document?.setSourcePlaceListener) return;
    // A paper converted with its answer file has two originals: a place on the other one opens that one beside instead.
    const shownId = [...activeSourceOriginals].find(([, file]) => file.fileId === sourceBeside?.tab.file.fileId)?.[0];
    // Picking out a screenshot holds both still, so the place being picked stays under the box.
    const documentPane = document.scrollElement?.(), originalPane = original.scrollElement?.();
    // Turned off, neither side moves the other: not by scrolling, the caret or a click.
    if (!sourceScrollLinked) return;
    const scrolling = !sourceCaptureActive && shownId && documentPane && originalPane && document.sourceScrollBlocks && original.sourceRegionSpan
      ? attachSourceScrollSync({ doc: documentPane, source: originalPane, points: () => document.sourceScrollBlocks!(shownId).flatMap(block => {
        const span = original.sourceRegionSpan!(block);
        return span ? [{ doc: block.y, source: span.top, page: block.page, boxed: !!block.box, answer: block.answer }] : [];
      }) })
      : null;
    // Framing questions on the original shows every question at once; the caret's place gives way meanwhile.
    if (!sourceCaptureActive) document.setSourcePlaceListener(place => {
      const file = activeSourceOriginals.get(place.sourceId);
      if (file && shownId && place.sourceId !== shownId && activeTab) openSourceBesideRef.current(activeTab, file, { page: place.page, box: place.box });
      else {
        const focus = sourceFocus(place), span = focus.box ? original.sourceRegionSpan!(focus) : undefined;
        if (span) scrolling?.level(span);
        original.showSourceRegion!({ page: place.page, box: place.box, region: place.region });
      }
    });
    // Picking out a screenshot is no going to a place.
    if (!sourceCaptureActive) original.setSourcePointListener?.(point => {
      const place = document.revealSourcePoint?.(point, shownId);
      if (place) original.showSourceRegion!({ page: place.page, box: place.box, region: place.region });
    });
    return () => { document.setSourcePlaceListener?.(null); original.setSourcePointListener?.(null); scrolling?.dispose(); };
  }, [besidePdf, sourceBeside?.tab.file.fileId, viewerController, sourceCaptureActive, activeSourceOriginals, activeTab, sourceScrollLinked]);
  // A Word or Markdown original keeps no places of its blocks: they are found in it by their words, then go and scroll as for a PDF.
  const besideWord = besideShown && (sourceBeside.tab.file.extension === "docx" || sourceBeside.tab.file.extension === "doc" || isMarkdownKind(sourceBeside.tab.file.extension)) && besideRuntime?.fileId === sourceBeside.tab.file.fileId ? besideRuntime.controller : null;
  /** What of the document a box drawn on the Word original beside it covers, by where its blocks of words are found printed. */
  const wordFrameAreaRef = useRef<((rect: SourceCaptureRect) => WordFrameBox | null) | null>(null);
  const wordFrameArea = useCallback((rect: SourceCaptureRect) => wordFrameAreaRef.current?.(rect) ?? null, []);
  useEffect(() => {
    const original = besideWord, document = viewerController;
    if (!original?.wordSourceBlocks || !original.wordBlockSpan || !original.showWordBlock || !document?.documentTextBlocks || !document.nodeTops || !document.setSourceNodesListener) return;
    let linked: { doc: readonly DocumentTextBlock[]; source: readonly WordSourceBlock[]; links: WordSourceLink[]; answers: Set<string> } | undefined;
    const current = () => {
      const doc = document.documentTextBlocks!(), source = original.wordSourceBlocks!();
      if (linked?.doc !== doc || linked.source !== source) linked = { doc, source, links: linkWordSource(doc, source), answers: new Set(doc.filter(block => block.answer).map(block => block.nodeId)) };
      return linked;
    };
    let placed: { links: WordSourceLink[]; places: ReturnType<typeof wordPlacesOf> } | undefined;
    wordFrameAreaRef.current = rect => {
      const pane = original.scrollElement?.();
      if (!pane) return null;
      const { doc, source, links } = current();
      if (placed?.links !== links) placed = { links, places: wordPlacesOf(doc, source, links) };
      // Down the scrolling original, where the block's words start: in the box when they start in it.
      const origin = pane.getBoundingClientRect().top - pane.scrollTop, top = rect.top - origin, bottom = rect.top + rect.height - origin;
      const blocks: string[] = [];
      let after: string | undefined, above = -Infinity, known = false;
      for (const block of doc) {
        const place = placed.places.get(block.nodeId), span = place && original.wordBlockSpan!(place);
        if (!span) continue;
        known = true;
        if (span.top >= top - 2 && span.top < bottom - 4) blocks.push(block.nodeId);
        else if (span.top < top && span.top > above) { above = span.top; after = block.nodeId; }
      }
      return known ? { blocks, after: after ?? null } : { blocks };
    };
    if (!sourceScrollLinked) return () => { wordFrameAreaRef.current = null; };
    const documentPane = document.scrollElement?.(), originalPane = original.scrollElement?.();
    const scrolling = !sourceCaptureActive && documentPane && originalPane ? attachSourceScrollSync({ doc: documentPane, source: originalPane, points: () => {
      const { links, answers } = current(), tops = document.nodeTops!(links.map(link => link.nodeId));
      return links.flatMap((link, index) => {
        const span = tops[index] === undefined ? undefined : original.wordBlockSpan!(link);
        return span ? [{ doc: tops[index]!, source: span.top, page: 0, boxed: true, answer: answers.has(link.nodeId) }] : [];
      });
    } }) : null;
    document.setSourceNodesListener(ids => {
      const { doc, source, links } = current(), place = wordPlaceOf(doc, source, links, ids);
      if (!place) return;
      const span = original.wordBlockSpan!(place);
      if (span) scrolling?.level(span);
      original.showWordBlock!(place);
    });
    // Picking out a screenshot is no going to a place.
    if (!sourceCaptureActive) original.setWordBlockListener?.(place => {
      const { doc, source, links } = current(), nodeId = wordNodeAt(doc, source, links, place.index, place.at);
      if (nodeId && document.revealSourceNode?.(nodeId)) original.showWordBlock!(wordPlaceOf(doc, source, links, [nodeId]) ?? place);
    });
    return () => { document.setSourceNodesListener?.(null); original.setWordBlockListener?.(null); scrolling?.dispose(); wordFrameAreaRef.current = null; };
  }, [besideWord, viewerController, sourceCaptureActive, sourceScrollLinked]);

  /**
   * Places to check framed and sent to ChalkLee AI count as checked once it changes the document, and come back if that
   * is undone; meanwhile the banner says they are being put right.
   */
  const followFixes = useCallback((keys: string[]) => {
    const task = unfinishedTaskRef.current;
    if (!task || !keys.length) return undefined;
    setFixingPlaces(old => [...new Set([...old, ...keys])]);
    const review = (checked: boolean) => keys.forEach(key => { window.chalkLee.reviewConversionFollowUp(task.id, key, checked).catch(error => notify(errorMessage(error))); });
    return {
      onEnded: (edited: boolean) => { setFixingPlaces(old => old.filter(key => !keys.includes(key))); if (edited) review(true); },
      onUndone: () => review(false)
    };
  }, []);
  // Places framed are handed to an AI app outside ChalkLee, without a model service, for the document and original shown.
  const framedPathsRef = useRef<{ document: string | null; source: string | null }>({ document: null, source: null });
  framedPathsRef.current = { document: besideShown ? activeTab?.file.path ?? null : null, source: besideShown ? sourceBeside?.tab.file.path ?? null : null };
  const frameHandOff = useMemo<FrameHandOffApi | null>(() => {
    const copy = window.chalkLee?.copySourceFrameInstruction;
    return copy ? {
      copy: async handOff => {
        const { document, source } = framedPathsRef.current;
        if (!document) throw new Error("找不到这份文档");
        await copy(document, source, handOff);
      },
      setUp: openConnectionSettings,
      addModel: openAiSettings
    } : null;
  }, [openAiSettings, openConnectionSettings]);
  const followUpPlaceRef = useRef<ImportFollowUpItem | undefined>(undefined);
  const handleFollowUpPlace = useCallback((place?: ImportFollowUpItem) => {
    followUpPlaceRef.current = place;
  }, []);

  const activeSourceCompare = useMemo(() => {
    if (!activeSourceOriginal || !activeTab) return undefined;
    return {
      shown: besideShown,
      onToggle: () => {
        if (besideShown) {
          closeSourceBeside();
          return;
        }
        const cursorPlace = viewerController?.sourcePlace?.();
        const bannerPlace = followUpPlaceRef.current;
        const onBannerQuestion = Boolean(bannerPlace?.question && inspectorTarget?.questionLabel === chalkLeeQuestionNumberName(String(bannerPlace.question)));
        if (bannerPlace && (!cursorPlace || onBannerQuestion)) {
          openSourceBeside(activeTab, originalOf(bannerPlace.sourceId)!, bannerPlace, bannerPlace);
        } else {
          openSourceBeside(activeTab, originalOf(cursorPlace?.sourceId)!, cursorPlace ?? {});
        }
      }
    };
  }, [activeSourceOriginal, activeSourceOriginals, activeTab, besideShown, inspectorTarget?.questionLabel, viewerController]);

  function closeSourceBeside(restoreSidebars = true) {
    if (restoreSidebars) {
      if (sourceBeside?.restoreLeft) setSidebarOpen(true);
      if (sourceBeside?.restoreRight) {
        setInspectorOpen(true);
        setInspectorExplicitOpen(sourceBeside.restoreRight.explicit);
      }
    }
    setSourceCaptureActive(false);
    setSourceBeside(null);
    setBesideRuntime(null);
  }

  useEffect(() => {
    const request = questionRevealRequest;
    if (!request || activeTabId !== request.fileId || viewerOwnerId !== request.fileId || !viewerController) return;
    // Wait for the editor's outline so the selection lands on the loaded question.
    if (!outline.some(item => item.target === request.questionId) && previewState.pageCount === 0) return;
    if (viewerController.revealQuestion) viewerController.revealQuestion(request.questionId, request.terms);
    else viewerController.goToOutline(request.questionId);
    setQuestionRevealRequest(null);
  }, [questionRevealRequest, activeTabId, viewerOwnerId, viewerController, outline, previewState.pageCount]);

  const workspaceRootPath = workspace?.root.path ?? null;
  const refreshRecentWorkspaces = useCallback(() => {
    if (documentOnly) return;
    window.chalkLee.listRecentWorkspaces().then(setRecentWorkspaces).catch(() => undefined);
  }, [documentOnly]);
  useEffect(() => { refreshRecentWorkspaces(); }, [refreshRecentWorkspaces, workspaceRootPath]);

  // Searching the file tree also finds documents by the teacher's note, read from the question bank's index.
  const searchingTree = query.trim() !== "";
  const [documentNotes, setDocumentNotes] = useState<ReadonlyMap<string, string> | undefined>(undefined);
  useEffect(() => {
    setDocumentNotes(undefined);
    const readNotes = window.chalkLee.readDocumentNotes;
    if (!searchingTree || !workspaceRootPath || !readNotes) return;
    let cancelled = false;
    const load = () => readNotes()
      .then(notes => { if (!cancelled) setDocumentNotes(notes.length ? new Map(notes.map(item => [item.path, item.note])) : undefined); })
      .catch(() => undefined);
    load();
    const unsubscribe = window.chalkLee.onQuestionBankChange(change => { if (change.status.state === "ready") load(); });
    return () => { cancelled = true; unsubscribe(); };
  }, [searchingTree, workspaceRootPath]);

  useEffect(() => {
    questionBasketVersionRef.current++;
    setQuestionBasket([]);
    if (documentOnly || !workspaceRootPath) return;
    let cancelled = false;
    const load = () => {
      const version = questionBasketVersionRef.current;
      window.chalkLee.readQuestionBasket()
        .then(items => { if (!cancelled && questionBasketVersionRef.current === version) setQuestionBasket(current => !current.length && !items.length ? current : items); })
        .catch(() => undefined);
    };
    load();
    // Statuses follow the index: moved, edited or deleted source questions.
    const unsubscribe = window.chalkLee.onQuestionBankChange(change => { if (change.status.state === "ready") load(); });
    return () => { cancelled = true; unsubscribe(); };
  }, [documentOnly, workspaceRootPath]);

  useEffect(() => {
    if (documentOnly) return;
    const openSettings = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key !== ",") return;
      event.preventDefault();
      setSettingsPage(current => current ?? "general");
    };
    window.addEventListener("keydown", openSettings);
    return () => window.removeEventListener("keydown", openSettings);
  }, [documentOnly]);

  async function openDesktopDocument(request: DesktopDocumentOpenRequest) {
    let release: (() => void) | undefined;
    let switching = false;
    try {
      if (fileMutationRef.current || creatingEntryRef.current) throw new Error("请等待当前文件操作完成后再打开文档。");
      let destination = workspace;
      if (workspaceRootRef.current !== request.workspaceRoot) {
        if (request.source !== "system") throw new Error("工作区已切换，请重新获取文档链接。");
        switching = true;
        fileMutationRef.current = true;
        setFileMutationBusy(true);
        invalidateWorkspaceRefreshRef.current();
        const root = workspaceRootRef.current;
        if (root) release = await prepareWorkspaceEditors(root, true);
        if (workspaceRootRef.current !== root) throw new Error("工作区已切换，请重新打开文件。");
        destination = await window.chalkLee.activateDocumentWorkspace(request.requestId);
        workspaceRootRef.current = destination.root.path;
        tabsRef.current = [];
        setWorkspace(destination);
        setWorkspaceError(null);
        setExpanded(new Set([destination.root.path]));
        setTabs([]);
        setBlankTabOpen(false);
        setOutline([]);
        setPreviewState(DEFAULT_PREVIEW_STATE);
        setViewerController(null);
        setTabMenuOpen(false);
      }
      const file = request.file;
      const existing = tabsRef.current.find(tab => tab.file.path === file.path);
      rememberRecentFiles([file]);
      setTreeSelectedPath(file.path);
      setExpanded(current => new Set([...current, ...(destination ? findWorkspaceDirectoryTrail(destination.root, file.path) ?? [] : [])]));
      setActiveTabId(file.fileId);
      if (request.source === "system") showPlaceRef.current("documents");
      if (!existing) {
        const tab = createTab(file);
        setTabs(current => [...current, tab]);
        void readTab(file);
      } else if (existing.content && existing.loadedModifiedAt !== file.modifiedAt && existing.dirty) {
        setTabs(current => current.map(tab => tab.file.path === file.path ? { ...tab, stale: true } : tab));
        notify("已保留当前未保存的修改；磁盘版本已更新，请核对后决定保留哪一份。");
      } else if (!existing.loading && (!existing.content || existing.loadedModifiedAt !== file.modifiedAt)) {
        void readTab(file);
      }
      if (request.page) setSourcePageRequest({ fileId: file.fileId, page: request.page });
      window.chalkLee.reportDocumentOpened(request.requestId);
    } catch (error) {
      window.chalkLee.reportDocumentOpened(request.requestId, errorMessage(error));
    } finally {
      release?.();
      if (switching) { fileMutationRef.current = false; setFileMutationBusy(false); }
    }
  }

  async function openCurrentDocumentInApp() {
    if (!activeTab || activeTab.loading || activeTab.missing) return;
    let release: (() => void) | undefined;
    try {
      release = await prepareWorkspaceEditors(activeTab.file.path, true);
      await window.chalkLee.openDocumentInApp({ path: activeTab.file.path, page: previewState.currentPage });
    } catch (error) {
      notify(errorMessage(error));
    } finally { release?.(); }
  }

  useEffect(() => {
    if (documentOnly) return;
    const createOnShortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLocaleLowerCase() !== "n") return;
      event.preventDefault();
      startTreeCreation("chalklee");
    };
    window.addEventListener("keydown", createOnShortcut);
    return () => window.removeEventListener("keydown", createOnShortcut);
  }, [documentOnly, startTreeCreation]);

  function openFile(file: WorkspaceFileNode) {
    if (!isOpenableKind(file.extension)) return;
    setTreeSelectedPath(file.path);
    rememberRecentFiles([file]);
    // A file opened from the blank tab takes its place at the end of the strip.
    if (!tabsRef.current.some(tab => tab.file.fileId === activeTabIdRef.current)) setBlankTabOpen(false);
    const existing = tabsRef.current.find((tab) => tab.file.fileId === file.fileId);
    if (existing) {
      activateTab(existing.file.fileId);
      return;
    }
    const tab = createTab(file);
    setTabs(current => [...current, tab]);
    setActiveTabId(file.fileId);
    void readTab(file);
  }

  /** A layout's sample paper in a tab of its own, in memory only; one open sample per layout. */
  async function openLayoutSampleNow(layout: ChalkLeeLayout, builtIn: boolean) {
    const open = tabsRef.current.find(tab => tab.layoutSample?.name === layout.name && tab.layoutSample.builtIn === builtIn);
    if (open) { setActiveTabId(open.file.fileId); showPlace("documents"); showQuestionProperties("document"); return; }
    try {
      const sampleDoc = chalkLeeLayoutSampleDocument(layout);
      const boxKeywords = chalkLeeSampleBoxKeywords(sampleDoc, layout);
      const [bytes] = await Promise.all([createChalkLeeArchive(sampleDoc), prepareDocumentViewer("chalklee")]);
      const archive = await openChalkLeeArchiveForEditing(bytes);
      const fileId = `${LAYOUT_SAMPLE_PREFIX}${crypto.randomUUID()}`;
      const file: WorkspaceFileNode = { kind: "file", id: fileId, fileId, path: fileId, name: layoutSampleTabName(layout.name), extension: "chalklee", size: bytes.byteLength, modifiedAt: Date.now(), status: "editable" };
      const tab: OpenTab = { ...createTab(file), content: { value: { archive } }, layoutSample: { name: layout.name, builtIn, ...(Object.keys(boxKeywords).length ? { boxKeywords } : {}) } };
      setTabs(current => [...current, tab]);
      setActiveTabId(fileId);
      showPlaceRef.current("documents");
      showQuestionProperties("document");
    } catch (error) {
      notify(`无法打开模板：${errorMessage(error)}`, true);
    }
  }
  // Stable, so the editors that offer it are not told of a new one on every render.
  const openLayoutSampleRef = useRef(openLayoutSampleNow);
  openLayoutSampleRef.current = openLayoutSampleNow;
  const layoutSamples = useMemo(() => ({
    open: (layout: ChalkLeeLayout, builtIn: boolean) => { void openLayoutSampleRef.current(layout, builtIn); },
    // A built-in layout's sample, once saved, is the sample of the teacher's copy.
    saved: (path: string, sample: { name: string; builtIn: boolean }) => setTabs(current => current.map(tab => tab.file.path === path && tab.layoutSample
      ? { ...tab, layoutSample: sample, file: { ...tab.file, name: layoutSampleTabName(sample.name) } } : tab))
  }), []);

  /** Directory clicks show the file in the current tab; only "+" or ⌘-click adds a tab. */
  async function openFileInCurrentTab(file: WorkspaceFileNode, newTab = false) {
    if (!isOpenableKind(file.extension)) return;
    const current = tabsRef.current.find(tab => tab.file.fileId === activeTabIdRef.current);
    const request = ++replaceTabRequestRef.current;
    setReplacingTab(null);
    // A paper still redrawing pictures stays open beside the new one, where its tab shows how they come on.
    if (newTab || !current || current.figures?.running || tabsRef.current.some(tab => tab.file.fileId === file.fileId)) { openFile(file); return; }
    if (fileMutationRef.current) { notify("请等待当前文件操作完成"); return; }
    setTreeSelectedPath(file.path);
    // Saving the paper and taking its editor down hold up the window for a long one: the spinner is shown over it first.
    setReplacingTab({ request, path: file.path });
    const superseded = () => request !== replaceTabRequestRef.current || activeTabIdRef.current !== current.file.fileId;
    try {
      await nextPaint();
      if (superseded()) return;
      let release: (() => void) | undefined;
      try {
        release = await prepareWorkspaceEditors(current.file.path, true);
      } catch (error) {
        if (request !== replaceTabRequestRef.current) return;
        // Unsaved edits stay in their tab; the file opens beside it.
        notify(`《${withoutDocumentExtension(current.file.name)}》未能保存，已在新标签页中打开：${errorMessage(error)}`);
        openFile(file);
        return;
      } finally { release?.(); }
      if (superseded()) return;
      if (tabsRef.current.some(tab => tab.file.fileId === file.fileId)) { openFile(file); return; }
      rememberRecentFiles([current.file, file]);
      const replacement = createTab(file);
      setTabs(tabs => tabs.map(tab => tab.viewId === current.viewId ? replacement : tab));
      setActiveTabId(file.fileId);
      void readTab(file);
    } finally {
      if (request === replaceTabRequestRef.current) setReplacingTab(null);
    }
  }

  function activateTab(fileId: string) {
    const tab = tabsRef.current.find((candidate) => candidate.file.fileId === fileId);
    setActiveTabId(fileId);
    if (tab && !tab.content && !tab.loading) void readTab(tab.file);
  }

  function showBlankTab() {
    setBlankTabOpen(true);
    setActiveTabId(BLANK_TAB_ID);
    setPreviewState(DEFAULT_PREVIEW_STATE);
    setViewerController(null);
    setOutline([]);
    showPlace("documents");
  }

  function closeBlankTab() {
    setBlankTabOpen(false);
    if (activeTab) return;
    const last = tabs.at(-1);
    if (last) activateTab(last.file.fileId);
    else setActiveTabId(null);
  }

  function closeTab(fileId: string) {
    closeTabs((tab) => tab.file.fileId === fileId);
  }

  function closeTabs(shouldClose: (tab: OpenTab) => boolean) {
    const closing = tabs.filter(shouldClose);
    if (!closing.length) return;
    const dirty = closing.filter((tab) => tab.dirty);
    // A template's sample has unsaved changes only to its template.
    const question = dirty.length === 1 && dirty[0].layoutSample ? `对模板“${dirty[0].layoutSample.name}”的修改还没有保存，确定放弃并关闭吗？`
      : `有 ${dirty.length} 份文档尚未保存，确定放弃更改并关闭吗？`;
    if (dirty.length && !window.confirm(question)) return;

    const next = tabs.filter((tab) => !shouldClose(tab));
    const activeIndex = tabs.findIndex((tab) => tab.file.fileId === activeTabId);
    rememberRecentFiles(closing.map((tab) => tab.file));
    setTabs(next);
    if (!activeTabId || activeTabId === BLANK_TAB_ID || next.some((tab) => tab.file.fileId === activeTabId)) return;
    const nextActiveTab = next[Math.min(Math.max(activeIndex, 0), next.length - 1)] ?? null;
    setActiveTabId(nextActiveTab?.file.fileId ?? (blankTabOpen ? BLANK_TAB_ID : null));
    if (nextActiveTab && !nextActiveTab.content && !nextActiveTab.loading) void readTab(nextActiveTab.file);
    if (!nextActiveTab) {
      setPreviewState(DEFAULT_PREVIEW_STATE);
      setViewerController(null);
      setOutline([]);
    }
  }

  function reloadTab(tab: OpenTab) {
    if (tab.dirty && !window.confirm("重新加载会放弃当前未保存更改，是否继续？")) return;
    void readTab(tab.file);
  }

  function rememberRecentFiles(all: WorkspaceFileNode[]) {
    const files = all.filter(file => !file.path.startsWith(LAYOUT_SAMPLE_PREFIX));
    if (!files.length) return;
    const now = Date.now();
    setRecentDocuments((current) => {
      const paths = new Set(files.map((file) => file.path));
      const additions = files.map((file, index) => ({ path: file.path, openedAt: now - index }));
      return [...additions, ...current.filter((recent) => !paths.has(recent.path))].slice(0, MAX_RECENT_DOCUMENTS);
    });
  }

  function toggleDirectory(directoryPath: string) {
    setTreeSelectedPath(directoryPath);
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(directoryPath)) next.delete(directoryPath);
      else next.add(directoryPath);
      return next;
    });
  }

  function toggleAllDirectories() {
    if (!workspace) return;
    setExpanded((current) => {
      const next = new Set(current);
      if (anyTreeDirectoryExpanded) {
        for (const path of treeDirectoryPaths) next.delete(path);
      } else {
        for (const path of treeDirectoryPaths) next.add(path);
      }
      return next;
    });
  }

  /** `alert`: something still needs the teacher, so it does not carry the usual tick. */
  function notify(message: string, alert = false) {
    setToast({ message, alert });
    window.setTimeout(() => setToast(null), 2200);
  }

  function resizeSidebar(side: SidebarSide, requestedWidth: number) {
    const containerWidth = productBodyRef.current?.clientWidth ?? window.innerWidth;
    const visibility = { left: side === "left" || sidebarVisible, right: side === "right" || inspectorVisible };
    setSidebarWidths((current) => {
      const width = clampSidebarWidth(side, requestedWidth, current, containerWidth, visibility, SIDEBAR_LIMITS, minCenterWidth);
      return width === current[side] ? current : { ...current, [side]: width };
    });
  }

  function previewSidebarWidth(side: SidebarSide, requestedWidth: number) {
    const width = clampSidebarWidth(side, requestedWidth, sidebarWidths, bodyWidth, { left: sidebarVisible, right: inspectorVisible }, SIDEBAR_LIMITS, minCenterWidth);
    if (side === "right" && !rightPaneAvailable) return width;
    // Keep preview bounds local to the panes. React owns the committed width and flex basis.
    const elements = appShellRef.current?.querySelectorAll<HTMLElement>(SIDEBAR_RESIZE_TARGETS[side]);
    for (const element of elements ?? []) {
      element.style.minWidth = `${width}px`;
      element.style.maxWidth = `${width}px`;
      sidebarPreviewElementsRef.current.add(element);
    }
    return width;
  }

  function startSidebarResize(side: SidebarSide) {
    sidebarResizeActiveRef.current = true;
    setSidebarDragPreview({ side, collapsed: !(side === "left" ? sidebarVisible : inspectorVisible) });
  }

  function endSidebarResize() {
    sidebarResizeActiveRef.current = false;
    setSidebarDragPreview(null);
    const runtime = deferredPreviewRuntimeRef.current;
    deferredPreviewRuntimeRef.current = null;
    if (runtime) handleActivePreviewRuntime(runtime);
  }

  function resetSidebar(side: SidebarSide) {
    resizeSidebar(side, DEFAULT_SIDEBAR_WIDTHS[side]);
  }

  // Each place remembers whether its inspector is open; the document's chosen section survives visits to the library.
  const inspectorByPlaceRef = useRef<Partial<Record<WorkspacePlace, { open: boolean; explicit: boolean }>>>({});
  /** Brings a place into the left pane and the middle; an open conversation, basket or task list stays on the right. */
  function showPlace(next: WorkspacePlace) {
    if (next === place) return;
    if (rightPanel === "inspector") {
      inspectorByPlaceRef.current[place] = { open: inspectorOpen, explicit: inspectorExplicitOpen };
      const remembered = inspectorByPlaceRef.current[next] ?? { open: true, explicit: false };
      // Narrow windows show one side pane at a time: the place just chosen.
      setInspectorOpen(remembered.open && !inspectorNarrow);
      setInspectorExplicitOpen(remembered.explicit);
    }
    setPlace(next);
  }
  // Callers that waited on a file read act on the panes as they are now.
  const showPlaceRef = useRef(showPlace);
  showPlaceRef.current = showPlace;

  /** The left rail: another place switches to it, the current one shows or hides the left pane. */
  function selectPlace(next: WorkspacePlace) {
    if (next === place && sidebarVisible) { setSidebarOpen(false); return; }
    setSidebarOpen(true);
    if (inspectorNarrow) setInspectorOpen(false);
    if (next === "library") setQuestionBankFocus(value => value + 1);
    showPlace(next);
  }

  function showRightPane() {
    setInspectorOpen(true);
    setInspectorExplicitOpen(true);
  }
  function hideRightPane() {
    setInspectorOpen(false);
    setInspectorExplicitOpen(false);
  }
  function openRulesPanel(path: string) {
    setRulesFor(current => current?.path === path ? current : { path, restore: current?.restore ?? { panel: rightPanel === "rules" ? "inspector" : rightPanel, open: inspectorOpen && inspectorVisible } });
    setRightPanel("rules");
    showRightPane();
  }
  function closeRulesPanel() {
    if (!rulesFor) return;
    setRulesFor(undefined);
    if (rightPanel !== "rules") return;
    setRightPanel(rulesFor.restore.panel);
    if (!rulesFor.restore.open) hideRightPane();
  }
  /** Shows a line of the original the rules panel points to: where it is printed in a PDF, or its words otherwise. */
  function locateInOriginal(place: { page?: number; box?: SourceBox; text?: string; occurrence?: number }) {
    const controller = viewerOwnerId === activeTab?.file.fileId ? viewerController : null;
    if (!controller) return;
    if (place.page) { if (controller.showSourceRegion) controller.showSourceRegion({ page: place.page, ...(place.box ? { box: place.box } : {}) }); else controller.goToPage(place.page); }
    else if (place.text) controller.goToText?.(place.text, place.occurrence);
  }
  /** Every right icon takes the whole pane; clicking the visible one closes it. */
  function selectRightPanel(panel: "assistant" | "basket" | "tasks" | "properties") {
    if (panel === "assistant" || panel === "basket" || panel === "tasks") {
      if (rightPanel === panel && inspectorVisible) { hideRightPane(); return; }
      setRightPanel(panel);
      if (panel === "assistant") setAssistantFocus(value => value + 1);
      showRightPane();
      return;
    }
    if (inspectorShown) { hideRightPane(); return; }
    setRightPanel("inspector");
    showRightPane();
  }

  /** A question's or picture's ChalkLee AI request: similar questions open the config card, direct actions send at once. */
  const askQuestionAssistant = useCallback((request: PaperAssistantRequest) => {
    setRightPanel("assistant");
    setInspectorOpen(true);
    setInspectorExplicitOpen(true);
    if (!("image" in request) && !("sourceFrames" in request) && request.action === "similar") {
      const fileName = request.filePath.split(/[\\/]/).pop() ?? request.filePath;
      setAssistantRequest(current => ({
        id: (current?.id ?? 0) + 1,
        text: "",
        activeDocument: request.filePath,
        question: request.question,
        similarTarget: {
          filePath: request.filePath,
          documentTitle: withoutDocumentExtension(fileName),
          questionId: request.question.id,
          label: request.question.label
        }
      }));
      return;
    }
    setAssistantRequest(current => ({ id: (current?.id ?? 0) + 1, activeDocument: request.filePath, ...("sourceFrames" in request
      ? { text: sourceFrameAssistantPrompt(request.sourceFrames, request.replacing, request.notes, request.said), images: request.images, sourceFrames: request.sourceFrames,
        ...(request.follow && workspaceRootRef.current ? { follow: { ...request.follow, document: workspaceRelativePath(workspaceRootRef.current, request.filePath) } } : {}) }
      : "image" in request
        ? { text: IMAGE_ASSISTANT_PROMPT, images: [request.image], selection: request.selection }
        : { text: QUESTION_ASSISTANT_PROMPTS[request.action], question: request.question, draft: questionAssistantUsesDraft(request.action) }) }));
  }, []);

  /** From a question library card: open ChalkLee AI's similar-question config card for that question. */
  const askLibrarySimilar = useCallback((item: QuestionBankResult) => {
    library.select(item);
    setRightPanel("assistant");
    setInspectorOpen(true);
    setInspectorExplicitOpen(true);
    setAssistantRequest(current => ({
      id: (current?.id ?? 0) + 1,
      text: "",
      similarTarget: {
        filePath: item.path,
        documentTitle: item.documentTitle,
        questionId: item.questionId,
        label: item.number ? chalkLeeQuestionNumberName(item.number) : null
      }
    }));
  }, [library]);

  /**
   * A request in the teacher's words from elsewhere in the window, sent with the current context; a draft waits
   * in the message box for the teacher to finish.
   */
  const askAssistant = useCallback((text: string, options?: { draft?: boolean; follow?: AssistantRunFollow }) => {
    setRightPanel("assistant");
    setInspectorOpen(true);
    setInspectorExplicitOpen(true);
    setAssistantRequest(current => ({ id: (current?.id ?? 0) + 1, text, draft: options?.draft, follow: options?.follow }));
  }, []);
  askAssistantRef.current = askAssistant;

  /** A new search tab listing every question, with the search box ready. */
  function openLibrarySearch() {
    library.openSearch();
    setQuestionBankFocus(value => value + 1);
  }
  function activateLibrarySearch(id: string) {
    library.activateSearch(id);
    setQuestionBankFocus(value => value + 1);
  }

  function searchLibrary() {
    setSidebarOpen(true);
    setQuestionBankFocus(value => value + 1);
    showPlace("library");
  }
  const searchLibraryRef = useRef(searchLibrary);
  searchLibraryRef.current = searchLibrary;

  /** Lists one document's questions in the library, in its order, saved first so the list is what the paper shows. */
  async function showDocumentInLibrary(file: WorkspaceFileNode) {
    const root = workspace?.root.path;
    if (!root) return;
    if (workspaceEditorDirty(file.path, false)) {
      try { (await prepareWorkspaceEditors(file.path, true))(); }
      catch (error) { notify(errorMessage(error), true); return; }
    }
    library.showDocument({ path: workspaceRelativePath(root, file.path), title: withoutDocumentExtension(file.name) });
    showPlace("library");
  }

  /** The assistant's search, listed in the library under the same conditions; the conversation stays open. */
  function showAssistantSearch(search: AssistantQuestionSearch) {
    library.showSearch(search);
    showPlace("library");
  }

  function openTreeFilter() {
    setTreeFilterOpen(true);
    setTreeFilterFocus(value => value + 1);
  }

  function closeTreeFilter() {
    setQuery("");
    setTreeFilterOpen(false);
    window.requestAnimationFrame(() => treeFilterToggleRef.current?.focus());
  }

  function showTreeFilter() {
    showPlace("documents");
    setSidebarOpen(true);
    if (inspectorNarrow) setInspectorOpen(false);
    if (workspace) openTreeFilter();
  }
  const showTreeFilterRef = useRef(showTreeFilter);
  showTreeFilterRef.current = showTreeFilter;

  const searchFromBasket = useCallback(() => searchLibraryRef.current(), []);

  function persistQuestionBasket(next: QuestionBasketItem[]) {
    const version = ++questionBasketVersionRef.current;
    questionBasketRef.current = next;
    setQuestionBasket(next);
    const references: QuestionBasketReference[] = next.map(({ relativePath, questionId, contentHash, addedAt, insertedInto, draft }) => ({
      relativePath, questionId, contentHash, addedAt, insertedInto, ...(draft ? { draft } : {})
    }));
    window.chalkLee.writeQuestionBasket(references)
      .then(items => { if (questionBasketVersionRef.current === version) setQuestionBasket(items); })
      .catch(error => notify(`选题篮未保存：${errorMessage(error)}`));
  }

  function toggleQuestionInBasket(location: QuestionBankLocation, copies: readonly QuestionBankLocation[]) {
    const same = (item: QuestionBasketItem, candidate: QuestionBankLocation) => item.relativePath === candidate.relativePath && item.questionId === candidate.questionId;
    if (questionBasket.some(item => copies.some(copy => same(item, copy)))) {
      persistQuestionBasket(questionBasket.filter(item => !copies.some(copy => same(item, copy))));
      return;
    }
    persistQuestionBasket([...questionBasket, {
      relativePath: location.relativePath, questionId: location.questionId, contentHash: location.contentHash,
      addedAt: Date.now(), insertedInto: [], status: "pending", entry: null
    }]);
  }

  /** From a question on an open paper; its document has just been saved by the editor. */
  async function toggleDocumentQuestionInBasket(filePath: string, questionId: string) {
    const root = workspace?.root.path;
    if (!root) return;
    const existing = questionBasket.filter(item => basketItemPath(root, item) === filePath && item.questionId === questionId);
    if (existing.length) {
      persistQuestionBasket(questionBasket.filter(item => !existing.includes(item)));
      return;
    }
    try {
      const entry = await window.chalkLee.readQuestionBankEntry(filePath, questionId);
      if (!entry) {
        notify("这道题还没有保存到文件中，保存后再加入选题篮");
        return;
      }
      const current = questionBasketRef.current;
      if (current.some(item => item.relativePath === entry.relativePath && item.questionId === questionId)) return;
      persistQuestionBasket([...current, {
        relativePath: entry.relativePath, questionId, contentHash: entry.contentHash,
        addedAt: Date.now(), insertedInto: [], status: "ready", entry
      }]);
    } catch (error) {
      notify(`未能加入选题篮：${errorMessage(error)}`);
    }
  }
  function locateQuestion(location: QuestionBankLocation, terms?: QuestionBankHighlight) {
    const file = workspaceIndex.byPath.get(location.path);
    if (!file) {
      notify("文档已不在工作区中，请刷新目录后再试");
      return;
    }
    // Question properties shown in the library stay on the right for the revealed question.
    const keepProperties = libraryPlace && inspectorShown;
    openFile(file);
    setQuestionRevealRequest({ fileId: file.fileId, questionId: location.questionId, terms });
    showPlace("documents");
    if (keepProperties) {
      setInspectorOpen(true);
      setInspectorExplicitOpen(inspectorExplicitOpen);
    }
  }

  async function saveQuestionAttributes(question: QuestionBankResult, attrs: QuestionAttributePatch) {
    try {
      const result = await window.chalkLee.updateQuestionAttributes(question.path, question.questionId, attrs);
      library.select(current => current && questionKeyOf(current) === questionKeyOf(question)
        ? { ...current, ...(attrs.tags !== undefined ? { tags: attrs.tags ?? [] } : {}), ...(attrs.difficulty !== undefined ? { difficulty: attrs.difficulty } : {}), ...(attrs.score !== undefined ? { score: attrs.score } : {}), ...(attrs.note !== undefined ? { note: attrs.note ?? undefined } : {}) }
        : current);
      return result;
    } catch (error) {
      notify(`未能保存：${errorMessage(error)}`);
      throw error;
    }
  }

  /** Puts back a library edit that reached several papers; the question shows what it had before until the index catches up. */
  async function undoQuestionAttributes(question: QuestionBankResult, undoId: string, previous: Pick<QuestionBankResult, "tags" | "difficulty" | "score">) {
    try {
      const result = await window.chalkLee.undoQuestionAttributes(undoId);
      library.select(current => current && questionKeyOf(current) === questionKeyOf(question) ? { ...current, ...previous } : current);
      return result;
    } catch (error) {
      notify(`未能撤销：${errorMessage(error)}`);
      throw error;
    }
  }

  /** A library card ticks the copy it shows; any ticked copy counts for the card, so unticking takes them all. */
  const libraryPick = (item: QuestionBankResult): PickedQuestion => ({ path: item.path, questionId: item.questionId, label: item.number || null, document: item.documentTitle });
  const libraryCopyKeys = (item: QuestionBankResult) => [questionLocationOf(item), ...item.duplicates].map(copy => pickKey(copy.path, copy.questionId));
  function toggleLibraryPick(item: QuestionBankResult, range: readonly QuestionBankResult[] | null) {
    setQuestionPicks(current => {
      const ticked = new Set(current.map(pick => pickKey(pick.path, pick.questionId)));
      const unticked = (candidate: QuestionBankResult) => !libraryCopyKeys(candidate).some(key => ticked.has(key));
      if (range?.length) return addPicked(current, range.filter(unticked).map(libraryPick));
      return unticked(item) ? [...current, libraryPick(item)] : removePicked(current, new Set(libraryCopyKeys(item)));
    });
  }
  function pickLibraryQuestions(items: readonly QuestionBankResult[]) {
    setQuestionPicks(current => {
      const ticked = new Set(current.map(pick => pickKey(pick.path, pick.questionId)));
      return addPicked(current, items.filter(item => !libraryCopyKeys(item).some(key => ticked.has(key))).map(libraryPick));
    });
  }

  /** The ticked questions as saved: open papers with edits save first, so what goes on is what is on screen. */
  async function readPickedSnapshots(picks: readonly PickedQuestion[]) {
    const releases: Array<() => void> = [];
    try {
      for (const path of new Set(picks.map(item => item.path))) {
        if (workspaceEditorDirty(path, false)) releases.push(await prepareWorkspaceEditors(path, true));
      }
      const results = await Promise.allSettled(picks.map(item => window.chalkLee.readQuestionSnapshot(item.path, item.questionId)));
      return results.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
    } finally {
      releases.reverse().forEach(release => release());
    }
  }
  const unreadable = (count: number) => count ? `，${count} 道已删除或无法读取，已跳过` : "";

  async function composePickedPaper() {
    const picks = questionPicks;
    if (!picks.length || pickBusy || insertingQuestions || creatingEntryRef.current) return;
    setPickBusy(true);
    try {
      const snapshots = await readPickedSnapshots(picks);
      if (!snapshots.length) { notify("选择的题目都已删除或无法读取"); return; }
      const created = await createComposedPaper(snapshots);
      if (!created) return;
      setQuestionPicks([]);
      notify(`已新建《${created.name}》，放入 ${snapshots.length} 道题${unreadable(picks.length - snapshots.length)}`);
    } catch (error) {
      notify(`未能组卷：${errorMessage(error)}`);
    } finally {
      setPickBusy(false);
    }
  }

  async function insertPickedQuestions() {
    const picks = questionPicks, tab = activeTab, controller = viewerController;
    if (!picks.length || !tab || !controller?.insertQuestions || pickBusy || insertingQuestions) return;
    setPickBusy(true);
    try {
      const snapshots = await readPickedSnapshots(picks);
      if (activeTabIdRef.current !== tab.file.fileId || !controller.insertQuestions) { notify("当前文档已切换，未插入题目"); return; }
      if (!snapshots.length) { notify("选择的题目都已删除或无法读取"); return; }
      controller.insertQuestions(snapshots);
      showPlaceRef.current("documents");
      setQuestionPicks([]);
      // The paper reports the insertion itself; only questions left out need a word here.
      if (snapshots.length < picks.length) notify(`已插入 ${snapshots.length} 道题${unreadable(picks.length - snapshots.length)}`);
    } catch (error) {
      notify(`未能插入：${errorMessage(error)}`);
    } finally {
      setPickBusy(false);
    }
  }

  async function basketPickedQuestions() {
    const picks = questionPicks, root = workspace?.root.path;
    if (!picks.length || !root || pickBusy) return;
    setPickBusy(true);
    try {
      const releases: Array<() => void> = [];
      let entries: Awaited<ReturnType<typeof window.chalkLee.readQuestionBankEntry>>[] = [];
      const already = new Set(questionBasketRef.current.map(item => pickKey(basketItemPath(root, item), item.questionId)));
      const fresh = picks.filter(item => !already.has(pickKey(item.path, item.questionId)));
      try {
        for (const path of new Set(fresh.map(item => item.path))) {
          if (workspaceEditorDirty(path, false)) releases.push(await prepareWorkspaceEditors(path, true));
        }
        entries = (await Promise.allSettled(fresh.map(item => window.chalkLee.readQuestionBankEntry(item.path, item.questionId))))
          .map(result => result.status === "fulfilled" ? result.value : null);
      } finally {
        releases.reverse().forEach(release => release());
      }
      if (workspaceRootRef.current !== root) return;
      const current = questionBasketRef.current;
      const additions: QuestionBasketItem[] = entries.flatMap((entry, index) => entry && !current.some(item => item.relativePath === entry.relativePath && item.questionId === fresh[index].questionId)
        ? [{ relativePath: entry.relativePath, questionId: fresh[index].questionId, contentHash: entry.contentHash, addedAt: Date.now(), insertedInto: [], status: "ready" as const, entry }] : []);
      if (additions.length) persistQuestionBasket([...current, ...additions]);
      setQuestionPicks([]);
      const kept = picks.length - fresh.length, missing = fresh.length - additions.length;
      notify(additions.length ? `已加入选题篮 ${additions.length} 道题${kept ? `，${kept} 道原本就在篮中` : ""}${unreadable(missing)}`
        : kept ? "这些题都已在选题篮中" : "选择的题目都已删除或无法读取");
    } catch (error) {
      notify(`未能加入选题篮：${errorMessage(error)}`);
    } finally {
      setPickBusy(false);
    }
  }

  /** Puts the ticked questions on the message to ChalkLee AI and waits there for the teacher's words. */
  function askAboutPicked() {
    setRightPanel("assistant");
    setInspectorOpen(true);
    setInspectorExplicitOpen(true);
    setAssistantRequest(current => ({ id: (current?.id ?? 0) + 1, text: "", attachPicks: true }));
  }

  async function insertBasketQuestions(keys?: readonly string[], placement?: QuestionInsertionPlacement) {
    const tab = activeTab, controller = viewerController, root = workspace?.root.path;
    if (!tab || !root || !controller?.insertQuestions || insertingQuestions) return;
    const basket = questionBasket;
    const chosen = keys ? basket.filter(item => keys.includes(basketItemKey(item))) : basket;
    const usable = chosen.filter(item => item.status !== "missing" && item.entry);
    if (!usable.length) return;
    setInsertingQuestions(true);
    try {
      const results = await Promise.allSettled(usable.map(item => item.draft
        ? Promise.resolve(draftQuestionSnapshot(item.draft, item.questionId, item.relativePath))
        : window.chalkLee.readQuestionSnapshot(item.entry!.path, item.questionId)));
      if (activeTabIdRef.current !== tab.file.fileId || !controller.insertQuestions) {
        notify("当前文档已切换，未插入题目");
        return;
      }
      const snapshots = results.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
      if (!snapshots.length) {
        notify("选题篮中的题目都已无法读取，请重新搜索");
        return;
      }
      const inserted = controller.insertQuestions(snapshots, placement);
      // Inserting from the library brings the paper back into view.
      showPlaceRef.current("documents");
      const target = workspaceRelativePath(root, tab.file.path);
      const insertedByKey = new Map(snapshots.map(snapshot => [`${snapshot.location.relativePath}\u0000${snapshot.location.questionId}`, snapshot]));
      persistQuestionBasket(basket.map(item => {
        const snapshot = insertedByKey.get(`${item.entry?.relativePath ?? item.relativePath}\u0000${item.questionId}`);
        return snapshot ? { ...item, relativePath: snapshot.location.relativePath, contentHash: snapshot.contentHash, status: "ready", insertedInto: [...item.insertedInto.filter(path => path !== target), target] } : item;
      }));
      // The editor reports the insertion in place; only skipped questions need a separate notice.
      const skipped = chosen.length - snapshots.length;
      if (skipped) notify(`已${inserted.replaced ? `替换${inserted.replaced}，放入` : "插入"} ${inserted.inserted} 道题，${skipped} 道已失效或无法读取，已跳过`);
    } catch (error) {
      notify(errorMessage(error));
    } finally {
      setInsertingQuestions(false);
    }
  }

  /**
   * A new saved paper holding these questions in order, beside the current one (named 组卷 M月D日, never over an
   * existing file), opened in 文档. Null once the workspace changed or while another entry is being created.
   */
  async function createComposedPaper(snapshots: readonly QuestionSnapshot[]) {
    const snapshot = workspace, rootPath = workspace?.root.path;
    if (!snapshot || !rootPath || creatingEntryRef.current) return null;
    creatingEntryRef.current = true;
    try {
      const directory = workspaceCreationDirectory(snapshot.root, treeSelectedPath ?? activeTab?.file.path ?? null);
      const today = new Date();
      const fileName = defaultWorkspaceEntryName(directory, "chalklee", `组卷 ${today.getMonth() + 1}月${today.getDate()}日`);
      const paper = createQuestionPaper(withoutDocumentExtension(fileName), [...snapshots]);
      const bytes = await createChalkLeeArchive(paper.document, paper.assets.map(({ id, path, mediaType, data }) => ({ id, path, mediaType, data })));
      const entry = await window.chalkLee.createChalkLee(directory.path, fileName, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
      if (workspaceRootRef.current !== rootPath) return null;
      setWorkspace(current => current?.root.path === rootPath ? addWorkspaceEntry(current, directory.path, entry) : current);
      setExpanded(current => new Set([...current, ...(findWorkspaceDirectoryTrail(snapshot.root, directory.path) ?? [])]));
      setTreeRevealRequest(current => ({ id: (current?.id ?? 0) + 1, path: entry.path }));
      showPlaceRef.current("documents");
      if (entry.kind === "file") openFile(entry);
      return { name: withoutDocumentExtension(fileName), entry };
    } finally {
      creatingEntryRef.current = false;
    }
  }

  /** 组卷: the basket's questions, in order, as a new saved paper beside the current one; the basket keeps them. */
  async function composeBasketPaper() {
    const snapshot = workspace, rootPath = workspace?.root.path;
    if (!snapshot || !rootPath || insertingQuestions || creatingEntryRef.current) return;
    const basket = questionBasket;
    const usable = basket.filter(item => item.status !== "missing" && item.entry);
    if (!usable.length) return;
    setInsertingQuestions(true);
    try {
      const results = await Promise.allSettled(usable.map(item => item.draft
        ? Promise.resolve(draftQuestionSnapshot(item.draft, item.questionId, item.relativePath))
        : window.chalkLee.readQuestionSnapshot(item.entry!.path, item.questionId)));
      const snapshots = results.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
      if (!snapshots.length) {
        notify("选题篮中的题目都已无法读取，请重新搜索");
        return;
      }
      const created = await createComposedPaper(snapshots);
      if (!created || workspaceRootRef.current !== rootPath) return;
      const { name, entry } = created;
      const target = workspaceRelativePath(rootPath, entry.path);
      const composed = new Set(snapshots.map(item => `${item.location.relativePath}\u0000${item.location.questionId}`));
      persistQuestionBasket(questionBasketRef.current.map(item => composed.has(`${item.entry?.relativePath ?? item.relativePath}\u0000${item.questionId}`)
        ? { ...item, insertedInto: [...item.insertedInto.filter(path => path !== target), target] } : item));
      const skipped = basket.length - snapshots.length;
      notify(`已新建《${name}》，放入 ${snapshots.length} 道题${skipped ? `，${skipped} 道已失效或无法读取，已跳过` : ""}`);
    } catch (error) {
      notify(`未能组卷：${errorMessage(error)}`);
    } finally {
      setInsertingQuestions(false);
    }
  }

  const makeSimilarBasketItem = (question: AssistantSimilarQuestion, source?: AssistantSimilarQuestionSource): QuestionBasketItem => {
    const draft = {
      node: question.node,
      sourceLabel: similarBasketSourceLabel(source),
      direction: question.direction,
      ...(source ? { origin: { relativePath: source.relativePath, questionId: source.questionId } } : {})
    };
    const entry = extractDraftQuestionEntry(draft, AI_SIMILAR_BASKET_PATH, question.id);
    return {
      relativePath: AI_SIMILAR_BASKET_PATH,
      questionId: question.id,
      contentHash: entry.contentHash,
      addedAt: Date.now(),
      insertedInto: [],
      draft,
      status: "ready",
      entry
    };
  };

  const similarCallbacks: SimilarQuestionsCardCallbacks = {
    basket: questionBasket,
    onToggleBasket: (question, source) => {
      const current = questionBasketRef.current;
      const exists = current.some(item => item.relativePath === AI_SIMILAR_BASKET_PATH && item.questionId === question.id);
      if (exists) {
        persistQuestionBasket(current.filter(item => !(item.relativePath === AI_SIMILAR_BASKET_PATH && item.questionId === question.id)));
        return;
      }
      persistQuestionBasket([...current, makeSimilarBasketItem(question, source)]);
    },
    onAddAllBasket: items => {
      const current = questionBasketRef.current;
      const existingIds = new Set(current.filter(item => item.relativePath === AI_SIMILAR_BASKET_PATH).map(item => item.questionId));
      const additions = items.filter(item => !existingIds.has(item.question.id)).map(item => makeSimilarBasketItem(item.question, item.source));
      if (additions.length) persistQuestionBasket([...current, ...additions]);
    },
    onCollect: async question => {
      if (!window.chalkLee.collectQuestion) {
        notify("当前环境不支持存入题库");
        return null;
      }
      try {
        const saved = await window.chalkLee.collectQuestion(question.node);
        notify(`已存入“${QUESTION_COLLECTION_FOLDER}”文件夹的《${saved.documentTitle}》`);
        void window.chalkLee.refreshWorkspace().then(refreshed => {
          if (workspaceRootRef.current === refreshed.root.path) setWorkspace(refreshed);
        }).catch(() => undefined);
        return saved;
      } catch (error) {
        notify(`未能存入题库：${errorMessage(error)}`);
        return null;
      }
    },
    locate: questionIds => window.chalkLee.locateQuestions?.(questionIds) ?? Promise.resolve([]),
    onOpenDocument: openAssistantDocument
  };

  function expandSidebar(side: SidebarSide) {
    if (side === "left") setSidebarOpen(true);
    else { if (pluginsPlace && rightPanel === "inspector") setRightPanel("assistant"); setInspectorOpen(true); }
    setInspectorExplicitOpen(side === "right");
  }

  function previewSidebarCollapse(side: SidebarSide, collapsed: boolean) {
    if (collapsed) clearSidebarWidthPreview();
    setSidebarDragPreview(current => current?.side === side && current.collapsed !== collapsed ? { side, collapsed } : current);
  }

  function selectThemeMode(mode: ThemeMode) {
    if (mode === themePreference.mode) return;
    setThemePreference((current) => ({ ...current, mode }));
    const appearance = resolveAppearance(mode, systemPrefersDark);
    notify(mode === "system"
      ? `已设为跟随系统（当前${appearance === "dark" ? "深色" : "浅色"}）`
      : `已切换为${appearance === "dark" ? "深色" : "浅色"}外观`);
  }

  function selectThemeColor(color: ThemeColor) {
    const nextTheme = getThemeColorOption(color);
    const nextVariant = getThemeVariant(nextTheme, effectiveAppearance);
    setThemePreference((current) => ({ ...current, color }));
    if (color !== themePreference.color) notify(`已切换为${nextVariant.name}`);
  }

  const workspaceContextActions: WorkspaceContextMenuActions = {
    naming: Boolean(treeCreation || treeRename),
    fileActions: {
      clipboard: fileClipboard, busy: fileMutationBusy || creatingEntry,
      onCopy: (node, operation) => { void copyTreeEntry(node, operation).catch(error => notify(errorMessage(error))); },
      onPaste: path => { void pasteTreeEntry(path).catch(error => notify(errorMessage(error))); },
      onMove: (nodes, directory) => {
        const move = (path: string) => window.chalkLee.transferWorkspaceEntry(path, directory, "cut", true);
        void (nodes.length === 1 ? mutateTreeEntry(nodes[0].path, false, () => move(nodes[0].path)) : mutateTreeEntries(nodes, "move", move)).catch(error => notify(errorMessage(error)));
      },
      onRename: startTreeRename,
      onDuplicate: node => { void mutateTreeEntry(node.path, true, () => window.chalkLee.duplicateWorkspaceEntry(node.path)).catch(error => notify(errorMessage(error))); },
      onTrash: nodes => {
        const trash = (path: string) => window.chalkLee.trashWorkspaceEntry(path);
        void (nodes.length === 1 ? mutateTreeEntry(nodes[0].path, true, () => trash(nodes[0].path)) : mutateTreeEntries(nodes, "trash", trash)).catch(error => notify(errorMessage(error)));
      },
      onCancelCut: () => { void window.chalkLee.clearWorkspaceFileClipboard().then(() => setFileClipboard(null)).catch(error => notify(errorMessage(error))); },
      merge: async (paths, name) => { await combineTreeEntries("merge", () => window.chalkLee.mergeWorkspaceEntries(paths, name)); },
      split: async (path, parts) => { await combineTreeEntries("split", () => window.chalkLee.splitWorkspaceEntry(path, parts)); },
      readForSplit: async path => {
        // What is split is what is saved, so the open editor's changes are saved first.
        const release = await prepareWorkspaceEditors(path, true);
        release();
        return (await window.chalkLee.readDocument(path)).data;
      }
    },
    onOpen: (file, newTab) => { void openFileInCurrentTab(file, newTab); },
    onCreate: startTreeCreation,
    onRefresh: () => { void refreshWorkspace({ announce: true }); },
    onSwitchWorkspace: openWorkspaceMenu,
    onReveal: path => { void window.chalkLee.revealWorkspaceEntry(path).catch(error => notify(errorMessage(error))); },
    onCopyPath: (path, relative) => { void window.chalkLee.copyWorkspacePath(path, relative).then(() => notify(relative ? "相对路径已复制" : "路径已复制")).catch(error => notify(errorMessage(error))); },
    conversion: {
      count: node => conversionTargets(node, conversionTasks).start.length,
      onConvert: node => convertTargets(conversionTargets(node, conversionTasks)),
      onConvertPart: node => { openFile(node); setPartAskedFor(node.path); },
      countEntries: nodes => workspace ? selectedConversionTargets(workspace.root, nodes.map(node => node.path), conversionTasks)?.start.length ?? 0 : 0,
      onConvertEntries: nodes => { const targets = workspace && selectedConversionTargets(workspace.root, nodes.map(node => node.path), conversionTasks); if (targets) convertTargets(targets); },
      onSetNeeded: (node, needed) => { void setOriginalConversionNeeded(node.path, needed).catch(error => notify(errorMessage(error))); }
    }
  };

  async function openVersionCopy(file: WorkspaceFileNode) {
    const snapshot = await window.chalkLee.refreshWorkspace();
    setWorkspace(snapshot);
    setExpanded(current => new Set([...current, ...(findWorkspaceDirectoryTrail(snapshot.root, file.path) ?? [])]));
    openFile(file);
    notify(`已另存为《${withoutDocumentExtension(file.name)}》，原文档不变`);
  }

  /** Saves and pauses the open editor, puts the version back (keeping the current content as a version) and reloads it. */
  async function restoreDocumentVersion(tab: OpenTab, versionId: string) {
    const release = await prepareWorkspaceEditors(tab.file.path, true);
    try {
      const result = await window.chalkLee.restoreDocumentVersion(tab.file.path, versionId, null);
      setWorkspace(current => current ? updateWorkspaceFile(current, tab.file.fileId, result) : current);
      await readTab({ ...tab.file, modifiedAt: result.modifiedAt, size: result.size, ...(result.identity ? { identity: result.identity } : {}) });
      notify("已恢复到这个版本，恢复前的内容已保存在版本历史中");
    } finally { release(); }
  }

  async function undoOrganizeNotice(record: OrganizeRecord) {
    try {
      const result = await window.chalkLee.organize!.undo(record.id);
      setOrganizeNotice(null);
      const skipped = result.undo?.skipped?.length ?? 0;
      notify(`已撤销整理，移回 ${result.undo?.restored ?? 0} 项${skipped ? `；${skipped} 项之后有改动，保持不动` : ""}`);
    } catch (error) { notify(errorMessage(error)); }
  }

  /** One original starts at once, as from its banner; several are confirmed first. */
  function convertTargets(targets: ConversionTargets) {
    if (targets.start.length === 1) {
      const [file] = targets.start;
      void startSavedConversion({ sourcePath: file.path, expectedModifiedAt: file.modifiedAt, priority: true }).catch(error => notify(errorMessage(error)));
    } else if (targets.start.length > 1) void openBatchConversion(targets);
  }

  /** A model is set up before the teacher picks originals, so the confirmation can name what it will use. */
  async function openBatchConversion(targets: ConversionTargets) {
    try {
      const settings = await window.chalkLee.getAiSettings();
      if (!settings.ready) { setUpModel(() => void openBatchConversion(targets)); return; }
      setBatchConversion({ targets, model: settings.serviceName ? `${settings.serviceName} · ${settings.model}` : settings.model });
    } catch (error) { notify(errorMessage(error)); }
  }

  async function startBatchConversion(items: ConversionItem[]) {
    const settings = await window.chalkLee.getAiSettings();
    if (!settings.ready) { setBatchConversion(null); setUpModel(() => void startBatchConversion(items).catch(error => notify(errorMessage(error)))); return; }
    const batch = crypto.randomUUID();
    let started = 0;
    const failed: string[] = [];
    for (const { file, joined, into } of items) {
      try {
        // A note converts what is on disk, so its open edits are saved first, as from its toolbar.
        const note = isMarkdownKind(file.extension);
        if (note) (await prepareWorkspaceEditors(file.path, true))();
        await window.chalkLee.startConversion({ sourcePath: file.path, ...(note ? {} : { expectedModifiedAt: file.modifiedAt }), batch, ...(joined ? { joined: [joined.path] } : {}), ...(into ? { into, fromJoined: true } : {}) });
        started++;
      }
      catch (error) { failed.push(`${file.name}：${errorMessage(error)}`); }
    }
    setBatchConversion(null);
    notify(failed.length ? `已开始转换 ${started} 份，${failed.length} 份未能开始：${failed[0]}` : `已开始转换 ${started} 份，可在转换任务中随时停止或继续`);
  }

  const documentsSection = !documentOnly && place === "documents";
  const propertiesShown = inspectorShown;
  const propertiesRailLabel = libraryPlace ? "题目属性" : "属性";
  // The rail tells while the conversation is out of sight that it still works or waits for the teacher.
  const assistantStatus = assistantShown ? null : assistantActivity.waiting ? "waiting" : assistantActivity.running ? "working" : null;
  // Question numbers in the outline carry a dot when that question sits in the basket.
  const basketQuestionIds = useMemo(() => {
    const ids = new Set<string>();
    const filePath = activeTab?.file.path ?? null;
    if (!filePath) return ids;
    for (const item of questionBasket) {
      if (item.status === "missing") continue;
      const path = item.entry?.path ?? (basketWorkspaceRoot ? joinWorkspacePath(basketWorkspaceRoot, item.relativePath) : null);
      if (path === filePath) ids.add(item.questionId);
    }
    return ids;
  }, [questionBasket, activeTab?.file.path, basketWorkspaceRoot]);
  const questionInsertTarget: QuestionBasketInsertTarget = !activeTab || activeTab.file.extension !== "chalklee" || activeTab.layoutSample
    ? { title: null, reason: "先在中间打开要插入题目的 ChalkLee 文档" }
    : activeTab.loading || !activeTab.content || viewerOwnerId !== activeTab.file.fileId || !viewerController?.insertQuestions
      ? { title: null, reason: "文档正在打开，请稍候" }
      : activeTab.stale || activeTab.missing
        ? { title: null, reason: "当前文档需要重新加载后才能插入" }
        : { title: withoutDocumentExtension(activeTab.file.name), reason: null };
  // The question the caret is in on that paper, which a basket question can take the place of. Only beside the paper, where
  // that question can be seen: from the library the paper is out of sight, and nothing there says which question it is.
  const questionReplaceTarget: QuestionReplaceTarget | null = documentsSection && questionInsertTarget.title && activeTab && inspectorTarget?.caretQuestion
    ? { ...inspectorTarget.caretQuestion, path: activeTab.file.path } : null;
  // Dropping a basket question works on the paper the basket would insert into.
  basketDropAcceptsRef.current = filePath => !insertingQuestions && questionInsertTarget.title !== null && activeTab?.file.path === filePath;

  // In the library the listed questions and the one picked there stand in for the paper behind it.
  const libraryConditions = libraryPlace ? libraryConditionLabels(library) : null;
  const libraryTotal = library.response?.total ?? null, librarySelected = library.selected;
  // The plugin center shows no paper, so none is current for the assistant there.
  const paperInView = !libraryConditions && !pluginsPlace;
  const assistantContext = useMemo<AssistantUiContext>(() => ({
    workspaceRoot: workspace?.root.path ?? null,
    activeDocument: paperInView && activeTab ? {
      path: activeTab.file.path, name: activeTab.file.name, kind: activeTab.file.extension, dirty: activeTab.dirty,
      ...(activeTab.layoutSample ? { template: activeTab.layoutSample } : {})
    } : null,
    selectedQuestion: paperInView && !activeTab?.layoutSample && inspectorTarget?.questionId ? { id: inspectorTarget.questionId, label: inspectorTarget.questionLabel } : null,
    pointedAt: paperInView ? inspectorTarget?.pointedAt ?? null : null,
    pageCount: previewState.pageCount,
    openDocuments: tabs.filter(tab => !tab.layoutSample).map(tab => ({ path: tab.file.path, name: tab.file.name, kind: tab.file.extension })),
    basketCount: questionBasket.length,
    place: libraryConditions ? "library" : "documents",
    questionLibrary: libraryConditions ? {
      conditions: libraryConditions, total: libraryTotal, solution: library.filters.solution,
      selected: librarySelected ? { path: librarySelected.path, questionId: librarySelected.questionId, number: librarySelected.number, document: librarySelected.documentTitle } : null
    } : null,
    pickedQuestions: questionPicks.slice(0, ASSISTANT_PICKS_SENT),
    pickedTotal: questionPicks.length > ASSISTANT_PICKS_SENT ? questionPicks.length : undefined
  }), [workspace?.root.path, activeTab, inspectorTarget?.questionId, inspectorTarget?.questionLabel, inspectorTarget?.pointedAt, previewState.pageCount, tabs, questionBasket.length,
    libraryConditions?.join("\u0000"), libraryTotal, library.filters.solution, librarySelected, paperInView, questionPicks]);
  // The bar over the middle: what is ticked, “全选” for what is listed or on the paper, and where it can all go.
  const picksShown = questionPicks.length > 0 && !documentOnly;
  const libraryItems = library.response?.items;
  const paperPickable = useMemo(() => picksShown && documentsSection && activeTab?.file.extension === "chalklee" && viewerOwnerId === activeTab.file.fileId
    ? viewerController?.pickableQuestions?.() ?? [] : [],
  // The outline changes whenever questions are added, removed or renumbered.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [picksShown, documentsSection, activeTab?.file.fileId, viewerOwnerId, viewerController, outline]);
  const pickAll = !picksShown ? null : libraryPlace
    ? (() => {
      const rest = (libraryItems ?? []).filter(item => !libraryCopyKeys(item).some(key => pickedKeys.has(key)));
      return rest.length ? { count: rest.length, title: `选择列出的全部 ${libraryItems!.length} 题` } : null;
    })()
    : (() => {
      const rest = paperPickable.filter(question => !pickedKeys.has(pickKey(activeTab!.file.path, question.id)));
      return rest.length ? { count: rest.length, title: `选择本文档的全部 ${paperPickable.length} 题` } : null;
    })();
  const pickInsertInto = questionInsertTarget.title && activeTab && questionPicks.some(item => item.path !== activeTab.file.path) ? questionInsertTarget.title : null;
  // Where the questions taken out are listed, the bar puts them back; everywhere else it takes them out.
  const pickRestores = libraryPlace && library.selection.scope === "removed";
  async function setPickedRemoved() {
    const picks = questionPicks;
    if (!picks.length || !questionRemovals || pickBusy) return;
    setPickBusy(true);
    try {
      if (await questionRemovals.set(picks, !pickRestores)) setQuestionPicks([]);
    } finally { setPickBusy(false); }
  }
  const pickBar = picksShown ? (
    <QuestionPickBar
      count={questionPicks.length}
      documents={pickedIdsByPath.size}
      pickAll={pickAll}
      insertInto={pickInsertInto}
      removal={questionRemovals ? pickRestores ? "restore" : "remove" : null}
      busy={pickBusy || insertingQuestions}
      onPickAll={() => {
        if (libraryPlace) pickLibraryQuestions(libraryItems ?? []);
        else if (activeTab) {
          const path = activeTab.file.path, document = withoutDocumentExtension(activeTab.file.name);
          setQuestionPicks(current => addPicked(current, paperPickable.map(question => ({ path, questionId: question.id, label: question.label, document }))));
        }
      }}
      onAsk={askAboutPicked}
      onBasket={() => void basketPickedQuestions()}
      onInsert={() => void insertPickedQuestions()}
      onRemoval={() => void setPickedRemoved()}
      onCompose={() => void composePickedPaper()}
      onClear={() => setQuestionPicks([])}
    />
  ) : null;
  const sourceConversionStatus = currentSourceConversion?.status;
  const sourceFile = activeTab ? workspaceIndex.byPath.get(activeTab.file.path) : undefined;
  const sourceNotNeeded = Boolean(sourceFile?.noConversion);
  const sourceResultFile = currentSourceConversion?.result ? workspaceIndex.byPath.get(currentSourceConversion.result.file.path) : undefined;
  // A note that reads like a paper, not yet converted as it is, is worth offering to convert.
  // A skill often carries sample questions; it is a way of working, not a paper to convert.
  const activeMarkdownConversion = activeTab && isMarkdownKind(activeTab.file.extension) ? markdownConversionOf(activeTab) : undefined;
  const paperNote = !!activeTab && !activeTab.file.skill && paperNotes[activeTab.file.path] === true && activeMarkdownConversion?.state === "idle";
  const activeMarkdownOffer = !!activeTab && markdownOffersConversion(activeTab);
  const assistantSuggestionHints = useMemo(() => ({
    convertible: workspaceConvertible,
    paperNote,
    sourceConversion: !sourceConversionStatus ? sourceNotNeeded ? "not-needed" as const : null
      : ["queued", "preparing", "running", "saving"].includes(sourceConversionStatus) ? "converting" as const
        : currentSourceConversion?.result && (sourceConversionStatus === "completed" || sourceConversionStatus === "drafted") ? "converted" as const : null
  }), [workspaceConvertible, sourceConversionStatus, currentSourceConversion?.result, sourceNotNeeded, paperNote]);
  // First-run tips point at the control for the next thing to do, wherever the teacher is: the folder, an original, a ChalkLee.
  const workspaceHasChalkLee = workspaceIndex.files.some(file => file.extension === "chalklee");
  const tips = useFirstRunTips({ enabled: !documentOnly, settled: !workspaceLoading, hasChalkLee: workspaceHasChalkLee });
  const tipFront = place !== "documents" || !activeTab ? null
    : activeTab.file.extension === "chalklee" ? "chalklee" as const
      : isOriginalKind(activeTab.file.extension) || activeMarkdownOffer ? "original" as const : null;
  const tipsSeen = tips.seen, tipsHaveWorkspace = Boolean(workspace), tipsHaveOriginals = workspaceConvertible > 0, tipsInSettings = settingsPage !== null, tipsInLibrary = place === "library";
  const tip = useMemo(() => tips.on ? currentTip({ loading: workspaceLoading, workspace: tipsHaveWorkspace, hasOriginals: tipsHaveOriginals, settingsOpen: tipsInSettings, active: tipFront, inLibrary: tipsInLibrary }, new Set(tipsSeen))
    : null, [tips.on, tipsSeen, workspaceLoading, tipsHaveWorkspace, tipsHaveOriginals, tipsInSettings, tipFront, tipsInLibrary]);
  const finishTips = tips.finish;
  useEffect(() => { if (tip === "done") finishTips(); }, [tip, finishTips]);
  const viewerControllerRef = useRef(viewerController);
  viewerControllerRef.current = viewerController;
  const describeAssistantSelection = useCallback(() => viewerControllerRef.current?.describeSelection?.() ?? null, []);
  const viewerOwnerIdRef = useRef(viewerOwnerId);
  viewerOwnerIdRef.current = viewerOwnerId;

  /** A workspace file by path; documents the assistant just created may not be in the tree yet. */
  async function findWorkspaceFile(filePath: string): Promise<WorkspaceFileNode> {
    const known = workspaceIndex.byPath.get(filePath);
    if (known) return known;
    const snapshot = await window.chalkLee.refreshWorkspace();
    if (snapshot.root.path !== workspaceRootRef.current) throw new Error("工作区已切换。");
    setWorkspace(snapshot);
    const file = workspaceEntries(snapshot.root).byPath.get(filePath);
    if (!file) throw new Error("文档不在当前工作区中。");
    return file;
  }

  async function revealAssistantFile(filePath: string, questionId?: string, page?: number) {
    const file = await findWorkspaceFile(filePath);
    const root = workspaceRootRef.current;
    if (workspace && root) setExpanded(current => new Set([...current, ...(findWorkspaceDirectoryTrail(workspace.root, file.path) ?? [])]));
    openFile(file);
    showPlaceRef.current("documents");
    if (questionId) setQuestionRevealRequest({ fileId: file.fileId, questionId });
    if (page) setSourcePageRequest({ fileId: file.fileId, page });
    return file;
  }

  function openAssistantDocument(candidate: string, questionId?: string) {
    const root = workspace?.root.path;
    if (!root) return;
    const filePath = /^([a-zA-Z]:[\\/]|[\\/])/.test(candidate) ? candidate : joinWorkspacePath(root, candidate.replace(/^\.\//, ""));
    void revealAssistantFile(filePath, questionId).catch(error => notify(errorMessage(error)));
  }

  async function handleAssistantUiAction(action: AssistantUiAction): Promise<unknown> {
    // What the teacher has open, for an external agent: nothing yet while the window is still loading, rather than a wait.
    if (action.action === "context") {
      if (!workspaceSnapshotRef.current) return null;
      return { ...assistantContext, selection: assistantContext.activeDocument?.kind === "chalklee" ? describeAssistantSelection() : null } satisfies AssistantUiContext;
    }
    // A request can arrive as the window opens (an agent's call may have just launched ChalkLee); wait for the workspace it acts on.
    if (action.action !== "plugin-review" && action.action !== "assistant-draft") {
      await waitUntil(() => Boolean(workspaceSnapshotRef.current), 20_000, "工作区还没有载入完成，请稍后重试。");
    }
    if (action.action === "open") {
      const file = await revealAssistantFile(action.path, action.questionId, action.page);
      return { path: file.path };
    }
    if (action.action === "file") {
      let mutation: WorkspaceFileMutation | undefined;
      const track = (operation: () => Promise<WorkspaceFileMutation>) => async () => (mutation = await operation());
      const directory = action.directory ?? "";
      if (action.operation === "rename") await mutateTreeEntry(action.path, false, track(() => window.chalkLee.renameWorkspaceEntry(action.path, action.name ?? "")));
      else if (action.operation === "move") await mutateTreeEntry(action.path, false, track(() => window.chalkLee.transferWorkspaceEntry(action.path, directory, "cut")));
      else if (action.operation === "copy") await mutateTreeEntry(action.path, true, track(() => window.chalkLee.transferWorkspaceEntry(action.path, directory, "copy")));
      else await mutateTreeEntry(action.path, true, track(() => window.chalkLee.trashWorkspaceEntry(action.path)));
      return { kind: mutation?.kind, targetPath: mutation?.targetPath };
    }
    if (action.action === "combine") {
      const result = action.operation === "merge"
        ? await combineTreeEntries("merge", () => window.chalkLee.mergeWorkspaceEntries(action.paths, action.name))
        : await combineTreeEntries("split", () => window.chalkLee.splitWorkspaceEntry(action.path, action.parts));
      if (!result) throw new Error("工作区已切换。");
      return { created: result.created };
    }
    if (action.action === "assistant-draft") {
      askAssistant(action.text, { draft: true });
      return null;
    }
    if (action.action === "plugin-review") return pluginCenter.requestReview(action.review);
    if (action.action === "conversion-mark") {
      await setOriginalConversionNeeded(action.path, action.needed);
      return { needed: action.needed };
    }
    if (action.action === "conversion-delete") {
      const removed = await deleteConversion(action.id);
      if (!removed) throw new Error("工作区已切换，转换没有删除。");
      return removed;
    }
    if (action.action === "version") {
      // The same steps as the version list in document properties: save first, keep the current content as a version, reload.
      if (action.operation === "list") return window.chalkLee.listDocumentVersions(action.path);
      if (!action.versionId) throw new Error("请指定版本。");
      if (action.operation === "copy") {
        const file = await window.chalkLee.copyDocumentVersion(action.path, action.versionId);
        setWorkspace(await window.chalkLee.refreshWorkspace());
        return { path: file.path };
      }
      const tab = tabsRef.current.find(item => item.file.path === action.path);
      if (tab) await restoreDocumentVersion(tab, action.versionId);
      else {
        const release = await prepareWorkspaceEditors(action.path, true);
        try {
          const result = await window.chalkLee.restoreDocumentVersion(action.path, action.versionId, null);
          setWorkspace(current => {
            const node = current && findWorkspaceNode(current.root, action.path);
            return current && node?.kind === "file" ? updateWorkspaceFile(current, node.fileId, result) : current;
          });
        } finally { release(); }
      }
      return { restored: true };
    }
    if (action.action === "basket") {
      const root = workspace?.root.path;
      if (!root) throw new Error("请先打开工作区。");
      const current = questionBasketRef.current;
      const matches = (item: QuestionBasketItem, question: { path: string; questionId: string }) => item.questionId === question.questionId && basketItemPath(root, item) === question.path;
      if (action.operation === "list") return current.map(item => ({
        path: item.relativePath, questionId: item.questionId, status: item.status, document: item.entry?.documentTitle, number: item.entry?.number,
        stem: item.entry?.stem.slice(0, 120), insertedInto: item.insertedInto.length ? item.insertedInto : undefined
      }));
      if (action.operation === "clear") { persistQuestionBasket([]); return { count: 0 }; }
      const questions = action.questions ?? [];
      if (action.operation === "order") {
        // The named questions go first in the order given; the rest keep their places after them.
        const named = new Set<QuestionBasketItem>();
        for (const question of questions) {
          const item = current.find(candidate => matches(candidate, question));
          if (item) named.add(item);
        }
        const next = [...named, ...current.filter(item => !named.has(item))];
        persistQuestionBasket(next);
        return { ordered: named.size, count: next.length };
      }
      if (action.operation === "remove") {
        const next = current.filter(item => !questions.some(question => matches(item, question)));
        persistQuestionBasket(next);
        return { removed: current.length - next.length, count: next.length };
      }
      const additions: QuestionBasketItem[] = [];
      const skipped: string[] = [];
      for (const question of questions) {
        if (current.some(item => matches(item, question)) || additions.some(item => item.entry?.path === question.path && item.questionId === question.questionId)) continue;
        const entry = await window.chalkLee.readQuestionBankEntry(question.path, question.questionId).catch(() => null);
        if (!entry) { skipped.push(question.questionId); continue; }
        additions.push({ relativePath: entry.relativePath, questionId: question.questionId, contentHash: entry.contentHash, addedAt: Date.now(), insertedInto: [], status: "ready", entry });
      }
      const next = [...questionBasketRef.current, ...additions];
      if (additions.length) persistQuestionBasket(next);
      return { added: additions.length, ...(skipped.length ? { skipped, note: "这些题目尚未保存到文件或已不存在" } : {}), count: next.length };
    }
    if (action.action === "figures") {
      const file = await revealAssistantFile(action.path);
      if (file.extension !== "chalklee") throw new Error("只能重画 ChalkLee 文档里的题图。");
      await waitUntil(() => activeTabIdRef.current === file.fileId && viewerOwnerIdRef.current === file.fileId && Boolean(viewerControllerRef.current?.figures),
        20_000, "文档未能及时打开，请稍后重试。");
      return viewerControllerRef.current!.figures!(action.request);
    }
    // insert-bank-questions: the target opens so the insertion is visible and undoable.
    const file = await revealAssistantFile(action.path);
    if (file.extension !== "chalklee") throw new Error("只能插入到 ChalkLee 文档。");
    await waitUntil(() => activeTabIdRef.current === file.fileId && viewerOwnerIdRef.current === file.fileId && Boolean(viewerControllerRef.current?.insertQuestions),
      20_000, "文档未能及时打开，请稍后重试。");
    const results = await Promise.allSettled(action.questions.map(question => window.chalkLee.readQuestionSnapshot(question.path, question.questionId)));
    const snapshots = results.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
    if (!snapshots.length) throw new Error("这些题目都无法读取，可能尚未保存或已被删除。");
    const controller = viewerControllerRef.current;
    if (activeTabIdRef.current !== file.fileId || !controller?.insertQuestions) throw new Error("当前文档已切换，未插入题目。");
    const inserted = controller.insertQuestions(snapshots, action.replaceQuestionId ? { replaceId: action.replaceQuestionId }
      : action.afterQuestionId ? { afterId: action.afterQuestionId } : { atEnd: true });
    const root = workspace?.root.path;
    if (root) {
      const target = workspaceRelativePath(root, file.path);
      const insertedKeys = new Set(snapshots.map(snapshot => `${snapshot.location.relativePath}\u0000${snapshot.location.questionId}`));
      const basket = questionBasketRef.current;
      if (basket.some(item => insertedKeys.has(`${item.relativePath}\u0000${item.questionId}`))) {
        persistQuestionBasket(basket.map(item => insertedKeys.has(`${item.relativePath}\u0000${item.questionId}`)
          ? { ...item, insertedInto: [...item.insertedInto.filter(path => path !== target), target] } : item));
      }
    }
    return { inserted: inserted.inserted, skipped: action.questions.length - snapshots.length, questionIds: inserted.questionIds, ...(inserted.replaced ? { replaced: inserted.replaced } : {}) };
  }
  useAssistantUiActions(handleAssistantUiAction, !documentOnly);

  const [whiteboardEntry, setWhiteboardEntry] = useState<{ session: WhiteboardSession; onAfterClose?: () => void } | null>(null);
  const openWhiteboardSession = useCallback<OpenWhiteboardSession>((session, onAfterClose) => {
    setWhiteboardEntry({ session, onAfterClose });
  }, []);
  const openLibraryWhiteboard = useCallback((item: QuestionBankResult) => {
    setWhiteboardEntry({
      session: {
        source: "library",
        documentPath: item.path,
        documentTitle: item.documentTitle,
        questionId: item.questionId,
        questionNumber: item.number || undefined
      }
    });
  }, []);

  return (
    <QuestionBasketContext.Provider value={questionBasketControls}>
    <QuestionPickContext.Provider value={questionPickControls}>
    <QuestionRemovalContext.Provider value={questionRemovals}>
    <QuestionWhiteboardContext.Provider value={openWhiteboardSession}>
    <QuestionAssistantContext.Provider value={documentOnly ? null : askQuestionAssistant}>
    <LayoutSampleContext.Provider value={documentOnly ? null : layoutSamples}>
    <ChalkLeeInspectorContext.Provider value={questionInspector}>
    <ChalkLeePropertiesToggleContext.Provider value={propertiesToggle}>
    <main
      ref={appShellRef}
      className={`app-shell${documentOnly ? " document-only-shell" : ""}${resizingSidebar || resizingSourceSplit ? " is-resizing-pane" : ""}${!documentOnly && inspectorPreviewOpen && inspectorPreviewExplicitOpen ? " inspector-explicit-open" : ""}`}
      data-appearance={effectiveAppearance}
      data-appearance-mode={themePreference.mode}
      data-theme-color={themePreference.color}
    >
      {!documentOnly ? <header className="app-titlebar">
        <div className={`app-titlebar-left${sidebarVisible ? " is-open" : ""}`} style={sidebarVisible ? { width: sidebarWidths.left } : undefined}>
          <nav className="titlebar-places" aria-label="主要区域">
            <button type="button" className={`workspace-pane-toggle${place === "documents" ? " active" : ""}`} title="文档目录" aria-label="文档目录" aria-current={place === "documents" ? "page" : undefined} onClick={() => selectPlace("documents")}><RailSectionIcon section="documents" size={17} /></button>
            <button type="button" className={`workspace-pane-toggle${place === "library" ? " active" : ""}`} title="本地搜题" aria-label="本地搜题" aria-current={place === "library" ? "page" : undefined} onClick={() => selectPlace("library")}><RailSectionIcon section="library" size={17} /></button>
            <button type="button" className={`workspace-pane-toggle${place === "plugins" ? " active" : ""}`} title="插件中心" aria-label="插件中心" aria-current={place === "plugins" ? "page" : undefined} onClick={() => selectPlace("plugins")}><RailSectionIcon section="plugins" size={17} /></button>
          </nav>
          {/* The sidebar footer hides with the sidebar, so settings stays reachable up here. */}
          {!sidebarVisible ? <button type="button" className="workspace-pane-toggle" title={settingsButtonTitle} aria-label={settingsButtonTitle} aria-keyshortcuts="Meta+Comma" onClick={() => setSettingsPage("general")}>
            <Settings size={17} />
            {updateNoticeVersion ? <span className="activity-rail-dot" aria-hidden="true" /> : null}
          </button> : null}
          <button type="button" className="workspace-pane-toggle sidebar-visibility-toggle" title={sidebarVisible ? "收起左侧栏" : "展开左侧栏"} aria-label={sidebarVisible ? "收起左侧栏" : "展开左侧栏"} aria-expanded={sidebarVisible}
            onClick={() => sidebarVisible ? setSidebarOpen(false) : selectPlace(place)}>
            <PanelLeft size={17} aria-hidden="true">{sidebarVisible ? <path d="M5 3h4v18H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" fill="currentColor" stroke="none" /> : null}</PanelLeft>
          </button>
        </div>
        <div className="app-titlebar-tabs">
          <div
            className={`unified-tabs-region${tabReorder.preview ? " is-reordering" : ""}${tabScrollMetrics.scrollLeft > 0 ? " clip-start" : ""}${tabScrollMetrics.scrollLeft + tabScrollMetrics.clientWidth < tabScrollMetrics.scrollWidth - 1 ? " clip-end" : ""}`}
            onClickCapture={tabReorder.onClickCapture}
            onWheel={(event) => {
              const scroller = tabStripRef.current;
              if (!scroller || scroller.scrollWidth <= scroller.clientWidth) return;
              const dominantDelta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
              if (!dominantDelta) return;
              const deltaUnit = event.deltaMode === WheelEvent.DOM_DELTA_LINE
                ? 16
                : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
                  ? scroller.clientWidth
                  : 1;
              event.preventDefault();
              scroller.scrollLeft += dominantDelta * deltaUnit;
            }}
          >
            <div ref={tabStripRef} className="unified-tabs-scroll" role="tablist" aria-label={libraryPlace ? "打开的搜题" : "打开的文档"}>
              {/* In 本地搜题 the strip holds the searches; the papers wait behind the library with their tabs. */}
              {pluginsPlace ? null : libraryPlace ? library.searches.map(search => {
                const current = search.id === library.currentSearchId;
                const title = library.titleOf(search);
                return (
                  <div
                    ref={current ? activeTabElementRef : undefined}
                    key={search.id}
                    data-tab-id={search.id}
                    className={`unified-document-tab search-tab ${current ? "active" : "secondary"}${tabReorder.preview?.id === search.id ? " is-dragging" : ""}`}
                    style={tabReorder.preview?.id === search.id ? { transform: `translateX(${tabReorder.preview.offset}px)` } : undefined}
                    role="tab"
                    aria-selected={current}
                    onPointerDown={tabReorder.onPointerDown}
                    onDragStart={event => event.preventDefault()}
                    onMouseDown={(event) => { if (event.button === 1) event.preventDefault(); }}
                    onAuxClick={(event) => {
                      if (event.button !== 1) return;
                      event.preventDefault();
                      library.closeSearches(other => other.id === search.id);
                    }}
                  >
                    <Search size={16} strokeWidth={1.8} aria-hidden="true" />
                    <button type="button" className="unified-tab-target" onClick={() => activateLibrarySearch(search.id)}>
                      <span data-overflow-tooltip={title}>{title}</span>
                    </button>
                    <button type="button" className="unified-tab-close" title={`关闭 ${title}`} aria-label={`关闭 ${title}`} onClick={() => library.closeSearches(other => other.id === search.id)}><X size={12} /></button>
                  </div>
                );
              }) : <>
              {tabs.map((tab) => {
                const active = tab.file.fileId === activeTabId;
                const current = active;
                const displayName = withoutDocumentExtension(tab.file.name);
                return (
                  <div
                    ref={active ? activeTabElementRef : undefined}
                    key={tab.viewId}
                    data-tab-id={tab.viewId}
                    className={`unified-document-tab ${current ? "active" : "secondary"}${tab.stale ? " stale" : ""}${tab.dirty ? " dirty" : ""}${tab.figures?.pending ? " has-review" : ""}${tabReorder.preview?.id === tab.viewId ? " is-dragging" : ""}`}
                    style={tabReorder.preview?.id === tab.viewId ? { transform: `translateX(${tabReorder.preview.offset}px)` } : undefined}
                    role="tab"
                    aria-selected={current}
                    onPointerDown={tabReorder.onPointerDown}
                    onDragStart={event => event.preventDefault()}
                    onMouseDown={(event) => {
                      if (event.button === 1) event.preventDefault();
                    }}
                    onAuxClick={(event) => {
                      if (event.button !== 1) return;
                      event.preventDefault();
                      closeTab(tab.file.fileId);
                    }}
                  >
                    {/* Wherever the teacher is, the tab tells which document is redrawing pictures and has drawings to check. */}
                    {tab.figures?.running ? <LoaderCircle size={16} className="unified-tab-working ai-import-spinner" aria-hidden="true" /> : <DocumentFileIcon kind={tab.file.extension} />}
                    <button type="button" className="unified-tab-target" onClick={() => activateTab(tab.file.fileId)}
                      title={tab.figures?.running ? `正在重画 ${tab.figures.running} 张题图` : undefined}>
                      <span data-overflow-tooltip={displayName}>{displayName}</span>
                      {tab.missing ? <small>不可用</small> : null}
                      {tab.dirty ? <small>未保存</small> : null}
                      {tab.figures?.pending ? <small className="is-review" title={`${tab.figures.pending} 张重画图待核对`}>待核对</small> : null}
                    </button>
                    <button type="button" className="unified-tab-close" title={`关闭 ${displayName}`} aria-label={`关闭 ${displayName}`} onClick={() => closeTab(tab.file.fileId)}><X size={12} /></button>
                  </div>
                );
              })}
              {blankTabOpen ? (
                <div
                  ref={!activeTab ? activeTabElementRef : undefined}
                  className={`unified-document-tab blank-document-tab ${!activeTab ? "active" : "secondary"}`}
                  role="tab"
                  aria-selected={!activeTab}
                  onMouseDown={(event) => { if (event.button === 1) event.preventDefault(); }}
                  onAuxClick={(event) => { if (event.button === 1) closeBlankTab(); }}
                >
                  <FileText size={16} strokeWidth={1.8} aria-hidden="true" />
                  <button type="button" className="unified-tab-target" onClick={showBlankTab}>
                    <span>新标签页</span>
                  </button>
                  <button type="button" className="unified-tab-close" title="关闭 新标签页" aria-label="关闭 新标签页" onClick={closeBlankTab}><X size={12} /></button>
                </div>
              ) : null}
              </>}
            </div>
            {tabReorder.preview?.dropLeft != null ? <span className="unified-tab-drop-indicator" style={{ left: tabReorder.preview.dropLeft }} aria-hidden="true" /> : null}
            {tabScrollMetrics.scrollWidth > tabScrollMetrics.clientWidth ? (
              <div
                className={`unified-tabs-scrollbar${tabScrollbarDragging ? " dragging" : ""}`}
                aria-hidden="true"
                onPointerDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  const scroller = tabStripRef.current;
                  if (!scroller) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  const thumbWidth = rect.width * scroller.clientWidth / scroller.scrollWidth;
                  const thumbTravel = Math.max(1, rect.width - thumbWidth);
                  const scrollTravel = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
                  const targetPosition = event.clientX - rect.left - thumbWidth / 2;
                  scroller.scrollLeft = Math.max(0, Math.min(thumbTravel, targetPosition)) * scrollTravel / thumbTravel;
                }}
              >
                <span
                  style={{
                    width: `${tabScrollMetrics.clientWidth / tabScrollMetrics.scrollWidth * 100}%`,
                    left: `${tabScrollMetrics.scrollLeft / tabScrollMetrics.scrollWidth * 100}%`
                  }}
                  onPointerDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    tabScrollbarDragRef.current = { startX: event.clientX, startScrollLeft: tabStripRef.current?.scrollLeft ?? 0 };
                    setTabScrollbarDragging(true);
                  }}
                  onPointerMove={moveTabScrollbar}
                  onPointerUp={stopTabScrollbarDrag}
                  onPointerCancel={stopTabScrollbarDrag}
                />
              </div>
            ) : null}
          </div>
          {pluginsPlace ? null : libraryPlace
            ? <button type="button" className="unified-add-tab unified-new-tab" title="新建搜题" aria-label="新建搜题" onClick={openLibrarySearch}><Plus size={17} /></button>
            : <button type="button" className="unified-add-tab unified-new-tab" title="新标签页" aria-label="新标签页" onClick={showBlankTab}><Plus size={17} /></button>}
          <div ref={tabMenuRef} className="unified-tab-menu-anchor" style={pluginsPlace ? { display: "none" } : undefined}>
            <button
              ref={tabMenuTriggerRef}
              type="button"
              className={`unified-add-tab unified-tab-menu-trigger${tabMenuOpen ? " active" : ""}`}
              title="标签页操作"
              aria-label="标签页操作"
              aria-haspopup="menu"
              aria-expanded={tabMenuOpen}
              onClick={() => setTabMenuOpen((open) => !open)}
            >
              <ChevronDown size={17} />
            </button>
            {tabMenuOpen && libraryPlace ? (
              <SearchTabMenu
                searches={library.searches}
                currentId={library.currentSearchId}
                titleOf={library.titleOf}
                onActivate={(id) => { activateLibrarySearch(id); setTabMenuOpen(false); }}
                onClose={(id) => library.closeSearches(search => search.id === id)}
                onCloseOthers={() => library.closeSearches(search => search.id !== library.currentSearchId)}
                onCloseAll={() => { library.closeSearches(() => true); setTabMenuOpen(false); }}
              />
            ) : tabMenuOpen ? (
              <TabManagerMenu
                tabs={tabs}
                activeTabId={activeTabId}
                recentFiles={recentFiles}
                onActivate={(fileId) => {
                  activateTab(fileId);
                  showPlace("documents");
                  setTabMenuOpen(false);
                }}
                onClose={closeTab}
                onCloseOthers={() => closeTabs((tab) => tab.file.fileId !== activeTabId)}
                onCloseSaved={() => closeTabs((tab) => isSavedTab(tab))}
                onCloseAll={() => closeTabs(() => true)}
                onOpenRecent={(file) => {
                  openFile(file);
                  showPlace("documents");
                  setTabMenuOpen(false);
                }}
              />
            ) : null}
          </div>
        </div>
        <div className={`app-titlebar-right${inspectorVisible ? " is-open" : ""}`} style={inspectorVisible ? { width: rightWidth } : undefined}>
          <button type="button" className="workspace-pane-toggle sidebar-visibility-toggle" title={inspectorVisible ? "收起右侧栏" : "展开右侧栏"} aria-label={inspectorVisible ? "收起右侧栏" : "展开右侧栏"} aria-expanded={inspectorVisible}
            onClick={() => inspectorVisible ? hideRightPane() : pluginsPlace && rightPanel === "inspector" ? selectRightPanel("assistant") : showRightPane()}>
            <PanelRight size={17} aria-hidden="true">{inspectorVisible ? <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4Z" fill="currentColor" stroke="none" /> : null}</PanelRight>
          </button>
          <nav className="titlebar-panels" aria-label="右侧栏">
            {pluginsPlace ? null : <button type="button" className={`workspace-pane-toggle${propertiesShown ? " is-on" : ""}`}
              title={propertiesRailLabel} aria-label={propertiesRailLabel} aria-pressed={propertiesShown}
              onClick={() => selectRightPanel("properties")}><SlidersHorizontal size={17} /></button>}
            <button type="button" className={`workspace-pane-toggle${basketShown ? " is-on" : ""}`}
              title={questionBasket.length ? `选题篮（${questionBasket.length} 题）` : "选题篮"}
              aria-label={questionBasket.length ? `选题篮，${questionBasket.length} 题` : "选题篮"} aria-pressed={basketShown}
              onClick={() => selectRightPanel("basket")}>
              <RailSectionIcon section="basket" size={17} />
              {questionBasket.length ? <span key={questionBasket.length} className="activity-rail-badge" aria-hidden="true">{questionBasket.length > 99 ? "99+" : questionBasket.length}</span> : null}
            </button>
            <ConversionTasksToggle tasks={conversionTasks} shown={tasksShown} onClick={() => selectRightPanel("tasks")} />
            <button type="button" className={`workspace-pane-toggle activity-rail-assistant${assistantShown ? " is-on" : ""}${assistantStatus ? ` is-${assistantStatus}` : ""}`}
              title={assistantStatus === "waiting" ? "ChalkLee AI：等待你确认" : assistantStatus === "working" ? "ChalkLee AI：正在处理" : "ChalkLee AI"}
              aria-label={assistantStatus === "waiting" ? "ChalkLee AI，等待你确认" : assistantStatus === "working" ? "ChalkLee AI，正在处理" : "ChalkLee AI"} aria-pressed={assistantShown}
              onClick={() => selectRightPanel("assistant")}>
              <RailSectionIcon section="ai" size={16} />
              {assistantStatus === "waiting" ? <span className="activity-rail-dot" aria-hidden="true" /> : null}
            </button>
          </nav>
        </div>
      </header> : null}

      <section ref={productBodyRef} className="app-body">
        {!documentOnly ? <div className="workspace-left-column" style={{ width: sidebarWidths.left, display: sidebarVisible ? undefined : "none" }}>
          {documentsSection && (sidebarOpen || resizingSidebar === "left") ? (
            <aside className="complete-sidebar document-sidebar">
              {treeFilterShown && workspace ? <div className="document-sidebar-toolbar sidebar-pane-header is-filtering" role="search">
                <label className="workspace-tree-filter">
                  <Search className="search-field-icon" size={15} aria-hidden="true" />
                  <input ref={treeFilterInputRef} type="search" value={query} placeholder="搜索文件名和备注" aria-label="搜索文件名和备注"
                    autoComplete="off" spellCheck={false} onChange={event => setQuery(event.target.value)}
                    onFocus={() => setTreeFilterOpen(true)} onBlur={() => { if (document.hasFocus()) setTreeFilterOpen(false); }}
                    onKeyDown={event => { if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.preventDefault(); closeTreeFilter(); } }} />
                  <button type="button" className="question-bank-icon-button" title="清除筛选" aria-label="清除筛选" onClick={closeTreeFilter}><X size={13} /></button>
                </label>
              </div> : <div className="document-sidebar-toolbar sidebar-pane-header" aria-label="目录操作">
                {renderWorkspaceSwitcher(true)}
                <div className="sidebar-pane-actions">
                  <button type="button" title="新建 ChalkLee（⌘N）" aria-label="新建 ChalkLee" disabled={!workspace || creatingEntry} onMouseDown={event => event.preventDefault()} onClick={() => startTreeCreation("chalklee")}><FilePlus2 size={15} /></button>
                  <button type="button" title="新建文件夹" aria-label="新建文件夹" disabled={!workspace || creatingEntry} onMouseDown={event => event.preventDefault()} onClick={() => startTreeCreation("directory")}><FolderPlus size={15} /></button>
                  <WorkspaceSortMenu sort={treeSort} disabled={!workspace} onChange={setTreeSort} />
                  <button
                    type="button"
                    title={anyTreeDirectoryExpanded ? "全部折叠" : "全部展开"}
                    aria-label={anyTreeDirectoryExpanded ? "全部折叠" : "全部展开"}
                    disabled={!workspace || treeDirectoryPaths.length === 0}
                    onClick={toggleAllDirectories}
                  >
                    {anyTreeDirectoryExpanded ? <ListChevronsDownUp size={15} /> : <ListChevronsUpDown size={15} />}
                  </button>
                  <button ref={treeFilterToggleRef} type="button" title="搜索文件名和备注（⌘K）" aria-label="搜索文件名和备注" aria-keyshortcuts="Meta+K" disabled={!workspace} onClick={openTreeFilter}><Search size={15} /></button>
                </div>
              </div>}
              {workspace ? (
                <>
                  {organizeNotice ? <OrganizeNotice key={organizeNotice.id} record={organizeNotice} onUndo={() => undoOrganizeNotice(organizeNotice)} onDismiss={() => setOrganizeNotice(null)} /> : null}
                  {importedTargets ? <ImportedOriginalsNotice count={importedTargets.start.length} onDismiss={() => setImportedEntries(null)}
                    onConvert={() => { setImportedEntries(null); convertTargets(importedTargets); }} /> : null}
                  <WorkspaceTree root={workspace.root} expanded={expanded} activePath={replacingTab?.path ?? activeTab?.file.path ?? null} query={query} notes={documentNotes} sort={treeSort} revealRequest={treeRevealRequest}
                    creationControls={treeCreation ? { creation: treeCreation, onCreate: createTreeEntry, onCancel: () => setTreeCreation(null) } : undefined}
                    renameControls={treeRename ? { ...treeRename, onRename: async name => { await mutateTreeEntry(treeRename.node.path, false, () => window.chalkLee.renameWorkspaceEntry(treeRename.node.path, name)); }, onCancel: () => setTreeRename(null) } : undefined}
                    fileActions={workspaceContextActions.fileActions}
                    onSelectPath={setTreeSelectedPath} onToggle={toggleDirectory} onOpen={workspaceContextActions.onOpen}
                    onCreate={workspaceContextActions.onCreate} onRefresh={workspaceContextActions.onRefresh}
                    onReveal={workspaceContextActions.onReveal} onCopyPath={workspaceContextActions.onCopyPath} onSwitchWorkspace={workspaceContextActions.onSwitchWorkspace} conversion={workspaceContextActions.conversion} convertingPaths={convertingTreePaths} redrawingPaths={redrawingTreePaths}
                    onImport={(paths, directoryPath) => { void importTreeEntries(paths, directoryPath).catch(error => notify(errorMessage(error))); }} />
                </>
              ) : (
                <div className="app-sidebar-empty"><FolderOpen size={28} /><span>打开一个本地文件夹开始</span><button type="button" onClick={() => void chooseWorkspaceFolder()}>打开文件夹</button></div>
              )}
            </aside>
          ) : null}
          {libraryMounted ? (
            <aside className="complete-sidebar question-library-sidebar" style={{ display: libraryPlace && (sidebarOpen || resizingSidebar === "left") ? undefined : "none" }}>
              <Suspense fallback={<LoadingState label="正在打开标签…" />}>
                <QuestionTagTreePanel library={library} notify={notify} workspaceSwitcher={renderWorkspaceSwitcher(false)}
                  onAskAssistant={documentOnly ? undefined : askAssistant} />
              </Suspense>
            </aside>
          ) : null}
          {pluginsPlace && (sidebarOpen || resizingSidebar === "left") ? <PluginCenterSidebar plugins={pluginCenter.plugins} removedBuiltins={pluginCenter.removedBuiltins} selectedId={pluginCenter.selectedId} onSelect={pluginCenter.setSelectedId}
            onImport={pluginCenter.importPackage} onImportFile={pluginCenter.importFile} onOpenFolder={pluginCenter.openFolder} onCreate={() => askAssistant("帮我做一个插件：", { draft: true })}
            onShare={pluginCenter.share} onRemove={pluginCenter.setRemoving} /> : null}
          <footer className="workspace-left-footer">
            <button type="button" className="workspace-brand" title={aboutBrandTitle} aria-label={aboutBrandTitle} onClick={() => setSettingsPage("about")}>
              <img src={themedLogoSource} alt="" draggable={false} />
            </button>
            <div ref={themeMenuRef} className="complete-theme-menu-anchor">
              <button
                ref={themeMenuTriggerRef}
                type="button"
                className={`workspace-footer-button complete-theme-trigger${themeMenuOpen ? " active" : ""}`}
                title="更换外观"
                aria-label="更换外观"
                aria-haspopup="menu"
                aria-expanded={themeMenuOpen}
                onClick={() => setThemeMenuOpen((open) => !open)}
              >
                <Palette size={17} />
              </button>
              {themeMenuOpen ? (
                <ThemeMenu
                  activeMode={themePreference.mode}
                  activeColor={themePreference.color}
                  appearance={effectiveAppearance}
                  onModeSelect={selectThemeMode}
                  onColorSelect={selectThemeColor}
                />
              ) : null}
            </div>
            <button type="button" className="workspace-footer-button" title={settingsButtonTitle} aria-label={settingsButtonTitle} aria-keyshortcuts="Meta+Comma" onClick={() => setSettingsPage("general")}>
              <Settings size={17} />
              {updateNoticeVersion ? <span className="workspace-update-dot" aria-hidden="true" /> : null}
            </button>
          </footer>
        </div> : null}
        {!documentOnly ? <PaneResizer
          side="left"
          collapsed={!sidebarVisible}
          width={sidebarWidths.left}
          min={SIDEBAR_LIMITS.left.min}
          max={SIDEBAR_LIMITS.left.max}
          collapseThreshold={SIDEBAR_COLLAPSE_THRESHOLDS.left}
          onResize={(width) => resizeSidebar("left", width)}
          onResizePreview={(width) => previewSidebarWidth("left", width)}
          onCollapsePreview={(collapsed) => previewSidebarCollapse("left", collapsed)}
          onCollapse={(restoreWidth) => {
            setSidebarWidths((current) => ({ ...current, left: restoreWidth }));
            setSidebarOpen(false);
          }}
          onExpand={() => expandSidebar("left")}
          onReset={() => resetSidebar("left")}
          onResizeStart={startSidebarResize}
          onResizeEnd={endSidebarResize}
        /> : null}

        {libraryMounted ? (
          <section className="unified-document-frame question-library-frame" style={{ display: libraryPlace ? undefined : "none" }}>
            <Suspense fallback={<LoadingState label="正在打开题库…" />}>
              <QuestionLibraryView library={library} active={libraryPlace} focusRequest={questionBankFocus} basket={questionBasket}
                tagSidebarVisible={sidebarVisible}
                onToggleTagSidebar={() => { if (sidebarVisible) setSidebarOpen(false); else { setSidebarOpen(true); if (inspectorNarrow) setInspectorOpen(false); } }}
                onToggleBasket={toggleQuestionInBasket} onOpenPaper={locateQuestion} onAskSimilar={askLibrarySimilar} onOpenWhiteboard={openLibraryWhiteboard}
                pickedKeys={pickedKeys} onTogglePick={toggleLibraryPick} onPickMany={pickLibraryQuestions} onClearPicks={() => setQuestionPicks([])}
                onSaveNote={async (item, note) => { await saveQuestionAttributes(item, { note }); }}
                onShowSources={item => { library.select(item); setRightPanel("inspector"); showRightPane(); setExpandSourcesRequest(value => value + 1); }} />
            </Suspense>
            {libraryPlace ? pickBar : null}
          </section>
        ) : null}
        {pluginsPlace || pluginCenterVisited ? (
          /* Stays mounted once opened, so a timer or a half-done task in a plugin survives a look at the paper. */
          <section className="unified-document-frame plugin-center-frame" style={pluginsPlace ? undefined : { display: "none" }}>
            <PluginCenterView plugins={pluginCenter.plugins} removedBuiltins={pluginCenter.removedBuiltins} selectedId={pluginCenter.selectedId} documentPath={activeTab?.file.extension === "chalklee" ? activeTab.file.path : null}
              onReapprove={pluginCenter.reapprove} onRestore={pluginCenter.restoreBuiltin} onImportFile={pluginCenter.importFile} />
          </section>
        ) : null}
        {pluginCenter.review ? <PluginReviewDialog review={pluginCenter.review.review} onConfirm={() => pluginCenter.answerReview(true)} onCancel={() => pluginCenter.answerReview(false)} /> : null}
        {pluginCenter.removing ? <PluginRemoveDialog plugin={pluginCenter.removing} onConfirm={pluginCenter.confirmRemove} onCancel={() => pluginCenter.setRemoving(null)} /> : null}
        <section
          ref={documentFrameRef}
          className={`unified-document-frame${besideShown && sourceCaptureActive ? " is-source-framing" : ""}`}
          style={{ ...(libraryPlace || pluginsPlace ? { display: "none" } : {}), ...(besideShown ? { flexGrow: activeSplitRatio, flexBasis: 0 } : {}) }}
        >
          <section className="unified-document-content">
            {activeTab || tabs.length ? (
              <section className="document-workspace-shell unified-source-workspace">
                {!activeTab ? startPage : null}
                {/* A note saves as the teacher types, which is no reason to start the banner over. */}
                {activeTab && !documentOnly && (isOriginalKind(activeTab.file.extension) || activeMarkdownOffer) ? <SourceConversionBanner key={activeMarkdownOffer ? activeTab.file.path : `${activeTab.file.path}:${activeTab.loadedModifiedAt}`} file={{ ...activeTab.file, modifiedAt: activeTab.loadedModifiedAt ?? activeTab.file.modifiedAt,
                  noConversion: sourceFile?.noConversion, partConversion: sourceFile?.partConversion }} task={currentSourceConversion}
                  pageCount={activeTab.file.extension === "pdf" && viewerOwnerId === activeTab.file.fileId ? previewState.pageCount : 0}
                  scanned={activeTab.file.extension === "pdf" && viewerOwnerId === activeTab.file.fileId && !!previewState.scanned} ocrMissing={ocrMissing} topUp={conversionTopUp}
                  onSetUpOcr={() => { ocrReturnRef.current = activeTab.file.path; setSettingsAiSection("ocr"); setSettingsPage("ai"); }}
                  askPart={partAskedFor === activeTab.file.path} onPartAsked={() => setPartAskedFor(undefined)}
                  onSetConversionNeeded={needed => setOriginalConversionNeeded(activeTab.file.path, needed)}
                  resultAvailable={!currentSourceConversion?.result || !workspace || workspace.scannedAt < (currentSourceConversion.finishedAt ?? 0)
                    || Boolean(sourceResultFile && !sourceResultFile.unreadable)}
                  disabled={activeTab.loading || !activeTab.content || activeTab.stale || activeTab.missing} conversionModel={conversionModel} conversionModelId={conversionModelId}
                  onSetUpAgent={() => setSettingsPage("mcp")} onChooseModel={() => setSettingsPage("ai")}
                  onStart={startSavedConversion} onConvertByRules={() => openRulesPanel(activeTab.file.path)}
                  onResume={resumeConversion} onStop={id => window.chalkLee.stopConversion(id)} onOpenResult={task => void openConversionTask(task, "result")}
                  onProofread={proofreadConversion} onSkipProofread={skipProofread}
                  onOpenDocument={documentPath => { const file = workspaceIndex.byPath.get(documentPath); if (file) openFile(file); else notify("找不到转换后的文档，请刷新目录后重试"); }}
                  onCheckConnection={async () => externalConnectionOf(await window.chalkLee.getMcpSettings())}
                  onCopyInstruction={resume => window.chalkLee.copyConversionInstruction(activeTab.file.path, resume)}
                  onEnableConnection={async () => externalConnectionOf(await window.chalkLee.setMcpEnabled(true))} /> : null}
                {activeTab && (activeTab.file.extension !== "chalklee" && !isMarkdownKind(activeTab.file.extension) || activeTab.loading || activeTab.error || !activeTab.content) ? (
                  <SourceChangeBanner tab={activeTab} onReload={() => reloadTab(activeTab)} />
                ) : null}
                {/* The blank tab keeps the other editors mounted, with their unsaved edits and undo history. */}
                <div className="document-preview-scroll app-preview-scroll" style={activeTab ? undefined : { display: "none" }}>
                  <section className="app-viewer-host">
                    {tabs.map((tab) => (
                      <DocumentPreviewPane
                        key={`${tab.viewId}:${tab.loadRevision}`}
                        tab={tab}
                        active={tab.file.fileId === activeTabId}
                        showToolbar={!documentOnly && !(tab === activeTab ? activeMarkdownOffer : markdownOffersConversion(tab))}
                        readOnly={markdownConverted(tab)}
                        sourceCompare={tab === activeTab ? activeSourceCompare : undefined}
                        markdownConversion={tab === activeTab ? activeMarkdownConversion : undefined}
                        onMarkdownPaper={handleMarkdownPaper}
                        banner={tab === activeTab && (tab.stale || proofreadTask || unfinishedTask)
                          && (tab.file.extension === "chalklee" || isMarkdownKind(tab.file.extension)) ? <>
                          <SourceChangeBanner tab={tab} onReload={() => reloadTab(tab)} />
                          {proofreadTask ? <ProofreadBanner key={proofreadTask.id} task={proofreadTask} onProofread={proofreadConversion} onSkip={skipProofread} onStop={id => window.chalkLee.stopConversion(id)}
                            onAcknowledge={id => window.chalkLee.acknowledgeProofread(id)} /> : null}
                          {unfinishedTask ? <ConversionUnfinishedBanner key={unfinishedTask.id} task={unfinishedTask} model={conversionModelId} topUp={conversionTopUp} onContinue={resumeConversion} onConvertPart={convertPart} onStop={id => window.chalkLee.stopConversion(id)}
                            onAcknowledge={id => window.chalkLee.acknowledgeUnfinishedConversion(id)} onChooseModel={() => setSettingsPage("ai")}
                            onReview={(id, key, checked) => window.chalkLee.reviewConversionFollowUp(id, key, checked)}
                            onReveal={place => viewerController?.revealConversionPlace?.(place)}
                            onCurrentPlace={handleFollowUpPlace}
                            sourceShown={besideShown}
                            onOpenSource={place => {
                              // A place on the answer file converted with the paper is shown on that file.
                              const joined = place.sourceId?.startsWith("joined_") ? unfinishedTask.joined?.[Number(place.sourceId.slice(7)) - 1]?.source : undefined;
                              const kept = joined ?? unfinishedTask.source;
                              const file = workspaceOriginalOf(workspaceIndex.files, activeTab.file.path, kept.name) ?? workspaceIndex.byPath.get(kept.path) ?? kept;
                              openSourceBeside(activeTab, file, place, place);
                            }}
                            onAsk={documentOnly || !workspace ? undefined : (text, follow) => askAssistant(text, { follow: { ...follow, document: workspaceRelativePath(workspace.root.path, tab.file.path) } })}
                            fixing={fixingPlaces}
                            missing={conversionPlaceMissing}
                            onFrame={documentOnly || !workspace ? undefined : (place, key) => {
                              // Framed on the document beside its original, PDF, Word or Markdown, the teacher sees what goes to ChalkLee AI and can put it right.
                              const joined = place.sourceId?.startsWith("joined_") ? unfinishedTask.joined?.[Number(place.sourceId.slice(7)) - 1]?.source : undefined;
                              const kept = joined ?? unfinishedTask.source;
                              const file = workspaceOriginalOf(workspaceIndex.files, activeTab.file.path, kept.name) ?? workspaceIndex.byPath.get(kept.path) ?? kept;
                              if (!isConvertibleKind(file.extension) || isLatexKind(file.extension) || !(besideShown && sourceBeside?.tab.file.fileId === file.fileId) && !fitsBeside(file)) return false;
                              // Framing brings the place into sight on the document itself; going to it there as well would
                              // take the caret from the box's note.
                              openSourceBeside(activeTab, file, place);
                              setSourceCaptureActive(true);
                              // A question not converted is framed on the original alone, so its note says which it is.
                              const note = place.question && conversionPlaceMissing(place) ? `第 ${place.question} 题没有转换出来，补上这道题` : place.reason;
                              setFollowUpFrame({ item: place, key, note, seq: ++followUpFrameSeq.current });
                              return true;
                            }} /> : null}
                        </> : null}
                        onActiveRuntime={handleActivePreviewRuntime}
                        onRetry={readTab}
                        onDirtyChange={handleChalkLeeDirtyChange}
                        onSaved={handleChalkLeeSaved}
                        onFigureActivity={handleFigureActivity}
                        onOpenAiSettings={openAiSettings}
                        onOpenConnectionSettings={openConnectionSettings}
                      />
                    ))}
                    {replacingTab ? <div className="document-opening-cover"><LoadingState label="正在打开文档…" /></div> : null}
                  </section>
                </div>
              </section>
            ) : (
              documentOnly ? (workspaceLoading ? <LoadingState label="正在打开文档…" /> : <ErrorState message={workspaceError ?? "尚未打开工作区，请先在 ChalkLee 中打开文档所在的文件夹。"} onRetry={() => window.location.reload()} />)
                : startPage
            )}
            {!documentOnly && activeTab ? <DocumentViewControls file={activeTab.file} state={previewState} controller={viewerController} /> : null}
            {documentsSection ? pickBar : null}
            {!documentOnly && (activeTab?.file.extension === "chalklee" || isMarkdownKind(activeTab?.file.extension ?? "")) ? <QuestionRail scroller={viewerController?.scrollElement?.() ?? null} outline={outline}
              basketQuestionIds={basketQuestionIds} currentQuestionId={inspectorTarget?.questionId ?? null}
              onOutline={item => viewerController?.goToOutline(item.target)} /> : null}
          </section>
        </section>
        {besideShown && sourceBeside ? (
          <SplitPaneResizer
            ratio={activeSplitRatio}
            measureTotalWidth={() => (documentFrameRef.current?.getBoundingClientRect().width ?? 0) + (sourceFrameRef.current?.getBoundingClientRect().width ?? 0)}
            onPreview={ratio => {
              if (documentFrameRef.current) documentFrameRef.current.style.flexGrow = String(ratio);
              if (sourceFrameRef.current) sourceFrameRef.current.style.flexGrow = String(1 - ratio);
            }}
            onCommit={ratio => {
              setSourceSplitRatio(ratio);
              saveSourceSplitRatio(ratio);
            }}
            onReset={() => {
              setSourceSplitRatio(SOURCE_SPLIT_DEFAULT);
              saveSourceSplitRatio(SOURCE_SPLIT_DEFAULT);
            }}
            onResizeStart={() => setResizingSourceSplit(true)}
            onResizeEnd={() => setResizingSourceSplit(false)}
          />
        ) : null}
        {besideShown && sourceBeside ? (
          <section
            ref={sourceFrameRef}
            className={`unified-document-frame source-beside-frame${sourceCaptureActive ? " is-source-framing" : ""}`}
            style={{ flexGrow: 1 - activeSplitRatio, flexBasis: 0 }}
            aria-label="原稿"
          >
            <header className="sidebar-pane-header source-beside-header">
              {activeSourceOriginalOptions && activeSourceOriginalOptions.files.has(sourceBeside.tab.file.fileId) && activeTab ? (
                <AppSelect
                  className="source-beside-file-select"
                  label="切换原稿"
                  title={sourceBeside.tab.file.name}
                  menuWidth="fit"
                  value={sourceBeside.tab.file.fileId}
                  options={activeSourceOriginalOptions.options}
                  renderOptionIcon={option => {
                    const file = activeSourceOriginalOptions.files.get(option.value);
                    return file ? <DocumentFileIcon kind={file.extension} /> : null;
                  }}
                  triggerIcon={<>
                    <DocumentFileIcon kind={sourceBeside.tab.file.extension} />
                    <strong>{sourceBeside.tab.file.name}</strong>
                    <ChevronDown size={12} aria-hidden="true" />
                  </>}
                  onChange={fileId => {
                    const file = activeSourceOriginalOptions.files.get(fileId);
                    if (file) openSourceBeside(activeTab, file, {});
                  }}
                />
              ) : <>
                <DocumentFileIcon kind={sourceBeside.tab.file.extension} />
                <strong title={sourceBeside.tab.file.name}>{sourceBeside.tab.file.name}</strong>
              </>}
              <span className="sidebar-pane-actions">
                {!isLatexKind(sourceBeside.tab.file.extension) ? (
                  <button
                    type="button"
                    className="source-beside-link-trigger"
                    aria-pressed={sourceScrollLinked}
                    aria-label="一起滚动"
                    title={sourceScrollLinked ? "一起滚动：滚动或点击一边，另一边跟着到同一处" : "一起滚动：已关闭，两边各自滚动"}
                    onClick={() => setSourceScrollLinked(linked => !linked)}
                  >
                    <Link2 size={14} aria-hidden="true" />
                    <span>一起滚动</span>
                  </button>
                ) : null}
                {!isLatexKind(sourceBeside.tab.file.extension) ? (
                  <button
                    type="button"
                    className="source-beside-capture-trigger"
                    aria-pressed={sourceCaptureActive}
                    disabled={sourceBeside.tab.loading || Boolean(sourceBeside.tab.error) || (besideRuntime?.state.pageCount ?? 0) === 0}
                    title="框选原稿修正识别，或截图插入文档"
                    onClick={() => setSourceCaptureActive(active => !active)}
                  >
                    <SquareDashedMousePointer size={14} aria-hidden="true" />
                    <span>框选</span>
                  </button>
                ) : null}
                <button type="button" title="关闭原稿" aria-label="关闭原稿" onClick={() => closeSourceBeside()}><X size={15} aria-hidden="true" /></button>
              </span>
            </header>
            <section className="unified-document-content">
              <section className="document-workspace-shell unified-source-workspace">
                <div className="document-preview-scroll app-preview-scroll">
                  <section className="app-viewer-host">
                    <DocumentPreviewPane key={`${sourceBeside.tab.viewId}:${sourceBeside.tab.loadRevision}`} tab={sourceBeside.tab} active showToolbar={false} original
                      onActiveRuntime={handleBesideRuntime} onRetry={() => void loadSourceBeside(sourceBeside.tab)} onDirtyChange={ignoreDocumentChange} onSaved={ignoreDocumentChange} />
                  </section>
                </div>
              </section>
              <DocumentViewControls file={sourceBeside.tab.file} state={besideRuntime?.state ?? DEFAULT_PREVIEW_STATE} controller={besideRuntime?.controller ?? null} original />
              {sourceCaptureActive && besidePdf?.sourceFrameLayers ? (
                <SourceQuestionFrames
                  sourceController={besidePdf}
                  documentController={viewerController}
                  sourceId={[...activeSourceOriginals].find(([, file]) => file.fileId === sourceBeside.tab.file.fileId)?.[0]}
                  followUp={followUpFrame}
                  follow={followFixes}
                  handOff={frameHandOff}
                  dockRefs={frameDockRefs}
                  onClose={() => setSourceCaptureActive(false)}
                  onNotice={(message, alert) => notify(message, alert)}
                />
              ) : sourceCaptureActive && besideWord && viewerController?.recognizeSourceFrame ? (
                <WordSourceFrames
                  sourceController={besideWord}
                  documentController={viewerController}
                  frameArea={wordFrameArea}
                  followUp={followUpFrame}
                  follow={followFixes}
                  handOff={frameHandOff}
                  dockRefs={frameDockRefs}
                  onClose={() => setSourceCaptureActive(false)}
                  onNotice={(message, alert) => notify(message, alert)}
                />
              ) : sourceCaptureActive ? (
                <SourceCaptureOverlay
                  sourceController={besideRuntime?.controller ?? null}
                  documentController={viewerController}
                  onClose={() => setSourceCaptureActive(false)}
                  onNotice={(message, alert) => notify(message, alert)}
                />
              ) : null}
            </section>
          </section>
        ) : null}

        {!documentOnly ? <PaneResizer
          side="right"
          collapsed={!inspectorVisible}
          width={rightWidth}
          min={SIDEBAR_LIMITS.right.min}
          max={SIDEBAR_LIMITS.right.max}
          collapseThreshold={SIDEBAR_COLLAPSE_THRESHOLDS.right}
          onResize={(width) => resizeSidebar("right", width)}
          onResizePreview={(width) => previewSidebarWidth("right", width)}
          onCollapsePreview={(collapsed) => previewSidebarCollapse("right", collapsed)}
          onCollapse={(restoreWidth) => {
            setSidebarWidths((current) => ({ ...current, right: restoreWidth }));
            hideRightPane();
          }}
          onExpand={() => expandSidebar("right")}
          onReset={() => resetSidebar("right")}
          onResizeStart={startSidebarResize}
          onResizeEnd={endSidebarResize}
        /> : null}
        {!documentOnly && assistantMounted ? (
          <aside className="complete-sidebar assistant-sidebar" style={{ width: rightWidth, flexBasis: rightWidth, display: assistantShown ? undefined : "none" }}>
            <Suspense fallback={<LoadingState label="正在打开 ChalkLee AI…" />}>
              <AssistantPanel
                active={assistantShown}
                workspaceRoot={workspace?.root.path ?? null}
                skillFolders={skillFolders}
                context={assistantContext}
                describeSelection={describeAssistantSelection}
                focusRequest={assistantFocus}
                request={assistantRequest}
                settingsRevision={aiSettingsRevision}
                suggestionHints={assistantSuggestionHints}
                onOpenSettings={page => { setSettingsAiSection(page === "search" ? "search" : undefined); setSettingsPage("ai"); }}
                onOpenDocument={openAssistantDocument}
                onShowSearch={showAssistantSearch}
                similarCallbacks={similarCallbacks}
              />
            </Suspense>
          </aside>
        ) : null}
        {libraryPlace && (inspectorOpen || resizingSidebar === "right") ? <QuestionLibraryInspector hidden={!inspectorShown} width={rightWidth}
          question={library.selected} expandSourcesRequest={expandSourcesRequest} onSave={saveQuestionAttributes} onUndo={undoQuestionAttributes}
          onOpenPaper={location => locateQuestion(location, questionBankHighlight(library.query, library.response?.tokens ?? []))} /> : null}
        {!documentOnly && (inspectorOpen || resizingSidebar === "right") ? <Inspector hidden={!inspectorShown || libraryPlace} width={rightWidth} file={activeTab?.file ?? null} inspectorTarget={inspectorTarget}
          page={inspectorPage} onPageChange={chooseInspectorPage} onDocumentPageUse={keepDocumentPage}
          relativePath={workspace && activeTab ? workspaceRelativePath(workspace.root.path, activeTab.file.path) : null} outline={outline} onOutline={(item) => viewerController?.goToOutline(item.target)}
          onSelect={(kind, id) => viewerController?.selectForProperties?.(kind, id) ?? false} rowHosts={propertyRowHosts}
          conversions={markdownResultsOf(activeTab?.file.path)} onOpenFile={file => openFile(file)}
          library={questionRemovals && activeTab?.file.extension === "chalklee" && !activeTab.layoutSample
            ? { removed: questionRemovals.countIn(activeTab.file.path), show: () => void showDocumentInLibrary(activeTab.file) } : undefined} /> : null}
        {basketShown ? (
          <aside className="complete-sidebar right-tool-sidebar" style={{ width: rightWidth, flexBasis: rightWidth }}>
            <Suspense fallback={<LoadingState label="正在打开选题篮…" />}>
              <QuestionBasketPanel
                basket={questionBasket}
                target={{ ...questionInsertTarget, replace: questionReplaceTarget }}
                inserting={insertingQuestions}
                onChange={persistQuestionBasket}
                onInsert={keys => void insertBasketQuestions(keys)}
                onReplace={key => { if (questionReplaceTarget) void insertBasketQuestions([key], { replaceId: questionReplaceTarget.id }); }}
                onCompose={() => void composeBasketPaper()}
                onLocate={locateQuestion}
                onSearch={searchFromBasket}
              />
            </Suspense>
          </aside>
        ) : null}
        {rulesShown && rulesFor && activeTab ? (
          <aside className="complete-sidebar right-tool-sidebar" style={{ width: rightWidth, flexBasis: rightWidth }}>
            <RuleConversionPanel key={rulesFor.path} sourcePath={rulesFor.path} modifiedAt={activeTab.loadedModifiedAt ?? activeTab.file.modifiedAt} point={rulesPoint}
              onLocate={locateInOriginal} onClose={closeRulesPanel} onConvert={async () => {
                await startSavedConversion({ sourcePath: rulesFor.path, expectedModifiedAt: activeTab.loadedModifiedAt ?? activeTab.file.modifiedAt, priority: true, method: "rules" });
                closeRulesPanel();
              }} onUseAi={() => { setConversionMethod("ai"); closeRulesPanel(); }} />
          </aside>
        ) : null}
        {tasksShown ? (
          <aside className="complete-sidebar right-tool-sidebar" style={{ width: rightWidth, flexBasis: rightWidth }}>
            <ConversionTasksPanel tasks={conversionTasks}
              onBatch={(batchId, action) => { void window.chalkLee.conversionBatch(batchId, action).catch(error => notify(errorMessage(error))); }}
              onOpenTask={(task, target) => { showPlace("documents"); void openConversionTask(task, target); }}
              onStop={id => { void window.chalkLee.stopConversion(id).catch(error => notify(errorMessage(error))); }}
              onResume={id => { void resumeConversion(id).catch(error => notify(errorMessage(error))); }} onError={notify}
              onDelete={task => { void deleteConversion(task.id).catch(error => notify(errorMessage(error))); }}
              onProofread={id => { void proofreadConversion(id).catch(error => notify(errorMessage(error))); }}
              onSkipProofread={id => { void skipProofread(id).catch(error => notify(errorMessage(error))); }}
              onDismiss={() => { if (workspace) void window.chalkLee.dismissConversionTasks(workspace.root.path).catch(error => notify(errorMessage(error))); }}
              onCopyInstruction={task => window.chalkLee.copyConversionInstruction(task.source.path, task.status === "interrupted")} />
          </aside>
        ) : null}
      </section>
      {unsavedCloseDialog}
      {batchConversion && workspace ? <BatchConversionDialog root={workspace.root} targets={batchConversion.targets} converting={convertingPaths(conversionTasks)} model={batchConversion.model} onClose={() => setBatchConversion(null)} onConfirm={startBatchConversion} /> : null}
      {!documentOnly && workspace && activeTab && !activeTab.layoutSample && (activeTab.file.extension === "chalklee" || isHtmlKind(activeTab.file.extension) || isMarkdownKind(activeTab.file.extension)) ? <DocumentVersionsControls key={`versions:${activeTab.file.path}`} host={versionsHost} visible={inspectorShown && !libraryPlace} file={activeTab.file}
        relativePath={activeTab.file.path.slice(workspace.root.path.length + 1).replaceAll("\\", "/")}
        disabled={activeTab.loading || activeTab.stale || activeTab.missing}
        onCopied={file => void openVersionCopy(file)} onRestore={versionId => restoreDocumentVersion(activeTab, versionId)}
        onShowConversionRecord={activeTab.file.extension === "chalklee" && importHistory?.history ? () => setConversionRecordRequests(value => value + 1) : undefined} /> : null}
      {!documentOnly && activeTab?.file.extension === "chalklee" && !activeTab.layoutSample ? <SingleImportControls key={activeTab.file.path} recordRequests={conversionRecordRequests} placesLeft={closedPlaces ? followUpPlacesLeft(closedPlaces) : 0} onShowPlaces={() => { if (closedPlaces) void window.chalkLee.reopenConversionFollowUp(closedPlaces.id).catch(error => notify(errorMessage(error))); }} host={conversionHost} file={activeTab.file} history={importHistory?.history ?? null} historyError={importHistory?.error} disabled={activeTab.loading || activeTab.stale || activeTab.missing} onStart={startConversion} onOpenSource={(kept, page) => {
        // Only the matching file beside this document is its live original; otherwise use the kept copy.
        const file = workspaceOriginalOf(workspaceIndex.files, activeTab.file.path, kept.name) ?? workspaceIndex.byPath.get(kept.path) ?? kept;
        // Beside the document, as the toolbar's 对比原稿 opens it.
        openSourceBeside(activeTab, file, { page });
      }} /> : null}
      {documentOnly ? <GlobalStatusBar
        logoSource={themedLogoSource}
        onOpenInApp={openCurrentDocumentInApp}
        file={activeTab?.file ?? null}
        fileMissing={Boolean(activeTab?.missing)}
        state={previewState}
        controller={viewerController}
      /> : null}
      {settingsPage ? <SettingsDialog initialPage={settingsPage} initialAiSection={settingsAiSection} conversionGuide={settingsConversionGuide} logoSrc={themedLogoSource}
        updateState={appUpdate}
        onUpdateState={setAppUpdate}
        appearance={{
          mode: themePreference.mode, color: themePreference.color, appearance: effectiveAppearance,
          // The settings window shows the change itself; no toast behind it.
          onMode: mode => setThemePreference(current => ({ ...current, mode })),
          onColor: color => setThemePreference(current => ({ ...current, color }))
        }}
        onReady={settingsAfterSetup ? displayName => { closeSettings(); settingsAfterSetup.run(displayName); } : undefined}
        tips={documentOnly ? undefined : { label: tips.again, onStart: () => { closeSettings(); tips.resume(); } }}
        onClose={closeSettings} /> : null}
      <FirstRunTip step={tip && tip !== "done" ? tip : null} onSeen={tips.see} onSkip={tips.stop} />
      {whiteboardEntry ? (
        <Suspense fallback={<LoadingState label="正在打开讲解白板…" />}>
          <WhiteboardOverlay
            session={whiteboardEntry.session}
            appearance={effectiveAppearance}
            onClose={() => {
              const after = whiteboardEntry.onAfterClose;
              setWhiteboardEntry(null);
              after?.();
            }}
          />
        </Suspense>
      ) : null}
      <IconTooltipLayer />
      {toast ? <div className="complete-toast">{toast.alert ? <AlertCircle size={16} /> : <CircleCheck size={16} />}{toast.message}</div> : null}
    </main>
    </ChalkLeePropertiesToggleContext.Provider>
    </ChalkLeeInspectorContext.Provider>
    </LayoutSampleContext.Provider>
    </QuestionAssistantContext.Provider>
    </QuestionWhiteboardContext.Provider>
    </QuestionRemovalContext.Provider>
    </QuestionPickContext.Provider>
    </QuestionBasketContext.Provider>
  );
}

/** The original beside its document is only read, never saved. */
const ignoreDocumentChange = () => {};

interface SourceBeside {
  /** The document it was opened from. */
  ownerId: string;
  tab: OpenTab;
  /** The latest place asked for; `seq` tells a repeated request for the same place from one already shown. */
  place: { page?: number; text?: string; /** Where on the page, when the conversion knew. */ box?: SourceBox; seq: number; /** The place to show in the document too, once both sides are laid out. */ reveal?: ImportFollowUpItem } | null;
  /** The right pane was hidden automatically when comparison opened, to come back when it closes. */
  restoreRight: { explicit: boolean } | null;
  /** The left pane was hidden automatically when comparison opened, to come back when it closes. */
  restoreLeft: boolean;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
