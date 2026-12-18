import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode, Slice } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";

/** Plain-text clipboard form for ChalkLee formula atoms. */
export function chalkLeeFormulaText(node: ProseMirrorNode): string {
  const latex = String(node.attrs.latex ?? "");
  if (!latex) return "";
  return node.type.name === "blockMath" ? `$$\n${latex}\n$$` : `$${latex}$`;
}

export function chalkLeeMathClipboardText(slice: Slice): string {
  return slice.content.textBetween(0, slice.content.size, "\n\n", node => {
    if (node.type.name === "mathInline" || node.type.name === "blockMath") return chalkLeeFormulaText(node);
    return node.type.spec.leafText?.(node) ?? "";
  });
}

/** Keep formulas when copying ChalkLee content to plain-text targets. */
export const ChalkLeeMathClipboardExtension = Extension.create({
  name: "chalkLeeMathClipboard",
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        clipboardTextSerializer: slice => chalkLeeMathClipboardText(slice)
      }
    })];
  }
});
