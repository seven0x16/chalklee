import { act } from "react";
import type { Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiCliInstallation, AiServiceDraft, AiServicesView } from "../../../shared/settings/aiProviders";
import type { TaggingChange, TaggingPreferences } from "../../../shared/questionBank/taggingScope";
import type { AppUpdateState } from "../../../shared/settings/app";
import { activeChoice } from "../../../shared/settings/addedServices";
import { DEFAULT_FETCH_BASE_URL, DEFAULT_SEARCH_BASE_URL, SEARCH_SERVICE_LABELS, searchProviderEndpoints, type SearchConfigDraft, type SearchConfigView, type SearchSettingsView } from "../../../shared/settings/webSearch";
import type { OcrConfigDraft, OcrConfigView, OcrSettingsView } from "../../../shared/settings/ocr";

// React decides how to detect typing when react-dom loads, so the DOM must exist first.
const { window, document } = parseHTML('<html><body></body></html>');
Object.assign(document, { oninput: null });
vi.stubGlobal("window", window); vi.stubGlobal("document", document);
const { createRoot } = await import("react-dom/client");
const { SettingsDialog } = await import("./SettingsDialog");

let root: Root;
let container: HTMLElement;
const services: AiServicesView = {
  current: { serviceId: "s1", model: "deepseek-v4-flash" }, conversion: { serviceId: "s1", model: "deepseek-v4-flash" }, conversionFallback: false, conversionRequirements: "", reasoning: "default", reasoningLevels: ["default"],
  services: [{ id: "s1", provider: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", api: "openai-completions", models: ["deepseek-v4-flash", "deepseek-v4-pro"], proxy: "direct", hasApiKey: true }]
};
/**
 * Keeps OCR and search choices and added configurations the way the main process does, so rows and forms read back what they saved:
 * with a DeepSeek model configuration, DeepSeek OCR and search were added with it and chosen.
 */
function addedServices(deepSeek: boolean) {
  const ocr = {
    choice: deepSeek ? "ocr-deepseek" as string | undefined : undefined,
    external: undefined as string | undefined,
    externalFallback: false,
    configs: deepSeek ? [{ id: "ocr-deepseek", name: "DeepSeek OCR", provider: "deepseek" as const, hasApiKey: true, hasSecretKey: false }] : [] as OcrConfigView[]
  };
  const search = {
    choice: deepSeek ? "search-deepseek" as string | undefined : undefined,
    configs: deepSeek ? [{ id: "search-deepseek", name: "DeepSeek 搜索", provider: "deepseek" as const, hasApiKey: true, searchBaseUrl: DEFAULT_SEARCH_BASE_URL, fetchBaseUrl: DEFAULT_FETCH_BASE_URL }] : [] as SearchConfigView[]
  };
  const ocrView = (): OcrSettingsView => {
    const choice = activeChoice(ocr.choice, { none: "conversion", ids: ocr.configs.map(item => item.id) });
    const external = ocr.external === "conversion" || ocr.configs.some(item => item.id === ocr.external) ? ocr.external! : choice !== "conversion" ? choice : ocr.configs[0]?.id ?? "conversion";
    return { choice, configs: ocr.configs, external, externalFallback: ocr.externalFallback };
  };
  const searchView = (): SearchSettingsView => ({ choice: activeChoice(search.choice, { none: "off", ids: ["chat-model", ...search.configs.map(item => item.id)] }), configs: search.configs });
  return {
    getOcrSettings: vi.fn(async () => ocrView()),
    chooseOcr: vi.fn(async (choice: string) => { ocr.choice = choice; return ocrView(); }),
    chooseExternalOcr: vi.fn(async (choice: string) => { ocr.external = choice; return ocrView(); }),
    setExternalOcrFallback: vi.fn(async (enabled: boolean) => { ocr.externalFallback = enabled; return ocrView(); }),
    saveOcrConfig: vi.fn(async ({ id, name = "", provider = "baidu-paddleocr-vl", external }: OcrConfigDraft) => {
      const config = { id: id ?? `ocr-${ocr.configs.length + 1}`, name: name || "百度智能云 PaddleOCR-VL", provider, hasApiKey: true, hasSecretKey: provider !== "deepseek" };
      if (id) ocr.configs = ocr.configs.map(item => item.id === id ? config : item);
      else if (external) { ocr.configs = [...ocr.configs, config]; ocr.external = config.id; }
      else { ocr.configs = [...ocr.configs, config]; ocr.choice = config.id; }
      return ocrView();
    }),
    deleteOcrConfig: vi.fn(async (id: string) => {
      ocr.configs = ocr.configs.filter(item => item.id !== id);
      if (ocr.choice === id) ocr.choice = undefined;
      return ocrView();
    }),
    revealOcrKey: vi.fn(async () => "ocr-saved"),
    testOcrConnection: vi.fn(async (_draft: OcrConfigDraft) => ({ latencyMs: 800 })),
    getSearchSettings: vi.fn(async () => searchView()),
    chooseSearch: vi.fn(async (choice: string) => { search.choice = choice; return searchView(); }),
    saveSearchConfig: vi.fn(async ({ id, name = "", provider = "deepseek", searchBaseUrl, fetchBaseUrl }: SearchConfigDraft) => {
      const defaults = searchProviderEndpoints(provider);
      const config = { id: id ?? `search-${search.configs.length + 1}`, name: name || SEARCH_SERVICE_LABELS[provider], provider, hasApiKey: true,
        searchBaseUrl: searchBaseUrl ?? defaults.searchBaseUrl, fetchBaseUrl: fetchBaseUrl ?? defaults.fetchBaseUrl };
      if (id) search.configs = search.configs.map(item => item.id === id ? config : item);
      else { search.configs = [...search.configs, config]; search.choice = config.id; }
      return searchView();
    }),
    deleteSearchConfig: vi.fn(async (id: string) => {
      search.configs = search.configs.filter(item => item.id !== id);
      if (search.choice === id) search.choice = undefined;
      return searchView();
    }),
    revealSearchKey: vi.fn(async (_id: string) => "sk-search-saved"),
    testSearchConnection: vi.fn(async (_draft: SearchConfigDraft) => ({ results: 1, latencyMs: 350 }))
  };
}
const api = (deepSeek = false) => ({
  listAiServices: vi.fn(async () => services),
  getAboutInfo: vi.fn(async () => ({ name: "ChalkLee", version: "0.1.0", electron: "44", chrome: "152", node: "24", os: "macOS 27", arch: "arm64", dataDirectory: "/data" })),
  getAppUpdateState: vi.fn(async (): Promise<AppUpdateState> => ({ currentVersion: "0.1.0", status: "idle" })),
  checkAppUpdate: vi.fn(async (): Promise<AppUpdateState> => ({ currentVersion: "0.1.0", status: "up-to-date" })),
  dismissAppUpdate: vi.fn(async (version: string): Promise<AppUpdateState> => ({ currentVersion: "0.1.0", status: "available", dismissedVersion: version })),
  openAppUpdateDownload: vi.fn(async () => undefined),
  openProjectHome: vi.fn(async () => undefined),
  onAppUpdateState: vi.fn(() => () => undefined),
  getMcpSettings: vi.fn(async () => ({ enabled: true, running: true, url: "http://127.0.0.1:5274/mcp", launch: { command: "/app", args: ["/bridge.js"], env: { ELECTRON_RUN_AS_NODE: "1" } }, activeAgentConversions: 0, platform: "darwin" })),
  getCloseToTray: vi.fn(async () => true),
  setCloseToTray: vi.fn(async (enabled: boolean) => enabled),
  saveAiService: vi.fn(async (_draft: AiServiceDraft) => ({ ...services, savedId: "s1" })),
  deleteAiService: vi.fn(async (_id: string) => services),
  selectAiModel: vi.fn(async (serviceId: string, model: string) => ({ ...services, current: { serviceId, model } })),
  selectConversionModel: vi.fn(async (serviceId: string, model: string) => ({ ...services, conversion: { serviceId, model } })),
  readQuestionTagging: vi.fn(async (): Promise<TaggingPreferences> => ({ onlyExisting: false, presets: [] })),
  updateQuestionTagging: vi.fn(async (change: TaggingChange, _root: string): Promise<TaggingPreferences> => ({ onlyExisting: false, presets: [], ...change })),
  setConversionRequirements: vi.fn(async (text: string) => ({ ...services, conversionRequirements: text.trim() })),
  listAiModels: vi.fn(async () => [] as string[]),
  detectAiClis: vi.fn(async (): Promise<AiCliInstallation[]> => []),
  revealAiKey: vi.fn(async () => "sk-saved-123"),
  readText: vi.fn(async () => ""),
  ...addedServices(deepSeek)
});

// AppSelect menus open in the top layer.
window.HTMLElement.prototype.showPopover = function () { this.setAttribute("data-popover-open", ""); };
window.HTMLElement.prototype.hidePopover = function () { this.removeAttribute("data-popover-open"); };
const matches = window.HTMLElement.prototype.matches;
window.HTMLElement.prototype.matches = function (selector: string) { return selector === ":popover-open" ? this.hasAttribute("data-popover-open") : matches.call(this, selector); };

beforeEach(() => {
  vi.stubGlobal("window", window); vi.stubGlobal("document", document); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("Node", window.Node); vi.stubGlobal("CustomEvent", window.CustomEvent);
  Object.assign(window, { innerWidth: 1440, innerHeight: 900 });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  window.HTMLElement.prototype.scrollTo = vi.fn();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
const click = (element: Element) => act(async () => { element.dispatchEvent(new window.Event("click", { bubbles: true })); });
const button = (text: string) => Array.from(container.querySelectorAll("button")).find(item => item.textContent?.trim() === text)!;
const trigger = (id: string) => container.querySelector<HTMLButtonElement>(`[data-setting-id="${id}"] .app-select-trigger`)!;
const menuOptions = () => Array.from(container.querySelectorAll(".app-select-menu .app-select-option"));
/** Opens a row's dropdown and lists its options. */
async function menu(id: string) { await click(trigger(id)); return menuOptions().map(item => item.textContent); }
const pick = (label: string) => click(menuOptions().find(item => item.textContent === label)!);
/** Picks an option under one of the menu's headings, where the same name can appear twice. */
const pickIn = (group: string, label: string) => click(Array.from(container.querySelectorAll(`.app-select-menu [role="group"][aria-label="${group}"] .app-select-option`)).find(item => item.textContent === label)!);
/** The list's "添加" asks for the type first, then opens that type's form. */
async function addFromMenu(type = "AI 大模型") { await menu("ai-add"); await pick(type); await flush(); }
async function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, value);
  await act(async () => { input.dispatchEvent(new window.Event("input", { bubbles: true })); });
}
const appearance = () => ({ mode: "light" as const, color: "blue" as const, appearance: "light" as const, onMode: vi.fn(), onColor: vi.fn() });
async function mount(chalkLee = api(), onClose = vi.fn(), initialTarget: "general" | "ai" | "search" = "ai", theme = appearance(), conversionGuide = false, onReady?: () => void) {
  Object.assign(window, { chalkLee });
  act(() => root.render(<SettingsDialog workspaceRoot="/math" initialPage={initialTarget === "search" ? "ai" : initialTarget} initialAiSection={initialTarget === "search" ? "search" : undefined} conversionGuide={conversionGuide} logoSrc="logo.svg" appearance={theme} onReady={onReady} onClose={onClose} />));
  await flush();
  return { chalkLee, onClose, theme };
}

describe("settings window", () => {
  it("opens external app guides as subpages and copies the matching local connection configuration", async () => {
    const { chalkLee } = await mount();
    const writeText = vi.fn(async (_text: string) => {});
    Object.assign(chalkLee, { copyText: writeText });
    await click(button("外部 AI 连接"));
    await flush();
    expect(Array.from(container.querySelectorAll(".settings-client-row strong")).map(item => item.textContent)).toEqual(["WorkBuddy", "豆包工作", "千问办公", "Codex", "Antigravity", "其他 AI 应用"]);
    await click(container.querySelector('[data-setting-id="mcp-doubao-work"]')!);
    expect(container.querySelector("h1")?.textContent).toBe("在豆包工作中添加 ChalkLee");
    expect(container.querySelector('[data-setting-id="mcp-doubao-work"]')?.textContent).toContain("STDIO");
    await click(container.querySelector('[aria-label="复制命令"]')!);
    expect(writeText).toHaveBeenLastCalledWith("/app");
    await click(container.querySelector('[aria-label="复制参数 1"]')!);
    expect(writeText).toHaveBeenLastCalledWith("/bridge.js");
    await click(container.querySelector('[aria-label="复制环境变量名 ELECTRON_RUN_AS_NODE"]')!);
    expect(writeText).toHaveBeenLastCalledWith("ELECTRON_RUN_AS_NODE");
    await click(container.querySelector('[aria-label="复制环境变量 ELECTRON_RUN_AS_NODE"]')!);
    expect(writeText).toHaveBeenLastCalledWith("1");
    await click(container.querySelector(".settings-back")!);
    await click(container.querySelector('[data-setting-id="mcp-qwen-work"]')!);
    await click(container.querySelector('[aria-label="复制千问办公配置"]')!);
    expect(JSON.parse(writeText.mock.lastCall![0])).toEqual({ mcpServers: { chalklee: (await chalkLee.getMcpSettings()).launch } });
    await click(container.querySelector(".settings-back")!);
    await click(container.querySelector('[data-setting-id="mcp-codex"]')!);
    await click(container.querySelector('[aria-label="复制启动命令"]')!);
    expect(writeText).toHaveBeenLastCalledWith("/app");
    await click(container.querySelector('[aria-label="复制参数 1"]')!);
    expect(writeText).toHaveBeenLastCalledWith("/bridge.js");
    await click(container.querySelector('[aria-label="复制环境变量名 ELECTRON_RUN_AS_NODE"]')!);
    expect(writeText).toHaveBeenLastCalledWith("ELECTRON_RUN_AS_NODE");
    await click(container.querySelector('[aria-label="复制环境变量 ELECTRON_RUN_AS_NODE"]')!);
    expect(writeText).toHaveBeenLastCalledWith("1");
    await click(container.querySelector(".settings-back")!);
    await click(container.querySelector('[data-setting-id="mcp-antigravity"]')!);
    expect(container.querySelector("h1")?.textContent).toBe("在 Antigravity 中添加 ChalkLee");
    expect(container.querySelector('[data-setting-id="mcp-antigravity"]')?.textContent).toContain("Plugins");
    expect(container.querySelector('[data-setting-id="mcp-antigravity"]')?.textContent).toContain("MCP Servers");
    await click(container.querySelector('[aria-label="复制Antigravity 配置"]')!);
    expect(JSON.parse(writeText.mock.lastCall![0])).toEqual({ mcpServers: { chalklee: (await chalkLee.getMcpSettings()).launch } });
    await click(container.querySelector(".settings-back")!);
    await click(container.querySelector('[data-setting-id="mcp-json"]')!);
    const otherPanel = container.querySelector('[data-setting-id="mcp-json"]')!;
    expect(Array.from(otherPanel.querySelectorAll(".settings-connection-heading > span")).map(item => item.textContent)).toEqual(["支持 JSON 配置 MCP 的应用", "需要手动配置 MCP 的应用", "支持 HTTP 连接 MCP 的应用"]);
    expect(otherPanel.textContent).toContain("Claude Code、Cursor、Trae、Cherry Studio");
    expect(otherPanel.textContent).toContain("「设置」→「开发者」");
    expect(otherPanel.textContent).not.toContain("在终端");
    await click(otherPanel.querySelector('[aria-label="复制JSON 配置"]')!);
    expect(JSON.parse(writeText.mock.lastCall![0])).toEqual({ mcpServers: { chalklee: (await chalkLee.getMcpSettings()).launch } });
    // After adding ChalkLee, teachers can copy an example prompt right into their external AI app.
    const usage = container.querySelector('[data-setting-id="mcp-usage"]')!;
    expect(usage.textContent).toContain("用 ChalkLee 从题库里挑 5 道题组成一份随堂练习");
    await click(usage.querySelector('[aria-label="复制示例：用 ChalkLee 从题库里挑 5 道题组成一份随堂练习"]')!);
    expect(writeText).toHaveBeenLastCalledWith("用 ChalkLee 从题库里挑 5 道题组成一份随堂练习");
    // Clicking the sidebar item returns to the 外部 AI 连接 overview.
    await click(button("外部 AI 连接"));
    expect(container.querySelector("h1")?.textContent).toBe("外部 AI 连接");
  });

  it("keeps the workspace knowledge switch visible and preserves the saved choice on failure", async () => {
    const { chalkLee } = await mount();
    expect(container.querySelector('[aria-label="自动打标签"]')).toBeNull();
    const toggle = container.querySelector('[aria-label="自动补充内置知识点标签"]')!;
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    chalkLee.updateQuestionTagging.mockRejectedValueOnce(new Error("无法保存"));
    await click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("无法保存");
    await click(toggle);
    expect(chalkLee.updateQuestionTagging).toHaveBeenLastCalledWith({ supplementKnowledge: false }, "/math");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
  });

  it("groups search under conversations and OCR and tags under conversion, every option with an icon", async () => {
    const { chalkLee } = await mount(api(true));
    expect(Array.from(container.querySelectorAll(".settings-nav button")).map(item => item.textContent)).toEqual(["通用", "ChalkLee AI", "外部 AI 连接", "关于"]);
    expect(Array.from(container.querySelectorAll(".settings-group-header h2")).map(item => item.textContent)).toEqual(["对话", "转换原稿", "模型和服务"]);
    const rowsIn = (group: string) => Array.from(container.querySelectorAll(`[data-setting-id="${group}"] .settings-row`)).map(row => row.getAttribute("data-setting-id"));
    expect(rowsIn("ai-chat")).toEqual(["ai-chat-model", "ai-search"]);
    expect(rowsIn("ai-conversion")).toEqual(["ai-conversion-model", "ai-conversion-ocr", "ai-conversion-knowledge", "ai-conversion-fallback", "ai-conversion-requirements"]);
    expect(["ai-chat-model", "ai-conversion-model", "ai-conversion-ocr", "ai-search"].map(id => trigger(id).textContent)).toEqual(["DeepSeek", "DeepSeek", "DeepSeek OCR", "DeepSeek 搜索"]);
    expect((await menu("ai-chat-model")).at(-1)).toBe("添加 AI 大模型…");
    expect(menuOptions()[0].querySelector(".app-select-check")).not.toBeNull();
    expect(menuOptions().at(-1)?.querySelector(".app-select-check")).toBeNull();
    await click(trigger("ai-chat-model"));
    // Doing without OCR is said as such, not by the conversion model's name, which reads like an OCR of its maker's.
    expect(await menu("ai-conversion-ocr")).toEqual(["不用 OCR", "DeepSeek OCR", "添加文字识别…"]);
    expect(menuOptions()[0].getAttribute("title")).toBe("扫描件和图片页由转换模型直接识别");
    expect(container.querySelectorAll(".app-select-menu .app-select-option-icon")).toHaveLength(3);
    await pick("不用 OCR");
    expect(chalkLee.chooseOcr).toHaveBeenLastCalledWith("conversion");
    expect(trigger("ai-conversion-ocr").textContent).toBe("不用 OCR");
    expect(await menu("ai-search")).toEqual(["关闭", "DeepSeek 搜索", "添加联网搜索…"]);
    expect(container.querySelectorAll(".app-select-menu .app-select-option-icon")).toHaveLength(3);
    await pick("关闭");
    expect(chalkLee.chooseSearch).toHaveBeenLastCalledWith("off");
    expect(trigger("ai-search").textContent).toBe("关闭");
  });

  it("lists DeepSeek OCR and search as configurations of their own, each with its own key", async () => {
    const { chalkLee } = await mount(api(true));
    // Name, the tag for its type, then where it comes from.
    const listed = () => Array.from(container.querySelectorAll('[data-setting-id="ai-services"] .settings-service-row'))
      .map(row => [row.querySelector("strong"), row.querySelector(".settings-kind"), row.querySelector("small")].map(item => item?.textContent ?? "").join("｜"));
    expect(listed()).toEqual(["DeepSeek｜AI 大模型｜DeepSeek，deepseek-v4-flash，deepseek-v4-pro", "DeepSeek OCR｜文字识别｜", "DeepSeek 搜索｜联网搜索｜"]);
    await click(container.querySelector('[data-setting-id="ocr-ocr-deepseek"]')!);
    await flush();
    expect(container.querySelector("h1")?.textContent).toBe("修改文字识别配置");
    expect(trigger("ocr-provider").textContent).toBe("DeepSeek OCR");
    // Its own key, masked, and no Secret Key; nothing says where the key came from.
    expect(container.querySelector<HTMLInputElement>('[data-setting-id="ocr-api-key"] input')?.value).toBe("••••••••••••");
    expect(container.querySelector('[data-setting-id="ocr-secret-key"]')).toBeNull();
    expect(container.textContent).not.toContain("deepseek-flash");
    expect(container.querySelector(".settings-footnote")).toBeNull();
    expect(button("保存").disabled).toBe(true);
    await type(container.querySelector<HTMLInputElement>('[data-setting-id="ocr-api-key"] input')!, "sk-ocr");
    await click(button("测试连接"));
    expect(chalkLee.testOcrConnection).toHaveBeenLastCalledWith({ id: "ocr-deepseek", name: "DeepSeek OCR", provider: "deepseek", apiKey: "sk-ocr" });
    await click(button("保存"));
    await flush();
    expect(chalkLee.saveOcrConfig).toHaveBeenLastCalledWith({ id: "ocr-deepseek", name: "DeepSeek OCR", provider: "deepseek", apiKey: "sk-ocr" });
    // The model configuration no longer speaks for them.
    await click(container.querySelector('[data-setting-id="service-s1"]')!);
    await flush();
    expect(container.querySelector(".settings-footnote")).toBeNull();
    await click(container.querySelector(".settings-back")!);
    await click(container.querySelector('[data-setting-id="search-search-deepseek"]')!);
    await flush();
    await click(button("删除"));
    expect(container.querySelector(".settings-confirm")?.textContent).toBe("删除“DeepSeek 搜索”？它正在用于联网搜索，已保存的 Key 也会一并删除。取消删除");
    await click(Array.from(container.querySelectorAll(".settings-confirm button")).find(item => item.textContent === "删除")!);
    await flush();
    expect(chalkLee.deleteSearchConfig).toHaveBeenCalledWith("search-deepseek");
    expect(trigger("ai-search").textContent).toBe("关闭");
  });

  it("keeps OCR and search listed under the empty state once the last model is deleted", async () => {
    const empty: AiServicesView = { ...services, current: null, conversion: null, services: [] };
    // The deleted model's key is still on the clipboard.
    const { chalkLee } = await mount({ ...api(true), readText: vi.fn(async () => `sk-${"0123456789abcdef".repeat(2)}`), deleteAiService: vi.fn(async (_id: string) => empty) });
    await click(container.querySelector('[data-setting-id="service-s1"]')!);
    await flush();
    await click(button("删除"));
    await click(Array.from(container.querySelectorAll(".settings-confirm button")).find(item => item.textContent === "删除")!);
    await flush();
    expect(chalkLee.deleteAiService).toHaveBeenCalledWith("s1");
    expect(container.querySelector(".settings-empty strong")?.textContent).toBe("还没有添加 AI 大模型");
    expect(Array.from(container.querySelectorAll('[data-setting-id="ai-services"] .settings-service-row strong')).map(item => item.textContent)).toEqual(["DeepSeek OCR", "DeepSeek 搜索"]);
    // Nothing is added back from what the clipboard holds: the model stays deleted.
    expect(chalkLee.saveAiService).not.toHaveBeenCalled();
    await click(container.querySelector('[data-setting-id="ocr-ocr-deepseek"]')!);
    await flush();
    expect(trigger("ocr-provider").textContent).toBe("DeepSeek OCR");
  });

  it("chooses on 外部 AI 连接 what external AI applications read scans with, apart from ChalkLee AI, and adds an OCR model there", async () => {
    const { chalkLee } = await mount(api(true));
    await click(button("外部 AI 连接"));
    await flush();
    expect(Array.from(container.querySelectorAll(".settings-group-header h2")).map(item => item.textContent)).toEqual(["添加到外部 AI 应用", "外部 AI 转换"]);
    // Until chosen here, they read with what ChalkLee AI converts with.
    expect(trigger("mcp-ocr").textContent).toBe("DeepSeek OCR");
    expect(await menu("mcp-ocr")).toEqual(["由外部 AI 自己识别", "DeepSeek OCR", "添加文字识别…"]);
    await pick("由外部 AI 自己识别");
    await flush();
    expect(chalkLee.chooseExternalOcr).toHaveBeenLastCalledWith("conversion");
    expect(chalkLee.chooseOcr).not.toHaveBeenCalled();
    // Going on with another OCR once the balance runs out is theirs alone, apart from ChalkLee AI's conversions.
    const fallback = () => container.querySelector<HTMLButtonElement>('[data-setting-id="mcp-ocr-fallback"] [role="switch"]')!;
    expect(fallback().getAttribute("aria-checked")).toBe("false");
    await click(fallback());
    await flush();
    expect(chalkLee.setExternalOcrFallback).toHaveBeenLastCalledWith(true);
    expect(fallback().getAttribute("aria-checked")).toBe("true");
    expect(trigger("mcp-ocr").textContent).toBe("由外部 AI 自己识别");
    await menu("mcp-ocr");
    await pick("添加文字识别…");
    await flush();
    expect(container.querySelector("h1")?.textContent).toBe("添加文字识别配置");
    expect(container.querySelector(".settings-back")?.textContent).toBe("外部 AI 连接");
    await type(container.querySelector<HTMLInputElement>('[data-setting-id="ocr-api-key"] input')!, "ak");
    await type(container.querySelector<HTMLInputElement>('[data-setting-id="ocr-secret-key"] input')!, "sk");
    await click(button("保存"));
    await flush();
    expect(chalkLee.saveOcrConfig).toHaveBeenLastCalledWith(expect.objectContaining({ provider: "baidu-paddleocr-vl", external: true }));
    expect(container.querySelector("h1")?.textContent).toBe("外部 AI 连接");
    expect(trigger("mcp-ocr").textContent).toBe("百度智能云 PaddleOCR-VL");
    expect((await chalkLee.getOcrSettings()).choice).toBe("ocr-deepseek");
    // The page has no list of services: the chosen one is changed or deleted from its row.
    const edit = () => container.querySelector<HTMLButtonElement>('[data-setting-id="mcp-ocr"] .settings-row-edit');
    expect(edit()?.getAttribute("aria-label")).toBe("修改或删除“百度智能云 PaddleOCR-VL”");
    await click(edit()!);
    await flush();
    expect(container.querySelector("h1")?.textContent).toBe("修改文字识别配置");
    expect(container.querySelector(".settings-back")?.textContent).toBe("外部 AI 连接");
    await click(button("删除"));
    expect(container.querySelector(".settings-confirm")?.textContent).toContain("删除“百度智能云 PaddleOCR-VL”？它正在用于外部 AI 转换，已保存的 Key 也会一并删除。");
    await click(Array.from(container.querySelectorAll(".settings-confirm button")).find(item => item.textContent === "删除")!);
    await flush();
    expect(chalkLee.deleteOcrConfig).toHaveBeenLastCalledWith("ocr-2");
    expect(container.querySelector("h1")?.textContent).toBe("外部 AI 连接");
    expect(trigger("mcp-ocr").textContent).toBe("DeepSeek OCR");
    await menu("mcp-ocr");
    await pick("由外部 AI 自己识别");
    await flush();
    expect(edit()).toBeNull();
  });

  it("finds the workspace choice by its old name in external AI without a configured model", async () => {
    const empty: AiServicesView = { ...services, current: null, conversion: null, services: [] };
    const { chalkLee } = await mount({ ...api(), listAiServices: vi.fn(async () => empty) });
    const search = container.querySelector<HTMLInputElement>('[aria-label="搜索设置"]')!;
    await type(search, "自动打标签");
    const hits = container.querySelectorAll(".settings-result");
    expect(hits).toHaveLength(1);
    expect(hits[0].textContent).toContain("外部 AI");
    await click(hits[0]);
    await flush();
    const section = container.querySelector('[data-setting-id="mcp-conversion"]')!;
    expect(section.querySelector('[aria-label="自动打标签"]')).toBeNull();
    const toggle = section.querySelector('[aria-label="自动补充内置知识点标签"]')!;
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    await click(toggle);
    expect(chalkLee.updateQuestionTagging).toHaveBeenCalledWith({ supplementKnowledge: false }, "/math");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
  });

  it("shares the workspace knowledge choice between external AI and ChalkLee AI in either direction", async () => {
    const state: TaggingPreferences = { onlyExisting: false, presets: [] };
    await mount({
      ...api(),
      readQuestionTagging: vi.fn(async () => ({ ...state })),
      updateQuestionTagging: vi.fn(async (change: TaggingChange, _root: string) => ({ ...Object.assign(state, change) }))
    });
    const toggle = () => container.querySelector('[aria-label="自动补充内置知识点标签"]')!;
    await click(toggle());
    await click(button("外部 AI 连接"));
    await flush();
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    await click(toggle());
    await click(button("ChalkLee AI"));
    await flush();
    expect(toggle().getAttribute("aria-checked")).toBe("true");
  });

  it("shares 转换要求 between 外部 AI 连接 and ChalkLee AI, even without an AI model configured", async () => {
    const state = { ...services, conversionRequirements: "" };
    const { chalkLee } = await mount({
      ...api(true),
      listAiServices: vi.fn(async () => ({ ...state })),
      setConversionRequirements: vi.fn(async (text: string) => { state.conversionRequirements = text.trim(); return { ...state }; })
    });
    await click(button("外部 AI 连接"));
    await flush();
    const mcpBox = container.querySelector<HTMLTextAreaElement>('[data-setting-id="mcp-conversion-requirements"] textarea')!;
    await type(mcpBox, "句号用“．”；没有答案的题自动补上答案");
    await act(async () => { mcpBox.dispatchEvent(new window.Event("focusout", { bubbles: true })); });
    await flush();
    expect(chalkLee.setConversionRequirements).toHaveBeenCalledTimes(1);
    expect(chalkLee.setConversionRequirements).toHaveBeenLastCalledWith("句号用“．”；没有答案的题自动补上答案");
    // Switching to ChalkLee AI shows the same saved text.
    await click(button("ChalkLee AI"));
    await flush();
    expect(container.querySelector<HTMLTextAreaElement>('[data-setting-id="ai-conversion-requirements"] textarea')?.value).toBe("句号用“．”；没有答案的题自动补上答案");
    // Without any AI model configured, 外部 AI 连接 still exposes the shared box.
    act(() => root.unmount());
    root = createRoot(container);
    const emptyState: AiServicesView = { ...services, current: null, conversion: null, services: [], conversionRequirements: "全角标点" };
    await mount({
      ...api(),
      listAiServices: vi.fn(async () => ({ ...emptyState })),
      setConversionRequirements: vi.fn(async (text: string) => { emptyState.conversionRequirements = text.trim(); return { ...emptyState }; })
    });
    expect(container.querySelector('[data-setting-id="ai-conversion-requirements"]')).toBeNull();
    await click(button("外部 AI 连接"));
    await flush();
    expect(container.querySelector<HTMLTextAreaElement>('[data-setting-id="mcp-conversion-requirements"] textarea')?.value).toBe("全角标点");
  });

  it("adds, changes and deletes OCR models in the same list as models, and the new one does the job", async () => {
    const { chalkLee } = await mount();
    expect(await menu("ai-conversion-ocr")).toEqual(["不用 OCR", "添加文字识别…"]);
    await pick("添加文字识别…");
    await flush();
    expect(chalkLee.chooseOcr).not.toHaveBeenCalled();
    expect(container.querySelector("h1")?.textContent).toBe("添加文字识别配置");
    // DeepSeek OCR comes first while there is none; it needs only an API Key.
    expect(trigger("ocr-provider").textContent).toBe("DeepSeek OCR");
    expect(container.querySelector('[data-setting-id="ocr-secret-key"]')).toBeNull();
    // Services the teacher or the school deployed come last, under their own heading.
    expect(await menu("ocr-provider")).toEqual(["DeepSeek OCR", "百度智能云 PaddleOCR-VL", "智谱 GLM-OCR", "百炼 Qwen-OCR", "MinerU", "SoMark", "Doc2X", "PaddleOCR-VL", "GLM-OCR", "MinerU"]);
    expect(Array.from(container.querySelectorAll(".app-select-menu .app-select-group-label")).map(item => item.textContent)).toEqual(["在线服务", "本地部署"]);
    // SoMark has its own API Key and a service address the recognizer adds /api/v1/parse/sync to.
    await pick("SoMark");
    expect(container.querySelector<HTMLInputElement>('[data-setting-id="ocr-base-url"] input')!.value).toBe("https://somark.cn");
    expect(container.querySelector('[data-setting-id="ocr-api-key"]')?.textContent).toContain("获取 API Key");
    expect(button("测试连接").title).toBe("识别一页测试图片，可能消耗识别额度");
    // Doc2X checks an upload address during a connection test instead of starting a billed parse.
    await click(trigger("ocr-provider"));
    await pick("Doc2X");
    expect(container.querySelector<HTMLInputElement>('[data-setting-id="ocr-base-url"] input')!.value).toBe("https://v2.doc2x.noedgeai.com");
    expect(button("测试连接").title).toBe("检查 Key 和上传权限，不消耗识别额度");
    // A self-hosted MinerU needs its address; its key is only for a service that set one.
    await click(trigger("ocr-provider"));
    await pickIn("本地部署", "MinerU");
    expect(trigger("ocr-provider").textContent).toBe("MinerU 本地部署");
    const address = () => container.querySelector<HTMLInputElement>('[data-setting-id="ocr-base-url"] input')!;
    expect(address().value).toBe("http://127.0.0.1:8000");
    expect(container.querySelector('[data-setting-id="ocr-api-key"]')?.textContent).toContain("服务设置了 API Key 时填写");
    expect(button("保存").disabled).toBe(false);
    await type(address(), "http://192.168.1.20:8000");
    await click(button("测试连接"));
    expect(chalkLee.testOcrConnection).toHaveBeenLastCalledWith({ name: "MinerU 本地部署", provider: "mineru-local", baseUrl: "http://192.168.1.20:8000" });
    // A self-hosted PaddleOCR-VL has no key at all.
    await click(trigger("ocr-provider"));
    await pickIn("本地部署", "PaddleOCR-VL");
    expect(trigger("ocr-provider").textContent).toBe("PaddleOCR-VL 本地部署");
    expect(address().value).toBe("http://127.0.0.1:8080");
    expect(container.querySelector('[data-setting-id="ocr-api-key"]')).toBeNull();
    expect(button("测试连接").title).toBe("识别一页测试图片");
    await type(address(), "http://192.168.1.16:8000");
    await click(button("测试连接"));
    expect(chalkLee.testOcrConnection).toHaveBeenLastCalledWith({ name: "PaddleOCR-VL 本地部署", provider: "paddleocr-vl-local", baseUrl: "http://192.168.1.16:8000" });
    // So has GLM-OCR's own parsing service.
    await click(trigger("ocr-provider"));
    await pickIn("本地部署", "GLM-OCR");
    expect(trigger("ocr-provider").textContent).toBe("GLM-OCR 本地部署");
    expect(address().value).toBe("http://127.0.0.1:5002");
    expect(container.querySelector('[data-setting-id="ocr-api-key"]')).toBeNull();
    await click(trigger("ocr-provider"));
    await pick("百度智能云 PaddleOCR-VL");
    expect(container.querySelector('[data-setting-id="ocr-base-url"]')).toBeNull();
    expect(container.querySelector<HTMLInputElement>('[data-setting-id="ocr-name"] input')?.value).toBe("百度智能云 PaddleOCR-VL");
    expect(button("删除")).toBeUndefined();
    await type(container.querySelector<HTMLInputElement>('[data-setting-id="ocr-api-key"] input')!, "ak-new");
    expect(button("保存").disabled).toBe(true);
    await type(container.querySelector<HTMLInputElement>('[data-setting-id="ocr-secret-key"] input')!, "sk-new");
    const expected = { name: "百度智能云 PaddleOCR-VL", provider: "baidu-paddleocr-vl", apiKey: "ak-new", secretKey: "sk-new" };
    await click(button("测试连接"));
    expect(chalkLee.testOcrConnection).toHaveBeenLastCalledWith(expected);
    expect(container.textContent).toContain("连接成功，用时 0.8 秒");
    await click(button("保存"));
    await flush();
    expect(chalkLee.saveOcrConfig).toHaveBeenLastCalledWith(expected);
    expect(container.querySelector(".settings-leave-dialog")).toBeNull();
    expect(trigger("ai-conversion-ocr").textContent).toBe("百度智能云 PaddleOCR-VL");
    const ocrRow = (id: string) => container.querySelector(`[data-setting-id="ocr-${id}"]`);
    expect(ocrRow("ocr-1")?.querySelector(".settings-kind")?.textContent).toBe("文字识别");
    expect(ocrRow("ocr-1")?.querySelector("small")).toBeNull();

    // "添加" asks for the type before any form opens.
    expect(await menu("ai-add")).toEqual(["AI 大模型", "文字识别", "联网搜索"]);
    expect(container.querySelectorAll(".app-select-menu .app-select-option-icon")).toHaveLength(3);
    expect(menuOptions().every(option => option.querySelector(".app-select-check") === null)).toBe(true);
    expect(container.querySelector("h1")?.textContent).toBe("ChalkLee AI");
    await pick("文字识别");
    await flush();
    expect(container.querySelector("h1")?.textContent).toBe("添加文字识别配置");
    await click(trigger("ocr-provider"));
    await pick("百度智能云 PaddleOCR-VL");
    expect(container.querySelector<HTMLInputElement>('[data-setting-id="ocr-name"] input')?.value).toBe("百度智能云 PaddleOCR-VL 2");
    await type(container.querySelector<HTMLInputElement>('[data-setting-id="ocr-api-key"] input')!, "ak-2");
    await type(container.querySelector<HTMLInputElement>('[data-setting-id="ocr-secret-key"] input')!, "sk-2");
    await click(button("保存"));
    await flush();
    expect(trigger("ai-conversion-ocr").textContent).toBe("百度智能云 PaddleOCR-VL 2");

    await click(ocrRow("ocr-2")!);
    await flush();
    expect(container.querySelector("h1")?.textContent).toBe("修改文字识别配置");
    expect(button("保存").disabled).toBe(true);
    await click(button("删除"));
    expect(container.querySelector(".settings-confirm")?.textContent).toContain("删除“百度智能云 PaddleOCR-VL 2”？它正在用于文字识别，已保存的 Key 也会一并删除。");
    await click(Array.from(container.querySelectorAll(".settings-confirm button")).find(item => item.textContent === "删除")!);
    await flush();
    expect(chalkLee.deleteOcrConfig).toHaveBeenCalledWith("ocr-2");
    expect(container.querySelector("h1")?.textContent).toBe("ChalkLee AI");
    expect(ocrRow("ocr-2")).toBeNull();
    expect(trigger("ai-conversion-ocr").textContent).toBe("不用 OCR");
  });

  it("leads a conversation's search setup to its row and adds a search service with its own key and addresses", async () => {
    const { chalkLee, onClose } = await mount(api(), vi.fn(), "search");
    expect(container.querySelector("h1")?.textContent).toBe("ChalkLee AI");
    expect(container.querySelector('[data-setting-id="ai-search"]')?.classList.contains("settings-flash")).toBe(true);
    expect(trigger("ai-search").textContent).toBe("关闭");
    expect(await menu("ai-search")).toEqual(["关闭", "添加联网搜索…"]);
    await pick("添加联网搜索…");
    await flush();
    expect(container.querySelector("h1")?.textContent).toBe("添加联网搜索配置");
    expect(container.querySelector(".settings-nav .active")?.textContent).toBe("ChalkLee AI");
    expect(trigger("search-provider").textContent).toBe("DeepSeek 搜索");
    expect(container.textContent).toContain("获取 API Key");
    expect(container.textContent).not.toContain("加密保存");
    expect(button("测试连接").disabled).toBe(true);
    expect(button("保存").disabled).toBe(true);
    await type(container.querySelector<HTMLInputElement>('[data-setting-id="search-key"] input')!, "sk-custom");
    await type(container.querySelector<HTMLInputElement>('[data-setting-id="search-base-url"] input')!, "https://proxy.example.com/search");
    await type(container.querySelector<HTMLInputElement>('[data-setting-id="fetch-base-url"] input')!, "https://proxy.example.com/fetch");
    const expected = { name: "DeepSeek 搜索", provider: "deepseek", searchBaseUrl: "https://proxy.example.com/search", fetchBaseUrl: "https://proxy.example.com/fetch", apiKey: "sk-custom" };
    await click(button("测试连接"));
    expect(chalkLee.testSearchConnection).toHaveBeenCalledWith(expected);
    expect(chalkLee.saveSearchConfig).not.toHaveBeenCalled();
    await click(button("保存"));
    await flush();
    expect(chalkLee.saveSearchConfig).toHaveBeenCalledWith(expected);
    expect(chalkLee.saveAiService).not.toHaveBeenCalled();
    expect(trigger("ai-search").textContent).toBe("DeepSeek 搜索");
    const row = container.querySelector('[data-setting-id="search-search-1"]')!;
    expect(row.querySelector(".settings-kind")?.textContent).toBe("联网搜索");
    await click(container.querySelector('[aria-label="关闭设置"]')!);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("adds Yuanbao search with its own key and SearchPro endpoint, without a Fetch setting", async () => {
    const { chalkLee } = await mount();
    await menu("ai-search");
    await pick("添加联网搜索…");
    await flush();
    const keyInput = container.querySelector<HTMLInputElement>('[data-setting-id="search-key"] input')!;
    await type(keyInput, "sk-deepseek");
    expect(await menu("search-provider")).toEqual(["DeepSeek 搜索", "元宝搜索", "豆包搜索", "智谱联网搜索", "博查搜索"]);
    await pick("元宝搜索");
    expect(keyInput.value).toBe("");
    expect(container.querySelector<HTMLInputElement>('[data-setting-id="search-name"] input')?.value).toBe("元宝搜索");
    expect(container.querySelector<HTMLInputElement>('[data-setting-id="search-base-url"] input')?.value).toBe("https://api.wsa.cloud.tencent.com/SearchPro");
    expect(container.querySelector('[data-setting-id="fetch-base-url"]')).toBeNull();
    await type(keyInput, "sk-yuanbao");
    await click(button("保存"));
    await flush();
    expect(chalkLee.saveSearchConfig).toHaveBeenCalledWith({ name: "元宝搜索", provider: "yuanbao", searchBaseUrl: "https://api.wsa.cloud.tencent.com/SearchPro", fetchBaseUrl: "", apiKey: "sk-yuanbao" });
    expect(trigger("ai-search").textContent).toBe("元宝搜索");
    const row = container.querySelector('[data-setting-id="search-search-1"]')!;
    expect(row.querySelector(".settings-kind")?.textContent).toBe("联网搜索");
    expect(row.querySelector("img")?.getAttribute("src")).toContain("TencentCloud");
  });

  it("protects an unsaved search key and stays on the form when saving fails", async () => {
    const chalkLee = api();
    chalkLee.saveSearchConfig.mockRejectedValue(new Error("DeepSeek API Key 无效"));
    await mount(chalkLee);
    await menu("ai-search");
    await pick("添加联网搜索…");
    await flush();
    const input = container.querySelector<HTMLInputElement>('[data-setting-id="search-key"] input')!;
    await type(input, "sk-new");
    await click(container.querySelector(".settings-back")!);
    expect(container.querySelector(".settings-leave-dialog")?.textContent).toContain("DeepSeek");
    await click(Array.from(container.querySelectorAll(".settings-leave-dialog button")).find(item => item.textContent === "保存")!);
    expect(container.querySelector("h1")?.textContent).toBe("添加联网搜索配置");
    expect(input.value).toBe("sk-new");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("API Key 无效");
  });

  it("reveals a saved search key without dirtying it and replaces a masked key without the mask characters", async () => {
    const chalkLee = api();
    await chalkLee.saveSearchConfig({ apiKey: "sk-search" });
    await mount(chalkLee);
    await click(container.querySelector('[data-setting-id="search-search-1"]')!);
    await flush();
    expect(container.querySelector("h1")?.textContent).toBe("修改联网搜索配置");
    expect(trigger("search-provider").textContent).toBe("DeepSeek 搜索");
    await click(trigger("search-provider"));
    // Changing a configuration keeps it the same kind.
    expect(menuOptions().map(item => item.textContent)).toEqual(["DeepSeek 搜索"]);
    await click(trigger("search-provider"));
    await click(container.querySelector('[aria-label="显示 API Key"]')!);
    expect(chalkLee.revealSearchKey).toHaveBeenCalledWith("search-1");
    expect(container.querySelector<HTMLInputElement>('[data-setting-id="search-key"] input')?.value).toBe("sk-search-saved");
    expect(button("保存").disabled).toBe(true);
    await click(container.querySelector('[aria-label="隐藏 API Key"]')!);
    await type(container.querySelector<HTMLInputElement>('[data-setting-id="search-key"] input')!, "••••••••••••sk-replaced");
    await click(button("保存"));
    expect(chalkLee.saveSearchConfig).toHaveBeenLastCalledWith({ id: "search-1", name: "DeepSeek 搜索", provider: "deepseek", searchBaseUrl: DEFAULT_SEARCH_BASE_URL, fetchBaseUrl: DEFAULT_FETCH_BASE_URL, apiKey: "sk-replaced" });
  });

  it("opens a searched search field on the service in use, or on an empty form without making it dirty", async () => {
    const chalkLee = api();
    await mount(chalkLee);
    await type(container.querySelector<HTMLInputElement>(".settings-search input")!, "Base URL");
    await click(container.querySelector(".settings-result")!);
    await flush();
    expect(container.querySelector("h1")?.textContent).toBe("添加联网搜索配置");
    expect(container.querySelector('[data-setting-id="search-base-urls"]')).not.toBeNull();
    await click(container.querySelector(".settings-back")!);
    await flush();
    expect(container.querySelector(".settings-leave-dialog")).toBeNull();
    await chalkLee.saveSearchConfig({ name: "学校账号", apiKey: "sk" });
    await type(container.querySelector<HTMLInputElement>(".settings-search input")!, "Base URL");
    await click(container.querySelector(".settings-result")!);
    await flush();
    expect(container.querySelector("h1")?.textContent).toBe("修改联网搜索配置");
    expect(container.querySelector<HTMLInputElement>('[data-setting-id="search-name"] input')?.value).toBe("学校账号");
  });

  it("opens on 通用 with the language and the top bar's appearance choices", async () => {
    const { theme } = await mount(api(), vi.fn(), "general");
    expect(container.querySelector(".settings-nav .active")?.textContent).toBe("通用");
    expect(container.querySelector('[data-setting-id="general-language"] .app-select-trigger')?.textContent).toBe("简体中文");
    expect(Array.from(container.querySelectorAll('[aria-label="外观模式"] [role="radio"]')).map(item => `${item.textContent}:${item.getAttribute("aria-checked")}`))
      .toEqual(["浅色:true", "深色:false", "跟随系统:false"]);
    expect(container.querySelector('[data-setting-id="general-theme-color"]')?.textContent).toContain("晴空蓝");
    expect(container.querySelector('[data-setting-id="general-chinese-font"] .app-select-trigger')?.textContent).toBe("宋体");
    expect(container.querySelector('[data-setting-id="general-latin-font"] .app-select-trigger')?.textContent).toBe("自动");
    await click(Array.from(container.querySelectorAll('[aria-label="外观模式"] [role="radio"]')).find(item => item.textContent === "深色")!);
    expect(theme.onMode).toHaveBeenCalledWith("dark");
    await click(container.querySelector('[aria-label="松针绿"]')!);
    expect(theme.onColor).toHaveBeenCalledWith("green");
    await menu("general-chinese-font");
    await pick("楷体");
    expect(trigger("general-chinese-font").textContent).toBe("楷体");
    await menu("general-chinese-font");
    await pick("宋体");
  });

  it("searches settings and jumps to the matching row on the service's form", async () => {
    await mount();
    expect(container.querySelector(".settings-nav .active")?.textContent).toBe("ChalkLee AI");
    expect(container.querySelector(".settings-page-header p")?.textContent).toBe("ChalkLee 自带的 AI，使用这里添加的模型和服务。");
    expect(container.textContent).not.toContain("默认");
    const row = container.querySelector(".settings-service-row")!;
    expect(row.querySelector(".settings-service-logo img")).not.toBeNull();
    // A configuration not named after its models says them after its service.
    expect(row.querySelector(".settings-kind")?.textContent).toBe("AI 大模型");
    expect(row.querySelector("small")?.textContent).toBe("DeepSeek，deepseek-v4-flash，deepseek-v4-pro");
    expect(container.textContent).not.toContain("正在使用");
    await type(container.querySelector<HTMLInputElement>(".settings-search input")!, "代理");
    expect(container.querySelector("h1")?.textContent).toBe("“代理”的搜索结果");
    expect(container.querySelector(".settings-nav .active")).toBeNull();
    await click(container.querySelector(".settings-result")!);
    await flush();
    expect(container.querySelector("h1")?.textContent).toBe("修改 AI 大模型配置");
    expect(container.querySelector(".settings-flash")?.getAttribute("data-setting-id")).toBe("ai-proxy");
    expect(container.querySelector<HTMLDetailsElement>('[data-setting-id="ai-proxy"]')?.closest("details")?.open).toBe(true);
  });

  it("explains the model and next step when built-in conversion opens settings", async () => {
    const empty = { ...api(), listAiServices: vi.fn(async (): Promise<AiServicesView> => ({ current: null, conversion: null, conversionFallback: false, conversionRequirements: "", reasoning: "default", reasoningLevels: ["default"], services: [] })) };
    await mount(empty, vi.fn(), "ai", appearance(), true);
    const guide = "转换需要先接上 AI 大模型，接好后会接着转换。不想配置的话，也可以在外部 AI 连接中接入 WorkBuddy 等应用，用它们自己的模型转换。";
    expect(container.querySelector(".settings-page-header p")?.textContent).toBe(guide);
    expect(container.querySelector('[data-setting-id="ai-conversion-model"]')).toBeNull();
    expect(container.querySelector('[data-setting-id="ai-search"]')).toBeNull();
    await click(button("添加 AI 大模型"));
    expect(container.querySelector(".settings-page-header p")?.textContent).toBe(guide);
    // The inline 外部连接 button in the conversion header navigates straight to 外部连接.
    await click(container.querySelector(".settings-page-header p button")!);
    await flush();
    expect(container.querySelector("h1")?.textContent).toBe("外部 AI 连接");
    act(() => root.unmount()); root = createRoot(container);
    await mount(api(), vi.fn(), "ai", appearance(), true);
    expect(container.querySelector(".settings-page-header p")?.textContent).toBe("模型已就绪。关闭设置，回到原稿点“用 ChalkLee AI 转换”即可开始。");
  });

  it("closes once a model saved from the full form can convert, when settings opened to get something going", async () => {
    const empty: AiServicesView = { ...services, current: null, conversion: null, services: [] };
    const onReady = vi.fn();
    const { chalkLee } = await mount({ ...api(), listAiServices: vi.fn(async () => empty) }, vi.fn(), "ai", appearance(), true, onReady);
    await click(button("添加 AI 大模型"));
    await flush();
    await type(container.querySelector<HTMLInputElement>('[data-setting-id="ai-key"] input')!, "sk-new");
    await click(button("保存"));
    await flush();
    expect(chalkLee.saveAiService).toHaveBeenCalled();
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("chooses the conversion model apart from the AI panel's model and refreshes the OCR choice", async () => {
    const vision = { id: "s2", provider: "bailian" as const, name: "百炼", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", api: "openai-completions" as const, models: ["qwen3-vl-plus"], proxy: "direct" as const, hasApiKey: true };
    const both: AiServicesView = { ...services, services: [...services.services, vision] };
    const configs: OcrConfigView[] = [
      { id: "deepseek", name: "DeepSeek OCR", provider: "deepseek", hasApiKey: true, hasSecretKey: false },
      { id: "qwen", name: "百炼 Qwen-OCR", provider: "qwen-ocr", hasApiKey: true, hasSecretKey: false, workspaceId: "llm-test" }
    ];
    let ocrChoice = "deepseek";
    const chalkLee = { ...api(), listAiServices: vi.fn(async () => both),
      getOcrSettings: vi.fn(async () => ({ choice: ocrChoice, configs, external: "deepseek", externalFallback: false })),
      selectConversionModel: vi.fn(async (serviceId: string, model: string) => {
        ocrChoice = "conversion";
        return { ...both, conversion: { serviceId, model } };
      }) };
    await mount(chalkLee);
    expect(container.querySelector('[data-setting-id="ai-default-model"]')).toBeNull();
    const row = () => container.querySelector('[data-setting-id="ai-conversion-model"]')!;
    const ocrRow = () => container.querySelector('[data-setting-id="ai-conversion-ocr"] .app-select-trigger')!;
    expect(row().closest('[data-setting-id="ai-conversion"]')).not.toBeNull();
    expect(row().querySelector(".app-select-trigger")?.textContent).toBe("DeepSeek");
    expect(ocrRow().textContent).toContain("DeepSeek OCR");
    await click(row().querySelector(".app-select-trigger")!);
    const option = (text: string) => Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(item => item.textContent?.startsWith(text))!;
    expect(option("百炼").textContent).toBe("百炼qwen3-vl-plus");
    await click(option("百炼"));
    expect(chalkLee.selectConversionModel).toHaveBeenCalledWith("s2", "qwen3-vl-plus");
    expect(chalkLee.selectAiModel).not.toHaveBeenCalled();
    await flush();
    expect(row().querySelector(".app-select-trigger")?.textContent).toBe("百炼");
    // Another model has no OCR picked for it: the row says so rather than naming that model.
    expect(ocrRow().textContent).toBe("不用 OCR");
    expect(container.querySelector('[data-setting-id="ai-conversion-knowledge"]')).not.toBeNull();
  });

  it("asks in the middle of the window whether to save, wherever the person leaves from", async () => {
    const { onClose, chalkLee } = await mount();
    const prompt = () => container.querySelector(".settings-leave-dialog");
    const promptButton = (text: string) => Array.from(prompt()!.querySelectorAll("button")).find(item => item.textContent === text)!;
    const keyInput = () => container.querySelector<HTMLInputElement>('[data-setting-id="ai-key"] input')!;
    await click(container.querySelector(".settings-service-row")!);
    expect(button("保存").disabled).toBe(true);
    await type(keyInput(), "sk-new");
    expect(button("保存").disabled).toBe(false);
    // ✕ at the top: the question appears over the window, not in the form footer.
    await click(container.querySelector(".settings-close")!);
    expect(onClose).not.toHaveBeenCalled();
    expect(prompt()?.textContent).toContain("是否保存对“DeepSeek”的修改？");
    expect(container.querySelector(".settings-form-footer")?.textContent).not.toContain("未保存");
    await click(promptButton("取消"));
    expect(prompt()).toBeNull();
    expect(keyInput().value).toBe("sk-new");
    // A category on the left: discard and go.
    await click(button("外部 AI 连接"));
    await click(promptButton("不保存"));
    expect(container.querySelector("h1")?.textContent).toBe("外部 AI 连接");
    expect(chalkLee.saveAiService).not.toHaveBeenCalled();
    // The back link: a failed save keeps the form open with the reason.
    await click(button("ChalkLee AI"));
    await click(container.querySelector(".settings-service-row")!);
    await type(keyInput(), "sk-bad");
    chalkLee.saveAiService.mockRejectedValueOnce(new Error("请输入有效的模型名称。"));
    await click(container.querySelector(".settings-back")!);
    await click(promptButton("保存"));
    expect(prompt()).toBeNull();
    expect(container.querySelector("h1")?.textContent).toBe("修改 AI 大模型配置");
    expect(container.querySelector(".settings-status.error")?.textContent).toContain("请输入有效的模型名称");
    // Saving from the question goes where the person was heading.
    await type(keyInput(), "sk-good");
    await click(container.querySelector(".settings-back")!);
    await click(promptButton("保存"));
    expect(chalkLee.saveAiService).toHaveBeenLastCalledWith(expect.objectContaining({ id: "s1", apiKey: "sk-good" }));
    expect(container.querySelector("h1")?.textContent).toBe("ChalkLee AI");
    await click(container.querySelector(".settings-close")!);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("masks the saved key by default and only reveals it on request", async () => {
    const { chalkLee } = await mount();
    await click(container.querySelector(".settings-service-row")!);
    const input = container.querySelector<HTMLInputElement>('[data-setting-id="ai-key"] input')!;
    expect(input.value).toBe("••••••••••••");
    expect(input.getAttribute("type")).toBe("password");
    expect(button("保存").disabled).toBe(true);
    await click(container.querySelector('[aria-label="显示 API Key"]')!);
    expect(chalkLee.revealAiKey).toHaveBeenCalledWith("s1");
    expect(input.value).toBe("sk-saved-123");
    expect(input.getAttribute("type")).toBe("text");
    expect(button("保存").disabled).toBe(true);
    await click(container.querySelector('[aria-label="隐藏 API Key"]')!);
    expect(input.getAttribute("type")).toBe("password");
    expect(chalkLee.revealAiKey).toHaveBeenCalledOnce();
    await type(input, "sk-new-456");
    await click(button("保存"));
    expect(chalkLee.saveAiService).toHaveBeenCalledWith(expect.objectContaining({ id: "s1", apiKey: "sk-new-456", models: ["deepseek-v4-flash"] }));
  });

  it("adds a configuration in one form whose fields follow the chosen provider", async () => {
    const { chalkLee } = await mount();
    await addFromMenu();
    expect(container.querySelector("h1")?.textContent).toBe("添加 AI 大模型配置");
    expect(container.querySelector(".settings-provider-tile")).toBeNull();
    const field = (id: string) => container.querySelector<HTMLInputElement>(`[data-setting-id="${id}"] input`)!;
    const chooseProvider = async (label: string) => {
      await click(container.querySelector('[data-setting-id="ai-provider"] .app-select-trigger')!);
      await click(Array.from(container.querySelectorAll(".app-select-option")).find(option => option.textContent === label)!);
    };
    // New configurations start with DeepSeek, the first provider in the menu.
    expect(field("ai-name").value).toBe("deepseek-flash");
    expect(container.querySelector('[data-setting-id="ai-api"]')).toBeNull();
    expect(field("ai-base-url").value).toBe("https://api.deepseek.com/v1");
    expect(container.querySelector('[data-setting-id="ai-region"]')).toBeNull();
    await chooseProvider("阿里云百炼");
    expect(trigger("ai-bailian-plan").textContent).toBe("Token Plan");
    expect(container.querySelector('[data-setting-id="ai-region"]')).not.toBeNull();
    await chooseProvider("腾讯云 TokenHub");
    expect(field("ai-name").value).toBe("hy4-flash");
    await click(trigger("ai-region"));
    await pick("中国大陆");
    expect(field("ai-base-url").value).toBe("https://tokenhub.tencentmaas.com/v1");
    await click(trigger("ai-region"));
    await pick("国际");
    expect(field("ai-base-url").value).toBe("https://tokenhub-intl.tencentmaas.com/v1");
    await chooseProvider("DeepSeek");
    // The default name follows the suggested model on the model maker's own service.
    expect(field("ai-name").value).toBe("deepseek-flash");
    expect(field("ai-base-url").value).toBe("https://api.deepseek.com/v1");
    expect(container.querySelector('[data-setting-id="ai-region"]')).toBeNull();
    expect(container.querySelector(".settings-footnote")?.textContent).toBe("保存后会自动补齐 DeepSeek OCR 和 DeepSeek 搜索，可在“模型和服务”中分别修改或删除。");
    await chooseProvider("OpenAI Compatible");
    expect(container.querySelector(".settings-footnote")).toBeNull();
    expect(field("ai-base-url").value).toBe("");
    expect(container.querySelector('[data-setting-id="ai-api"]')).not.toBeNull();
    await type(field("ai-name"), "学校中转");
    await chooseProvider("Anthropic");
    // A typed name stays; Anthropic has one format, one site and a suggested model.
    expect(field("ai-name").value).toBe("学校中转");
    expect(field("ai-base-url").value).toBe("https://api.anthropic.com");
    expect(container.querySelector('[data-setting-id="ai-api"]')).toBeNull();
    const modelInput = () => container.querySelector<HTMLInputElement>('[data-setting-id="ai-model"] input')!;
    const modelToggle = () => container.querySelector('[data-setting-id="ai-model"] .app-select-trigger')!;
    expect(modelInput().value).toBe("claude-sonnet-5-5");
    await click(modelToggle());
    await click(Array.from(container.querySelectorAll(".app-select-option")).find(option => option.textContent === "claude-opus-5-5")!);
    expect(modelInput().value).toBe("claude-opus-5-5");
    await type(field("ai-key"), "sk-ant-test");
    await click(button("保存"));
    expect(chalkLee.saveAiService).toHaveBeenCalledWith(expect.objectContaining({ name: "学校中转", provider: "anthropic", api: "anthropic-messages", baseUrl: "https://api.anthropic.com",
      models: ["claude-opus-5-5"], apiKey: "sk-ant-test", proxy: "direct" }));
  });

  it("confirms the DeepSeek companions added with a model after returning to the list", async () => {
    const { chalkLee } = await mount();
    await addFromMenu();
    await click(trigger("ai-provider"));
    await pick("DeepSeek");
    await type(container.querySelector<HTMLInputElement>('[data-setting-id="ai-key"] input')!, "sk-deepseek");
    await click(button("保存"));
    await flush();
    expect(chalkLee.saveAiService).toHaveBeenCalledWith(expect.objectContaining({ provider: "deepseek", apiKey: "sk-deepseek" }));
    const notice = container.querySelector(".settings-save-notice")!;
    expect(notice.textContent).toBe("已保存 DeepSeek 大模型，并自动补齐 DeepSeek OCR 和 DeepSeek 搜索。");
    expect(notice.previousElementSibling?.getAttribute("data-setting-id")).toBe("ai-services");
    await click(container.querySelector(".settings-save-notice button")!);
    expect(container.querySelector(".settings-save-notice")).toBeNull();
  });

  it("offers OpenAI Responses built-in search, clarifies independent search forms, and confirms Zhipu CN companions", async () => {
    const openaiServices: AiServicesView = {
      ...services, current: { serviceId: "s-openai", model: "gpt-6.1-sol" }, conversion: { serviceId: "s-openai", model: "gpt-6.1-sol" },
      services: [{ id: "s-openai", name: "gpt-6.1-sol", provider: "openai", baseUrl: "https://api.openai.com/v1", api: "openai-responses", models: ["gpt-6.1-sol"], hasApiKey: true, proxy: "direct" }]
    };
    const mock = { ...api(true), listAiServices: vi.fn(async () => openaiServices), saveAiService: vi.fn(async () => ({ ...openaiServices, savedId: "s-zhipu" })) };
    await mount(mock);
    expect(await menu("ai-search")).toEqual(["关闭", "gpt-6.1-sol自带搜索，另计费", "DeepSeek 搜索联网搜索", "添加联网搜索…"]);
    await pick("gpt-6.1-sol自带搜索，另计费");
    expect(mock.chooseSearch).toHaveBeenLastCalledWith("chat-model");
    expect(trigger("ai-search").textContent).toBe("gpt-6.1-sol");
    await menu("ai-search");
    await pick("添加联网搜索…");
    expect(container.querySelector(".settings-page-header p")?.textContent).toContain("独立的搜索服务，可搭配任意对话模型");
    await click(container.querySelector(".settings-back")!);
    await addFromMenu();
    await click(trigger("ai-provider"));
    await pick("智谱");
    await click(trigger("ai-region"));
    await pick("国际（Z.AI）");
    expect(container.querySelector(".settings-footnote")).toBeNull();
    await click(trigger("ai-region"));
    await pick("中国大陆");
    expect(container.querySelector(".settings-footnote")?.textContent).toBe("保存后会自动补齐智谱 GLM-OCR 和智谱联网搜索，可在“模型和服务”中分别修改或删除。");
    await type(container.querySelector<HTMLInputElement>('[data-setting-id="ai-key"] input')!, "sk-zhipu");
    await click(button("保存"));
    await flush();
    expect(container.querySelector(".settings-save-notice")?.textContent).toBe("已保存智谱大模型，并自动补齐智谱 GLM-OCR 和智谱联网搜索。");
  });

  it("switches Bailian plans with the selected region and saves the plan's endpoint and model", async () => {
    const { chalkLee } = await mount();
    await type(container.querySelector<HTMLInputElement>(".settings-search input")!, "Token Plan");
    await click(Array.from(container.querySelectorAll(".settings-result")).find(item => item.querySelector("strong")?.textContent === "服务方案")!);
    await flush();
    expect(container.querySelector(".settings-flash")?.getAttribute("data-setting-id")).toBe("ai-bailian-plan");
    const field = (id: string) => container.querySelector<HTMLInputElement>(`[data-setting-id="${id}"] input`)!;
    const selected = (id: string) => container.querySelector<HTMLInputElement>(`[data-setting-id="${id}"] .app-select-input`)?.value
      ?? container.querySelector(`[data-setting-id="${id}"] .app-select-trigger`)!.textContent;
    const choose = async (id: string, label: string) => {
      await click(container.querySelector(`[data-setting-id="${id}"] .app-select-trigger`)!);
      await click(Array.from(container.querySelectorAll(".app-select-option")).find(option => option.textContent === label)!);
    };
    expect(selected("ai-provider")).toBe("阿里云百炼");
    expect(selected("ai-region")).toBe("中国大陆");
    expect(selected("ai-bailian-plan")).toBe("Token Plan");
    expect(field("ai-base-url").value).toBe("https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1");
    expect(await menu("ai-bailian-plan")).toEqual(["Token Plan", "按量付费"]);
    await pick("按量付费");
    expect(field("ai-base-url").value).toBe("https://dashscope.aliyuncs.com/compatible-mode/v1");
    await choose("ai-bailian-plan", "Token Plan");
    expect(selected("ai-provider")).toBe("阿里云百炼");
    expect(selected("ai-region")).toBe("中国大陆");
    expect(field("ai-name").value).toBe("阿里云百炼 qwen3.8-flash");
    expect(field("ai-base-url").value).toBe("https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1");
    expect(selected("ai-model")).toBe("qwen3.8-flash");
    await choose("ai-region", "国际");
    await choose("ai-bailian-plan", "按量付费");
    expect(selected("ai-region")).toBe("国际");
    expect(field("ai-base-url").value).toBe("https://dashscope-intl.aliyuncs.com/compatible-mode/v1");
    expect(selected("ai-model")).toBe("qwen3.8-flash");
    expect(field("ai-name").value).toBe("qwen3.8-flash");
    await type(field("ai-name"), "学校百炼");
    await choose("ai-bailian-plan", "Token Plan");
    expect(field("ai-name").value).toBe("学校百炼");
    await type(field("ai-key"), "sk-token-plan");
    await click(button("保存"));
    expect(chalkLee.saveAiService).toHaveBeenCalledWith(expect.objectContaining({ name: "学校百炼", provider: "bailian-token-plan",
      baseUrl: "https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1", models: ["qwen3.8-flash"], apiKey: "sk-token-plan" }));
  });

  it("adds Qianwen AI Platform separately from Bailian, switches the billing endpoint and requires the corresponding key", async () => {
    const { chalkLee } = await mount();
    await addFromMenu();
    await click(trigger("ai-provider"));
    expect(menuOptions().map(item => item.textContent)).toContain("阿里云百炼");
    expect(menuOptions().map(item => item.textContent)).not.toContain("千问AI平台 Token Plan");
    await pick("千问AI平台");
    const field = (id: string) => container.querySelector<HTMLInputElement>(`[data-setting-id="${id}"] input`)!;
    expect(trigger("ai-provider").textContent).toBe("千问AI平台");
    expect(trigger("ai-qianwen-plan").textContent).toBe("Token Plan");
    expect(field("ai-base-url").value).toBe("https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1");
    expect(field("ai-model").value).toBe("qwen3.8-flash");
    expect(field("ai-name").value).toBe("千问AI平台 qwen3.8-flash");
    expect(container.querySelector('[data-setting-id="ai-region"]')).toBeNull();
    expect(await menu("ai-qianwen-plan")).toEqual(["Token Plan", "按量付费"]);
    await pick("按量付费");
    expect(field("ai-base-url").value).toBe("https://maas.qianwenaiapi.com/compatible-mode/v1");
    await type(field("ai-key"), "sk-ws-test");
    await click(trigger("ai-qianwen-plan"));
    await pick("Token Plan");
    expect(field("ai-base-url").value).toBe("https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1");
    expect(field("ai-key").value).toBe("");
    expect(field("ai-name").value).toBe("千问AI平台 qwen3.8-flash");
    await click(trigger("ai-model"));
    await pick("qwen4-max");
    await type(field("ai-key"), "sk-sp-test");
    await click(button("保存"));
    expect(chalkLee.saveAiService).toHaveBeenCalledWith(expect.objectContaining({ provider: "qianwen-token-plan", api: "openai-completions", baseUrl: "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1", models: ["qwen4-max"], apiKey: "sk-sp-test" }));
  });

  it("defaults regional providers to China Mainland when chosen, without changing an existing international configuration", async () => {
    const chalkLee = api();
    chalkLee.listAiServices.mockResolvedValue({ ...services, services: [{ ...services.services[0], provider: "moonshot", baseUrl: "https://api.moonshot.ai/v1", name: "国际 Kimi", models: ["kimi-k3"] }] });
    await mount(chalkLee);
    await click(container.querySelector(".settings-service-row")!);
    expect(trigger("ai-region").textContent).toBe("国际");
    expect(button("保存").disabled).toBe(true);
    await click(container.querySelector(".settings-back")!);
    await addFromMenu();
    for (const provider of ["Kimi", "智谱", "MiniMax", "阿里云百炼", "火山方舟", "腾讯云 TokenHub", "硅基流动"]) {
      await click(trigger("ai-provider"));
      await pick(provider);
      expect(trigger("ai-region").textContent).toBe("中国大陆");
    }
  });

  it("keeps a shared regional model selected and preserves a typed name", async () => {
    await mount();
    await addFromMenu();
    const selected = (id: string) => container.querySelector<HTMLInputElement>(`[data-setting-id="${id}"] .app-select-input`)?.value
      ?? container.querySelector(`[data-setting-id="${id}"] .app-select-trigger`)!.textContent;
    const name = () => container.querySelector<HTMLInputElement>('[data-setting-id="ai-name"] input')!;
    const choose = async (id: string, label: string) => {
      await click(container.querySelector(`[data-setting-id="${id}"] .app-select-trigger`)!);
      await click(Array.from(container.querySelectorAll(".app-select-option")).find(option => option.textContent === label)!);
    };
    await choose("ai-provider", "火山方舟");
    await choose("ai-region", "中国大陆");
    expect(selected("ai-model")).toBe("deepseek-v4-1-flash-261017");
    expect(name().value).toBe("deepseek-v4-1-flash-261017");
    await choose("ai-model", "glm-5-3-flash-260828");
    await choose("ai-region", "国际（BytePlus）");
    expect(selected("ai-model")).toBe("glm-5-3-flash-260828");
    expect(name().value).toBe("glm-5-3-flash-260828");
    await click(container.querySelector('[data-setting-id="ai-model"] .app-select-trigger')!);
    const options = Array.from(container.querySelectorAll(".app-select-option")).map(option => option.textContent);
    expect(options).toContain("glm-5-3-flash-260828");
    expect(options).toContain("deepseek-v4-1-flash-261017");
    await click(Array.from(container.querySelectorAll(".app-select-option")).find(option => option.textContent === "glm-5-3-flash-260828")!);
    await type(name(), "学校方舟");
    await choose("ai-region", "中国大陆");
    expect(selected("ai-model")).toBe("glm-5-3-flash-260828");
    expect(name().value).toBe("学校方舟");
  });

  it("keeps an existing pay-as-you-go Bailian configuration on its saved plan", async () => {
    const chalkLee = api();
    chalkLee.listAiServices.mockResolvedValue({ ...services, services: [{ ...services.services[0], provider: "bailian", baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", name: "国际百炼", models: ["qwen3.8-flash"] }] });
    await mount(chalkLee);
    await click(container.querySelector(".settings-service-row")!);
    expect(trigger("ai-bailian-plan").textContent).toBe("按量付费");
    expect(trigger("ai-region").textContent).toBe("国际");
    expect(button("保存").disabled).toBe(true);
  });

  it("opens an existing Token Plan configuration under Bailian without changing its saved settings", async () => {
    const chalkLee = api();
    chalkLee.listAiServices.mockResolvedValue({ current: { serviceId: "token", model: "qwen3.8-flash" }, conversion: { serviceId: "token", model: "qwen3.8-flash" }, conversionFallback: false, conversionRequirements: "", reasoning: "default", reasoningLevels: ["default"], services: [{ id: "token", provider: "bailian-token-plan",
      name: "百炼套餐", baseUrl: "https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1", api: "openai-completions", models: ["qwen3.8-flash"], proxy: "direct", hasApiKey: true }] });
    await mount(chalkLee);
    await click(container.querySelector(".settings-service-row")!);
    expect(container.querySelector('[data-setting-id="ai-provider"] .app-select-trigger')?.textContent).toBe("阿里云百炼");
    expect(container.querySelector('[data-setting-id="ai-bailian-plan"] .app-select-trigger')?.textContent).toBe("Token Plan");
    expect(container.querySelector<HTMLInputElement>('[data-setting-id="ai-key"] input')!.value).toBe("••••••••••••");
    expect(button("保存").disabled).toBe(true);
    await type(container.querySelector<HTMLInputElement>('[data-setting-id="ai-name"] input')!, "百炼套餐改名");
    await click(button("保存"));
    expect(chalkLee.saveAiService).toHaveBeenCalledWith(expect.objectContaining({ id: "token", name: "百炼套餐改名", provider: "bailian-token-plan",
      baseUrl: "https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1", models: ["qwen3.8-flash"], apiKey: undefined }));
  });

  it("keeps an earlier generated name until the form changes, then follows the model until a name is typed", async () => {
    const chalkLee = api();
    const claude = { ...services.services[0], provider: "anthropic" as const, baseUrl: "https://api.anthropic.com", api: "anthropic-messages" as const };
    const initial: AiServicesView = { current: { serviceId: "auto", model: "claude-sonnet-5" }, conversion: { serviceId: "auto", model: "claude-sonnet-5" }, conversionFallback: false, conversionRequirements: "", reasoning: "default", reasoningLevels: ["default"], services: [
      { ...claude, id: "auto", name: "claude-sonnet-5-Anthropic", models: ["claude-sonnet-5"], nameIsCustom: false },
      { ...claude, id: "other", name: "claude-opus-5-5", models: ["claude-opus-5-5"] }
    ] };
    chalkLee.listAiServices.mockResolvedValue(initial);
    chalkLee.saveAiService.mockImplementation(async draft => ({ ...initial, savedId: "auto",
      services: [{ ...initial.services[0], ...draft, id: "auto" }, initial.services[1]] }));
    await mount(chalkLee);
    await click(container.querySelector(".settings-service-row")!);
    // Opening an existing configuration changes nothing, including its name.
    const name = () => container.querySelector<HTMLInputElement>('[data-setting-id="ai-name"] input')!;
    expect(name().value).toBe("claude-sonnet-5-Anthropic");
    expect(container.querySelector<HTMLInputElement>('[data-setting-id="ai-model"] input')?.value).toBe("claude-sonnet-5");
    expect(button("保存").disabled).toBe(true);
    const chooseModel = async (model: string) => {
      await click(container.querySelector('[data-setting-id="ai-model"] .app-select-trigger')!);
      await click(Array.from(container.querySelectorAll(".app-select-option")).find(option => option.textContent === model)!);
    };
    // On the model maker's own service the name is the model, numbered when another configuration has it.
    await chooseModel("claude-opus-5-5");
    expect(name().value).toBe("claude-opus-5-5 2");
    await click(button("保存"));
    expect(chalkLee.saveAiService).toHaveBeenLastCalledWith(expect.objectContaining({ name: "claude-opus-5-5 2", nameIsCustom: false }));
    // Typing even the current generated name means it must stay as the person's choice.
    await click(container.querySelector(".settings-service-row")!);
    await type(name(), name().value);
    expect(button("保存").disabled).toBe(false);
    await chooseModel("claude-sonnet-5-5");
    expect(name().value).toBe("claude-opus-5-5 2");
    await click(button("保存"));
    expect(chalkLee.saveAiService).toHaveBeenLastCalledWith(expect.objectContaining({ name: "claude-opus-5-5 2", nameIsCustom: true, models: ["claude-sonnet-5-5"] }));
  });

  it("saves a custom service with a manually entered model and chosen interface", async () => {
    const { chalkLee } = await mount();
    await addFromMenu();
    await click(container.querySelector('[data-setting-id="ai-provider"] .app-select-trigger')!);
    await click(Array.from(container.querySelectorAll(".app-select-option")).find(option => option.textContent === "自定义")!);
    const field = (id: string) => container.querySelector<HTMLInputElement>(`[data-setting-id="${id}"] input`)!;
    await type(field("ai-base-url"), "https://school.example.com/v1");
    await click(container.querySelector('[data-setting-id="ai-api"] .app-select-trigger')!);
    await click(Array.from(container.querySelectorAll(".app-select-option")).find(option => option.textContent === "Anthropic Messages")!);
    await type(field("ai-model"), "school-model-1");
    // Elsewhere the provider goes in front of the model.
    expect(field("ai-name").value).toBe("自定义 school-model-1");
    await type(field("ai-name"), "学校模型");
    await type(field("ai-model"), "school-model-2");
    expect(field("ai-name").value).toBe("学校模型");
    await click(button("保存"));
    expect(chalkLee.saveAiService).toHaveBeenCalledWith(expect.objectContaining({ provider: "custom", name: "学校模型", nameIsCustom: true,
      baseUrl: "https://school.example.com/v1", api: "anthropic-messages", models: ["school-model-2"] }));
  });

  it("adds a command-line tool with its own sign-in, converting only with one that takes pictures", async () => {
    const chalkLee = api();
    chalkLee.listAiServices.mockResolvedValue({ ...services, services: [...services.services,
      { id: "cli", provider: "claude-code", name: "Claude Code CLI", baseUrl: "", api: "openai-completions", models: ["default"], proxy: "direct", hasApiKey: false },
      { id: "doubao", provider: "doubao-cli", name: "豆包 CLI", baseUrl: "", api: "openai-completions", models: ["default"], proxy: "direct", hasApiKey: false },
      { id: "open", provider: "opencode", name: "OpenCode CLI", baseUrl: "", api: "openai-completions", models: ["default"], proxy: "direct", hasApiKey: false }] });
    await mount(chalkLee);
    // Its row is named after the tool, so it only adds its type, not the tool's own default model.
    const row = container.querySelector('[data-setting-id="service-cli"]')!;
    expect(row.querySelector(".settings-kind")?.textContent).toBe("AI 大模型");
    expect(row.querySelector("small")).toBeNull();
    await click(container.querySelector('[data-setting-id="ai-conversion-model"] .app-select-trigger')!);
    const choices = Array.from(container.querySelectorAll(".app-select-option")).map(option => option.textContent);
    expect(choices).toContain("Claude Code CLI");
    expect(choices).toContain("豆包 CLI");
    expect(choices).not.toContain("OpenCode CLI");
    await addFromMenu();
    // Command-line tools are AI models too, listed after the services that take a key.
    const providers = await menu("ai-provider");
    expect(providers.slice(0, 7)).toEqual(["DeepSeek", "Kimi", "智谱", "MiniMax", "OpenAI", "Anthropic", "Gemini"]);
    expect(Array.from(container.querySelectorAll(".app-select-group-label")).map(label => label.textContent)).toEqual(["模型服务", "命令行工具"]);
    expect(container.querySelector('.app-select-group[aria-label="模型服务"]')?.textContent).toContain("DeepSeek");
    expect(container.querySelector('.app-select-group[aria-label="模型服务"]')?.textContent).toContain("OpenRouter");
    expect(container.querySelector('.app-select-group[aria-label="命令行工具"]')?.textContent).toContain("Codex CLI");
    expect(providers).not.toContain("DeepSeek OCR");
    await click(Array.from(container.querySelectorAll(".app-select-option")).find(option => option.textContent === "Codex CLI")!);
    const field = (id: string) => container.querySelector<HTMLInputElement>(`[data-setting-id="${id}"] input`);
    expect(field("ai-key")).toBeNull();
    expect(field("ai-base-url")).toBeNull();
    expect(container.querySelector('[data-setting-id="ai-proxy"]')).toBeNull();
    expect(field("ai-model")!.placeholder).toBe("跟随 Codex 设置");
    expect(field("ai-name")!.value).toBe("Codex CLI");
    await type(field("ai-command")!, "/opt/tools/codex");
    await click(button("保存"));
    expect(chalkLee.saveAiService).toHaveBeenCalledWith(expect.objectContaining({ provider: "codex", name: "Codex CLI", models: [], command: "/opt/tools/codex" }));
  });

  it("supports themed right-click cut, copy, paste and select-all in AI model configuration inputs", async () => {
    let clipboardText = "sk-pasted-key\n";
    const copyText = vi.fn(async (text: string) => { clipboardText = text; });
    const readText = vi.fn(async () => clipboardText);
    const chalkLee = { ...api(), platform: "darwin", copyText, readText };
    await mount(chalkLee);
    await addFromMenu();
    await click(container.querySelector('[data-setting-id="ai-provider"] .app-select-trigger')!);
    await click(Array.from(container.querySelectorAll(".app-select-option")).find(option => option.textContent === "自定义")!);

    const keyInput = container.querySelector<HTMLInputElement>('[data-setting-id="ai-key"] input')!;
    const urlInput = container.querySelector<HTMLInputElement>('[data-setting-id="ai-base-url"] input')!;
    const contextMenu = async (input: HTMLInputElement, start?: number, end?: number) => {
      if (start !== undefined) Object.defineProperty(input, "selectionStart", { configurable: true, value: start });
      if (end !== undefined) Object.defineProperty(input, "selectionEnd", { configurable: true, value: end });
      const event = new window.Event("contextmenu", { bubbles: true, cancelable: true });
      Object.assign(event, { clientX: 320, clientY: 260 });
      await act(async () => { input.dispatchEvent(event); });
      await flush();
      return document.querySelector<HTMLElement>('[role="menu"]');
    };
    const item = (menuEl: HTMLElement, action: string) => menuEl.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!;

    // Password input disables cut and copy while allowing paste; newlines are stripped for single-line fields.
    let menuEl = await contextMenu(keyInput, 0, 0);
    expect(menuEl).not.toBeNull();
    expect(item(menuEl!, "cut").disabled).toBe(true);
    expect(item(menuEl!, "copy").disabled).toBe(true);
    expect(item(menuEl!, "paste").disabled).toBe(false);
    expect(item(menuEl!, "select-all").disabled).toBe(true);
    await click(item(menuEl!, "paste"));
    await flush();
    expect(keyInput.value).toBe("sk-pasted-key");

    // Revealing the key allows selecting and copying it from the context menu.
    await click(container.querySelector('[aria-label="显示 API Key"]')!);
    menuEl = await contextMenu(keyInput, 0, keyInput.value.length);
    expect(item(menuEl!, "copy").disabled).toBe(false);
    expect(item(menuEl!, "cut").disabled).toBe(false);
    expect(item(menuEl!, "select-all").disabled).toBe(false);
    await click(item(menuEl!, "copy"));
    await flush();
    expect(copyText).toHaveBeenLastCalledWith("sk-pasted-key");

    // Cutting removes the selected range and updates the clipboard, while an empty clipboard disables paste.
    await type(urlInput, "https://api.example.com/v1");
    menuEl = await contextMenu(urlInput, 8, 23);
    await click(item(menuEl!, "cut"));
    await flush();
    expect(copyText).toHaveBeenLastCalledWith("api.example.com");
    expect(urlInput.value).toBe("https:///v1");

    clipboardText = "";
    menuEl = await contextMenu(urlInput, 0, 0);
    expect(item(menuEl!, "paste").disabled).toBe(true);
  });

  it.each([
    ["codex", "Codex"], ["claude-code", "Claude Code"], ["codebuddy", "CodeBuddy"], ["doubao-cli", "豆包"],
    ["opencode", "OpenCode"], ["cursor", "Cursor"], ["qoder", "Qoder"]
  ])("refreshes %s models on open and supports picking a model or following the CLI", async (provider, name) => {
    const follow = `跟随 ${name} 设置`;
    const { chalkLee } = await mount();
    chalkLee.listAiModels.mockResolvedValueOnce(["fast-free", "fast"]).mockResolvedValueOnce(["pro"]);
    await addFromMenu();
    await menu("ai-provider"); await pick(`${name} CLI`);
    const input = container.querySelector<HTMLInputElement>('[data-setting-id="ai-model"] input')!;
    expect(input.value).toBe("");
    expect(chalkLee.listAiModels).not.toHaveBeenCalled();
    expect(await menu("ai-model")).toEqual([follow, "fast-free", "fast"]);
    await pick("fast");
    expect(input.value).toBe("fast");
    expect(await menu("ai-model")).toEqual([follow, "pro"]);
    expect(input.value).toBe("fast");
    await pick(follow);
    expect(input.value).toBe("");
    await click(button("保存"));
    expect(chalkLee.saveAiService).toHaveBeenCalledWith(expect.objectContaining({ provider, models: [] }));
  });

  it.each([["9", "Auto"], ["4", "Doubao 2.1 Turbo"]])("shows Doubao model %s by name and saves its numeric ID", async (id, label) => {
    const { chalkLee } = await mount();
    chalkLee.listAiModels.mockResolvedValue(["9", "seed-lite-7b", "4"]);
    const saved = { ...services, savedId: "doubao", services: [...services.services, {
      ...services.services[0], id: "doubao", provider: "doubao-cli" as const, name: `豆包 CLI ${label}`, baseUrl: "", models: [id], hasApiKey: false
    }] };
    chalkLee.saveAiService.mockResolvedValue(saved);
    const input = () => container.querySelector<HTMLInputElement>('[data-setting-id="ai-model"] input')!;
    await addFromMenu();
    await menu("ai-provider"); await pick("豆包 CLI");
    expect(await menu("ai-model")).toEqual(["跟随 豆包 设置", "Auto", "seed-lite-7b", "Doubao 2.1 Turbo"]);
    await pick(label);
    expect(input().value).toBe(label);
    await click(button("保存"));
    expect(chalkLee.saveAiService).toHaveBeenCalledWith(expect.objectContaining({ name: `豆包 CLI ${label}`, models: [id] }));
    await click(container.querySelector('[data-setting-id="service-doubao"]')!);
    expect(input().value).toBe(label);
    await menu("ai-model");
    expect(menuOptions().find(item => item.getAttribute("aria-selected") === "true")?.textContent).toBe(label);
  });

  it("offers command-line tools detected on this computer when adding a configuration", async () => {
    const { chalkLee } = await mount();
    chalkLee.detectAiClis.mockResolvedValueOnce([
      { provider: "claude-code", program: "/opt/tools/claude" },
      { provider: "qoder", program: "C:\\tools\\qoderclicn.cmd" }
    ]);
    await addFromMenu();

    const row = container.querySelector('[data-setting-id="ai-detected-clis"]')!;
    const choices = Array.from(row.querySelectorAll("button"));
    expect(choices.map(item => item.textContent)).toEqual(["Claude Code CLI/opt/tools/claude", "Qoder CLIC:\\tools\\qoderclicn.cmd"]);
    expect(choices.map(item => item.getAttribute("aria-pressed"))).toEqual(["false", "false"]);

    // The provider menu points out the tools it found.
    const labeled = await menu("ai-provider");
    expect(labeled.filter(item => item.includes("已检测到"))).toHaveLength(2);
    await click(trigger("ai-provider"));

    // Picking one sets its provider and fills where it is installed.
    await click(choices[1]);
    expect(choices[1].getAttribute("aria-pressed")).toBe("true");
    expect(trigger("ai-provider").textContent).toContain("Qoder CLI");
    expect(container.querySelector<HTMLInputElement>('[data-setting-id="ai-command"] input')!.value).toBe("C:\\tools\\qoderclicn.cmd");
    await click(button("保存"));
    expect(chalkLee.saveAiService).toHaveBeenCalledWith(expect.objectContaining({ provider: "qoder", command: "C:\\tools\\qoderclicn.cmd" }));
  });

  it("keeps a typed model when the configured CodeBuddy cannot return its list", async () => {
    const { chalkLee } = await mount();
    chalkLee.listAiModels.mockRejectedValueOnce(new Error("未能读取 CodeBuddy 的模型列表。"));
    await addFromMenu();
    await menu("ai-provider"); await pick("CodeBuddy CLI");
    await type(container.querySelector<HTMLInputElement>('[data-setting-id="ai-command"] input')!, "/tools/codebuddy");
    const input = container.querySelector<HTMLInputElement>('[data-setting-id="ai-model"] input')!;
    await type(input, "custom-vl");
    expect(await menu("ai-model")).toContain("未能读取列表，可手动填写");
    expect(chalkLee.listAiModels).toHaveBeenCalledWith(expect.objectContaining({ provider: "codebuddy", command: "/tools/codebuddy" }));
    expect(input.value).toBe("custom-vl");
    await click(button("保存"));
    expect(chalkLee.saveAiService).toHaveBeenCalledWith(expect.objectContaining({ provider: "codebuddy", models: ["custom-vl"] }));
  });

  it("allows typing a model ID directly on preset providers before entering an API key and still picking from suggestions", async () => {
    const { chalkLee } = await mount();
    await addFromMenu();
    await click(trigger("ai-provider"));
    await pick("千问AI平台");

    const modelInput = container.querySelector<HTMLInputElement>('[data-setting-id="ai-model"] input')!;
    const nameInput = container.querySelector<HTMLInputElement>('[data-setting-id="ai-name"] input')!;
    expect(modelInput.value).toBe("qwen3.8-flash");

    // Clicking opens the full list; typing filters suggestions and accepts any typed model ID without an API key.
    await click(modelInput);
    expect(menuOptions().map(item => item.textContent)).toContain("qwen4-max");
    await type(modelInput, "max");
    expect(menuOptions().map(item => item.textContent)).toEqual(["qwen4-max", "获取服务提供的模型"]);
    await type(modelInput, "qwen-custom-vl");
    expect(nameInput.value).toBe("千问AI平台 qwen-custom-vl");
    expect(chalkLee.listAiModels).not.toHaveBeenCalled();

    // Switching back to a suggested model from the dropdown still works.
    await click(trigger("ai-model"));
    expect(menuOptions().map(item => item.textContent)).toContain("qwen3.8-flash");
    await pick("qwen4-max");
    expect(modelInput.value).toBe("qwen4-max");

    // Typing a custom ID again and saving preserves the typed model ID.
    await type(modelInput, "qwen-custom-vl");
    await type(container.querySelector<HTMLInputElement>('[data-setting-id="ai-key"] input')!, "sk-qw");
    await click(button("保存"));
    expect(chalkLee.saveAiService).toHaveBeenCalledWith(expect.objectContaining({
      provider: "qianwen-token-plan", name: "千问AI平台 qwen-custom-vl", models: ["qwen-custom-vl"], apiKey: "sk-qw"
    }));
  });

  it("checks for updates in About, displays release notes and download actions, and dismisses the badge", async () => {
    const release = {
      version: "0.3.0",
      tagName: "v0.3.0",
      publishedAt: "2026-11-29T08:00:00Z",
      notes: "### 更新内容\n- 支持检查软件更新",
      releaseUrl: "https://github.com/seven0x16/chalklee/releases/tag/v0.3.0",
      downloadUrl: "https://github.com/seven0x16/chalklee/releases/download/v0.3.0/ChalkLee-0.3.0-mac-arm64.dmg",
      assetName: "ChalkLee-0.3.0-mac-arm64.dmg",
      assetSize: 142 * 1024 * 1024
    };
    const chalkLee = api();
    chalkLee.checkAppUpdate = vi.fn(async (): Promise<AppUpdateState> => ({ currentVersion: "0.1.0", status: "available", release }));
    chalkLee.dismissAppUpdate = vi.fn(async (version: string): Promise<AppUpdateState> => ({ currentVersion: "0.1.0", status: "available", release, dismissedVersion: version }));

    await mount(chalkLee);
    await click(button("关于"));
    await flush();

    expect(container.querySelector(".settings-nav-dot")).toBeNull();
    await click(button("检查更新"));
    await flush();

    expect(chalkLee.checkAppUpdate).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".settings-nav-dot")).not.toBeNull();
    expect(container.textContent).toContain("新版本 0.3.0");
    expect(container.textContent).toContain("支持检查软件更新");
    expect(container.textContent).toContain("ChalkLee-0.3.0-mac-arm64.dmg");

    await click(button("下载安装包"));
    expect(chalkLee.openAppUpdateDownload).toHaveBeenLastCalledWith("installer");
    await click(button("打开发布页"));
    expect(chalkLee.openAppUpdateDownload).toHaveBeenLastCalledWith("release");

    await click(button("项目地址"));
    expect(chalkLee.openProjectHome).toHaveBeenCalledTimes(1);

    await click(button("暂不提醒"));
    await flush();
    expect(chalkLee.dismissAppUpdate).toHaveBeenCalledWith("0.3.0");
    expect(container.querySelector(".settings-nav-dot")).toBeNull();
  });
});
