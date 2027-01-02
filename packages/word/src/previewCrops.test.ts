import { parseHTML } from "linkedom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { wordImageCropRect } from "./imageSize";
import { renderWordBlocks } from "./layout";
import { paragraph, type WordImageCrop } from "./model";
import { createPreviewCrops } from "./previewCrops";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("Word picture crops", () => {
  it("rounds each boundary on the source grid and preserves extended margins", () => {
    expect(wordImageCropRect(25, 31, { left: .1, top: -.1, right: .1, bottom: .08 }))
      .toEqual({ x: 3, y: -3, width: 20, height: 32 });
    expect(wordImageCropRect(25, 31)).toEqual({ x: 0, y: 0, width: 25, height: 31 });
  });

  it("isolates each visible region before scaling and releases shared previews on close", async () => {
    const { document } = parseHTML("<html><body></body></html>");
    vi.stubGlobal("document", document);
    // Each letter stands for one source pixel. The bottom row must never reach the scaled image.
    const source = ["abcd", "efgh", "ijkl"];
    vi.stubGlobal("OffscreenCanvas", class {
      pixels = "";
      constructor(public width: number, public height: number) {}
      getContext() {
        return { drawImage: (_: unknown, x: number, y: number) => {
          this.pixels = source.slice(-y, this.height - y).map(row => row.slice(-x, this.width - x)).join("");
        } };
      }
      async convertToBlob() { return new Blob([this.pixels]); }
    });
    const left: WordImageCrop = { left: 0, top: 0, right: .5, bottom: .32 };
    const right = { ...left, left: .5, right: 0 };
    const block = paragraph("pictures");
    block.inlines = [left, right, undefined, left].map(crop => ({ kind: "image", asset: 0, alt: "", crop }));
    const fragment = renderWordBlocks([block], ["blob:original"], 200);
    const images = Array.from(fragment.querySelectorAll("img"));
    for (const image of images) Object.defineProperties(image, {
      naturalWidth: { value: 4 }, naturalHeight: { value: 3 }, decode: { value: async () => {} }
    });
    const controller = new AbortController();
    const prepare = createPreviewCrops([{ bytes: new Uint8Array(), mime: "image/jpeg" }], controller.signal);
    await prepare(images);
    const urls = images.map(image => image.src);
    expect(await (await fetch(urls[0]!)).text()).toBe("abef");
    expect(await (await fetch(urls[1]!)).text()).toBe("cdgh");
    expect(urls[2]).toBe("blob:original");
    expect(urls[3]).toBe(urls[0]);
    controller.abort();
    for (const url of urls.slice(0, 2)) await expect(fetch(url)).rejects.toThrow();
  });
});
