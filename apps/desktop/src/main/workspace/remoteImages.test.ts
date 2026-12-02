import { describe, expect, it, vi } from "vitest";

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }));
vi.mock("electron", () => ({ session: { fromPartition: () => ({ fetch: fetchMock }) } }));

import { downloadRemoteImage, remoteImageAddress, remoteImageMediaType, REMOTE_IMAGE_MAX_BYTES } from "./remoteImages";

const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
const reply = (body: BodyInit | null, init: { status?: number; type?: string; length?: string } = {}) => {
  const headers: Record<string, string> = {};
  if (init.type !== undefined) headers["content-type"] = init.type;
  if (init.length !== undefined) headers["content-length"] = init.length;
  return Promise.resolve(new Response(body, { status: init.status ?? 200, headers }));
};

describe("web-address pictures", () => {
  it("reads only a web address", () => {
    expect(remoteImageAddress(" https://cdn.example.com/a.jpg ").href).toBe("https://cdn.example.com/a.jpg");
    expect(remoteImageAddress("http://example.com/b.png").protocol).toBe("http:");
    for (const refused of ["", "   ", "not a url", "ftp://example.com/a.png", "file:///C:/a.png", "data:image/png;base64,AAAA", "javascript:alert(1)"])
      expect(() => remoteImageAddress(refused)).toThrow();
  });

  it("takes the declared image type, or the address's own file name when a host declares nothing usable", () => {
    expect(remoteImageMediaType("image/png", "/a")).toBe("image/png");
    expect(remoteImageMediaType("IMAGE/JPEG; charset=binary", "/a")).toBe("image/jpeg");
    expect(remoteImageMediaType(null, "/figures/image5-3.JPG")).toBe("image/jpeg");
    expect(remoteImageMediaType("application/octet-stream", "/figures/a.webp")).toBe("image/webp");
    expect(remoteImageMediaType("text/html", "/a.html")).toBeUndefined();
    expect(remoteImageMediaType(null, "/figures/a")).toBeUndefined();
  });

  it("downloads the bytes of one picture", async () => {
    fetchMock.mockResolvedValueOnce(reply(png, { type: "image/png" }));
    await expect(downloadRemoteImage("https://cdn.example.com/image5-3.png")).resolves.toEqual({ mediaType: "image/png", data: png });
    expect(fetchMock).toHaveBeenCalledWith("https://cdn.example.com/image5-3.png", expect.objectContaining({ redirect: "follow" }));
    expect(fetchMock.mock.calls[0]![1].headers.Accept).toBe("image/*");
  });

  it("refuses what is not a picture, what is empty and what is too large", async () => {
    fetchMock.mockResolvedValueOnce(reply("拒绝访问", { status: 403 }));
    await expect(downloadRemoteImage("https://a.test/x.png")).rejects.toThrow("403");
    fetchMock.mockResolvedValueOnce(reply("<html></html>", { type: "text/html" }));
    await expect(downloadRemoteImage("https://a.test/x.html")).rejects.toThrow("不是受支持的图片");
    fetchMock.mockResolvedValueOnce(reply(png, { type: "image/png", length: String(REMOTE_IMAGE_MAX_BYTES + 1) }));
    await expect(downloadRemoteImage("https://a.test/big.png")).rejects.toThrow("25 MB");
    fetchMock.mockResolvedValueOnce(reply(new Uint8Array(0), { type: "image/png" }));
    await expect(downloadRemoteImage("https://a.test/empty.png")).rejects.toThrow("没有内容");
  });

  it("reports a timeout rather than a bare abort when the host never answers", async () => {
    fetchMock.mockImplementationOnce((_url: string, init: { signal?: AbortSignal }) =>
      new Promise<Response>((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted")))));
    await expect(downloadRemoteImage("https://a.test/slow.png", undefined, 1)).rejects.toThrow("图片下载超时");
  });
});
