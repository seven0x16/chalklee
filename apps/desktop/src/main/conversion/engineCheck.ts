import type { RedrawEngineCheck } from "../../shared/contracts";
import { tikzDocument } from "../../shared/conversion/tikz";
import { forgetRedrawEngine, missingEngineNotice, redrawEngineStatus } from "./redrawEngine";
import { TIKZ_COMPILE_TIMEOUT_MS, TikzCompileError, compileTikzDocument } from "./tikzCompiler";

/**
 * A sample figure that uses what a redrawn one uses: Chinese labels through ctex (the heaviest download), maths from
 * amsmath/amssymb, an arrow tip from arrows.meta, and a coordinate from calc. If this compiles, a redrawn figure will.
 * It stays on primitives on purpose: a sample that failed over its own exotica would send a teacher hunting a fault
 * that is not there.
 */
export const ENGINE_SAMPLE_TIKZ = `\\begin{tikzpicture}[scale=1]
  \\draw[-{Latex}] (-0.6,0) -- (4.6,0) node[below left] {$x$};
  \\draw[-{Latex}] (0,-0.6) -- (0,3.2) node[below left] {$y$};
  \\draw[thick] (0,0) .. controls (1,2.2) and (3,2.2) .. (4.4,0.4);
  \\coordinate (A) at (1,0.9);
  \\coordinate (B) at (3.4,1.6);
  \\draw[densely dashed] (A) -- (B);
  \\fill ($(A)!0.5!(B)$) circle (1.5pt);
  \\node[below] at (1,-0.06) {$A$};
  \\node[right] at (3.4,1.6) {$B$};
  \\node[right] at (1.9,2.6) {$\\triangle ABC$ 中 $\\angle A=60^\\circ$};
  \\node at (2,-1.05) {图 1 曲线};
\\end{tikzpicture}`;

/**
 * The first sample on a machine with nothing cached downloads a whole TeX installation, Chinese fonts included — the
 * same wait the first real figure would bring, only asked for in advance and with nothing to lose if it fails.
 */
export const ENGINE_CHECK_TIMEOUT_MS = 600_000;

/** The check in flight, so a second click waits for the first answer instead of compiling the sample again. */
let running: Promise<RedrawEngineCheck> | null = null;

/**
 * Compile a sample figure here, without the model: whether local redrawing can work on this machine at all. It costs
 * nothing but time, and the wait is the point — a missing package surfaces now, not halfway through a figure the
 * teacher already paid the model to read.
 *
 * One at a time: two checks would compile into the same package cache at once, and the second adds nothing.
 */
export function checkRedrawEngine(): Promise<RedrawEngineCheck> {
  running ??= runCheck().finally(() => { running = null; });
  return running;
}

async function runCheck(): Promise<RedrawEngineCheck> {
  const status = await redrawEngineStatus();
  const engineName = status.version ? `tectonic ${status.version}` : status.tectonic ?? "";
  if (!status.installed || !status.tectonic) {
    return { ok: false, failure: "no-engine", message: missingEngineNotice(status), seconds: 0, engine: engineName, bytes: 0, cacheWarm: status.cacheWarm };
  }
  const startedAt = Date.now();
  try {
    const pdf = await compileTikzDocument(tikzDocument(ENGINE_SAMPLE_TIKZ), {
      tectonic: status.tectonic,
      ...(status.cacheDir ? { cacheDir: status.cacheDir } : {}),
      ...(status.bundle ? { bundle: status.bundle } : {}),
      offline: status.offline
    }, {
      signal: new AbortController().signal,
      timeoutMs: status.cacheWarm || status.bundle ? TIKZ_COMPILE_TIMEOUT_MS : ENGINE_CHECK_TIMEOUT_MS
    });
    const seconds = (Date.now() - startedAt) / 1000;
    // The sample has just fetched whatever it was missing, so the next status must not keep saying the cache is cold.
    forgetRedrawEngine();
    const after = await redrawEngineStatus();
    return {
      ok: true, failure: null, message: passedMessage(seconds, after.cacheWarm, after.modelReady),
      seconds, engine: after.version ? `tectonic ${after.version}` : engineName,
      bytes: pdf.byteLength, cacheWarm: after.cacheWarm
    };
  } catch (error) {
    const seconds = (Date.now() - startedAt) / 1000;
    const failed = error instanceof TikzCompileError
      ? error
      : new TikzCompileError("compile", error instanceof Error ? error.message : "原因不明。");
    return { ok: false, failure: failed.failure, message: failedMessage(failed), seconds, engine: engineName, bytes: 0, cacheWarm: status.cacheWarm };
  }
}

/** What passing means, and the half that passing cannot prove: the model is still what reads the figure. */
function passedMessage(seconds: number, cacheWarm: boolean, modelReady: boolean): string {
  const took = seconds < 1 ? "不到 1 秒" : `约 ${Math.round(seconds)} 秒`;
  return [
    `自检通过：示例图（中文标注、数学符号、箭头和曲线）编译成功，${took}。`,
    cacheWarm ? "需要的 TeX 宏包已经在这台电脑上，之后重绘不必联网。" : "这次下载的宏包没有留在本机缓存里，下次重绘可能还要下载。",
    modelReady ? "" : "还差一步：本地重绘要模型把图读成 TikZ，请先在「ChalkLee AI」里添加模型服务。"
  ].filter(Boolean).join("");
}

function failedMessage(error: TikzCompileError): string {
  if (error.failure === "timeout") {
    return "自检超时了。第一次自检要下载整套 TeX 宏包和中文字体，可能超过十分钟；已经下载的部分会留在本机，再点一次通常就能过。";
  }
  if (error.failure === "cancelled") return "自检已停止。";
  return `自检没有通过：${error.message}`;
}
