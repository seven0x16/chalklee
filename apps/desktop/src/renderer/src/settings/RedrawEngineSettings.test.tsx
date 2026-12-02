import { act } from "react";
import type { Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RedrawEngineCheck, RedrawEngineStatus } from "../../../shared/contracts";

// React decides how to detect typing when react-dom loads, so the DOM must exist first.
const { window, document } = parseHTML('<html><body></body></html>');
Object.assign(document, { oninput: null });
vi.stubGlobal("window", window);
vi.stubGlobal("document", document);
const { createRoot } = await import("react-dom/client");
const { RedrawEngineSettings } = await import("./RedrawEngineSettings");

let root: Root;
let container: HTMLElement;

const status = (overrides: Partial<RedrawEngineStatus> = {}): RedrawEngineStatus => ({
  installed: true, tectonic: "/tex/bin/tectonic", version: "0.17.0", cacheDir: "/tex/cache", cacheWarm: true,
  bundle: null, offline: false, folder: "/tex", searched: ["/tex/bin/tectonic"], notice: "",
  modelReady: true, modelNotice: "", ...overrides
});
const passed = (overrides: Partial<RedrawEngineCheck> = {}): RedrawEngineCheck => ({
  ok: true, failure: null, message: "自检通过：示例图编译成功，约 7 秒。", seconds: 7,
  engine: "tectonic 0.17.0", bytes: 7968, cacheWarm: true, ...overrides
});

const api = (engine = status()) => ({
  redrawEngine: vi.fn(async () => engine),
  checkRedrawEngine: vi.fn(async () => passed()),
  openRedrawTexFolder: vi.fn(async () => undefined)
});

const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
const click = (element: Element) => act(async () => { element.dispatchEvent(new window.Event("click", { bubbles: true })); });
const button = (text: string) => Array.from(container.querySelectorAll("button")).find(item => item.textContent?.trim() === text)!;
const row = (id: string) => container.querySelector(`[data-setting-id="${id}"]`)!;

async function mount(engine?: RedrawEngineStatus) {
  const chalkLee = api(engine);
  Object.assign(window, { chalkLee });
  act(() => root.render(<RedrawEngineSettings />));
  await flush();
  return chalkLee;
}

beforeEach(() => {
  // The elapsed-seconds counter ticks outside act, so React needs to know the environment expects updates.
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

describe("the local engine's settings", () => {
  it("says which engine was found, where it lives, and whether the model half is set up", async () => {
    await mount();
    expect(row("redraw-engine-state").textContent).toContain("tectonic 0.17.0");
    expect(row("redraw-engine-state").textContent).toContain("不必联网");
    expect(row("redraw-engine-model").textContent).toContain("已配置");
    expect(row("redraw-engine-folder").textContent).toContain("/tex");
  });

  it("points at the folder when there is no engine, and at the model when that half is missing", async () => {
    await mount(status({ installed: false, tectonic: null, version: null, cacheWarm: false, modelReady: false, modelNotice: "本地重绘要先用模型把这张图读成 TikZ 代码。" }));
    expect(row("redraw-engine-state").textContent).toContain("未安装");
    expect(row("redraw-engine-state").textContent).toContain("把可执行文件放进下面的目录");
    expect(row("redraw-engine-model").textContent).toContain("未配置");
    expect(row("redraw-engine-model").textContent).toContain("TikZ");
  });

  it("runs the check, shows what it found, and reads the engine again afterwards", async () => {
    const chalkLee = await mount();
    await click(button("开始自检"));
    await flush();
    expect(chalkLee.checkRedrawEngine).toHaveBeenCalledTimes(1);
    expect(row("redraw-engine-check").textContent).toContain("自检通过");
    expect(row("redraw-engine-check").querySelector(".settings-check-ok")).not.toBeNull();
    // The sample may have warmed the cache, so the row must not keep the answer it had before the check.
    expect(chalkLee.redrawEngine).toHaveBeenCalledTimes(2);
  });

  it("shows a failing check as an alert, in the engine's own words", async () => {
    const chalkLee = await mount();
    chalkLee.checkRedrawEngine.mockResolvedValue(passed({ ok: false, failure: "missing-resource", bytes: 0, message: "自检没有通过：缺少 ctex。" }));
    await click(button("开始自检"));
    await flush();
    expect(row("redraw-engine-check").querySelector("[role='alert']")?.textContent).toContain("缺少 ctex");
    expect(row("redraw-engine-check").querySelector(".settings-check-ok")).toBeNull();
  });

  it("says a long check is still working rather than looking hung, and cannot be started twice", async () => {
    const chalkLee = await mount();
    let release: (value: RedrawEngineCheck) => void = () => {};
    chalkLee.checkRedrawEngine.mockReturnValue(new Promise(resolve => { release = resolve; }));
    await click(button("开始自检"));
    expect(button("正在自检…").disabled).toBe(true);
    expect(row("redraw-engine-check").textContent).toContain("正在编译示例图");
    release(passed());
    await flush();
    expect(button("开始自检").disabled).toBe(false);
    expect(row("redraw-engine-check").textContent).toContain("自检通过");
  });
});
