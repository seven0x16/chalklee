import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { isPackaged: false, getAppPath: () => "/app", getPath: () => "/data" },
  shell: { openPath: vi.fn(async () => "") }
}));
vi.mock("../settings/ai", () => ({ getAiSettings: vi.fn(async () => ({ ready: true })) }));

import { LOCAL_REDRAW_MODEL_NOTICE, bundleCandidate, cacheCandidates, engineCandidates, missingEngineNotice } from "./redrawEngine";

const root = path.join("/", "resources", "skills", "image-redraw");
const folder = path.join("/", "data", "tex");

describe("where the LaTeX engine is looked for", () => {
  it("tries what the teacher configured, then the skill folder, then the folders they set up, then PATH", () => {
    const found = engineCandidates({ tectonic: "/opt/tex/tectonic" }, root, folder, { TECTONIC: "/from/env/tectonic" } as NodeJS.ProcessEnv);
    expect(found[0]).toBe("/opt/tex/tectonic");
    expect(found).toContain(path.join(root, "bin", process.platform === "win32" ? "tectonic.exe" : "tectonic"));
    expect(found).toContain(path.join(folder, "bin", process.platform === "win32" ? "tectonic.exe" : "tectonic"));
    expect(found).toContain("/from/env/tectonic");
    expect(found.at(-1)).toBe(process.platform === "win32" ? "tectonic.exe" : "tectonic");
  });

  it("asks nothing of the configuration: an empty one still names every default place", () => {
    const found = engineCandidates({}, root, folder, {} as NodeJS.ProcessEnv);
    expect(found.length).toBeGreaterThanOrEqual(3);
    expect(found).not.toContain(undefined);
  });
});

describe("where downloaded TeX packages may already be", () => {
  it("prefers the configured cache, then the folder offered in the notice", () => {
    const found = cacheCandidates({ cache: "/mine" }, root, folder, {} as NodeJS.ProcessEnv);
    expect(found[0]).toBe("/mine");
    expect(found[1]).toBe(path.join(folder, "cache"));
  });

  it("counts what tectonic itself would use, so a machine that compiled before needs no configuration", () => {
    const found = cacheCandidates({}, root, folder, { LOCALAPPDATA: "/roaming", HOME: "/home/tea", XDG_CACHE_HOME: "/xdg" } as NodeJS.ProcessEnv);
    // Since tectonic 0.15 this is where a Windows machine that has compiled really keeps its packages.
    expect(found).toContain(path.join("/roaming", "TectonicProject", "Tectonic", "cache"));
    expect(found).toContain(path.join("/roaming", "Tectonic"));
    expect(found).toContain(path.join("/roaming", "Tectonic", "Cache"));
    expect(found).toContain(path.join("/xdg", "Tectonic"));
    expect(found).toContain(path.join("/home/tea", "Library", "Caches", "Tectonic"));
    expect(found).toContain(path.join("/home/tea", ".cache", "Tectonic"));
  });

  it("takes a bundle from the configuration or from the folder the notice names", () => {
    expect(bundleCandidate({ bundle: "/b/bundle.tar" }, folder)).toBe("/b/bundle.tar");
    expect(bundleCandidate({}, folder)).toBe(path.join(folder, "bundle"));
  });
});

describe("what a teacher is told when the engine is missing", () => {
  const status = {
    installed: false, tectonic: null, version: null, cacheDir: null, cacheWarm: false,
    bundle: null, offline: false, folder, searched: [], notice: ""
  };

  it("says where to put the engine and where to put ctex, so no download is needed", () => {
    const notice = missingEngineNotice(status);
    expect(notice).toContain(path.join(folder, "bin"));
    expect(notice).toContain(path.join(folder, "cache"));
    expect(notice).toContain("不必联网");
  });

  it("does not pretend it fell back to the model", () => {
    const notice = missingEngineNotice(status);
    expect(notice).toContain("没有开始重绘");
    expect(notice).toContain("AI 重绘");
  });
});

describe("what a teacher is told when no model service is set up", () => {
  it("says the model is required, not optional, for this kind of drawing", () => {
    expect(LOCAL_REDRAW_MODEL_NOTICE).toContain("模型");
    expect(LOCAL_REDRAW_MODEL_NOTICE).toContain("TikZ");
  });

  it("names the way to improve a picture without any model", () => {
    expect(LOCAL_REDRAW_MODEL_NOTICE).toContain("清晰化");
  });
});
