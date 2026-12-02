import { describe, expect, it } from "vitest";
import { SMALL_FIGURE_DPI, chalkLeeFigures, figureEffectiveDpi, figureLooksSoft } from "./figureList";

const text = (value: string) => ({ type: "text", text: value });
const image = (id: string, extra: Record<string, unknown> = {}) => ({ type: "image", attrs: { id, assetId: `a_${id}`, widthPt: 300, ...extra } });
const question = (number: string, ...content: unknown[]) => ({ type: "question", attrs: { number }, content });

describe("the pictures a paper holds", () => {
  it("lists them in reading order and names the question each one stands in", () => {
    const doc = { type: "doc", content: [
      question("1", { type: "paragraph", content: [text("题干")] }, image("p1")),
      question("2", { type: "paragraph", content: [image("p2", { widthPt: 240 })] }),
      image("p3")
    ] };
    expect(chalkLeeFigures(doc)).toEqual([
      { id: "p1", assetId: "a_p1", widthPt: 300, question: "1", inline: false },
      { id: "p2", assetId: "a_p2", widthPt: 240, question: "2", inline: false },
      { id: "p3", assetId: "a_p3", widthPt: 300, question: null, inline: false }
    ]);
  });

  it("finds a picture inside a question's answer, and tells inline from block", () => {
    const doc = { type: "doc", content: [question("7",
      { type: "questionAnswer", content: [{ type: "paragraph", content: [{ type: "imageInline", attrs: { id: "p9", assetId: "a_p9", widthPt: 60 } }] }] })] };
    expect(chalkLeeFigures(doc)).toEqual([{ id: "p9", assetId: "a_p9", widthPt: 60, question: "7", inline: true }]);
  });

  it("skips a picture that has no id or no picture behind it", () => {
    const doc = { type: "doc", content: [image(""), { type: "image", attrs: { id: "x" } }, image("p4")] };
    expect(chalkLeeFigures(doc).map(figure => figure.id)).toEqual(["p4"]);
  });

  it("copes with a document that is empty or not a document", () => {
    expect(chalkLeeFigures({ type: "doc" })).toEqual([]);
    expect(chalkLeeFigures(null)).toEqual([]);
  });
});

describe("how sharp a picture is where it is printed", () => {
  it("measures dots per inch from the pixels and the width on the page", () => {
    // 300 points is a little over 4 inches; 1600 pixels across them is about 384 dpi.
    expect(figureEffectiveDpi(1600, 300)).toBeCloseTo(384);
    // A 300-pixel picture printed an inch and a half wide: exactly the print threshold.
    expect(figureEffectiveDpi(300, 108)).toBeCloseTo(SMALL_FIGURE_DPI);
  });

  it("says nothing when either size is unknown", () => {
    expect(figureEffectiveDpi(0, 300)).toBeNull();
    expect(figureEffectiveDpi(1600, 0)).toBeNull();
  });

  it("calls a picture soft below the print threshold, and keeps one it cannot judge", () => {
    expect(figureLooksSoft(96)).toBe(true);
    expect(figureLooksSoft(SMALL_FIGURE_DPI - 1)).toBe(true);
    expect(figureLooksSoft(SMALL_FIGURE_DPI)).toBe(false);
    expect(figureLooksSoft(384)).toBe(false);
    expect(figureLooksSoft(null)).toBe(true);
  });
});
