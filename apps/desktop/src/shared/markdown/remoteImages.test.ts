import { describe, expect, it } from "vitest";
import { importAppearance } from "../conversion/importDocument";
import { prepareStructuredImport } from "../conversion/prepareWord";
import { parseMarkdownDocument } from "./document";
import { pendingRemoteImages, remoteImageWarnings, resolveRemoteImages, type FetchRemoteImage } from "./remoteImages";

const bytes = (text: string) => new TextEncoder().encode(text).buffer;
const markdown = (text: string) => parseMarkdownDocument(bytes(text), new AbortController().signal, { keepRemoteImages: true });
const picture = (values = [1, 2, 3]) => ({ mediaType: "image/png", bytes: Uint8Array.from(values) });

describe("web-address pictures", () => {
  it("fills every kept address with its bytes, asking once per address", async () => {
    const model = markdown("![甲](https://a.test/x.jpg)\n\n![甲](https://a.test/x.jpg)\n\n![乙](https://b.test/y.png)");
    const asked: string[] = [];
    const fetchImage: FetchRemoteImage = async url => { asked.push(url); return picture(); };
    const result = await resolveRemoteImages(model, fetchImage, new AbortController().signal);
    expect(asked).toEqual(["https://a.test/x.jpg", "https://b.test/y.png"]);
    expect(result).toEqual({ downloaded: 2, failures: [] });
    expect(model.assets).toHaveLength(2);
    expect(model.assets.every(asset => asset.mime === "image/png" && asset.bytes.length === 3 && asset.remote)).toBe(true);
    expect(pendingRemoteImages(model)).toEqual([]);
  });

  it("keeps a failed address for the importer to print and says what to check", async () => {
    const model = markdown("![甲](https://a.test/missing.jpg)");
    const result = await resolveRemoteImages(model, async () => ({ error: "图片服务器返回 404。" }), new AbortController().signal);
    expect(result).toEqual({ downloaded: 0, failures: [{ url: "https://a.test/missing.jpg", reason: "图片服务器返回 404。" }] });
    expect(pendingRemoteImages(model)).toHaveLength(1);
    expect(remoteImageWarnings(result.failures)).toEqual(["有 1 张网络图片未能下载，已按原地址保留为图片说明，请对照原稿补充。"]);
    expect(remoteImageWarnings([])).toEqual([]);
  });

  it("treats a failed download that throws like any other failure", async () => {
    const model = markdown("![甲](https://a.test/broken.jpg)");
    const result = await resolveRemoteImages(model, async () => { throw new Error("图片下载超时。"); }, new AbortController().signal);
    expect(result.failures).toEqual([{ url: "https://a.test/broken.jpg", reason: "图片下载超时。" }]);
  });

  it("refuses an empty picture rather than storing a blank", async () => {
    const model = markdown("![甲](https://a.test/empty.png)");
    const result = await resolveRemoteImages(model, async () => picture([]), new AbortController().signal);
    expect(result).toEqual({ downloaded: 0, failures: [{ url: "https://a.test/empty.png", reason: "远程图片没有内容" }] });
    expect(pendingRemoteImages(model)).toHaveLength(1);
  });

  it("refuses more addresses than one paper should carry", async () => {
    const model = markdown(Array.from({ length: 4 }, (_, index) => `![图](https://a.test/${index}.png)`).join("\n\n"));
    const fetched: string[] = [];
    const result = await resolveRemoteImages(model, async url => { fetched.push(url); return picture(); }, new AbortController().signal, { limit: 2 });
    expect(fetched).toEqual(["https://a.test/0.png", "https://a.test/1.png"]);
    expect(result.downloaded).toBe(2);
    expect(result.failures.map(failure => failure.url)).toEqual(["https://a.test/2.png", "https://a.test/3.png"]);
  });

  it("stops at a cancellation instead of waiting for the network", async () => {
    const model = markdown("![甲](https://a.test/slow.jpg)");
    const controller = new AbortController();
    controller.abort();
    await expect(resolveRemoteImages(model, () => new Promise(() => {}), controller.signal)).rejects.toThrow();
    expect(pendingRemoteImages(model)).toHaveLength(1);
  });

  it("leaves a picture already embedded in the file alone", async () => {
    const model = markdown("![内嵌](data:image/png;base64,iVBORw0KGgo=)");
    expect(pendingRemoteImages(model)).toEqual([]);
    const result = await resolveRemoteImages(model, async () => picture(), new AbortController().signal);
    expect(result).toEqual({ downloaded: 0, failures: [] });
  });

  it("carries a downloaded picture into the conversion result as the paper's own image", async () => {
    const model = markdown("1. 如图，求阴影面积。\n\n![第5题图](https://cdn.example.com/image5-3.jpg)");
    const result = await resolveRemoteImages(model, async () => picture([137, 80, 78, 71, 1, 2, 3]), new AbortController().signal);
    expect(result.downloaded).toBe(1);
    const prepared = await prepareStructuredImport({ sourcePath: "/w/a.md", sourceHash: "s", page: importAppearance().page, units: [], warnings: [] },
      model, new AbortController().signal, async asset => ({
        dataUrl: "data:image/png;base64," + Buffer.from(asset.bytes).toString("base64"), widthPt: 30, heightPt: 20, role: "inline-image" as const
      }));
    const images = prepared.units.flatMap(unit => unit.images);
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({ role: "inline-image", widthPt: 30, heightPt: 20 });
    expect(images[0]!.dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    expect(JSON.stringify(prepared.units.flatMap(unit => unit.blocks))).toContain("imageInline");
    expect(prepared.warnings).toEqual([]);
  });
});
