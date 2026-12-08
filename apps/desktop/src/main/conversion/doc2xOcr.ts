import { PDFDocument } from "@cantoo/pdf-lib";
import { setTimeout as delay } from "node:timers/promises";
import { OcrError, type OcrReference, type PageRecognizer } from "./ocrReference";
import { structuredOcrPage, type StructuredBlock } from "./structuredOcr";

const LABEL = "Doc2X";
/** An unpaid Doc2X account runs one parse at a time; pages wait here rather than collide on the same account. */
const PARSES_AT_ONCE = 1;
const RETRIES = 3;
const POLL_MS = 3000;
const PARSE_TIMEOUT = 15 * 60_000;
const KEY_TIMEOUT = 60_000;
const ACCOUNT_CODES = new Set(["unauthorized", "parse_quota_limit", "parse_task_limit_exceeded", "parse_concurrency_limit", "capability_concurrency_limit", "parse_status_not_found", "parse_history_not_found"]);
const RETRY_CODES = new Set(["parse_concurrency_limit", "capability_concurrency_limit"]);

export interface Doc2xConnection { apiKey: string; baseUrl: string; fetch?: typeof fetch }

/** Doc2X's base may be pasted with or without `/api/v2`; keep a reverse proxy's own path either way. */
export function doc2xUrl(baseUrl: string, path: string): string {
  let url: URL;
  try { url = new URL(baseUrl); } catch { throw new OcrError("Doc2X 服务地址无效。", true); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new OcrError("Doc2X 服务地址无效。", true);
  const clean = url.pathname.replace(/\/+$/, "");
  const root = /\/api\/v2$/i.test(clean) ? clean : /\/api$/i.test(clean) ? `${clean}/v2` : `${clean}/api/v2`;
  const relative = path.replace(/^\/api\/v2(?=\/|$)/i, "");
  const at = relative.indexOf("?");
  const pathname = at < 0 ? relative : relative.slice(0, at);
  url.pathname = `${root}${pathname.startsWith("/") ? pathname : `/${pathname}`}`;
  url.search = at < 0 ? "" : relative.slice(at);
  url.hash = "";
  return url.href;
}

/** One parse at a time per address; a connection test takes its turn too. */
const gates = new Map<string, { active: number; waiting: (() => void)[] }>();
function release(gate: { active: number; waiting: (() => void)[] }): void {
  const next = gate.waiting.shift();
  if (next) next(); else gate.active--;
}
async function takeTurn(baseUrl: string, signal: AbortSignal): Promise<() => void> {
  let gate = gates.get(baseUrl);
  if (!gate) gates.set(baseUrl, gate = { active: 0, waiting: [] });
  if (gate.active < PARSES_AT_ONCE) { gate.active++; return () => release(gate!); }
  return await new Promise<() => void>((resolve, reject) => {
    const start = () => {
      signal.removeEventListener("abort", cancel);
      // The finished task's slot passes straight to this one.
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

function serviceError(reply: any, apiKey: string): OcrError {
  const code = String(reply?.code ?? "");
  const raw = typeof reply?.detail === "string" ? reply.detail : typeof reply?.message === "string" ? reply.message : "";
  const detail = raw.split(apiKey).join("[已隐藏]").slice(0, 200);
  const withDetail = (message: string) => new OcrError(detail ? `${message}（${detail}）` : message, true);
  if (code === "unauthorized") return withDetail("Doc2X API Key 无效，请检查后重新填写。");
  if (code === "parse_quota_limit") return withDetail("Doc2X 剩余解析额度不足，请充值后重试。");
  if (code === "parse_task_limit_exceeded" || code === "parse_concurrency_limit" || code === "capability_concurrency_limit") return withDetail("Doc2X 已有任务在处理中，请稍后再试。");
  if (code === "parse_status_not_found" || code === "parse_history_not_found") return withDetail("Doc2X 找不到这个解析任务，请重新转换。");
  const reason = detail ? `（${detail}）` : code ? `（${code}）` : "";
  return new OcrError(`Doc2X 解析未完成${reason}。`);
}

function pngSize(image: Buffer): { width: number; height: number } {
  if (image.length < 24 || image.readUInt32BE(0) !== 0x89504e47 || image.toString("ascii", 12, 16) !== "IHDR") throw new OcrError("页面图像无效。");
  return { width: image.readUInt32BE(16), height: image.readUInt32BE(20) };
}

/** Doc2X accepts PDFs, so a scanned page is wrapped in a PDF of its own at its pixel size. */
async function onePagePdf(png: string, fileName: string): Promise<{ pdf: Buffer; size: { width: number; height: number } }> {
  const image = Buffer.from(png, "base64");
  const size = pngSize(image);
  try {
    const document = await PDFDocument.create({ updateMetadata: false });
    document.setTitle(fileName.replace(/\.png$/i, "") || "page");
    document.setCreator("ChalkLee");
    const embedded = await document.embedPng(image);
    const page = document.addPage([size.width, size.height]);
    page.drawImage(embedded, { x: 0, y: 0, width: size.width, height: size.height });
    return { pdf: Buffer.from(await document.save()), size };
  } catch {
    throw new OcrError("页面图像无法封装为 PDF。");
  }
}

const GROUPS = new Set(["FigureGroup", "TableGroup", "EquationGroup", "FootnoteGroup", "ReferenceGroup", "TOCGroup", "CodeGroup", "SideGroup"]);
function blockType(item: any): string | undefined {
  switch (item?.type) {
    case "Text": return item.attributes?.is_boilerplate ? "aside_text" : "text";
    case "Title": return "doc_title";
    case "Caption": return "figure_title";
    case "Figure": return "image";
    case "Table": return "table";
    case "Equation": return "display_formula";
    case "EquationNumber": case "Underline": return "text";
    case "Code": return "code";
    default: return GROUPS.has(item?.type) || /Group$/.test(String(item?.type ?? "")) || typeof item?.text !== "string" || !item.text.trim() ? undefined : "text";
  }
}

/** v3 layout blocks in reading order, with group containers left out: their children carry the words and boxes. */
export function doc2xBlocks(page: any): StructuredBlock[] {
  const items = page?.layout?.blocks;
  if (!Array.isArray(items)) throw new OcrError("Doc2X 没有返回带坐标的版面。");
  return items.map((item: any, index: number) => ({ item, index }))
    .filter(({ item }: { item: any }) => !GROUPS.has(item?.type) && !/Group$/.test(String(item?.type ?? "")))
    .sort((a: any, b: any) => (Number(a.item?.reading_order) - Number(b.item?.reading_order)) || a.index - b.index)
    .flatMap(({ item }: { item: any }) => {
      const box = item?.bbox;
      if (!Array.isArray(box) || box.length !== 4 || !box.every((n: unknown) => typeof n === "number" && Number.isFinite(n))) throw new OcrError("Doc2X 区域坐标无效。");
      const type = blockType(item);
      if (!type) return [];
      const html = type === "table" && typeof item.table_data?.html === "string" ? item.table_data.html : undefined;
      const text = html ?? (typeof item.text === "string" ? item.text : "");
      return [{ type, text, box }];
    });
}

/** One reference per page of a parse result, aligned with the sizes of the pages sent. */
export function doc2xReferences(result: unknown, sizes: readonly { width: number; height: number }[]): (OcrReference | undefined)[] {
  const pages = (result as any)?.pages;
  if (!Array.isArray(pages) || pages.length !== sizes.length) throw new OcrError("Doc2X 返回的页数与原稿不一致。");
  const inOrder = pages.every((page: any) => Number.isInteger(page?.page_idx)) ? [...pages].sort((a: any, b: any) => a.page_idx - b.page_idx) : pages;
  return sizes.map((fallback, index) => {
    try {
      const page = inOrder[index], width = Number(page?.page_width), height = Number(page?.page_height);
      // Doc2X gives its boxes in the result page's own coordinate space; fall back to the page sent when absent.
      const size = width > 0 && height > 0 ? { width, height } : fallback;
      return structuredOcrPage("doc2x", doc2xBlocks(page), size);
    }
    catch { return undefined; }
  });
}

/** Async PDF parse: preupload, upload bytes without the Key, then poll the v3 layout result. */
export class Doc2xPageRecognizer implements PageRecognizer {
  constructor(private readonly connection: Doc2xConnection) {}

  async recognize(png: string, fileName: string, signal: AbortSignal): Promise<OcrReference> {
    const { pdf, size } = await onePagePdf(png, fileName);
    const timeout = AbortSignal.timeout(PARSE_TIMEOUT);
    const taskSignal = AbortSignal.any([signal, timeout]);
    const done = await takeTurn(this.connection.baseUrl, taskSignal);
    try {
      const preuploaded = await this.api("/api/v2/parse/preupload", { method: "POST" }, taskSignal);
      const uid = preuploaded?.data?.uid, uploadUrl = preuploaded?.data?.url;
      if (typeof uid !== "string" || !uid || typeof uploadUrl !== "string" || !uploadUrl) throw new OcrError("Doc2X 没有返回上传地址。");
      await this.upload(uploadUrl, pdf, taskSignal);
      for (;;) {
        await delay(POLL_MS, undefined, { signal: taskSignal });
        const status = await this.api(`/api/v2/parse/status?uid=${encodeURIComponent(uid)}`, { method: "GET" }, taskSignal);
        const data = status?.data;
        if (data?.status === "failed") throw new OcrError(`Doc2X 未能解析这一页${typeof data.detail === "string" && data.detail ? `（${data.detail.slice(0, 200)}）` : ""}。`);
        if (data?.status === "success") {
          const [page] = doc2xReferences(data?.result, [size]);
          if (!page) throw new OcrError("Doc2X 没有识别出这一页的内容。");
          return page;
        }
        if (data?.status !== "processing") throw new OcrError("Doc2X 返回了未知的解析状态。");
      }
    } catch (error) {
      signal.throwIfAborted();
      if (timeout.aborted) throw new OcrError("Doc2X 等待解析结果超时。");
      throw error;
    } finally { done(); }
  }

  /** Preupload alone checks the Key and upload permission without starting a billed parse. */
  async check(_png: string, signal: AbortSignal): Promise<void> {
    const timeout = AbortSignal.timeout(KEY_TIMEOUT);
    const taskSignal = AbortSignal.any([signal, timeout]);
    await this.api("/api/v2/parse/preupload", { method: "POST" }, taskSignal);
  }

  private async api(path: string, init: RequestInit, signal: AbortSignal): Promise<any> {
    const target = doc2xUrl(this.connection.baseUrl, path);
    for (let waits = 0; ; waits++) {
      const headers = new Headers(init.headers);
      headers.set("Authorization", `Bearer ${this.connection.apiKey}`);
      let response: Response;
      try {
        response = await (this.connection.fetch ?? fetch)(target, { ...init, headers, redirect: "error", signal });
      } catch {
        signal.throwIfAborted();
        throw new OcrError("无法连接 Doc2X，请检查网络后重试。");
      }
      if (response.status === 429 && waits < RETRIES) {
        await response.body?.cancel();
        await delay(1000 * 2 ** waits, undefined, { signal });
        continue;
      }
      if (response.status === 401 || response.status === 403) throw new OcrError("Doc2X API Key 无效或服务未开通，请检查设置。", true);
      if (response.status === 429) throw new OcrError("Doc2X 请求过于频繁，请稍后再试。", true);
      if (!response.ok) throw new OcrError(`${LABEL} 请求失败（HTTP ${response.status}）。`);
      let reply: any;
      try { reply = await response.json(); }
      catch { signal.throwIfAborted(); throw new OcrError("Doc2X 返回了无法读取的结果。"); }
      if (reply?.code !== "success") {
        const code = String(reply?.code ?? "");
        if (RETRY_CODES.has(code) && waits < RETRIES) {
          await delay(1000 * 2 ** waits, undefined, { signal });
          continue;
        }
        throw serviceError(reply, this.connection.apiKey);
      }
      return reply;
    }
  }

  private async upload(url: string, pdf: Buffer, signal: AbortSignal): Promise<void> {
    let target: URL;
    try { target = new URL(url); } catch { throw new OcrError("Doc2X 返回了无效的上传地址。"); }
    if (!["http:", "https:"].includes(target.protocol) || target.username || target.password) throw new OcrError("Doc2X 返回了无效的上传地址。");
    let response: Response;
    try {
      // A signed URL carries its own authority; no API Key goes to it.
      response = await (this.connection.fetch ?? fetch)(target, { method: "PUT", body: new Uint8Array(pdf), redirect: "error", signal });
    } catch {
      signal.throwIfAborted();
      throw new OcrError("无法上传页面到 Doc2X，请检查网络后重试。");
    }
    if (!response.ok) throw new OcrError(`Doc2X 上传失败（HTTP ${response.status}）。`);
    await response.body?.cancel();
  }
}
