import { getSchema } from "@tiptap/core";
import { Fragment, Slice } from "@tiptap/pm/model";
import { describe, expect, it } from "vitest";
import { chalkLeeExtensions } from "./editorSchema";
import { chalkLeeMathClipboardText } from "./mathClipboard";

const schema = getSchema(chalkLeeExtensions);
const slice = (...nodes: Parameters<typeof Fragment.fromArray>[0]) => new Slice(Fragment.fromArray(nodes), 0, 0);

describe("formula plain-text clipboard", () => {
  it("keeps inline formulas inside copied prose", () => {
    const paragraph = schema.nodes.paragraph.create(null, [
      schema.text("已知 "),
      schema.nodes.mathInline.create({ latex: "x^2" }),
      schema.text("，求面积")
    ]);

    expect(chalkLeeMathClipboardText(slice(paragraph))).toBe("已知 $x^2$，求面积");
  });

  it("writes block formulas as Markdown math blocks", () => {
    const formula = schema.nodes.blockMath.create({ id: "math_1", latex: "\\frac{1}{2}" });

    expect(chalkLeeMathClipboardText(slice(formula))).toBe("$$\n\\frac{1}{2}\n$$");
  });

  it("registers the clipboard serializer in the editor schema", () => {
    expect(chalkLeeExtensions.some(extension => extension.name === "chalkLeeMathClipboard")).toBe(true);
  });
});
