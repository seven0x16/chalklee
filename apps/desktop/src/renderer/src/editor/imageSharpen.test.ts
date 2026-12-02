import { describe, expect, it } from "vitest";
import { sharpenChalkLeeImage, sharpenPixels } from "./imageSharpen";

/** A grey field with one darker column down the middle, as bytes, four channels each. */
function edge(width: number, height: number, left: number, right: number) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const at = (y * width + x) * 4, value = x < width / 2 ? left : right;
    data[at] = data[at + 1] = data[at + 2] = value;
    data[at + 3] = 255;
  }
  return data;
}

const grey = (data: Uint8ClampedArray, x: number, y: number, width: number) => data[(y * width + x) * 4]!;

describe("clearing a picture up", () => {
  it("leaves a flat area flat and keeps every pixel opaque", () => {
    const data = edge(8, 8, 128, 128);
    sharpenPixels(data, 8, 8);
    expect(grey(data, 0, 0, 8)).toBe(128);
    expect(grey(data, 7, 7, 8)).toBe(128);
    for (let at = 3; at < data.length; at += 4) expect(data[at]).toBe(255);
  });

  it("pushes an edge apart instead of leaving it soft", () => {
    const data = edge(8, 8, 100, 160);
    const before = [grey(data, 3, 4, 8), grey(data, 4, 4, 8)];
    sharpenPixels(data, 8, 8);
    const after = [grey(data, 3, 4, 8), grey(data, 4, 4, 8)];
    expect(before).toEqual([100, 160]);
    expect(after[0]!).toBeLessThan(before[0]!);
    expect(after[1]!).toBeGreaterThan(before[1]!);
  });

  it("cannot push a colour past what a pixel can hold", () => {
    const data = edge(4, 4, 250, 255);
    sharpenPixels(data, 4, 4, 2);
    for (let at = 0; at < data.length; at += 4) {
      expect(data[at]!).toBeGreaterThanOrEqual(0);
      expect(data[at]!).toBeLessThanOrEqual(255);
    }
  });

  it("refuses a vector drawing, which is already sharp at any size", async () => {
    await expect(sharpenChalkLeeImage(new Uint8Array(), "image/svg+xml")).rejects.toThrow("矢量图");
  });
});
