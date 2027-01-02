import { wordImageCropRect } from "./imageSize";
import type { WordAsset, WordImageCrop } from "./model";

const placements = new WeakMap<HTMLImageElement, { asset: number; crop: WordImageCrop }>();

export function setPreviewCrop(image: HTMLImageElement, asset: number, crop: WordImageCrop) {
  const { top, right, bottom, left } = crop;
  image.style.setProperty("object-view-box", `inset(${top * 100}% ${right * 100}% ${bottom * 100}% ${left * 100}%)`);
  placements.set(image, { asset, crop });
}

function isStillBitmap(asset?: WordAsset) {
  if (!asset) return false;
  const { mime, bytes } = asset;
  if (mime !== "image/png") return mime === "image/jpeg" || mime === "image/bmp";
  // An animated PNG declares acTL before its first IDAT. Preserve its frames.
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 8; i + 12 <= bytes.length; i += 12 + data.getUint32(i)) {
    const type = data.getUint32(i + 4);
    if (type === 0x6163544c) return false;
    if (type === 0x49444154) return true;
  }
  return false;
}

/** A scaled object-view-box can sample pixels just outside its edges. Isolate the visible
 * bitmap before scaling, while keeping vector and animated images in their original form. */
export function createPreviewCrops(assets: WordAsset[], signal: AbortSignal) {
  const urls = new Map<string, string>();
  signal.addEventListener("abort", () => {
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();
  }, { once: true });

  return async (images: HTMLImageElement[]) => {
    // Use one canvas at a time, even on a page with many large pictures.
    for (const image of images) {
      const placement = placements.get(image);
      if (!placement || !image.naturalWidth || !image.naturalHeight) continue;
      placements.delete(image);
      signal.throwIfAborted();
      const { asset, crop } = placement;
      if (!isStillBitmap(assets[asset])) continue;
      const { x, y, width, height } = wordImageCropRect(image.naturalWidth, image.naturalHeight, crop);
      // Negative insets can extend well beyond the original. Bound the temporary RGBA buffer.
      if (width * height > 16 * 1024 * 1024) continue;
      const key = [asset, x, y, width, height].join(":");
      let url = urls.get(key);
      const original = image.src;
      try {
        if (!url) {
          const canvas = new OffscreenCanvas(width, height);
          const context = canvas.getContext("2d");
          if (!context) continue;
          context.drawImage(image, -x, -y);
          const blob = await canvas.convertToBlob();
          canvas.width = canvas.height = 0;
          signal.throwIfAborted();
          url = URL.createObjectURL(blob);
          urls.set(key, url);
        }
        image.src = url;
        await image.decode();
        image.style.removeProperty("object-view-box");
      } catch {
        signal.throwIfAborted();
        // Keep the original view box when a bitmap cannot be produced.
        if (image.src !== original) {
          image.src = original;
          await image.decode().catch(() => {});
        }
      }
    }
  };
}
