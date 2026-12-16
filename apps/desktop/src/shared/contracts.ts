import type { WorkspaceListing } from "./workspaceListing";
import type { AiSettings, ImportHistory, ImportProgress, ImportResult, PreparedImport } from "./conversion/types";
import type { AiReasoning, AiServiceDraft, AiServicesView, AiServiceTestResult } from "./settings/aiProviders";
import type { SearchConfigDraft, SearchSettingsView, SearchConnectionTest } from "./settings/webSearch";
import type { OcrConfigDraft, OcrConnectionTest, OcrKeyField, OcrSettingsView, OcrSwitched } from "./settings/ocr";
import type { AboutInfo, AppUpdateState, McpSettingsView } from "./settings/app";
import type { ConversionBatchAction, ConversionPreparationReply, ConversionPreparationRequest, ConversionTask, StartConversionRequest } from "./conversion/tasks";
import type { MarkerRuleSet, RulePreview } from "./conversion/markerRules";
import type { ChalkLeeTypeAnswer, ChalkLeeTypeAskRequest } from "./ai/blockTypes";
import type { AgentEditorReply, AgentEditorRequest } from "./agent/editing";
import type { QuestionTagTree } from "./questionBank/tagTree";
import type { TagBackfillResult, TaggingChange, TaggingPreferences } from "./questionBank/taggingScope";
import type { QuestionCardPicture, QuestionContentNode, QuestionContentSaveResult, QuestionForEdit } from "./questionBank/contentEdit";
import type { FigureStep } from "./redraw/figureHistory";
import type { FigureHandOffItem, FigureRedrawRequest, FigureRedrawResult } from "./redraw/figureRedraw";
import type { SourceFrameHandOff } from "./agent/sourceFrameHandOff";
import type { KnowledgeSearchRequest, KnowledgeSearchResponse, KnowledgeSnapshot } from "./questionBank/knowledge";
import type { KnowledgeUndoResult } from "./questionBank/knowledgeMarks";
import type { KnowledgeForEdit } from "./questionBank/knowledgeEdit";
import type { KeptQuestions, QuestionAttributePatch, QuestionAttributeSaveResult, QuestionAttributeUndoResult, QuestionBankChange, QuestionBankEntry, QuestionBankOverview, QuestionBankRemovals, QuestionBankSearchRequest, QuestionBankSearchResponse, QuestionBasketItem, QuestionBasketReference, QuestionBatchAttributeSaveResult, QuestionBatchAttributeUpdate, QuestionSnapshot, QuestionThumbnail } from "./questionBank/search";
import type { DocumentVersions, OpenPaperHistory } from "./document/versions";
import type { InstalledPlugin, PluginManifest, PluginReview } from "./plugins/manifest";
import type { DocumentOutputOptions } from "./document/output";
import type { AssistantConversation, AssistantConversationSummary, AssistantEvent, AssistantSendRequest, AssistantStatus, AssistantUiReply, AssistantUiRequest, OrganizeRecord } from "./agent/assistant";
import type { WhiteboardBlobData, WhiteboardBlobResult, WhiteboardData, WhiteboardExportPdfRequest, WhiteboardExportPngRequest, WhiteboardExportResult } from "./whiteboard/types";




import type { DocumentKind } from "./document/kinds";
import type { ChalkLeeNamedBoxStyle } from "./document/boxStyleCheck";
import type { SavedBoxStyle } from "./document/savedBoxStyle";
import type { ChalkLeeLayout } from "./document/layouts";
export type { DocumentKind } from "./document/kinds";

export interface WorkspaceDirectoryNode {
  kind: "directory";
  id: string;
  name: string;
  path: string;
  modifiedAt?: number;
  children: WorkspaceNode[];
}

export interface WorkspaceFileNode {
  kind: "file";
  id: string;
  fileId: string;
  name: string;
  path: string;
  extension: DocumentKind;
  size: number;
  modifiedAt: number;
  /** Filesystem creation time supplied by the workspace scan for ChalkLee archives. */
  createdAt?: number;
  status: "unparsed" | "editable";
  /**
   * Readable same-folder ChalkLee results for this exact source content, which hide it in the tree and take it along when
   * they move: set on originals, and on Markdown outside the skills folder. Hidden files stay in the snapshot.
   */
  convertedTo?: string[];
  /**
   * Same-folder ChalkLee converted from this file before it changed: they record its name, and the content they were
   * converted from is no longer in the folder. The original stays visible; it counts as converted, not as new work.
   */
  earlierConversions?: string[];
  /** For a PDF converted in parts and not yet whole: the ChalkLee beside it and how far it has got. It doesn't hide the PDF. */
  partConversion?: { path: string; count: number; parts: { from: number; to: number }[] };
  /**
   * ChalkLee converted from this Markdown, in its folder: by its content (as in `convertedTo`, but for a skill too), or by
   * its recorded name once the Markdown was edited afterwards (`edited`), when it is in view again.
   */
  markdownConversions?: Array<{ path: string; edited?: true }>;
  /** A skill in the workspace's "技能" folder (shared/skills.ts), with what it says it is for. */
  skill?: { description: string };
  /** A ChalkLee that failed archive, content or image validation during this scan. */
  unreadable?: boolean;
  /** An original the teacher keeps for reading, such as a textbook: left out of conversion counts and batches. */
  noConversion?: boolean;
  /** Teacher-selected originals beside this paper. An empty list disables automatic matching. */
  answerPaths?: string[];
  /** Device and inode, to recognise the same file after it is moved or renamed outside ChalkLee. */
  identity?: string;
}

export type WorkspaceNode = WorkspaceDirectoryNode | WorkspaceFileNode;

export interface WorkspaceSnapshot {
  root: WorkspaceDirectoryNode;
  scannedAt: number;
  fileCount: number;
}

export interface WorkspaceFileClipboard {
  operation: "copy" | "cut";
  path: string;
  name: string;
  kind: WorkspaceNode["kind"];
}

export interface WorkspaceFileMutation {
  kind: "copy" | "move" | "rename" | "trash";
  sourcePath: string;
  targetPath?: string;
  /** Originals that moved along with the ChalkLee hiding them, keeping their names. */
  attached?: Array<{ sourcePath: string; targetPath: string }>;
  /** Originals that could not go along, e.g. because the target folder has a file of the same name; they stay put. */
  kept?: string[];
  clipboard: WorkspaceFileClipboard | null;
  snapshot?: WorkspaceSnapshot;
}

/** Files and folders dropped into the tree from outside; the first imported item is `targetPath`. */
export interface WorkspaceImportResult extends WorkspaceFileMutation {
  kind: "copy";
  imported: string[];
  /** Names left out: unsupported files, links, or folders without documents. */
  skipped: string[];
}

/**
 * A part of a split: pages of a PDF (from 1, in order), or the top-level blocks of a ChalkLee from `firstId` to
 * `lastId`; without `lastId`, up to where the next part starts, or to the end.
 */
export type WorkspaceSplitPart = { name: string; pages: number[] } | { name: string; firstId: string; lastId?: string };

/** New files a merge or split made beside its source, in order; `targetPath` is the first. */
export interface WorkspaceCombineResult extends WorkspaceFileMutation {
  kind: "copy";
  created: string[];
}

export type WorkspaceChangeKind = "added" | "changed" | "removed" | "directory-added" | "directory-removed";

export interface WorkspaceChange {
  kind: WorkspaceChangeKind;
  path: string;
  at: number;
}

/** A folder opened before, most recent first; the current workspace is among them. */
export interface RecentWorkspace {
  path: string;
  name: string;
}

export interface DocumentBytes {
  /** Present when a large paper was unchanged throughout its read. */
  fingerprint?: string;
  data: ArrayBuffer;
  modifiedAt: number;
  size: number;
  identity?: string;
}

export interface WriteDocumentResult {
  /** Identifies the saved bytes for a preview of a large paper. */
  fingerprint?: string;
  modifiedAt: number;
  size: number;
  /** A save replaces the file, so its identity changes with it. */
  identity?: string;
  /** A saved skill's use, as the next scan would read it. */
  skill?: { description: string };
}

export interface OpenDocumentInAppRequest {
  path: string;
  page?: number;
}

export interface DesktopDocumentOpenRequest {
  requestId: string;
  workspaceRoot: string;
  file: WorkspaceFileNode;
  page?: number;
  source?: "system";
}

export type ChooseChalkLeeImageResult =
  | { canceled: true }
  | {
      canceled: false;
      fileName: string;
      mediaType: string;
      data: ArrayBuffer;
    };

export interface ExportChalkLeePdfRequest {
  sourcePath: string;
  suggestedName: string;
  view?: DocumentOutputOptions;
  /** Current ChalkLee archive, including unsaved edits. Markdown prints from the editor. */
  data?: ArrayBuffer;
  page: {
    size: "A4" | "A3" | "Letter" | "slide" | "custom";
    orientation: "portrait" | "landscape";
    widthPt?: number;
    heightPt?: number;
    marginsPt: { top: number; right: number; bottom: number; left: number };
    printBackground: boolean;
  };
}

export type ExportChalkLeePdfResult =
  | { canceled: true }
  | { canceled: false; filePath: string; byteLength: number; studentPath?: string };

export interface ExportChalkLeeDocxRequest extends DocumentOutputOptions {
  sourcePath: string;
  suggestedName: string;
  /** Current editor content and resources, including changes not yet saved. */
  data: ArrayBuffer;
  answers: boolean;
  analysis: boolean;
}

export interface ExportChalkLeeMdRequest extends DocumentOutputOptions {
  sourcePath: string;
  suggestedName: string;
  /** Current editor content and resources, including changes not yet saved. */
  data: ArrayBuffer;
}

export type ExportChalkLeeMdResult =
  | { canceled: true }
  | { canceled: false; filePath: string; byteLength: number; imageCount: number };

export interface ChalkLeePluginApi {
  list(): Promise<InstalledPlugin[]>;
  /** Built-in plugins the teacher removed, which can be brought back. */
  removedBuiltins(): Promise<PluginManifest[]>;
  restoreBuiltin(id: string): Promise<InstalledPlugin>;
  /** A package read and checked, or null when the file dialog was cancelled. */
  choosePackage(): Promise<PluginReview | null>;
  reviewFile(path: string): Promise<PluginReview>;
  chooseFolder(): Promise<PluginReview | null>;
  /** Reads a plugin in development again, when it asks for more than was allowed. */
  reviewFolder(id: string): Promise<PluginReview>;
  discardReview(ticket: string): Promise<void>;
  install(ticket: string): Promise<InstalledPlugin>;
  remove(id: string): Promise<void>;
  /** Asks where to save; false when cancelled. */
  exportPackage(id: string): Promise<boolean>;
  call(id: string, method: string, params: unknown, context: { documentPath?: string | null }): Promise<unknown>;
  onChange(listener: () => void): () => void;
}

export type WindowControlAction = "minimize" | "maximize" | "close";

export interface WindowControlState {
  maximized: boolean;
  fullScreen: boolean;
}

/** Windows draws no caption bar, so the title bar carries the window's own minimize, maximize and close buttons. */
export interface WindowControlsApi {
  /** "maximize" toggles between maximized and restored, and leaves full screen first. */
  act(action: WindowControlAction): void;
  state(): Promise<WindowControlState>;
  onState(listener: (state: WindowControlState) => void): () => void;
}

export interface ChalkLeeDesktopApi {
  platform: string;
  /** Present only on Windows. */
  windowControls?: WindowControlsApi;
  registerAgentEditor(editorId: string, path: string): Promise<void>;
  unregisterAgentEditor(editorId: string): Promise<void>;
  onAgentEditorRequest(listener: (request: AgentEditorRequest) => void): () => void;
  reportAgentEditorReply(reply: AgentEditorReply): Promise<void>;
  /** Whether any open document has unsaved edits, so closing the window or quitting asks first. */
  reportUnsavedChanges(unsaved: boolean): void;
  /** The window is closing or the app quitting while documents are unsaved; answer whether to go on. */
  onCloseRequest(listener: () => void): () => void;
  answerCloseRequest(proceed: boolean): void;
  getConversionTasks(): Promise<ConversionTask[]>;
  startConversion(request: StartConversionRequest): Promise<ConversionTask>;
  stopConversion(id: string): Promise<void>;
  /** Stops, continues or decides proofreading for every task of one batch. */
  conversionBatch(batchId: string, action: ConversionBatchAction): Promise<void>;
  copyConversionInstruction(sourcePath: string, resume?: boolean): Promise<void>;
  resumeConversion(id: string): Promise<ConversionTask>;
  /** Has the finished first draft proofread against the original; the corrections go into that document. */
  proofreadConversion(id: string): Promise<ConversionTask>;
  /** Keeps the first draft as the finished conversion. */
  skipProofread(id: string): Promise<ConversionTask>;
  /** The teacher has read the summary of a finished proofread. */
  acknowledgeProofread(id: string): Promise<void>;
  acknowledgeUnfinishedConversion(id: string): Promise<void>;
  reviewConversionFollowUp(id: string, key: string, checked?: boolean): Promise<void>;
  reopenConversionFollowUp(id: string): Promise<void>;
  dismissConversionTasks(workspaceRoot: string): Promise<void>;
  /** The document a conversion that did not finish left behind, which deleting it takes along; null when there is none. */
  unfinishedConversionDocument(id: string): Promise<string | null>;
  /** Forgets a conversion that did not finish, as though the original was never converted. */
  deleteConversion(id: string): Promise<void>;
  openConversionTask(id: string, target: "source" | "result"): Promise<{ snapshot: WorkspaceSnapshot; file: WorkspaceFileNode }>;
  onConversionTasks(listener: (tasks: ConversionTask[]) => void): () => void;
  /** A click on the system notification of an ended conversion: its task, or null for several. */
  onConversionReveal(listener: (taskId: string | null) => void): () => void;
  onConversionPreparation(listener: (request: ConversionPreparationRequest) => void): () => void;
  reportConversionPreparation(reply: ConversionPreparationReply): void;
  /** Conversion worker only: one picture a Markdown original names by its web address. */
  /** The markers converting by rules follows in this workspace. */
  getConversionRules(): Promise<MarkerRuleSet>;
  saveConversionRules(rules: MarkerRuleSet): Promise<MarkerRuleSet>;
  /** 问 AI 这些段在纸上是什么类型：只回来标记，不动字；没认出来的段照实说不出来几段。 */
  classifyBlocks(request: ChalkLeeTypeAskRequest): Promise<ChalkLeeTypeAnswer>;
  /** What converting by rules would make of the whole original with these markers, nothing saved; null when newer markers came first. */
  previewRuleConversion(sourcePath: string, rules: MarkerRuleSet, joined?: string[]): Promise<RulePreview | null>;
  /** Done trying markers: the PDF pages read for it are let go. */
  endRuleConversionPreview(): Promise<void>;
  /** How far reading a PDF for trying markers has got. */
  onRuleConversionPreviewProgress(listener: (progress: { sourcePath: string; message: string }) => void): () => void;
  fetchRemoteImage(url: string): Promise<{ ok: true; mediaType: string; data: Uint8Array } | { ok: false; reason: string }>;
  conversionPreparationReady(): void;
  getAiSettings(): Promise<AiSettings>;
  testAiConnection(): Promise<string>;
  /** Settings window (desktop only). */
  listAiServices(): Promise<AiServicesView>;
  getSearchSettings(): Promise<SearchSettingsView>;
  /** Off, DeepSeek or an added service's id. */
  chooseSearch(choice: string): Promise<SearchSettingsView>;
  saveSearchConfig(draft: SearchConfigDraft): Promise<SearchSettingsView>;
  deleteSearchConfig(id: string): Promise<SearchSettingsView>;
  revealSearchKey(id: string): Promise<string>;
  testSearchConnection(draft: SearchConfigDraft): Promise<SearchConnectionTest>;
  /** Who recognizes scanned originals for conversion: the conversion model, DeepSeek OCR or an added OCR model. */
  getOcrSettings(): Promise<OcrSettingsView>;
  /** The conversion model, DeepSeek OCR or an added model's id. */
  chooseOcr(choice: string): Promise<OcrSettingsView>;
  /** What external AI applications may read scanned pages with. */
  chooseExternalOcr(choice: string): Promise<OcrSettingsView>;
  setExternalOcrFallback(enabled: boolean): Promise<OcrSettingsView>;
  /** The balance of the OCR external AI applications read with ran out, and another added one went on. */
  onOcrSwitched(listener: (switched: OcrSwitched) => void): () => void;
  saveOcrConfig(draft: OcrConfigDraft): Promise<OcrSettingsView>;
  deleteOcrConfig(id: string): Promise<OcrSettingsView>;
  revealOcrKey(id: string, field: OcrKeyField): Promise<string>;
  testOcrConnection(draft: OcrConfigDraft): Promise<OcrConnectionTest>;
  saveAiService(draft: AiServiceDraft): Promise<AiServicesView & { savedId: string }>;
  deleteAiService(id: string): Promise<AiServicesView>;
  /** Decrypts a saved key when the person asks to view it. */
  revealAiKey(id: string): Promise<string>;
  /** The model the AI panel converses with. */
  selectAiModel(serviceId: string, model: string): Promise<AiServicesView>;
  /** The model chosen in settings for converting originals. */
  selectConversionModel(serviceId: string, model: string): Promise<AiServicesView>;
  setConversionFallback(enabled: boolean): Promise<AiServicesView>;
  /** The 转换要求 each converted paper is tidied by; empty text clears them. */
  setConversionRequirements(text: string): Promise<AiServicesView>;
  /** How much the AI panel's model thinks before answering. */
  setAiReasoning(level: AiReasoning): Promise<AiServicesView>;
  testAiService(draft: AiServiceDraft): Promise<AiServiceTestResult>;
  listAiModels(draft: AiServiceDraft): Promise<string[]>;
  getMcpSettings(): Promise<McpSettingsView>;
  setMcpEnabled(enabled: boolean): Promise<McpSettingsView>;
  /** Whether closing the window hides it in the notification area rather than quitting. */
  getCloseToTray(): Promise<boolean>;
  setCloseToTray(enabled: boolean): Promise<boolean>;
  /** This computer's default document faces (设置“文档默认字体”), for Word exported without the window: ChalkLee AI, external AI. */
  reportDocumentFonts(fonts: { latin: string; chinese: string }): Promise<void>;
  getAboutInfo(): Promise<AboutInfo>;
  getAppUpdateState(): Promise<AppUpdateState>;
  checkAppUpdate(): Promise<AppUpdateState>;
  dismissAppUpdate(version: string): Promise<AppUpdateState>;
  openAppUpdateDownload(target?: "installer" | "release"): Promise<void>;
  onAppUpdateState(listener: (state: AppUpdateState) => void): () => void;
  revealAppData(): Promise<void>;
  /** The folder with ChalkLee's log, for sending along with a problem report. */
  revealLogs(): Promise<void>;
  /** Opens the license text that ships with the app in the system's text viewer. */
  openLicense(): Promise<void>;
  /** Opens the upstream project page (source repository) in the browser. */
  openProjectHome(): Promise<void>;
  copyText(text: string): Promise<void>;
  readText(): Promise<string>;
  /** 我的样式: box styles saved from 盒子属性, shared by every workspace. */
  listBoxStyles(): Promise<SavedBoxStyle[]>;
  saveBoxStyle(style: ChalkLeeNamedBoxStyle): Promise<SavedBoxStyle[]>;
  renameBoxStyle(id: string, name: string): Promise<SavedBoxStyle[]>;
  deleteBoxStyle(id: string): Promise<SavedBoxStyle[]>;
  /** 我的模板: whole looks saved from a document, shared by every workspace; built-in ones ship with the app. */
  listLayouts(): Promise<ChalkLeeLayout[]>;
  saveLayout(layout: ChalkLeeLayout): Promise<ChalkLeeLayout[]>;
  renameLayout(name: string, next: string): Promise<ChalkLeeLayout[]>;
  deleteLayout(name: string): Promise<ChalkLeeLayout[]>;
  /** The layout new documents start in; null for the standard look. */
  importDocument(input: PreparedImport): Promise<ImportResult>;
  cancelImport(sourcePath: string): Promise<void>;
  onImportProgress(listener: (progress: ImportProgress) => void): () => void;
  readImportHistory(documentPath: string): Promise<ImportHistory | null>;
  /** The desktop tab associates the record's warnings with its verified copy of the paper. */
  readOpenPaperImportRecord?(documentPath: string, paper: OpenPaperHistory): Promise<ImportHistory | null>;
  /** Automatic versions of a ChalkLee, newest first, with its first conversion when it has one. */
  listDocumentVersions(documentPath: string, paper?: OpenPaperHistory): Promise<DocumentVersions>;
  /** A version (or "initial") as a new ChalkLee beside the document. */
  copyDocumentVersion(documentPath: string, versionId: string): Promise<WorkspaceFileNode>;
  /** Puts a version back in place; the current content is kept as a version first. */
  restoreDocumentVersion(documentPath: string, versionId: string, expectedModifiedAt: number | null): Promise<WriteDocumentResult>;
  /** Asks for a folder and returns it, or null when the teacher cancels; nothing is opened yet. */
  chooseWorkspaceFolder(): Promise<string | null>;
  /** Folders opened before that are there now, most recent first. */
  listRecentWorkspaces(): Promise<RecentWorkspace[]>;
  /** Takes a folder off that list, leaving the folder itself alone, and returns the list as it is now. */
  forgetRecentWorkspace(path: string): Promise<RecentWorkspace[]>;
  /** Opens a folder from `listRecentWorkspaces`, or the one `chooseWorkspaceFolder` just returned, as the workspace. */
  openWorkspaceFolder(path: string): Promise<WorkspaceListing>;
  restoreWorkspace(): Promise<WorkspaceListing | null>;
  refreshWorkspace(): Promise<WorkspaceListing>;
  revealWorkspaceEntry(path: string): Promise<void>;
  /** Opens a file ChalkLee cannot read, such as an EE document, with the program the system opens it with. */
  openInDefaultApp(path: string): Promise<void>;
  /** Marks an original as kept for reading (`needed` false) or brings it back to conversion; returns the new scan. */
  setAnswerLinks(paper: string, answers: string[]): Promise<WorkspaceSnapshot>;
  setOriginalConversionNeeded(path: string, needed: boolean): Promise<WorkspaceSnapshot>;
  copyWorkspacePath(path: string, relative?: boolean): Promise<void>;
  /** Folders and files kept in 收藏夹 above the tree, as absolute paths; some may no longer be there. */
  listWorkspaceFavorites(): Promise<string[]>;
  /** Adds entries or removes them; returns the new list. */
  setWorkspaceFavorites(paths: string[], favorite: boolean): Promise<string[]>;
  getWorkspaceFileClipboard(): Promise<WorkspaceFileClipboard | null>;
  setWorkspaceFileClipboard(path: string, operation: "copy" | "cut"): Promise<WorkspaceFileClipboard>;
  clearWorkspaceFileClipboard(): Promise<void>;
  pasteWorkspaceEntry(directoryPath: string): Promise<WorkspaceFileMutation>;
  duplicateWorkspaceEntry(path: string): Promise<WorkspaceFileMutation>;
  renameWorkspaceEntry(path: string, name: string): Promise<WorkspaceFileMutation>;
  trashWorkspaceEntry(path: string): Promise<WorkspaceFileMutation>;
  /**
   * Copy or move without the shared file clipboard. `withOriginals`: a moved ChalkLee takes the originals it hides along,
   * as a move in the tree does; the organize tool plans those moves itself.
   */
  transferWorkspaceEntry(path: string, directoryPath: string, operation: "copy" | "cut", withOriginals?: boolean): Promise<WorkspaceFileMutation>;
  /** Copies files dropped from outside the app into a workspace folder. */
  importWorkspaceEntries(paths: string[], directoryPath: string): Promise<WorkspaceImportResult>;
  /** Several PDFs, or several ChalkLee, as one new file beside the first; the files themselves stay. */
  mergeWorkspaceEntries(paths: string[], name: string): Promise<WorkspaceCombineResult>;
  /** A PDF or ChalkLee as several new files beside it; the file itself stays. */
  splitWorkspaceEntry(path: string, parts: WorkspaceSplitPart[]): Promise<WorkspaceCombineResult>;
  /** The disk path of a dropped file; empty for content that is not a file on disk. */
  pathForFile(file: File): string;
  readDocument(path: string): Promise<DocumentBytes>;
  matchesOpenPaper?(path: string, fingerprint: string): Promise<boolean>;
  /** A picture a Markdown note shows from its folder, by its address in the note; null when the workspace has no such picture. */
  readMarkdownImage(path: string, src: string): Promise<{ data: ArrayBuffer; mediaType: string } | null>;
  /** Where the desktop app serves a workspace HTML page; null where pages run from their bytes instead. */
  htmlPageUrl(path: string): Promise<string | null>;
  openDocumentInApp(request: OpenDocumentInAppRequest): Promise<void>;
  activateDocumentWorkspace(requestId: string): Promise<WorkspaceSnapshot>;
  onDocumentOpenRequest(listener: (request: DesktopDocumentOpenRequest) => void): () => void;
  reportDocumentOpened(requestId: string, error?: string): void;
  writeDocument(path: string, data: ArrayBuffer, expectedModifiedAt: number | null): Promise<WriteDocumentResult>;
  createChalkLee(directoryPath: string, fileName: string, data: ArrayBuffer): Promise<WorkspaceFileNode>;
  createDirectory(directoryPath: string, name: string): Promise<WorkspaceDirectoryNode>;
  chooseChalkLeeImage(): Promise<ChooseChalkLeeImageResult>;
  exportChalkLeePdf(request: ExportChalkLeePdfRequest): Promise<ExportChalkLeePdfResult>;
  exportChalkLeeDocx(request: ExportChalkLeeDocxRequest): Promise<ExportChalkLeePdfResult>;
  exportChalkLeeMd(request: ExportChalkLeeMdRequest): Promise<ExportChalkLeeMdResult>;
  /** Reads persisted whiteboard strokes and layout for one question in one workspace document. */
  readWhiteboard(filePath: string, documentId: string, questionId: string): Promise<WhiteboardData | null>;
  /** Saves persisted whiteboard data under `.chalklee/whiteboard/`, isolated per document path. */
  writeWhiteboard(filePath: string, data: WhiteboardData): Promise<WhiteboardData>;
  exportWhiteboardPng(request: WhiteboardExportPngRequest): Promise<WhiteboardExportResult>;
  exportWhiteboardPdf(request: WhiteboardExportPdfRequest): Promise<WhiteboardExportResult>;
  /** Saves a pasted image as a content-addressed file under `.chalklee/whiteboard/blobs/`. */
  saveWhiteboardBlob?(bytes: ArrayBuffer, mimeType: string): Promise<WhiteboardBlobResult>;
  /** Reads a content-addressed image from `.chalklee/whiteboard/blobs/`. */
  readWhiteboardBlob?(blobId: string): Promise<WhiteboardBlobData | null>;
  /** Copies a rendered whiteboard PNG image directly to the system clipboard. */
  copyWhiteboardPng?(png: ArrayBuffer): Promise<void>;
  /** Captures a region of the current window (CSS pixels relative to viewport) as PNG bytes. */
  captureWindowRect?(rect: { x: number; y: number; width: number; height: number }): Promise<ArrayBuffer>;
  /** Copies PNG bytes directly to the system clipboard. */
  copyImagePng?(png: ArrayBuffer): Promise<void>;
  /** Redraws a picture, or changes its redrawing, with the model that converts documents. Only in the desktop window. */
  redrawFigure?(request: FigureRedrawRequest): Promise<FigureRedrawResult>;
  cancelFigureRedraw?(id: string): Promise<void>;
  /** Copies what to tell an AI app outside ChalkLee to draw these pictures of a document, or change one as `said`. */
  copyFigureInstruction?(path: string, figures: FigureHandOffItem[], said?: string): Promise<void>;
  /** Copies what to tell an AI app outside ChalkLee to put right the places framed beside a document, against its original. */
  copySourceFrameInstruction?(path: string, sourcePath: string | null, handOff: SourceFrameHandOff): Promise<void>;
  /** What was done to a document's picture, oldest first, and adding to it. */
  readFigureSteps?(path: string, documentId: string, imageId: string): Promise<FigureStep[]>;
  /** The ids of a document's pictures something was done to. */
  figuresWithSteps?(documentId: string): Promise<string[]>;
  addFigureStep?(path: string, documentId: string, imageId: string, step: FigureStep): Promise<void>;
  onWorkspaceChange(listener: (change: WorkspaceChange) => void): () => void;
  searchQuestionBank(request: QuestionBankSearchRequest): Promise<QuestionBankSearchResponse>;
  /** Revalidate a result for the same request. Null means the index and its tag groups are unchanged. */
  searchQuestionBankIfChanged?(request: QuestionBankSearchRequest, version: string): Promise<QuestionBankSearchResponse | null>;
  readQuestionBankOverview(): Promise<QuestionBankOverview>;
  /** Saved ChalkLee documents with a note, so the file tree can find a document by it. */
  readDocumentNotes?(): Promise<Array<{ path: string; note: string }>>;
  /** `part` reads subquestion `questionId` by itself with its group's material, as a basket item with `groupId`. */
  readQuestionSnapshot(path: string, questionId: string, includeSolutionAssets?: boolean, part?: boolean): Promise<QuestionSnapshot>;
  /** Explanations under headings and in boxes of the saved ChalkLee documents, for the library's 知识. */
  searchKnowledge?(request: KnowledgeSearchRequest): Promise<KnowledgeSearchResponse>;
  readKnowledgeSnapshot?(path: string, knowledgeId: string): Promise<KnowledgeSnapshot>;
  dismissKnowledge?(path: string | ReadonlyArray<{ path: string; knowledgeId: string }>, knowledgeId?: string): Promise<{ undoId: string | null }>;
  /** Renames a piece of knowledge or gives it other knowledge points, in every document holding it; an empty name or none goes back to its own. */
  editKnowledge?(path: string, knowledgeId: string, patch: { title?: string | null; tags?: string[]; grade?: number | null }): Promise<{ undoId: string | null; papers: number }>;
  undoKnowledgeChange?(undoId: string): Promise<KnowledgeUndoResult>;
  /** A piece of knowledge as its document holds it now, unsaved edits included, for editing on its library card. */
  readKnowledgeForEdit?(path: string, knowledgeId: string): Promise<KnowledgeForEdit>;
  /**
   * Saves a card's edit of a piece of knowledge to its document and to the copies that read the same; `key` is what it
   * said when opened. `pictures` are the ones made on the card. Says the piece's first block, which an edit can change.
   */
  saveKnowledgeContent?(path: string, knowledgeId: string, key: string, after: QuestionContentNode[], pictures?: QuestionCardPicture[]): Promise<QuestionContentSaveResult & { knowledgeId: string }>;
  undoKnowledgeContent?(undoId: string): Promise<KnowledgeUndoResult>;
  /** The question's first figure (stem first), for compact basket rows; null when it has none. */
  readQuestionThumbnail(path: string, questionId: string): Promise<QuestionThumbnail | null>;
  /** Re-reads the saved document; null when the question is not in its saved content. */
  readQuestionBankEntry(path: string, questionId: string): Promise<QuestionBankEntry | null>;
  readQuestionBasket(): Promise<QuestionBasketItem[]>;
  writeQuestionBasket(items: QuestionBasketReference[]): Promise<QuestionBasketItem[]>;
  /** Keeps a ready-made question at the end of this month's 收录题目 document (made on first use), keeping its ID when free, and indexes it. */
  collectQuestion?(node: { type: "question" | "questionGroup"; attrs: Record<string, unknown>; content: unknown[] }): Promise<{ path: string; relativePath: string; documentTitle: string; questionId: string }>;
  /** How many questions only these files or folders hold, which leave the library with them; `ready` is false while the library is still being read. */
  countOrphanQuestions?(paths: string[]): Promise<{ ready: boolean; count: number; total?: number }>;
  /** Copies those questions to the end of this month's 收录题目 document, made on first use; the documents are saved first. */
  keepOrphanQuestions?(paths: string[]): Promise<KeptQuestions>;
  /** Where questions with these IDs are saved in the workspace, as the library index knows them. */
  locateQuestions?(questionIds: string[]): Promise<Array<{ path: string; relativePath: string; documentTitle: string; questionId: string }>>;
  /**
   * Changes tags, difficulty or score of a saved question from the library. An open paper
   * is saved first and updates in place (undoable); the paper before the change is kept as a version.
   */
  /** Saves on every copy of the question that disagrees; several papers changed come back with an undo. */
  updateQuestionAttributes(path: string, questionId: string, attrs: QuestionAttributePatch): Promise<QuestionAttributeSaveResult>;
  /**
   * Saves attributes on many picked questions in one call: each paper is written once, the index rebuilt once and
   * the library refreshed once when it returns; everything changed shares one undo.
   */
  updateQuestionsAttributes(updates: QuestionBatchAttributeUpdate[]): Promise<QuestionBatchAttributeSaveResult>;
  undoQuestionAttributes(undoId: string): Promise<QuestionAttributeUndoResult>;
  /** A question as its document holds it now, unsaved edits included, for editing on its library card. */
  readQuestionForEdit(path: string, questionId: string): Promise<QuestionForEdit>;
  /**
   * Saves a card's edit to its document and to the copies that read the same; `before` is what was opened. `pictures`
   * are the ones made on the card (cropped, replaced or put in), which the documents do not have yet.
   */
  saveQuestionContent(path: string, questionId: string, before: QuestionContentNode, after: QuestionContentNode, pictures?: QuestionCardPicture[]): Promise<QuestionContentSaveResult>;
  /** Clears `origin: "ai"` on the question's answers/analyses and on matching copies, returning an undo id. */
  confirmQuestionAiSolutions(path: string, questionId: string): Promise<QuestionContentSaveResult>;
  undoQuestionContent(undoId: string): Promise<QuestionAttributeUndoResult>;
  /** Every saved copy of the questions the teacher took out of the library. */
  readRemovedQuestions?(): Promise<QuestionBankRemovals>;
  /**
   * Takes questions out of the library or puts them back, each with every copy the library shows as the same
   * question. The documents keep their questions; only the library's record in the workspace changes.
   */
  setQuestionsRemoved?(questions: Array<{ path: string; questionId: string }>, removed: boolean): Promise<QuestionBankRemovals>;
  /** The question library's tag groups for the open workspace. */
  readQuestionTagTree(): Promise<QuestionTagTree>;
  /** Saves the tag groups; resolves with the tree as stored (normalized). */
  writeQuestionTagTree(tree: QuestionTagTree): Promise<QuestionTagTree>;
  /** The workspace's choices about tagging: selected classifications by subject, and which groups came from a preset. Desktop window only. */
  readQuestionTagging?(): Promise<TaggingPreferences>;
  /** Changes them; `addPresets` records groups just added from a preset, `removePresets` forgets those of an add undone. Resolves with them as stored. Desktop window only. */
  updateQuestionTagging?(change: TaggingChange, workspaceRoot: string): Promise<TaggingPreferences>;
  backfillQuestionTags?(root: string, course: string, groupIds: string[]): Promise<TagBackfillResult>;
  stopTagBackfill?(root: string): Promise<void>;
  undoTagBackfill?(root: string, id: string): Promise<QuestionAttributeUndoResult>;
  onQuestionBankChange(listener: (change: QuestionBankChange) => void): () => void;
  /** Tag groups changed by ChalkLee AI; the window's own edits do not come back here. Desktop window only. */
  onQuestionTagTreeChange?(listener: (tree: QuestionTagTree) => void): () => void;
  /** Built-in assistant; available in the desktop window only. */
  assistant?: ChalkLeeAssistantApi;
  /** Directory organisations and their undo; desktop window only. */
  organize?: ChalkLeeOrganizeApi;
  /** Absent where plugins cannot run, such as the browser editor. */
  plugins?: ChalkLeePluginApi;
}

export interface ChalkLeeOrganizeApi {
  /** Records for these organisation ids in the current workspace; unknown ids are left out. */
  records(ids: string[]): Promise<OrganizeRecord[]>;
  /** Puts an organisation back exactly as recorded, without a model. */
  undo(id: string): Promise<OrganizeRecord>;
  /** An organisation in the current workspace was saved or undone, by anyone. */
  onChange(listener: (record: OrganizeRecord) => void): () => void;
}

export interface ChalkLeeAssistantApi {
  status(): Promise<AssistantStatus>;
  list(): Promise<AssistantConversationSummary[]>;
  open(id: string): Promise<AssistantConversation>;
  send(request: AssistantSendRequest): Promise<{ conversationId: string }>;
  abort(id: string): Promise<void>;
  retry(id: string): Promise<void>;
  /** Puts back what the latest run changed in documents; names what was put back and what could not be. */
  undoRun(id: string): Promise<{ restored: string[]; skipped: Array<{ path: string; reason: string }> }>;
  /** Restores what was just put back from the latest reply; names what was restored and what could not be. */
  redoRun(id: string): Promise<{ restored: string[]; skipped: Array<{ path: string; reason: string }> }>;
  approve(id: string, approvalId: string, allow: boolean): Promise<void>;
  remove(id: string): Promise<void>;
  onEvent(listener: (event: AssistantEvent) => void): () => void;
  onUiRequest(listener: (request: AssistantUiRequest) => void): () => void;
  replyUiRequest(reply: AssistantUiReply): Promise<void>;
}
