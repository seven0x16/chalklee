import type { WordImageCrop } from "./model";
import { child, descendants, type XmlNode } from "./xml";

/** DrawingML stores the visible rectangle on each use of the picture, independently of its paper size. */
export function imageCrop(node: XmlNode, ref: XmlNode): WordImageCrop | undefined {
  const fill = descendants(node, "blipFill").find(n => descendants(n, ref.name).includes(ref));
  const rect = child(fill, "srcRect");
  if (!rect) return;
  const fraction = (value = "0") => value.endsWith("%") ? Number(value.slice(0, -1)) / 100 : Number(value) / 100000;
  const { l, t, r, b } = rect.attrs;
  const left = fraction(l), top = fraction(t), right = fraction(r), bottom = fraction(b);
  const edges = [left, top, right, bottom];
  if (!edges.some(Boolean) || edges.some(n => !Number.isFinite(n) || Math.abs(n) > 10)
    || left + right >= 1 || top + bottom >= 1) return;
  return { left, top, right, bottom };
}

/** Round the two edges independently, keeping the same source pixels in preview and import. */
export function wordImageCropRect(width: number, height: number, crop?: WordImageCrop) {
  if (!crop) return { x: 0, y: 0, width, height };
  const x = Math.round(width * crop.left), y = Math.round(height * crop.top);
  return {
    x, y,
    width: Math.max(1, Math.round(width * (1 - crop.right)) - x),
    height: Math.max(1, Math.round(height * (1 - crop.bottom)) - y)
  };
}

/** VML stores display size in physical units, independently of the embedded bitmap's resolution. */
function lengthPx(value: string | undefined): number | undefined {
  const match = value?.trim().match(/^([+\-]?(?:\d+(?:\.\d*)?|\.\d+))(pt|px|in|cm|mm|pc)?$/i);
  if (!match) return;
  const scale = ({ pt: 96 / 72, px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, pc: 16 } as Record<string, number>)[match[2]?.toLowerCase() ?? "px"]!;
  const result = Number(match[1]) * scale;
  return Number.isFinite(result) && result > 0 && result < 100000 ? result : undefined;
}

export function imageDisplaySize(node: XmlNode): { width?: number; height?: number } {
  const extent = descendants(node, "extent")[0];
  if (extent) return { width: lengthPx(`${Number(extent.attrs.cx) / 9525}px`), height: lengthPx(`${Number(extent.attrs.cy) / 9525}px`) };
  const shape = descendants(node, "shape").find(s => descendants(s, "imagedata").length);
  const properties = Object.fromEntries((shape?.attrs.style ?? "").split(";").map(p => p.split(":").map(s => s.trim().toLowerCase())).filter(p => p.length === 2));
  return { width: lengthPx(properties.width), height: lengthPx(properties.height) };
}
