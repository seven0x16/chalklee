import { createContext, useContext } from "react";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

/** The picture with this id wherever it stands on the page, with the position its node occupies. */
export function chalkLeeImageAt(doc: ProseMirrorNode, imageId: string): { position: number; node: ProseMirrorNode } | null {
  let found: { position: number; node: ProseMirrorNode } | null = null;
  doc.descendants((node, position) => {
    if (found) return false;
    if ((node.type.name === "image" || node.type.name === "imageInline") && node.attrs.id === imageId) {
      found = { position, node };
      return false;
    }
    return true;
  });
  return found;
}

/** A picture's pixel size, which sets the proportions the redrawn figure has to keep. */
export async function chalkLeePictureSize(bytes: Uint8Array, mediaType: string): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mediaType }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("图片无法解码，无法重绘。");
    return { width: image.naturalWidth, height: image.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** What the paper offers on one of its pictures, beyond cropping and replacing it from a file. */
export interface ChalkLeeImageRedrawActions {
  /** More pixels and crisper edges, from the picture's own bytes: nothing is redrawn, so nothing can change. */
  sharpen(imageId: string): void;
  /** The model redraws the figure as a vector drawing, which takes the picture's place on the page. */
  redraw(imageId: string): void;
  /** The model writes TikZ and this machine compiles it, which needs a LaTeX engine to be installed. */
  redrawLocal(imageId: string): void;
}

export const ChalkLeeImageRedrawContext = createContext<ChalkLeeImageRedrawActions | null>(null);
export const useChalkLeeImageRedraw = () => useContext(ChalkLeeImageRedrawContext);
