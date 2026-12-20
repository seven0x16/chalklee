import type { ChalkLeeDesktopApi } from "../../../shared/contracts";
import { decodeBrowserWire, encodeBrowserWire } from "../../../shared/browserWire";

export function installBrowserApi() {
  if (window.chalkLee || !/^https?:$/.test(location.protocol)) return;
  const fragment = new URLSearchParams(location.hash.slice(1));
  const token = fragment.get("token") ?? sessionStorage.getItem("chalklee-local-token");
  if (token) sessionStorage.setItem("chalklee-local-token", token);
  const editorClientId = sessionStorage.getItem("chalklee-editor-client") ?? crypto.randomUUID();
  sessionStorage.setItem("chalklee-editor-client", editorClientId);
  if (fragment.has("token")) history.replaceState(null, "", location.pathname + location.search);
  const listeners = new Map<string, Set<(value: any) => void>>();
  const invoke = async (channel: string, ...args: unknown[]) => {
    if (!token) throw new Error("请使用 ChalkLee MCP 返回的编辑器链接打开文档。");
    const response = await fetch("/api/invoke", { method: "POST", keepalive: channel === "agent-editor:unregister", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ channel, args: encodeBrowserWire(args) }) });
    const reply = await response.json();
    if (!response.ok || reply.error) throw new Error(reply.error ?? "ChalkLee 连接失败。");
    return decodeBrowserWire(reply.value);
  };
  const desktopOnly = () => Promise.reject(new Error("请在 ChalkLee 桌面应用中打开设置。"));
  const on = (channel: string, listener: (value: any) => void) => {
    const entries = listeners.get(channel) ?? new Set();
    entries.add(listener); listeners.set(channel, entries);
    return () => { entries.delete(listener); };
  };
  let sequence = 0, stopped = false;
  const poll = async () => {
    let nextDelay = 750;
    try {
      const response = await fetch(`/api/events?since=${sequence}`, { headers: { Authorization: `Bearer ${token}` } });
      if (response.ok) {
        const reply = await response.json(); sequence = reply.sequence;
        if (reply.more) nextDelay = 0;
        for (const event of reply.events) for (const listener of listeners.get(event.channel) ?? []) listener(decodeBrowserWire(event.value));
      }
    } catch { /* Retry when the local application becomes available again. */ }
    if (!stopped) setTimeout(() => void poll(), nextDelay);
  };
  window.addEventListener("pagehide", () => { stopped = true; }, { once: true });
  window.chalkLee = {
    platform: navigator.platform.toLowerCase().includes("mac") ? "darwin" : "browser",
    registerAgentEditor: (id, path) => invoke("agent-editor:register", id, path, editorClientId),
    unregisterAgentEditor: id => invoke("agent-editor:unregister", id, editorClientId),
    reportAgentEditorReply: reply => invoke("agent-editor:reply", reply, editorClientId),
    onAgentEditorRequest: listener => on("agent-editor:request", listener),
    getConversionTasks: () => invoke("conversion:list"), startConversion: request => invoke("conversion:start", request),
    stopConversion: id => invoke("conversion:stop", id), conversionBatch: (batchId, action) => invoke("conversion:batch", batchId, action), resumeConversion: id => invoke("conversion:resume", id),
    proofreadConversion: id => invoke("conversion:proofread", id), skipProofread: id => invoke("conversion:skip-proofread", id),
    acknowledgeProofread: id => invoke("conversion:acknowledge-proofread", id),
    acknowledgeUnfinishedConversion: id => invoke("conversion:acknowledge-unfinished", id),
    reviewConversionFollowUp: (id, key, checked) => invoke("conversion:review-follow-up", id, key, checked),
    reopenConversionFollowUp: id => invoke("conversion:reopen-follow-up", id),
    copyConversionInstruction: (sourcePath, resume) => invoke("conversion:copy-instruction", sourcePath, resume),
    dismissConversionTasks: workspaceRoot => invoke("conversion:dismiss", workspaceRoot), unfinishedConversionDocument: id => invoke("conversion:unfinished-document", id), deleteConversion: id => invoke("conversion:delete", id), openConversionTask: (id, target) => invoke("conversion:open", id, target),
    onConversionTasks: listener => on("conversion:changed", listener), onConversionReveal: () => () => {},
    onConversionPreparation: () => () => {}, reportConversionPreparation: () => {}, conversionPreparationReady: () => {},
    fetchRemoteImage: async () => ({ ok: false, reason: "浏览器中不能转换原稿。" }),
    getConversionRules: () => invoke("conversion:rules"), saveConversionRules: rules => invoke("conversion:save-rules", rules),
    // 浏览器里没有模型通道：段落类型清单在这一步只能靠规则，别的话照实说。
    classifyBlocks: () => Promise.reject(new Error("识别段落类型要在 ChalkLee 桌面应用里用，浏览器中只能用规则。")),
    previewRuleConversion: (sourcePath, rules, joined) => invoke("conversion:rule-preview", sourcePath, rules, joined),
    endRuleConversionPreview: () => invoke("conversion:rule-preview-end"), onRuleConversionPreviewProgress: () => () => {},
    // The browser asks before leaving a page with unsaved edits by itself.
    reportUnsavedChanges: () => {}, onCloseRequest: () => () => {}, answerCloseRequest: () => {},
    getAiSettings: () => invoke("ai:settings"),
    // Settings change keys and agent access; the browser editor cannot reach them.
    listAiServices: desktopOnly, saveAiService: desktopOnly, deleteAiService: desktopOnly, revealAiKey: desktopOnly, selectAiModel: desktopOnly, selectConversionModel: desktopOnly, setConversionFallback: desktopOnly, setConversionRequirements: desktopOnly, setAiReasoning: desktopOnly,
    getSearchSettings: desktopOnly, chooseSearch: desktopOnly, saveSearchConfig: desktopOnly, deleteSearchConfig: desktopOnly, revealSearchKey: desktopOnly, testSearchConnection: desktopOnly,
    getOcrSettings: desktopOnly, chooseOcr: desktopOnly, chooseExternalOcr: desktopOnly, setExternalOcrFallback: desktopOnly, onOcrSwitched: () => () => undefined, saveOcrConfig: desktopOnly, deleteOcrConfig: desktopOnly, revealOcrKey: desktopOnly, testOcrConnection: desktopOnly,
    testAiService: desktopOnly, listAiModels: desktopOnly, getMcpSettings: desktopOnly, setMcpEnabled: desktopOnly,
    getCloseToTray: desktopOnly, setCloseToTray: desktopOnly,
    // Word is exported by the desktop app only.
    reportDocumentFonts: () => Promise.resolve(),
    getAboutInfo: desktopOnly, getAppUpdateState: desktopOnly, checkAppUpdate: desktopOnly, dismissAppUpdate: desktopOnly, openAppUpdateDownload: desktopOnly, onAppUpdateState: () => () => {},
    revealAppData: desktopOnly, revealLogs: desktopOnly, openLicense: desktopOnly, openProjectHome: desktopOnly, copyText: text => navigator.clipboard.writeText(text), readText: () => navigator.clipboard.readText(),
    listBoxStyles: () => invoke("box-styles:list"), saveBoxStyle: style => invoke("box-styles:save", style),
    renameBoxStyle: (id, name) => invoke("box-styles:rename", id, name), deleteBoxStyle: id => invoke("box-styles:delete", id),
    listLayouts: () => invoke("layouts:list"), saveLayout: layout => invoke("layouts:save", layout),
    renameLayout: (name, next) => invoke("layouts:rename", name, next), deleteLayout: name => invoke("layouts:delete", name),
    testAiConnection: () => invoke("ai:test"), importDocument: () => Promise.reject(new Error("请通过转换任务或 MCP 转换文档。")),
    cancelImport: source => invoke("ai:cancel-import", source), onImportProgress: listener => on("ai:import-progress", listener),
    readImportHistory: file => invoke("ai:import-history", file),
    listDocumentVersions: file => invoke("document-versions:list", file), copyDocumentVersion: (file, versionId) => invoke("document-versions:copy", file, versionId),
    restoreDocumentVersion: (file, versionId, expectedModifiedAt) => invoke("document-versions:restore", file, versionId, expectedModifiedAt),
    chooseWorkspaceFolder: () => Promise.reject(new Error("请在 ChalkLee 桌面应用中切换工作区。")),
    listRecentWorkspaces: async () => [], forgetRecentWorkspace: async () => [], openWorkspaceFolder: () => Promise.reject(new Error("请在 ChalkLee 桌面应用中切换工作区。")), restoreWorkspace: () => invoke("workspace:restore"), refreshWorkspace: () => invoke("workspace:refresh"),
    setAnswerLinks: (paper, answers) => invoke("workspace:set-answer-links", paper, answers),
    revealWorkspaceEntry: file => invoke("workspace:reveal-entry", file), openInDefaultApp: () => Promise.reject(new Error("请在 ChalkLee 桌面应用中打开。")), setOriginalConversionNeeded: (file, needed) => invoke("workspace:set-conversion-needed", file, needed), copyWorkspacePath: (file, relative) => invoke("workspace:copy-path", file, relative),
    listWorkspaceFavorites: () => invoke("workspace:favorites"), setWorkspaceFavorites: (paths, favorite) => invoke("workspace:set-favorites", paths, favorite),
    getWorkspaceFileClipboard: () => invoke("workspace:file-clipboard"), setWorkspaceFileClipboard: (file, operation) => invoke("workspace:set-file-clipboard", file, operation),
    clearWorkspaceFileClipboard: () => invoke("workspace:clear-file-clipboard"), pasteWorkspaceEntry: directory => invoke("workspace:paste-entry", directory),
    duplicateWorkspaceEntry: file => invoke("workspace:duplicate-entry", file), renameWorkspaceEntry: (file, name) => invoke("workspace:rename-entry", file, name),
    trashWorkspaceEntry: file => invoke("workspace:trash-entry", file), readDocument: file => invoke("document:read", file), readMarkdownImage: (file, src) => invoke("document:read-image", file, src), htmlPageUrl: file => invoke("document:html-page-url", file).then(url => String(url).replace(/^chalklee-page:\/\//, `${location.origin}/pages/`)),
    transferWorkspaceEntry: (file, directory, operation, withOriginals) => invoke("workspace:transfer-entry", file, directory, operation, withOriginals),
    importWorkspaceEntries: () => Promise.reject(new Error("请在 ChalkLee 桌面应用中导入文件。")), pathForFile: () => "",
    mergeWorkspaceEntries: () => Promise.reject(new Error("请在 ChalkLee 桌面应用中合并文件。")),
    splitWorkspaceEntry: () => Promise.reject(new Error("请在 ChalkLee 桌面应用中拆分文件。")),
    openDocumentInApp: request => invoke("document:open-in-app", request),
    activateDocumentWorkspace: () => Promise.reject(new Error("请在 ChalkLee 桌面应用中打开文件。")),
    onDocumentOpenRequest: () => () => {}, reportDocumentOpened: () => {},
    writeDocument: (file, data, expected) => invoke("document:write", file, data, expected), createChalkLee: (directory, name, data) => invoke("document:create-chalklee", directory, name, data),
    createDirectory: (directory, name) => invoke("workspace:create-directory", directory, name), chooseChalkLeeImage: () => invoke("chalklee:choose-image"),
    exportChalkLeePdf: request => invoke("chalklee:export-pdf", request), exportChalkLeeDocx: request => invoke("chalklee:export-docx", request),
    exportChalkLeeMd: request => invoke("chalklee:export-md", request),
    readWhiteboard: (filePath, documentId, questionId) => invoke("whiteboard:read", filePath, documentId, questionId),
    writeWhiteboard: (filePath, data) => invoke("whiteboard:write", filePath, data),
    exportWhiteboardPng: request => invoke("whiteboard:export-png", request),
    exportWhiteboardPdf: request => invoke("whiteboard:export-pdf", request),
    saveWhiteboardBlob: (bytes, mimeType) => invoke("whiteboard:save-blob", bytes, mimeType),
    readWhiteboardBlob: blobId => invoke("whiteboard:read-blob", blobId),
    copyWhiteboardPng: png => invoke("whiteboard:copy-png", png),
    copyImagePng: png => invoke("clipboard:write-png", png),
    onWorkspaceChange: listener => on("workspace:changed", listener),
    searchQuestionBank: request => invoke("question-bank:search", request), readQuestionBankOverview: () => invoke("question-bank:overview"), readDocumentNotes: () => invoke("question-bank:document-notes"), readQuestionSnapshot: (file, questionId, includeSolutionAssets, part) => invoke("question-bank:snapshot", file, questionId, includeSolutionAssets, part), searchKnowledge: request => invoke("question-bank:search-knowledge", request), readKnowledgeSnapshot: (file, knowledgeId) => invoke("question-bank:knowledge-snapshot", file, knowledgeId), dismissKnowledge: (file, knowledgeId) => invoke("question-bank:dismiss-knowledge", file, knowledgeId), editKnowledge: (file, knowledgeId, patch) => invoke("question-bank:edit-knowledge", file, knowledgeId, patch), undoKnowledgeChange: undoId => invoke("question-bank:undo-knowledge", undoId), readKnowledgeForEdit: (file, knowledgeId) => invoke("question-bank:knowledge-for-edit", file, knowledgeId), saveKnowledgeContent: (file, knowledgeId, key, after, pictures) => invoke("question-bank:update-knowledge-content", file, knowledgeId, key, after, pictures), undoKnowledgeContent: undoId => invoke("question-bank:undo-knowledge-content", undoId), readQuestionThumbnail: (file, questionId) => invoke("question-bank:thumbnail", file, questionId), readQuestionBankEntry: (file, questionId) => invoke("question-bank:entry", file, questionId),
    readQuestionBasket: () => invoke("question-basket:read"), writeQuestionBasket: items => invoke("question-basket:write", items),
    collectQuestion: node => invoke("question-bank:collect", node),
    countOrphanQuestions: paths => invoke("question-bank:orphans", paths),
    keepOrphanQuestions: paths => invoke("question-bank:keep-orphans", paths),
    locateQuestions: questionIds => invoke("question-bank:locate", questionIds),
    updateQuestionAttributes: (file, questionId, attrs) => invoke("question-bank:update-question", file, questionId, attrs),
    updateQuestionsAttributes: updates => invoke("question-bank:update-questions", updates),
    undoQuestionAttributes: undoId => invoke("question-bank:undo-question-edit", undoId),
    readQuestionForEdit: (file, questionId) => invoke("question-bank:read-for-edit", file, questionId),
    saveQuestionContent: (file, questionId, before, after, pictures) => invoke("question-bank:update-content", file, questionId, before, after, pictures),
    confirmQuestionAiSolutions: (file, questionId) => invoke("question-bank:confirm-ai-solutions", file, questionId),
    undoQuestionContent: undoId => invoke("question-bank:undo-content-edit", undoId),
    readRemovedQuestions: () => invoke("question-bank:removed"), setQuestionsRemoved: (questions, removed) => invoke("question-bank:set-removed", questions, removed),
    readQuestionTagTree: () => invoke("question-tags:read"), writeQuestionTagTree: tree => invoke("question-tags:write", tree),
    onQuestionBankChange: listener => on("question-bank:changed", listener)
  } satisfies ChalkLeeDesktopApi;
  if (token) void poll();
}
