import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../settings/ai", () => ({ getAiCredentials: vi.fn(async () => ({})) }));
vi.mock("./model", () => ({ runImportAgent: vi.fn() }));
vi.mock("./redrawEngine", () => ({
  redrawEngineStatus: vi.fn(),
  missingEngineNotice: vi.fn(() => "把 ctex 放进 cache 目录"),
  LOCAL_REDRAW_MODEL_NOTICE: "本地重绘要先用模型把这张图读成 TikZ 代码。"
}));
vi.mock("./tikzCompiler", async importOriginal => ({ ...await importOriginal<typeof import("./tikzCompiler")>(), compileTikzDocument: vi.fn() }));

import { runImportAgent } from "./model";
import { redrawEngineStatus } from "./redrawEngine";
import { compileTikzDocument } from "./tikzCompiler";
import { redrawPictureLocally } from "./localRedraw";

const picture = { dataUrl: "data:image/png;base64,iVBORw0KGgo=", width: 400, height: 300 };
const signal = new AbortController().signal;
const drawing = "\\begin{tikzpicture}\\draw (0,0)--(2,1);\\end{tikzpicture}";

const status = {
  installed: true, tectonic: "tectonic", version: "0.17.0", cacheDir: "/cache", cacheWarm: true,
  bundle: null, offline: false, folder: "/tex", searched: [], notice: "", modelReady: true, modelNotice: ""
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(redrawEngineStatus).mockResolvedValue(status);
  vi.mocked(compileTikzDocument).mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
});

describe("redrawing on this machine", () => {
  it("writes the drawing itself, then hands the wrapped document to the engine", async () => {
    vi.mocked(runImportAgent).mockResolvedValue(`画好了：\n\`\`\`latex\n${drawing}\n\`\`\``);
    const result = await redrawPictureLocally(picture, signal);
    expect(result.pdf).toEqual(new Uint8Array([37, 80, 68, 70]));
    expect(result.engine).toBe("tectonic 0.17.0");
    const source = vi.mocked(compileTikzDocument).mock.calls[0][0];
    expect(source).toContain("\\documentclass[tikz,border=2pt]{standalone}");
    expect(source).toContain(drawing);
    expect(vi.mocked(compileTikzDocument).mock.calls[0][1]).toMatchObject({ tectonic: "tectonic", cacheDir: "/cache", offline: false });
  });

  it("stops before asking the model anything when the machine has no engine", async () => {
    vi.mocked(redrawEngineStatus).mockResolvedValue({ ...status, installed: false, tectonic: null });
    await expect(redrawPictureLocally(picture, signal)).rejects.toThrow("把 ctex 放进 cache 目录");
    expect(runImportAgent).not.toHaveBeenCalled();
    expect(compileTikzDocument).not.toHaveBeenCalled();
  });

  it("refuses a reply that is not a drawing", async () => {
    vi.mocked(runImportAgent).mockResolvedValue("这张图我看不清，无法重绘。");
    await expect(redrawPictureLocally(picture, signal)).rejects.toThrow("模型没有返回可用的图形代码");
    expect(compileTikzDocument).not.toHaveBeenCalled();
  });

  it("refuses a drawing that could do more than draw", async () => {
    vi.mocked(runImportAgent).mockResolvedValue("\\begin{tikzpicture}\\draw (0,0)--(1,1);\\input{/etc/passwd}\\end{tikzpicture}");
    await expect(redrawPictureLocally(picture, signal)).rejects.toThrow("无法编译");
    expect(compileTikzDocument).not.toHaveBeenCalled();
  });
});
