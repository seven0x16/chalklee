import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { describe, expect, it } from "vitest";
import { ChalkLeeDocumentNode, ChalkLeeHeadingNode, ChalkLeeParagraphNode } from "./extensions/nodes";
import { ChalkLeeBoxNode } from "./extensions/boxNodes";
import { chalkLeeStructuralExtensions } from "./extensions/questionNodes";
import { chalkLeeTypeCoverage } from "./typeCoverage";
import { CHALKLEE_TYPE_SURE, chalkLeeTypeAskFrom, chalkLeeTypeReviewed } from "./typeClassifier";

const schema = getSchema([
  StarterKit.configure({ document: false, paragraph: false, heading: false }),
  ChalkLeeDocumentNode, ChalkLeeParagraphNode, ChalkLeeHeadingNode, ChalkLeeBoxNode, ...chalkLeeStructuralExtensions
]);
const text = (id: string, words: string) => schema.nodes.paragraph.create({ id }, schema.text(words));
const heading = (id: string, level: number, words: string) => schema.nodes.heading.create({ id, level }, schema.text(words));
const doc = (content: Parameters<typeof schema.nodes.doc.create>[1]) => schema.nodes.doc.create(null, content);

const paper = () => doc([
  heading("h1", 1, "二次根式的加减"),
  heading("h2", 2, "一、知识梳理"),
  text("p1", "同类二次根式"),
  text("p2", "几个二次根式化成最简二次根式以后，如果被开方数相同，这几个二次根式就叫做同类二次根式。"),
  heading("h3", 2, "二、典型例题"),
  text("p3", "计算下列各式的值")
]);
const suggestions = (document: ReturnType<typeof doc>) => chalkLeeTypeCoverage(document).suggestions;

describe("问 AI 之前", () => {
  it("gives each line the section above it and the line below, and the rule's own guess", () => {
    const document = paper();
    const asked = chalkLeeTypeAskFrom(document, suggestions(document));
    expect(asked.title).toBe("二次根式的加减");
    const first = asked.blocks.find(block => block.id === "p1")!;
    expect(first.words).toBe("同类二次根式");
    // 它在「一、知识梳理」这一节里，后面跟的是正文第一句。
    expect(first.section).toBe("一、知识梳理");
    expect(first.next).toContain("几个二次根式化成最简二次根式");
    expect(first.guess).toEqual({ type: "heading-2", reason: "短行、没有句末标点" });
    expect(asked.rest).toBe(0);
  });

  it("asks only as many as one prompt carries, leaving the rest for the next round", () => {
    const document = paper();
    const asked = chalkLeeTypeAskFrom(document, suggestions(document), 1);
    expect(asked.blocks).toHaveLength(1);
    expect(asked.rest).toBe(suggestions(document).length - 1);
  });
});

describe("AI 说的合回清单", () => {
  it("takes the level the AI read, with its own words, and keeps a low one for the teacher", () => {
    const items = suggestions(paper());
    const answered = chalkLeeTypeReviewed(items, {
      unanswered: 0,
      blocks: [{ id: "p1", type: "heading-3", confidence: 0.88, reason: "短行、在「一、」下面一级" }]
    });
    const line = answered.find(item => item.id === "p1")!;
    expect(line.value).toBe("heading-3");
    expect(line.ai).toBe("heading-3");
    expect(line.skip).toBe(false);
    expect(line.note).toBe("AI 88%：标题 3，短行、在「一、」下面一级");
  });

  it("drops a line the AI reads as body text, since the list only holds body text that looks like a head", () => {
    const line = chalkLeeTypeReviewed(suggestions(paper()), {
      unanswered: 0, blocks: [{ id: "p1", type: "paragraph", confidence: 0.95 }]
    }).find(item => item.id === "p1")!;
    expect(line.skip).toBe(true);
    expect(line.value).toBe("heading-2");
    expect(line.note).toContain("不必改");
  });

  it("does not tick a line the AI is not sure of, and leaves the rule's guess for the ones it never read", () => {
    const items = suggestions(paper());
    const answered = chalkLeeTypeReviewed(items, {
      unanswered: 1,
      blocks: [{ id: "p1", type: "heading-1", confidence: CHALKLEE_TYPE_SURE - 0.1 }]
    });
    const unsure = answered.find(item => item.id === "p1")!;
    expect(unsure.skip).toBe(true);
    expect(unsure.confidence).toBeCloseTo(CHALKLEE_TYPE_SURE - 0.1);
    const unread = answered.find(item => item.id !== "p1")!;
    expect(unread.skip).toBe(false);
    expect(unread.note).toBe(unread.reason);
  });

  it("takes no notice of a type the paper does not have", () => {
    const line = chalkLeeTypeReviewed(suggestions(paper()), {
      unanswered: 1, blocks: [{ id: "p1", type: "blockquote", confidence: 0.9 }]
    }).find(item => item.id === "p1")!;
    expect(line.value).toBe("heading-2");
    expect(line.ai).toBeUndefined();
    expect(line.skip).toBe(false);
  });
});
