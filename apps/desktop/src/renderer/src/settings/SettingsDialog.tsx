import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Info, Monitor, MonitorSmartphone, Plug, Search, Settings, Sparkles, X } from "lucide-react";
import { aiProviderGroup, aiServiceDisplayName, type AiProviderId, type AiServicesView } from "../../../shared/settings/aiProviders";
import { hasUnseenAppUpdate, type AboutInfo, type AppUpdateState, type McpSettingsView, type RemoteAccessView } from "../../../shared/settings/app";
import { highlightText } from "../ui/highlightText";
import { useTextInputContextMenu } from "../ui/TextInputContextMenu";
import { AiModelSettings, type AiRoute, type LeaveGuard } from "./AiModelSettings";
import { RemoteAiSettings } from "./RemoteAiSettings";
import { McpSettings } from "./McpSettings";
import { RemoteAccessSettings } from "./RemoteAccessSettings";
import { AboutSettings } from "./AboutSettings";
import { GeneralSettings, closeToTrayOffered, type AppearanceControls } from "./GeneralSettings";
import { SettingsPageHeader, settingsErrorMessage } from "./settingsControls";
import {
  SETTINGS_PAGES, SETTINGS_SEARCH_ITEMS, searchSettings, serviceSearchItems, settingsPageLabel,
  type McpClientTab, type SettingsPage, type SettingsSearchItem
} from "./settingsSearch";

const PAGE_ICONS: Record<SettingsPage, ReactNode> = {
  general: <Settings size={17} aria-hidden="true" />,
  ai: <Sparkles size={17} aria-hidden="true" />,
  mcp: <Plug size={17} aria-hidden="true" />,
  remote: <MonitorSmartphone size={17} aria-hidden="true" />,
  about: <Info size={17} aria-hidden="true" />
};
/**
 * Pages a browser can change: on another device only how the page looks; on a server without a window (`--headless`)
 * also its models and devices, which have no other place there.
 */
function browserPages(): readonly SettingsPage[] | null {
  const browser = window.chalkLee.browser;
  if (!browser) return null;
  if (browser.externalAi) return browser.server ? ["general", "ai", "mcp", "remote"] : ["general", "mcp"];
  return browser.server ? ["general", "ai", "remote"] : ["general"];
}
/** Rows that hold a service's own form fall back to the list when no service exists yet. */
const FALLBACK_ANCHOR: Record<SettingsPage, string> = { general: "general-language", ai: "ai-services", mcp: "mcp-enabled", remote: "remote-enabled", about: "about-version" };
/** Of the 外部 AI 连接 page, what is kept with the workspace and so is set up on a server without a window from here. */
const EXTERNAL_CONVERSION_ANCHORS = new Set(["mcp-ocr", "mcp-ocr-fallback", "mcp-conversion-knowledge", "mcp-conversion-requirements", "mcp-redraw-requirements"]);

export function SettingsDialog({ workspaceRoot = null, initialPage = "general", initialAiSection, conversionGuide = false, logoSrc, appearance, updateState, onUpdateState, onReady, conversionHandOff, tips, onClose }: {
  workspaceRoot?: string | null;
  initialPage?: SettingsPage; initialAiSection?: "search" | "ocr"; conversionGuide?: boolean; logoSrc: string;
  /** Opened to get something going: called, instead of staying open, once a saved model can convert. */
  onReady?(displayName?: string): void;
  /** Opened to convert: copies the instruction for an AI app outside ChalkLee to convert the same originals instead. */
  conversionHandOff?(): Promise<void>;
  /** The same appearance the top bar's theme menu changes. */
  appearance: AppearanceControls;
  updateState?: AppUpdateState | null;
  onUpdateState?(state: AppUpdateState): void;
  /** Shows the first-run tips again from the first, absent where there are none (a document's own window). */
  /** The first-run tips' row in 关于. */
  tips?: { label: "开始" | "继续" | "重新开始"; onStart(): void };
  onClose(): void;
}) {
  const offered = useMemo(browserPages, []);
  // A server has no window to come back to: pages it lacks are left out instead of pointing there.
  const server = Boolean(window.chalkLee.browser?.server);
  const externalAi = window.chalkLee.browser?.externalAi;
  const pages = server && offered ? SETTINGS_PAGES.filter(item => offered.includes(item.id)) : SETTINGS_PAGES;
  const [page, setPage] = useState<SettingsPage>(server && offered && !offered.includes(initialPage) ? "general" : initialPage);
  const [query, setQuery] = useState("");
  const [aiRoute, setAiRoute] = useState<AiRoute>({ view: "list" });
  const [mcpClient, setMcpClient] = useState<McpClientTab | null>(null);
  const lastMcpClient = useRef<McpClientTab>("workbuddy");
  const [services, setServices] = useState<AiServicesView | null>(null);
  const [mcp, setMcp] = useState<McpSettingsView | null>(null);
  const [remote, setRemote] = useState<RemoteAccessView | null>(null);
  const [about, setAbout] = useState<AboutInfo | null>(null);
  const [localUpdate, setLocalUpdate] = useState<AppUpdateState | null>(updateState ?? null);
  const [errors, setErrors] = useState<Partial<Record<SettingsPage, string>>>({});
  // Conversations that need search, and long scans converted without OCR, lead to the row where its service is chosen.
  const [focus, setFocus] = useState<{ anchor: string; fallback: string; nonce: number } | null>(initialAiSection
    ? { anchor: initialAiSection === "search" ? "ai-search" : "ai-conversion-ocr", fallback: FALLBACK_ANCHOR.ai, nonce: 0 } : null);
  // Asked in the middle of the window, wherever the person tried to leave from.
  const [leave, setLeave] = useState<{ action: () => void; label: string; saving: boolean } | null>(null);
  const leaveRef = useRef<HTMLDivElement>(null);
  const leaveGuard = useRef<LeaveGuard | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const inputMenu = useTextInputContextMenu();

  const effectiveUpdate = updateState !== undefined ? updateState : localUpdate;
  const applyUpdate = (next: AppUpdateState) => {
    setLocalUpdate(next);
    onUpdateState?.(next);
  };

  useEffect(() => {
    let current = true;
    const fail = (key: SettingsPage) => (error: unknown) => { if (current) setErrors(value => ({ ...value, [key]: settingsErrorMessage(error) })); };
    window.chalkLee.listAiServices("settings").then(value => { if (current) setServices(value); }).catch(fail("ai"));
    window.chalkLee.getAboutInfo().then(value => { if (current) setAbout(value); }).catch(fail("about"));
    if (updateState === undefined && window.chalkLee.getAppUpdateState) {
      window.chalkLee.getAppUpdateState().then(value => { if (current) setLocalUpdate(value); }).catch(() => undefined);
    }
    const unsubscribeUpdate = updateState === undefined ? window.chalkLee.onAppUpdateState?.(value => { if (current) setLocalUpdate(value); }) : undefined;
    return () => { current = false; unsubscribeUpdate?.(); };
  }, [updateState === undefined]);
  // Running agent conversions change while the window is open; read MCP state whenever its page is shown.
  useEffect(() => {
    if (page !== "mcp" || externalAi) return;
    let current = true;
    const read = () => void window.chalkLee.getMcpSettings().then(value => { if (current) setMcp(value); })
      .catch(error => { if (current) setErrors(value => ({ ...value, mcp: settingsErrorMessage(error) })); });
    read();
    // A window on another computer's workspace can take the external AI apps over, or lose them, while this page is open.
    const unsubscribe = window.chalkLee.onMcpSettingsChanged?.(read);
    return () => { current = false; unsubscribe?.(); };
  }, [page, externalAi]);
  // A device pairing elsewhere, or a new pairing code, shows while the page is open.
  useEffect(() => {
    if (page !== "remote") return;
    let current = true;
    window.chalkLee.getRemoteAccess().then(value => { if (current) setRemote(value); })
      .catch(error => { if (current) setErrors(value => ({ ...value, remote: settingsErrorMessage(error) })); });
    const unsubscribe = window.chalkLee.onRemoteAccessChanged(value => { if (current) setRemote(value); });
    return () => { current = false; unsubscribe(); };
  }, [page]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    searchRef.current?.focus({ preventScroll: true });
    return () => { if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);

  useEffect(() => {
    if (!focus) return;
    let frame = 0, attempts = 0;
    const find = () => {
      const root = contentRef.current;
      const element = root?.querySelector<HTMLElement>(`[data-setting-id="${focus.anchor}"]`)
        ?? (attempts > 20 ? root?.querySelector<HTMLElement>(`[data-setting-id="${focus.fallback}"]`) : null);
      if (!element) { if (++attempts < 60) frame = requestAnimationFrame(find); return; }
      // A row inside a folded group (高级) is shown by opening the group.
      const folded = element.closest("details");
      if (folded && !folded.open) folded.open = true;
      element.scrollIntoView({ block: "center" });
      element.classList.remove("settings-flash");
      void element.offsetWidth;
      element.classList.add("settings-flash");
      element.querySelector<HTMLElement>("input, textarea, [role='switch']")?.focus({ preventScroll: true });
    };
    frame = requestAnimationFrame(find);
    return () => cancelAnimationFrame(frame);
  }, [focus]);

  /** Leaving a form with unsaved edits asks whether to save first. */
  const guarded = (action: () => void) => {
    const form = leaveGuard.current;
    if (form?.dirty()) setLeave({ action, label: form.label(), saving: false });
    else action();
  };
  const resolveLeave = async (choice: "save" | "discard" | "cancel") => {
    if (!leave || leave.saving) return;
    if (choice === "cancel") { setLeave(null); return; }
    if (choice === "save") {
      setLeave({ ...leave, saving: true });
      const saved = await leaveGuard.current?.save() ?? true;
      setLeave(null);
      if (saved) leave.action();
      return;
    }
    setLeave(null);
    leave.action();
  };
  const close = () => guarded(onClose);
  const scrollTop = () => contentRef.current?.scrollTo({ top: 0 });
  const go = (next: SettingsPage) => guarded(() => {
    setQuery(""); setPage(next);
    if (next === "ai") setAiRoute({ view: "list" });
    if (next === "mcp") setMcpClient(null);
    scrollTop();
  });
  // Asked for from another window while this one is already open.
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => window.chalkLee.onOpenMcpSettings?.(() => goRef.current("mcp")), []);
  const route = (next: AiRoute) => guarded(() => { setAiRoute(next); scrollTop(); });
  const openMcpClient = (next: McpClientTab | null) => guarded(() => {
    if (next) lastMcpClient.current = next;
    setMcpClient(next);
    scrollTop();
  });
  const openResult = (item: SettingsSearchItem) => guarded(() => {
    const { target } = item;
    setQuery(""); setPage(target.page);
    if (target.page === "ai" && target.aiSection) setAiRoute({ view: target.aiSection, configId: "current" });
    else if (target.page === "ai") {
      const matchesProvider = (provider: AiProviderId) => !target.provider || provider === target.provider || aiProviderGroup(provider) === target.provider;
      const current = services?.services.find(service => service.id === services.current?.serviceId && matchesProvider(service.provider))
        ?? services?.services.find(service => matchesProvider(service.provider));
      const serviceId = target.service === "current" ? current?.id : target.service;
      setAiRoute(target.service === "new" || (target.provider && !serviceId) ? { view: "new", provider: target.provider }
        : serviceId && services?.services.some(service => service.id === serviceId) ? { view: "edit", serviceId } : { view: "list" });
    }
    if (target.page === "mcp") {
      const nextClient = target.mcpTab ?? (target.anchor === "mcp-usage" ? lastMcpClient.current : null);
      if (nextClient) lastMcpClient.current = nextClient;
      setMcpClient(nextClient);
    }
    setFocus({ anchor: target.anchor, fallback: FALLBACK_ANCHOR[target.page], nonce: Date.now() });
  });

  const searchItems = useMemo<SettingsSearchItem[]>(() => [
    ...externalAi ? [
      { id: "mcp-local", title: "外部 AI 使用的工作区", description: "让本机的外部 AI 应用改用这个远程工作区", keywords: ["本地", "本机", "远程", "切换", "WorkBuddy", "Codex"], target: { page: "mcp" as const, anchor: "mcp-enabled" } },
      { id: "mcp-add", title: "添加外部 AI 应用", description: "在本机主窗口中添加", keywords: ["连接", "接入", "mcp", "WorkBuddy", "Codex", "豆包工作", "千问办公", "Antigravity"], target: { page: "mcp" as const, anchor: "mcp-clients" } }
    ] : [],
    ...SETTINGS_SEARCH_ITEMS.filter(item => {
      if (externalAi && (item.target.page === "mcp" ? !server || !EXTERNAL_CONVERSION_ANCHORS.has(item.target.anchor) : !server && item.target.page === "ai")) return false;
      if (server && offered && !offered.includes(item.target.page)) return false;
      if (item.id === "remote-workspaces") return !window.chalkLee.browser;
      if (item.id === "general-close-to-tray") return closeToTrayOffered();
      if (item.id === "ai-conversion-knowledge" || item.id === "ai-usage-limit") return !!services?.services.length;
      return true;
    }).map(item => server && item.id === "ai-key" ? { ...item, description: "在服务商控制台创建，加密保存在远程电脑上" } : item),
    ...serviceSearchItems(externalAi && !server ? [] : services?.services ?? [])
  ], [services, externalAi, server, offered]);
  const trimmed = query.trim();
  const results = useMemo(() => searchSettings(trimmed, searchItems), [trimmed, searchItems]);
  const words = trimmed.split(/\s+/).filter(Boolean);

  let content: ReactNode;
  if (trimmed) content = <>
    <SettingsPageHeader title={`“${trimmed}”的搜索结果`} />
    {results.length ? <div className="settings-card settings-results">
      {results.map(item => <button key={item.id} type="button" className="settings-result" onClick={() => openResult(item)}>
        <span className="settings-result-text">
          <strong>{highlightText(item.title, words)}</strong>
          <small><span>{highlightText(item.description, words)}</span><span className="settings-result-category">{settingsPageLabel(item.target.page)}</span></small>
        </span>
        <ArrowRight size={15} className="settings-result-arrow" aria-hidden="true" />
      </button>)}
    </div> : <p className="settings-no-results">没有找到相关设置。可以试试“Key”“代理”“Codex”等关键词。</p>}
  </>;
  else if (externalAi && page === "mcp") content = <RemoteAiSettings key={workspaceRoot} root={workspaceRoot} server={server}
    services={services} onServices={setServices} leaveGuard={leaveGuard} />;
  else if (offered && !offered.includes(page)) content = <>
    <SettingsPageHeader title={settingsPageLabel(page)} />
    <p className="settings-loading"><Monitor size={15} aria-hidden="true" />{page === "ai" && window.chalkLee.browser?.remote
      ? "ChalkLee AI 使用远程电脑上的模型和服务，请在那台电脑上修改设置。" : "请在这台电脑的 ChalkLee 中修改这项设置。"}</p>
  </>;
  else if (page === "ai") content = <AiModelSettings workspaceRoot={workspaceRoot} services={services} loadError={errors.ai} route={aiRoute} conversionGuide={conversionGuide} onReady={onReady} onExternalApps={server && !externalAi ? undefined : () => go("mcp")} conversionHandOff={conversionHandOff} onRoute={route} onServices={setServices}
    onSaved={(view, savedId) => {
      setServices(view);
      if (onReady && view.conversion) {
        const saved = view.services.find(item => item.id === savedId);
        onReady(saved ? aiServiceDisplayName(saved.provider, saved.name) : undefined);
        return;
      }
      setAiRoute({ view: "list" }); setFocus({ anchor: `service-${savedId}`, fallback: "ai-services", nonce: Date.now() });
    }}
    leaveGuard={leaveGuard} />;
  else if (page === "general") content = <GeneralSettings appearance={appearance} />;
  else if (page === "mcp") content = <McpSettings settings={mcp} loadError={errors.mcp} client={mcpClient} onClient={openMcpClient} onSettings={setMcp}
    workspaceRoot={workspaceRoot} services={services} onServices={setServices} leaveGuard={leaveGuard} />;
  else if (page === "remote") content = <RemoteAccessSettings view={remote} loadError={errors.remote} onView={setRemote} />;
  else content = <AboutSettings info={about} loadError={errors.about} logoSrc={logoSrc} update={effectiveUpdate} onUpdate={applyUpdate} onLater={close} tips={tips} />;

  return <div className="chalklee-dialog-backdrop settings-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
    <div ref={dialogRef} className="settings-dialog" role="dialog" aria-modal="true" aria-label="设置"
      onContextMenu={inputMenu.onContextMenu}
      onKeyDown={event => {
      if (inputMenu.onKeyDown(event)) return;
      // App shortcuts (⇧⌘F, ⌘N…) must not act on the workspace behind the dialog; text editing keys keep their defaults.
      if (event.metaKey || event.ctrlKey) event.stopPropagation();
      if (event.key === "Escape" && !event.nativeEvent.isComposing && !composing.current) {
        event.preventDefault(); event.stopPropagation();
        if (leave) void resolveLeave("cancel");
        else if (query) { setQuery(""); searchRef.current?.focus(); }
        else close();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
        event.preventDefault(); searchRef.current?.focus(); searchRef.current?.select();
        return;
      }
      if (event.key === "Tab") {
        const items = Array.from((leave ? leaveRef.current : dialogRef.current)?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), a[href], [tabindex='0']") ?? [])
          .filter(item => item.offsetParent !== null || item === document.activeElement);
        const target = event.shiftKey && document.activeElement === items[0] ? items.at(-1) : !event.shiftKey && document.activeElement === items.at(-1) ? items[0] : null;
        if (target) { event.preventDefault(); target.focus(); }
      }
    }}>
      <aside className="settings-sidebar">
        <div className="settings-sidebar-heading">
          <Settings size={18} aria-hidden="true" />
          <strong>设置</strong>
        </div>
        <label className="settings-search">
          <Search size={14} aria-hidden="true" />
          <input ref={searchRef} type="search" value={query} placeholder="搜索设置" aria-label="搜索设置" spellCheck={false}
            onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}
            onChange={event => setQuery(event.target.value)} />
          {query ? <button type="button" className="settings-search-clear" aria-label="清除搜索" onClick={() => { setQuery(""); searchRef.current?.focus(); }}><X size={12} /></button> : null}
        </label>
        <nav className="settings-nav" aria-label="设置分类">
          {pages.map(item => <button key={item.id} type="button" className={!trimmed && page === item.id ? "active" : ""}
            aria-current={!trimmed && page === item.id ? "page" : undefined} onClick={() => go(item.id)}>
            {PAGE_ICONS[item.id]}<span>{item.label}</span>
            {item.id === "about" && hasUnseenAppUpdate(effectiveUpdate) ? <span className="settings-nav-dot" aria-hidden="true" /> : null}
          </button>)}
        </nav>
      </aside>
      <section className="settings-main">
        <header className="settings-titlebar">
          <button type="button" className="settings-close" aria-label="关闭设置" title="关闭（Esc）" onClick={close}><X size={16} /></button>
        </header>
        <div ref={contentRef} className="settings-content">{content}</div>
      </section>
      {inputMenu.menu}
      {leave ? <div className="settings-leave-layer" onMouseDown={event => { if (event.target === event.currentTarget) void resolveLeave("cancel"); }}>
        <div ref={leaveRef} className="settings-leave-dialog" role="alertdialog" aria-modal="true" aria-labelledby="settings-leave-title" aria-describedby="settings-leave-text">
          <strong id="settings-leave-title">是否保存对“{leave.label}”的修改？</strong>
          <p id="settings-leave-text">不保存的话，这次的修改会丢失。</p>
          <div>
            <button type="button" className="settings-secondary" disabled={leave.saving} onClick={() => void resolveLeave("discard")}>不保存</button>
            <span />
            <button type="button" className="settings-secondary" disabled={leave.saving} onClick={() => void resolveLeave("cancel")}>取消</button>
            <button type="button" className="settings-primary" autoFocus disabled={leave.saving} onClick={() => void resolveLeave("save")}>{leave.saving ? "正在保存…" : "保存"}</button>
          </div>
        </div>
      </div> : null}
    </div>
  </div>;
}
