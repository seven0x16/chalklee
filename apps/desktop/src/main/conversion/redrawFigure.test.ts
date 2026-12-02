import { describe, expect, it, vi } from "vitest";

vi.mock("../settings/ai", () => ({ getAiCredentials: vi.fn() }));
vi.mock("./model", () => ({ runImportAgent: vi.fn() }));

import { redrawRequest } from "./redrawFigure";

const picture = "data:image/png;base64,iVBORw0KGgo=";

describe("what the editor may ask to redraw", () => {
  it("takes an ordinary picture with its pixel size", () => {
    expect(redrawRequest({ dataUrl: picture, width: 800, height: 600 })).toEqual({ dataUrl: picture, width: 800, height: 600 });
    expect(redrawRequest({ dataUrl: picture, width: 800, height: 600, hint: "  只画坐标轴  " }))
      .toEqual({ dataUrl: picture, width: 800, height: 600, hint: "只画坐标轴" });
  });

  it("refuses anything that is not a picture the model could read", () => {
    for (const dataUrl of ["", "https://a.test/x.png", "data:text/html;base64,AAAA", "data:image/png;base64,", "data:image/svg+xml;base64,AAAA"])
      expect(() => redrawRequest({ dataUrl, width: 100, height: 100 })).toThrow("图片数据无效");
  });

  it("refuses a size that is missing or out of range", () => {
    for (const size of [{ width: 0, height: 100 }, { width: 100, height: -1 }, { width: 30_000, height: 100 }, { width: Number.NaN, height: 100 }])
      expect(() => redrawRequest({ dataUrl: picture, ...size })).toThrow("图片尺寸无效");
  });

  it("ignores an unusable hint instead of passing it on", () => {
    expect(redrawRequest({ dataUrl: picture, width: 10, height: 10, hint: 42 })).toEqual({ dataUrl: picture, width: 10, height: 10 });
    expect(redrawRequest({ dataUrl: picture, width: 10, height: 10, hint: "   " })).toEqual({ dataUrl: picture, width: 10, height: 10 });
  });
});
