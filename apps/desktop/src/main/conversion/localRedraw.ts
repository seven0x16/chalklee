import type { ImportUnit } from "../../shared/conversion/types";
import { tikzDocument, tikzFromReply, tikzProblems } from "../../shared/conversion/tikz";
import { getAiCredentials } from "../settings/ai";
import { runImportAgent } from "./model";
import type { RedrawRequest } from "./redrawFigure";
import { LOCAL_REDRAW_MODEL_NOTICE, missingEngineNotice, redrawEngineStatus } from "./redrawEngine";
import { TikzCompileError, compileTikzDocument } from "./tikzCompiler";

/** A local figure may take longer than one the model draws directly: the first compile also fetches packages. */
const TIKZ_REDRAW_TIMEOUT_MS = 240_000;
/** The first figure on a machine with nothing cached downloads a whole TeX installation, fonts included. */
const FIRST_COMPILE_TIMEOUT_MS = 600_000;

/**
 * The same rules the image-redraw skill gives its figures, said as TikZ: measure the printed figure, draw it again
 * with sound mathematics, never guess a label, and keep the shape the page expects.
 */
export const TIKZ_REDRAW_PROMPT = `你是教材插图的排版工程师。用户给你一张图片，请用 LaTeX 的 TikZ 把这张图重画出来。

只输出一段 \\begin{tikzpicture}…\\end{tikzpicture}，不要导言区、不要 \\documentclass、不要 \\begin{document}，不要解释文字，不要 markdown 代码块。

绘制要求：
1. 只画看得清的内容。看不清的数字、字母、标注不要猜、不要编造；可以省略，并在末尾用一行 % 待确认：… 说明。
2. 坐标用厘米，整张图控制在 2–10 之间；图形宽高比与原图一致（偏差不超过 10%）。
3. 直线用 \\draw，圆用 circle，多边形用 -- cycle，虚线用 dashed 或 densely dashed，箭头用 -{Latex}。
4. 文字用 \\node，字号 \\small 或 \\footnotesize；刻度标签放在轴线外侧，任何标注不得压线。
5. 默认黑白线稿，线宽统一用 thin 或 semithick；不要阴影、渐变、图案填充。
6. 严禁使用：\\input、\\include、\\includegraphics、\\usepackage、\\write18、\\special、\\immediate 等任何读写文件或执行命令的写法。图形只能由线条、形状和文字构成。
7. 不要画原图的题号、页码、边框、水印和扫描噪点。
8. 数学符号直接写：$x^2$、$\\angle A$、$\\triangle ABC$、$\\sqrt{2}$、$\\neq$、$\\parallel$、$\\perp$。

几何自洽优先于像素忠实：原图若把图画错了（如抛物线只画一支、交点不对称、三条中线不共点），按数学关系画对。`;

/** Ask the configured model for the figure in TikZ, and keep only a drawing that is safe to compile. */
export async function redrawPictureAsTikz(request: RedrawRequest, signal: AbortSignal): Promise<string> {
  // Not configured is a setup problem, and the editor says so before this point; this is the answer when the model
  // was removed while a redraw was in flight, so it has to explain why local redrawing needs one at all.
  const credentials = await getAiCredentials("conversion").catch(error => {
    throw new Error(`${error instanceof Error ? error.message : "模型服务不可用。"}${LOCAL_REDRAW_MODEL_NOTICE}`);
  });
  const prompt = [
    request.hint ?? "",
    `原图 ${request.width}×${request.height} 像素，宽高比 ${(request.width / request.height).toFixed(3)}。`
  ].filter(Boolean).join("\n");
  const reply = await runImportAgent(credentials, prompt,
    [{ id: "figure", dataUrl: request.dataUrl, widthPt: request.width * .75, heightPt: request.height * .75 }] as ImportUnit["images"],
    signal, TIKZ_REDRAW_PROMPT, undefined, "redraw", "text");
  const tikz = tikzFromReply(reply);
  if (!tikz) throw new Error("模型没有返回可用的图形代码，请重试。");
  const problems = tikzProblems(tikz);
  if (problems.length) throw new Error(`重绘结果无法编译：${problems.slice(0, 2).join("；")}`);
  return tikz;
}

/** What a local redraw needs beyond the picture itself. */
export interface LocalRedrawOutcome {
  /** The compiled figure, one page of PDF. */
  pdf: Uint8Array;
  /** The engine that drew it, for the notice. */
  engine: string;
}

/**
 * Draw the picture again on this machine: the model writes TikZ, tectonic compiles it. Nothing is written to the
 * document here — the editor rasterizes the page and keeps it in place of the picture, so it stays one undo step.
 */
export async function redrawPictureLocally(request: RedrawRequest, signal: AbortSignal): Promise<LocalRedrawOutcome> {
  const status = await redrawEngineStatus();
  if (!status.installed || !status.tectonic) throw new TikzCompileError("no-engine", missingEngineNotice(status));
  const tikz = await redrawPictureAsTikz(request, AbortSignal.any([signal, AbortSignal.timeout(TIKZ_REDRAW_TIMEOUT_MS)]));
  const pdf = await compileTikzDocument(tikzDocument(tikz), {
    tectonic: status.tectonic,
    ...(status.cacheDir ? { cacheDir: status.cacheDir } : {}),
    ...(status.bundle ? { bundle: status.bundle } : {}),
    offline: status.offline
  }, { signal, timeoutMs: status.cacheWarm || status.bundle ? undefined : FIRST_COMPILE_TIMEOUT_MS });
  return { pdf, engine: status.version ? `tectonic ${status.version}` : status.tectonic };
}
