import { session } from "electron";

/** The formats the rest of the pipeline can decode; the same list the editor accepts from disk. */
const MEDIA_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml"]);
const EXTENSIONS: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml"
};

/** One picture from a converted document: a page's figure, not a photo library. */
export const REMOTE_IMAGE_MAX_BYTES = 25 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 15_000;
// Some hosts answer only a browser's own client; this is a browser's, not a claim about who is calling.
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

/** Downloads run in their own session: no site's cookie, no site's cache, nothing kept afterwards. */
let downloadSession: Electron.Session | null = null;
const remoteSession = () => (downloadSession ??= session.fromPartition("chalklee-remote-images"));

/** Only a web address is read here; `file:` and `data:` pictures never reach the network. */
export function remoteImageAddress(raw: unknown): URL {
  const text = String(raw ?? "").trim();
  if (!text) throw new Error("图片地址为空。");
  let url: URL;
  try { url = new URL(text); } catch { throw new Error("图片地址不是有效的网址。"); }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("只支持 http 与 https 两种图片地址。");
  return url;
}

/** A host's declared type, or the address's own file name when it declares nothing usable. */
export function remoteImageMediaType(declared: string | null, pathname: string): string | undefined {
  const type = (declared ?? "").split(";")[0].trim().toLowerCase();
  if (MEDIA_TYPES.has(type)) return type;
  const extension = pathname.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
  return extension ? EXTENSIONS[extension] : undefined;
}

export interface DownloadedRemoteImage { mediaType: string; data: Uint8Array }

/** Read one picture whole, refusing a server that sends more than a picture should be. */
export async function downloadRemoteImage(raw: string, signal?: AbortSignal, timeoutMs = DOWNLOAD_TIMEOUT_MS): Promise<DownloadedRemoteImage> {
  const url = remoteImageAddress(raw);
  const scoped = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
  let response: Response;
  try {
    response = await remoteSession().fetch(url.href, {
      redirect: "follow", signal: scoped,
      headers: { Accept: "image/*", "User-Agent": USER_AGENT }
    });
  } catch (error) {
    if (scoped.aborted && !signal?.aborted) throw new Error("图片下载超时。");
    throw error instanceof Error ? error : new Error("图片下载失败。");
  }
  if (!response.ok) throw new Error(`图片服务器返回 ${response.status}。`);
  const mediaType = remoteImageMediaType(response.headers.get("content-type"), url.pathname);
  if (!mediaType) throw new Error("地址指向的不是受支持的图片（PNG、JPG、GIF、WebP、SVG）。");
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > REMOTE_IMAGE_MAX_BYTES) throw new Error("图片超过 25 MB。");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("图片没有内容。");
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > REMOTE_IMAGE_MAX_BYTES) { await reader.cancel().catch(() => undefined); throw new Error("图片超过 25 MB。"); }
    chunks.push(value);
  }
  if (!total) throw new Error("图片没有内容。");
  const data = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.byteLength; }
  return { mediaType, data };
}
