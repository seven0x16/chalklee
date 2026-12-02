import type { ImportUnit } from "../../shared/conversion/types";
import { figureSvgFromReply, figureSvgIssues } from "../../shared/conversion/redrawFigure";
import { getAiCredentials } from "../settings/ai";
import { runImportAgent } from "./model";

/** A figure that took longer than this is not worth waiting for on a page. */
const REDRAW_TIMEOUT_MS = 180_000;

/**
 * The redraw instruction follows what the image-redraw skill learned: measure the printed figure, draw it again
 * with mathematically sound relationships, and never guess a label that cannot be read.
 */
export const FIGURE_REDRAW_PROMPT = `你是教材插图的排版工程师。用户给你一张图片，请把它重画成一段 SVG 矢量图。

只输出一个完整的 <svg>…</svg>，不要解释文字，不要 markdown 代码块。

绘制要求：
1. 根元素必须带 viewBox，宽高比与原图一致（偏差不超过 10%）。
2. 坐标轴、直线、箭头、圆、多边形用 line、polyline、path、circle 绘制；虚线用 stroke-dasharray。
3. 文字一律用 <text>，在 viewBox 坐标系内字号不小于 11；刻度标签避开轴线，标注与线条留出间隙，任何文字不得压线。
4. 只画看得清的内容。看不清的数字、字母、标注不要猜、不要编造；可以省略，并在末尾用一行 <!-- 待确认：… --> 说明。
5. 默认黑白线稿，线条粗细统一（stroke-width 约 1.2–2），不要阴影、渐变、纹理、模糊。
6. 严禁出现：<script>、任何 on… 事件属性、<foreignObject>、<image>、href 或 src 引用、CSS 的 url()、@import。图形只能由基本形状和文字构成。
7. 不要画原图的题号、页码、边框、水印和扫描噪点。
8. 数学符号直接写字符：x²、∠A、△ABC、√2、≠、∥、⊥。

几何自洽优先于像素忠实：原图若把图画错了（如抛物线只画一支、交点不对称、三条中线不共点），按数学关系画对。`;

export interface RedrawRequest { dataUrl: string; width: number; height: number; hint?: string }

/** IPC input is untrusted: keep a picture of bounded size and an ordinary image type. */
export function redrawRequest(value: unknown): RedrawRequest {
  const item = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const dataUrl = String(item.dataUrl ?? "");
  if (!/^data:image\/(?:png|jpeg|webp|gif);base64,[a-zA-Z0-9+/=]+$/.test(dataUrl)) throw new Error("图片数据无效。");
  if (dataUrl.length > 28 * 1024 * 1024) throw new Error("图片太大，请先裁剪后再重绘。");
  const width = Math.round(Number(item.width)), height = Math.round(Number(item.height));
  if (!(width > 0 && height > 0 && width <= 20_000 && height <= 20_000)) throw new Error("图片尺寸无效。");
  const hint = typeof item.hint === "string" ? item.hint.trim().slice(0, 200) : "";
  return { dataUrl, width, height, ...(hint ? { hint } : {}) };
}

/** Ask the configured model to draw the picture again as a vector, and keep only a drawing fit for the page. */
export async function redrawPictureAsSvg(request: RedrawRequest, signal: AbortSignal): Promise<string> {
  const credentials = await getAiCredentials("conversion");
  const scoped = AbortSignal.any([signal, AbortSignal.timeout(REDRAW_TIMEOUT_MS)]);
  const prompt = [
    request.hint ?? "",
    `原图 ${request.width}×${request.height} 像素，宽高比 ${(request.width / request.height).toFixed(3)}。`
  ].filter(Boolean).join("\n");
  const reply = await runImportAgent(credentials, prompt,
    [{ id: "figure", dataUrl: request.dataUrl, widthPt: request.width * .75, heightPt: request.height * .75 }] as ImportUnit["images"],
    scoped, FIGURE_REDRAW_PROMPT, undefined, "redraw", "text");
  const svg = figureSvgFromReply(reply);
  if (!svg) throw new Error("模型没有返回可用的图形，请重试。");
  const issues = figureSvgIssues(svg, { width: request.width, height: request.height });
  if (issues.length) throw new Error(`重绘结果不适合直接使用：${issues.slice(0, 2).join("；")}`);
  return svg;
}
