import { setTimeout as delay } from "node:timers/promises";
import { afterEach, expect, it, vi } from "vitest";
import { doc2xBlocks, doc2xReferences, doc2xUrl, Doc2xPageRecognizer } from "./doc2xOcr";
import { OcrError } from "./ocrReference";
import { ocrPageTranscript } from "./ocrTranscript";
import { pageRecognizer } from "./pageOcr";

vi.mock("node:timers/promises", { spy: true });

// A valid 1×1 PNG: the recognizer wraps a page in a real PDF before uploading it.
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9kAAAAASUVORK5CYII=";
const signal = new AbortController().signal;
const ocr = { provider: "doc2x" as const, apiKey: "sk-doc2x", baseUrl: "https://v2.doc2x.noedgeai.com" };
const uploadUrl = "https://upload.example.org/page?sig=1";
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const url = (input: unknown) => String(input);
const auth = (init: RequestInit | undefined) => new Headers(init?.headers).get("Authorization");
const ok = (uid = "job_1") => Response.json({ code: "success", data: { uid, url: uploadUrl } });
const result = (blocks: unknown[]) => ({ version: "", pages: [{ url: "", page_idx: 0, page_width: 1000, page_height: 1000,
  md: "", score: 90, layout: { blocks } }] });
const success = (blocks: unknown[]) => Response.json({ code: "success", data: { status: "success", progress: 100, result: result(blocks) } });

it("builds API paths from the documented base, its /api/v2 form and a proxy path", () => {
  expect(doc2xUrl("https://v2.doc2x.noedgeai.com", "/api/v2/parse/preupload")).toBe("https://v2.doc2x.noedgeai.com/api/v2/parse/preupload");
  expect(doc2xUrl("https://v2.doc2x.noedgeai.com/api/v2", "/parse/status")).toBe("https://v2.doc2x.noedgeai.com/api/v2/parse/status");
  expect(doc2xUrl("https://proxy.example.org/doc2x/api", "/parse/status")).toBe("https://proxy.example.org/doc2x/api/v2/parse/status");
  expect(() => doc2xUrl("file:///tmp", "/parse/status")).toThrow(OcrError);
});

it("preuploads a wrapped page, uploads without the Key, polls once and normalizes v3 blocks", async () => {
  vi.mocked(delay).mockResolvedValue(undefined);
  const request = vi.fn()
    .mockResolvedValueOnce(ok())
    .mockResolvedValueOnce(new Response(null))
    .mockResolvedValueOnce(Response.json({ code: "success", data: { status: "processing", progress: 20 } }))
    .mockResolvedValueOnce(success([
      { id: "g1", type: "FigureGroup", text: "", bbox: [190, 190, 410, 430], reading_order: 0, parent_id: "", src: "" },
      { id: "b1", type: "Text", text: "6. 如图，求 $x$ 的值。", bbox: [100, 100, 900, 140], reading_order: 1, parent_id: "", src: "" },
      { id: "b2", type: "Figure", text: "", bbox: [200, 200, 400, 400], reading_order: 2, parent_id: "g1", src: "https://img.example.org/6.png" },
      { id: "b3", type: "Caption", text: "第6题图", bbox: [220, 410, 380, 430], reading_order: 3, parent_id: "g1", src: "" },
      { id: "b4", type: "Equation", text: "x^2=4", bbox: [300, 450, 700, 500], reading_order: 4, parent_id: "", src: "" },
      { id: "b5", type: "Text", text: "第1页", bbox: [450, 950, 550, 980], reading_order: 5, parent_id: "", src: "", attributes: { is_boilerplate: true } }
    ]));
  vi.stubGlobal("fetch", request);
  const page = await pageRecognizer(ocr).recognize(png, "page.png", signal);
  expect(request.mock.calls.map(call => url(call[0]))).toEqual([
    "https://v2.doc2x.noedgeai.com/api/v2/parse/preupload", uploadUrl,
    "https://v2.doc2x.noedgeai.com/api/v2/parse/status?uid=job_1",
    "https://v2.doc2x.noedgeai.com/api/v2/parse/status?uid=job_1"
  ]);
  expect(request.mock.calls.map(call => auth(call[1]))).toEqual([`Bearer sk-doc2x`, null, `Bearer sk-doc2x`, `Bearer sk-doc2x`]);
  expect(request.mock.calls[0][1]?.method).toBe("POST");
  expect(request.mock.calls[1][1]?.method).toBe("PUT");
  const upload = Buffer.from(request.mock.calls[1][1]!.body as Uint8Array).toString("latin1");
  expect(upload.startsWith("%PDF-")).toBe(true);
  expect(page.provider).toBe("doc2x");
  expect(page.coordinateSystem).toBe("whole-page-0..1000-[x,y,width,height]");
  expect(page.layouts.map(layout => layout.type)).toEqual(["text", "image", "figure_title", "display_formula", "aside_text"]);
  expect(page.layouts.map(layout => layout.text ?? layout.type)).toEqual(["6. 如图，求 $x$ 的值。", "image", "第6题图", "$$x^2=4$$", "第1页"]);
  expect(page.imageCandidates).toEqual([{ id: "block_2", type: "image", sourceImageId: "page_1", box: [200, 200, 200, 200] }]);
  expect(ocrPageTranscript(page)).toMatchObject({
    markdown: "6. 如图，求 $x$ 的值。\n\n[[figure_1]]\n\n$$x^2=4$$",
    figures: [{ id: "figure_1", crop: [200, 200, 200, 200], alt: "第6题图", questionNumber: "6" }]
  });
});

it("reads table HTML from v3 and leaves group containers out", () => {
  const blocks = doc2xBlocks({ layout: { blocks: [
    { type: "TableGroup", text: "", bbox: [0, 0, 100, 100], reading_order: 0 },
    { type: "Table", text: "", bbox: [10, 20, 90, 80], reading_order: 1, table_data: { html: "<table><tr><td>A</td><td>1</td></tr></table>" } }
  ] } });
  expect(blocks).toEqual([{ type: "table", text: "<table><tr><td>A</td><td>1</td></tr></table>", box: [10, 20, 90, 80] }]);
  expect(() => doc2xBlocks({ layout: {} })).toThrow("没有返回带坐标的版面");
  expect(() => doc2xReferences({ pages: [] }, [{ width: 10, height: 10 }])).toThrow("页数与原稿不一致");
});

it("only asks for an upload address in a connection check", async () => {
  const request = vi.fn().mockResolvedValue(ok());
  vi.stubGlobal("fetch", request);
  await expect(new Doc2xPageRecognizer(ocr).check(png, signal)).resolves.toBeUndefined();
  expect(request).toHaveBeenCalledTimes(1);
  expect(url(request.mock.calls[0][0])).toBe("https://v2.doc2x.noedgeai.com/api/v2/parse/preupload");
});

it("stops on a bad Key or exhausted quota, and retries only a failed page for ordinary errors", async () => {
  vi.mocked(delay).mockResolvedValue(undefined);
  const failure = async (reply: unknown) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(reply)));
    const error = await pageRecognizer(ocr).recognize(png, "page.png", signal).catch(caught => caught as OcrError);
    expect(error).toBeInstanceOf(OcrError);
    expect(error.message).not.toContain("sk-doc2x");
    return [error.message, error.account];
  };
  expect(await failure({ code: "unauthorized", detail: "bad sk-doc2x" })).toEqual(["Doc2X API Key 无效，请检查后重新填写。（bad [已隐藏]）", true]);
  expect(await failure({ code: "parse_quota_limit", detail: "no pages left" })).toEqual(["Doc2X 剩余解析额度不足，请充值后重试。（no pages left）", true]);
  const request = vi.fn()
    .mockResolvedValueOnce(ok())
    .mockResolvedValueOnce(new Response(null))
    .mockResolvedValueOnce(Response.json({ code: "success", data: { status: "failed", detail: "broken page" } }));
  vi.stubGlobal("fetch", request);
  await expect(pageRecognizer(ocr).recognize(png, "page.png", signal)).rejects.toThrow("Doc2X 未能解析这一页（broken page）");
});
