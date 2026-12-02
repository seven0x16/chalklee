import type { ChalkLeeImageData } from "./imageFiles";

/** Enough pixels to print a figure clearly, without turning a small picture into a huge file. */
const TARGET_LONG_EDGE = 1600;
const MAX_SCALE = 4;
/** Above this many pixels the sharpening pass costs more than it is worth on a page. */
const MAX_SHARPEN_PIXELS = 4_000_000;
/** How hard the edges are pushed; enough for a printed line, short of the halos a stronger mask leaves. */
const AMOUNT = 0.65;

/**
 * A picture made bigger and crisper without redrawing a single line: the pixels stay the picture's own.
 * Its bytes become a PNG, and its size on the page is unchanged — only the paper gets more detail.
 */
export async function sharpenChalkLeeImage(bytes: Uint8Array, mediaType: string): Promise<ChalkLeeImageData> {
  if (mediaType === "image/svg+xml") throw new Error("这张图是矢量图，放大后本来就清晰，不需要清晰化。");
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mediaType }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const width = image.naturalWidth, height = image.naturalHeight;
    if (!width || !height) throw new Error("图片无法解码，无法清晰化。");
    const scale = Math.min(MAX_SCALE, Math.max(1, TARGET_LONG_EDGE / Math.max(width, height)));
    const outWidth = Math.max(1, Math.round(width * scale)), outHeight = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = outWidth;
    canvas.height = outHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("无法处理这张图片。");
    // A white ground keeps a transparent picture from darkening where the sharpening overshoots.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, outWidth, outHeight);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, outWidth, outHeight);
    if (outWidth * outHeight <= MAX_SHARPEN_PIXELS) sharpen(context, outWidth, outHeight);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("无法生成清晰化后的图片。");
    return { fileName: "清晰化的图片", mediaType: "image/png", data: new Uint8Array(await blob.arrayBuffer()) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A 3×3 unsharp mask: each pixel keeps its own colour and gains back what its neighbours blurred away. */
function sharpen(context: CanvasRenderingContext2D, width: number, height: number) {
  const image = context.getImageData(0, 0, width, height);
  sharpenPixels(image.data, width, height);
  context.putImageData(image, 0, 0);
}

/** The same mask on plain RGBA bytes, so what it does to an edge can be checked without a canvas. */
export function sharpenPixels(source: Uint8ClampedArray, width: number, height: number, amount = AMOUNT) {
  const output = new Uint8ClampedArray(source.length);
  const center = 1 + 4 * amount, row = width * 4;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      const up = y > 0 ? at - row : at, down = y < height - 1 ? at + row : at;
      const left = x > 0 ? at - 4 : at, right = x < width - 1 ? at + 4 : at;
      for (let channel = 0; channel < 3; channel++) {
        output[at + channel] = center * source[at + channel] - amount * (source[up + channel] + source[down + channel] + source[left + channel] + source[right + channel]);
      }
      output[at + 3] = source[at + 3];
    }
  }
  source.set(output);
}
