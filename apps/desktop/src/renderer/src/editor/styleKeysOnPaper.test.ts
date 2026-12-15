import { parseHTML } from "linkedom";
import { getSchema, type Extensions } from "@tiptap/core";
import { DOMSerializer } from "@tiptap/pm/model";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChalkLeeDocumentNode, ChalkLeeHeadingNode, ChalkLeeParagraphNode } from "./extensions/nodes";
import { chalkLeeStructuralExtensions } from "./extensions/questionNodes";

const schema = getSchema([
  StarterKit.configure({ document: false, paragraph: false, heading: false }),
  ChalkLeeDocumentNode,
  ChalkLeeParagraphNode,
  ChalkLeeHeadingNode,
  ...chalkLeeStructuralExtensions
] as Extensions);

/**
 * The style sheet draws a paragraph at `[data-pstyle="…"]`, so the paper's own DOM is what makes a style show at
 * all: a heading or a paragraph without it would keep the editor's fallback look whatever the style sheet says.
 */
describe("the style key every paragraph carries on the paper", () => {
  let document: Document;

  beforeEach(() => {
    const parsed = parseHTML("<html><body><div id='paper'></div></body></html>");
    vi.stubGlobal("window", parsed.window);
    vi.stubGlobal("document", parsed.document);
    document = parsed.document as unknown as Document;
  });

  afterEach(() => { vi.unstubAllGlobals(); });

  const paperHtml = (content: Parameters<typeof schema.nodes.doc.create>[1]) => {
    const doc = schema.nodes.doc.create(null, content);
    const host = document.getElementById("paper")!;
    host.appendChild(DOMSerializer.fromSchema(schema).serializeFragment(doc.content, { document }));
    return host.innerHTML;
  };

  it("carries the heading level, and 正文 for running text", () => {
    const html = paperHtml([
      schema.nodes.heading.create({ id: "h", level: 3 }, schema.text("标题")),
      schema.nodes.paragraph.create({ id: "p" }, schema.text("正文"))
    ]);
    expect(html).toContain('<h3 data-pstyle="h3"');
    expect(html).toContain('<p data-pstyle="body"');
  });

  it("carries a named role instead of 正文", () => {
    const html = paperHtml([schema.nodes.paragraph.create({ id: "p", role: "byline" }, schema.text("署名"))]);
    expect(html).toContain('data-pstyle="role.byline"');
  });

  it("leaves a question's own parts to the question, which names no paragraph style", () => {
    const html = paperHtml([
      schema.nodes.question.create({ id: "q", number: { mode: "auto" }, category: "example" },
        schema.nodes.questionStem.create({ id: "s" }, schema.nodes.paragraph.create({ id: "sp" }, schema.text("题目"))))
    ]);
    // The stem's paragraph is still a paragraph — it is `[data-chalklee-region="stem"] p` that draws it, over 正文.
    expect(html).toContain('data-chalklee-region="stem"');
    expect(html).not.toContain('data-pstyle="q.');
  });
});
