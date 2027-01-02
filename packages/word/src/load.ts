import type { WordBlock, WordDocument } from "./model";
import type { PreviewReply } from "./previewTransfer";
import { checkWsdSize } from "./wsd/limits";

/** One worker per open preview, terminated on success, failure, cancellation or timeout. Source bytes stay owned by the tab. */
export async function loadWord(data: ArrayBuffer, signal: AbortSignal, format: "word" | "wsd" = "word"): Promise<WordDocument> {
  if (signal.aborted) throw new DOMException("已关闭预览", "AbortError");
  const label = format === "wsd" ? "EE" : "Word";
  if (format === "wsd") checkWsdSize(data.byteLength);
  else if (data.byteLength > 64 * 1024 * 1024) throw new Error("目前支持 64 MB 以内的 Word 原稿。");
  if (typeof Worker === "undefined") {
    if (format === "wsd") return (await import("./wsd/document")).parseWsd(new Uint8Array(data));
    const { parseWord } = await import("./parse");
    return parseWord(new Uint8Array(data));
  }
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    let finished = false;
    const finish = (document?: WordDocument, error?: Error) => {
      if (finished) return; finished = true;
      clearTimeout(timer); signal.removeEventListener("abort", abort); worker.terminate();
      if (document) resolve(document); else reject(error);
    };
    const abort = () => finish(undefined, new DOMException("已关闭预览", "AbortError"));
    const timer = setTimeout(() => finish(undefined, new Error(`${label} 解析超时，请关闭后重试。`)), 60_000);
    signal.addEventListener("abort", abort, { once: true });
    const blocks: WordBlock[] = [];
    const incomplete = () => finish(undefined, new Error(`${label} 解析结果不完整，请关闭后重试。`));
    worker.onmessage = ({ data }: MessageEvent<PreviewReply>) => {
      if (finished) return;
      if ("offset" in data) {
        if (format !== "wsd" || data.offset !== blocks.length) return incomplete();
        blocks.push(...data.blocks);
        return;
      }
      if (!data.ok) return finish(undefined, new Error(data.message));
      const { document, counts } = data;
      if (counts || blocks.length) {
        if (!counts || counts.length !== document.sections.length ||
            counts.some(n => !Number.isSafeInteger(n) || n < 0) ||
            counts.reduce((n, count) => n + count, 0) !== blocks.length) return incomplete();
        let offset = 0;
        for (const [i, section] of document.sections.entries()) {
          section.blocks = blocks.slice(offset, offset + counts[i]);
          offset += counts[i];
        }
      }
      finish(document);
    };
    worker.onerror = () => finish(undefined, new Error(`${label} 解析进程意外退出，请关闭后重试。`));
    worker.onmessageerror = () => finish(undefined, new Error(`${label} 解析结果未能读取。`));
    try {
      const copy = data.slice(0);
      worker.postMessage(format === "wsd" ? { wsd: copy } : copy, [copy]);
    } catch (error) { finish(undefined, error instanceof Error ? error : new Error(`未能开始 ${label} 解析。`)); }
  });
}
