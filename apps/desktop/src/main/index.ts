import { workspaceListing } from "../shared/workspaceListing";
import type { SkillDraft } from "../shared/skills";
import { assertNotChalkLeeOriginal, assertPdfPageCount, availableExportPath, availablePdfExportPath, exportSuffix, safeExportName, studentExportName, validatedPdfPage, validatedPrintScale } from "./workspace/pdfExport";
import { assertExportFormatEnabled } from "../shared/document/output";
import { saveWsdExport } from "./workspace/wsdExport";
import { renderChalkLeeWsd, renderChalkLeeDocx, setDocxDefaultFonts } from "./workspace/docxExport";
import { createChalkLeeMarkdown } from "../shared/document/mdExport";
import { readQuestionWhiteboard, readWhiteboardBlob, relocateQuestionWhiteboards, saveWhiteboardBlob, writeQuestionWhiteboard } from "./workspace/whiteboard";
import { exportWhiteboardPdfFile, exportWhiteboardPngFile, whiteboardPdf } from "./workspace/whiteboardExport";
import { readWorkspaceDocumentIdentity } from "./conversion/workspaceLinks";
import type { WhiteboardData, WhiteboardExportPdfRequest, WhiteboardExportPngRequest } from "../shared/whiteboard/types";
import { mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { randomUUID, randomBytes } from "node:crypto";
import path from "node:path";
import os from "node:os";
import { app, BrowserWindow, clipboard, ClipboardItem as ElectronClipboardItem, crashReporter, dialog, ipcMain, net, protocol, session, shell } from "electron";
import type { BrowserDownloadFile, BrowserDownloadRequest, ExportChalkLeeEditableRequest, ExportChalkLeeMdRequest, ExportChalkLeePdfRequest, WorkspaceChange, WorkspaceChangeKind, WorkspaceSnapshot, WorkspaceFileMutation, WorkspaceSplitPart } from "../shared/contracts";
import { ApplicationWriteTracker } from "./workspace/applicationWrites";
import { hideExistingWorkspaceStorage } from "./workspace/storage";
import { resolveSystemDocumentTarget, systemDocumentPaths, SystemDocumentQueue } from "./workspace/systemDocuments";
import { installQaHarness } from "./dev/qaHarness";
import { captureHtmlPage, type HtmlPageStep } from "./workspace/htmlPageShots";
import { isHtmlKind, isMarkdownKind } from "../shared/document/kinds";
import { isValidLayoutSamplePath } from "../shared/document/layoutSample";
import { copyPageVersion, createHtmlPageServer, createWorkspaceSkill, listWorkspacePageVersions, readWorkspacePage, restorePageVersion, HTML_PAGE_SCHEME, HTML_PAGE_SCHEME_PRIVILEGES, serveHtmlPageRequest } from "./workspace/htmlPages";
import { createWorkspaceChalkLee, createWorkspaceDirectory, documentFingerprint, documentKind, inspectWorkspaceDocument, openPaperHistoryId, PREVIEW_PAPER_BYTES, readWindowDocument, readWindowDocumentRange, readWorkspaceDocument, resolveWorkspaceEntry, scanWorkspace as scanWorkspaceFiles, writeWorkspaceDocument } from "./workspace/files";
import { openWorkspaceArchiveValidationCache } from "./workspace/archiveValidationCache";
import { availableRecentWorkspaces, forgetRecentWorkspace, parseRecentWorkspaces, rememberRecentWorkspace } from "./workspace/recentWorkspaces";
import { setAnswerLinks } from "./workspace/answerLinks";
import { relocateNoteMarks, setOriginalConversionNeeded } from "./workspace/conversionMarks";
import { dropFavorites, listFavorites, relocateFavorites, setFavorites } from "./workspace/favorites";
import { CLI_CONVERSION, conversionModelInUse, deleteAiService, draftAiCredentials, getAiCredentials, getAiSettings, getAssistantRunSettings, listAiModels, listAiServices, redrawRequirements, redrawWithConversionModel, revealAiKey, saveAiService, selectAiModel, setAiReasoning, setAssistantUsageLimit, setConversionRequirements, setConversionFallback, setRedrawRequirements, switchConversionForBalance, withLegacyTagPreference } from "./settings/ai";
import { detectCliInstallations } from "./agent/cli/detect";
import { defaultBridgeDataDirectory, mcpLaunchConfig, readAppPreferences, updateAppPreferences } from "./settings/preferences";
import { AppUpdateService, UPDATE_REPOSITORY } from "./settings/updates";
import type { AboutInfo, McpLaunchConfig, McpSettingsView, RemoteAccessView } from "../shared/settings/app";
import { PairingCode, REMOTE_ACCESS_PORT, RemoteDeviceStore, remoteAddresses } from "./agent/remoteAccess";
import JSZip from "jszip";
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { zipEntries, zipSize, zipStream } from "./workspace/zipDownload";
import { isIgnoredName } from "./workspace/treeEntries";
import { commandLineSafeLaunch, windowsAliasDirectory, windowsDirectoryLink, windowsShortPath } from "./agent/mcpLaunchPath";
import { aiProviderPreset, type AiReasoning, type AiServiceDraft, type AiServiceTestResult } from "../shared/settings/aiProviders";
import type { ImportCredentials } from "./conversion/model";
import { importSingleDocument, readImportHistory, readPaperImportRecord } from "./conversion/documentImport";
import { importDocumentByRules } from "./conversion/ruleImport";
import { ruleReadingInput } from "./conversion/ruleReading";
import { runConversionWork, setConversionWorkRunner } from "./conversion/conversionWork";
import { ConversionWorkWindow } from "./conversion/conversionWorkWindow";
import { readMarkerRules, writeMarkerRules } from "./workspace/conversionRules";
import { runImportAgent } from "./conversion/model";
import type { ImportImage, PreparedImport } from "../shared/conversion/types";
import { compileMarkerRules, normalizeMarkerRules, type RulePreview } from "../shared/conversion/markerRules";
import { BALANCE_PROBLEM, conversionServiceProblem } from "../shared/conversion/failure";
import type { ConversionBatchAction, StartConversionRequest } from "../shared/conversion/tasks";
import { ConversionTaskQueue } from "./conversion/taskQueue";
import { configureConversionStorage, removeUnusedConversionStorage } from "./conversion/cacheStorage";
import { removeAbsentDocumentStorage, workspaceDocuments } from "./workspace/absentDocuments";
import { applyProofread, readConvertedParts, configureConversionWriteBack } from "./conversion/proofread";
import { proofreadAutonomousDocument } from "./conversion/autonomous/run";
import { ConversionAnnouncer } from "./conversion/announcer";
import { ConversionWorkerHost } from "./conversion/workerHost";
import { downloadRemoteImage } from "./workspace/remoteImages";
import { readMarkdownImage } from "./workspace/markdownImages";
import { setPdfFigureRenderer } from "./conversion/sharpFigures";
import { conversionPartRequest, snapshotConversionSource, snapshotConversionSources } from "./conversion/sources";
import { WorkspaceFileOperations } from "./workspace/fileOperations";
import { workspacePathContains } from "../shared/workspace/paths";
import { builtInProgress, conversionDeletable, conversionInstruction, conversionIsActive, conversionRelayInstruction } from "../shared/conversion/tasks";
import { handleDesktop, invokeDesktop } from "./desktopHandlers";
import { createUnsavedCloseGuard } from "./unsavedClose";
import { createTrayCloseGuard } from "./trayClose";
import { createAppTray, trayAvailable, type AppTray } from "./tray";
import { ExternalImportService } from "./conversion/externalSession";
import { AsyncLocalStorage } from "node:async_hooks";
import { RemoteWorkspaces, WorkspaceUnavailable } from "./agent/remoteWorkspaces";
import { LocalAgentServer } from "./agent/localServer";
import { setCliRunHost } from "./agent/cli/runHost";
import { keepDoubaoQuestions } from "./agent/cli/doubaoQuestions";
import { DesktopDocumentLinks, resolveDesktopDocumentTarget } from "./workspace/documentLinks";
import { conversionTaskDocument, unfinishedConversionDocument } from "./conversion/taskDocument";
import { AgentEditorBridge } from "./agent/editorBridge";
import type { AgentEditorReply } from "../shared/agent/editing";
import { readWorkspaceTaggingPreferences, readWorkspaceTagTree, updateWorkspaceTaggingPreferences, writeWorkspaceTagTree } from "./questionBank/questionIndex";
import { DEFAULT_TAGGING_PREFERENCES } from "../shared/questionBank/taggingScope";
import { archiveSelection as archiveQuestionSelection } from "./questionBank/archiveSelection";
import { QuestionBankService } from "./questionBank/service";
import paperWorker from "./questionBank/paperWorker?modulePath";
import createQuestionBankWorker from "./questionBank/worker?nodeWorker";
import createArchiveValidationWorker from "./workspace/archiveValidationWorker?nodeWorker";
import createVersionWorker from "./workspace/versionWorker?nodeWorker";
import createWorkspaceTreeWorker from "./workspace/treeWorker?nodeWorker";
import createWorkspaceWatcherWorker from "./workspace/watcherWorker?nodeWorker";
import { WorkspaceTreeService } from "./workspace/treeService";
import { startWorkspaceWatcher } from "./workspace/watcher";
import { systemTrash } from "./workspace/systemTrash";
import { WorkspaceArchiveValidationService } from "./workspace/archiveValidationService";
import type { VerifyWorkspaceArchive } from "./workspace/archiveValidation";
import { backfillTags } from "./questionBank/tagBackfill";
import { undoTagEdit } from "./agent/tools/questionTags";
import { setConversionTagStore } from "./conversion/tagging";
import type { QuestionContentChange, QuestionContentNode, QuestionContentSaveResult } from "../shared/questionBank/contentEdit";
import { recognizePictureQuestions } from "./recognize/pictureQuestions";
import { settleRecognizedQuestions } from "./recognize/settleQuestions";
import type { PictureQuestionsResult } from "../shared/recognize/pictureQuestions";
import { figureThinking, redrawFigure, reviseFigure, validFigureRedrawRequest } from "./redraw/figureRedraw";
import { addFigureStep, figuresWithSteps, readFigureSteps } from "./redraw/figureSteps";
import { FIGURE_SAID_MAX_LENGTH, figureRedrawInstruction, type FigureRedrawResult } from "../shared/redraw/figureRedraw";
import { normalizeSourceFrameHandOff, sourceFrameInstruction } from "../shared/agent/sourceFrameHandOff";
import { migrateQuestionArchive } from "./workspace/archiveMigration";
import { ensureArchiveGuide } from "./workspace/archiveGuide";
import { COLLECTION_FOLDERS, LEGACY_COLLECTION_FOLDER, archivePreview, type DeletedQuestionCopy, isQuestionCollectionPath, normalizeQuestionAttributePatch, questionPaperName, saveQuestionCopies, type KeptQuestions, type QuestionAttributeChange, type QuestionAttributePatch, type QuestionAttributeSaveResult, type QuestionAttributeUndoResult, type QuestionsEditResult, type QuestionTarget, type ReplacementQuestion } from "../shared/questionBank/search";
import { AgentWorkspaceService, type KnowledgeMarkChange } from "./agent/workspace";
import type { KnowledgeContentChange } from "../shared/questionBank/knowledgeEdit";
import { knowledgeMarksFor, withKnowledgeDetails, withoutKnowledge, type KnowledgeDetailsPatch, type KnowledgeUndoResult } from "../shared/questionBank/knowledgeMarks";
import { renderChalkLeePdf, renderChalkLeePreview, renderSourcePages } from "./conversion/externalSession";
import { recognizeAssistantPages } from "./conversion/sourceOcr";
import { AssistantMemory } from "./agent/assistant/memory";
import { LayoutLibrary } from "./settings/layouts";
import type { ChalkLeeLayout } from "../shared/document/layouts";
import { BoxStyleLibrary } from "./settings/boxStyles";
import { PartStyleLibrary } from "./settings/partStyles";
import { FindPresetLibrary } from "./settings/findPresets";
import { registerBackupIpc, type FinishRestore } from "./settings/backupIpc";
import type { ChalkLeeNamedBoxStyle } from "../shared/document/boxStyleCheck";
import type { ChalkLeeNamedPartStyle } from "../shared/document/savedPartStyle";
import { AssistantService } from "./agent/assistant/service";
import { AssistantUiBridge } from "./agent/assistant/uiBridge";
import { normalizeAssistantSendRequest, type AssistantUiReply } from "../shared/agent/assistant";
import { classifyChalkLeeBlocks } from "./ai/blockTypes";
import type { ChalkLeeTypeAskRequest } from "../shared/ai/blockTypes";
import type { AppToolHost, PluginInstallResult, PluginPageRequest } from "./agent/tools/toolKit";
import type { PluginCapabilityHost } from "./plugins/capabilities";
import { BUILTIN_PLUGINS } from "./plugins/builtin";
import { PluginDataStore } from "./plugins/data";
import { registerPluginHandlers } from "./plugins/ipc";
import { pluginFromPage } from "./plugins/package";
import { createPluginServer, PLUGIN_SCHEME, PLUGIN_SCHEME_PRIVILEGES, type PluginServer } from "./plugins/server";
import { PluginStore } from "./plugins/store";
import { assistantPluginId, PLUGIN_API_VERSION, PLUGIN_LOCAL_PUBLISHER } from "../shared/plugins/manifest";
import { organizeEvents, organizeRecords, undoOrganize } from "./agent/tools/workspaceOrganize";
import { listPictureOriginals, readPictureOriginal } from "./workspace/pictureOriginals";
import { copyDocumentVersion, listDocumentVersions, listPaperVersions, readDocumentVersion } from "./workspace/versions";
import type { OpenPaperHistory } from "../shared/document/versions";
import { readChalkLeeArchive, readChalkLeeArchiveMetadata } from "@chalklee/format";
import { chooseSearch, deleteSearchConfig, getSearchSettings, revealSearchKey, saveSearchConfig, searchCredentials, searchDraftCredentials } from "./settings/search";
import { publicWebUrl, WebSearchService } from "./agent/webSearch";
import { isSearchProvider, type SearchConfigDraft } from "../shared/settings/webSearch";
import { chooseExternalOcr, chooseOcr, deleteOcrConfig, externalOcrFallbackAllowed, getOcrSettings, onOcrSwitched, revealOcrKey, saveOcrConfig, setExternalOcrFallback, switchExternalOcrForBalance, testOcrConnection } from "./settings/ocr";
import { isOcrProvider, type OcrConfigDraft } from "../shared/settings/ocr";
import { installLogging, logDirectoryForSharing, removeOldCrashDumps } from "./diagnostics/log";
import { acknowledgeMacUpdate, checkMacInstall, scheduleMacUpdate } from "./macUpgrade";
import type { UpdateDownload } from "./settings/updateDownload";
import { canRestartWindowsUpdate, cleanWindowsUpgradeFiles, windowsUpdateFailure } from "./windowsUpgrade";
import { installQuestionKindUpgrade } from "../shared/questionBank/settleTypes";
import { parseServerOptions, serverStatusLines, type ServerOptions } from "./serverMode";
import { allowFileKeyWithoutKeychain } from "./settings/secrets";
import { parseRemoteConnections, rememberRemoteConnection, remoteConnectionName, remoteConnectionOrigin, type StoredRemoteConnection } from "./remoteConnections";
import { installWindowControls, workspaceWindowOptions } from "./workspaceWindow";
import { DesktopAi } from "./agent/desktopAi";
import { checkRemoteConnection, externalAiChanged, isRemoteWindow, openRemoteWindow, registerRemoteAi } from "./remoteWindow";
import { readSettingsFile, writeSettingsFile } from "./settings/addedServices";

installQuestionKindUpgrade();

/** Started with --headless: a server without a window, reached by paired devices; see serverMode.ts. */
let serverOptions: ServerOptions | null = null;
try { serverOptions = parseServerOptions(process.argv); }
catch (error) { console.error(`[chalklee-server] ${error instanceof Error ? error.message : String(error)}`); app.exit(1); }
const serverMode = Boolean(serverOptions);
// A Linux server usually has no display: Chromium then draws its hidden pages (conversion, PDF) without one.
if (serverMode && process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY && !app.commandLine.hasSwitch("ozone-platform")) {
  app.commandLine.appendSwitch("ozone-platform", "headless");
}

// Acquire the lock before starting workers or the local server in a second process.
if (!app.requestSingleInstanceLock()) {
  if (serverMode) console.error("[chalklee-server] 这台电脑上已有 ChalkLee 在运行，请先退出它再启动服务。");
  app.exit(serverMode ? 1 : 0);
}
else startDiagnostics();

/** What a teacher can send when something goes wrong: the log file, and crash reports kept on this computer. */
function startDiagnostics(): void {
  installLogging({ directory: app.getPath("logs"), home: os.homedir() });
  const about = aboutInfo();
  console.info(`[app] ${about.name} ${about.version} 启动（${about.os} ${about.arch}，Electron ${about.electron}，${app.isPackaged ? "安装版" : "开发版"}，时区 ${Intl.DateTimeFormat().resolvedOptions().timeZone}）`);
  logMcpDesktopInvocation(process.argv);
  crashReporter.start({ uploadToServer: false });
  void removeOldCrashDumps(app.getPath("crashDumps"));
  if (app.isPackaged && process.platform === "win32") void cleanWindowsUpgradeFiles(path.dirname(process.execPath));
}

/** If a client drops ELECTRON_RUN_AS_NODE, the bridge command opens the desktop instead. */
function logMcpDesktopInvocation(args: readonly string[]): void {
  if (args.some(arg => /^mcp-bridge\.m?js$/i.test(path.basename(arg.replace(/^"|"$/g, ""))))) {
    console.warn("[chalklee-mcp] 桥接命令进入了桌面应用，而不是 STDIO；请检查 ELECTRON_RUN_AS_NODE 环境变量。");
  }
}

let mainWindow: BrowserWindow | null = null;
const webSearch = new WebSearchService(() => searchCredentials(() => getAiCredentials("assistant")));
let workspaceRoot: string | null = null;
const remoteWorkspaces = new RemoteWorkspaces(() => workspaceRoot, () => serverMode
  ? serverOptions?.additionalWorkspaces ?? []
  : (recentWorkspaces ?? []).filter(root => remoteDevices?.shared.includes(root)));
const pluginServer: PluginServer = createPluginServer(id => pluginStore.root(id));
const pluginStore = new PluginStore(path.join(app.getPath("userData"), "plugins"), {
  origin: id => pluginServer.origin(id),
  discard: folder => shell.trashItem(folder),
  builtins: BUILTIN_PLUGINS
});
/** Plugins with a save dialog open; each waits for the teacher before asking again. */
const pluginsSaving = new Set<string>();
let pluginHandlers: ReturnType<typeof registerPluginHandlers> | null = null;
/** ⇧⌘F file filter, ⌘, settings and ⌘N new ChalkLee: the app's window-wide shortcuts. */
const APP_SHORTCUT_KEYS = new Set(["f", ",", "n"]);
/** A teacher reads a plugin's permissions at their own pace. */
const PLUGIN_REVIEW_TIMEOUT_MS = 10 * 60_000;
const renderHtmlPage = async (file: string, screens?: number[], steps?: HtmlPageStep[], services = currentWorkspace()) => {
  const { htmlPages } = services;
  const watch = htmlPages.watchMisses();
  try {
    const shots = await captureHtmlPage(await htmlPages.pageUrl(file), screens, AbortSignal.any([assistantPreviews.signal, AbortSignal.timeout(60_000)]), steps);
    return { ...shots, errors: [...shots.errors, ...watch.misses.map(miss => `工作区中没有这个文件：${miss}`)] };
  } finally { watch.stop(); }
};
protocol.registerSchemesAsPrivileged([HTML_PAGE_SCHEME_PRIVILEGES, PLUGIN_SCHEME_PRIVILEGES]);
let pdfExportInProgress = false;
let activeImport: { sourcePath: string; controller: AbortController } | null = null;
let conversionQueue: ConversionTaskQueue;
let conversionWorker: ConversionWorkerHost;
let conversionWorkWindow: ConversionWorkWindow;
const conversionAnnouncer = new ConversionAnnouncer({
  window: () => mainWindow,
  workspaceRoot: () => workspaceRoot,
  reveal: task => {
    if (!mainWindow || mainWindow.isDestroyed()) { createWindow(); return; }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show(); mainWindow.focus();
    mainWindow.webContents.send("conversion:reveal", task?.id ?? null);
  }
});
let quitting = false;
let shutdownComplete = false;
let libraryEditing: Promise<unknown> = Promise.resolve();
const revealMainWindow = () => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show(); mainWindow.focus();
  return true;
};
let pendingUpdate: { download: UpdateDownload; finish(): void } | undefined;
let approvedUpdate: UpdateDownload | undefined;
let pendingRestore: { finish: FinishRestore; cancel(): void } | undefined;
let approvedRestore: FinishRestore | undefined;
const unsavedClose = createUnsavedCloseGuard({
  ask: kind => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed() || mainWindow.webContents.isCrashed()) return false;
    mainWindow.webContents.send("app:close-request", kind);
    return true;
  },
  reveal: revealMainWindow,
  cancelUpdate: () => pendingUpdate?.finish(),
  cancelRestore: () => pendingRestore?.cancel(),
  proceed: kind => {
    if (kind === "update") {
      approvedUpdate = pendingUpdate?.download;
      pendingUpdate?.finish();
    }
    if (kind === "restore") {
      approvedRestore = pendingRestore?.finish;
      pendingRestore = undefined;
    }
    if (kind === "close") mainWindow?.close();
    else app.quit();
  },
  edited: unsaved => { if (process.platform === "darwin" && mainWindow && !mainWindow.isDestroyed()) mainWindow.setDocumentEdited(unsaved); }
});
/** The notification-area icon: with the window hidden it is the way back, and the only way to quit. */
let appTray: AppTray | null = null;
/** Settings → 通用 decides whether closing hides the window; read before the window exists and on every change. */
let closeToTray = false;
/** The icon belongs to the habit: with the habit off, nothing is ever hidden, so nothing needs a way back. */
function keepTrayFor(enabled: boolean): void {
  closeToTray = enabled && trayAvailable;
  if (!closeToTray) {
    appTray?.close();
    appTray = null;
    return;
  }
  if (appTray) return;
  appTray = createAppTray({
    show: () => { if (app.isReady()) revealMainWindow(); },
    quit: () => app.quit()
  });
  if (!appTray) console.warn("[tray] 无法加载托盘图标，关闭窗口将结束 ChalkLee");
}
const trayClose = createTrayCloseGuard({
  tray: () => appTray !== null,
  closeToTray: () => closeToTray,
  quitting: () => quitting,
  hide: () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide(); }
});
let localAgentServer: LocalAgentServer | undefined;
const desktopAi = new DesktopAi(() => Boolean(localAgentServer?.listening && localAgentServer.mcpAvailable), () => mcpSettingsChanged());
function mcpSettingsChanged() {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("settings:mcp-changed");
  externalAiChanged();
}
/** From a window on another computer's workspace: apps are added, and connections allowed, only in this computer's own. */
function openMcpSettings() {
  if (revealMainWindow()) { mainWindow!.webContents.send("settings:open-mcp"); return; }
  createWindow();
  mainWindow!.webContents.once("did-finish-load", () => mainWindow?.webContents.send("settings:open-mcp"));
}
let localAgentServerError: string | undefined;
let remoteDevices: RemoteDeviceStore | undefined;
let remoteAccessError: string | undefined;
const remotePairing = new PairingCode(() => sendRemoteAccessChanged());
const remoteAccessPort = () => serverOptions?.port ?? (!app.isPackaged && process.env.CHALKLEE_REMOTE_PORT ? Number(process.env.CHALKLEE_REMOTE_PORT) : REMOTE_ACCESS_PORT);
let externalImports: ExternalImportService | undefined;
const desktopDocumentLinks = new DesktopDocumentLinks();
const systemDocuments = new SystemDocumentQueue((file, error) => {
  const message = error instanceof Error ? error.message : "请检查文件是否存在并重试。";
  dialog.showErrorBox(`无法打开《${path.basename(file)}》`, message);
});
app.on("open-file", (event, file) => {
  event.preventDefault();
  systemDocuments.enqueue([file]);
});
app.on("second-instance", (_event, commandLine, workingDirectory) => {
  logMcpDesktopInvocation(commandLine);
  // A server has no window to open documents in.
  if (serverMode) { console.warn("[chalklee-server] 已有一个 ChalkLee 在运行，没有再启动。"); return; }
  if (app.isReady()) reportWindowsUpdateFailure(commandLine);
  systemDocuments.enqueue(systemDocumentPaths(commandLine, workingDirectory, process.defaultApp));
  if (app.isReady()) focusDesktopWindow();
});
if (!serverMode && (process.platform !== "darwin" || process.defaultApp)) systemDocuments.enqueue(systemDocumentPaths(process.argv, process.cwd(), process.defaultApp));
const agentEditors = new AgentEditorBridge();
// Conversions tag questions; in the open workspace the tag groups they add go through its index and show at once.
setConversionTagStore({
  read: async root => {
    const preferences = await readWorkspaceTaggingPreferences(root).then(withLegacyTagPreference);
    const questionBank = workspaces.get(root)?.questionBank;
    if (!questionBank) return { tree: await readWorkspaceTagTree(root), used: [], preferences };
    return { tree: await questionBank.readTagTree(), used: (await questionBank.search({ query: "", limit: 1 })).facets.tagTree?.used ?? [], preferences };
  },
  update: async (root, change) => {
    const questionBank = workspaces.get(root)?.questionBank;
    if (!questionBank) return writeWorkspaceTagTree(root, change(await readWorkspaceTagTree(root)));
    const saved = await questionBank.writeTagTree(change(await questionBank.readTagTree()));
    sendToWorkspace(root, "question-tags:changed", saved);
  }
});
function checkWorkspaceMove(root: string, entryPath: string) {
  if ((activeImport && workspacePathContains(entryPath, activeImport.sourcePath)) || conversionQueue?.list().some(task =>
    task.workspaceRoot === root && conversionIsActive(task) &&
    [task.source.path, task.snapshot.path, task.retryOf, task.into].some(candidate => candidate && workspacePathContains(entryPath, candidate)))) {
    throw new Error("该项目中有正在转换的文档，请等待转换完成后再移动、重命名或删除。");
  }
}
const createFileOperations = () => new WorkspaceFileOperations({
  trash: systemTrash(entryPath => shell.trashItem(entryPath)),
  beforeChange: checkWorkspaceMove
});

const assistantUi = new AssistantUiBridge(request => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  mainWindow.webContents.send("assistant:ui-request", request);
  return true;
}, () => Boolean(mainWindow && !mainWindow.isDestroyed()));
/** Interface requests of conversations whose message came from a browser page: that page answers them. */
const pageAssistantUi = new Map<string, { page: string; bridge: AssistantUiBridge }>();
/** Where ChalkLee AI's steps show and ask: the desktop window, or the browser page (by id) the message came from. */
function assistantUiFor(client?: string, root = currentWorkspace().root) {
  if (!client) return assistantUi;
  const key = JSON.stringify([client, root]);
  let bridge = pageAssistantUi.get(key)?.bridge;
  if (!bridge) {
    for (const [id, other] of pageAssistantUi) if (other.bridge.idle && !localAgentServer?.pageOpen(other.page)) pageAssistantUi.delete(id);
    bridge = new AssistantUiBridge(request => {
      if (!localAgentServer?.pageOpen(client)) return false;
      localAgentServer.publish("assistant:ui-request", { page: client, request }, client, root ?? undefined);
      return true;
    }, () => true, { gone: "发出这条消息的浏览器页面已关闭。", silent: "浏览器页面没有响应，请确认页面仍然打开后重试。" });
    bridge.ready();
    pageAssistantUi.set(key, { page: client, bridge });
  }
  return bridge;
}
/** Layouts teachers saved, shared by every workspace; built-in ones come with the app. */
const layoutLibrary = new LayoutLibrary(path.join(app.getPath("userData"), "layouts.json"));
/** 我的样式: box styles teachers saved, shared by every workspace. */
const boxStyleLibrary = new BoxStyleLibrary(path.join(app.getPath("userData"), "box-styles.json"));
const partStyleLibrary = new PartStyleLibrary(path.join(app.getPath("userData"), "part-styles.json"));
/** 常用搜索: find-bar conditions teachers saved, shared by every document and both editors. */
const findPresetLibrary = new FindPresetLibrary(path.join(app.getPath("userData"), "find-presets.json"));
const assistantPreviews = new AbortController();
function sendToWorkspace(root: string, channel: string, value: unknown, desktop = true) {
  if (desktop && root === workspaceRoot && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, value);
  localAgentServer?.publish(channel, value, undefined, root);
}
const publishWorkspaceChange = (filePath: string, kind: WorkspaceChangeKind = "added") => {
  for (const root of workspaces.keys()) {
    if (workspacePathContains(root, filePath)) sendToWorkspace(root, "workspace:changed", { kind, path: filePath, at: Date.now() } satisfies WorkspaceChange);
  }
};
// A continued or repeated conversion updates the paper in place, through the same editors as a proofread.
configureConversionWriteBack({ editors: agentEditors, changed: publishWorkspaceChange });
/** Command-line tools call back in a new request, outside the original browser request. */
function toolWorkspace(root: string, client?: string) {
  const services = workspaces.get(root);
  if (!services || !(client ? remoteWorkspaces.includes(root) : root === workspaceRoot)) {
    throw new Error("工作区已切换，请回到原工作区或新建对话。");
  }
  return services;
}

/**
 * Window actions for tools working in `root`, as by hand: the built-in assistant, external agents over MCP, plugins,
 * and undoing an organisation from its card.
 */
const windowToolApp = (root: string, client?: string): Omit<AppToolHost, "memory"> => {
  const bank = () => toolWorkspace(root, client).questionBank;
  return {
    webSearch: (request, signal) => webSearch.run(request, signal),
    searchQuestions: request => bank().search(request),
    searchKnowledge: request => bank().searchKnowledge(request),
    questionCopies: (filePath, questionId) => bank().copies(filePath, questionId),
    orphanQuestions: async paths => archivePreview(await bank().orphans(paths)),
    ui: action => { toolWorkspace(root, client); return assistantUiFor(client, root).request(action); },
    startConversion: async (sourcePath, options) => {
      await getAiCredentials("conversion");
      const [source, ...apart] = await snapshotConversionSources(root, { sourcePath, ...(options?.into ? { into: options.into } : {}), ...(options?.part ? { part: options.part } : {}),
        ...(options?.joined?.length ? { joined: options.joined } : {}), ...(options?.fromJoined ? { fromJoined: true } : {}) }, files => conversionWorker.pdfPageCounts(files));
      if (options?.part) return conversionQueue.convertPart(source, options.part);
      const task = await conversionQueue.enqueue(source, options?.force, false, options?.batch);
      for (const other of apart) await conversionQueue.enqueue(other, options?.force, false, options?.batch);
      return task;
    },
    tags: {
      tree: () => bank().readTagTree(),
      writeTree: async tree => {
        const saved = await bank().writeTagTree(tree);
        sendToWorkspace(root, "question-tags:changed", saved);
        return saved;
      },
      documentsWith: tags => bank().documentsWithTags(tags)
    },
    plugins: {
      installPage: (file, request) => installPluginPage(root, file, request),
      list: () => pluginStore.list(),
      removedBuiltins: () => pluginStore.removedBuiltinManifests(),
      restoreBuiltin: async id => { const plugin = await pluginStore.restoreBuiltin(id); pluginHandlers?.changed(); return plugin; },
      remove: async id => { if (!pluginHandlers) throw new Error("插件中心尚未就绪。"); await pluginHandlers.remove(id); },
      share: async id => { if (!pluginHandlers) throw new Error("插件中心尚未就绪。"); return pluginHandlers.share(id); }
    },
    conversions: () => conversionQueue.list().filter(task => task.workspaceRoot === root),
    conversionAction: async (id, action) => {
      requireConversion(root, id);
      if (action === "resume" || action === "proofread") await getAiCredentials("conversion");
      return action === "stop" ? conversionQueue.stop(id) : action === "resume" ? conversionQueue.resume(id) : action === "proofread" ? conversionQueue.proofread(id) : conversionQueue.skipProofread(id);
    }
  };
};
/** Documents and window actions for tools working in `root`. */
const windowToolContext = (root: string, agent = "ChalkLee AI", client?: string) => ({
  documents: new AgentWorkspaceService({
    workspace: async () => {
      toolWorkspace(root, client);
      return root;
    },
    editorUrl: file => localAgentServer?.editorUrl(file) ?? "",
    changed: publishWorkspaceChange,
    editors: agentEditors,
    renderPreview: (bytes, pages, signal, measure, version) => renderChalkLeePreview(bytes, pages, assistantPreviews.signal, signal, measure, version),
    renderPdf: (bytes, view) => renderChalkLeePdf(bytes, view, assistantPreviews.signal),
    renderDocx: async (bytes, view) => renderChalkLeeDocx(await readChalkLeeArchive(bytes), view),
    renderWsd: async (bytes, view) => renderChalkLeeWsd(await readChalkLeeArchive(bytes), view),
    renderSource: (pdf, pages, signal, measure) => renderSourcePages(pdf, pages, assistantPreviews.signal, signal, { measure }),
    recognizeSource: (pdf, pages, root, signal) => recognizeAssistantPages({ pdf, pages, root, signal,
      render: (bytes, selected, stop) => renderSourcePages(bytes, selected, assistantPreviews.signal, stop, { forOcr: true }) }),
    renderPage: (file, screens, steps) => renderHtmlPage(file, screens, steps, toolWorkspace(root, client)),
    history: file => readImportHistory(root, file),
    notes: () => toolWorkspace(root, client).questionBank.documentNotes(),
    layouts: layoutLibrary,
    agentName: () => agent,
    // A context serves one run: everything the run changes in an open paper undoes in one step.
    editGroup: randomUUID()
  }),
  app: windowToolApp(root, client)
});
const pluginCapabilities: PluginCapabilityHost = {
  workspaceRoot: () => workspaceRoot,
  data: new PluginDataStore(),
  // Named after the plugin, so a document's version history says who made it.
  tools: (root, plugin) => {
    const context = windowToolContext(root, plugin.manifest.name);
    return { surface: "plugin", root, documents: context.documents, app: context.app as AppToolHost };
  },
  ui: action => assistantUi.request(action),
  async saveFile(plugin, name, data) {
    const { id } = plugin.manifest, parent = mainWindow;
    if (!parent || parent.isDestroyed()) throw new Error("请在 ChalkLee 窗口中保存。");
    if (pluginsSaving.has(id)) throw new Error("请先完成上一次保存。");
    pluginsSaving.add(id);
    try {
      const extension = path.extname(name).slice(1).toLowerCase();
      const suggested = await availableExportPath(workspaceRoot ?? app.getPath("documents"), name, extension);
      const chosen = await dialog.showSaveDialog(parent, {
        title: "保存文件", defaultPath: suggested,
        filters: [{ name: `${extension.toUpperCase()} 文件`, extensions: [extension] }], properties: ["createDirectory", "showOverwriteConfirmation"]
      });
      if (chosen.canceled || !chosen.filePath) return false;
      const destination = path.extname(chosen.filePath).toLowerCase() === `.${extension}` ? chosen.filePath : `${chosen.filePath}.${extension}`;
      if (path.resolve(destination).split(path.sep).includes(".chalklee")) throw new Error("不能保存到应用内部文件夹，请选择其他位置。");
      await writeFileAtomically(destination, data);
      return true;
    } finally { pluginsSaving.delete(id); }
  }
};
/** ChalkLee AI's way in: the same review as an imported package, and only the teacher can answer it. */
async function installPluginPage(root: string, file: string, request: PluginPageRequest): Promise<PluginInstallResult> {
  const made = (await pluginStore.list()).filter(plugin => plugin.source === "assistant").map(plugin => plugin.manifest.id);
  const id = assistantPluginId(request.id, made, () => randomBytes(3).toString("hex"));
  const current = await pluginStore.get(id);
  const [major = 1, minor = 0, patch = -1] = current?.manifest.version.split(".").map(Number) ?? [];
  const contents = pluginFromPage({ ...request, id, publisher: PLUGIN_LOCAL_PUBLISHER, version: `${major}.${minor}.${patch + 1}`, apiVersion: PLUGIN_API_VERSION, author: current?.manifest.author ?? request.author }, (await readWorkspacePage(root, file)).data);
  const updated = await pluginStore.updateWithoutReview(contents, "assistant");
  if (updated) {
    pluginHandlers?.changed();
    return { status: "updated", name: updated.manifest.name, version: updated.manifest.version };
  }
  const review = await pluginStore.reviewContents(contents, "assistant");
  let approved = false;
  try { approved = await assistantUi.request<boolean>({ action: "plugin-review", review }, PLUGIN_REVIEW_TIMEOUT_MS) === true; }
  finally { if (!approved) pluginStore.discardReview(review.ticket); }
  if (!approved) return { status: "declined" };
  const plugin = await pluginStore.install(review.ticket);
  pluginHandlers?.changed();
  return { status: current ? "updated" : "installed", name: plugin.manifest.name, version: plugin.manifest.version };
}

keepDoubaoQuestions(path.join(app.getPath("userData"), "doubao-questions.json"));
// Conversions asked of a command-line tool open their runs at the same local server as ChalkLee AI's.
setCliRunHost(createMcp => {
  if (!localAgentServer?.listening) throw new Error(localAgentServerError ?? "ChalkLee 本地服务尚未就绪，请稍后再试。");
  return localAgentServer.registerRun(createMcp);
});
const assistantMemory = new AssistantMemory(path.join(app.getPath("userData"), "assistant-memory.json"));
const createAssistant = (root: string | null): AssistantService => new AssistantService({
  root: () => root && remoteWorkspaces.includes(root) ? root : null,
  runSettings: getAssistantRunSettings,
  fillCredentials: () => getAiCredentials("conversion").catch(() => null),
  memory: assistantMemory,
  stateDirectory: path.join(app.getPath("userData"), "assistant-pi"),
  // Browser pages follow the same conversations: whoever sends, every page sees the reply.
  emit: event => {
    if (root) sendToWorkspace(root, "assistant:event", event);
  },
  toolContext: (root, client) => windowToolContext(root, "ChalkLee AI", client),
  openCliRun: createMcp => {
    if (!localAgentServer?.listening) throw new Error(localAgentServerError ?? "ChalkLee 本地服务尚未就绪，请稍后再试。");
    return localAgentServer.registerRun(createMcp);
  }
});

// A desktop and any number of paired pages can use the same index and watcher. A remote
// request keeps its own services across awaits, even if the desktop opens a different folder.
function createWorkspaceServices(root: string | null) {
  return {
    root, lastVisit: Date.now(), pending: 0,
    assistant: createAssistant(root),
    htmlPages: createHtmlPageServer(() => root && remoteWorkspaces.includes(root) ? root : null),
    questionBank: new QuestionBankService(() => createQuestionBankWorker({ workerData: { paperWorker } }), change => {
      if (root && !quitting) sendToWorkspace(root, "question-bank:changed", change);
    }),
    archiveRenames: undefined as WorkspaceSnapshot["archiveRenames"],
    watcher: undefined as ReturnType<typeof startWorkspaceWatcher> | undefined,
    writes: new ApplicationWriteTracker(),
    files: createFileOperations(),
    rulePreview: undefined as { key: string; controller: AbortController; reading: Promise<PreparedImport> } | undefined,
    rulePreviewTurn: 0,
    libraryUndo: new Map<string, QuestionAttributeChange[]>(),
    knowledgeUndo: new Map<string, KnowledgeMarkChange[]>(),
    libraryContentUndo: new Map<string, QuestionContentChange[]>(),
    knowledgeContentUndo: new Map<string, KnowledgeContentChange[]>()
  };
}
type WorkspaceServices = ReturnType<typeof createWorkspaceServices>;
const workspaces = new Map<string, WorkspaceServices>();
const remoteRequest = new AsyncLocalStorage<WorkspaceServices>();
const emptyWorkspace = createWorkspaceServices(null);
function currentWorkspace() {
  return remoteRequest.getStore() ?? (workspaceRoot ? workspaces.get(workspaceRoot) : undefined) ?? emptyWorkspace;
}
function requireRoot() {
  const root = currentWorkspace().root;
  if (!root) throw new Error("尚未打开工作区。");
  return root;
}
function requireConversion(root: string, id: unknown) {
  if (!conversionQueue.list().some(task => task.id === id && task.workspaceRoot === root)) throw new Error("当前工作区没有这项转换任务。");
}
function pageWorkspace(url: string) {
  return [...workspaces.values()].find(service => service.htmlPages.isPageUrl(url)) ?? emptyWorkspace;
}

function createWindow(): void {
  desktopDocumentLinks.notReady();
  assistantUi.notReady();
  mainWindow = new BrowserWindow({
    ...workspaceWindowOptions(),
    title: "ChalkLee",
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.cjs"),
      // Successive searches replace many rendered cards. Keep the workspace
      // renderer's heap growth in check between major collections, without
      // lowering its heap limit or changing background worker settings.
      additionalArguments: ["--js-flags=--heap-growing-percent=60"],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  // Connections that skip the network stack's request checks must not leave the app either.
  mainWindow.webContents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
  mainWindow.webContents.on("preload-error", (_event, preloadPath, error) => {
    console.error(`[preload-error] ${preloadPath}`, error);
  });
  mainWindow.webContents.on("console-message", (details) => {
    if (details.level === "error") {
      console.error(`[renderer:error] ${details.message} (${details.sourceId}:${details.lineNumber})`);
    }
  });
  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (isMainFrame) console.error(`[renderer:load] ${errorCode} ${errorDescription} ${validatedURL}`);
  });
  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    unsavedClose.reset();
    if (mainWindow) agentEditors.unregisterOwner(`desktop:${mainWindow.webContents.id}`);
    desktopDocumentLinks.notReady();
    assistantUi.notReady();
    console.error(`[renderer:gone] ${details.reason} (exit ${details.exitCode})`);
  });
  let unresponsiveSince: number | undefined;
  mainWindow.on("unresponsive", () => {
    if (unresponsiveSince !== undefined) return;
    unresponsiveSince = performance.now();
    console.warn("[window] 主窗口未响应");
  });
  mainWindow.on("responsive", () => {
    if (unresponsiveSince === undefined) return;
    console.info(`[window] 主窗口已恢复响应（${Math.round(performance.now() - unresponsiveSince)} ms）`);
    unresponsiveSince = undefined;
  });
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  installWindowControls(mainWindow);
  mainWindow.webContents.on("did-start-navigation", (_event, _url, inPlace, isMainFrame) => {
    if (isMainFrame && !inPlace) { unsavedClose.reset(); desktopDocumentLinks.notReady(); assistantUi.notReady(); }
  });
  // With the tray setting on, closing only hides the window: the documents stay open with their edits, so nothing is
  // asked until a quit. Otherwise unsaved documents hold the close until the teacher decides in the app.
  mainWindow.on("close", event => {
    if (quitting) return;
    if (!unsavedClose.asking && !unsavedClose.within && trayClose.close()) { event.preventDefault(); return; }
    if (unsavedClose.hold("close")) event.preventDefault();
  });
  mainWindow.webContents.on("will-prevent-unload", event => { if (unsavedClose.approved) event.preventDefault(); });
  const editorOwner = `desktop:${mainWindow.webContents.id}`;
  // A committed reload has discarded every listener of the previous page. A cancelled navigation keeps them.
  mainWindow.webContents.on("did-navigate", () => agentEditors.unregisterOwner(editorOwner));
  mainWindow.on("closed", () => {
    unsavedClose.reset();
    agentEditors.unregisterOwner(editorOwner);
    desktopDocumentLinks.notReady();
    assistantUi.notReady();
    mainWindow = null;
    // Hidden helper windows such as the conversion worker would keep window-all-closed from firing.
    if (process.platform !== "darwin") app.quit();
  });
  installQaHarness(mainWindow);
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (publicWebUrl(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  // Keys typed in a workspace HTML page never reach the app's own listeners; its app-wide shortcuts are passed on,
  // while editing keys such as copy, paste and undo stay with the page.
  mainWindow.webContents.on("before-input-event", (event, input) => {
    const contents = mainWindow?.webContents;
    if (!contents || input.type !== "keyDown" || !(input.meta || input.control)) return;
    const key = input.key.toLowerCase();
    // The file filter is ⇧⌘F: a bare ⌘F stays with the page's own find.
    if (!APP_SHORTCUT_KEYS.has(key) || (key === "f" && !input.shift)) return;
    if (!contents.focusedFrame || !(currentWorkspace().htmlPages.isPageUrl(contents.focusedFrame.url) || pluginServer.isPluginUrl(contents.focusedFrame.url))) return;
    event.preventDefault();
    const init = { key: input.key, metaKey: input.meta, ctrlKey: input.control, shiftKey: input.shift, altKey: input.alt, bubbles: true, cancelable: true };
    void contents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent("keydown", ${JSON.stringify(init)}))`).catch(() => undefined);
  });
  // Links in a workspace HTML page open in the system browser; the preview stays on the page.
  mainWindow.webContents.on("will-frame-navigate", event => {
    const frame = event.frame, top = mainWindow?.webContents.mainFrame;
    // A plugin stays on its own pages; unlike a workspace page, it cannot send anyone, or anything, elsewhere.
    if (frame && pluginServer.isPluginUrl(frame.url)) {
      if (!pluginServer.sameOrigin(frame.url, event.url)) event.preventDefault();
      return;
    }
    if (!frame || !top || frame === top || frame.parent !== top || !currentWorkspace().htmlPages.isPageUrl(frame.url) || currentWorkspace().htmlPages.isPageUrl(event.url)) return;
    event.preventDefault();
    if (publicWebUrl(event.url)) void shell.openExternal(event.url);
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));
  }
}

const workspaceArchiveValidation = os.availableParallelism() >= 4
  ? new WorkspaceArchiveValidationService(() => createArchiveValidationWorker({}))
  : undefined;
const workspaceArchiveValidationDirectory = () => path.join(app.getPath("userData"), "workspace-archive-validation");
async function readDocumentHistoryInput(root: string, filePath: string, useValidationCache = true) {
  const { canonicalFile } = await inspectWorkspaceDocument(root, filePath);
  return Promise.all([
    readFile(canonicalFile),
    useValidationCache ? openWorkspaceArchiveValidationCache(workspaceArchiveValidationDirectory(), root) : undefined
  ]);
}
const workspaceTree = new WorkspaceTreeService(() => createWorkspaceTreeWorker({}));

async function scanWorkspace(directoryPath: string, browseFirst = false) {
  const scan = (verifyArchive?: VerifyWorkspaceArchive) => scanWorkspaceFiles(directoryPath, {
    archiveValidationCacheDirectory: workspaceArchiveValidationDirectory(),
    browseFirst, verifyArchive,
    readTree: root => workspaceTree.read(root)
  });
  const snapshot = await (workspaceArchiveValidation ? workspaceArchiveValidation.duringScan(scan) : scan());
  const renamed = workspaces.get(snapshot.root.path)?.archiveRenames;
  if (renamed) snapshot.archiveRenames = renamed;
  return snapshot;
}

/** Migrate only before the first scan, never underneath an active editor or watcher. */
async function scanOpeningWorkspace(directoryPath: string): Promise<WorkspaceSnapshot> {
  const root = await realpath(directoryPath);
  if (workspaces.has(root)) return scanWorkspace(root, true);
  const renamed = await migrateQuestionArchive(root, (workspace, from, to) => conversionQueue.relocatePaths(workspace, from, to),
    async () => {
      await conversionQueue.ready;
      checkWorkspaceMove(root, path.join(root, LEGACY_COLLECTION_FOLDER));
    });
  const snapshot = await scanWorkspace(root, true);
  if (renamed) snapshot.archiveRenames = renamed;
  return snapshot;
}

async function openWorkspace(directoryPath: string): Promise<WorkspaceSnapshot> {
  const snapshot = await scanOpeningWorkspace(directoryPath);
  await hideExistingWorkspaceStorage(snapshot.root.path);
  if (workspaceRoot && workspaceRoot !== snapshot.root.path) activeImport?.controller.abort();
  if (workspaceRoot !== snapshot.root.path) await currentWorkspace().files.clearClipboard();
  activateWorkspace(snapshot);
  workspaceRoot = snapshot.root.path;
  recentWorkspaces = rememberRecentWorkspace(await recentWorkspaceList(), workspaceRoot);
  if (!process.env.CHALKLEE_DEV_WORKSPACE) await persistWorkspaceState(workspaceRoot, recentWorkspaces);
  if (!serverMode) await pruneSharedWorkspaces().catch(error => console.error("[remote] 无法更新共享工作区", error));
  void removeUnusedConversionStorage(snapshot.root.path).catch(error => console.warn("[conversion-cache] 无法清理长期未用的转换缓存", error));
  void (async () => {
    // A copy an earlier version kept stays while an unfinished conversion, in any workspace, may still read it.
    await conversionQueue?.ready;
    const taskSources = conversionQueue?.list().filter(task => task.status !== "completed").map(task => task.sourceHash) ?? [];
    await removeAbsentDocumentStorage(snapshot.root.path, () => workspaceDocuments(snapshot, taskSources));
  })().catch(error => console.warn("[workspace] 无法清理已不在工作区的文档的版本记录", error));
  return snapshot;
}

function activateWorkspace(snapshot: WorkspaceSnapshot) {
  const rootPath = snapshot.root.path;
  const existing = workspaces.get(rootPath);
  if (existing) return existing;
  // Backfill existing archives when a workspace is first attached. Empty workspaces stay untouched.
  for (const folder of COLLECTION_FOLDERS) {
    if (snapshot.root.children.some(node => node.kind === "directory" && node.name === folder)) void ensureArchiveGuide(rootPath, folder);
  }
  const services = createWorkspaceServices(rootPath);
  workspaces.set(rootPath, services);
  const { questionBank, writes } = services;
  services.archiveRenames = snapshot.archiveRenames;
  void questionBank.open(rootPath, snapshot.root, workspaceArchiveValidationDirectory(), snapshot.archiveRenames)
    .catch(error => { if (!quitting) console.error("[question-bank] 索引失败", error); });
  services.watcher = startWorkspaceWatcher(rootPath, () => createWorkspaceWatcherWorker({ workerData: rootPath }), message => {
    if ("error" in message) { console.warn("[workspace:watcher]", message.error); return; }
    if (workspaces.get(rootPath) !== services || quitting) return;
    const { kind, path: changedPath, stats } = message;
    // The index also follows the application's own saves, which the UI relay below skips.
    if (kind === "added" || kind === "changed") void questionBank.update(changedPath).catch(error => console.error("[question-bank] 更新失败", error));
    else if (kind === "removed" || kind === "directory-removed") void questionBank.remove(changedPath).catch(error => console.error("[question-bank] 更新失败", error));
    if ((kind === "added" || kind === "changed")
      && stats
      && writes.matches(changedPath, { modifiedAt: stats.mtimeMs, size: stats.size })) return;
    const change: WorkspaceChange = { kind, path: changedPath, at: Date.now() };
    sendToWorkspace(rootPath, "workspace:changed", change);
  });
  return services;
}

// Long polling touches each connected workspace at least every 25 seconds. Release idle workers
// once clients have gone, after outstanding requests, conversions and AI responses finish.
setInterval(() => {
  for (const [root, services] of workspaces) {
    if (quitting || root === workspaceRoot || services.pending || Date.now() - services.lastVisit < 90_000 || services.assistant.busy) continue;
    if (conversionQueue?.list().some(task => task.workspaceRoot === root && conversionIsActive(task))) continue;
    workspaces.delete(root);
    services.rulePreview?.controller.abort();
    void Promise.allSettled([services.watcher?.close(), services.assistant.shutdown(), services.questionBank.dispose()]);
  }
}, 30_000).unref();

/** Browser editor requests that open a dialog over the desktop window. */
const WINDOW_DIALOG_CHANNELS = new Set(["chalklee:export-pdf", "chalklee:export-docx", "chalklee:export-wsd", "chalklee:export-md", "chalklee:choose-image"]);

async function openDocumentInApp(input: unknown) {
  if (serverMode) throw new Error("这台 ChalkLee 没有窗口，请在浏览器中打开文档。");
  if (!workspaceRoot) throw new Error("尚未打开工作区。");
  const root = workspaceRoot;
  const target = await resolveDesktopDocumentTarget(root, input);
  if (workspaceRoot !== root) throw new Error("工作区已切换，请重新打开文档链接。");
  const opened = desktopDocumentLinks.open(target);
  focusDesktopWindow();
  await opened;
}

function focusDesktopWindow() {
  if (!mainWindow) createWindow();
  const window = mainWindow!;
  if (window.isMinimized()) window.restore();
  window.show();
  app.focus({ steal: true });
  window.focus();
}

async function openSystemDocument(file: string) {
  const target = await resolveSystemDocumentTarget(file, workspaceRoot);
  const opened = desktopDocumentLinks.open(target, 60_000);
  focusDesktopWindow();
  await opened;
  app.addRecentDocument(target.file.path);
}

function registerRemoteImageIpc(): void {
  // A Markdown original's web-address pictures are read here: the conversion window cannot read another origin.
  ipcMain.handle("remote-image:fetch", async (event, value: unknown) => {
    if (!conversionWorker.owns(event.sender)) throw new Error("网络图片仅用于文档转换。");
    try {
      const { mediaType, data } = await downloadRemoteImage(String(value ?? ""));
      return { ok: true as const, mediaType, data };
    } catch (error) {
      return { ok: false as const, reason: error instanceof Error ? error.message : "网络图片下载失败。" };
    }
  });
}

const ASSISTANT_CHANNELS = ["assistant:status", "assistant:list", "assistant:open", "assistant:send", "assistant:abort", "assistant:retry", "assistant:undo-run", "assistant:redo-run", "assistant:approve", "assistant:delete", "assistant:ui-reply"];
/** ChalkLee AI's requests, alike from the desktop window (no client) and from a browser page (its id). */
async function assistantRequest(channel: string, args: unknown[], client?: string): Promise<unknown> {
  const { assistant } = currentWorkspace();
  const id = String(args[0]);
  switch (channel) {
    case "assistant:status": {
      const settings = await getAiSettings();
      return { configured: settings.ready, model: settings.model || null };
    }
    case "assistant:list": return assistant.list();
    case "assistant:open": return assistant.open(id);
    case "assistant:send": return assistant.send(normalizeAssistantSendRequest(args[0]), client);
    case "assistant:abort": assistant.abort(id); return;
    case "assistant:retry": return assistant.retry(id, client);
    case "assistant:undo-run": return assistant.undoRun(id);
    case "assistant:redo-run": return assistant.redoRun(id);
    case "assistant:approve": assistant.approve(id, String(args[1]), args[2] === true); return;
    case "assistant:delete": return assistant.remove(id);
    case "assistant:ui-reply": assistantUiFor(client).reply(args[0] as AssistantUiReply); return;
  }
  throw new Error("应用操作不存在。");
}

function registerAssistantIpc(): void {
  // The desktop window's own requests; browser pages reach assistantRequest through the local server.
  const fromWindow = (event: Electron.IpcMainInvokeEvent) => {
    if (event.sender !== mainWindow?.webContents) throw new Error("ChalkLee AI 仅在 ChalkLee 窗口中可用。");
  };
  for (const channel of ASSISTANT_CHANNELS) ipcMain.handle(channel, (event, ...args: unknown[]) => { fromWindow(event); return assistantRequest(channel, args); });
  ipcMain.on("assistant:ui-ready", event => { if (event.sender === mainWindow?.webContents) assistantUi.ready(); });
  organizeEvents.on("changed", (root, record) => {
    if (root === workspaceRoot && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("organize:changed", record);
  });
  ipcMain.handle("organize:records", (event, ids: unknown) => {
    fromWindow(event);
    if (!workspaceRoot || !Array.isArray(ids)) return [];
    return organizeRecords(workspaceRoot, ids.slice(0, 200).filter((id): id is string => typeof id === "string"));
  });
  // Undo straight from the record, without asking a model: it works offline and does exactly what was recorded.
  ipcMain.handle("organize:undo", async (event, id: unknown) => {
    fromWindow(event);
    const root = workspaceRoot;
    if (!root) throw new Error("请先打开工作区。");
    const [record] = await organizeRecords(root, [String(id)]);
    if (!record) throw new Error("找不到这次整理的记录。");
    if (record.conversationId && currentWorkspace().assistant.isRunning(record.conversationId)) throw new Error("ChalkLee AI 正在处理，请等它完成后再撤销。");
    const { documents, app: windowApp } = windowToolContext(root);
    const result = await undoOrganize({ surface: "assistant", root, documents, app: { ...windowApp, memory: assistantMemory } }, record.id);
    if (record.conversationId) {
      const parts = [`用户在界面上撤销了目录整理 ${record.id}：已移回 ${result.restored} 项`, result.skipped?.length ? `未移回：${result.skipped.join("；")}` : "", result.keptFolders?.length ? `保留了仍有内容的新建文件夹：${result.keptFolders.join("、")}` : ""];
      await currentWorkspace().assistant.note(record.conversationId, `${parts.filter(Boolean).join("。")}。不要再撤销或重做这次整理，除非用户要求。`);
    }
    return (await organizeRecords(root, [record.id]))[0];
  });
}

/** Sends one short message to every listed model at once; names the models that failed. */
async function testAiCredentials(list: ImportCredentials[]): Promise<AiServiceTestResult> {
  const started = Date.now();
  const cli = list[0]?.cli;
  if (cli) {
    if (!localAgentServer?.listening) throw new Error(localAgentServerError ?? "ChalkLee 本地服务尚未就绪，请稍后再试。");
    const server = localAgentServer;
    const { testCliConnection } = await import("./agent/cli/run");
    await testCliConnection({ provider: cli.provider, model: list[0].model, ...(cli.command ? { command: cli.command } : {}), openRun: createMcp => server.registerRun(createMcp), signal: AbortSignal.timeout(90_000) });
    return { message: `已连接 ${aiProviderPreset(cli.provider).label}`, latencyMs: Date.now() - started };
  }
  const models = [...new Set(list.flatMap(credentials => [credentials.model, credentials.structureModel]).filter((item): item is string => Boolean(item)))];
  const base = list[0];
  const results = await Promise.allSettled(models.map(model =>
    runImportAgent({ ...base, model }, "请只回复：连接成功", [], AbortSignal.timeout(30000), "你是连接测试助手，请简短回复。")));
  const failed = results.flatMap((result, index) => result.status === "rejected" ? [{ model: models[index], reason: result.reason }] : []);
  if (failed.length === models.length && failed.length) throw failed[0].reason;
  if (failed.length) throw new Error(`${failed.map(item => item.model).join("、")} 不可用：${failed[0].reason instanceof Error ? failed[0].reason.message : "连接失败"}`);
  return { message: `已连接 ${models.join("、")}`, latencyMs: Date.now() - started };
}

let mcpBridgeLaunch: Promise<{ launch: McpLaunchConfig; safe: boolean }> | null = null;
/** Worked out once per run: on Windows it may ask cmd.exe for 8.3 names or create a junction. */
function bridgeLaunch() {
  return mcpBridgeLaunch ??= (async () => {
    // Opened through the junction, ChalkLee would otherwise point the junction at itself.
    const real = (file: string) => process.platform === "win32" ? realpath(file).catch(() => file) : Promise.resolve(file);
    const launch = mcpLaunchConfig({
      execPath: await real(process.execPath), bridgePath: await real(app.isPackaged ? path.join(process.resourcesPath, "mcp-bridge.mjs") : path.join(__dirname, "mcp-bridge.js")),
      dataDirectory: app.getPath("userData"), defaultDataDirectory: defaultBridgeDataDirectory()
    });
    if (process.platform !== "win32") return { launch, safe: true };
    return commandLineSafeLaunch(launch, { shortPath: windowsShortPath, link: windowsDirectoryLink, aliasDirectory: windowsAliasDirectory() });
  })();
}

async function mcpSettingsView(): Promise<McpSettingsView> {
  const server = localAgentServer;
  const bridge = await bridgeLaunch();
  return {
    remoteTarget: desktopAi.label,
    remotePaused: desktopAi.paused,
    enabled: server?.mcpAvailable ?? true,
    running: Boolean(server?.listening),
    url: server?.origin ? `${server.origin}/mcp` : "",
    ...(localAgentServerError ? { error: localAgentServerError } : {}),
    launch: bridge.launch,
    ...(bridge.safe ? {} : { launchUnsafe: true }),
    activeAgentConversions: conversionQueue?.list().filter(task => task.agent && conversionIsActive(task)).length ?? 0,
    platform: process.platform
  };
}

function remoteAccessView(): RemoteAccessView {
  const running = Boolean(localAgentServer?.remoteListening);
  return {
    enabled: serverMode || (remoteDevices?.enabled ?? false),
    ...(!serverMode ? { sharedWorkspaces: remoteDevices?.shared ?? [] } : {}),
    running,
    ...(remoteAccessError ? { error: remoteAccessError } : {}),
    addresses: running ? remoteAddresses(remoteAccessPort()) : [],
    ...(running ? { pairing: remotePairing.current() } : {}),
    devices: (remoteDevices?.devices ?? []).map(({ id, name, pairedAt, lastSeenAt }) => ({ id, name, pairedAt, ...(lastSeenAt ? { lastSeenAt } : {}) }))
  };
}

function sendRemoteAccessChanged() {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("settings:remote-changed", remoteAccessView());
  // Without a window, paired devices manage devices, and the console shows a new code for a first device.
  if (serverMode) { localAgentServer?.publish("settings:remote-changed", remoteAccessView()); printServerStatus(); }
}

let serverStatusTimer: NodeJS.Timeout | undefined;
/**
 * A server's console: where it can be opened, and the code a first device types, printed again with each new code
 * until a device is paired; more devices are added from a paired one's settings.
 */
function printServerStatus() {
  clearTimeout(serverStatusTimer);
  if (!serverMode || !workspaceRoot || !localAgentServer?.remoteListening) return;
  const devices = remoteDevices?.devices.length ?? 0;
  const pairing = devices ? undefined : remotePairing.current();
  process.stdout.write(`\n${serverStatusLines({ workspace: workspaceRoot, addresses: remoteAddresses(remoteAccessPort()), pairing, devices }).join("\n")}\n`);
  if (pairing) {
    serverStatusTimer = setTimeout(printServerStatus, Math.max(1_000, pairing.expiresAt - Date.now() + 1_000));
    serverStatusTimer.unref();
  }
}

/** Listens for other devices while the teacher has remote access on, after the local server is up. */
async function applyRemoteAccess() {
  const server = localAgentServer;
  if (!server?.listening || !remoteDevices) return;
  remoteAccessError = undefined;
  if (!remoteDevices.enabled && !serverMode) {
    await server.stopRemote();
    remotePairing.clear();
    return;
  }
  const port = remoteAccessPort();
  try {
    await server.startRemote(port);
    console.info(`[chalklee-remote] 远程访问已开启，端口 ${port}`);
  } catch (error) {
    remoteAccessError = (error as NodeJS.ErrnoException).code === "EADDRINUSE" ? `端口 ${port} 已被其他程序占用，请关闭它后重新打开远程访问。`
      : error instanceof Error ? error.message : "远程访问启动失败。";
    console.warn(`[chalklee-remote] ${remoteAccessError}`);
  }
}

/**
 * An export for the browser editor, returned to download on its own device: no dialog on this computer and
 * nothing written into the workspace.
 */
/** A name a browser sent for a file: its last part only, without characters no folder may hold. */
function uploadedFileName(value: unknown) {
  const name = (typeof value === "string" ? value : "").split(/[\\/]/).pop()!.replace(/[\u0000-\u001f:*?"<>|]/g, "").trim().slice(0, 180);
  return name && name !== "." && name !== ".." ? name : "未命名";
}

/**
 * A paired device saves files and folders of the workspace as they are: one file as itself, a folder or several
 * entries as a ZIP. Nothing inside hidden folders such as `.chalklee/` is offered, and the archive is made when the
 * device opens the link, so it holds the files as they are then.
 */
async function offerWorkspaceDownload(paths: unknown, page?: string): Promise<{ url: string; name: string }> {
  const root = currentWorkspace().root;
  const server = localAgentServer;
  if (!root || !server) throw new Error("尚未打开工作区。");
  if (!Array.isArray(paths) || !paths.length || paths.length > 1000 || !paths.every(item => typeof item === "string")) throw new Error("请选择要下载的文件。");
  const entries = await Promise.all(paths.map(async item => {
    const entry = await resolveWorkspaceEntry(root, item);
    if (entry.relativePath !== "." && entry.relativePath.split(path.sep).some(isIgnoredName)) throw new Error("这个文件不能下载。");
    return entry;
  }));
  if (entries.length === 1 && entries[0].kind === "file") {
    const file = entries[0].path;
    const name = path.basename(file);
    // Sent at the size it had when asked for: a file that grows meanwhile is cut there, one that shrinks fails.
    return { name, url: server.offerDownload({ name, open: async () => {
      if (!await remoteWorkspaces.available(root)) throw new Error("工作区已无法访问。");
      const size = (await stat(file)).size;
      return { size, stream: size ? createReadStream(file, { end: size - 1 }) : Readable.from([]) };
    } }, page) };
  }
  // Checked now, so a folder too large to pack is reported here rather than as a failed download.
  await zipEntries(entries.map(entry => entry.path));
  const first = path.basename(entries[0].path);
  const name = entries.length === 1 ? `${first}.zip` : `${first} 等 ${entries.length} 项.zip`;
  return { name, url: server.offerDownload({ name, open: async () => {
    if (!await remoteWorkspaces.available(root)) throw new Error("工作区已切换，请重新下载。");
    const packed = await zipEntries(entries.map(entry => entry.path));
    return { size: zipSize(packed), stream: zipStream(packed) };
  } }, page) };
}

async function browserDownload(input: BrowserDownloadRequest): Promise<BrowserDownloadFile[]> {
  const root = currentWorkspace().root;
  if (!root) throw new Error("尚未打开工作区。");
  const { format, request } = input ?? {} as BrowserDownloadRequest;
  assertExportFormatEnabled(format);
  if (format === "whiteboard-pdf") {
    assertWorkspaceChalkLeePath(root, request.sourcePath);
    const pdf = await whiteboardPdf(request);
    if (currentWorkspace().root !== root) throw new Error("工作区已切换，请重新导出。");
    const name = safeExportName(request.suggestedName, "pdf", "");
    return [{ name, mediaType: "application/pdf", data: pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength) as ArrayBuffer }];
  }
  if (format !== "pdf" && format !== "docx" && format !== "wsd" && format !== "md") throw new Error("不支持的导出格式。");
  const markdown = typeof request?.sourcePath === "string" && isMarkdownKind(path.extname(request.sourcePath).slice(1).toLocaleLowerCase());
  if (markdown) throw new Error("浏览器中请点“打印”，在打印窗口中选择“存储为 PDF”。");
  const sourcePath = assertWorkspaceChalkLeePath(root, request.sourcePath);
  if ((await resolveWorkspaceEntry(root, sourcePath)).kind !== "file") throw new Error("只能从当前文档导出。");
  if (!(request.data instanceof ArrayBuffer)) throw new Error("未收到当前文档内容，请重新打开文档后再导出。");
  const checked = (bytes: Uint8Array) => {
    if (currentWorkspace().root !== root) throw new Error("工作区已切换，请重新导出。");
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  };
  if (format === "pdf") {
    const pdfRequest = request as ExportChalkLeePdfRequest;
    if (pdfExportInProgress) throw new Error("已有 PDF 正在生成，请稍候再试。");
    pdfExportInProgress = true;
    try {
      const archive = new Uint8Array(pdfRequest.data!);
      const studentCopy = Boolean(pdfRequest.view?.studentCopy);
      const name = safeExportName(pdfRequest.suggestedName, "pdf", exportSuffix(pdfRequest.view));
      const teacher = await renderChalkLeePdf(archive, studentCopy ? { ...pdfRequest.view, pages: undefined } : (pdfRequest.view ?? {}), assistantPreviews.signal);
      if (teacher.byteLength < 5 || teacher.subarray(0, 5).toString("ascii") !== "%PDF-") throw new Error("PDF 生成结果无效，请重试。");
      const files: BrowserDownloadFile[] = [{ name, mediaType: "application/pdf", data: checked(teacher) }];
      if (studentCopy) {
        const student = await renderChalkLeePdf(archive, { ...pdfRequest.view, version: "student", answers: false, analysis: false, answerSpace: pdfRequest.view?.studentAnswerSpace !== false, notes: false, studentCopy: false, pages: undefined }, assistantPreviews.signal);
        files.push({ name: studentExportName(name), mediaType: "application/pdf", data: checked(student) });
      }
      return files;
    } finally {
      pdfExportInProgress = false;
    }
  }
  const archive = await readChalkLeeArchive(request.data);
  if (format === "docx" || format === "wsd") {
    const render = format === "wsd" ? renderChalkLeeWsd : renderChalkLeeDocx;
    const editable = request as ExportChalkLeeEditableRequest;
    const name = safeExportName(editable.suggestedName, format, exportSuffix({ version: editable.version, studentCopy: editable.studentCopy }));
    const mediaType = format === "wsd" ? "application/octet-stream" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    const files: BrowserDownloadFile[] = [{ name, mediaType, data: checked(await render(archive, editable)) }];
    if (editable.studentCopy && (editable.answers || editable.analysis || editable.notes)) {
      const student = await render(archive, { ...editable, version: "student", answers: false, analysis: false, answerSpace: editable.studentAnswerSpace !== false, notes: false, studentCopy: false });
      files.push({ name: studentExportName(name), mediaType, data: checked(student) });
    }
    return files;
  }
  const md = request as ExportChalkLeeMdRequest;
  const name = safeExportName(md.suggestedName, "md", exportSuffix({ version: md.version }));
  const base = name.replace(/\.md$/i, "");
  // Pictures travel with it in a folder named after the file, packed together into one download.
  const exported = createChalkLeeMarkdown(archive, { ...md, assetFolder: `${base} 图片` });
  const text = new TextEncoder().encode(exported.markdown);
  if (!exported.assets.length) return [{ name, mediaType: "text/markdown", data: checked(text) }];
  const zip = new JSZip();
  zip.file(name, text);
  for (const asset of exported.assets) zip.file(asset.path, asset.data);
  return [{ name: `${base}.zip`, mediaType: "application/zip", data: checked(await zip.generateAsync({ type: "uint8array" })) }];
}

function aboutInfo(): AboutInfo {
  const system = process.platform === "darwin" ? `macOS ${process.getSystemVersion()}` : process.platform === "win32" ? `Windows ${os.release()}` : `${os.type()} ${os.release()}`;
  return {
    name: app.getName(), version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node,
    os: system, arch: process.arch, dataDirectory: app.getPath("userData")
  };
}

/** Packaged builds carry LICENSE.txt in the resources folder; development runs read the repository copy. */
function licensePath(): string {
  return app.isPackaged ? path.join(process.resourcesPath, "LICENSE.txt") : path.resolve(app.getAppPath(), "../../LICENSE");
}

declare const __UPDATE_CHANNEL__: import("./settings/updateChannel").UpdateChannel | null;
let appUpdates: AppUpdateService | null = null;
let startupUpdateTimer: ReturnType<typeof setTimeout> | null = null;

function cancelStartupUpdateCheck() {
  if (startupUpdateTimer) clearTimeout(startupUpdateTimer);
  startupUpdateTimer = null;
}

function reportWindowsUpdateFailure(args: readonly string[]) {
  if (process.platform !== "win32" || !app.isPackaged) return;
  const message = windowsUpdateFailure(args);
  if (message) updateService().reportInstallFailure(message);
  return message;
}

function updateService(): AppUpdateService {
  const channel = typeof __UPDATE_CHANNEL__ !== "undefined" && __UPDATE_CHANNEL__;
  const restart = app.isPackaged && !!channel && (
    (process.platform === "win32" && channel.windowsRestart === true)
    || (process.platform === "darwin" && channel.macRestart === true)
  );
  appUpdates ??= new AppUpdateService({
    currentVersion: app.getVersion(),
    signed: channel ? {
      channel,
      directory: path.join(app.getPath("userData"), "updates"),
      request: fetch,
      restart,
      canRestart: process.platform === "win32" ? () => canRestartWindowsUpdate(process.execPath) : undefined,
      reveal: download => shell.showItemInFolder(download.file),
      install: async (download, restartRequested) => {
        if (!restartRequested) {
          const error = await shell.openPath(download.file);
          if (error) throw new Error("无法打开安装包，请重试。");
          return;
        }
        if (process.platform === "darwin") {
          await checkMacInstall().catch(() => { throw new Error("无法在当前位置更新，请从发布页下载安装包。"); });
        }
        if (activeImport || conversionQueue?.list().some(conversionIsActive)
          || [...workspaces.values()].some(service => service.assistant.busy)) {
          throw new Error("请等转换和 ChalkLee AI 任务完成后再更新。");
        }
        if (quitting || unsavedClose.asking || pendingUpdate) throw new Error("请先完成当前操作。");
        await new Promise<void>((resolve, reject) => {
          pendingUpdate = { download, finish: () => { pendingUpdate = undefined; resolve(); } };
          if (!unsavedClose.hold("update")) {
            pendingUpdate = undefined;
            reject(new Error("无法确认文档是否已保存，请稍后重试。"));
          }
        });
      }
    } : undefined,
    request: (input, init) => net.fetch(input instanceof URL ? input.href : input as string | Request, init),
    preferences: { read: readAppPreferences, update: updateAppPreferences },
    openExternal: url => shell.openExternal(url),
    onChange: state => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("settings:update-changed", state);
    }
  });
  return appUpdates;
}

/**
 * Settings a paired device may change when ChalkLee runs without a window, where nothing else can: services and their
 * keys (sent, never shown back), and the devices themselves.
 */
const serverSettingsHandlers = new Map<string, (...args: unknown[]) => unknown>();

function registerSettingsIpc(): void {
  // Settings change keys and agent access; only the desktop window may call them.
  const fromWindow = (event: Electron.IpcMainInvokeEvent) => {
    if (event.sender !== mainWindow?.webContents) throw new Error("请在 ChalkLee 桌面窗口中修改设置。");
  };
  const shared = (channel: string, handler: (...args: unknown[]) => unknown) => {
    serverSettingsHandlers.set(channel, handler);
    ipcMain.handle(channel, (event, ...args: unknown[]) => { fromWindow(event); return handler(...args); });
  };
  const draft = (value: unknown) => {
    if (!value || typeof value !== "object") throw new Error("设置内容无效。");
    return value as AiServiceDraft;
  };
  ipcMain.handle("ai:services", (event, purpose: unknown) => { fromWindow(event); return listAiServices(purpose === "assistant" ? "assistant" : "settings"); });
  /** Text fields of a configuration draft, checked before they reach the settings files. */
  const fields = (value: unknown, invalid: string, names: readonly string[]) => {
    if (!value || typeof value !== "object") throw new Error(invalid);
    const item = value as Record<string, unknown>;
    for (const name of names) if (item[name] !== undefined && typeof item[name] !== "string") throw new Error(invalid);
    return Object.fromEntries(names.filter(name => typeof item[name] === "string").map(name => [name, item[name] as string]));
  };
  const id = (value: unknown, invalid: string) => {
    if (typeof value !== "string" || !value) throw new Error(invalid);
    return value;
  };
  const searchDraft = (value: unknown): SearchConfigDraft => {
    const draft = fields(value, "联网搜索设置无效。", ["id", "name", "provider", "searchBaseUrl", "fetchBaseUrl", "apiKey"]);
    if (draft.provider !== undefined && !isSearchProvider(draft.provider)) throw new Error("暂不支持这个搜索提供商。");
    return draft as SearchConfigDraft;
  };
  shared("search:settings", () => getSearchSettings());
  shared("search:choose", (choice: unknown) => chooseSearch(id(choice, "请选择搜索服务。")));
  shared("search:save", (value: unknown) => saveSearchConfig(searchDraft(value)));
  shared("search:delete", (value: unknown) => deleteSearchConfig(id(value, "请选择要删除的搜索服务。")));
  ipcMain.handle("search:reveal-key", (event, value: unknown) => { fromWindow(event); return revealSearchKey(id(value, "请选择搜索服务。")); });
  shared("search:test", async (value: unknown) => {
    const credentials = await searchDraftCredentials(searchDraft(value));
    const started = Date.now();
    const result = await new WebSearchService(async () => credentials).run({ query: "中考数学试卷", count: 1 });
    return { results: result.sources.length, latencyMs: Date.now() - started };
  });
  const ocrDraft = (value: unknown): OcrConfigDraft => {
    const draft = fields(value, "文字识别设置无效。", ["id", "name", "provider", "apiKey", "secretKey", "model", "workspaceId", "baseUrl"]) as OcrConfigDraft;
    const external = (value as { external?: unknown }).external;
    if (external !== undefined && typeof external !== "boolean") throw new Error("文字识别设置无效。");
    if (external) draft.external = true;
    if (draft.provider !== undefined && !isOcrProvider(draft.provider)) throw new Error("暂不支持这个识别服务。");
    return draft as OcrConfigDraft;
  };
  shared("ocr:settings", () => getOcrSettings());
  shared("ocr:choose", (choice: unknown) => chooseOcr(id(choice, "请选择识别方式。")));
  shared("ocr:choose-external", (choice: unknown) => chooseExternalOcr(id(choice, "请选择识别方式。")));
  shared("ocr:external-fallback", (enabled: unknown) => setExternalOcrFallback(enabled === true));
  shared("ocr:save", (value: unknown) => saveOcrConfig(ocrDraft(value)));
  shared("ocr:delete", (value: unknown) => deleteOcrConfig(id(value, "请选择要删除的 OCR 模型。")));
  ipcMain.handle("ocr:reveal-key", (event, value: unknown, field: unknown) => {
    fromWindow(event);
    if (field !== "apiKey" && field !== "secretKey") throw new Error("请选择要查看的 Key。");
    return revealOcrKey(id(value, "请选择 OCR 模型。"), field);
  });
  shared("ocr:test", (value: unknown) => testOcrConnection(ocrDraft(value)));
  shared("ai:save-service", (value: unknown) => saveAiService(draft(value)));
  shared("ai:delete-service", (id: unknown) => deleteAiService(String(id)));
  ipcMain.handle("ai:reveal-key", (event, id: unknown) => { fromWindow(event); return revealAiKey(String(id)); });
  ipcMain.handle("ai:select-model", (event, serviceId: unknown, model: unknown) => { fromWindow(event); return selectAiModel(String(serviceId), String(model)); });
  shared("ai:set-assistant-usage-limit", (enabled: unknown) => {
    if (typeof enabled !== "boolean") throw new Error("AI 用量设置无效。");
    return setAssistantUsageLimit(enabled);
  });
  shared("ai:select-conversion-model", (serviceId: unknown, model: unknown) => selectAiModel(String(serviceId), String(model), "conversion"));
  shared("ai:set-conversion-fallback", (enabled: unknown) => setConversionFallback(enabled === true));
  shared("ai:set-conversion-requirements", (text: unknown) => setConversionRequirements(typeof text === "string" ? text : ""));
  shared("ai:select-redraw-model", (choice: unknown) => {
    if (choice === null) return redrawWithConversionModel();
    const { serviceId, model } = fields(choice, "请重新选择重画模型。", ["serviceId", "model"]);
    return selectAiModel(String(serviceId), String(model), "redraw");
  });
  shared("ai:set-redraw-requirements", (text: unknown) => setRedrawRequirements(typeof text === "string" ? text : ""));
  ipcMain.handle("ai:set-reasoning", (event, level: unknown) => { fromWindow(event); return setAiReasoning(String(level) as AiReasoning); });
  shared("ai:test-service", async (value: unknown) => testAiCredentials(await draftAiCredentials(draft(value), true)));
  shared("ai:list-models", (value: unknown) => listAiModels(draft(value)));
  shared("ai:detect-clis", () => detectCliInstallations());
  registerRemoteAi(desktopAi, openMcpSettings);
  ipcMain.handle("settings:mcp-local", event => { fromWindow(event); desktopAi.local(); return mcpSettingsView(); });
  ipcMain.handle("settings:mcp", event => { fromWindow(event); return mcpSettingsView(); });
  ipcMain.handle("settings:set-mcp-enabled", async (event, enabled: unknown) => {
    fromWindow(event);
    const preferences = await updateAppPreferences({ mcpEnabled: enabled === true });
    await localAgentServer?.setMcpEnabled(preferences.mcpEnabled);
    console.info(`[chalklee-mcp] 外部连接${preferences.mcpEnabled ? "已开启" : "已关闭"}`);
    mcpSettingsChanged();
    return mcpSettingsView();
  });
  shared("settings:remote", () => remoteAccessView());
  ipcMain.handle("settings:share-workspace", async (event, root: unknown, shared: unknown) => {
    fromWindow(event);
    if (!remoteDevices || serverMode) throw new Error("请在这台电脑的 ChalkLee 中设置远程访问。");
    if (typeof root !== "string" || !(await recentWorkspaceList()).includes(root)) throw new Error("这个工作区已从最近列表移除。");
    if (shared && await realpath(root).catch(() => null) !== root) throw new Error("找不到原来的工作区，请重新打开文件夹。");
    const next = new Set(remoteDevices.shared);
    if (shared === true) next.add(root); else next.delete(root);
    await remoteDevices.setShared([...next]);
    return remoteAccessView();
  });
  ipcMain.handle("settings:set-remote-enabled", async (event, enabled: unknown) => {
    fromWindow(event);
    if (!remoteDevices) throw new Error("ChalkLee 本地服务尚未就绪，请稍后再试。");
    await remoteDevices.setEnabled(enabled === true);
    await applyRemoteAccess();
    return remoteAccessView();
  });
  shared("settings:remove-remote-device", async (id: unknown) => {
    if (remoteDevices && typeof id === "string" && await remoteDevices.remove(id)) { localAgentServer?.disconnectRemote(); sendRemoteAccessChanged(); }
    return remoteAccessView();
  });
  ipcMain.handle("settings:close-to-tray", async event => { fromWindow(event); return (await readAppPreferences()).closeToTray; });
  ipcMain.handle("settings:document-fonts", (event, fonts: unknown) => { fromWindow(event); setDocxDefaultFonts(fonts); });
  ipcMain.handle("settings:set-close-to-tray", async (event, enabled: unknown) => {
    fromWindow(event);
    keepTrayFor((await updateAppPreferences({ closeToTray: enabled === true })).closeToTray);
    return closeToTray;
  });
  ipcMain.handle("settings:about", event => { fromWindow(event); return aboutInfo(); });
  ipcMain.handle("settings:update-state", event => { fromWindow(event); return updateService().getState(); });
  ipcMain.handle("settings:check-update", event => {
    fromWindow(event);
    // A second check would briefly block actions on the result already shown.
    cancelStartupUpdateCheck();
    return updateService().check({ silent: false });
  });
  ipcMain.handle("settings:dismiss-update", (event, version: unknown) => {
    fromWindow(event);
    if (typeof version !== "string" || !version.trim()) throw new Error("版本号无效。");
    return updateService().dismissUpdate(version);
  });
  ipcMain.handle("settings:manage-update", (event, action: unknown, version: unknown) => {
    fromWindow(event);
    if (event.senderFrame !== mainWindow?.webContents.mainFrame) throw new Error("请在主窗口中更新。");
    return updateService().manage(action, version);
  });
  ipcMain.handle("settings:open-update-download", (event, target: unknown) => {
    fromWindow(event);
    const kind = target === "release" ? "release" : "installer";
    return updateService().openDownload(kind);
  });
  ipcMain.handle("settings:reveal-data", async event => {
    fromWindow(event);
    const error = await shell.openPath(app.getPath("userData"));
    if (error) throw new Error(`无法打开数据目录：${error}`);
  });
  ipcMain.handle("settings:reveal-logs", async event => {
    fromWindow(event);
    const directory = await logDirectoryForSharing();
    const error = await shell.openPath(directory);
    if (error) throw new Error(`无法打开问题记录：${error}`);
  });
  ipcMain.handle("settings:open-license", async event => {
    fromWindow(event);
    const error = await shell.openPath(licensePath());
    if (error) throw new Error(`无法打开许可证：${error}`);
  });
  // 项目地址：固定指向上游开源仓库，不接受调用方传入的地址。
  ipcMain.handle("settings:open-project-home", async event => {
    fromWindow(event);
    await shell.openExternal(`https://github.com/${UPDATE_REPOSITORY}`);
  });
  ipcMain.handle("settings:copy-text", (event, text: unknown) => {
    fromWindow(event);
    if (typeof text !== "string" || text.length > 20000) throw new Error("复制内容无效。");
    clipboard.writeText(text);
  });
  ipcMain.handle("settings:read-text", event => {
    fromWindow(event);
    return clipboard.readText();
  });
  registerBackupIpc(() => mainWindow, async finish => {
    if (activeImport || conversionQueue?.list().some(conversionIsActive) || [...workspaces.values()].some(service => service.assistant.busy)) {
      throw new Error("请等转换和 ChalkLee AI 任务完成后再恢复设置。");
    }
    if (BrowserWindow.getAllWindows().some(isRemoteWindow)) throw new Error("请先保存并关闭连接到其他电脑的窗口。");
    if (quitting || unsavedClose.asking || pendingUpdate || pendingRestore) throw new Error("请先完成当前操作。");
    return new Promise<"cancelled">((resolve, reject) => {
      pendingRestore = { finish, cancel: () => { pendingRestore = undefined; resolve("cancelled"); } };
      if (!unsavedClose.hold("restore")) {
        pendingRestore = undefined;
        reject(new Error("无法确认文档是否已保存，请稍后重试。"));
      }
    });
  });
}

async function conversionText(workspaceRoot: string, sourcePath: string, resume: boolean) {
  const entry = await resolveWorkspaceEntry(workspaceRoot, sourcePath);
  await conversionQueue.ready;
  const tasks = [...conversionQueue.list()].reverse().filter(item => item.workspaceRoot === workspaceRoot && item.source.path === entry.path);
  const task = resume ? tasks.find(item => item.agent && item.status === "interrupted") : undefined;
  const relative = (file: string) => file.split(path.sep).join("/");
  // ChalkLee AI stopped short and saved a document: the app goes on from it rather than convert the original anew.
  const last = resume ? undefined : tasks[0], progress = last && !last.agent && last.result && !conversionIsActive(last) ? builtInProgress(last.result.record) : undefined;
  const kept = progress && await resolveWorkspaceEntry(workspaceRoot, last!.result!.file.path).catch(() => undefined);
  return progress && kept?.kind === "file" ? conversionRelayInstruction(relative(entry.relativePath), relative(kept.relativePath), progress)
    : conversionInstruction(relative(entry.relativePath), resume, task?.sessionId);
}

function registerIpc(): void {
  registerAssistantIpc();
  registerRemoteImageIpc();
  registerSettingsIpc();
  handleDesktop("agent-editor:register", async (event, id: string, candidate: string) => {
    if (event.sender !== mainWindow?.webContents || !workspaceRoot) throw new Error("编辑器连接不可用。");
    if (isValidLayoutSamplePath(candidate)) {
      return agentEditors.register(`desktop:${event.sender.id}`, id, candidate, request => event.sender.send("agent-editor:request", request));
    }
    return agentEditors.registerFile(`desktop:${event.sender.id}`, id, candidate, workspaceRoot, request => event.sender.send("agent-editor:request", request));
  });
  handleDesktop("agent-editor:unregister", (event, id: string) => agentEditors.unregister(`desktop:${event.sender.id}`, id));
  handleDesktop("agent-editor:reply", (event, reply: AgentEditorReply) => agentEditors.reply(`desktop:${event.sender.id}`, reply));
  handleDesktop("document:open-in-app", (_event, input: unknown) => openDocumentInApp(input));
  handleDesktop("box-styles:list", () => boxStyleLibrary.list());
  handleDesktop("box-styles:save", (_event, style: ChalkLeeNamedBoxStyle) => boxStyleLibrary.save(style));
  handleDesktop("box-styles:rename", (_event, id: string, name: string) => boxStyleLibrary.rename(id, name));
  handleDesktop("box-styles:delete", (_event, id: string) => boxStyleLibrary.delete(id));
  handleDesktop("part-styles:list", () => partStyleLibrary.list());
  handleDesktop("part-styles:save", (_event, style: ChalkLeeNamedPartStyle) => partStyleLibrary.save(style));
  handleDesktop("part-styles:rename", (_event, id: string, name: string) => partStyleLibrary.rename(id, name));
  handleDesktop("part-styles:delete", (_event, id: string) => partStyleLibrary.delete(id));
  handleDesktop("layouts:list", () => layoutLibrary.saved());
  handleDesktop("layouts:save", (_event, layout: ChalkLeeLayout) => layoutLibrary.save(layout));
  handleDesktop("layouts:rename", (_event, name: string, next: string) => layoutLibrary.rename(name, next));
  handleDesktop("layouts:delete", (_event, name: string) => layoutLibrary.delete(name));
  handleDesktop("find-presets:list", () => findPresetLibrary.list());
  handleDesktop("find-presets:save", (_event, input: { query: string; regexp: boolean }) => findPresetLibrary.save(input));
  handleDesktop("find-presets:delete", (_event, id: string) => findPresetLibrary.remove(id));
  handleDesktop("document:activate-workspace", async (event, requestId: string) => {
    if (event.sender !== mainWindow?.webContents) throw new Error("请在 ChalkLee 桌面应用中打开文件。");
    return openWorkspace(desktopDocumentLinks.workspaceToOpen(requestId));
  });
  ipcMain.on("app:unsaved-changes", (event, unsaved: unknown, inEditor: unknown) => {
    if (event.sender === mainWindow?.webContents) unsavedClose.report(unsaved === true, inEditor === true);
  });
  ipcMain.on("app:close-answer", (event, proceed: unknown) => {
    if (event.sender === mainWindow?.webContents) unsavedClose.answer(proceed === true);
  });
  ipcMain.on("document:open-ready", event => {
    if (event.sender !== mainWindow?.webContents) return;
    const window = mainWindow;
    if (process.platform === "darwin" && app.isPackaged) {
      void acknowledgeMacUpdate().catch(error => console.error("[update] 无法确认启动", error));
    }
    desktopDocumentLinks.ready(request => window.webContents.send("document:open-request", request));
    systemDocuments.ready(openSystemDocument);
  });
  ipcMain.on("document:opened", (event, requestId: unknown, error?: unknown) => {
    if (event.sender !== mainWindow?.webContents || typeof requestId !== "string") return;
    desktopDocumentLinks.complete(requestId, typeof error === "string" ? error : undefined);
  });
  const mutateEntry = async <T extends WorkspaceFileMutation>(operation: (root: string) => Promise<T>) => {
    const root = requireRoot();
    const result = await operation(root);
    if ((result.kind === "move" || result.kind === "rename") && result.targetPath) {
      for (const move of [{ sourcePath: result.sourcePath, targetPath: result.targetPath }, ...(result.attached ?? [])]) {
        await conversionQueue.relocatePaths(root, move.sourcePath, move.targetPath).catch(error => console.error("[workspace:conversion-paths]", error));
        await relocateQuestionWhiteboards(root, move.sourcePath, move.targetPath).catch(error => console.error("[workspace:whiteboard-paths]", error));
        await relocateNoteMarks(root, move.sourcePath, move.targetPath).catch(error => console.error("[workspace:note-marks]", error));
        await relocateFavorites(root, move.sourcePath, move.targetPath).catch(error => console.error("[workspace:favorites]", error));
      }
    }
    if (result.kind === "trash") await dropFavorites(root, result.sourcePath).catch(error => console.error("[workspace:favorites]", error));
    // The disk operation has succeeded even if a concurrent external change makes the full scan fail.
    return { ...result, snapshot: await scanWorkspace(root).catch(() => undefined) };
  };
  handleDesktop("workspace:file-clipboard", () => currentWorkspace().files.getClipboard());
  handleDesktop("workspace:set-file-clipboard", (_event, entryPath: string, operation: "copy" | "cut") => {
    const workspaceRoot = requireRoot();
    return currentWorkspace().files.setClipboard(workspaceRoot, entryPath, operation);
  });
  handleDesktop("workspace:clear-file-clipboard", () => currentWorkspace().files.clearClipboard());
  handleDesktop("workspace:paste-entry", (_event, directoryPath: string) => mutateEntry(root => currentWorkspace().files.paste(root, directoryPath)));
  handleDesktop("workspace:duplicate-entry", (_event, entryPath: string) => mutateEntry(root => currentWorkspace().files.duplicate(root, entryPath)));
  handleDesktop("workspace:rename-entry", (_event, entryPath: string, name: string) => mutateEntry(root => currentWorkspace().files.rename(root, entryPath, name)));
  handleDesktop("workspace:trash-entry", (_event, entryPath: string) => mutateEntry(root => currentWorkspace().files.trash(root, entryPath)));
  handleDesktop("workspace:transfer-entry", (_event, entryPath: string, directoryPath: string, operation: "copy" | "cut", withOriginals?: unknown) =>
    mutateEntry(root => currentWorkspace().files.transferTo(root, entryPath, directoryPath, operation, withOriginals === true)));
  // Desktop window only: it reads paths outside the workspace, so browser editors cannot reach it.
  ipcMain.handle("workspace:import-entries", (event, paths: unknown, directoryPath: unknown) => {
    if (event.sender !== mainWindow?.webContents) throw new Error("请在 ChalkLee 桌面窗口中导入文件。");
    if (typeof directoryPath !== "string") throw new Error("请拖到文件夹中。");
    if (!Array.isArray(paths) || !paths.length || paths.length > 200 || !paths.every(item => typeof item === "string" && path.isAbsolute(item))) throw new Error("没有可导入的文件。");
    return mutateEntry(root => currentWorkspace().files.importEntries(root, paths, directoryPath));
  });
  // A browser page's files from its own device, copied in as if dropped from Finder: names in use get a 副本.
  handleDesktop("workspace:upload-entries", async (_event, directoryPath: unknown, files: unknown) => {
    if (typeof directoryPath !== "string") throw new Error("请选择要上传到的文件夹。");
    const list = Array.isArray(files) ? files as Array<{ name?: unknown; data?: unknown }> : [];
    if (!list.length) throw new Error("没有可上传的文件。");
    if (list.length > 50) throw new Error("一次最多上传 50 个文件。");
    const staging = await mkdtemp(path.join(app.getPath("temp"), "chalklee-upload-"));
    try {
      const paths: string[] = [];
      for (const [index, file] of list.entries()) {
        if (!(file?.data instanceof ArrayBuffer)) throw new Error("文件内容无效，请重新选择。");
        // Each file in a folder of its own: two of the same name both arrive, the second as a 副本.
        const folder = path.join(staging, String(index));
        await mkdir(folder);
        const target = path.join(folder, uploadedFileName(file.name));
        await writeFile(target, new Uint8Array(file.data), { flag: "wx" });
        paths.push(target);
      }
      return await mutateEntry(root => currentWorkspace().files.importEntries(root, paths, directoryPath));
    } finally { await rm(staging, { recursive: true, force: true }); }
  });
  handleDesktop("workspace:merge-entries", (_event, paths: unknown, name: unknown) => {
    if (!Array.isArray(paths) || paths.length < 2 || paths.length > 200 || !paths.every(item => typeof item === "string")) throw new Error("请选择至少两份文件。");
    if (typeof name !== "string") throw new Error("请输入名称。");
    return mutateEntry(root => currentWorkspace().files.merge(root, paths, name));
  });
  handleDesktop("workspace:split-entry", (_event, entryPath: unknown, parts: unknown) => {
    if (typeof entryPath !== "string") throw new Error("请选择要拆分的文件。");
    const valid = (part: unknown) => {
      const item = part as { name?: unknown; pages?: unknown; firstId?: unknown; lastId?: unknown } | null;
      return !!item && typeof item.name === "string" && (Array.isArray(item.pages) ? item.pages.length > 0 && item.pages.length <= 10000 && item.pages.every(page => Number.isInteger(page))
        : typeof item.firstId === "string" && (item.lastId === undefined || typeof item.lastId === "string"));
    };
    if (!Array.isArray(parts) || !parts.length || parts.length > 500 || !parts.every(valid)) throw new Error("请至少选择一部分。");
    return mutateEntry(root => currentWorkspace().files.split(root, entryPath, parts as WorkspaceSplitPart[]));
  });
  handleDesktop("conversion:list", async () => {
    await conversionQueue.ready;
    const remote = remoteRequest.getStore();
    return remote ? conversionQueue.list().filter(task => task.workspaceRoot === remote.root) : conversionQueue.list();
  });
  handleDesktop("conversion:start", async (_event, request: StartConversionRequest) => {
    const root = requireRoot();
    // The rules need no model, and read a whole original in one go.
    if (request.method === "rules") return conversionQueue.enqueue(await snapshotConversionSource(root, { ...request, part: undefined }), true, request.priority === true);
    await getAiCredentials("conversion");
    const [source, ...apart] = await snapshotConversionSources(root, request, files => conversionWorker.pdfPageCounts(files));
    if (request.part !== undefined) return conversionQueue.convertPart(source, conversionPartRequest(request.part), request.priority === true);
    const batch = typeof request.batch === "string" ? request.batch : undefined;
    const task = await conversionQueue.enqueue(source, request.force, request.priority === true, batch);
    // Too many pages to go together: the answer file is converted after the paper, by itself.
    for (const other of apart) await conversionQueue.enqueue(other, request.force, false, batch);
    return task;
  });
  handleDesktop("conversion:batch", async (_event, batchId: string, action: ConversionBatchAction) => {
    if (!["stop", "resume", "proofread", "skip-proofread"].includes(action)) throw new Error("无效的批量操作。");
    if (action === "resume" || action === "proofread") await getAiCredentials("conversion");
    return conversionQueue.batch(batchId, action, remoteRequest.getStore()?.root ?? undefined);
  });
  handleDesktop("conversion:stop", (_event, id: string) => conversionQueue.stop(id));
  handleDesktop("conversion:resume", async (_event, id: string) => {
    await conversionQueue.ready;
    if (conversionQueue.list().find(task => task.id === id)?.method !== "rules") await getAiCredentials("conversion");
    return conversionQueue.resume(id);
  });
  handleDesktop("conversion:rules", async () => {
    const workspaceRoot = requireRoot();
    return readMarkerRules(workspaceRoot);
  });
  handleDesktop("conversion:save-rules", async (_event, rules: unknown) => {
    const workspaceRoot = requireRoot();
    return writeMarkerRules(workspaceRoot, rules);
  });
  // What converting by rules would make of a whole original with these markers, nothing saved. A PDF's pages are read
  // once and kept while the teacher tries markers; a Word or Markdown original is read again, its reading depending on them.
  handleDesktop("conversion:rule-preview", async (_event, sourcePath: string, rules: unknown, joined?: string[]): Promise<RulePreview | null> => {
    const workspaceRoot = requireRoot();
    const services = currentWorkspace();
    const turn = ++services.rulePreviewTurn;
    const splitRules = compileMarkerRules(normalizeMarkerRules(rules));
    const source = await snapshotConversionSource(workspaceRoot, { sourcePath, method: "rules", joined });
    let prepared: PreparedImport;
    if (source.source.extension === "pdf" && !source.joined?.length) {
      const key = `${source.source.path}\n${source.sourceHash}`;
      if (services.rulePreview?.key !== key) {
        services.rulePreview?.controller.abort();
        const controller = new AbortController(), progress = (message: string) => {
          if (workspaceRoot === currentWorkspace().root && !remoteRequest.getStore() && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("conversion:rule-preview-progress", { sourcePath, message });
        };
        const reading = conversionWorker.prepare({ ...source, id: "rule-preview", attempt: 0, method: undefined }, controller.signal, progress).then(ruleReadingInput);
        services.rulePreview = { key, controller, reading };
        reading.catch(() => { if (services.rulePreview?.reading === reading) services.rulePreview = undefined; });
      }
      prepared = { ...structuredClone(await services.rulePreview.reading), splitRules };
    } else prepared = await conversionWorker.prepare({ ...source, id: "rule-preview", attempt: 0, method: undefined }, AbortSignal.timeout(60_000), () => {}, splitRules);
    // Markers changed again while the original was read: only the latest is worth organizing.
    return turn === services.rulePreviewTurn ? runConversionWork("previewByRules", [prepared]) : null;
  });
  handleDesktop("conversion:rule-preview-end", () => { const services = currentWorkspace(); services.rulePreview?.controller.abort(); services.rulePreview = undefined; });
  handleDesktop("conversion:proofread", async (_event, id: string) => {
    await getAiCredentials("conversion");
    return conversionQueue.proofread(id);
  });
  handleDesktop("conversion:skip-proofread", (_event, id: string) => conversionQueue.skipProofread(id));
  handleDesktop("conversion:acknowledge-proofread", (_event, id: string) => conversionQueue.acknowledgeProofread(id));
  handleDesktop("conversion:acknowledge-unfinished", (_event, id: string) => conversionQueue.acknowledgeUnfinished(id));
  handleDesktop("conversion:review-follow-up", (_event, id: string, key: string, checked?: boolean) => conversionQueue.reviewFollowUp(id, key, checked !== false));
  handleDesktop("conversion:reopen-follow-up", (_event, id: string) => conversionQueue.reopenFollowUp(id));
  // The document it left is trashed first, by the window, the way the file tree trashes one.
  handleDesktop("conversion:unfinished-document", async (_event, id: string) => {
    await conversionQueue.ready;
    const task = conversionQueue.list().find(item => item.id === id);
    return task && conversionDeletable(task) ? await unfinishedConversionDocument(task) ?? null : null;
  });
  handleDesktop("conversion:delete", (_event, id: string) => conversionQueue.remove(id));
  handleDesktop("conversion:dismiss", (_event, root: string) => {
    if (!root || root !== currentWorkspace().root) throw new Error("工作区已切换，请在当前工作区重试。");
    return conversionQueue.dismissEnded(root);
  });
  handleDesktop("conversion:copy-instruction", async (_event, sourcePath: string, resume = false) => {
    if (!workspaceRoot) throw new Error("尚未打开工作区。");
    const root = workspaceRoot;
    const text = await conversionText(root, sourcePath, resume);
    if (desktopAi.label || workspaceRoot !== root) throw new Error("请先在“外部 AI 连接”中确认当前工作区。");
    clipboard.writeText(text);
  });
  handleDesktop("conversion:open", async (_event, id: string, target: "source" | "result") => {
    await conversionQueue.ready;
    const task = conversionQueue.list().find(item => item.id === id);
    if (!task) throw new Error("转换任务不存在。");
    if (!["source", "result"].includes(target)) throw new Error("无效的转换文档类型。");
    const file = await conversionTaskDocument(task, target);
    if (remoteRequest.getStore() && task.workspaceRoot !== requireRoot()) throw new Error("当前工作区没有这项转换任务。");
    const snapshot = currentWorkspace().root === task.workspaceRoot ? await scanWorkspace(task.workspaceRoot) : await openWorkspace(task.workspaceRoot);
    return { snapshot, file };
  });
  handleDesktop("ai:settings", () => getAiSettings("conversion"));
  // 段落类型识别：问的是一份清单里的几段，回的只是类型；窗口关了或模型迟迟不回，就不必再等。
  handleDesktop("ai:classify-blocks", (_event, request: ChalkLeeTypeAskRequest) => classifyChalkLeeBlocks(request, AbortSignal.timeout(150_000)));
  handleDesktop("ai:test", async () => (await testAiCredentials([await getAiCredentials()])).message);
  handleDesktop("ai:import", async (event, input: PreparedImport) => {
    if (!workspaceRoot) throw new Error("请先打开工作区。");
    if (activeImport) throw new Error("已有一份原稿正在转换，请等待完成或取消。");
    const running = { sourcePath: input.sourcePath, controller: new AbortController() };
    activeImport = running;
    try {
      return await importSingleDocument(workspaceRoot, input, running.controller.signal, progress => {
        if (!event.sender.isDestroyed()) event.sender.send("ai:import-progress", progress);
      });
    } finally { if (activeImport === running) activeImport = null; }
  });
  handleDesktop("ai:cancel-import", (_event, sourcePath: string) => {
    if (activeImport?.sourcePath === sourcePath) activeImport.controller.abort();
  });
  handleDesktop("ai:import-history", (_event, documentPath: string) => {
    const workspaceRoot = requireRoot();
    return readImportHistory(workspaceRoot, documentPath);
  });
  handleDesktop("document:open-import-record", async (_event, documentPath: string, paper: OpenPaperHistory) => {
    const root = currentWorkspace().root;
    if (!root) throw new Error("请先打开工作区。");
    return readPaperImportRecord(root, documentPath, await openPaperHistoryId(root, documentPath, paper));
  });
  handleDesktop("document-versions:list", async (_event, documentPath: string, paper?: OpenPaperHistory) => {
    const root = requireRoot();
    if (isHtmlKind(documentKind(documentPath) ?? "") || isMarkdownKind(documentKind(documentPath) ?? "")) return listWorkspacePageVersions(root, documentPath);
    if (paper) return listPaperVersions(root, await openPaperHistoryId(root, documentPath, paper));
    const [current, verifiedArchives] = await readDocumentHistoryInput(root, documentPath);
    return listDocumentVersions(root, documentPath, current, verifiedArchives);
  });
  handleDesktop("document-versions:copy", async (_event, documentPath: string, versionId: string) => {
    const root = requireRoot();
    if (isHtmlKind(documentKind(documentPath) ?? "") || isMarkdownKind(documentKind(documentPath) ?? "")) return copyPageVersion(root, documentPath, String(versionId));
    const version = String(versionId);
    const [current, verifiedArchives] = await readDocumentHistoryInput(root, documentPath, version !== "initial");
    return copyDocumentVersion(root, documentPath, current, version,
      (directory, name, bytes) => createWorkspaceChalkLee(root, directory, name, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer),
      verifiedArchives);
  });
  // Restoring keeps the current content as a version first, so a restore can itself be undone.
  handleDesktop("document-versions:restore", async (_event, documentPath: string, versionId: string, expectedModifiedAt: number | null) => {
    const workspaceRoot = requireRoot();
    if (isMarkdownKind(documentKind(documentPath) ?? "")) throw new Error("Markdown 旧版本请另存为副本，避免覆盖当前编辑内容。");
    if (isHtmlKind(documentKind(documentPath) ?? "")) {
      const result = await restorePageVersion(workspaceRoot, documentPath, String(versionId));
      currentWorkspace().writes.record(documentPath, result);
      sendToWorkspace(workspaceRoot, "workspace:changed", { kind: "changed", path: documentPath, at: Date.now() } satisfies WorkspaceChange, false);
      return result;
    }
    const current = await readWorkspaceDocument(workspaceRoot, documentPath);
    const { document } = await readChalkLeeArchiveMetadata(new Uint8Array(current.data));
    const bytes = await readDocumentVersion(workspaceRoot, document.id, String(versionId));
    const result = await writeWorkspaceDocument(workspaceRoot, documentPath, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, expectedModifiedAt, { reason: "restore" });
    currentWorkspace().writes.record(documentPath, result);
    sendToWorkspace(workspaceRoot, "workspace:changed", { kind: "changed", path: documentPath, at: Date.now() } satisfies WorkspaceChange, false);
    return result;
  });
  // Choosing only names the folder: the window saves its open documents before it is opened.
  let chosenWorkspace: string | null = null;
  handleDesktop("workspace:choose-folder", async () => {
    const options: Electron.OpenDialogOptions = {
      properties: ["openDirectory", "createDirectory"],
      title: "打开教学资料文件夹",
      defaultPath: workspaceRoot ?? undefined,
      buttonLabel: "打开文件夹"
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    chosenWorkspace = result.canceled ? null : result.filePaths[0] ?? null;
    return chosenWorkspace;
  });

  handleDesktop("workspace:recent", async () => availableRecentWorkspaces(await recentWorkspaceList()));

  // Other computers' ChalkLee, opened in windows of their own and listed under the workspaces.
  const REMOTE_CONNECTIONS_FILE = "remote-connections.json";
  let remoteConnectionsTurn: Promise<unknown> = Promise.resolve();
  const remoteConnections = <T>(change: (list: StoredRemoteConnection[]) => Promise<StoredRemoteConnection[] | void> | StoredRemoteConnection[] | void) => {
    const run = async () => {
      const saved = await readSettingsFile(REMOTE_CONNECTIONS_FILE, "其他电脑的连接记录无法读取。").catch(() => undefined);
      const list = parseRemoteConnections(saved?.connections);
      const next = await change(list);
      if (next) await writeSettingsFile(REMOTE_CONNECTIONS_FILE, { connections: next });
      return (next ?? list).map(item => ({ url: item.url, name: remoteConnectionName(item.url) }));
    };
    const result = remoteConnectionsTurn.then(run, run);
    remoteConnectionsTurn = result.catch(() => undefined);
    return result as Promise<T>;
  };
  handleDesktop("remote-connections:list", () => remoteConnections(() => undefined));
  handleDesktop("remote-connections:open", (event, address: unknown, appearance: unknown) => remoteConnections(async list => {
    if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error("请在 ChalkLee 主窗口中连接其他电脑。");
    const origin = remoteConnectionOrigin(typeof address === "string" ? address : "");
    const size = mainWindow.getBounds();
    const mode = await checkRemoteConnection(origin);
    openRemoteWindow(origin, { size, mode, appearance });
    return rememberRemoteConnection(list, origin);
  }));
  handleDesktop("remote-connections:forget", (_event, url: unknown) => remoteConnections(list => list.filter(item => item.url !== url)));

  handleDesktop("workspace:forget-recent", async (_event, candidate: unknown) => {
    const root = typeof candidate === "string" ? candidate : "";
    if (root === workspaceRoot) throw new Error("正在使用的工作区不能从列表中移除。");
    const list = await recentWorkspaceList();
    if (list.includes(root)) {
      recentWorkspaces = forgetRecentWorkspace(list, root);
      await pruneSharedWorkspaces();
      if (!process.env.CHALKLEE_DEV_WORKSPACE) {
        const { workspaceRoot: saved } = await readWorkspaceState();
        const current = workspaceRoot ?? (typeof saved === "string" && saved !== root ? saved : null);
        await persistWorkspaceState(current, recentWorkspaces);
      }
    }
    return availableRecentWorkspaces(await recentWorkspaceList());
  });

  handleDesktop("workspace:open-folder", async (_event, candidate: unknown) => {
    const root = typeof candidate === "string" ? candidate : "";
    if (root !== chosenWorkspace && !(await recentWorkspaceList()).includes(root)) throw new Error("请用“打开文件夹”选择要打开的文件夹。");
    if (!(await availableRecentWorkspaces([root])).length) throw new Error(`找不到文件夹“${path.basename(root)}”，它可能已被移动或删除。`);
    const snapshot = await openWorkspace(root);
    if (root === chosenWorkspace) chosenWorkspace = null;
    return workspaceListing(snapshot, path.sep);
  });

  handleDesktop("workspace:restore", async () => {
    const active = currentWorkspace().root;
    if (active) {
      const snapshot = await scanWorkspace(active, true);
      if (remoteRequest.getStore() && (snapshot.root.path !== active || !remoteWorkspaces.includes(active))) throw new WorkspaceUnavailable();
      return workspaceListing(snapshot, path.sep);
    }
    const savedRoot = await loadWorkspaceRoot();
    if (!savedRoot) return null;
    try {
      return workspaceListing(await openWorkspace(savedRoot), path.sep);
    } catch (error) {
      console.error("[workspace:restore] 无法恢复工作区", error);
      return null;
    }
  });

  handleDesktop("workspace:refresh", async () => {
    const workspaceRoot = requireRoot();
    return workspaceListing(await scanWorkspace(workspaceRoot), path.sep);
  });

  handleDesktop("workspace:reveal-entry", async (_event, entryPath: string) => {
    if (!workspaceRoot) throw new Error("尚未打开工作区。");
    const entry = await resolveWorkspaceEntry(workspaceRoot, entryPath);
    if (entry.kind === "directory") {
      const error = await shell.openPath(entry.path);
      if (error) throw new Error(`无法打开文件夹：${error}`);
    } else shell.showItemInFolder(entry.path);
  });

  // Only the document types the tree lists; ChalkLee is itself the app for its own.
  handleDesktop("workspace:open-in-default-app", async (_event, entryPath: string) => {
    if (!workspaceRoot) throw new Error("尚未打开工作区。");
    const entry = await resolveWorkspaceEntry(workspaceRoot, entryPath);
    const kind = entry.kind === "file" ? documentKind(entry.path) : null;
    if (!kind || kind === "chalklee") throw new Error("这个文件请在 ChalkLee 中打开。");
    const error = await shell.openPath(entry.path);
    if (error) {
      console.error("[workspace:open-in-default-app]", error);
      throw new Error(`《${path.basename(entry.path)}》没能打开。请确认电脑上装有能打开这类文件的应用，并已设为默认应用。`);
    }
  });

  handleDesktop("workspace:set-answer-links", async (_event, paper: string, answers: string[]) => {
    const root = currentWorkspace().root;
    if (!root) throw new Error("尚未打开工作区。");
    if (!Array.isArray(answers)) throw new Error("请选择答案和解析。");
    const entries = await Promise.all([paper, ...answers].map(file => resolveWorkspaceEntry(root, file)));
    if (entries.some(entry => entry.kind !== "file")) throw new Error("请选择文件。");
    await setAnswerLinks(root, entries[0].path, entries.slice(1).map(entry => entry.path));
    return scanWorkspace(root);
  });

  handleDesktop("workspace:set-conversion-needed", async (_event, entryPath: string, needed: boolean) => {
    const workspaceRoot = requireRoot();
    const entry = await resolveWorkspaceEntry(workspaceRoot, entryPath);
    if (entry.kind !== "file") throw new Error("只能标记单份原稿。");
    await setOriginalConversionNeeded(workspaceRoot, { path: entry.path, size: (await stat(entry.path)).size }, needed === true);
    return scanWorkspace(workspaceRoot);
  });

  const favoriteEntries = (value: unknown) => {
    if (!Array.isArray(value) || !value.length || value.length > 500 || !value.every(item => typeof item === "string")) throw new Error("请选择要收藏的文件或文件夹。");
    return value as string[];
  };
  handleDesktop("workspace:favorites", () => currentWorkspace().root ? listFavorites(requireRoot()) : []);
  handleDesktop("workspace:set-favorites", (_event, entries: unknown, favorite: unknown) => {
    const workspaceRoot = requireRoot();
    return setFavorites(workspaceRoot, favoriteEntries(entries), favorite === true);
  });

  handleDesktop("workspace:copy-path", async (_event, entryPath: string, relative = false) => {
    if (!workspaceRoot) throw new Error("尚未打开工作区。");
    const entry = await resolveWorkspaceEntry(workspaceRoot, entryPath);
    await clipboard.writeText(relative ? entry.relativePath : entry.path);
  });

  // IPC copies a file into the renderer. Release the private source only
  // after receipt. A closed window or a failed delivery must not pin it.
  const deliveries = new Map<string, { sender: number; source: WeakRef<ArrayBuffer> }>();
  handleDesktop("document:read", async (event, filePath: string) => {
    const workspaceRoot = requireRoot();
    if (!event.senderFrame) return readWorkspaceDocument(workspaceRoot, filePath);
    const file = await readWindowDocument(workspaceRoot, filePath);
    if (!("data" in file) || file.data.byteLength < PREVIEW_PAPER_BYTES) return file;
    const receipt = randomUUID();
    if (deliveries.size >= 16) deliveries.delete(deliveries.keys().next().value!);
    deliveries.set(receipt, { sender: event.sender.id, source: new WeakRef(file.data) });
    return { ...file, receipt };
  });
  ipcMain.handle("document:read-range", (_event, filePath: string, fingerprint: string, offset: number, length: number) =>
    readWindowDocumentRange(requireRoot(), filePath, fingerprint, offset, length));
  ipcMain.on("document:received", (event, receipt: string) => {
    const delivery = deliveries.get(receipt);
    if (!delivery || delivery.sender !== event.sender.id) return;
    deliveries.delete(receipt);
    const data = delivery.source.deref() as (ArrayBuffer & { transfer?(size: number): ArrayBuffer }) | undefined;
    if (data?.byteLength) data.transfer?.(0);
  });
  ipcMain.handle("document:matches-open-paper", async (_event, filePath: string, fingerprint: string) => {
    const root = workspaceRoot;
    if (!root) return false;
    const { fileStats } = await inspectWorkspaceDocument(root, filePath);
    return workspaceRoot === root && fingerprint === documentFingerprint(fileStats);
  });
  handleDesktop("document:read-image", async (_event, filePath: string, src: string) => {
    const workspaceRoot = requireRoot();
    return readMarkdownImage(workspaceRoot, String(filePath ?? ""), String(src ?? ""));
  });
  handleDesktop("document:html-page-url", (_event, filePath: string) => currentWorkspace().htmlPages.pageUrl(filePath));

  handleDesktop("document:write", async (_event, filePath: string, data: ArrayBuffer, expectedModifiedAt: number | null) => {
    const workspaceRoot = requireRoot();
    const result = await writeWorkspaceDocument(workspaceRoot, filePath, data, expectedModifiedAt,
      { reason: "edit", createWorker: () => createVersionWorker({ resourceLimits: { maxYoungGenerationSizeMb: 8 } }) });
    currentWorkspace().writes.record(filePath, result);
    sendToWorkspace(workspaceRoot, "workspace:changed", { kind: "changed", path: filePath, at: Date.now() } satisfies WorkspaceChange, false);
    return result;
  });

  handleDesktop("question-bank:search", (_event, request: unknown) => currentWorkspace().questionBank.search(request));
  handleDesktop("question-bank:search-if-changed", (_event, request: unknown, version: string) => currentWorkspace().questionBank.searchIfChanged(request, version));
  handleDesktop("question-bank:overview", () => currentWorkspace().questionBank.overview());
  handleDesktop("question-bank:document-notes", () => currentWorkspace().questionBank.documentNotes());
  handleDesktop("question-bank:snapshot", (_event, filePath: string, questionId: string, includeSolutionAssets?: boolean, part?: boolean) =>
    currentWorkspace().questionBank.snapshot(String(filePath), String(questionId), includeSolutionAssets !== false, part === true));
  handleDesktop("question-bank:search-knowledge", (_event, request: unknown) => currentWorkspace().questionBank.searchKnowledge(request));
  handleDesktop("question-bank:knowledge-snapshot", (_event, filePath: string, knowledgeId: string) => currentWorkspace().questionBank.knowledgeSnapshot(String(filePath), String(knowledgeId)));
  const figureRedraws = new Map<string, AbortController>();
  handleDesktop("figure:redraw", async (_event, value: unknown): Promise<FigureRedrawResult> => {
    const request = validFigureRedrawRequest(value);
    if (figureRedraws.has(request.id)) throw new Error("这张图正在重画。");
    const controller = new AbortController();
    figureRedraws.set(request.id, controller);
    try {
      // Reading a figure takes thought; three minutes is several times what it usually needs.
      const found = await getAiCredentials("redraw").catch(redrawWithoutModel);
      if (!found) return { status: "no-model" };
      const credentials = { ...found, reasoningEffort: figureThinking(found.thinking), maxOutputTokens: 32000, requestTimeoutMs: 180_000 };
      const ask = (system: string, prompt: string, images: Array<{ id: string; dataUrl: string }>, signal: AbortSignal) =>
        runImportAgent(credentials, prompt, images as ImportImage[], signal, system, undefined, "redraw", "text");
      // A change is only what the teacher says now; what they want of every picture goes into drawing one anew.
      return await (request.revise ? reviseFigure(request, ask, controller.signal) : redrawFigure(request, ask, controller.signal, await redrawRequirements()));
    } catch (error) {
      if (controller.signal.aborted) return { status: "cancelled" };
      // Its balance ran out: nothing more is drawn with it, and the pictures can be handed to an app outside ChalkLee.
      if (conversionServiceProblem(error instanceof Error ? error.message : String(error)) === BALANCE_PROBLEM) return { status: "no-model", balance: true };
      throw error;
    } finally { figureRedraws.delete(request.id); }
  });
  /**
   * Without a model service the window offers to hand the picture to an AI app outside ChalkLee, or to add one. A
   * command-line tool chosen for ChalkLee AI cannot draw here, but can from its conversation.
   */
  function redrawWithoutModel(error: unknown): null {
    const message = error instanceof Error ? error.message : String(error);
    if (message === CLI_CONVERSION) throw new Error("命令行工具不能直接重画，可以在 ChalkLee AI 对话里让它重画这张图，或在设置的“ChalkLee AI”中添加模型服务。");
    if (message.includes("添加模型服务")) return null;
    throw error;
  }
  handleDesktop("figure:cancel-redraw", (_event, id: unknown) => { figureRedraws.get(String(id))?.abort(); });
  const picturesRead = new Map<string, AbortController>();
  handleDesktop("picture:recognize", async (_event, value: unknown): Promise<PictureQuestionsResult> => {
    const { path: filePath, imageId } = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
    if (typeof filePath !== "string" || typeof imageId !== "string" || !imageId || imageId.length > 200) throw new Error("请重新选择图片后再试。");
    const root = currentWorkspace().root;
    if (!root) throw new Error("尚未打开工作区。");
    if (picturesRead.has(imageId)) throw new Error("这张图正在识别。");
    const file = assertWorkspaceChalkLeePath(root, filePath), controller = new AbortController();
    picturesRead.set(imageId, controller);
    try {
      // Without a model that reads pictures here, the panel says what to do, as with any request it is sent.
      const credentials = await getAiCredentials("conversion").catch(() => null);
      if (!credentials) return { status: "ask-assistant" };
      return await recognizePictureQuestions({ path: file, imageId }, windowToolContext(root).documents,
        picture => (system, prompt, signal) => runImportAgent(credentials, prompt, [{ id: "图片 1", dataUrl: picture }] as ImportImage[], signal, system, undefined, "recognize", "json"),
        (nodes, paper) => settleRecognizedQuestions(root, nodes, paper, path.relative(root, file).split(path.sep).join("/"), credentials, controller.signal), controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return { status: "cancelled" };
      // Its balance ran out: the panel offers another model or an app outside ChalkLee.
      if (conversionServiceProblem(error instanceof Error ? error.message : String(error)) === BALANCE_PROBLEM) return { status: "ask-assistant" };
      throw error;
    } finally { picturesRead.delete(imageId); }
  });
  handleDesktop("picture:originals", (_event, documentId: unknown) => workspaceRoot ? listPictureOriginals(workspaceRoot, String(documentId)) : []);
  handleDesktop("picture:original", (_event, documentId: unknown, id: unknown) => workspaceRoot ? readPictureOriginal(workspaceRoot, String(documentId), String(id)) : null);
  handleDesktop("picture:cancel-recognize", (_event, imageId: unknown) => { picturesRead.get(String(imageId))?.abort(); });
  handleDesktop("figure:copy-instruction", (_event, filePath: string, figures: unknown, said: unknown) => {
    if (!workspaceRoot) throw new Error("尚未打开工作区。");
    const file = assertWorkspaceChalkLeePath(workspaceRoot, filePath);
    const items = (Array.isArray(figures) ? figures : []).slice(0, 200).flatMap(item => {
      const { imageId, question } = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      return typeof imageId === "string" && imageId && imageId.length <= 200
        ? [{ imageId, question: typeof question === "string" && question.length <= 80 ? question : null }] : [];
    });
    if (!items.length) throw new Error("找不到要重画的图。");
    const request = typeof said === "string" && said.trim() ? said.trim().slice(0, FIGURE_SAID_MAX_LENGTH) : undefined;
    clipboard.writeText(figureRedrawInstruction(path.relative(workspaceRoot, file).split(path.sep).join("/"), items, request));
  });
  handleDesktop("frame:copy-instruction", (_event, filePath: string, sourcePath: unknown, handOff: unknown) => {
    if (!workspaceRoot) throw new Error("尚未打开工作区。");
    const file = assertWorkspaceChalkLeePath(workspaceRoot, filePath);
    const request = normalizeSourceFrameHandOff(handOff);
    if (!request) throw new Error("找不到框出的地方。");
    const relative = (target: string) => path.relative(workspaceRoot!, target).split(path.sep).join("/");
    const source = typeof sourcePath === "string" ? path.resolve(sourcePath) : null;
    const within = source && !relative(source).startsWith("..") && !path.isAbsolute(relative(source)) ? relative(source) : null;
    clipboard.writeText(sourceFrameInstruction(relative(file), within, request));
  });
  handleDesktop("figure:steps", (_event, filePath: string, documentId: unknown, imageId: unknown) => {
    if (!workspaceRoot) throw new Error("尚未打开工作区。");
    return readFigureSteps(workspaceRoot, assertWorkspaceChalkLeePath(workspaceRoot, filePath), String(documentId), String(imageId));
  });
  handleDesktop("figure:recorded", (_event, documentId: unknown) => {
    if (!workspaceRoot) throw new Error("尚未打开工作区。");
    return figuresWithSteps(workspaceRoot, String(documentId));
  });
  handleDesktop("figure:add-step", (_event, filePath: string, documentId: unknown, imageId: unknown, step: unknown) => {
    if (!workspaceRoot) throw new Error("尚未打开工作区。");
    return addFigureStep(workspaceRoot, assertWorkspaceChalkLeePath(workspaceRoot, filePath), String(documentId), String(imageId), step);
  });
  handleDesktop("question-bank:thumbnail", (_event, filePath: string, questionId: string) => currentWorkspace().questionBank.thumbnail(String(filePath), String(questionId)));
  handleDesktop("question-bank:whereabouts", (_event, filePath: string, questionId: string) => currentWorkspace().questionBank.whereabouts(String(filePath), String(questionId)));
  handleDesktop("question-bank:entry", (_event, filePath: string, questionId: string) => currentWorkspace().questionBank.entry(String(filePath), String(questionId)));
  handleDesktop("question-basket:read", () => currentWorkspace().questionBank.readBasket());
  handleDesktop("question-basket:write", (_event, items: unknown) => currentWorkspace().questionBank.writeBasket(items));
  handleDesktop("whiteboard:read", async (_event, filePath: string, documentId: string, questionId: string) => {
    const root = requireRoot();
    const sourcePath = assertWorkspaceChalkLeePath(root, filePath);
    const exact = await readQuestionWhiteboard(root, sourcePath, String(documentId), String(questionId), { uniqueDocumentInWorkspace: false });
    if (exact) return exact;
    // Only attempt to adopt an orphaned board after external move/rename if this documentId is unique in the workspace.
    let uniqueDocumentInWorkspace = false;
    try {
      const snapshot = await scanWorkspace(root);
      let matches = 0;
      const visit = async (nodes: typeof snapshot.root.children): Promise<void> => {
        for (const node of nodes) {
          if (matches > 1) return;
          if (node.kind === "directory") { await visit(node.children); continue; }
          if (node.extension !== "chalklee" || node.unreadable) continue;
          const identity = await readWorkspaceDocumentIdentity(node.path).catch(() => null);
          if (identity?.id === documentId) matches += 1;
        }
      };
      await visit(snapshot.root.children);
      uniqueDocumentInWorkspace = matches === 1;
    } catch { uniqueDocumentInWorkspace = false; }
    return readQuestionWhiteboard(root, sourcePath, String(documentId), String(questionId), { uniqueDocumentInWorkspace });
  });
  handleDesktop("whiteboard:write", async (_event, filePath: string, data: WhiteboardData) => {
    const workspaceRoot = requireRoot();
    const sourcePath = assertWorkspaceChalkLeePath(workspaceRoot, filePath);
    return writeQuestionWhiteboard(workspaceRoot, sourcePath, data);
  });
  handleDesktop("whiteboard:export-png", async (event, request: WhiteboardExportPngRequest) => {
    const workspaceRoot = requireRoot();
    const sourcePath = assertWorkspaceChalkLeePath(workspaceRoot, request.sourcePath);
    const parentWindow = BrowserWindow.fromWebContents(event.sender);
    if (!parentWindow || parentWindow !== mainWindow) throw new Error("无法确认当前文档窗口。");
    return exportWhiteboardPngFile(parentWindow, sourcePath, request);
  });
  handleDesktop("whiteboard:export-pdf", async (event, request: WhiteboardExportPdfRequest) => {
    const workspaceRoot = requireRoot();
    const sourcePath = assertWorkspaceChalkLeePath(workspaceRoot, request.sourcePath);
    const parentWindow = BrowserWindow.fromWebContents(event.sender);
    if (!parentWindow || parentWindow !== mainWindow) throw new Error("无法确认当前文档窗口。");
    return exportWhiteboardPdfFile(parentWindow, sourcePath, request);
  });
  handleDesktop("whiteboard:save-blob", async (_event, rawBytes: ArrayBuffer, mimeType: string) => {
    const workspaceRoot = requireRoot();
    const bytes = rawBytes instanceof ArrayBuffer ? new Uint8Array(rawBytes) : rawBytes && typeof rawBytes === "object" && "buffer" in rawBytes ? new Uint8Array((rawBytes as ArrayBufferView).buffer) : null;
    if (!bytes) throw new Error("粘贴的图片内容无效。");
    return saveWhiteboardBlob(workspaceRoot, bytes, String(mimeType || "image/png"));
  });
  handleDesktop("whiteboard:read-blob", async (_event, blobId: string) => {
    const workspaceRoot = requireRoot();
    const result = await readWhiteboardBlob(workspaceRoot, String(blobId));
    if (!result) return null;
    return {
      bytes: result.bytes.buffer.slice(result.bytes.byteOffset, result.bytes.byteOffset + result.bytes.byteLength),
      mimeType: result.mimeType
    };
  });
  handleDesktop("whiteboard:copy-png", async (_event, rawPng: ArrayBuffer) => {
    const bytes = rawPng instanceof ArrayBuffer ? new Uint8Array(rawPng) : null;
    if (!bytes || bytes.byteLength < 8) throw new Error("板书图片内容无效。");
    await clipboard.write([new ElectronClipboardItem({ "image/png": new Blob([bytes], { type: "image/png" }) })]);
  });
  handleDesktop("clipboard:write-png", async (_event, rawPng: ArrayBuffer) => {
    const bytes = rawPng instanceof ArrayBuffer ? new Uint8Array(rawPng) : null;
    if (!bytes || bytes.byteLength < 8) throw new Error("图片内容无效。");
    await clipboard.write([new ElectronClipboardItem({ "image/png": new Blob([bytes], { type: "image/png" }) })]);
  });
  handleDesktop("window:capture-rect", async (event, rawRect: { x: number; y: number; width: number; height: number }) => {
    const x = Math.max(0, Math.round(Number(rawRect?.x) || 0));
    const y = Math.max(0, Math.round(Number(rawRect?.y) || 0));
    const width = Math.max(1, Math.round(Number(rawRect?.width) || 0));
    const height = Math.max(1, Math.round(Number(rawRect?.height) || 0));
    const image = await event.sender.capturePage({ x, y, width, height });
    const png = image.toPNG();
    return png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength);
  });
  handleDesktop("question-bank:collect", (_event, rawNode: unknown) => queueLibraryEdit(async () => {
    const root = currentWorkspace().root;
    if (!root) throw new Error("尚未打开工作区。");
    const candidate = rawNode && typeof rawNode === "object" && !Array.isArray(rawNode) ? rawNode as Record<string, unknown> : null;
    if (!candidate || (candidate.type !== "question" && candidate.type !== "questionGroup")
      || !candidate.attrs || typeof candidate.attrs !== "object" || !Array.isArray(candidate.content)) {
      throw new Error("题目格式无效，无法存入题库。");
    }
    const saved = await libraryDocuments(root).collectQuestionNode({
      type: candidate.type,
      attrs: candidate.attrs as Record<string, unknown>,
      content: candidate.content
    });
    await reindex([saved.path]);
    return saved;
  }));
  handleDesktop("question-bank:last-copy", (_event, question: ReplacementQuestion) =>
    currentWorkspace().questionBank.isLastCopy(question));
  handleDesktop("question-bank:keep-replaced", (_event, file: string, id: string, modifiedAt: number) => queueLibraryEdit(async (): Promise<KeptQuestions> => {
    const root = requireRoot();
    if (typeof file !== "string" || !path.isAbsolute(file) || documentKind(file) !== "chalklee" || !id || typeof id !== "string" || !Number.isFinite(modifiedAt)) {
      throw new Error("请选择要保留的题目。");
    }
    const question = await currentWorkspace().questionBank.questionToKeep(file, id, modifiedAt);
    const [saved] = await libraryDocuments(root).keepQuestions([question]);
    await reindex([saved.path]);
    return { kept: 1, ...saved };
  }));
  const trashEntries = (value: unknown) => {
    const root = requireRoot();
    if (!Array.isArray(value) || !value.length || value.some(file => typeof file !== "string" ||
      !path.isAbsolute(file) || !path.resolve(file).startsWith(root + path.sep))) throw new Error("请选择工作区内的文档。");
    return [...new Set<string>(value)];
  };
  handleDesktop("question-bank:archive-deleted", (_event, item: DeletedQuestionCopy) => queueLibraryEdit(async (): Promise<KeptQuestions> => {
    const root = requireRoot(), bank = currentWorkspace().questionBank;
    const source = item?.snapshot?.location;
    if (!source?.questionId || !item.archiveKey || !Array.isArray(item.tags) || !source.relativePath ||
        !["question", "questionGroup"].includes(item.snapshot.node?.type) ||
        !path.isAbsolute(source.path) || path.relative(root, source.path).split(path.sep).join("/") !== source.relativePath ||
        source.relativePath.startsWith("../") || isQuestionCollectionPath(source.relativePath)) {
      throw new Error("请在原工作区归档这道题。");
    }
    const existing = await bank.archivedVersion(source.relativePath, source.questionId, item.archiveKey);
    if (existing) return { kept: 0, existing: 1, locations: [existing] };
    if (root !== requireRoot()) throw new Error("工作区已切换。");
    const [saved] = await libraryDocuments(root).keepQuestions([item]);
    if (root !== requireRoot()) throw new Error("工作区已切换。");
    await reindex([saved.path]);
    const copy = await bank.snapshot(saved.path, saved.questionIds[0], true);
    if (item.archiveKey !== (await bank.entry(saved.path, saved.questionIds[0]))?.archiveKey) {
      throw new Error("未能核对归档中的完整题目，请检查归档文档。");
    }
    if (item.snapshot.assets.some(asset => !copy.assets.some(other => other.sha256 === asset.sha256))) {
      throw new Error("未能核对归档中的图片。");
    }
    return { kept: 1, locations: [copy.location], ...saved };
  }));
  handleDesktop("question-bank:archive-summary", (_event, file: string) => currentWorkspace().questionBank.archiveSummary(file));
  handleDesktop("question-bank:orphans", async (_event, entries: unknown) =>
    archivePreview(await currentWorkspace().questionBank.orphans(trashEntries(entries))));
  const archiveSelection = async (entries: unknown, explicit: boolean, targets?: QuestionTarget[]): Promise<KeptQuestions> => {
    const root = requireRoot();
    const bank = currentWorkspace().questionBank;
    const paths = trashEntries(entries);
    const result = await archiveQuestionSelection(bank, libraryDocuments(root), paths, explicit, targets);
    if (root !== requireRoot()) throw new Error("工作区已切换。");
    return result;
  };
  handleDesktop("question-bank:archive", (_event, entries: unknown, targets?: QuestionTarget[]) =>
    queueLibraryEdit(() => archiveSelection(entries, true, targets)));
  handleDesktop("question-bank:keep-orphans", (_event, entries: unknown) =>
    queueLibraryEdit(() => archiveSelection(entries, false)));
  handleDesktop("question-bank:locate", (_event, questionIds: unknown) =>
    currentWorkspace().questionBank.locate(Array.isArray(questionIds) ? questionIds.filter((id): id is string => typeof id === "string").slice(0, 50) : []));
  // The teacher's own edits in the library: the same path as the assistant's, so an open paper updates in place and
  // can be undone there. They run one at a time, so an edit reaching several papers never interleaves with the next.
  const queueLibraryEdit = <T>(task: () => Promise<T>) => { const next = libraryEditing.then(task, task); libraryEditing = next.catch(() => undefined); return next; };
  // Edits that changed several papers, newest last, each undoable as a whole.
  const rememberChanges = <T>(history: Map<string, T[]>, changes: T[]) => {
    const undoId = randomUUID();
    history.set(undoId, changes);
    while (history.size > 20) history.delete(history.keys().next().value!);
    return undoId;
  };
  const libraryDocuments = (root: string) => new AgentWorkspaceService({
    workspace: async () => {
      if (currentWorkspace().root !== root) throw new Error("工作区已切换，请重新选择题目。");
      return root;
    },
    editorUrl: file => localAgentServer?.editorUrl(file) ?? "",
    changed: publishWorkspaceChange,
    editors: agentEditors,
    version: { reason: "edit" }
  });
  const reindex = async (files: Iterable<string>) => {
    for (const file of files) await currentWorkspace().questionBank.update(file);
    await currentWorkspace().questionBank.flush();
  };
  handleDesktop("question-bank:update-question", (_event, filePath: unknown, questionId: unknown, attrs: unknown) => queueLibraryEdit(async (): Promise<QuestionAttributeSaveResult> => {
    const root = currentWorkspace().root;
    if (!root) throw new Error("尚未打开工作区。");
    if (typeof filePath !== "string" || typeof questionId !== "string") throw new Error("请选择要修改的题目。");
    const documents = libraryDocuments(root);
    // The library shows copies of one question as one: tags and difficulty change on every copy that disagrees.
    const patch = normalizeQuestionAttributePatch(attrs);
    const copies = await currentWorkspace().questionBank.copies(filePath, questionId);
    const written = new Set<string>();
    try {
      const saved = await saveQuestionCopies(copies.length ? copies : [{ path: filePath, questionId, tags: [] }], patch, async edit => {
        const change = await documents.changeQuestionAttributes(edit);
        if (change) written.add(change.path);
        return change;
      });
      return { papers: saved.changes.length, undoId: saved.changes.length > 1 ? rememberChanges(currentWorkspace().libraryUndo, saved.changes) : null, failed: saved.failed, error: saved.error };
    } finally { await reindex(written); }
  }));
  // One edit to several questions: each document takes all of its own in one write, and the library is told once at the end.
  const editQuestions = (targets: unknown, editOf: () => { set: QuestionAttributePatch } | { addTags: string[] }) => queueLibraryEdit(async (): Promise<QuestionsEditResult> => {
    const root = currentWorkspace().root;
    if (!root) throw new Error("尚未打开工作区。");
    if (!Array.isArray(targets) || !targets.length || !targets.every(target => typeof target?.path === "string" && typeof target.questionId === "string")) throw new Error("请选择要修改的题目。");
    const edit = editOf();
    const byPath = new Map<string, Set<string>>();
    for (const { path, questionId } of targets as QuestionTarget[]) byPath.set(path, (byPath.get(path) ?? new Set()).add(questionId));
    const documents = libraryDocuments(root), changes: QuestionAttributeChange[] = [], failed: QuestionTarget[] = [];
    let error: string | null = null;
    try {
      for (const [path, ids] of byPath) {
        try {
          const result = await documents.changeQuestionsAttributes(path, [...ids].map(questionId => ({ path, questionId, ...edit })));
          changes.push(...result.changes);
          failed.push(...result.missing.map(questionId => ({ path, questionId })));
          if (result.missing.length) error ??= "题目已不存在，请重新搜索。";
        } catch (reason) {
          error ??= reason instanceof Error ? reason.message : String(reason);
          failed.push(...[...ids].map(questionId => ({ path, questionId })));
        }
      }
    } finally { await reindex(new Set(changes.map(change => change.path))); }
    return { changed: changes.length, undoId: changes.length ? rememberChanges(currentWorkspace().libraryUndo, changes) : null, failed, error };
  });
  // 设为 on ticked questions.
  handleDesktop("question-bank:set-questions-category", (_event, targets: unknown, name: unknown) =>
    editQuestions(targets, () => ({ set: normalizeQuestionAttributePatch({ categoryName: name }) })));
  // Questions dragged onto a tag in the tag tree.
  handleDesktop("question-bank:tag-questions", (_event, targets: unknown, tag: unknown) => editQuestions(targets, () => {
    const addTags = normalizeQuestionAttributePatch({ tags: [tag] }).tags;
    if (!addTags) throw new Error("标签无效。");
    return { addTags };
  }));
  handleDesktop("question-bank:undo-question-edit", (_event, undoId: unknown) => queueLibraryEdit(async (): Promise<QuestionAttributeUndoResult> => {
    const root = currentWorkspace().root;
    if (!root) throw new Error("尚未打开工作区。");
    const changes = typeof undoId === "string" ? currentWorkspace().libraryUndo.get(undoId) : undefined;
    if (!changes) throw new Error("这次修改已无法撤销。");
    currentWorkspace().libraryUndo.delete(undoId as string);
    const documents = libraryDocuments(root);
    const kept: string[] = [], written = new Set<string>(), byPath = new Map<string, QuestionAttributeChange[]>();
    for (const change of changes) byPath.set(change.path, [...byPath.get(change.path) ?? [], change]);
    try {
      // A question changed again since keeps its newer state; the others are put back, each paper written once.
      for (const [path, own] of [...byPath].reverse()) {
        try {
          const result = await documents.restoreQuestionsAttributes(path, own);
          if (result.kept.length) kept.push(questionPaperName(path));
          if (result.saved) written.add(path);
        } catch { kept.push(questionPaperName(path)); }
      }
    } finally { await reindex(written); }
    return { restored: written.size, kept };
  }));
  // The teacher taking one or more pieces of knowledge out of the library: every copy each card stands for, in one step to undo.
  handleDesktop("question-bank:dismiss-knowledge", (_event, target: unknown, knowledgeId?: unknown) => queueLibraryEdit(async () => {
    const root = currentWorkspace().root;
    if (!root) throw new Error("尚未打开工作区。");
    const targets: Array<{ path: string; knowledgeId: string }> = Array.isArray(target)
      ? target.flatMap(item => item && typeof item === "object" && typeof (item as Record<string, unknown>).path === "string" && typeof (item as Record<string, unknown>).knowledgeId === "string"
        ? [{ path: (item as Record<string, string>).path, knowledgeId: (item as Record<string, string>).knowledgeId }] : []).slice(0, 500)
      : typeof target === "string" && typeof knowledgeId === "string" ? [{ path: target, knowledgeId }] : [];
    if (!targets.length) throw new Error("请选择知识。");
    // Group every copy by document so a paper holding several dismissed pieces is written and versioned once.
    const byDocument = new Map<string, { relativePath: string; ids: Set<string> }>();
    const addCopy = (copy: { path: string; relativePath: string; knowledgeId: string }) => {
      const entry = byDocument.get(copy.path) ?? { relativePath: copy.relativePath, ids: new Set<string>() };
      entry.ids.add(copy.knowledgeId);
      byDocument.set(copy.path, entry);
    };
    for (const item of targets) {
      const copies = await currentWorkspace().questionBank.knowledgeCopies(item.path, item.knowledgeId);
      if (copies.length) copies.forEach(addCopy);
      else addCopy({ path: item.path, relativePath: path.relative(root, item.path).split(path.sep).join("/"), knowledgeId: item.knowledgeId });
    }
    const library = libraryDocuments(root);
    const changes: KnowledgeMarkChange[] = [];
    try {
      for (const [docPath, { relativePath, ids }] of byDocument) {
        const change = await library.changeKnowledgeMarks(docPath, document => withoutKnowledge(document, relativePath, [...ids]), "已移出题库，内容留在原处，可撤销");
        if (change) changes.push(change);
      }
    } finally { await reindex(changes.map(change => change.path)); }
    if (!changes.length) throw new Error(targets.length > 1 ? "选择的知识都已不存在，可能已被修改或删除，请重新搜索。" : "这段知识已不存在，可能已被修改或删除，请重新搜索。");
    return { undoId: rememberChanges(currentWorkspace().knowledgeUndo, changes) };
  }));
  handleDesktop("question-bank:edit-knowledge", (_event, filePath: unknown, knowledgeId: unknown, input: unknown) => queueLibraryEdit(async () => {
    const root = currentWorkspace().root;
    if (!root) throw new Error("尚未打开工作区。");
    if (typeof filePath !== "string" || typeof knowledgeId !== "string" || !input || typeof input !== "object") throw new Error("请选择知识。");
    const given = input as { title?: unknown; tags?: unknown; grade?: unknown };
    const patch: KnowledgeDetailsPatch = {};
    if ("title" in given) patch.title = typeof given.title === "string" ? given.title : null;
    if (Array.isArray(given.tags)) patch.tags = given.tags.filter((tag): tag is string => typeof tag === "string");
    if ("grade" in given) patch.grade = Number.isInteger(given.grade) && (given.grade as number) >= 1 && (given.grade as number) <= 12 ? given.grade as number : null;
    const copies = await currentWorkspace().questionBank.knowledgeCopies(filePath, knowledgeId);
    const library = libraryDocuments(root);
    const changes: KnowledgeMarkChange[] = [];
    try {
      // Every copy takes the same name, knowledge points and grade, as a question's tags reach all its copies.
      for (const copy of copies.length ? copies : [{ path: filePath, relativePath: path.relative(root, filePath).split(path.sep).join("/"), knowledgeId }]) {
        const change = await library.changeKnowledgeMarks(copy.path, document => withKnowledgeDetails(document, copy.relativePath, copy.knowledgeId, patch), "已修改知识，可撤销");
        if (change) changes.push(change);
      }
    } finally { await reindex(changes.map(change => change.path)); }
    return { undoId: changes.length ? rememberChanges(currentWorkspace().knowledgeUndo, changes) : null, papers: changes.length };
  }));
  handleDesktop("question-bank:undo-knowledge", (_event, undoId: unknown) => queueLibraryEdit(async (): Promise<KnowledgeUndoResult> => {
    const root = currentWorkspace().root;
    if (!root) throw new Error("尚未打开工作区。");
    const changes = typeof undoId === "string" ? currentWorkspace().knowledgeUndo.get(undoId) : undefined;
    if (!changes) throw new Error("这次修改已无法撤销。");
    currentWorkspace().knowledgeUndo.delete(undoId as string);
    const library = libraryDocuments(root);
    const kept: string[] = [], written = new Set<string>();
    try {
      // A paper whose knowledge changed again since keeps its newer marks; the others are put back.
      for (const change of [...changes].reverse()) {
        try {
          const result = await library.restoreKnowledgeMarks(change);
          if (result.kept) kept.push(questionPaperName(change.path));
          else if (result.saved) written.add(change.path);
        } catch { kept.push(questionPaperName(change.path)); }
      }
    } finally { await reindex(written); }
    return { restored: written.size, kept };
  }));
  // Content edited on a library card: the same path again, reaching only the copies that read the same.
  /** Pictures made on a card: new ids, picture kinds a document can hold, each at most 20 MB. */
  const questionCardPictures = (value: unknown) => {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value) || value.length > 100) throw new Error("图片无效，请重新打开编辑。");
    return value.map(picture => {
      const { id, mediaType, data } = (picture ?? {}) as Record<string, unknown>;
      const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data instanceof Uint8Array ? data : null;
      if (typeof id !== "string" || !/^asset_[0-9a-f-]{36}$/.test(id) || typeof mediaType !== "string" || !/^image\/(png|jpeg|gif|webp)$/.test(mediaType) || !bytes?.byteLength || bytes.byteLength > 20 * 1024 * 1024) {
        throw new Error("图片无效，请重新打开编辑。");
      }
      return { id, mediaType, data: bytes };
    });
  };
  const questionEditTarget = (filePath: unknown, questionId: unknown) => {
    const workspaceRoot = requireRoot();
    if (typeof filePath !== "string" || typeof questionId !== "string") throw new Error("请选择要修改的题目。");
    return { root: workspaceRoot, filePath, questionId };
  };
  handleDesktop("question-bank:read-for-edit", async (_event, filePath: unknown, questionId: unknown) => {
    const target = questionEditTarget(filePath, questionId);
    const copies = await currentWorkspace().questionBank.copies(target.filePath, target.questionId);
    return libraryDocuments(target.root).readQuestionForEdit(target.filePath, target.questionId, copies.map(copy => ({ path: copy.path, questionId: copy.questionId })));
  });
  handleDesktop("question-bank:update-content", (_event, filePath: unknown, questionId: unknown, before: unknown, after: unknown, pictures: unknown) => queueLibraryEdit(async (): Promise<QuestionContentSaveResult> => {
    const target = questionEditTarget(filePath, questionId);
    const isQuestion = (node: unknown): node is QuestionContentNode => {
      const value = node as QuestionContentNode | null;
      return Boolean(value) && (value!.type === "question" || value!.type === "questionGroup") && value!.attrs?.id === target.questionId && Array.isArray(value!.content);
    };
    if (!isQuestion(before) || !isQuestion(after)) throw new Error("题目内容无效，请重新打开编辑。");
    const added = questionCardPictures(pictures);
    const copies = await currentWorkspace().questionBank.copies(target.filePath, target.questionId);
    const written = new Set<string>();
    try {
      const saved = await libraryDocuments(target.root).saveQuestionContent({ path: target.filePath, questionId: target.questionId, before, after }, copies.map(copy => ({ path: copy.path, questionId: copy.questionId })), added);
      saved.changes.forEach(change => written.add(change.path));
      const undoId = saved.changes.length ? rememberChanges(currentWorkspace().libraryContentUndo, saved.changes) : null;
      return { papers: saved.changes.length, undoId, different: saved.different, failed: saved.failed, error: saved.error };
    } finally { await reindex(written); }
  }));
  handleDesktop("question-bank:confirm-ai-solutions", (_event, filePath: unknown, questionId: unknown) => queueLibraryEdit(async (): Promise<QuestionContentSaveResult> => {
    const target = questionEditTarget(filePath, questionId);
    const copies = await currentWorkspace().questionBank.copies(target.filePath, target.questionId);
    const written = new Set<string>();
    try {
      const saved = await libraryDocuments(target.root).confirmQuestionAiSolutions({ path: target.filePath, questionId: target.questionId }, copies.map(copy => ({ path: copy.path, questionId: copy.questionId })));
      saved.changes.forEach(change => written.add(change.path));
      const undoId = saved.changes.length ? rememberChanges(currentWorkspace().libraryContentUndo, saved.changes) : null;
      return { papers: saved.changes.length, undoId, different: saved.different, failed: saved.failed, error: saved.error };
    } finally { await reindex(written); }
  }));
  // A piece of knowledge edited on its card: the same way as a question, reaching the copies that read the same.
  const knowledgeEditTarget = (filePath: unknown, knowledgeId: unknown) => {
    const workspaceRoot = requireRoot();
    if (typeof filePath !== "string" || typeof knowledgeId !== "string") throw new Error("请选择知识。");
    return { root: workspaceRoot, filePath, knowledgeId };
  };
  handleDesktop("question-bank:knowledge-for-edit", async (_event, filePath: unknown, knowledgeId: unknown) => {
    const target = knowledgeEditTarget(filePath, knowledgeId);
    const copies = await currentWorkspace().questionBank.knowledgeCopies(target.filePath, target.knowledgeId);
    return libraryDocuments(target.root).readKnowledgeForEdit(target.filePath, target.knowledgeId, copies);
  });
  handleDesktop("question-bank:update-knowledge-content", (_event, filePath: unknown, knowledgeId: unknown, key: unknown, after: unknown, pictures: unknown) => queueLibraryEdit(async () => {
    const target = knowledgeEditTarget(filePath, knowledgeId);
    const blocks = Array.isArray(after) && after.length <= 5000 && after.every(block => Boolean(block) && typeof block === "object" && typeof (block as { type?: unknown }).type === "string") ? after as QuestionContentNode[] : null;
    if (typeof key !== "string" || !blocks) throw new Error("知识内容无效，请重新打开编辑。");
    const added = questionCardPictures(pictures);
    const copies = await currentWorkspace().questionBank.knowledgeCopies(target.filePath, target.knowledgeId);
    const written = new Set<string>();
    try {
      const saved = await libraryDocuments(target.root).saveKnowledgeContent({ path: target.filePath, knowledgeId: target.knowledgeId, key, after: blocks }, copies, added);
      saved.changes.forEach(change => written.add(change.path));
      const undoId = saved.changes.length ? rememberChanges(currentWorkspace().knowledgeContentUndo, saved.changes) : null;
      return { papers: saved.changes.length, undoId, different: saved.different, failed: saved.failed, error: saved.error, knowledgeId: saved.knowledgeId };
    } finally { await reindex(written); }
  }));
  handleDesktop("question-bank:undo-knowledge-content", (_event, undoId: unknown) => queueLibraryEdit(async (): Promise<KnowledgeUndoResult> => {
    const root = currentWorkspace().root;
    if (!root) throw new Error("尚未打开工作区。");
    const changes = typeof undoId === "string" ? currentWorkspace().knowledgeContentUndo.get(undoId) : undefined;
    if (!changes) throw new Error("这次修改已无法撤销。");
    currentWorkspace().knowledgeContentUndo.delete(undoId as string);
    const documents = libraryDocuments(root);
    const kept: string[] = [], written = new Set<string>();
    try {
      for (const change of [...changes].reverse()) {
        try {
          const result = await documents.restoreKnowledgeContent(change);
          if (result.kept) kept.push(questionPaperName(change.path));
          else if (result.saved) written.add(change.path);
        } catch { kept.push(questionPaperName(change.path)); }
      }
    } finally { await reindex(written); }
    return { restored: written.size, kept };
  }));
  handleDesktop("question-bank:undo-content-edit", (_event, undoId: unknown) => queueLibraryEdit(async (): Promise<QuestionAttributeUndoResult> => {
    const root = currentWorkspace().root;
    if (!root) throw new Error("尚未打开工作区。");
    const changes = typeof undoId === "string" ? currentWorkspace().libraryContentUndo.get(undoId) : undefined;
    if (!changes) throw new Error("这次修改已无法撤销。");
    currentWorkspace().libraryContentUndo.delete(undoId as string);
    const documents = libraryDocuments(root);
    const kept: string[] = [], written = new Set<string>();
    try {
      for (const change of [...changes].reverse()) {
        try {
          const result = await documents.restoreQuestionContent(change);
          if (result.kept) kept.push(questionPaperName(change.path));
          else if (result.saved) written.add(change.path);
        } catch { kept.push(questionPaperName(change.path)); }
      }
    } finally { await reindex(written); }
    return { restored: written.size, kept };
  }));
  handleDesktop("question-bank:removed", () => currentWorkspace().questionBank.readRemoved());
  handleDesktop("question-bank:set-removed", (_event, questions: unknown, removed: unknown) => currentWorkspace().questionBank.setRemoved(questions, removed));
  handleDesktop("question-tags:read", () => currentWorkspace().questionBank.readTagTree());
  handleDesktop("question-tags:write", (_event, tree: unknown) => currentWorkspace().questionBank.writeTagTree(tree));
  let tagBackfill: { root: string; controller: AbortController } | null = null;
  handleDesktop("question-tagging:backfill", async (_event, root: unknown, course: unknown, ids: unknown) => {
    if (!workspaceRoot || root !== workspaceRoot) throw new Error("工作区已切换。");
    if (tagBackfill) throw new Error("正在给已有题目打标签。");
    if (typeof course !== "string" || !Array.isArray(ids) || !ids.every(id => typeof id === "string")) throw new Error("请选择分类。");
    const controller = new AbortController();
    tagBackfill = { root, controller };
    try {
      const papers = await currentWorkspace().questionBank.taggingPapers();
      return await backfillTags(root, course, ids, papers, libraryDocuments(root), await getAiCredentials("conversion"), controller.signal);
    } finally { tagBackfill = null; }
  });
  handleDesktop("question-tagging:stop", (_event, root: unknown) => {
    if (tagBackfill && tagBackfill.root === root) tagBackfill.controller.abort();
  });
  handleDesktop("question-tagging:undo", (_event, root: unknown, id: unknown) => queueLibraryEdit(async () => {
    if (!workspaceRoot || root !== workspaceRoot || typeof id !== "string") throw new Error("工作区已切换。");
    const { restored, kept = [] } = await undoTagEdit({ surface: "assistant", root, documents: libraryDocuments(root) }, id, "backfill");
    return { restored, kept } satisfies QuestionAttributeUndoResult;
  }));
  handleDesktop("question-tagging:read", () => {
    const { root } = currentWorkspace();
    return root ? readWorkspaceTaggingPreferences(root).then(withLegacyTagPreference) : DEFAULT_TAGGING_PREFERENCES;
  });
  handleDesktop("question-tagging:update", (_event, change: unknown, root: unknown) => {
    const current = requireRoot();
    if (root !== current) throw new Error("工作区已切换。");
    const value = change && typeof change === "object" ? change as Record<string, unknown> : {};
    return updateWorkspaceTaggingPreferences(current, {
      ...(typeof value.supplementKnowledge === "boolean" ? { supplementKnowledge: value.supplementKnowledge } : {}),
      ...(value.choices && typeof value.choices === "object" ? { choices: value.choices as Record<string, Record<string, boolean>> } : {}),
      ...(Array.isArray(value.addPresets) ? { addPresets: value.addPresets.filter((id): id is string => typeof id === "string") } : {}),
      ...(Array.isArray(value.removePresets) ? { removePresets: value.removePresets.filter((id): id is string => typeof id === "string") } : {})
    }).then(withLegacyTagPreference);
  });

  handleDesktop("document:create-chalklee", async (_event, directoryPath: string, fileName: string, data: ArrayBuffer) => {
    const workspaceRoot = requireRoot();
    return createWorkspaceChalkLee(workspaceRoot, directoryPath, fileName, data);
  });

  handleDesktop("workspace:create-skill", (_event, root: string, draft: SkillDraft) => {
    if (root !== requireRoot()) throw new Error("工作区已切换。");
    return createWorkspaceSkill(root, draft);
  });

  handleDesktop("workspace:create-directory", async (_event, directoryPath: string, name: string) => {
    const workspaceRoot = requireRoot();
    return createWorkspaceDirectory(workspaceRoot, directoryPath, name);
  });

  handleDesktop("chalklee:choose-image", async () => {
    const options: Electron.OpenDialogOptions = {
      properties: ["openFile"],
      title: "插入图片",
      buttonLabel: "插入图片",
      filters: [{ name: "图片", extensions: ["png", "jpg", "jpeg", "webp", "gif", "svg"] }]
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    const filePath = result.filePaths[0];
    if (result.canceled || !filePath) return { canceled: true } as const;

    const extension = path.extname(filePath).slice(1).toLowerCase();
    const mediaType = imageMediaType(extension);
    if (!mediaType) throw new Error("仅支持 PNG、JPEG、WebP、GIF 和 SVG 图片。");
    const bytes = await readFile(filePath);
    if (bytes.byteLength > 25 * 1024 * 1024) throw new Error("图片不能超过 25 MB。");
    const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    return { canceled: false, fileName: path.basename(filePath), mediaType, data } as const;
  });

  handleDesktop("chalklee:export-pdf", async (event, request: ExportChalkLeePdfRequest, progressId?: number) => {
    if (pdfExportInProgress) throw new Error("已有 PDF 正在生成，请稍候再试。");
    const root = workspaceRoot;
    if (!root) throw new Error("尚未打开工作区。");
    const markdown = typeof request.sourcePath === "string" && isMarkdownKind(path.extname(request.sourcePath).slice(1).toLocaleLowerCase());
    const sourcePath = assertWorkspaceChalkLeePath(root, request.sourcePath, markdown);
    const parentWindow = BrowserWindow.fromWebContents(event.sender);
    if (!parentWindow || parentWindow !== mainWindow) throw new Error("无法确认当前文档窗口。");

    const progress = (message: string) => {
      if (progressId && !event.sender.isDestroyed() && event.senderFrame === event.sender.mainFrame) {
        event.sender.send("chalklee:export-pdf-progress", progressId, message);
      }
    };
    pdfExportInProgress = true;
    try {
      const { kind } = await resolveWorkspaceEntry(root, sourcePath);
      if (kind !== "file") throw new Error("只能从当前文档导出 PDF。");
      const archive = request.data instanceof ArrayBuffer ? new Uint8Array(request.data) : null;
      // Browser clients can share the window's save dialog, never its print surface.
      const preparedPages = !markdown && event.senderFrame === event.sender.mainFrame ? request.preparedPages : undefined;
      if (preparedPages !== undefined && (!Number.isSafeInteger(preparedPages) || preparedPages < 1)) throw new Error("卷面页数无效，请重新导出。");
      if (!markdown && !archive && (!preparedPages || request.view?.studentCopy)) throw new Error("未收到当前文档内容，请重新打开文档后再导出。");
      const studentCopy = Boolean(request.view?.studentCopy && archive && !markdown);
      const suggestedPath = await availablePdfExportPath(path.dirname(sourcePath), safeExportName(request.suggestedName, "pdf", markdown ? undefined : exportSuffix({ ...request.view, studentCopy })));
      const qaDestination = !app.isPackaged ? process.env.CHALKLEE_QA_PDF_PATH : undefined;
      if (!qaDestination) progress("请选择 PDF 保存位置");
      const saveResult = qaDestination
        ? { canceled: false, filePath: path.resolve(qaDestination) }
        : await dialog.showSaveDialog(parentWindow, {
            title: markdown ? "导出 Markdown 为 PDF" : "导出 ChalkLee 为 PDF",
            buttonLabel: "导出 PDF",
            defaultPath: suggestedPath,
            filters: [{ name: "PDF 文档", extensions: ["pdf"] }],
            properties: ["createDirectory", "showOverwriteConfirmation"]
          });
      if (saveResult.canceled || !saveResult.filePath) return { canceled: true } as const;

      const destination = /\.pdf$/i.test(saveResult.filePath) ? saveResult.filePath : `${saveResult.filePath}.pdf`;
      progress(studentCopy ? "正在生成教师版 PDF（1/2）…" : preparedPages ? `正在生成 PDF（共 ${preparedPages} 页）…` : "正在生成 PDF…");
      await assertNotChalkLeeOriginal(sourcePath, destination);
      const pdf = !markdown && !preparedPages && archive
        ? await renderChalkLeePdf(archive, studentCopy ? { ...request.view, pages: undefined } : (request.view ?? {}), assistantPreviews.signal)
        : await event.sender.printToPDF({
            ...validatedPdfPage(request.page), preferCSSPageSize: !!preparedPages, displayHeaderFooter: false,
            scale: preparedPages ? validatedPrintScale(request.printScale) : 1,
            generateDocumentOutline: true, generateTaggedPDF: true
          });
      if (pdf.byteLength < 5 || pdf.subarray(0, 5).toString("ascii") !== "%PDF-") {
        throw new Error("PDF 生成结果无效，请重试。");
      }
      if (preparedPages) {
        progress("正在核对 PDF 页数…");
        await assertPdfPageCount(pdf, preparedPages);
      }
      if (workspaceRoot !== root) throw new Error("工作区已切换，请重新导出。");
      progress(studentCopy ? "正在保存教师版 PDF（1/2）…" : "正在保存 PDF…");
      await assertNotChalkLeeOriginal(sourcePath, destination);
      await writeFileAtomically(destination, pdf);
      if (!studentCopy || !archive) return { canceled: false, filePath: destination, byteLength: pdf.byteLength } as const;
      // The student version goes beside it under a free name, never over an existing file.
      progress("正在生成学生版 PDF（2/2）…");
      const student = await renderChalkLeePdf(archive, { ...request.view, version: "student", answers: false, analysis: false, answerSpace: request.view?.studentAnswerSpace !== false, notes: false, studentCopy: false, pages: undefined }, assistantPreviews.signal);
      if (student.byteLength < 5 || student.subarray(0, 5).toString("ascii") !== "%PDF-") throw new Error("学生版 PDF 生成结果无效，请重试。");
      if (workspaceRoot !== root) throw new Error("工作区已切换，请重新导出。");
      progress("正在保存学生版 PDF（2/2）…");
      const studentPath = await availablePdfExportPath(path.dirname(destination), studentExportName(destination));
      await assertNotChalkLeeOriginal(sourcePath, studentPath);
      await writeFileAtomically(studentPath, student);
      return { canceled: false, filePath: destination, byteLength: pdf.byteLength, studentPath } as const;
    } finally {
      pdfExportInProgress = false;
    }
  });

  for (const format of ["docx", "wsd"] as const) handleDesktop(`chalklee:export-${format}`, async (event, request: ExportChalkLeeEditableRequest) => {
    assertExportFormatEnabled(format);
    if (!workspaceRoot) throw new Error("尚未打开工作区。");
    const root = workspaceRoot;
    const sourcePath = assertWorkspaceChalkLeePath(root, request.sourcePath);
    await resolveWorkspaceEntry(root, sourcePath);
    const parentWindow = BrowserWindow.fromWebContents(event.sender);
    if (!parentWindow || parentWindow !== mainWindow) throw new Error("无法确认当前文档窗口。");
    const studentCopy = Boolean(request.studentCopy && (request.answers || request.analysis || request.notes));
    const label = format === "wsd" ? "EE" : "Word";
    const suggestedPath = await availableExportPath(path.dirname(sourcePath), safeExportName(request.suggestedName, format, exportSuffix({ version: request.version, studentCopy })), format);
    const qaDestination = !app.isPackaged ? process.env[`CHALKLEE_QA_${format.toUpperCase()}_PATH`] : undefined;
    const result = qaDestination ? { canceled: false, filePath: path.resolve(qaDestination) } : await dialog.showSaveDialog(parentWindow, {
      title: `导出 ChalkLee 为 ${label}`, buttonLabel: `导出 ${label}`, defaultPath: suggestedPath,
      filters: [{ name: `${label} 文档`, extensions: [format] }], properties: ["createDirectory", "showOverwriteConfirmation"]
    });
    if (result.canceled || !result.filePath) return { canceled: true } as const;
    const destination = result.filePath.toLowerCase().endsWith(`.${format}`) ? result.filePath : `${result.filePath}.${format}`;
    if (path.resolve(destination).split(path.sep).includes(".chalklee")) throw new Error("不能导出到应用内部文件夹，请选择其他位置。");
    const archive = await readChalkLeeArchive(request.data);
    const studentOptions = { ...request, version: "student", answers: false, analysis: false, answerSpace: request.studentAnswerSpace !== false, notes: false, studentCopy: false } as const;
    if (format === "wsd") {
      const bytes = await renderChalkLeeWsd(archive, request);
      const student = studentCopy ? await renderChalkLeeWsd(archive, studentOptions) : undefined;
      if (workspaceRoot !== root) throw new Error("工作区已切换，请重新导出。");
      return saveWsdExport(destination, bytes, student);
    }
    await assertNotChalkLeeOriginal(sourcePath, destination);
    const bytes = await renderChalkLeeDocx(archive, request);
    if (workspaceRoot !== root) throw new Error("工作区已切换，请重新导出。");
    await assertNotChalkLeeOriginal(sourcePath, destination);
    await writeFileAtomically(destination, bytes);
    if (!studentCopy) return { canceled: false, filePath: destination, byteLength: bytes.byteLength } as const;
    // The student version goes beside it under a free name, never over an existing file.
    const student = await renderChalkLeeDocx(archive, studentOptions);
    if (workspaceRoot !== root) throw new Error("工作区已切换，请重新导出。");
    const studentPath = await availableExportPath(path.dirname(destination), studentExportName(destination), "docx");
    await assertNotChalkLeeOriginal(sourcePath, studentPath);
    await writeFileAtomically(studentPath, student);
    return { canceled: false, filePath: destination, byteLength: bytes.byteLength, studentPath } as const;
  });
  handleDesktop("chalklee:export-md", async (event, request: ExportChalkLeeMdRequest) => {
    if (!workspaceRoot) throw new Error("尚未打开工作区。");
    const root = workspaceRoot;
    const sourcePath = assertWorkspaceChalkLeePath(root, request.sourcePath);
    await resolveWorkspaceEntry(root, sourcePath);
    const parentWindow = BrowserWindow.fromWebContents(event.sender);
    if (!parentWindow || parentWindow !== mainWindow) throw new Error("无法确认当前文档窗口。");
    const suggestedPath = await availableExportPath(path.dirname(sourcePath), safeExportName(request.suggestedName, "md", exportSuffix({ version: request.version })), "md");
    const result = await dialog.showSaveDialog(parentWindow, {
      title: "导出 ChalkLee 为 Markdown", buttonLabel: "导出 Markdown", defaultPath: suggestedPath,
      filters: [{ name: "Markdown 文档", extensions: ["md"] }], properties: ["createDirectory", "showOverwriteConfirmation"]
    });
    if (result.canceled || !result.filePath) return { canceled: true } as const;
    const destination = /\.md$/i.test(result.filePath) ? result.filePath : `${result.filePath}.md`;
    if (path.resolve(destination).split(path.sep).includes(".chalklee")) throw new Error("不能导出到应用内部文件夹，请选择其他位置。");
    await assertNotChalkLeeOriginal(sourcePath, destination);
    // Pictures go into a folder named after the file, so they move and share with it.
    const folder = `${path.basename(destination, path.extname(destination))} 图片`;
    const exported = createChalkLeeMarkdown(await readChalkLeeArchive(request.data), { ...request, assetFolder: folder });
    if (workspaceRoot !== root) throw new Error("工作区已切换，请重新导出。");
    const directory = path.resolve(path.dirname(destination), folder);
    for (const asset of exported.assets) {
      const file = path.resolve(path.dirname(destination), asset.path);
      if (!file.startsWith(directory + path.sep)) throw new Error("图片路径无效，请重新导出。");
      await writeFileAtomically(file, asset.data);
    }
    const bytes = new TextEncoder().encode(exported.markdown);
    await writeFileAtomically(destination, bytes);
    return { canceled: false, filePath: destination, byteLength: bytes.byteLength, imageCount: exported.assets.length } as const;
  });

}

function imageMediaType(extension: string): string | null {
  if (extension === "png") return "image/png";
  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (extension === "webp") return "image/webp";
  if (extension === "gif") return "image/gif";
  if (extension === "svg") return "image/svg+xml";
  return null;
}

function assertWorkspaceChalkLeePath(rootPath: string, candidatePath: string, markdown = false): string {
  if (typeof candidatePath !== "string" || !markdown && path.extname(candidatePath).toLocaleLowerCase() !== ".chalklee") {
    throw new Error("只能从当前 ChalkLee 文档导出。");
  }
  const root = path.resolve(rootPath);
  const candidate = path.resolve(candidatePath);
  const relative = path.relative(root, candidate);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("文档不在当前工作区。");
  return candidate;
}

async function writeFileAtomically(destination: string, data: Uint8Array): Promise<void> {
  const temporary = path.join(path.dirname(destination), `.${path.basename(destination)}.${process.pid}.${randomUUID()}.next`);
  await mkdir(path.dirname(destination), { recursive: true });
  try {
    await writeFile(temporary, data);
    await rename(temporary, destination);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

async function readWorkspaceState(): Promise<{ workspaceRoot?: unknown; recentWorkspaces?: unknown }> {
  try {
    const parsed = JSON.parse(await readFile(settingsPath(), "utf8")) as unknown;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function loadWorkspaceRoot(): Promise<string | null> {
  if (process.env.CHALKLEE_DEV_WORKSPACE) return process.env.CHALKLEE_DEV_WORKSPACE;
  const { workspaceRoot: saved } = await readWorkspaceState();
  return typeof saved === "string" ? saved : null;
}

/** Read once; afterwards this process keeps it, and saves it unless a development workspace is pinned. */
let recentWorkspaces: string[] | undefined;
async function recentWorkspaceList(): Promise<string[]> {
  if (!recentWorkspaces) {
    const saved = parseRecentWorkspaces(await readWorkspaceState());
    recentWorkspaces ??= saved;
  }
  return recentWorkspaces;
}

async function pruneSharedWorkspaces() {
  if (!remoteDevices || !recentWorkspaces) return;
  const kept = remoteDevices.shared.filter(root => recentWorkspaces!.includes(root));
  if (kept.length !== remoteDevices.shared.length) await remoteDevices.setShared(kept);
}

async function persistWorkspaceState(rootPath: string | null, recent: readonly string[]): Promise<void> {
  const target = settingsPath();
  const temporary = `${target}.${process.pid}.${randomUUID()}.next`;
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(temporary, JSON.stringify({ workspaceRoot: rootPath, recentWorkspaces: recent }, null, 2), "utf8");
  await rename(temporary, target);
}

function settingsPath(): string {
  return path.join(app.getPath("userData"), "workspace-state.json");
}

/** Testing conversions in a development build: one thinking level for every step, from CHALKLEE_CONVERSION_REASONING. */
function conversionThinkingForTesting(): { reasoningEffort?: "low" | "medium" | "high" } {
  const level = process.env.CHALKLEE_CONVERSION_REASONING;
  return !app.isPackaged && (level === "low" || level === "medium" || level === "high") ? { reasoningEffort: level } : {};
}

const openingRemote = new Map<string, Promise<WorkspaceSnapshot>>();
const conversionById = new Set([
  "conversion:stop", "conversion:resume", "conversion:proofread", "conversion:skip-proofread", "conversion:open",
  "conversion:acknowledge-proofread", "conversion:acknowledge-unfinished", "conversion:review-follow-up",
  "conversion:reopen-follow-up", "conversion:unfinished-document", "conversion:delete"
]);

async function runBrowserRequest(root: string | undefined, channel: string, args: unknown[], invoke: () => Promise<unknown>) {
  if (!root) return invoke();
  let services = workspaces.get(root);
  if (!services) {
    // Several panels can ask for the same folder while the tree is still being read.
    if (!remoteWorkspaces.includes(root) || quitting || await realpath(root) !== root) throw new WorkspaceUnavailable();
    const scan = openingRemote.get(root) ?? scanOpeningWorkspace(root).finally(() => openingRemote.delete(root));
    openingRemote.set(root, scan);
    const snapshot = await scan;
    if (snapshot.root.path !== root || !remoteWorkspaces.includes(root) || quitting) throw new WorkspaceUnavailable();
    services = activateWorkspace(snapshot);
    if (channel === "workspace:restore") return workspaceListing(snapshot, path.sep);
  }
  services.lastVisit = Date.now();
  services.pending++;
  try {
    if (conversionById.has(channel)) {
      await conversionQueue.ready;
      requireConversion(root, args[0]);
    }
    return await remoteRequest.run(services, invoke);
  } finally { services.pending--; }
}

async function startLocalAgentServer() {
  const workspace = async () => {
    const requested = remoteRequest.getStore();
    if (requested) {
      if (!requested.root || !remoteWorkspaces.includes(requested.root)) throw new WorkspaceUnavailable();
      return requested.root;
    }
    if (!workspaceRoot) {
      const saved = await loadWorkspaceRoot();
      if (!saved) throw new Error("请先在 ChalkLee 打开工作区。");
      await openWorkspace(saved);
    }
    return workspaceRoot!;
  };
  // Said in the window whenever another OCR takes over, for ChalkLee AI's conversions or for external AI.
  onOcrSwitched(switched => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("ocr:switched", switched); });
  externalImports = new ExternalImportService({
    workspace, worker: conversionWorker, editors: agentEditors, layouts: layoutLibrary, renderPage: renderHtmlPage, notes: () => currentWorkspace().questionBank.documentNotes(),
    editorUrl: file => remoteRequest.getStore() ? "" : localAgentServer!.editorUrl(file),
    track: event => conversionQueue.trackExternal(event),
    // Where the teacher allows it on the 外部 AI 连接 page, another OCR they added goes on once the balance of the one
    // external AI reads with runs out.
    ocrFallback: async (from, skip) => await externalOcrFallbackAllowed().catch(() => false) ? switchExternalOcrForBalance(from, skip) : undefined,
    changed: publishWorkspaceChange
  });
  remoteDevices = new RemoteDeviceStore(path.join(app.getPath("userData"), "remote-access.json"));
  await remoteDevices.load();
  if (!serverMode) await pruneSharedWorkspaces();
  localAgentServer = new LocalAgentServer({
    port: process.env.CHALKLEE_MCP_PORT ? Number(process.env.CHALKLEE_MCP_PORT) : undefined,
    rendererDirectory: path.join(__dirname, "../renderer"),
    ...(!app.isPackaged && process.env.ELECTRON_RENDERER_URL ? { devRendererUrl: process.env.ELECTRON_RENDERER_URL } : {}),
    remote: {
      devices: remoteDevices, pairing: remotePairing, paired: () => sendRemoteAccessChanged(),
      workspaces: remoteWorkspaces, visiting: root => {
        const services = workspaces.get(root);
        if (services) services.lastVisit = Date.now();
      }
    },
    ...(serverMode ? { server: { settings: new Set(serverSettingsHandlers.keys()) } } : {}),
    pages: {
      resolve: async url => {
        const { root, htmlPages } = pageWorkspace(url);
        if (!root || !await remoteWorkspaces.available(root)) throw new WorkspaceUnavailable();
        return htmlPages.resolve(url);
      },
      reportMiss: url => pageWorkspace(url).htmlPages.reportMiss(url)
    },
    connectionChanged: (id, connected) => conversionQueue.updateExternalConnection(id, connected),
    createMcp: async ({ connecting, ...context }) => {
      const route = desktopAi.route();
      const mcp = await import("./agent/mcp");
      if (route) return mcp.createChalkLeeMcp(externalImports!, { ...context, ...route });
      return mcp.createChalkLeeMcp(externalImports!, { ...context, ...(connecting ? { notes: await mcp.connectionNotes(externalImports!) } : {}), app: () => {
        if (!workspaceRoot) throw new Error("尚未打开工作区。");
        return windowToolApp(workspaceRoot);
      } });
    },
    invoke: (channel, args, caller) => {
      if (channel.startsWith("remote-ai:")) {
        const { page, root, remote } = caller;
        if (!remote || !page || !root) throw new WorkspaceUnavailable();
        if (channel === "remote-ai:check") return Promise.resolve(root);
        if (channel === "remote-ai:instruction") return conversionText(root, String(args[0]), args[1] === true);
        if (channel === "remote-ai:tool") return runBrowserRequest(root, channel, args, async () => {
          const { remoteTool } = await import("./agent/remoteTools");
          return remoteTool(externalImports!, root, windowToolApp(root, page), args[0] as import("./agent/remoteTools").RemoteToolRequest);
        });
        throw new Error("不支持的浏览器操作。");
      }
      return runBrowserRequest(caller.root, channel, args, async () => {
        if (caller.remote && !caller.root && channel === "conversion:list") return [];
        if (caller.remote && !caller.root && channel.startsWith("conversion:")) throw new Error("请先打开工作区。");
        if (ASSISTANT_CHANNELS.includes(channel)) {
          if (!caller.page) throw new Error("请刷新页面后重试。");
          return assistantRequest(channel, args, caller.page);
        }
        // The panel's model and thinking choices; the list names services and models, never keys.
        if (channel === "ai:services") return listAiServices(args[0] === "assistant" ? "assistant" : "settings");
        if (channel === "ai:select-model") return selectAiModel(String(args[0]), String(args[1]));
        if (channel === "ai:set-reasoning") return setAiReasoning(String(args[0]) as AiReasoning);
        if (channel === "agent-editor:register") {
          const [id, candidate, clientId] = args as [string, string, string];
          if (typeof clientId !== "string" || !/^[\da-f-]{36}$/i.test(clientId)) throw new Error("浏览器编辑连接无效。");
          return agentEditors.registerFile(`browser:${clientId}`, id, candidate, caller.root ?? workspace(),
            (request, root) => localAgentServer!.publish("agent-editor:request", request, caller.page, root));
        }
        if (channel === "agent-editor:unregister") {
          const id = args[0] as string; agentEditors.unregister(`browser:${args[1]}`, id); return;
        }
        if (channel === "agent-editor:reply") {
          const reply = args[0] as AgentEditorReply; agentEditors.reply(`browser:${args[1]}`, reply); return;
        }
        if (channel === "document:open-in-app") return openDocumentInApp(args[0]);
        if (channel === "chalklee:download") return browserDownload(args[0] as BrowserDownloadRequest);
        if (channel === "workspace:download") {
          if (!caller.remote) throw new Error("请在这台电脑上直接打开文件夹。");
          return offerWorkspaceDownload(args[0], caller.page);
        }
        if (channel === "chalklee:export-pdf") {
          const request = args[0] as ExportChalkLeePdfRequest;
          if (typeof request?.sourcePath !== "string" || path.extname(request.sourcePath).toLowerCase() !== ".chalklee") {
            throw new Error("只能从 ChalkLee 导出 PDF。");
          }
        }
        // Without a window, paired devices change the settings nothing else can reach there.
        const setting = serverSettingsHandlers.get(channel);
        if (setting) {
          if (!serverMode) throw new Error("请在这台电脑的 ChalkLee 中修改设置。");
          return setting(...args);
        }
        // This computer's own browser editor exports and picks pictures through this computer's dialogs, which open over
        // the window; everything else is done here, whether or not the window is open.
        if (!mainWindow && WINDOW_DIALOG_CHANNELS.has(channel)) throw new Error("请打开 ChalkLee 桌面窗口。");
        const result = await invokeDesktop(channel, { sender: mainWindow?.webContents } as Electron.IpcMainInvokeEvent, args);
        if ((channel === "document:write" || channel === "document-versions:restore") && currentWorkspace().root === workspaceRoot) mainWindow?.webContents.send("workspace:changed", { kind: "changed", path: args[0] as string, at: Date.now() } satisfies WorkspaceChange);
        return result;
      });
    }
  });
  await localAgentServer.setMcpEnabled((await readAppPreferences()).mcpEnabled);
  let connection: Awaited<ReturnType<LocalAgentServer["start"]>>;
  try { connection = await localAgentServer.start(); }
  catch (error) {
    localAgentServerError = (error as NodeJS.ErrnoException).code === "EADDRINUSE" ? "本机端口已被占用，请关闭占用端口的程序后重新打开 ChalkLee。" : error instanceof Error ? error.message : "本地服务启动失败。";
    throw error;
  }
  await mkdir(app.getPath("userData"), { recursive: true });
  // Replace the file whole: a bridge reads it again before each request and must never see half of it.
  const connectionFile = path.join(app.getPath("userData"), "agent-connection.json");
  const nextConnectionFile = `${connectionFile}.${process.pid}.next`;
  await writeFile(nextConnectionFile, JSON.stringify({ ...connection, pid: process.pid }, null, 2), { mode: 0o600 });
  await rename(nextConnectionFile, connectionFile);
  console.info(`[chalklee-mcp] ${connection.mcpUrl}（外部连接${localAgentServer.mcpAvailable ? "已开启" : "已关闭"}）`);
  await applyRemoteAccess();
}

app.whenReady().then(async () => {
  protocol.handle(HTML_PAGE_SCHEME, request => serveHtmlPageRequest(pageWorkspace(request.url).htmlPages, request, url => net.fetch(url)));
  protocol.handle(PLUGIN_SCHEME, request => pluginServer.serve(request));
  // The page's policy already refuses these; this holds even if a plugin frame found a way around it.
  session.defaultSession.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] }, (details, callback) => {
    let frameUrl = "";
    try { frameUrl = details.frame?.url ?? ""; } catch { /* the frame has gone */ }
    callback({ cancel: pluginServer.isPluginUrl(frameUrl) });
  });
  // Allow only the main desktop window (never plugin or HTML page frames) to enumerate local fonts for the toolbar.
  const allowsAppLocalFonts = (webContents: Electron.WebContents | null, origin: string) =>
    Boolean(mainWindow && webContents === mainWindow.webContents && !pluginServer.isPluginUrl(origin) && !origin.startsWith(`${HTML_PAGE_SCHEME}:`));
  session.defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    if (permission === "local-fonts") return allowsAppLocalFonts(webContents, requestingOrigin);
    if (pluginServer.isPluginUrl(requestingOrigin)) return false;
    return permission === "clipboard-read" || permission === "clipboard-sanitized-write";
  });
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const origin = details.requestingUrl || "";
    if (permission === "local-fonts") { callback(allowsAppLocalFonts(webContents, origin)); return; }
    if (pluginServer.isPluginUrl(origin)) { callback(false); return; }
    callback(permission === "clipboard-read" || permission === "clipboard-sanitized-write");
  });
  pluginHandlers = registerPluginHandlers({ window: () => mainWindow, store: pluginStore, capabilities: pluginCapabilities });
  conversionWorker = new ConversionWorkerHost();
  conversionWorkWindow = new ConversionWorkWindow();
  setConversionWorkRunner((name, args, signal) => conversionWorkWindow.run(name, args, signal));
  setPdfFigureRenderer((source, regions, signal) => conversionWorker.renderPdfFigures(source, regions, signal));
  // Conversion caches stay on this computer, outside workspaces that may be synced.
  configureConversionStorage(path.join(app.getPath("userData"), "conversion-cache"));
  conversionQueue = new ConversionTaskQueue({
    filePath: path.join(app.getPath("userData"), "conversion-tasks.json"),
    prepare: (task, signal, progress) => conversionWorker.prepare(task, signal, progress),
    convertedParts: (source, filePath) => readConvertedParts(source.workspaceRoot, filePath, source.sourceHash),
    convert: (task, input, signal, progress) => task.method === "rules" ? importDocumentByRules(task.workspaceRoot, input, signal, progress)
      : importSingleDocument(task.workspaceRoot, input, signal, progress, conversionThinkingForTesting()),
    // Testing conversion quality: every new conversion recognizes the original again.
    freshCache: process.env.CHALKLEE_CONVERSION_CACHE === "fresh",
    proofread: async (task, input, signal, progress) => {
      const proofread = await proofreadAutonomousDocument(task.workspaceRoot, { ...input, retryOf: task.result!.file.path }, signal, progress);
      signal.throwIfAborted();
      progress({ sourcePath: task.source.path, completed: input.units.length, total: input.units.length, stage: "saving", message: "正在把校对结果写入文档" });
      // The banner on the document tells what changed; the editor only confirms the change can be undone.
      const { applied, kept, ...result } = await applyProofread({ root: task.workspaceRoot, file: task.result!.file, by: "ChalkLee AI", notice: "ChalkLee AI 校对的修改已写入，可撤销恢复", editors: agentEditors, changed: publishWorkspaceChange }, proofread);
      return { ...result, changes: { changed: applied, kept } };
    },
    onChange: tasks => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("conversion:changed", tasks);
      for (const root of workspaces.keys()) sendToWorkspace(root, "conversion:changed", tasks.filter(task => task.workspaceRoot === root), false);
      // A server has no screen to notify on; its pages show the tasks.
      if (!serverMode) conversionAnnouncer.update(tasks);
    },
    stopExternal: async task => {
      if (!externalImports || !task.sessionId) throw new Error("外部转换连接尚未就绪，请稍后再试。");
      await externalImports.stopSession(task.workspaceRoot, task.sessionId);
    },
    modelInUse: conversionModelInUse,
    balanceFallback: (from, skip) => switchConversionForBalance(from.serviceId, skip)
  });
  void conversionQueue.ready.catch(error => console.error("[conversion:restore]", error));
  setInterval(() => { void conversionQueue.expireExternal().catch(error => console.error("[conversion:external-idle]", error)); }, 10_000).unref();
  registerIpc();
  if (serverOptions) { await startServer(serverOptions); return; }
  // Read before the window exists, so the very first close already follows the teacher's choice; the icon too, since
  // a close at the first moment must find where to hide to.
  if (trayAvailable) keepTrayFor((await readAppPreferences()).closeToTray);
  const updateFailure = reportWindowsUpdateFailure(process.argv);
  createWindow();
  void startLocalAgentServer().catch(error => console.error("[chalklee-mcp] 服务启动失败", error));
  if (!process.env.CHALKLEE_DISABLE_AUTO_UPDATE) {
    startupUpdateTimer = setTimeout(() => {
      startupUpdateTimer = null;
      void updateService().check({ silent: true }).catch(() => undefined);
    }, updateFailure ? 0 : 5_000);
    startupUpdateTimer.unref();
  }
  app.on("activate", () => {
    if (!mainWindow) createWindow();
  });
  app.on("browser-window-focus", () => conversionAnnouncer.seen());
});

app.on("window-all-closed", () => {
  // A server's only windows are hidden helpers for conversion and previews.
  if (process.platform !== "darwin" && !serverMode) app.quit();
});

/** Without a window: open the workspace, then listen for paired devices until stopped. */
async function startServer(options: ServerOptions) {
  app.dock?.hide();
  allowFileKeyWithoutKeychain();
  // Stopped from the terminal or by the system: saves and closes as quitting the app does.
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => app.quit());
  const root = options.workspace ?? await loadWorkspaceRoot();
  if (!root) { console.error("[chalklee-server] 请用 --workspace 指定要打开的工作区文件夹。"); app.exit(1); return; }
  try {
    if (options.additionalWorkspaces) {
      options.additionalWorkspaces = await Promise.all(options.additionalWorkspaces.map(async folder => {
        const canonical = await realpath(folder);
        if (!(await stat(canonical)).isDirectory()) throw new Error(`工作区不是文件夹：${folder}`);
        return canonical;
      }));
    }
    await openWorkspace(root);
  }
  catch (error) { console.error(`[chalklee-server] 无法打开工作区 ${root}：${error instanceof Error ? error.message : String(error)}`); app.exit(1); return; }
  try { await startLocalAgentServer(); }
  catch (error) { console.error(`[chalklee-server] ${localAgentServerError ?? (error instanceof Error ? error.message : String(error))}`); app.exit(1); return; }
  if (!localAgentServer?.remoteListening) { console.error(`[chalklee-server] ${remoteAccessError ?? "远程访问启动失败。"}`); app.exit(1); return; }
  console.info(`[chalklee-server] 已启动，工作区 ${workspaceRoot}`);
  printServerStatus();
}

// The main window reports its own page; these are conversion workers, previews and plugin pages.
app.on("render-process-gone", (_event, contents, details) => {
  if (contents !== mainWindow?.webContents) console.error(`[renderer:gone] ${contents.getType()} ${details.reason} (exit ${details.exitCode})`);
});
app.on("child-process-gone", (_event, details) => {
  if (details.reason !== "clean-exit") console.error(`[process:gone] ${details.type}${details.name ? ` ${details.name}` : ""} ${details.reason} (exit ${details.exitCode})`);
});

app.on("before-quit", event => {
  // Nothing shuts down until unsaved documents are settled; cancelling leaves the app as it was.
  if (shutdownComplete) return;
  if (quitting || unsavedClose.hold("quit")) { event.preventDefault(); return; }
  event.preventDefault();
  quitting = true;
  cancelStartupUpdateCheck();
  desktopDocumentLinks.close();
  const services = [emptyWorkspace, ...workspaces.values()];
  const assistantClosing = services.map(service => service.assistant.shutdown());
  assistantUi.close();
  for (const { bridge } of pageAssistantUi.values()) bridge.close();
  const pluginsClosing = pluginHandlers?.close();
  assistantPreviews.abort();
  agentEditors.close();
  activeImport?.controller.abort();
  workspaceTree.close();
  void Promise.allSettled([...assistantClosing, pluginsClosing, externalImports?.close(), localAgentServer?.close(), remoteDevices?.flush(), conversionQueue?.shutdown(), ...services.map(service => service.watcher?.close()), libraryEditing]).then(async results => {
    let safeToInstall = results.every(result => result.status === "fulfilled");
    // A conversion finishing its save may still write tag groups. Stop those
    // producers first, then drain the question bank's durable writes.
    await Promise.all(services.map(service => service.questionBank.dispose().catch(error => {
      safeToInstall = false;
      console.error("[question-bank] 退出时无法完成写入", error);
    })));
    conversionWorker.close();
    conversionWorkWindow.close();
    // The icon is the last way back into a session that is ending; take it away with the window.
    appTray?.close();
    appTray = null;
    // Schedule the installer only for the exit approved by the live editor. Recheck the
    // file after all saves, as a save prompt can stay open for an arbitrary time.
    if (approvedUpdate) {
      try {
        if (!safeToInstall || !await approvedUpdate.ready()) throw new Error("无法确认保存结果或安装包完整性。");
        if (process.platform === "darwin") await scheduleMacUpdate(approvedUpdate);
        else app.relaunch({
          execPath: approvedUpdate.file,
          args: ["/S", "--updated", "--force-run", "--keep-shortcuts", `--chalklee-update=${path.dirname(process.execPath)}`]
        });
      } catch (error) {
        console.error("[update] 取消安装", error);
        dialog.showErrorBox("更新未完成", "无法安全安装更新，已保留当前版本。请重新打开 ChalkLee。");
      }
    }
    if (approvedRestore) {
      try {
        if (!safeToInstall) throw new Error("无法确认保存结果，已取消恢复。");
        await approvedRestore();
      } catch (error) {
        dialog.showErrorBox("未能恢复设置", error instanceof Error ? error.message : "请检查文件权限和磁盘空间。");
      }
      app.relaunch();
    }
    shutdownComplete = true;
    app.quit();
  });
});
