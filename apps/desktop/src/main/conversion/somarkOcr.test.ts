import { setTimeout as delay } from "node:timers/promises";
import { afterEach, expect, it, vi } from "vitest";
import { OcrError } from "./ocrReference";
import { ocrPageTranscript } from "./ocrTranscript";
import { pageRecognizer } from "./pageOcr";
import { SoMarkPageRecognizer, somarkBlocks, somarkUrl } from "./somarkOcr";

vi.mock("node:timers/promises", { spy: true });

const png = Buffer.from("mocked page data").toString("base64");
const signal = new AbortController().signal;
const ocr = { provider: "somark" as const, apiKey: "sk-somark", baseUrl: "https://somark.cn" };
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const url = (input: unknown) => String(input);
const reply = (blocks: unknown[], size = { h: 1000, w: 1000 }) => ({
  code: 0, message: "任务成功",
  data: { task_id: "job_1", error: null, metadata: { page_num: 1, file_type: ".png" },
    result: { file_name: "page.png", catalog: [], outputs: { markdown: "", json: { pages: [{ page_num: 0, blocks, page_size: size, merge_content_from_pre_page: false }] } } } }
});

it("accepts the documented base URL, the bare domain and a full parse address", () => {
  expect(somarkUrl("https://somark.cn")).toBe("https://somark.cn/api/v1/parse/sync");
  expect(somarkUrl("https://somark.cn/api/v1")).toBe("https://somark.cn/api/v1/parse/sync");
  expect(somarkUrl("https://somark.cn/api")).toBe("https://somark.cn/api/v1/parse/sync");
  expect(somarkUrl("https://ocr.example.org/somark/api/v1/parse/sync")).toBe("https://ocr.example.org/somark/api/v1/parse/sync");
  expect(() => somarkUrl("ftp://somark.cn")).toThrow(OcrError);
});

it("uploads one page to /parse/sync and normalizes SoMark's pixel boxes into a page reference", async () => {
  const request = vi.fn().mockResolvedValue(Response.json(reply([
    { idx: 0, type: "title", bbox: [100, 50, 900, 90], content: "一、选择题", format: "text", captions: [], title_level: 2 },
    { idx: 1, type: "text", bbox: [100, 100, 900, 140], content: "6. 如图，求 $x$ 的值。", format: "text", captions: [] },
    { idx: 2, type: "image", bbox: [200, 200, 400, 400], content: "", format: "none", img_url: "", captions: [{ content: "第6题图" }] },
    { idx: 3, type: "formula", bbox: [300, 450, 700, 500], content: "x^2=4", format: "latex", captions: [] },
    { idx: 4, type: "page_number", bbox: [450, 950, 550, 980], content: "第1页", format: "text", captions: [] }
  ])));
  vi.stubGlobal("fetch", request);
  const page = await pageRecognizer(ocr).recognize(png, "a/b:c.png", signal);
  expect(url(request.mock.calls[0][0])).toBe("https://somark.cn/api/v1/parse/sync");
  const body = Buffer.from(request.mock.calls[0][1]!.body as Uint8Array).toString("utf8");
  expect(body).toContain('name="api_key"\r\n\r\nsk-somark');
  expect(body).toContain('name="output_formats"\r\n\r\njson');
  expect(body).toContain('"formula":"latex"');
  expect(body).toContain('"image":"none"');
  expect(body).toContain('"enable_image_understanding":false');
  expect(body).toContain('name="file"; filename="a_b_c.png"');
  expect(page.provider).toBe("somark");
  expect(page.coordinateSystem).toBe("whole-page-0..1000-[x,y,width,height]");
  expect(page.layouts.map(layout => layout.text ?? layout.type)).toEqual([
    "一、选择题", "6. 如图，求 $x$ 的值。", "image", "第6题图", "$$x^2=4$$", "第1页"
  ]);
  expect(page.layouts.map(layout => layout.type)).toEqual([
    "paragraph_title", "text", "image", "figure_title", "display_formula", "number"
  ]);
  expect(page.layouts[2].box).toEqual([200, 200, 200, 200]);
  expect(page.imageCandidates).toEqual([{ id: "block_3", type: "image", sourceImageId: "page_1", box: [200, 200, 200, 200] }]);
  expect(ocrPageTranscript(page)).toMatchObject({
    markdown: "## 一、选择题\n\n6. 如图，求 $x$ 的值。\n\n[[figure_1]]\n\n$$x^2=4$$",
    figures: [{ id: "figure_1", crop: [200, 200, 200, 200], alt: "第6题图", questionNumber: "6" }]
  });
});

it("scales boxes from the page size SoMark reports, rather than assuming a thousand pixels", async () => {
  const request = vi.fn().mockResolvedValue(Response.json(reply([
    { type: "text", bbox: [50, 25, 250, 50], content: "1. 计算：", format: "text", captions: [] }
  ], { h: 200, w: 400 })));
  vi.stubGlobal("fetch", request);
  const page = await pageRecognizer(ocr).recognize(png, "page.png", signal);
  expect(page.layouts[0].box).toEqual([125, 125, 500, 125]);
});

it("accepts a successful parse in a connection check even when the test image has no words", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(reply([], { h: 160, w: 320 }))));
  await expect(new SoMarkPageRecognizer(ocr).check(png, signal)).resolves.toBeUndefined();
});

it("stops asking after a bad key, missing order or exhausted quota, and hides the key in the message", async () => {
  const failure = async (value: unknown) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(value)));
    const error = await pageRecognizer(ocr).recognize(png, "page.png", signal).catch(caught => caught as OcrError);
    expect(error).toBeInstanceOf(OcrError);
    expect(error.message).not.toContain("sk-somark");
    return [error.message, error.account];
  };
  expect(await failure({ code: 1107, message: "invalid key sk-somark" })).toEqual(["SoMark API Key 无效，请检查后重新填写。（invalid key [已隐藏]）", true]);
  expect(await failure({ code: 1108, message: "no order" })).toEqual(["SoMark 没有有效套餐，请先购买套餐。（no order）", true]);
  expect(await failure({ code: 1123, message: "pages left 0" })).toEqual(["SoMark 套餐剩余页数不足，请充值后重试。（pages left 0）", true]);
});

it("waits for the account's QPS limit to pass, then gives up on a still-limited page", async () => {
  vi.mocked(delay).mockResolvedValue(undefined);
  const request = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ code: 1124, message: "QPS" })));
  vi.stubGlobal("fetch", request);
  await expect(pageRecognizer(ocr).recognize(png, "page.png", signal)).rejects.toThrow("请求过于频繁");
  expect(request).toHaveBeenCalledTimes(4);
});

it("rejects a response without one page, a size or usable boxes", () => {
  const value = { data: { result: { outputs: { json: { pages: [{ page_size: { h: 100, w: 100 }, blocks: [{ type: "text", content: "1.", bbox: [1, 2, 3] }] }] } } } } };
  expect(() => somarkBlocks(value)).toThrow("SoMark 区域坐标无效");
  const pages = (blocks: unknown) => ({ data: { result: { outputs: { json: { pages: blocks } } } } });
  expect(() => somarkBlocks(pages([]))).toThrow("页数与原稿不一致");
  expect(() => somarkBlocks(pages([{ page_size: { h: 0, w: 100 }, blocks: [] }]))).toThrow("页面尺寸无效");
  expect(() => somarkBlocks(pages([{ page_size: { h: 100, w: 100 } }]))).toThrow("没有返回带坐标的版面");
});
