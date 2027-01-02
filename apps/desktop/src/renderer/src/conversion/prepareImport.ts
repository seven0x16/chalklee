import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PDF_DECODERS } from "../viewers/pdfDecoders";
import { importAppearance } from "../../../shared/conversion/importDocument";
import type { ImportPart, PreparedImport } from "../../../shared/conversion/types";
import type { SplitRules } from "../../../shared/conversion/splitRules";
import { pendingRemoteImages, remoteImageWarnings, resolveRemoteImages, type FetchRemoteImage } from "../../../shared/markdown/remoteImages";
import { MAX_CONVERSION_BYTES, MAX_PART_PAGES, pageRangeProblem } from "../../../shared/conversion/parts";
import { extractPdfDrawings } from "./pdfDrawings";
import { extractPdfFigures } from "./pdfImages";
import { withoutHiddenText } from "./pdfHiddenText";
import { extractPdfNativeText, pdfNativeGeometry, readPdfPageByRules } from "./pdfNativeText";
import { IMPORT_PDF_FIGURE_MAX_PIXELS, importPdfPageImageScale, importPdfPageSize, pdfTextLayerThin } from "../../../shared/conversion/pdfPage";
import { printedBodySize, scannedBodySize, textLayerBodySize } from "../../../shared/conversion/printedText";
import { clipPdfPageBounds, detectPdfSpread, type PdfSourceRegion } from "../../../shared/conversion/pdfSpread";
import { measurePdfColumns, pdfDocumentColumnCount, type PdfPageColumns } from "../../../shared/conversion/pdfColumns";
import { chalkLeeColumnLayout } from "../../../shared/document/columnLayout";
import { hasVisibleImagePixels } from "../../../shared/conversion/imageVisibility";
import { imagePointsPerPixel } from "../../../shared/conversion/imageResolution";

import { parseMarkdownDocument } from "../../../shared/markdown/document";
import { parseWsd } from "@chalklee/word";
import { eeBodyPageNumbers } from "./eePageFields";
import { parseLatexDocument } from "../../../shared/latex/document";
import { prepareStructuredImport, prepareWordImport, type ImportWordImage } from "../../../shared/conversion/prepareWord";

GlobalWorkerOptions.workerSrc = workerUrl;

/** How many pages each PDF has, read from its page tree alone. */
export async function pdfPageCounts(files: readonly ArrayBuffer[], signal: AbortSignal): Promise<number[]> {
  const counts: number[] = [];
  for (const data of files) {
    signal.throwIfAborted();
    const task = getDocument({ data: data.slice(0), ...PDF_DECODERS });
    try { counts.push((await task.promise).numPages); } finally { await task.destroy(); }
  }
  return counts;
}

const hashOf = async (data: ArrayBuffer) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data))).map(byte => byte.toString(16).padStart(2, "0")).join("");

/** `joined`: originals converted after this one into the same ChalkLee, as its answers printed in a file of their own. */
export async function prepareImport(sourcePath: string, data: ArrayBuffer, signal: AbortSignal, progress: (message: string) => void, companions?: Record<string, Uint8Array>, part?: ImportPart,
  joined: readonly { sourcePath: string; data: ArrayBuffer }[] = [], splitRules?: SplitRules, fetchImage?: FetchRemoteImage, answersOnly = false): Promise<PreparedImport> {
  if ([data, ...joined.map(item => item.data)].reduce((sum, item) => sum + item.byteLength, 0) > MAX_CONVERSION_BYTES) throw new Error("单篇转换目前支持最大 100 MB 的文档，请先拆分原稿。");
  const sourceHash = await hashOf(data);
  const result: PreparedImport = { sourcePath, sourceHash, page: importAppearance().page, units: [], warnings: [], ...(splitRules ? { splitRules } : {}) };
  const check = () => signal.throwIfAborted();
  // Keep the PDF page numbers continuous and Word references unique. Convert each format with its
  // own reader, then give the organizer one sequence, paper first, with provenance in selection order.
  const pdfFile = (item: { sourcePath: string }) => /\.pdf$/i.test(item.sourcePath);
  if (joined.some(item => pdfFile(item) !== pdfFile(result))) {
    const files = [{ sourcePath, data }, ...joined];
    const [pdf, ...pdfs] = files.filter(pdfFile), [word, ...words] = files.filter(item => !pdfFile(item));
    const pages = await prepareImport(pdf.sourcePath, pdf.data, signal, progress, undefined, undefined, pdfs, splitRules, undefined, !pdfFile(result));
    const text = await prepareImport(word.sourcePath, word.data, signal, progress, undefined, undefined, words, splitRules);
    const sources = [
      { sourcePath: pdf.sourcePath, sourceHash: pages.sourceHash, firstPage: 1, pageCount: pages.pageCount }, ...pages.joined ?? [],
      { sourcePath: word.sourcePath, sourceHash: text.sourceHash }, ...text.joined ?? []
    ];
    const first = pdfFile(result) ? pages : text, next = first === pages ? text : pages;
    return { ...first, units: [...first.units, ...next.units], warnings: [...first.warnings, ...next.warnings],
      mathType: text.mathType, printedBodyPt: pages.printedBodyPt,
      joined: joined.map(item => sources.find(source => source.sourcePath === item.sourcePath)!) };
  }
  if (/\.pdf$/i.test(sourcePath)) {
    const tasks = [data, ...joined.map(item => item.data)].map(bytes => getDocument({ data: bytes.slice(0), ...PDF_DECODERS }));
    const abort = () => { for (const task of tasks) void task.destroy(); };
    signal.addEventListener("abort", abort, { once: true });
    try {
      const [pdf, ...more] = await Promise.all(tasks.map(task => task.promise));
      const total = pdf.numPages + more.reduce((sum, item) => sum + item.numPages, 0);
      // The first part is asked for before the number of pages is known.
      const pages = part && { ...part, to: Math.min(part.to, Math.max(part.from, pdf.numPages)) };
      const problem = pages ? pageRangeProblem(pages, pdf.numPages)
        : total > MAX_PART_PAGES ? more.length ? `试卷和答案合起来有 ${total} 页，一次最多转换 ${MAX_PART_PAGES} 页，请分开转换。` : `这份 PDF 有 ${pdf.numPages} 页，一次最多转换 ${MAX_PART_PAGES} 页，请先转一部分。` : undefined;
      if (problem) throw new Error(problem);
      result.pageCount = total;
      if (pages) result.part = { from: pages.from, to: pages.to, context: pages.context.filter(page => page >= 1 && page <= pdf.numPages && (page < pages.from || page > pages.to)) };
      // Pages keep their numbers in the original, so a part is placed and compared with it like a whole conversion.
      // The answers' pages come after, numbered on from the paper's as if printed at its end.
      const entries = Array.from({ length: pdf.numPages }, (_, index) => ({ pdf, pageNumber: index + 1, numbered: index + 1, name: answersOnly ? "答案" : "" }))
        .filter(({ pageNumber: page }) => !result.part || page >= result.part.from && page <= result.part.to || result.part.context.includes(page));
      let offset = pdf.numPages;
      for (const [index, item] of more.entries()) {
        result.joined = [...result.joined ?? [], { sourcePath: joined[index].sourcePath, sourceHash: await hashOf(joined[index].data), firstPage: offset + 1, pageCount: item.numPages }];
        entries.push(...Array.from({ length: item.numPages }, (_, page) => ({ pdf: item, pageNumber: page + 1, numbered: offset + page + 1, name: "答案" })));
        offset += item.numPages;
      }
      const pageColumns: (PdfPageColumns | undefined)[] = [];
      // The size each file's body text is printed at, from its pages, in the points figures cut from them are measured in.
      const printed = new Map<unknown, { pages: number[]; sizes: number[] }>();
      let spreadSheet = false;
      for (const [index, entry] of entries.entries()) {
        check();
        progress(`正在准备第 ${index + 1} / ${entries.length} 页`);
        // Its number among the units names its content; the page itself is read from its own file.
        const pageNumber = entry.numbered;
        const page = await entry.pdf.getPage(entry.pageNumber);
        const original = page.getViewport({ scale: 1 });
        const paper = importPdfPageSize(original.width, original.height);
        if (index === 0) result.page = {
          ...result.page, size: paper.size, orientation: paper.orientation,
          ...(paper.size === "custom" ? { widthPt: paper.widthPt, heightPt: paper.heightPt } : {})
        };
        if (index === 0 && paper.normalized) result.warnings.push("原稿纸张尺寸异常，已按 A4 排版；原稿和识别图像保持原样。");
        const viewport = page.getViewport({ scale: importPdfPageImageScale(original.width, original.height) });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext("2d")!;
        let steps = 0;
        await page.render({ canvas, canvasContext: context, viewport, operationsFilter: step => { steps = Math.max(steps, step + 1); return true; } }).promise;
        check();
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        const geometry = await pdfNativeGeometry(page);
        // Words in white or drawn invisibly that leave no mark on the page, such as a distributor's code, are not read.
        const text = withoutHiddenText(await page.getTextContent(), geometry.hiddenText, {
          pixels, width: canvas.width, height: canvas.height, toPixels: (x, y) => viewport.convertToViewportPoint(x, y)
        });
        const textRuns = text.items.flatMap(item => {
          if (!("str" in item) || !item.str.trim()) return [];
          const [vx] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
          const w = Math.abs((item.width ?? 0) * viewport.scale);
          return w > 0 ? [{ left: vx, right: vx + w, text: item.str }] : [];
        });
        // Only scans are split, a scanner's hidden text layer being no text to read from. A page with a text layer,
        // such as an A3 exam in two columns, keeps it whole: its words are read from the layer, which the halves would not carry.
        const scanned = pdfTextLayerThin(textRuns.map(run => run.text).join("")) || geometry.fullPageImage && geometry.invisibleText;
        const spread = scanned ? detectPdfSpread(pixels, canvas.width, canvas.height, { widthPt: original.width, heightPt: original.height, textRuns }) : undefined;
        const extractedFigures = await extractPdfFigures(page, pageNumber, signal);
        const scannedSize = scanned ? scannedBodySize(pixels, canvas.width, canvas.height) : undefined;
        const bodySize = scanned ? scannedSize && scannedSize / viewport.scale : textLayerBodySize(text.items);
        // Figures are measured in points of the paper they are laid out on, a spread's half being a paper of its own.
        let laidOut = paper.imageScale;
        if (spread) {
          // A landscape two-page spread splits into two portrait pages, each read on its own and laid out again side by
          // side on the sheet they were printed on; a sheet printed on one half only is that half alone.
          if (index === 0) spreadSheet = true;
          const { split } = spread;
          const halves = spread.halves.map(suffix => ({
            suffix,
            label: spread.halves.length === 1 ? `${entry.name}第 ${entry.pageNumber} 页` : `${entry.name}第 ${entry.pageNumber} 页（${suffix === "left" ? "左" : "右"}）`,
            region: (suffix === "left" ? [0, 0, split, 1] : [split, 0, 1 - split, 1]) as PdfSourceRegion
          }));
          for (const half of halves) {
            check();
            const [rx, ry, rw, rh] = half.region;
            pageColumns.push(measurePdfColumns(pixels, canvas.width, canvas.height, { fromX: rx * canvas.width, toX: (rx + rw) * canvas.width }));
            const halfWidthPt = original.width * rw, halfHeightPt = original.height * rh;
            const halfPaper = importPdfPageSize(halfWidthPt, halfHeightPt);
            laidOut = halfPaper.imageScale;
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
          // A page without them is converted as ever.
          const drawings = scanned ? [] : await extractPdfDrawings(page, pageNumber, { pixels, width: canvas.width, height: canvas.height, scale: viewport.scale, steps }, signal)
            .catch(error => { signal.throwIfAborted(); console.warn("[conversion] 没有取到矢量题图：", error); return []; });
          const figures = images.filter(image => image.id !== `page_${pageNumber}`);
          const pdfText = extractPdfNativeText(text, geometry, pageNumber, figures);
          // Converting by rules reads the page apart, keeping figures and whatever the text layer cannot hold as printed.
          const byRules = scanned && !entry.name ? undefined : readPdfPageByRules(text, geometry, pageNumber, figures);
          if (byRules) pdfText.local = byRules;
          result.units.push({
            id: `page_${pageNumber}`, label: `${entry.name}第 ${entry.pageNumber} 页`, page: pageNumber, blocks: [],
            text: text.items.map(item => "str" in item ? `${item.str}${item.hasEOL ? "\n" : " "}` : "").join(""),
            pdfText,
            ...(scanned ? { scanned: true } : {}),
            images,
            ...(drawings.length ? { drawings: drawings.map(image => ({ ...image, widthPt: image.widthPt * paper.imageScale, heightPt: image.heightPt * paper.imageScale })) } : {})
          });
        }
        const file = printed.get(entry.pdf) ?? { pages: [], sizes: [] };
        printed.set(entry.pdf, file);
        file.pages.push(pageNumber);
        if (bodySize) file.sizes.push(bodySize * laidOut);
        canvas.width = canvas.height = 1;
        page.cleanup();
      }
      const printedBodyPt = Object.fromEntries([...printed.values()].flatMap(({ pages, sizes }) => {
        const size = printedBodySize(sizes);
        return size ? pages.map(page => [page, Math.round(size * 100) / 100]) : [];
      }));
      if (Object.keys(printedBodyPt).length) result.printedBodyPt = printedBodyPt;
      // Laid out in the columns the original is printed in, as on its paper: a two-column workbook page in two, an A3
      // exam in three. A spread's sheet holds the columns of both its pages, as a landscape A4 of two pages in two columns
      // each is printed in four.
      const columnCount = Math.min(pdfDocumentColumnCount(pageColumns) * (spreadSheet ? 2 : 1), chalkLeeColumnLayout(result.page).maxCount);
      if (columnCount > 1) result.page = { ...result.page, columnCount };
    } finally {
      signal.removeEventListener("abort", abort);
      await Promise.all(tasks.map(task => task.destroy()));
    }
    return result;
  }

  check();
  const readImage: ImportWordImage = async (asset, width, height, role, sheet, hasLabels) => {
    // A LaTeX picture saved as PDF: draw its first page at about 300 DPI.
    if (asset.mime === "application/pdf") {
      const rendered = await renderPdfPicture(asset.bytes, signal);
      return { ...rendered, widthPt: width !== undefined ? width * .75 : rendered.widthPt, heightPt: height !== undefined ? height * .75 : rendered.heightPt, ...(role ? { role } : {}) };
    }
    const canvas = document.createElement("canvas");
    const image = new Image();
    const url = URL.createObjectURL(new Blob([Uint8Array.from(asset.bytes)], { type: asset.mime }));
    try {
      image.src = url;
      await image.decode(); check();
      // Crop at source resolution before limiting the output size. Round both edges
      // to pixel boundaries so that hidden lettering cannot bleed into the figure.
      const { crop } = asset;
      const x = crop ? Math.round(image.naturalWidth * crop.left) : 0;
      const y = crop ? Math.round(image.naturalHeight * crop.top) : 0;
      const sourceWidth = crop ? Math.max(1, Math.round(image.naturalWidth * (1 - crop.right)) - x) : image.naturalWidth;
      const sourceHeight = crop ? Math.max(1, Math.round(image.naturalHeight * (1 - crop.bottom)) - y) : image.naturalHeight;
      // A vector form can contain fine lettering across an entire sheet.
      // Rasterize it once at print resolution, bounded like a printed figure.
      const paper = asset.mime === "image/svg+xml" ? sheet : undefined;
      const scale = paper ? Math.min(300 / 72, IMPORT_PDF_FIGURE_MAX_PIXELS / Math.max(paper.widthPt, paper.heightPt))
        : Math.min(1, 1800 / Math.max(sourceWidth, sourceHeight));
      canvas.width = Math.max(1, Math.round((paper?.widthPt ?? sourceWidth) * scale));
      canvas.height = Math.max(1, Math.round((paper?.heightPt ?? sourceHeight) * scale));
      const context = canvas.getContext("2d")!;
      if (role === "formula-preview") { context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height); }
      if (crop) context.drawImage(image, x, y, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
      else context.drawImage(image, 0, 0, canvas.width, canvas.height);
      // Inspect at original resolution: downsampling can erase a small real mark.
      // An animation's lettering may be outside the initial viewport or white on a transparent layer.
      if (!hasLabels && scale === 1 && role !== "formula-preview" && !hasVisibleImagePixels(context.getImageData(0, 0, canvas.width, canvas.height).data)) return null;
      // A size written with the picture is in CSS pixels; its own is at the resolution its file records.
      const own = width === undefined && height === undefined ? imagePointsPerPixel(asset.bytes) : .75;
      return { dataUrl: canvas.toDataURL("image/png"), widthPt: width !== undefined ? width * .75 : sourceWidth * own, heightPt: height !== undefined ? height * .75 : sourceHeight * own, ...(role ? { role } : {}) };
    } finally {
      // A print-resolution sheet can hold tens of megabytes. Release
      // its bitmap before the next sheet, including on cancellation.
      canvas.width = canvas.height = 1;
      image.removeAttribute("src");
      URL.revokeObjectURL(url);
    }
  };
  if (/\.wsd$/i.test(sourcePath)) {
    progress("正在提取 EE 的文字、公式和插图");
    const model = parseWsd(new Uint8Array(data));
    const pageNumbers = await eeBodyPageNumbers(model, signal);
    return prepareStructuredImport(result, model, signal, readImage, pageNumbers);
  }
  if (/\.tex$/i.test(sourcePath)) {
    progress("正在提取 LaTeX 的文字、公式、图片和表格");
    const contentWidthPx = (595.28 - result.page.marginsPt.left - result.page.marginsPt.right) / .75;
    return prepareStructuredImport(result, parseLatexDocument({ main: new Uint8Array(data), files: companions ?? {} }, signal, { contentWidthPx }), signal, readImage);
  }
  if (/\.(md|markdown)$/i.test(sourcePath)) {
    progress("正在提取 Markdown 的文字、公式、图片和表格");
    // Pictures written as web addresses become the paper's own pictures once downloaded; a reader without a
    // downloader keeps the text form, as a preview should not reach the network. Pictures in the workspace come
    // read with the original.
    const document = parseMarkdownDocument(data, signal, { keepRemoteImages: fetchImage !== undefined, localImages: companions ?? {} });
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
  // An answer file goes on after the paper: its paragraphs are told apart and put with their questions together with the paper's.
  if (joined.length) result.joined = await Promise.all(joined.map(async item => ({ sourcePath: item.sourcePath, sourceHash: await hashOf(item.data) })));
  return prepareWordImport(result, data, signal, readImage, joined.map(item => item.data));
}

/** First page of a PDF picture as a PNG, at about 300 DPI (at most 2400 px on the long side). */
async function renderPdfPicture(bytes: Uint8Array, signal: AbortSignal): Promise<{ dataUrl: string; widthPt: number; heightPt: number }> {
  const task = getDocument({ data: bytes.slice(), ...PDF_DECODERS });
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
