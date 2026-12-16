import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { ChalkLeeDesktopApi, DesktopDocumentOpenRequest, WindowControlState, WindowControlsApi, WorkspaceChange } from "../shared/contracts";
import type { ImportProgress } from "../shared/conversion/types";
import type { ConversionPreparationRequest, ConversionTask } from "../shared/conversion/tasks";
import type { AgentEditorRequest } from "../shared/agent/editing";
import type { QuestionBankChange } from "../shared/questionBank/search";
import type { QuestionTagTree } from "../shared/questionBank/tagTree";
import type { AssistantEvent, AssistantUiRequest, OrganizeRecord } from "../shared/agent/assistant";
import type { AppUpdateState } from "../shared/settings/app";
import type { OcrSwitched } from "../shared/settings/ocr";

const windowControls: WindowControlsApi = {
  act: action => ipcRenderer.send("window:control", action),
  state: () => ipcRenderer.invoke("window:state"),
  onState: listener => {
    const handler = (_event: Electron.IpcRendererEvent, state: WindowControlState) => listener(state);
    ipcRenderer.on("window:state", handler);
    return () => ipcRenderer.removeListener("window:state", handler);
  }
};

const api: ChalkLeeDesktopApi = {
  platform: process.platform,
  windowControls: process.platform === "win32" ? windowControls : undefined,
  registerAgentEditor: (id, path) => ipcRenderer.invoke("agent-editor:register", id, path),
  unregisterAgentEditor: id => ipcRenderer.invoke("agent-editor:unregister", id),
  reportAgentEditorReply: reply => ipcRenderer.invoke("agent-editor:reply", reply),
  onAgentEditorRequest: listener => {
    const handler = (_event: Electron.IpcRendererEvent, request: AgentEditorRequest) => listener(request);
    ipcRenderer.on("agent-editor:request", handler);
    return () => ipcRenderer.removeListener("agent-editor:request", handler);
  },
  reportUnsavedChanges: unsaved => ipcRenderer.send("app:unsaved-changes", unsaved),
  onCloseRequest: listener => {
    const handler = () => listener();
    ipcRenderer.on("app:close-request", handler);
    return () => ipcRenderer.removeListener("app:close-request", handler);
  },
  answerCloseRequest: proceed => ipcRenderer.send("app:close-answer", proceed),
  getConversionTasks: () => ipcRenderer.invoke("conversion:list"),
  startConversion: request => ipcRenderer.invoke("conversion:start", request),
  stopConversion: id => ipcRenderer.invoke("conversion:stop", id),
  conversionBatch: (batchId, action) => ipcRenderer.invoke("conversion:batch", batchId, action),
  copyConversionInstruction: (sourcePath, resume = false) => ipcRenderer.invoke("conversion:copy-instruction", sourcePath, resume),
  resumeConversion: id => ipcRenderer.invoke("conversion:resume", id),
  proofreadConversion: id => ipcRenderer.invoke("conversion:proofread", id),
  skipProofread: id => ipcRenderer.invoke("conversion:skip-proofread", id),
  acknowledgeProofread: id => ipcRenderer.invoke("conversion:acknowledge-proofread", id),
  acknowledgeUnfinishedConversion: id => ipcRenderer.invoke("conversion:acknowledge-unfinished", id),
  reviewConversionFollowUp: (id, key, checked) => ipcRenderer.invoke("conversion:review-follow-up", id, key, checked),
  reopenConversionFollowUp: id => ipcRenderer.invoke("conversion:reopen-follow-up", id),
  dismissConversionTasks: workspaceRoot => ipcRenderer.invoke("conversion:dismiss", workspaceRoot),
  unfinishedConversionDocument: id => ipcRenderer.invoke("conversion:unfinished-document", id),
  deleteConversion: id => ipcRenderer.invoke("conversion:delete", id),
  openConversionTask: (id, target) => ipcRenderer.invoke("conversion:open", id, target),
  onConversionTasks: listener => {
    const handler = (_event: Electron.IpcRendererEvent, tasks: ConversionTask[]) => listener(tasks);
    ipcRenderer.on("conversion:changed", handler);
    return () => ipcRenderer.removeListener("conversion:changed", handler);
  },
  onConversionReveal: listener => {
    const handler = (_event: Electron.IpcRendererEvent, taskId: string | null) => listener(taskId);
    ipcRenderer.on("conversion:reveal", handler);
    return () => ipcRenderer.removeListener("conversion:reveal", handler);
  },
  onConversionPreparation: listener => {
    const handler = (_event: Electron.IpcRendererEvent, request: ConversionPreparationRequest) => listener(request);
    ipcRenderer.on("conversion-worker:request", handler);
    return () => ipcRenderer.removeListener("conversion-worker:request", handler);
  },
  reportConversionPreparation: reply => ipcRenderer.send("conversion-worker:reply", reply),
  fetchRemoteImage: url => ipcRenderer.invoke("remote-image:fetch", url),
  getConversionRules: () => ipcRenderer.invoke("conversion:rules"),
  saveConversionRules: rules => ipcRenderer.invoke("conversion:save-rules", rules),
  classifyBlocks: request => ipcRenderer.invoke("ai:classify-blocks", request),
  previewRuleConversion: (sourcePath, rules, joined) => ipcRenderer.invoke("conversion:rule-preview", sourcePath, rules, joined),
  endRuleConversionPreview: () => ipcRenderer.invoke("conversion:rule-preview-end"),
  onRuleConversionPreviewProgress: listener => {
    const handler = (_event: Electron.IpcRendererEvent, progress: { sourcePath: string; message: string }) => listener(progress);
    ipcRenderer.on("conversion:rule-preview-progress", handler);
    return () => ipcRenderer.removeListener("conversion:rule-preview-progress", handler);
  },
  conversionPreparationReady: () => ipcRenderer.send("conversion-worker:ready"),
  getAiSettings: () => ipcRenderer.invoke("ai:settings"),
  testAiConnection: () => ipcRenderer.invoke("ai:test"),
  listAiServices: () => ipcRenderer.invoke("ai:services"),
  getSearchSettings: () => ipcRenderer.invoke("search:settings"),
  chooseSearch: choice => ipcRenderer.invoke("search:choose", choice),
  saveSearchConfig: draft => ipcRenderer.invoke("search:save", draft),
  deleteSearchConfig: id => ipcRenderer.invoke("search:delete", id),
  revealSearchKey: id => ipcRenderer.invoke("search:reveal-key", id),
  testSearchConnection: draft => ipcRenderer.invoke("search:test", draft),
  getOcrSettings: () => ipcRenderer.invoke("ocr:settings"),
  chooseOcr: choice => ipcRenderer.invoke("ocr:choose", choice),
  chooseExternalOcr: choice => ipcRenderer.invoke("ocr:choose-external", choice),
  setExternalOcrFallback: enabled => ipcRenderer.invoke("ocr:external-fallback", enabled),
  onOcrSwitched: listener => {
    const handler = (_event: Electron.IpcRendererEvent, switched: OcrSwitched) => listener(switched);
    ipcRenderer.on("ocr:switched", handler);
    return () => ipcRenderer.removeListener("ocr:switched", handler);
  },
  saveOcrConfig: draft => ipcRenderer.invoke("ocr:save", draft),
  deleteOcrConfig: id => ipcRenderer.invoke("ocr:delete", id),
  revealOcrKey: (id, field) => ipcRenderer.invoke("ocr:reveal-key", id, field),
  testOcrConnection: draft => ipcRenderer.invoke("ocr:test", draft),
  saveAiService: draft => ipcRenderer.invoke("ai:save-service", draft),
  deleteAiService: id => ipcRenderer.invoke("ai:delete-service", id),
  revealAiKey: id => ipcRenderer.invoke("ai:reveal-key", id),
  selectAiModel: (serviceId, model) => ipcRenderer.invoke("ai:select-model", serviceId, model),
  selectConversionModel: (serviceId, model) => ipcRenderer.invoke("ai:select-conversion-model", serviceId, model),
  setConversionFallback: enabled => ipcRenderer.invoke("ai:set-conversion-fallback", enabled),
  setConversionRequirements: text => ipcRenderer.invoke("ai:set-conversion-requirements", text),
  setAiReasoning: level => ipcRenderer.invoke("ai:set-reasoning", level),
  testAiService: draft => ipcRenderer.invoke("ai:test-service", draft),
  listAiModels: draft => ipcRenderer.invoke("ai:list-models", draft),
  getMcpSettings: () => ipcRenderer.invoke("settings:mcp"),
  setMcpEnabled: enabled => ipcRenderer.invoke("settings:set-mcp-enabled", enabled),
  getCloseToTray: () => ipcRenderer.invoke("settings:close-to-tray"),
  setCloseToTray: enabled => ipcRenderer.invoke("settings:set-close-to-tray", enabled),
  reportDocumentFonts: fonts => ipcRenderer.invoke("settings:document-fonts", fonts),
  getAboutInfo: () => ipcRenderer.invoke("settings:about"),
  getAppUpdateState: () => ipcRenderer.invoke("settings:update-state"),
  checkAppUpdate: () => ipcRenderer.invoke("settings:check-update"),
  dismissAppUpdate: version => ipcRenderer.invoke("settings:dismiss-update", version),
  openAppUpdateDownload: target => ipcRenderer.invoke("settings:open-update-download", target),
  onAppUpdateState: listener => {
    const handler = (_event: Electron.IpcRendererEvent, state: AppUpdateState) => listener(state);
    ipcRenderer.on("settings:update-changed", handler);
    return () => ipcRenderer.removeListener("settings:update-changed", handler);
  },
  revealAppData: () => ipcRenderer.invoke("settings:reveal-data"),
  revealLogs: () => ipcRenderer.invoke("settings:reveal-logs"),
  openLicense: () => ipcRenderer.invoke("settings:open-license"),
  openProjectHome: () => ipcRenderer.invoke("settings:open-project-home"),
  copyText: text => ipcRenderer.invoke("settings:copy-text", text),
  readText: () => ipcRenderer.invoke("settings:read-text"),
  listBoxStyles: () => ipcRenderer.invoke("box-styles:list"),
  saveBoxStyle: style => ipcRenderer.invoke("box-styles:save", style),
  renameBoxStyle: (id, name) => ipcRenderer.invoke("box-styles:rename", id, name),
  deleteBoxStyle: id => ipcRenderer.invoke("box-styles:delete", id),
  listLayouts: () => ipcRenderer.invoke("layouts:list"),
  saveLayout: layout => ipcRenderer.invoke("layouts:save", layout),
  renameLayout: (name, next) => ipcRenderer.invoke("layouts:rename", name, next),
  deleteLayout: name => ipcRenderer.invoke("layouts:delete", name),
  importDocument: input => ipcRenderer.invoke("ai:import", input),
  cancelImport: sourcePath => ipcRenderer.invoke("ai:cancel-import", sourcePath),
  readImportHistory: documentPath => ipcRenderer.invoke("ai:import-history", documentPath),
  readOpenPaperImportRecord: (documentPath, paper) => ipcRenderer.invoke("document:open-import-record", documentPath, paper),
  listDocumentVersions: (documentPath, paper) => ipcRenderer.invoke("document-versions:list", documentPath, paper),
  copyDocumentVersion: (documentPath, versionId) => ipcRenderer.invoke("document-versions:copy", documentPath, versionId),
  restoreDocumentVersion: (documentPath, versionId, expectedModifiedAt) => ipcRenderer.invoke("document-versions:restore", documentPath, versionId, expectedModifiedAt),
  onImportProgress: listener => {
    const handler = (_event: Electron.IpcRendererEvent, progress: ImportProgress) => listener(progress);
    ipcRenderer.on("ai:import-progress", handler);
    return () => ipcRenderer.removeListener("ai:import-progress", handler);
  },
  chooseWorkspaceFolder: () => ipcRenderer.invoke("workspace:choose-folder"),
  listRecentWorkspaces: () => ipcRenderer.invoke("workspace:recent"),
  forgetRecentWorkspace: workspacePath => ipcRenderer.invoke("workspace:forget-recent", workspacePath),
  openWorkspaceFolder: workspacePath => ipcRenderer.invoke("workspace:open-folder", workspacePath),
  restoreWorkspace: () => ipcRenderer.invoke("workspace:restore"),
  refreshWorkspace: () => ipcRenderer.invoke("workspace:refresh"),
  revealWorkspaceEntry: path => ipcRenderer.invoke("workspace:reveal-entry", path),
  openInDefaultApp: path => ipcRenderer.invoke("workspace:open-in-default-app", path),
  setAnswerLinks: (paper, answers) => ipcRenderer.invoke("workspace:set-answer-links", paper, answers),
  setOriginalConversionNeeded: (path, needed) => ipcRenderer.invoke("workspace:set-conversion-needed", path, needed),
  copyWorkspacePath: (path, relative = false) => ipcRenderer.invoke("workspace:copy-path", path, relative),
  listWorkspaceFavorites: () => ipcRenderer.invoke("workspace:favorites"),
  setWorkspaceFavorites: (paths, favorite) => ipcRenderer.invoke("workspace:set-favorites", paths, favorite),
  getWorkspaceFileClipboard: () => ipcRenderer.invoke("workspace:file-clipboard"),
  setWorkspaceFileClipboard: (path, operation) => ipcRenderer.invoke("workspace:set-file-clipboard", path, operation),
  clearWorkspaceFileClipboard: () => ipcRenderer.invoke("workspace:clear-file-clipboard"),
  pasteWorkspaceEntry: path => ipcRenderer.invoke("workspace:paste-entry", path),
  duplicateWorkspaceEntry: path => ipcRenderer.invoke("workspace:duplicate-entry", path),
  renameWorkspaceEntry: (path, name) => ipcRenderer.invoke("workspace:rename-entry", path, name),
  trashWorkspaceEntry: path => ipcRenderer.invoke("workspace:trash-entry", path),
  transferWorkspaceEntry: (path, directoryPath, operation, withOriginals) => ipcRenderer.invoke("workspace:transfer-entry", path, directoryPath, operation, withOriginals),
  importWorkspaceEntries: (paths, directoryPath) => ipcRenderer.invoke("workspace:import-entries", paths, directoryPath),
  mergeWorkspaceEntries: (paths, name) => ipcRenderer.invoke("workspace:merge-entries", paths, name),
  splitWorkspaceEntry: (entryPath, parts) => ipcRenderer.invoke("workspace:split-entry", entryPath, parts),
  pathForFile: file => webUtils.getPathForFile(file),
  readDocument: async path => {
    const { receipt, ...file } = await ipcRenderer.invoke("document:read", path);
    if (receipt) ipcRenderer.send("document:received", receipt);
    return file;
  },
  matchesOpenPaper: (path, fingerprint) => ipcRenderer.invoke("document:matches-open-paper", path, fingerprint),
  readMarkdownImage: (path, src) => ipcRenderer.invoke("document:read-image", path, src),
  htmlPageUrl: path => ipcRenderer.invoke("document:html-page-url", path),
  openDocumentInApp: request => ipcRenderer.invoke("document:open-in-app", request),
  activateDocumentWorkspace: requestId => ipcRenderer.invoke("document:activate-workspace", requestId),
  onDocumentOpenRequest: listener => {
    const handler = (_event: Electron.IpcRendererEvent, request: DesktopDocumentOpenRequest) => listener(request);
    ipcRenderer.on("document:open-request", handler);
    ipcRenderer.send("document:open-ready");
    return () => ipcRenderer.removeListener("document:open-request", handler);
  },
  reportDocumentOpened: (requestId, error) => ipcRenderer.send("document:opened", requestId, error),
  writeDocument: (path, data, expectedModifiedAt) => ipcRenderer.invoke("document:write", path, data, expectedModifiedAt),
  createChalkLee: (directoryPath, fileName, data) => ipcRenderer.invoke("document:create-chalklee", directoryPath, fileName, data),
  createDirectory: (directoryPath, name) => ipcRenderer.invoke("workspace:create-directory", directoryPath, name),
  chooseChalkLeeImage: () => ipcRenderer.invoke("chalklee:choose-image"),
  exportChalkLeePdf: (request) => ipcRenderer.invoke("chalklee:export-pdf", request),
  exportChalkLeeDocx: (request) => ipcRenderer.invoke("chalklee:export-docx", request),
  exportChalkLeeMd: (request) => ipcRenderer.invoke("chalklee:export-md", request),
  readWhiteboard: (filePath, documentId, questionId) => ipcRenderer.invoke("whiteboard:read", filePath, documentId, questionId),
  writeWhiteboard: (filePath, data) => ipcRenderer.invoke("whiteboard:write", filePath, data),
  exportWhiteboardPng: (request) => ipcRenderer.invoke("whiteboard:export-png", request),
  exportWhiteboardPdf: (request) => ipcRenderer.invoke("whiteboard:export-pdf", request),
  saveWhiteboardBlob: (bytes, mimeType) => ipcRenderer.invoke("whiteboard:save-blob", bytes, mimeType),
  readWhiteboardBlob: (blobId) => ipcRenderer.invoke("whiteboard:read-blob", blobId),
  copyWhiteboardPng: (png) => ipcRenderer.invoke("whiteboard:copy-png", png),
  captureWindowRect: (rect) => ipcRenderer.invoke("window:capture-rect", rect),
  copyImagePng: (png) => ipcRenderer.invoke("clipboard:write-png", png),
  redrawFigure: (request) => ipcRenderer.invoke("figure:redraw", request),
  cancelFigureRedraw: (id) => ipcRenderer.invoke("figure:cancel-redraw", id),
  copyFigureInstruction: (filePath, figures, said) => ipcRenderer.invoke("figure:copy-instruction", filePath, figures, said),
  copySourceFrameInstruction: (filePath, sourcePath, handOff) => ipcRenderer.invoke("frame:copy-instruction", filePath, sourcePath, handOff),
  readFigureSteps: (filePath, documentId, imageId) => ipcRenderer.invoke("figure:steps", filePath, documentId, imageId),
  figuresWithSteps: documentId => ipcRenderer.invoke("figure:recorded", documentId),
  addFigureStep: (filePath, documentId, imageId, step) => ipcRenderer.invoke("figure:add-step", filePath, documentId, imageId, step),
  onWorkspaceChange: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, change: WorkspaceChange) => listener(change);
    ipcRenderer.on("workspace:changed", handler);
    return () => ipcRenderer.removeListener("workspace:changed", handler);
  },
  searchQuestionBank: request => ipcRenderer.invoke("question-bank:search", request),
  searchQuestionBankIfChanged: (request, version) => ipcRenderer.invoke("question-bank:search-if-changed", request, version),
  readQuestionBankOverview: () => ipcRenderer.invoke("question-bank:overview"),
  readDocumentNotes: () => ipcRenderer.invoke("question-bank:document-notes"),
  readQuestionSnapshot: (path, questionId, includeSolutionAssets, part) => ipcRenderer.invoke("question-bank:snapshot", path, questionId, includeSolutionAssets, part),
  searchKnowledge: request => ipcRenderer.invoke("question-bank:search-knowledge", request),
  readKnowledgeSnapshot: (path, knowledgeId) => ipcRenderer.invoke("question-bank:knowledge-snapshot", path, knowledgeId),
  dismissKnowledge: (path, knowledgeId) => ipcRenderer.invoke("question-bank:dismiss-knowledge", path, knowledgeId),
  editKnowledge: (path, knowledgeId, patch) => ipcRenderer.invoke("question-bank:edit-knowledge", path, knowledgeId, patch),
  undoKnowledgeChange: undoId => ipcRenderer.invoke("question-bank:undo-knowledge", undoId),
  readKnowledgeForEdit: (path, knowledgeId) => ipcRenderer.invoke("question-bank:knowledge-for-edit", path, knowledgeId),
  saveKnowledgeContent: (path, knowledgeId, key, after, pictures) => ipcRenderer.invoke("question-bank:update-knowledge-content", path, knowledgeId, key, after, pictures),
  undoKnowledgeContent: undoId => ipcRenderer.invoke("question-bank:undo-knowledge-content", undoId),
  readQuestionThumbnail: (path, questionId) => ipcRenderer.invoke("question-bank:thumbnail", path, questionId),
  readQuestionBankEntry: (path, questionId) => ipcRenderer.invoke("question-bank:entry", path, questionId),
  readQuestionBasket: () => ipcRenderer.invoke("question-basket:read"),
  writeQuestionBasket: items => ipcRenderer.invoke("question-basket:write", items),
  collectQuestion: node => ipcRenderer.invoke("question-bank:collect", node),
  countOrphanQuestions: paths => ipcRenderer.invoke("question-bank:orphans", paths),
  keepOrphanQuestions: paths => ipcRenderer.invoke("question-bank:keep-orphans", paths),
  locateQuestions: questionIds => ipcRenderer.invoke("question-bank:locate", questionIds),
  updateQuestionAttributes: (path, questionId, attrs) => ipcRenderer.invoke("question-bank:update-question", path, questionId, attrs),
  updateQuestionsAttributes: updates => ipcRenderer.invoke("question-bank:update-questions", updates),
  undoQuestionAttributes: undoId => ipcRenderer.invoke("question-bank:undo-question-edit", undoId),
  readQuestionForEdit: (path, questionId) => ipcRenderer.invoke("question-bank:read-for-edit", path, questionId),
  saveQuestionContent: (path, questionId, before, after, pictures) => ipcRenderer.invoke("question-bank:update-content", path, questionId, before, after, pictures),
  confirmQuestionAiSolutions: (path, questionId) => ipcRenderer.invoke("question-bank:confirm-ai-solutions", path, questionId),
  undoQuestionContent: undoId => ipcRenderer.invoke("question-bank:undo-content-edit", undoId),
  readRemovedQuestions: () => ipcRenderer.invoke("question-bank:removed"),
  setQuestionsRemoved: (questions, removed) => ipcRenderer.invoke("question-bank:set-removed", questions, removed),
  readQuestionTagTree: () => ipcRenderer.invoke("question-tags:read"),
  writeQuestionTagTree: tree => ipcRenderer.invoke("question-tags:write", tree),
  backfillQuestionTags: (root, course, ids) => ipcRenderer.invoke("question-tagging:backfill", root, course, ids),
  stopTagBackfill: root => ipcRenderer.invoke("question-tagging:stop", root),
  undoTagBackfill: (root, id) => ipcRenderer.invoke("question-tagging:undo", root, id),
  readQuestionTagging: () => ipcRenderer.invoke("question-tagging:read"),
  updateQuestionTagging: (change, root) => ipcRenderer.invoke("question-tagging:update", change, root),
  onQuestionTagTreeChange: listener => {
    const handler = (_event: Electron.IpcRendererEvent, tree: QuestionTagTree) => listener(tree);
    ipcRenderer.on("question-tags:changed", handler);
    return () => ipcRenderer.removeListener("question-tags:changed", handler);
  },
  onQuestionBankChange: listener => {
    const handler = (_event: Electron.IpcRendererEvent, change: QuestionBankChange) => listener(change);
    ipcRenderer.on("question-bank:changed", handler);
    return () => ipcRenderer.removeListener("question-bank:changed", handler);
  },
  assistant: {
    status: () => ipcRenderer.invoke("assistant:status"),
    list: () => ipcRenderer.invoke("assistant:list"),
    open: id => ipcRenderer.invoke("assistant:open", id),
    send: request => ipcRenderer.invoke("assistant:send", request),
    abort: id => ipcRenderer.invoke("assistant:abort", id),
    retry: id => ipcRenderer.invoke("assistant:retry", id),
    undoRun: id => ipcRenderer.invoke("assistant:undo-run", id),
    redoRun: id => ipcRenderer.invoke("assistant:redo-run", id),
    approve: (id, approvalId, allow) => ipcRenderer.invoke("assistant:approve", id, approvalId, allow),
    remove: id => ipcRenderer.invoke("assistant:delete", id),
    onEvent: listener => {
      const handler = (_event: Electron.IpcRendererEvent, event: AssistantEvent) => listener(event);
      ipcRenderer.on("assistant:event", handler);
      return () => ipcRenderer.removeListener("assistant:event", handler);
    },
    onUiRequest: listener => {
      const handler = (_event: Electron.IpcRendererEvent, request: AssistantUiRequest) => listener(request);
      ipcRenderer.on("assistant:ui-request", handler);
      // Requests made while the page was loading wait in the main process until this subscription exists.
      ipcRenderer.send("assistant:ui-ready");
      return () => ipcRenderer.removeListener("assistant:ui-request", handler);
    },
    replyUiRequest: reply => ipcRenderer.invoke("assistant:ui-reply", reply)
  },
  plugins: {
    list: () => ipcRenderer.invoke("plugins:list"),
    removedBuiltins: () => ipcRenderer.invoke("plugins:removed-builtins"),
    restoreBuiltin: id => ipcRenderer.invoke("plugins:restore-builtin", id),
    choosePackage: () => ipcRenderer.invoke("plugins:choose-package"),
    reviewFile: file => ipcRenderer.invoke("plugins:review-file", file),
    chooseFolder: () => ipcRenderer.invoke("plugins:choose-folder"),
    reviewFolder: id => ipcRenderer.invoke("plugins:review-folder", id),
    discardReview: ticket => ipcRenderer.invoke("plugins:discard-review", ticket),
    install: ticket => ipcRenderer.invoke("plugins:install", ticket),
    remove: id => ipcRenderer.invoke("plugins:remove", id),
    exportPackage: id => ipcRenderer.invoke("plugins:export", id),
    call: (id, method, params, context) => ipcRenderer.invoke("plugins:call", id, method, params, context),
    onChange: listener => {
      const handler = () => listener();
      ipcRenderer.on("plugins:changed", handler);
      return () => ipcRenderer.removeListener("plugins:changed", handler);
    }
  },
  organize: {
    records: ids => ipcRenderer.invoke("organize:records", ids),
    undo: id => ipcRenderer.invoke("organize:undo", id),
    onChange: listener => {
      const handler = (_event: Electron.IpcRendererEvent, record: OrganizeRecord) => listener(record);
      ipcRenderer.on("organize:changed", handler);
      return () => ipcRenderer.removeListener("organize:changed", handler);
    }
  }
};

contextBridge.exposeInMainWorld("chalkLee", api);
