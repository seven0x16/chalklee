import { prepareImport } from "./prepareImport";
import { renderPdfFigures } from "./pdfFigures";
import type { FetchRemoteImage } from "../../../shared/markdown/remoteImages";

/** Web-address pictures are downloaded by the main process: a page's images have no CORS grant to read. */
const fetchRemoteImage: FetchRemoteImage = async url => {
  const fetch = window.chalkLee.fetchRemoteImage;
  if (!fetch) return { error: "当前环境不能下载网络图片。" };
  try {
    const result = await fetch(url);
    return result.ok ? { mediaType: result.mediaType, bytes: new Uint8Array(result.data) } : { error: result.reason };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "网络图片下载失败。" };
  }
};

export function startConversionWorker() {
  const running = new Map<string, AbortController>();
  window.chalkLee.onConversionPreparation(async request => {
    if ("cancel" in request) { running.get(request.requestId)?.abort(); return; }
    const controller = new AbortController();
    running.set(request.requestId, controller);
    try {
      if ("figures" in request) {
        const figures = await renderPdfFigures(request.figures.data, request.figures.regions, controller.signal);
        window.chalkLee.reportConversionPreparation({ requestId: request.requestId, figures });
        return;
      }
      const input = await prepareImport(request.sourcePath, request.data, controller.signal,
        message => window.chalkLee.reportConversionPreparation({ requestId: request.requestId, message }), request.companions, request.splitRules, fetchRemoteImage);
      window.chalkLee.reportConversionPreparation({ requestId: request.requestId, input });
    } catch (error) {
      window.chalkLee.reportConversionPreparation({ requestId: request.requestId, error: error instanceof Error ? error.message : "原稿处理失败。" });
    } finally { running.delete(request.requestId); }
  });
  window.chalkLee.conversionPreparationReady();
}
