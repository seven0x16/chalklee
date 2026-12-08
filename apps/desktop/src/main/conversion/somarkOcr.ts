import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { OcrError, type OcrReference, type PageRecognizer } from "./ocrReference";
import { structuredOcrPage, type StructuredBlock } from "./structuredOcr";

const LABEL = "SoMark";
/** SoMark allows four requests a second per account; three concurrent pages leave room for a connection test. */
const PAGES_AT_ONCE = 3;
const RETRIES = 3;
const TIMEOUT = 180_000;
const ACCOUNT_CODES = new Set([1107, 1108, 1123]);
const RATE_CODES = new Set([1101, 1124]);

export interface SoMarkConnection { apiKey: string; baseUrl: string; fetch?: typeof fetch }

/** The account keeps one small queue per address; a retry or a connection test passes through it too. */
const gates = new Map<string, { active: number; waiting: (() => void)[] }>();
function release(gate: { active: number; waiting: (() => void)[] }): void {
  const next = gate.waiting.shift();
  if (next) next(); else gate.active--;
}
async function takeTurn(baseUrl: string, signal: AbortSignal): Promise<() => void> {
  let gate = gates.get(baseUrl);
  if (!gate) gates.set(baseUrl, gate = { active: 0, waiting: [] });
  if (gate.active < PAGES_AT_ONCE) { gate.active++; return () => release(gate!); }
  return await new Promise<() => void>((resolve, reject) => {
    const start = () => {
      signal.removeEventListener("abort", cancel);
      // The finished task's slot passes straight to this one; active stays at the limit.
      resolve(() => release(gate!));
    };
    const cancel = () => {
      const at = gate!.waiting.indexOf(start);
      if (at >= 0) gate!.waiting.splice(at, 1);
      reject(signal.reason);
    };
    gate!.waiting.push(start);
    signal.addEventListener("abort", cancel, { once: true });
  });
}

/** Accepts the documented base URL with `/api/v1`, its domain alone, and a full `/parse/sync` address. */
export function somarkUrl(baseUrl: string): string {
  let url: URL;
  try { url = new URL(baseUrl); } catch { throw new OcrError("SoMark 服务地址无效。", true); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new OcrError("SoMark 服务地址无效。", true);
  const path = url.pathname.replace(/\/+$/, "");
  url.pathname = /\/parse\/sync$/i.test(path) ? path
    : /\/api\/v1$/i.test(path) ? `${path}/parse/sync`
      : /\/api$/i.test(path) ? `${path}/v1/parse/sync` : `${path}/api/v1/parse/sync`;
  url.search = "";
  url.hash = "";
  return url.href;
}

/** Built by hand: a proxied Chromium session does not take FormData bodies. */
function multipart(parts: { name: string; value: Buffer | string; fileName?: string; contentType?: string }[]) {
  const boundary = `chalklee-${randomUUID()}`;
  const body = Buffer.concat([
    ...parts.flatMap(part => [
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"${part.fileName
        ? `; filename="${part.fileName.replace(/["\r\n]/g, "_")}"\r\nContent-Type: ${part.contentType ?? "application/octet-stream"}` : ""}\r\n\r\n`),
      Buffer.isBuffer(part.value) ? part.value : Buffer.from(part.value), Buffer.from("\r\n")
    ]),
    Buffer.from(`--${boundary}--\r\n`)
  ]);
  return { body, type: `multipart/form-data; boundary=${boundary}` };
}

const codeOf = (reply: any) => {
  const code = Number(reply?.code);
  return Number.isFinite(code) ? code : -1;
};
function serviceError(reply: any, apiKey: string): OcrError {
  const code = codeOf(reply), message = typeof reply?.message === "string" ? reply.message.split(apiKey).join("[已隐藏]").slice(0, 200) : "";
  const detail = message ? `（${message}）` : "";
  if (code === 1107) return new OcrError(`SoMark API Key 无效，请检查后重新填写。${detail}`, true);
  if (code === 1108) return new OcrError(`SoMark 没有有效套餐，请先购买套餐。${detail}`, true);
  if (code === 1123) return new OcrError(`SoMark 套餐剩余页数不足，请充值后重试。${detail}`, true);
  if (code === 1101 || code === 1124) return new OcrError("SoMark 请求过于频繁，请稍后再试。");
  if (code === 1104 || code === 1106 || code === 1111 || code === 1118 || code === 1132 || code === 1140
    || code === 1141 || code === 1142) return new OcrError(`SoMark 无法解析这一页${detail || `（${code}）`}。`);
  return detail ? new OcrError(`SoMark 解析未完成${detail}。`) : new OcrError(`SoMark 解析未完成（${code >= 0 ? code : "未知错误"}）。`);
}

/**
 * The JSON output's blocks, in the transcript's scale. SoMark gives corners in page pixels, unlike MinerU 4.x's
 * 0..1 boxes; `structuredOcrPage` turns them into whole-page 0..1000 bounds.
 */
export function somarkBlocks(value: unknown): { blocks: StructuredBlock[]; size: { width: number; height: number } } {
  let json = value as any;
  const output = json?.data?.result?.outputs?.json;
  if (typeof output === "string") {
    try { json = JSON.parse(output); } catch { throw new OcrError("SoMark 返回的版面无法读取。"); }
  } else json = output;
  const pages = json?.pages;
  if (!Array.isArray(pages) || pages.length !== 1) throw new OcrError("SoMark 返回的页数与原稿不一致。");
  const page = pages[0];
  const size = { width: Number(page?.page_size?.w ?? page?.page_size?.width), height: Number(page?.page_size?.h ?? page?.page_size?.height) };
  if (!(size.width > 0 && size.height > 0)) throw new OcrError("SoMark 页面尺寸无效。");
  const items = page?.blocks;
  if (!Array.isArray(items)) throw new OcrError("SoMark 没有返回带坐标的版面。");
  const blocks: StructuredBlock[] = [];
  for (const item of items) {
    const box = item?.bbox;
    if (!Array.isArray(box) || box.length !== 4 || !box.every((n: unknown) => typeof n === "number" && Number.isFinite(n))) throw new OcrError("SoMark 区域坐标无效。");
    const kind = typeof item.type === "string" ? item.type : "";
    const text = typeof item.content === "string" ? item.content : "";
    const type = kind === "title" && Number(item.title_level) > 1 ? "paragraph_title"
      : TYPES[kind] ?? (text.trim() ? "text" : "image");
    blocks.push({ type, text, box });
    // SoMark attaches a figure's or table's caption to the block, sometimes with its own box.
    for (const caption of Array.isArray(item.captions) ? item.captions : []) {
      const captionText = typeof caption?.content === "string" ? caption.content : typeof caption?.text === "string" ? caption.text : "";
      if (!captionText.trim()) continue;
      const captionBox = Array.isArray(caption?.bbox) && caption.bbox.length === 4 && caption.bbox.every((n: unknown) => typeof n === "number" && Number.isFinite(n)) ? caption.bbox : box;
      blocks.push({ type: type === "image" || kind === "figure" || kind === "chart" ? "figure_title" : "text", text: captionText, box: captionBox });
    }
  }
  return { blocks, size };
}

const TYPES: Record<string, string> = {
  title: "doc_title", sub_title: "paragraph_title", paragraph_title: "paragraph_title",
  text: "text", paragraph: "text", content: "text", option: "text", blank: "text", catalog: "text", catalog_item: "text",
  code: "code", code_block: "code", reference: "reference_content", footnote: "footnote",
  image: "image", figure: "image", chart: "image", qr_code: "image",
  table: "table", formula: "display_formula", equation: "display_formula", math: "display_formula", inline_formula: "inline_formula",
  header: "header", footer: "footer", page_number: "number", page: "number",
  sidebar: "aside_text", aside_text: "aside_text", seal: "seal", chemical_formula: "text", chemical_equation: "text",
  // SoMark's element names, for services that answer in Chinese.
  "标题": "doc_title", "文字段": "text", "图片": "image", "图例": "figure_title", "表格": "table", "表例": "text",
  "公式": "display_formula", "页眉": "header", "页脚": "footer", "侧边栏": "aside_text", "脚注": "footnote",
  "目录": "text", "目录条目": "text", "选项": "text", "代码段": "code", "填空空白": "text", "参考文献": "reference_content",
  "二维码": "image", "印章": "seal", "化学结构式": "text", "化学方程式": "text"
};

/** One page at a time through SoMark's synchronous parse, then into ChalkLee's neutral page reference. */
export class SoMarkPageRecognizer implements PageRecognizer {
  constructor(private readonly connection: SoMarkConnection) {}

  async recognize(png: string, fileName: string, signal: AbortSignal): Promise<OcrReference> {
    const { blocks, size } = await this.parse(png, fileName, signal);
    return structuredOcrPage("somark", blocks, size);
  }

  /** A connection test only needs a successful parse: its small test image need not contain readable words. */
  async check(png: string, signal: AbortSignal): Promise<void> {
    await this.parse(png, "chalklee-ocr-test.png", signal);
  }

  private async parse(png: string, fileName: string, signal: AbortSignal) {
    const image = Buffer.from(png, "base64");
    const name = fileName.replace(/[\\/:\p{Cc}]/gu, "_") || "page.png";
    const form = multipart([
      { name: "api_key", value: this.connection.apiKey },
      { name: "output_formats", value: "json" },
      { name: "element_formats", value: JSON.stringify({ image: "none", formula: "latex", table: "html", cs: "image" }) },
      { name: "feature_config", value: JSON.stringify({
        enable_text_cross_page: false, enable_table_cross_page: false, enable_title_level_recognition: true,
        enable_inline_image: false, enable_table_image: true, enable_image_understanding: false,
        enable_image_ocr: false, keep_header_footer: false
      }) },
      { name: "file", value: image, fileName: name, contentType: "image/png" }
    ]);
    const timeout = AbortSignal.timeout(TIMEOUT);
    const taskSignal = AbortSignal.any([signal, timeout]);
    const done = await takeTurn(this.connection.baseUrl, taskSignal);
    try {
      for (let waits = 0; ; waits++) {
        let response: Response;
        try {
          response = await (this.connection.fetch ?? fetch)(somarkUrl(this.connection.baseUrl), {
            method: "POST", body: form.body, redirect: "error", headers: { "Content-Type": form.type }, signal: taskSignal
          });
        } catch {
          signal.throwIfAborted();
          if (timeout.aborted) throw new OcrError("SoMark 识别超时。");
          throw new OcrError("无法连接 SoMark，请检查网络后重试。");
        }
        if (response.status === 429 && waits < RETRIES) {
          await response.body?.cancel();
          await delay(1000 * 2 ** waits, undefined, { signal: taskSignal });
          continue;
        }
        if (response.status === 401 || response.status === 403) throw new OcrError("SoMark API Key 无效或服务未开通，请检查设置。", true);
        if (!response.ok) throw new OcrError(`${LABEL} 请求失败（HTTP ${response.status}）。`);
        let reply: any;
        try { reply = await response.json(); }
        catch { signal.throwIfAborted(); throw new OcrError("SoMark 返回了无法读取的结果。"); }
        if (RATE_CODES.has(codeOf(reply)) && waits < RETRIES) {
          await delay(1000 * 2 ** waits, undefined, { signal: taskSignal });
          continue;
        }
        if (codeOf(reply) !== 0) throw serviceError(reply, this.connection.apiKey);
        return somarkBlocks(reply);
      }
    } catch (error) {
      signal.throwIfAborted();
      if (timeout.aborted) throw new OcrError("SoMark 等待解析结果超时。");
      throw error;
    } finally { done(); }
  }
}
