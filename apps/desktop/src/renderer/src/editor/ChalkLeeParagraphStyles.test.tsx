import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import { CHALKLEE_STANDARD_APPEARANCE, type ChalkLeeStyleTable } from "@chalklee/format";
import { ChalkLeeDocumentNode, ChalkLeeHeadingNode, ChalkLeeParagraphNode } from "./extensions/nodes";
import { chalkLeeStructuralExtensions } from "./extensions/questionNodes";
import { ChalkLeeParagraphStyles } from "./ChalkLeeParagraphStyles";
import type { ChalkLeeEditorLayout } from "./layoutAppearance";

let root: Root;
let container: HTMLElement;

const schema = getSchema([
  StarterKit.configure({ document: false, paragraph: false, heading: false }),
  ChalkLeeDocumentNode, ChalkLeeParagraphNode, ChalkLeeHeadingNode, ...chalkLeeStructuralExtensions
]);
const paragraph = (id: string, text = "") => schema.nodes.paragraph.create({ id }, text ? schema.text(text) : undefined);
const heading = (id: string, level: number, text: string) => schema.nodes.heading.create({ id, level }, schema.text(text));
const styles: ChalkLeeStyleTable = {
  version: 1,
  paragraphs: { h2: { id: "h2", name: "标题 2", look: { fontSizePt: 14 } } }
};

/** An editor whose state the panel can read and whose dispatches it hears about, as the real one does. */
function fakeEditor(layout: ChalkLeeEditorLayout) {
  const doc = schema.nodes.doc.create({ runtimeLayout: layout }, [heading("h", 2, "一、知识梳理"), paragraph("p", "正文")]);
  let state = EditorState.create({ doc, selection: TextSelection.create(doc, 1) });
  const listeners = new Set<() => void>();
  return {
    get state() { return state; },
    on(_event: string, listener: () => void) { listeners.add(listener); },
    off(_event: string, listener: () => void) { listeners.delete(listener); },
    view: { dispatch(transaction: Transaction) { state = state.apply(transaction); for (const listener of listeners) listener(); } }
  };
}

beforeEach(() => {
  const { window, document } = parseHTML("<html><body><div id='root'></div></body></html>");
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.getElementById("root")!;
  root = createRoot(container);
});

afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

const layoutOf = (editor: ReturnType<typeof fakeEditor>) => (editor.state.doc.attrs.runtimeLayout as ChalkLeeEditorLayout).styles;
const rows = () => [...container.querySelectorAll<HTMLButtonElement>(".chalklee-style-row")];
const row = (label: string) => rows().find(item => item.textContent?.startsWith(label))!;
const press = (element: Element) => act(() => { (element as HTMLElement).click(); });

describe("段落样式 panel", () => {
  it("lists every paragraph type, and a card for each kind of question", () => {
    const editor = fakeEditor({ boxStyles: {}, styles });
    act(() => root.render(<ChalkLeeParagraphStyles editor={editor as never} body={CHALKLEE_STANDARD_APPEARANCE.body} hasQuestions />));
    const headers = [...container.querySelectorAll(".chalklee-inspector-section > header > strong")].map(item => item.textContent);
    expect(headers).toEqual(["段落类型", "例题", "练习", "作业", "标题 2", "段落", "边框与底色", "分页"]);
    expect(rows().map(item => item.textContent)).toEqual([
      "标题 1跟随模板", "标题 2已设", "标题 3跟随模板", "标题 4跟随模板", "标题 5跟随模板", "标题 6跟随模板", "正文跟随模板",
      // 例题, 练习 and 作业 each say what 题目, 题干, 选项, 答案 and 解析 look like.
      ...["题目", "题干", "选项", "答案", "解析"].map(name => `${name}跟随模板`),
      ...["题目", "题干", "选项", "答案", "解析"].map(name => `${name}跟随模板`),
      ...["题目", "题干", "选项", "答案", "解析"].map(name => `${name}跟随模板`)
    ]);
    expect(row("标题 2").getAttribute("aria-pressed")).toBe("true");
  });

  it("writes a question's part in its own card, beside the same part of the others", () => {
    const editor = fakeEditor({ boxStyles: {}, styles });
    act(() => root.render(<ChalkLeeParagraphStyles editor={editor as never} body={CHALKLEE_STANDARD_APPEARANCE.body} hasQuestions />));
    const cards = [...container.querySelectorAll<HTMLElement>(".chalklee-inspector-section")];
    const practice = cards.find(card => card.querySelector("header strong")?.textContent === "练习")!;
    const stem = [...practice.querySelectorAll<HTMLButtonElement>(".chalklee-style-row")].find(item => item.textContent?.startsWith("题干"))!;
    press(stem);
    expect(stem.getAttribute("aria-pressed")).toBe("true");
    // The choices below are the 练习 stem's own.
    expect(container.textContent).toContain("练习·题干");
    press([...container.querySelectorAll<HTMLButtonElement>("[role='switch']")].find(item => item.getAttribute("aria-label") === "加粗")!);
    expect(layoutOf(editor)?.paragraphs["q.practice.stem"]).toEqual({ id: "q.practice.stem", name: "练习·题干", look: { fontWeight: "bold" } });
    // The example's own stem is untouched.
    expect(layoutOf(editor)?.paragraphs["q.example.stem"]).toBeUndefined();
  });

  it("shows the chosen type's choices, and writes a field where the style keeps it", () => {
    const editor = fakeEditor({ boxStyles: {}, styles });
    act(() => root.render(<ChalkLeeParagraphStyles editor={editor as never} body={CHALKLEE_STANDARD_APPEARANCE.body} hasQuestions={false} />));
    expect(container.textContent).toContain("标题 2");
    const bold = () => [...container.querySelectorAll<HTMLButtonElement>("[role='switch']")].find(item => item.getAttribute("aria-label") === "加粗")!;
    press(bold());
    expect(layoutOf(editor)?.paragraphs.h2.look).toEqual({ fontSizePt: 14, fontWeight: "bold" });
    expect(container.querySelector("[role='switch'][aria-label='加粗']")?.getAttribute("aria-checked")).toBe("true");
  });

  it("takes a type back to the application's own look, saying so", () => {
    const editor = fakeEditor({ boxStyles: {}, styles });
    act(() => root.render(<ChalkLeeParagraphStyles editor={editor as never} body={CHALKLEE_STANDARD_APPEARANCE.body} hasQuestions={false} />));
    const reset = [...container.querySelectorAll("button")].find(item => item.textContent === "用默认样式")!;
    press(reset);
    expect(layoutOf(editor)?.paragraphs.h2).toBeUndefined();
    expect(row("标题 2").textContent).toBe("标题 2跟随模板");
  });

  it("writes a style for 正文 when none of the headings is set", () => {
    const editor = fakeEditor({ boxStyles: {} });
    act(() => root.render(<ChalkLeeParagraphStyles editor={editor as never} body={CHALKLEE_STANDARD_APPEARANCE.body} hasQuestions={false} />));
    expect(row("正文").getAttribute("aria-pressed")).toBe("true");
    press([...container.querySelectorAll<HTMLButtonElement>("[role='switch']")].find(item => item.getAttribute("aria-label") === "斜体")!);
    expect(layoutOf(editor)?.paragraphs.body).toEqual({ id: "body", name: "正文", look: { italic: true } });
  });

  it("numbers a category's questions in that category's own card", () => {
    const editor = fakeEditor({ boxStyles: {}, styles });
    act(() => root.render(<ChalkLeeParagraphStyles editor={editor as never} body={CHALKLEE_STANDARD_APPEARANCE.body} hasQuestions />));
    const practice = [...container.querySelectorAll<HTMLElement>(".chalklee-inspector-section")]
      .find(card => card.querySelector("header strong")?.textContent === "练习")!;
    press([...practice.querySelectorAll<HTMLButtonElement>(".chalklee-style-row")].find(item => item.textContent?.startsWith("题目"))!);
    expect([...container.querySelectorAll(".chalklee-inspector-section > header > strong")].map(item => item.textContent))
      .toEqual(["段落类型", "例题", "练习", "作业", "编号", "练习·题目", "段落", "边框与底色", "分页"]);
    // 这一类题自己从头数：练习1、练习2。
    expect(container.textContent).toContain("练习1、练习2");
    press([...container.querySelectorAll<HTMLButtonElement>("[role='switch']")].find(item => item.getAttribute("aria-label") === "用【】括起")!);
    expect(layoutOf(editor)?.categories?.practice).toEqual({ brackets: true });
    // 加不加括注，纸上跟着变，卡片里的说明也照新的写法写。
    expect(container.textContent).toContain("【练习1】、【练习2】");
    expect(container.querySelector<HTMLInputElement>("input[aria-label='练习·题目前缀']")?.value).toBe("练习");
  });
});
