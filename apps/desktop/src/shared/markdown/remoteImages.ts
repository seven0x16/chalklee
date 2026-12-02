import type { WordDocument } from "@chalklee/word";

/** A downloaded picture, or why its address could not be read. */
export type RemoteImageResult = { mediaType: string; bytes: Uint8Array } | { error: string };

/** Downloads one web-address picture. The size and type limits live with the downloader. */
export type FetchRemoteImage = (url: string, signal: AbortSignal) => Promise<RemoteImageResult>;

/** Pictures one document downloads: a paper's worth of figures is worth waiting for, an image host is not. */
export const REMOTE_IMAGE_LIMIT = 60;
const PARALLEL_DOWNLOADS = 4;

export interface RemoteImageFailure { url: string; reason: string }
export interface ResolvedRemoteImages { downloaded: number; failures: RemoteImageFailure[] }

/** Pictures the reader kept as web addresses and whose bytes are still missing. */
export function pendingRemoteImages(document: WordDocument): { asset: number; url: string }[] {
  const pending: { asset: number; url: string }[] = [];
  for (const [asset, entry] of document.assets.entries()) if (entry.remote && !entry.bytes.length) pending.push({ asset, url: entry.remote });
  return pending;
}

function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason ?? new Error("已停止转换。"));
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason ?? new Error("已停止转换。"));
    signal.addEventListener("abort", abort, { once: true });
    promise.then(
      value => { signal.removeEventListener("abort", abort); resolve(value); },
      error => { signal.removeEventListener("abort", abort); reject(error); }
    );
  });
}

/**
 * Download every web-address picture in place, so the rest of the conversion reads ordinary assets.
 * A picture that fails keeps its address, which the importer prints as text: the document still opens, and
 * the teacher can see what is missing and where it came from.
 */
export async function resolveRemoteImages(
  document: WordDocument,
  fetchImage: FetchRemoteImage,
  signal: AbortSignal,
  options: { limit?: number } = {}
): Promise<ResolvedRemoteImages> {
  const limit = options.limit ?? REMOTE_IMAGE_LIMIT;
  const pending = pendingRemoteImages(document);
  const failures: RemoteImageFailure[] = [];
  const queue = pending.slice(0, limit);
  for (const over of pending.slice(limit)) failures.push({ url: over.url, reason: `单篇最多下载 ${limit} 张远程图片` });
  let downloaded = 0, next = 0;
  const download = async () => {
    for (;;) {
      signal.throwIfAborted();
      const item = queue[next++];
      if (!item) return;
      let result: RemoteImageResult;
      try { result = await abortable(fetchImage(item.url, signal), signal); }
      catch (error) {
        signal.throwIfAborted();
        result = { error: error instanceof Error ? error.message : "远程图片下载失败。" };
      }
      signal.throwIfAborted();
      if ("error" in result) { failures.push({ url: item.url, reason: result.error }); continue; }
      if (!result.bytes.length) { failures.push({ url: item.url, reason: "远程图片没有内容" }); continue; }
      document.assets[item.asset] = { bytes: result.bytes, mime: result.mediaType, remote: item.url };
      downloaded++;
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL_DOWNLOADS, queue.length) }, download));
  return { downloaded, failures };
}

/** What the teacher reads about pictures that stayed addresses. */
export function remoteImageWarnings(failures: RemoteImageFailure[]): string[] {
  if (!failures.length) return [];
  return [`有 ${failures.length} 张网络图片未能下载，已按原地址保留为图片说明，请对照原稿补充。`];
}
