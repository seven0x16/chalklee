import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { history, undo } from "@tiptap/pm/history";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import type { ChalkLeeStyleTable } from "@chalklee/format";
import { ChalkLeeDocumentNode, ChalkLeeHeadingNode, ChalkLeeParagraphNode } from "./extensions/nodes";
import { chalkLeeStructuralExtensions } from "./extensions/questionNodes";
import type { ChalkLeeEditorLayout } from "./layoutAppearance";
import {
  chalkLeeCategoryNumberIn, chalkLeeCategoryNumberTransaction, chalkLeeOwnStyleCount, chalkLeeRoleKeys, chalkLeeStyleKeyLabel,
  chalkLeeStyleLookIn, chalkLeeStylePatchProblem, chalkLeeStyleResetTransaction, chalkLeeStyleTableWith, chalkLeeStyleTransaction
} from "./paragraphStyleEdits";

const schema = getSchema([
  StarterKit.configure({ document: false, paragraph: false, heading: false }),
  ChalkLeeDocumentNode, ChalkLeeParagraphNode, ChalkLeeHeadingNode, ...chalkLeeStructuralExtensions
]);
const paragraph = (id: string, text = "", attrs: Record<string, unknown> = {}) => schema.nodes.paragraph.create({ id, ...attrs }, text ? schema.text(text) : undefined);
const heading = (id: string, level: number, text: string) => schema.nodes.heading.create({ id, level }, schema.text(text));
const styles: ChalkLeeStyleTable = {
  version: 1,
  paragraphs: {
    body: { id: "body", name: "正文", look: { lineHeight: 1.75 } },
    h2: { id: "h2", name: "标题 2", look: { fontSizePt: 14, spaceBeforePt: 12 } }
  }
};

function state(content: ReturnType<typeof paragraph>[], layout: ChalkLeeEditorLayout = { boxStyles: {}, styles }) {
  const doc = schema.nodes.doc.create({ runtimeLayout: layout }, content);
  return EditorState.create({ doc, selection: TextSelection.create(doc, 1), plugins: [history()] });
}
const layoutOf = (state: EditorState) => state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null;

describe("paragraph styles in the editor", () => {
  it("writes one style in one undoable step, and every paragraph of that type follows", () => {
    const before = state([heading("a", 2, "一、知识梳理"), paragraph("p", "正文")]);
    const after = before.apply(chalkLeeStyleTransaction(before, "h2", { color: "#aa0000", spaceBeforePt: 18 })!);
    expect(layoutOf(after)?.styles?.paragraphs.h2.look).toEqual({ fontSizePt: 14, spaceBeforePt: 18, color: "#aa0000" });
    // Everything else is untouched.
    expect(layoutOf(after)?.styles?.paragraphs.body.look).toEqual({ lineHeight: 1.75 });
    let restored = after;
    undo(after, transaction => { restored = after.apply(transaction); });
    expect(restored.doc.attrs.runtimeLayout).toEqual(before.doc.attrs.runtimeLayout);
  });

  it("takes a field off again, and a style with nothing left says nothing", () => {
    const before = state([paragraph("p", "正文")]);
    const after = before.apply(chalkLeeStyleTransaction(before, "body", { lineHeight: null })!);
    expect(layoutOf(after)?.styles?.paragraphs.body).toBeUndefined();
    expect(layoutOf(after)?.styles?.paragraphs.h2.look.fontSizePt).toBe(14);
  });

  it("leaves the document without a style sheet when the last style goes", () => {
    const only: ChalkLeeStyleTable = { version: 1, paragraphs: { "q.stem": { id: "q.stem", name: "题干", look: { fontWeight: "bold" } } } };
    const before = state([paragraph("p", "题干")], { boxStyles: {}, styles: only });
    const after = before.apply(chalkLeeStyleTransaction(before, "q.stem", { fontWeight: null })!);
    expect(layoutOf(after)?.styles).toBeUndefined();
    expect(chalkLeeOwnStyleCount(layoutOf(after))).toBe(0);
  });

  it("keeps a number outside the ranges the style sheet allows out of the file", () => {
    const before = state([paragraph("p", "正文")]);
    expect(chalkLeeStylePatchProblem({ fontSizePt: 999 })).toContain("字号");
    expect(chalkLeeStyleTransaction(before, "body", { fontSizePt: 999 })).toBeNull();
    expect(chalkLeeStyleTransaction(before, "body", { lineHeight: 9 })).toBeNull();
    expect(chalkLeeStyleTransaction(before, "body", { border: { style: "solid", widthPt: 500, color: "#000000" } })).toBeNull();
    expect(chalkLeeStylePatchProblem({ firstLineIndentPt: -21 })).toBeNull();
  });

  it("reads a style with what it is based on, and writes only what the style itself sets", () => {
    const based: ChalkLeeStyleTable = {
      version: 1,
      paragraphs: {
        body: { id: "body", name: "正文", look: { fontSizePt: 10.5, lineHeight: 1.5 } },
        note: { id: "note", name: "注", basedOn: "body", look: { color: "#666666" } }
      }
    };
    const before = state([paragraph("p", "注")], { boxStyles: {}, styles: based });
    expect(chalkLeeStyleLookIn(before, "note")).toEqual({ fontSizePt: 10.5, lineHeight: 1.5, color: "#666666" });
    const after = before.apply(chalkLeeStyleTransaction(before, "note", { color: null })!);
    expect(layoutOf(after)?.styles?.paragraphs.note).toEqual({ id: "note", name: "注", basedOn: "body", look: {} });
  });

  it("takes a style off the document, so its paragraphs show the template's look again", () => {
    const before = state([heading("a", 2, "标题")]);
    const after = before.apply(chalkLeeStyleResetTransaction(before, "h2")!);
    expect(layoutOf(after)?.styles?.paragraphs.h2).toBeUndefined();
    expect(chalkLeeStyleResetTransaction(before, "q.stem")).toBeNull();
  });

  it("names the paragraph types the panel lists", () => {
    expect(["h1", "h2", "h3", "h4", "h5", "h6", "body", "q.stem", "q.option", "role.byline"].map(chalkLeeStyleKeyLabel))
      .toEqual(["标题 1", "标题 2", "标题 3", "标题 4", "标题 5", "标题 6", "正文", "题干", "选项", "byline"]);
    // A question card names the part after what the question is for.
    expect(["q.example", "q.practice.stem", "q.homework.answer"].map(chalkLeeStyleKeyLabel))
      .toEqual(["例题·题目", "练习·题干", "作业·答案"]);
  });

  it("finds the 特殊段落 the document has named", () => {
    const before = state([paragraph("a", "作者", { role: "byline" }), paragraph("b", "关键词", { role: "key" }), paragraph("c", "正文")]);
    expect(chalkLeeRoleKeys(before.doc)).toEqual(["role.byline", "role.key"]);
    expect(chalkLeeRoleKeys(state([paragraph("c", "正文")]).doc)).toEqual([]);
  });

  it("takes one style's look out of a sheet without touching the rest", () => {
    const table = chalkLeeStyleTableWith(styles, "h2", { fontSizePt: null, spaceBeforePt: null });
    expect(table?.paragraphs.h2).toBeUndefined();
    expect(table?.paragraphs.body).toEqual(styles.paragraphs.body);
    expect(chalkLeeStyleTableWith(undefined, "body", { lineHeight: 2 })?.paragraphs.body)
      .toEqual({ id: "body", name: "正文", look: { lineHeight: 2 } });
  });

  it("writes a category's numbering in one undoable step, on its own", () => {
    const before = state([paragraph("p", "正文")]);
    const after = before.apply(chalkLeeCategoryNumberTransaction(before, "practice", { label: "练", labelColor: "#aa0000" })!);
    expect(chalkLeeCategoryNumberIn(after, "practice")).toMatchObject({ label: "练", labelColor: "#aa0000", brackets: false });
    // The other categories keep the default wording, and the paragraph styles are untouched.
    expect(chalkLeeCategoryNumberIn(after, "example")?.label).toBe("例");
    expect(layoutOf(after)?.styles?.paragraphs).toEqual(styles.paragraphs);
    let restored = after;
    undo(after, transaction => { restored = after.apply(transaction); });
    expect(layoutOf(restored)?.styles).toEqual(styles);
    // 改回默认就不必再写这一项。
    const back = after.apply(chalkLeeCategoryNumberTransaction(after, "practice", { label: "练习", labelColor: null })!);
    expect(layoutOf(back)?.styles).toEqual(styles);
  });
});
