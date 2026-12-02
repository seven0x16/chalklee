import { beforeEach, describe, expect, it, vi } from "vitest";

const getPage = vi.fn();
const destroy = vi.fn(async () => undefined);
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({ promise: Promise.resolve({ getPage, destroy }), destroy })
}));

import { bytesFromBase64, pageRasterScale, pdfPagePng, type RasterCanvas } from "./pdfRaster";

/** A canvas that draws nothing and hands back a two-pixel PNG. */
function fakeCanvas(): RasterCanvas & { toDataURL: ReturnType<typeof vi.fn> } {
  return { width: 0, height: 0, getContext: () => ({}), toDataURL: vi.fn(() => "data:image/png;base64,iVBORw0KGgo=") };
}

beforeEach(() => {
  vi.clearAllMocks();
  getPage.mockResolvedValue({
    getViewport: ({ scale }: { scale: number }) => ({ width: 200 * scale, height: 100 * scale }),
    render: () => ({ promise: Promise.resolve() })
  });
});

describe("how big a compiled page is drawn", () => {
  it("puts the longest side at print size", () => {
    expect(pageRasterScale(200, 100)).toBeCloseTo(9);
    expect(pageRasterScale(100, 200)).toBeCloseTo(9);
  });

  it("does not blow up a page that is only a few points wide", () => {
    expect(pageRasterScale(2, 1)).toBe(12);
  });

  it("refuses a page with no size", () => {
    expect(() => pageRasterScale(0, 0)).toThrow("没有尺寸");
  });
});

describe("a compiled page as a picture", () => {
  it("draws the page once at that scale and returns its pixels", async () => {
    const canvas = fakeCanvas();
    const png = await pdfPagePng(new Uint8Array([37, 80, 68, 70]), { createCanvas: () => canvas });
    expect(canvas.width).toBe(200 * 9);
    expect(canvas.height).toBe(100 * 9);
    expect(png).toEqual(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(canvas.toDataURL).toHaveBeenCalledWith("image/png");
  });

  it("tears the document down afterwards", async () => {
    await pdfPagePng(new Uint8Array([1, 2]), { createCanvas: fakeCanvas });
    expect(destroy).toHaveBeenCalled();
  });

  it("stops instead of drawing when it was cancelled", async () => {
    const controller = new AbortController();
    const canvas = fakeCanvas();
    const pending = pdfPagePng(new Uint8Array([1, 2]), { createCanvas: () => canvas, signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toThrow("已取消");
    expect(canvas.toDataURL).not.toHaveBeenCalled();
  });
});

describe("reading the picture back", () => {
  it("turns the base64 of a data URL into bytes", () => {
    expect(bytesFromBase64("iVBORw0KGgo=")).toEqual(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
  });
});
