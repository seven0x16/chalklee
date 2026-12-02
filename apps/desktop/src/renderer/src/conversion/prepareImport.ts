import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { importAppearance } from "../../../shared/conversion/importDocument";
import type { PreparedImport } from "../../../shared/conversion/types";
import type { SplitRules } from "../../../shared/conversion/splitRules";
import { extractPdfFigures } from "./pdfImages";
import { extractPdfNativeText, pdfNativeGeometry } from "./pdfNativeText";
import { importPdfPageImageScale, importPdfPageSize, pdfTextLayerThin } from "../../../shared/conversion/pdfPage";
import { clipPdfPageBounds, detectPdfSpread, type PdfSourceRegion } from "../../../shared/conversion/pdfSpread";
import { measurePdfColumns, pdfDocumentColumnCount, type PdfPageColumns } from "../../../shared/conversion/pdfColumns";
import { chalkLeeColumnLayout } from "../../../shared/document/columnLayout";
import { hasVisibleImagePixels } from "../../../shared/conversion/imageVisibility";

import { parseMarkdownDocument } from "../../../shared/markdown/document";
import { pendingRemoteImages, remoteImageWarnings, resolveRemoteImages, type FetchRemoteImage } from "../../../shared/markdown/remoteImages";
import { parseLatexDocument } from "../../../shared/latex/document";
import { prepareStructuredImport, prepareWordImport, type ImportWordImage } from "../../../shared/conversion/prepareWord";

GlobalWorkerOptions.workerSrc = workerUrl;

export async function prepareImport(sourcePath: string, data: ArrayBuffer, signal: AbortSignal, progress: (message: string) => void, companions?: Record<string, Uint8Array>, splitRules?: SplitRules, fetchImage?: FetchRemoteImage): Promise<PreparedImport> {
  if (data.byteLength > 100 * 1024 * 1024) throw new Error("单篇转换目前支持最大 100 MB 的文档，请先拆分原稿。");
  const sourceHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data))).map(byte => byte.toString(16).padStart(2, "0")).join("");
  const result: PreparedImport = { sourcePath, sourceHash, page: importAppearance().page, units: [], warnings: [], ...(splitRules ? { splitRules } : {}) };
  const check = () => signal.throwIfAborted();
  if (/\.pdf$/i.test(sourcePath)) {
    const task = getDocument({ data: data.slice(0) });
    const abort = () => { void task.destroy(); };
    signal.addEventListener("abort", abort, { once: true });
    try {
      const pdf = await task.promise;
      if (pdf.numPages > 120) throw new Error("单篇转换目前支持最多 120 页，请先拆分这份文档。");
      const pageColumns: (PdfPageColumns | undefined)[] = [];
      let spreadSheet = false;
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        check();
        progress(`正在准备第 ${pageNumber} / ${pdf.numPages} 页`);
        const page = await pdf.getPage(pageNumber);
        const original = page.getViewport({ scale: 1 });
        const paper = importPdfPageSize(original.width, original.height);
        if (pageNumber === 1) result.page = {
          ...result.page, size: paper.size, orientation: paper.orientation,
          ...(paper.size === "custom" ? { widthPt: paper.widthPt, heightPt: paper.heightPt } : {})
        };
        if (pageNumber === 1 && paper.normalized) result.warnings.push("原稿纸张尺寸异常，已按 A4 排版；原稿和识别图像保持原样。");
        const viewport = page.getViewport({ scale: importPdfPageImageScale(original.width, original.height) });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext("2d")!;
        await page.render({ canvas, canvasContext: context, viewport }).promise;
        check();
        const text = await page.getTextContent();
        const textRuns = text.items.flatMap(item => {
          if (!("str" in item) || !item.str.trim()) return [];
          const [vx] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
          const w = Math.abs((item.width ?? 0) * viewport.scale);
          return w > 0 ? [{ left: vx, right: vx + w, text: item.str }] : [];
        });
        // Only scans are split, a scanner's hidden text layer being no text to read from. A page with a text layer,
        // such as an A3 exam in two columns, keeps it whole: its words are read from the layer, which the halves would not carry.
        const geometry = await pdfNativeGeometry(page);
        const scanned = pdfTextLayerThin(textRuns.map(run => run.text).join("")) || geometry.fullPageImage && geometry.invisibleText;
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        const spread = scanned ? detectPdfSpread(pixels, canvas.width, canvas.height, { widthPt: original.width, heightPt: original.height, textRuns }) : undefined;
        const extractedFigures = await extractPdfFigures(page, pageNumber, signal);
        if (spread) {
          // A landscape two-page spread splits into two portrait pages, each read on its own and laid out again side by
          // side on the sheet they were printed on; a sheet printed on one half only is that half alone.
          if (pageNumber === 1) spreadSheet = true;
          const { split } = spread;
          const halves = spread.halves.map(suffix => ({
            suffix,
            label: spread.halves.length === 1 ? `第 ${pageNumber} 页` : `第 ${pageNumber} 页（${suffix === "left" ? "左" : "右"}）`,
            region: (suffix === "left" ? [0, 0, split, 1] : [split, 0, 1 - split, 1]) as PdfSourceRegion
          }));
          for (const half of halves) {
            check();
            const [rx, ry, rw, rh] = half.region;
            pageColumns.push(measurePdfColumns(pixels, canvas.width, canvas.height, { fromX: rx * canvas.width, toX: (rx + rw) * canvas.width }));
            const halfWidthPt = original.width * rw, halfHeightPt = original.height * rh;
            const halfPaper = importPdfPageSize(halfWidthPt, halfHeightPt);
            const halfScale = importPdfPageImageScale(halfWidthPt, halfHeightPt);
            const halfCanvas = document.createElement("canvas");
            halfCanvas.width = Math.max(1, Math.ceil(halfWidthPt * halfScale));
            halfCanvas.height = Math.max(1, Math.ceil(halfHeightPt * halfScale));
            const halfViewport = page.getViewport({
              scale: halfScale,
              offsetX: -rx * original.width * halfScale,
              offsetY: -ry * original.height * halfScale
            });
            await page.render({ canvas: halfCanvas, canvasContext: halfCanvas.getContext("2d")!, viewport: halfViewport }).promise;
            const unitId = `page_${pageNumber}_${half.suffix}`;
            const halfFigures = extractedFigures.flatMap(image => {
              const clipped = image.pageBounds ? clipPdfPageBounds(image.pageBounds, half.region) : undefined;
              if (!clipped) return [];
              return [{
                ...image,
                id: `${image.id}_${half.suffix}`,
                pageBounds: clipped,
                widthPt: image.widthPt * halfPaper.imageScale,
                heightPt: image.heightPt * halfPaper.imageScale
              }];
            });
            const halfText = text.items.flatMap(item => {
              if (!("str" in item)) return [];
              const [vx] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
              const center = (vx + Math.abs((item.width ?? 0) * viewport.scale) / 2) / canvas.width;
              return center >= rx && center <= rx + rw ? [`${item.str}${item.hasEOL ? "\n" : " "}`] : [];
            }).join("");
            result.units.push({
              id: unitId,
              label: half.label,
              page: pageNumber,
              sourceRegion: half.region,
              scanned: true,
              blocks: [],
              text: halfText,
              images: [
                { id: unitId, dataUrl: halfCanvas.toDataURL("image/png"), widthPt: halfWidthPt * halfPaper.imageScale, heightPt: halfHeightPt * halfPaper.imageScale },
                ...halfFigures
              ]
            });
            halfCanvas.width = halfCanvas.height = 1;
          }
        } else {
          pageColumns.push(measurePdfColumns(pixels, canvas.width, canvas.height));
          const images = [{ id: `page_${pageNumber}`, dataUrl: canvas.toDataURL("image/png"), widthPt: original.width, heightPt: original.height }, ...extractedFigures]
            .map(image => ({ ...image, widthPt: image.widthPt * paper.imageScale, heightPt: image.heightPt * paper.imageScale }));
          const pdfText = extractPdfNativeText(text, geometry, pageNumber, images.filter(image => image.id !== `page_${pageNumber}`));
          result.units.push({
            id: `page_${pageNumber}`, label: `第 ${pageNumber} 页`, page: pageNumber, blocks: [],
            text: text.items.map(item => "str" in item ? `${item.str}${item.hasEOL ? "\n" : " "}` : "").join(""),
            pdfText,
            ...(scanned ? { scanned: true } : {}),
            images
          });
        }
        canvas.width = canvas.height = 1;
        page.cleanup();
      }
      // Laid out in the columns the original is printed in, as on its paper: a two-column workbook page in two, an A3
      // exam in three. A spread's sheet holds the columns of both its pages, as a landscape A4 of two pages in two columns
      // each is printed in four.
      const columnCount = Math.min(pdfDocumentColumnCount(pageColumns) * (spreadSheet ? 2 : 1), chalkLeeColumnLayout(result.page).maxCount);
      if (columnCount > 1) result.page = { ...result.page, columnCount };
    } finally {
      signal.removeEventListener("abort", abort);
      await task.destroy();
    }
    return result;
  }

  check();
  const readImage: ImportWordImage = async (asset, width, height, role) => {
    // A LaTeX picture saved as PDF: draw its first page at about 300 DPI.
    if (asset.mime === "application/pdf") {
      const rendered = await renderPdfPicture(asset.bytes, signal);
      return { ...rendered, widthPt: width !== undefined ? width * .75 : rendered.widthPt, heightPt: height !== undefined ? height * .75 : rendered.heightPt, ...(role ? { role } : {}) };
    }
    const url = URL.createObjectURL(new Blob([Uint8Array.from(asset.bytes)], { type: asset.mime }));
    try {
      const image = new Image(); image.src = url;
      await image.decode(); check();
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d")!;
      if (role === "formula-preview") { context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height); }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      // Inspect at original resolution: downsampling can erase a small real mark.
      if (scale === 1 && role !== "formula-preview" && !hasVisibleImagePixels(context.getImageData(0, 0, canvas.width, canvas.height).data)) return null;
      return { dataUrl: canvas.toDataURL("image/png"), widthPt: (width ?? image.naturalWidth) * .75, heightPt: (height ?? image.naturalHeight) * .75, ...(role ? { role } : {}) };
    } finally { URL.revokeObjectURL(url); }
  };
  if (/\.tex$/i.test(sourcePath)) {
    progress("正在提取 LaTeX 的文字、公式、图片和表格");
    const contentWidthPx = (595.28 - result.page.marginsPt.left - result.page.marginsPt.right) / .75;
    return prepareStructuredImport(result, parseLatexDocument({ main: new Uint8Array(data), files: companions ?? {} }, signal, { contentWidthPx }), signal, readImage);
  }
  if (/\.(md|markdown)$/i.test(sourcePath)) {
    progress("正在提取 Markdown 的文字、公式、图片和表格");
    // Pictures written as web addresses become the paper's own pictures once downloaded; a reader without a
    // downloader keeps the text form, as a preview should not reach the network.
    const document = parseMarkdownDocument(data, signal, { keepRemoteImages: fetchImage !== undefined });
    if (fetchImage) {
      const pending = pendingRemoteImages(document).length;
      if (pending) {
        progress(`正在下载 ${pending} 张网络图片`);
        const { downloaded, failures } = await resolveRemoteImages(document, fetchImage, signal);
        if (downloaded) progress(`已下载 ${downloaded} 张网络图片`);
        result.warnings.push(...remoteImageWarnings(failures));
      }
    }
    return prepareStructuredImport(result, document, signal, readImage);
  }
  progress("正在提取 Word 的文字、公式、图片和表格");
  return prepareWordImport(result, data, signal, readImage);
}

/** First page of a PDF picture as a PNG, at about 300 DPI (at most 2400 px on the long side). */
async function renderPdfPicture(bytes: Uint8Array, signal: AbortSignal): Promise<{ dataUrl: string; widthPt: number; heightPt: number }> {
  const task = getDocument({ data: bytes.slice() });
  const abort = () => { void task.destroy(); };
  signal.addEventListener("abort", abort, { once: true });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const original = page.getViewport({ scale: 1 });
    const scale = Math.min(300 / 72, 2400 / Math.max(original.width, original.height));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    await page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport }).promise;
    signal.throwIfAborted();
    const dataUrl = canvas.toDataURL("image/png");
    canvas.width = canvas.height = 1;
    page.cleanup();
    return { dataUrl, widthPt: original.width, heightPt: original.height };
  } catch {
    signal.throwIfAborted();
    // Reported like any undecodable picture: "[配图待核对]" with a reminder.
    throw new Error("PDF 插图无法读取。");
  } finally {
    signal.removeEventListener("abort", abort);
    await task.destroy();
  }
}
