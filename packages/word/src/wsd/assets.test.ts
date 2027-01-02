import { describe, expect, it } from "vitest";
import { WsdAssets } from "./assets";
import { parseWsd } from "./document";
import { checkWsdImageSize, checkWsdSize, WsdAssetLimitError, WsdOutputSizeError } from "./limits";
import { writeWsd } from "./write";

describe("EE picture storage", () => {
  it("keeps all occurrences and the following text while sharing only identical renderings", () => {
    const base64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=";
    const picture = Uint8Array.from(Buffer.from(base64, "base64"));
    const bytes = writeWsd({
      width: 595, height: 842, margins: { top: 36, bottom: 36, left: 36, right: 36 },
      size: 12, chinese: "宋体", latin: "Times New Roman", columns: 1, gap: 0
    }, [
      { parts: [{ text: "图例" }] },
      ...[100, 100, 120, 100].map(width => ({ parts: [{ picture, width, height: 72 }] })),
      { parts: [{ text: "结束" }] }
    ]);
    const original = bytes.slice();
    const doc = parseWsd(bytes);
    expect(bytes).toEqual(original);
    expect(doc.assets).toHaveLength(2);
    for (const asset of doc.assets) {
      expect(new TextDecoder().decode(asset.bytes)).toContain("data:image/png;base64," + base64);
    }
    const inlines = doc.sections.flatMap(s => s.blocks.flatMap(b => b.kind === "paragraph" ? b.inlines : []));
    expect(inlines).toMatchObject([
      { text: "图例" }, { asset: 0 }, { asset: 0 }, { asset: 1 }, { asset: 0 }, { text: "结束" }
    ]);
    const pictures = inlines.filter(i => i.kind === "image");
    expect(pictures[2].width).toBeGreaterThan(pictures[0].width!);
    expect(pictures[3].width).toBe(pictures[0].width);
  });

  it("charges only unique bytes and still compares pictures with matching hashes", () => {
    const store = new WsdAssets(4);
    const a = { bytes: Uint8Array.of(1, 0), mime: "image/png" };
    const b = { bytes: Uint8Array.of(0, 31), mime: "image/png" };
    expect(store.add(a)).toBe(0);
    expect(store.add(b)).toBe(1);
    expect(store.add(structuredClone(a))).toBe(0);
    expect(store.add(structuredClone(b))).toBe(1);
    const other = { ...a, mime: "image/jpeg" };
    expect(store.tryAdd(other)).toBeUndefined();
    expect(() => store.add(other)).toThrow(WsdAssetLimitError);
    store.rollback(1);
    expect(store.add(structuredClone(a))).toBe(0);
    expect(store.add(other)).toBe(1);
    expect(store.tryAdd(b)).toBeUndefined();
    expect(store.items).toEqual([a, other]);
  });

  it("accepts originals through the single-document limit", () => {
    const limit = 100 * 1024 * 1024;
    expect(() => checkWsdSize(limit)).not.toThrow();
    expect(() => checkWsdSize(limit + 1)).toThrow(/100 MB/);
    const picture = 16 * 1024 * 1024;
    expect(() => checkWsdImageSize(picture, limit)).not.toThrow();
    expect(() => checkWsdImageSize(picture + 1, limit)).toThrow(WsdOutputSizeError);
    expect(() => checkWsdImageSize(picture, limit + 1)).toThrow(WsdOutputSizeError);
  });
});
