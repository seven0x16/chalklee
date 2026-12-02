import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./redrawEngine", () => ({
  redrawEngineStatus: vi.fn(),
  forgetRedrawEngine: vi.fn(),
  missingEngineNotice: vi.fn(() => "把 tectonic 放进 bin 目录")
}));
vi.mock("./tikzCompiler", async importOriginal => ({ ...await importOriginal<typeof import("./tikzCompiler")>(), compileTikzDocument: vi.fn() }));

import { tikzProblems } from "../../shared/conversion/tikz";
import { ENGINE_CHECK_TIMEOUT_MS, ENGINE_SAMPLE_TIKZ, checkRedrawEngine } from "./engineCheck";
import { forgetRedrawEngine, redrawEngineStatus } from "./redrawEngine";
import { TikzCompileError, compileTikzDocument } from "./tikzCompiler";

const status = {
  installed: true, tectonic: "tectonic", version: "0.17.0", cacheDir: "/cache", cacheWarm: false,
  bundle: null, offline: false, folder: "/tex", searched: [], notice: "", modelReady: true, modelNotice: ""
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(redrawEngineStatus).mockResolvedValue(status);
  vi.mocked(compileTikzDocument).mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
});

describe("checking the LaTeX engine without the model", () => {
  it("compiles a sample that passes the same rules a model's drawing has to pass", () => {
    expect(tikzProblems(ENGINE_SAMPLE_TIKZ)).toEqual([]);
    // The packages a redrawn figure leans on are the ones the sample has to exercise.
    expect(ENGINE_SAMPLE_TIKZ).toContain("\\triangle");
    expect(ENGINE_SAMPLE_TIKZ).toContain("{Latex}");
    expect(ENGINE_SAMPLE_TIKZ).toContain("图 1");
  });

  it("says where to put the engine when there is none, and compiles nothing", async () => {
    vi.mocked(redrawEngineStatus).mockResolvedValue({ ...status, installed: false, tectonic: null });
    const result = await checkRedrawEngine();
    expect(result).toMatchObject({ ok: false, failure: "no-engine", message: "把 tectonic 放进 bin 目录", seconds: 0 });
    expect(compileTikzDocument).not.toHaveBeenCalled();
  });

  it("compiles the sample and then reports the cache as warm, so the next figure starts without downloading", async () => {
    vi.mocked(redrawEngineStatus)
      .mockResolvedValueOnce(status)
      .mockResolvedValue({ ...status, cacheWarm: true });
    const result = await checkRedrawEngine();
    expect(result.ok).toBe(true);
    expect(result.bytes).toBe(4);
    expect(result.engine).toBe("tectonic 0.17.0");
    expect(result.cacheWarm).toBe(true);
    expect(result.message).toContain("自检通过");
    expect(result.message).toContain("不必联网");
    const source = vi.mocked(compileTikzDocument).mock.calls[0][0];
    expect(source).toContain("\\usepackage{ctex}");
    expect(source).toContain(ENGINE_SAMPLE_TIKZ);
    // Nothing is cached yet, so the first sample is allowed the long wait a whole TeX installation needs.
    expect(vi.mocked(compileTikzDocument).mock.calls[0][2]).toMatchObject({ timeoutMs: ENGINE_CHECK_TIMEOUT_MS });
    expect(forgetRedrawEngine).toHaveBeenCalled();
  });

  it("hands back the engine's own words when the compile fails", async () => {
    vi.mocked(compileTikzDocument).mockRejectedValue(
      new TikzCompileError("missing-resource", "这台电脑的 TeX 资源里缺少图形需要的文件。! Font \\CJKfont not found"));
    const result = await checkRedrawEngine();
    expect(result).toMatchObject({ ok: false, failure: "missing-resource", bytes: 0 });
    expect(result.message).toBe("自检没有通过：这台电脑的 TeX 资源里缺少图形需要的文件。! Font \\CJKfont not found");
  });

  it("tells the teacher a timeout is worth a second click", async () => {
    vi.mocked(compileTikzDocument).mockRejectedValue(new TikzCompileError("timeout", "编译这张图超时了。"));
    const result = await checkRedrawEngine();
    expect(result).toMatchObject({ ok: false, failure: "timeout" });
    expect(result.message).toContain("再点一次");
  });

  it("does not compile twice when the button is pressed again while a check runs", async () => {
    let release: (value: Uint8Array) => void = () => {};
    vi.mocked(compileTikzDocument).mockReturnValue(new Promise(resolve => { release = resolve; }));
    const first = checkRedrawEngine();
    const second = checkRedrawEngine();
    release(new Uint8Array([1, 2]));
    const [one, two] = await Promise.all([first, second]);
    expect(compileTikzDocument).toHaveBeenCalledTimes(1);
    expect(one).toBe(two);
    // The next click starts a fresh check rather than being handed the finished one.
    await checkRedrawEngine();
    expect(compileTikzDocument).toHaveBeenCalledTimes(2);
  });
});
