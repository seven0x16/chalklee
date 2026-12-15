import { describe, expect, it } from "vitest";
import type { ChalkLeeDocument, ChalkLeeParagraphNode, ChalkLeeStyleTable } from "@chalklee/format";
import { applyChalkLeeLayout, chalkLeeLayoutFromDocument } from "./layouts";
import { createChalkLeeDocumentFromLayout, createEmptyChalkLeeDocument } from "./newDocument";
import { chalkLeeTakeStyles } from "./styleApply";

const styles: ChalkLeeStyleTable = {
  version: 1,
  paragraphs: {
    body: { id: "body", name: "正文", look: { lineHeight: 1.75, firstLineIndentPt: 21 } },
    h2: { id: "h2", name: "标题 2", look: { fontSizePt: 14, spaceBeforePt: 12 } }
  },
  // 题类自带的编号也是模板的一部分：套用模板，例题就数例1、例2。
  categories: { example: { label: "例", labelColor: "#aa0000" } }
};

const paragraph = (id: string, attrs: Partial<ChalkLeeParagraphNode["attrs"]>, ...texts: string[]): ChalkLeeParagraphNode => ({
  type: "paragraph",
  attrs: { id, ...attrs },
  content: texts.map(text => ({ type: "text", text }))
});

/** A handout with hand-set formatting: a centred heading, a byline, a bullet and a paragraph set in one size. */
function handout(): ChalkLeeDocument {
  const document = createEmptyChalkLeeDocument("一元二次方程", () => `node_${++ids}`);
  document.content.content = [
    { type: "heading", attrs: { id: "h1", level: 1 }, content: [{ type: "text", text: "一元二次方程", marks: [{ type: "bold" }] }] },
    { type: "heading", attrs: { id: "h2", level: 2, textAlign: "center", spaceBeforePt: 18 }, content: [{ type: "text", text: "第一讲" }] },
    paragraph("byline", { textAlign: "justify", lineHeight: 2, role: "byline" }, "编写：教研组"),
    paragraph("bullet", { listType: "bullet", indentLeftPt: 30 }, "要点"),
    {
      type: "paragraph",
      attrs: { id: "sized" },
      content: [{
        type: "text", text: "整段设了字号", marks: [{ type: "textStyle", attrs: { fontSizePt: 12 } }]
      }]
    },
    {
      type: "paragraph",
      attrs: { id: "mixed" },
      content: [{ type: "text", text: "一个" }, { type: "text", text: "词", marks: [{ type: "bold" }] }]
    }
  ];
  return document;
}
let ids = 0;
const nextId = () => `new_${++ids}`;
/** One run of a block, whichever kind of run or block it is. */
const inline = (node: unknown, at = 0) => (node as { content?: ReadonlyArray<unknown> } | undefined)?.content?.[at] as { text?: string; marks?: unknown } | undefined;
const firstText = (node: unknown) => inline(node)?.text;

describe("ChalkLee template styles", () => {
  it("gives a document the template's styles and takes off the formatting that would win over them", () => {
    const before = handout();
    const after = applyChalkLeeLayout(before, { name: "我的模板", styles });
    expect(after.appearance.styles).toEqual(styles);
    const [h1, h2, byline, bullet, sized] = after.content.content as ChalkLeeParagraphNode[];
    // What a paragraph is stays; how it looked by hand goes, so the template shows.
    expect(h2.attrs).toEqual({ id: "h2", level: 2 });
    expect(byline.attrs).toEqual({ id: "byline", role: "byline" });
    expect(bullet.attrs).toEqual({ id: "bullet", listType: "bullet" });
    // A font on the whole paragraph is the same formatting written in the text; it goes with the rest.
    expect(inline(sized)?.marks).toBeUndefined();
    // A word set apart inside a paragraph is content, and stays.
    expect(inline(after.content.content[5], 1)?.marks).toEqual([{ type: "bold" }]);
    // The heading keeps its level and its words.
    expect(h1.attrs).toEqual({ id: "h1", level: 1 });
    expect(firstText(h1)).toBe("一元二次方程");
    // The document taken from is left as it was.
    expect((before.content.content[1] as ChalkLeeParagraphNode).attrs.textAlign).toBe("center");
  });

  it("says how much formatting it took off", () => {
    const taken: unknown[] = [];
    applyChalkLeeLayout(handout(), { name: "我的模板", styles }, undefined, count => taken.push(count));
    expect(taken).toEqual([{ cleared: 3, runs: 1 }]);
  });

  it("leaves the paragraphs alone when the template brings no styles", () => {
    const before = handout();
    const after = applyChalkLeeLayout(before, { name: "空模板" });
    expect(after.appearance.styles).toBeUndefined();
    expect(after.content).toEqual(before.content);
  });

  it("does not touch a document with no styles at all", () => {
    const before = handout();
    expect(chalkLeeTakeStyles(before, undefined).document).toBe(before);
  });

  it("saves a template's styles only when it has some, and its words only when asked", () => {
    const document = handout();
    expect(chalkLeeLayoutFromDocument(document, "我的模板").styles).toBeUndefined();
    expect(chalkLeeLayoutFromDocument(document, "我的模板").content).toBeUndefined();
    document.appearance.styles = styles;
    const layout = chalkLeeLayoutFromDocument(document, "我的模板", { keepContent: true });
    expect(layout.styles).toEqual(styles);
    expect(layout.content).toEqual(document.content);
  });

  it("never writes a template's words into a document that takes it", () => {
    const source = handout();
    const layout = chalkLeeLayoutFromDocument(source, "我的模板", { keepContent: true });
    const target = createEmptyChalkLeeDocument("另一份讲义", nextId);
    const after = applyChalkLeeLayout(target, layout);
    expect(after.content).toEqual(target.content);
    expect(after.metadata.title).toBe("另一份讲义");
  });

  it("starts a new document with the template's words, ids of its own and its own title", () => {
    const source = handout();
    const layout = chalkLeeLayoutFromDocument(source, "我的模板", { keepContent: true });
    const saved = JSON.stringify(layout.content);
    const after = createChalkLeeDocumentFromLayout(layout, "第二讲 因式分解", nextId);
    const [title, , , , , mixed] = after.content.content as ChalkLeeParagraphNode[];
    expect(after.metadata.title).toBe("第二讲 因式分解");
    // The skeleton's own title becomes the new document's name, keeping how it was set.
    expect(title.content?.[0]).toEqual({ type: "text", text: "第二讲 因式分解", marks: [{ type: "bold" }] });
    expect(title.attrs.id).not.toBe("h1");
    expect(mixed.attrs.id).not.toBe("mixed");
    // Two documents made from one template never share an id.
    const other = createChalkLeeDocumentFromLayout(layout, "第三讲", nextId);
    expect(other.content.content[0].attrs.id).not.toBe(title.attrs.id);
    // The template keeps its own words and ids as saved.
    expect(JSON.stringify(layout.content)).toBe(saved);
  });

  it("keeps the words of a skeleton that opens with a section head", () => {    const source = createEmptyChalkLeeDocument("模板", nextId);
    source.content.content = [
      { type: "heading", attrs: { id: "sec", level: 2 }, content: [{ type: "text", text: "知识梳理" }] },
      paragraph("p", {}, "要点一")
    ];
    const layout = chalkLeeLayoutFromDocument(source, "骨架", { keepContent: true, keepBody: true });
    const after = createChalkLeeDocumentFromLayout(layout, "第五讲", nextId);
    const [head, body] = after.content.content;
    expect(head.type).toBe("heading");
    expect(firstText(head)).toBe("知识梳理");
    expect(firstText(body)).toBe("要点一");
    expect(after.metadata.title).toBe("第五讲");
  });

  it("lets the template's title style set the title, taking off the size a new document writes into it", () => {
    const titled = { name: "带标题样式", styles: { version: 1 as const, paragraphs: { h1: { id: "h1", name: "标题 1", look: { fontSizePt: 22 } } } } };
    const title = createChalkLeeDocumentFromLayout(titled, "第9讲 一元一次方程基础", nextId).content.content[0] as ChalkLeeParagraphNode;
    // The plain title a new document opens with says 16pt on its run, which would win over the style sheet's 22pt.
    expect(title.content?.[0]).toEqual({ type: "text", text: "第9讲 一元一次方程基础", marks: [{ type: "bold" }] });
    // A template with no title style leaves the plain title as it is.
    const plain = createChalkLeeDocumentFromLayout({ name: "无标题样式" }, "第9讲", nextId).content.content[0] as ChalkLeeParagraphNode;
    expect(plain.content?.[0]).toEqual({ type: "text", text: "第9讲", marks: [{ type: "bold" }, { type: "textStyle", attrs: { fontSizePt: 16 } }] });
  });
});
