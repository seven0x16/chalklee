import { describe, expect, it } from "vitest";
import { convertMarkdownToBlocks } from "./localConvert";
import { applyPictureTokens, markdownPictureRefs, pictureDownloads, pictureToken, replacePictureRefs } from "./markdownPictures";

const ids = () => { let next = 0; return () => `id_${++next}`; };

describe("web-address pictures in a rule conversion", () => {
  it("finds web-address pictures only, in reading order", () => {
    const refs = markdownPictureRefs("前文\n\n![第5题图](https://cdn.example.com/image5-3.jpg)\n\n![本地](images/a.png)\n\n[链接](https://x.test/a)\n\n![](http://a.test/b.png)");
    expect(refs.map(ref => ref.url)).toEqual(["https://cdn.example.com/image5-3.jpg", "http://a.test/b.png"]);
    expect(refs.map(ref => ref.alt)).toEqual(["第5题图", "图片"]);
  });

  it("tokenizes only the pictures whose bytes arrived and keeps the rest exactly as written", () => {
    const text = "A ![一](https://a.test/1.png) B ![二](https://a.test/2.png) C";
    const refs = markdownPictureRefs(text);
    const marked = replacePictureRefs(text, [{ ref: refs[0]!, token: pictureToken(0) }, { ref: refs[1]! }]);
    expect(marked).toBe("A [[chalklee:image:0]] B ![二](https://a.test/2.png) C");
  });

  it("asks for one download however many times the same picture is printed", () => {
    const refs = markdownPictureRefs("![甲](https://a.test/x.png)\n\n![乙](https://a.test/x.png)\n\n![丙](https://b.test/y.png)");
    const groups = pictureDownloads(refs);
    expect(groups.map(group => group.url)).toEqual(["https://a.test/x.png", "https://b.test/y.png"]);
    expect(groups.map(group => group.refs.length)).toEqual([2, 1]);
    expect(groups[0]!.refs.map(ref => ref.alt)).toEqual(["甲", "乙"]);
  });

  it("leaves a picture the rule converter never saw a token for alone", () => {
    const nodes = [{ type: "paragraph", attrs: { id: "p1" }, content: [{ type: "text", text: "如图，求面积。" }] }] as never[];
    expect(applyPictureTokens(nodes as never, [], ids())).toBe(nodes);
  });

  it("puts a downloaded picture where its token was, inside the question it was printed in", () => {
    const nodes = [{
      type: "question", attrs: { id: "q1" }, content: [{
        type: "questionStem", attrs: { id: "s1" }, content: [{
          type: "paragraph", attrs: { id: "p1" },
          content: [{ type: "text", text: "如图，" }, { type: "text", text: "[[chalklee:image:0]]" }, { type: "text", text: "求阴影面积。" }]
        }]
      }]
    }] as never;
    const result = applyPictureTokens(nodes as never, [{ token: pictureToken(0), assetId: "source_image_1", widthPt: 300, heightPt: 200, alt: "第5题图" }], ids());
    const paragraph = (result as never as { content: { content: { content: { type: string; attrs?: Record<string, unknown>; marks?: unknown }[] }[] }[] }[])[0]!.content[0]!.content[0]!;
    expect(paragraph.content.map(node => node.type)).toEqual(["text", "imageInline", "text"]);
    expect(paragraph.content[1]).toMatchObject({ attrs: { assetId: "source_image_1", widthPt: 300, heightPt: 200, alt: "第5题图" } });
    expect(paragraph.content[1]!.marks).toBeUndefined();
  });

  it("keeps the rule converter's own text around the tokens", () => {
    const converted = convertMarkdownToBlocks("## 一、填空题\n\n如图 [[chalklee:image:0]] 求阴影面积。");
    expect(JSON.stringify(converted.blocks)).toContain("[[chalklee:image:0]]");
  });
});
