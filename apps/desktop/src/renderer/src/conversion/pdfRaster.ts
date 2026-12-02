import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = workerUrl;

/** How long the page's longest side is drawn: about 430 DPI for a figure standing on a page. */
export const RASTER_LONG_EDGE = 1800;
/** A one-line formula compiles to a page a few points wide; blowing that up forever adds no detail. */
const MAX_SCALE = 12;

/** The scale that gives a page this many pixels on its longest side. */
export function pageRasterScale(widthPt: number, heightPt: number, longEdge = RASTER_LONG_EDGE) {
  const longest = Math.max(widthPt, heightPt);
  if (!(longest > 0)) throw new Error("这一页没有尺寸，无法生成图片。");
  return Math.min(MAX_SCALE, longEdge / longest);
}

/** The little of a canvas this needs, so a test can stand in for one. */
export interface RasterCanvas {
  width: number;
  height: number;
  getContext(id: "2d"): unknown;
  toDataURL(type?: string): string;
}

/**
 * The first page of a PDF as PNG bytes — how a redrawn figure comes back from LaTeX, which makes pages rather
 * than pictures. The page is drawn once, at print size, and the document is torn down whatever happens.
 */
export async function pdfPagePng(
  pdf: Uint8Array,
  options: { signal?: AbortSignal; longEdge?: number; createCanvas?: () => RasterCanvas } = {}
): Promise<Uint8Array> {
  const task = getDocument({ data: pdf.slice() });
  const abort = () => { void task.destroy(); };
  options.signal?.addEventListener("abort", abort, { once: true });
  const canvas = (options.createCanvas ?? (() => document.createElement("canvas") as unknown as RasterCanvas))();
  try {
    const document_ = await task.promise;
    if (options.signal?.aborted) throw new Error("已取消重绘。");
    const page = await document_.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const scale = pageRasterScale(base.width, base.height, options.longEdge);
    const viewport = page.getViewport({ scale });
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("无法绘制这一页。");
    await page.render({
      canvas: canvas as unknown as HTMLCanvasElement,
      canvasContext: context as CanvasRenderingContext2D,
      viewport
    }).promise;
    const url = canvas.toDataURL("image/png");
    const comma = url.indexOf(",");
    if (!url.startsWith("data:image/png") || comma < 0) throw new Error("这一页没能转成图片。");
    return bytesFromBase64(url.slice(comma + 1));
  } finally {
    options.signal?.removeEventListener("abort", abort);
    await task.destroy().catch(() => undefined);
  }
}

/** Base64 to bytes, without assuming a Node global. */
export function bytesFromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
