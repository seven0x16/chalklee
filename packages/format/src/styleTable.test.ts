import { describe, expect, it } from "vitest";
import {
  CHALKLEE_QUESTION_CATEGORIES, chalkLeeCategoryNumberText, chalkLeeCategoryNumbering, chalkLeeCategoryNumberingWith, chalkLeeParagraphLook,
  chalkLeeParagraphLookDeclarations, chalkLeeParagraphLooks, chalkLeeQuestionStyleKey, chalkLeeQuestionStyleKeys, chalkLeeStyleKeyFor,
  chalkLeeStyleSelector, chalkLeeStyleTableCss, chalkLeeStyleTableIsEmpty, chalkLeeStyleTableIssues, isChalkLeeStyleKey,
  type ChalkLeeParagraphLook, type ChalkLeeParagraphStyle, type ChalkLeeStyleTable
} from "./styleTable";
import { compileChalkLeeDesignStyles, mergeChalkLeeDesignStyles, validateChalkLeeDesign } from "./design";

const style = (id: string, look: ChalkLeeParagraphLook, basedOn?: string): ChalkLeeParagraphStyle => ({ id, name: id, ...(basedOn ? { basedOn } : {}), look });
const table = (paragraphs: Record<string, ChalkLeeParagraphStyle>, lists?: Record<string, unknown>): ChalkLeeStyleTable => ({ version: 1, paragraphs, lists: lists as ChalkLeeStyleTable["lists"] });

describe("ChalkLee style table", () => {
  it("gives the fields a style sets and leaves the rest to the application", () => {
    const look = chalkLeeParagraphLook(table({ h2: style("h2", { fontSizePt: 14, fontWeight: "bold" }) }), "h2");
    expect(look).toEqual({ fontSizePt: 14, fontWeight: "bold" });
    expect(chalkLeeParagraphLook(undefined, "h2")).toEqual({});
    expect(chalkLeeParagraphLook(table({ h2: style("h2", {}) }), "h4")).toEqual({});
  });

  it("takes what a style leaves out from the style it is based on, the nearest one winning", () => {
    const styles = table({
      h2: style("h2", { fontSizePt: 14, color: "#aa0000" }),
      "h2.example": style("h2.example", { color: "#0000aa" }, "h2"),
      "h2.example.small": style("h2.example.small", { fontSizePt: 12 }, "h2.example")
    });
    expect(chalkLeeParagraphLook(styles, "h2.example.small")).toEqual({ fontSizePt: 12, color: "#0000aa" });
  });

  it("stops at a base that is missing or loops, so a hand-edited file cannot hang the editor", () => {
    expect(chalkLeeParagraphLook(table({ body: style("body", { lineHeight: 1.6 }, "gone") }), "body")).toEqual({ lineHeight: 1.6 });
    const loop = table({ a: style("a", { color: "#111111" }, "b"), b: style("b", { fontSizePt: 11 }, "a") });
    expect(chalkLeeParagraphLook(loop, "a")).toEqual({ color: "#111111", fontSizePt: 11 });
  });

  it("writes a paragraph's look where the paragraph is drawn, headings included", () => {
    const styles = table({
      h2: style("h2", { fontSizePt: 14, spaceBeforePt: 12, textAlign: "center" }),
      body: style("body", { lineHeight: 1.75, firstLineIndentPt: 21 }),
      "q.stem": style("q.stem", { fontWeight: "bold" }),
      "role.byline": style("role.byline", { color: "#666666" })
    });
    const css = chalkLeeStyleTableCss(styles);
    expect(css).toContain('[data-pstyle="h2"] { font-size: 14pt; text-align: center; margin-top: 12pt; }');
    expect(css).toContain('[data-pstyle="body"]:not(:where([data-chalklee-region] *)) { line-height: 1.75; text-indent: 21pt; }');
    expect(css).toContain('[data-chalklee-region="stem"] p { font-weight: 700; }');
    expect(css).toContain('[data-pstyle="role.byline"] { color: #666666; }');
    expect(chalkLeeStyleTableCss(undefined)).toBe("");
    expect(chalkLeeStyleTableCss(table({ h2: style("h2", {}) }))).toBe("");
  });

  it("says nothing for a style no paragraph can take", () => {
    expect(chalkLeeStyleTableCss(table({ h9: style("h9", { fontSizePt: 12 }), "q.stem.x": style("q.stem.x", { fontSizePt: 12 }) }))).toBe("");
  });

  it("resolves a node to the style it is drawn by", () => {
    expect(chalkLeeStyleKeyFor({ type: "heading", attrs: { level: 3 } })).toBe("h3");
    expect(chalkLeeStyleKeyFor({ type: "heading", attrs: { level: 9 } })).toBe("h1");
    expect(chalkLeeStyleKeyFor({ type: "paragraph", attrs: { role: " byline " } })).toBe("role.byline");
    expect(chalkLeeStyleKeyFor({ type: "paragraph", attrs: {} })).toBe("body");
    expect(chalkLeeStyleKeyFor({ type: "question", attrs: {} })).toBe(null);
    expect(chalkLeeStyleKeyFor(null)).toBe(null);
  });

  // The editor asks with a live ProseMirror node, whose type is an object rather than a name: answered null there, no
  // paragraph would carry `data-pstyle` and the sheet would draw nothing at all.
  it("resolves a ProseMirror node as well as document JSON", () => {
    expect(chalkLeeStyleKeyFor({ type: { name: "heading" }, attrs: { level: 4 } })).toBe("h4");
    expect(chalkLeeStyleKeyFor({ type: { name: "paragraph" }, attrs: {} })).toBe("body");
    expect(chalkLeeStyleKeyFor({ type: { name: "question" }, attrs: {} })).toBe(null);
    expect(chalkLeeStyleKeyFor({ type: {} })).toBe(null);
  });

  it("knows the keys a style may be written for", () => {
    expect(["h1", "h6", "body", "q.stem", "q.option", "q.answer", "q.analysis", "role.byline"].every(isChalkLeeStyleKey)).toBe(true);
    expect(["h7", "h0", "q.note", "role.", ""].some(isChalkLeeStyleKey)).toBe(false);
    expect(chalkLeeStyleSelector("q.option")).toBe("[data-chalklee-option] p");
    expect(chalkLeeStyleSelector("h9")).toBe(null);
  });

  it("tells an empty sheet from one that says something", () => {
    expect(chalkLeeStyleTableIsEmpty(undefined)).toBe(true);
    expect(chalkLeeStyleTableIsEmpty(table({}))).toBe(true);
    expect(chalkLeeStyleTableIsEmpty(table({ h1: style("h1", {}) }))).toBe(false);
  });

  it("styles a question's parts by what the question is for", () => {
    expect(CHALKLEE_QUESTION_CATEGORIES.map(category => category.name)).toEqual(["例题", "练习", "作业"]);
    expect(chalkLeeQuestionStyleKey("practice", "stem")).toBe("q.practice.stem");
    expect(chalkLeeQuestionStyleKey("homework")).toBe("q.homework");
    // A 练习 stem follows every question's stem, and then 练习's own look.
    expect(chalkLeeQuestionStyleKeys("practice", "stem")).toEqual(["q.stem", "q.practice.stem"]);
    expect(chalkLeeQuestionStyleKeys(undefined, "option")).toEqual(["q.option"]);
    expect(chalkLeeQuestionStyleKeys("unknown", "answer")).toEqual(["q.answer"]);
    expect(isChalkLeeStyleKey("q.practice")).toBe(true);
    expect(isChalkLeeStyleKey("q.practice.stem")).toBe(true);
    expect(isChalkLeeStyleKey("q.note")).toBe(false);
    expect(isChalkLeeStyleKey("q.practice.note")).toBe(false);
    expect(chalkLeeStyleSelector("q.practice")).toBe('[data-chalklee-category="practice"]');
    expect(chalkLeeStyleSelector("q.practice.option")).toBe('[data-chalklee-category="practice"] [data-chalklee-option] p');
    expect(chalkLeeStyleSelector("q.practice.note")).toBe(null);
    const css = chalkLeeStyleTableCss(table({
      "q.stem": style("q.stem", { fontWeight: "bold" }),
      "q.practice.stem": style("q.practice.stem", { color: "#aa0000" })
    }));
    expect(css).toContain('[data-chalklee-region="stem"] p { font-weight: 700; }');
    expect(css).toContain('[data-chalklee-category="practice"] [data-chalklee-region="stem"] p { color: #aa0000; }');
  });

  it("takes the later of several looks as the one a paragraph follows", () => {
    const styles = table({
      "q.stem": style("q.stem", { lineHeight: 1.5, color: "#111111" }),
      "q.practice.stem": style("q.practice.stem", { color: "#aa0000" })
    });
    expect(chalkLeeParagraphLooks(styles, ["q.stem", "q.practice.stem"])).toEqual({ lineHeight: 1.5, color: "#aa0000" });
    expect(chalkLeeParagraphLooks(undefined, [])).toEqual({});
  });

  it("names what a style sheet would not draw as written", () => {
    const issues = (value: ChalkLeeStyleTable) => chalkLeeStyleTableIssues(value).join("\n");
    expect(chalkLeeStyleTableIssues(undefined)).toEqual([]);
    expect(issues(table({ h1: style("h1", { fontSizePt: 18 }) }))).toBe("");
    expect(issues(table({ h9: style("h9", {}) }))).toContain("不是段落能用的样子");
    expect(issues(table({ h1: { id: "h2", name: "h1", look: {} } }))).toContain("标识写成了");
    expect(issues(table({ h1: { id: "h1", name: "", look: {} } }))).toContain("缺少名字");
    expect(issues(table({ h1: style("h1", {}, "gone") }))).toContain("基于不存在的");
    expect(issues(table({ h1: style("h1", {}, "h1") }))).toContain("不能基于自己");
    expect(issues(table({ h1: style("h1", {}), h2: style("h2", {}, "h3"), h3: style("h3", {}, "h2") }))).toContain("继承有循环");
    expect(issues(table({ body: style("body", { fontSizePt: 2 }) }))).toContain("字号须在 5 至 72 磅之间");
    expect(issues(table({ body: style("body", { lineHeight: 9 }) }))).toContain("行距须在 0.8 至 4 倍之间");
    expect(issues(table({ body: style("body", { indentLeftPt: -3 }) }))).toContain("0 至 144 磅之间");
    expect(issues(table({ body: style("body", { firstLineIndentPt: -500 }) }))).toContain("首行缩进须在 -144 至 144 磅之间");
  });

  it("numbers each question category on its own: 例1, 例2, then 练习1", () => {
    expect(chalkLeeCategoryNumbering(undefined, "example")).toMatchObject({ label: "例", numberStyle: "plain", brackets: false });
    expect(chalkLeeCategoryNumbering(undefined, "practice")?.label).toBe("练习");
    expect(chalkLeeCategoryNumbering(undefined, "homework")?.label).toBe("作业");
    // A question of no category, or of one the paper does not know, keeps the paper's numbers.
    expect(chalkLeeCategoryNumbering(undefined, null)).toBe(null);
    expect(chalkLeeCategoryNumbering(undefined, "unknown")).toBe(null);
    const examples = { version: 1, paragraphs: {}, categories: { example: { label: "变式", numberStyle: "dot", color: "#113264", labelColor: "#aa0000", brackets: true } } } as ChalkLeeStyleTable;
    const look = chalkLeeCategoryNumbering(examples, "example")!;
    expect(look).toMatchObject({ label: "变式", numberStyle: "dot", color: "#113264", labelColor: "#aa0000", brackets: true });
    expect(chalkLeeCategoryNumberText(look, 2)).toBe("【变式2.】");
    expect(chalkLeeCategoryNumberText({ ...look, brackets: false, numberStyle: "paren" }, 3)).toBe("变式(3)");
    expect(chalkLeeCategoryNumberText({ ...look, brackets: false, numberStyle: "plain", label: "" }, 4)).toBe("4");
  });

  it("draws a category's numbering on every question of that category", () => {
    const css = chalkLeeStyleTableCss({ version: 1, paragraphs: {}, categories: { practice: { label: "练", labelColor: "#aa0000" } } });
    expect(css).toContain('[data-chalklee-category="practice"] {');
    expect(css).toContain('--chalklee-number-before: "练"');
    expect(css).toContain("--chalklee-category-label-width: 1em");
    // 前缀另有着色时，题号按前缀的宽度分成两种颜色，裁成文字本身。
    expect(css).toContain("background-image: linear-gradient(90deg, var(--chalklee-category-label-color)");
    expect(css).toContain('background-clip: text');
    // 写法照样写在这一类题上，前缀与数字都不带标点。
    expect(chalkLeeStyleTableCss({ version: 1, paragraphs: {}, categories: { homework: { numberStyle: "circle" } } }))
      .toContain("--chalklee-number-counter: chalklee-circled");
    expect(chalkLeeStyleTableCss({ version: 1, paragraphs: {}, categories: {} })).toBe("");
    // A hand-edited file can name a category the paper does not have.
    expect(chalkLeeStyleTableCss({ version: 1, paragraphs: {}, categories: { exam: { label: "考" } } as never })).toBe("");
    expect(chalkLeeStyleTableIsEmpty({ version: 1, paragraphs: {}, categories: { example: { label: "例" } } })).toBe(false);
  });

  it("writes a category's numbering into the sheet, and takes it off again when it says nothing", () => {
    const withLabel = chalkLeeCategoryNumberingWith(undefined, "example", { label: "变式" })!;
    expect(withLabel.categories?.example).toEqual({ label: "变式" });
    // 改回默认的写法就不再写这一项。
    expect(chalkLeeCategoryNumberingWith(withLabel, "example", { label: "例" })).toBe(undefined);
    expect(chalkLeeCategoryNumberingWith(undefined, "example", { label: null })).toBe(undefined);
    const kept = chalkLeeCategoryNumberingWith(table({ body: style("body", { lineHeight: 1.6 }) }), "practice", { brackets: true })!;
    expect(kept.categories?.practice).toEqual({ brackets: true });
    expect(chalkLeeStyleTableIssues(withLabel).join("\n")).toBe("");
    expect(chalkLeeStyleTableIssues({ version: 1, paragraphs: {}, categories: { exam: {} } as never }).join("\n")).toContain("不是例题、练习或作业");
    expect(chalkLeeStyleTableIssues({ version: 1, paragraphs: {}, categories: { example: { color: "red" } } }).join("\n")).toContain("颜色须写成");
  });

  it("writes a look's declarations in the order a paper reads them", () => {
    expect(chalkLeeParagraphLookDeclarations({
      fontFamilies: ["SimSun", "Noto Serif SC"], fontSizePt: 12, fontWeight: "bold", italic: true, underline: true,
      color: "#111111", textAlign: "justify", lineHeight: 1.5, spaceBeforePt: 6, spaceAfterPt: 6,
      firstLineIndentPt: 24, indentLeftPt: 12, indentRightPt: 6, background: "#f5f5f5",
      border: { style: "solid", widthPt: 0.5, color: "#cccccc" }, paddingPt: { top: 2, right: 3, bottom: 2, left: 3 }
    })).toEqual([
      'font-family: SimSun, "Noto Serif SC"', "font-size: 12pt", "font-weight: 700", "font-style: italic",
      "text-decoration: underline", "color: #111111", "text-align: justify", "line-height: 1.5",
      "margin-top: 6pt", "margin-bottom: 6pt", "text-indent: 24pt", "padding-left: 12pt", "padding-right: 6pt",
      "background: #f5f5f5", "border: 0.5pt solid #cccccc", "padding: 2pt 3pt 2pt 3pt"
    ]);
    expect(chalkLeeParagraphLookDeclarations({ border: { style: "none", widthPt: 0, color: "#000000" } })).toEqual([]);
  });

  it("draws a category's numbering with the paper's own variables, which only the application's sheet may set", () => {
    // The editor compiles the style sheet beside the document's CSS, as the application's own sheet: the --chalklee-
    // variables it writes must pass there, or a category numbering would take the editor down.
    const numbering = { ...table({}), categories: { example: { label: "例", numberStyle: "plain" as const, color: "#3b5b92", labelColor: "#3b5b92" } } };
    const sheet = chalkLeeStyleTableCss(numbering);
    expect(sheet).toContain("--chalklee-number-before");
    expect(() => compileChalkLeeDesignStyles(sheet, "doc-one", { ownSheet: true })).not.toThrow();
    // A document's own CSS reads those variables; it does not set them, nor name variables of its own outside --design-.
    expect(() => validateChalkLeeDesign(sheet)).toThrow("--design-");
    expect(() => validateChalkLeeDesign(":root { --chalklee-number-color: #3b5b92 }")).toThrow("--design-");
    expect(() => validateChalkLeeDesign(":root { --design-primary: #3b5b92 }")).not.toThrow();
    expect(() => validateChalkLeeDesign(":root { --mine: #3b5b92 }")).toThrow("--design-");
  });

  it("reads the document's CSS and the style sheet as one sheet, in that order", () => {
    const page = compileChalkLeeDesignStyles("p { color: #123456; }", "doc-one");
    const sheet = compileChalkLeeDesignStyles(chalkLeeStyleTableCss(table({ h1: style("h1", { fontSizePt: 22 }) })), "doc-one", { ownSheet: true });
    const merged = mergeChalkLeeDesignStyles(page, sheet)!;
    expect(merged.css.indexOf("color: #123456")).toBeLessThan(merged.css.indexOf('[data-pstyle="h1"]'));
    expect(merged.affectsLayout).toBe(true);
    // A paragraph style is drawn anywhere on the paper, so it cannot be replayed on a question measured alone.
    expect(merged.measurementCss).toBe(null);
    expect(mergeChalkLeeDesignStyles(null, undefined)).toBe(null);
    expect(mergeChalkLeeDesignStyles(compileChalkLeeDesignStyles("p { color: red; }", "doc-one"))).toEqual({
      css: compileChalkLeeDesignStyles("p { color: red; }", "doc-one").css, affectsLayout: false, measurementCss: ""
    });
  });
});
