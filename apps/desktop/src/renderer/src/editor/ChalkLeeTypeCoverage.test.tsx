import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { EditorState, Selection, type Transaction } from "@tiptap/pm/state";
import { ChalkLeeDocumentNode, ChalkLeeHeadingNode, ChalkLeeParagraphNode } from "./extensions/nodes";
import { chalkLeeStructuralExtensions } from "./extensions/questionNodes";
import { ChalkLeeTypeCoverageDialog } from "./ChalkLeeTypeCoverage";

let root: Root;
let container: HTMLElement;

const schema = getSchema([
  StarterKit.configure({ document: false, paragraph: false, heading: false }),
  ChalkLeeDocumentNode, ChalkLeeParagraphNode, ChalkLeeHeadingNode, ...chalkLeeStructuralExtensions
]);
const text = (id: string, words: string) => schema.nodes.paragraph.create({ id }, schema.text(words));
const question = (id: string) => schema.nodes.question.create({ id, number: { mode: "auto" } },
  schema.nodes.questionStem.create({ id: `${id}_stem` }, text(`${id}_body`, `第 ${id} 题`)));

/** An editor the dialog can read and dispatch into, hearing its own changes as the real one does. */
function fakeEditor(content: Parameters<typeof schema.nodes.doc.create>[1], onLocate = vi.fn()) {
  const doc = schema.nodes.doc.create(null, content);
  let state = EditorState.create({ doc, selection: Selection.atStart(doc) });
  const listeners = new Set<() => void>();
  const dispatched: Transaction[] = [];
  const editor = {
    get state() { return state; },
    on(_event: string, listener: () => void) { listeners.add(listener); },
    off(_event: string, listener: () => void) { listeners.delete(listener); },
    view: {
      dispatch(transaction: Transaction) {
        dispatched.push(transaction);
        state = state.apply(transaction);
        for (const listener of listeners) listener();
      }
    },
    chain() {
      return {
        focus() { return this; },
        setTextSelection(position: number) { onLocate(position); return this; },
        scrollIntoView() { return this; },
        run() { return true; }
      };
    }
  };
  return { editor, dispatched, onLocate, doc: () => state.doc };
}

const classifyBlocks = vi.fn();

beforeEach(() => {
  const { window, document } = parseHTML("<html><body><div id='root'></div></body></html>");
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.getElementById("root")!;
  root = createRoot(container);
  classifyBlocks.mockReset();
  Object.assign(window, { chalkLee: { classifyBlocks } });
});

afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

const rows = () => [...document.body.querySelectorAll<HTMLElement>(".chalklee-type-coverage-list > li")];
const counts = () => Object.fromEntries([...document.body.querySelectorAll<HTMLElement>(".chalklee-type-coverage-counts > div")]
  .map(item => [item.firstElementChild?.textContent, item.lastElementChild?.textContent]));
const button = (label: string) => [...document.body.querySelectorAll<HTMLButtonElement>(".chalklee-type-coverage button")]
  .find(item => item.textContent === label)!;
const press = (element: Element) => act(() => { (element as HTMLElement).click(); });

function open(editor: ReturnType<typeof fakeEditor>, onClose = vi.fn()) {
  act(() => root.render(<ChalkLeeTypeCoverageDialog editor={editor.editor as never} onClose={onClose} />));
  return onClose;
}

describe("段落类型清单", () => {
  it("shows how many paragraphs of each type there are, and which ones look like headings", () => {
    const editor = fakeEditor([schema.nodes.heading.create({ id: "h", level: 1 }, schema.text("一、二次根式")), text("a", "（一）最简二次根式"), text("p", "正文一段。")]);
    open(editor);
    expect(counts()).toEqual({
      "标题 1": "1", "标题 2": "0", "标题 3": "0", "标题 4": "0", "标题 5": "0", "标题 6": "0", 正文: "2", 有序列表: "0", 无序列表: "0"
    });
    expect(rows().map(row => row.textContent)).toEqual(["（一）最简二次根式「（一）」开头的编号标题 2找到"]);
    expect(document.body.querySelector(".chalklee-type-coverage-lead")?.textContent).toContain("还有 1 处待确认");
  });

  it("sets the listed paragraphs as headings in one step, keeping their words", () => {
    const editor = fakeEditor([schema.nodes.heading.create({ id: "h", level: 1 }, schema.text("一、二次根式")), text("a", "（一）最简二次根式")]);
    open(editor);
    press(button("设为标题（1 段）"));
    const after = editor.doc();
    expect(after.child(1).type.name).toBe("heading");
    expect(after.child(1).attrs.level).toBe(2);
    expect(after.child(1).textContent).toBe("（一）最简二次根式");
    // 清单跟着文档变：这一段已经标好，不再列出来。
    expect(rows()).toEqual([]);
    expect(document.body.querySelector(".chalklee-type-coverage-notice")?.textContent).toContain("已把 1 段设为标题");
  });

  it("leaves a row a teacher unticks alone", () => {
    const editor = fakeEditor([text("a", "学习目标"), text("b", "（一）最简二次根式")]);
    open(editor);
    const ticks = [...document.body.querySelectorAll<HTMLInputElement>(".chalklee-type-coverage-list input[type=checkbox]")];
    act(() => { ticks[0].click(); });
    expect(button("设为标题（1 段）").disabled).toBe(false);
    press(button("设为标题（1 段）"));
    expect(editor.doc().child(0).type.name).toBe("paragraph");
    expect(editor.doc().child(1).type.name).toBe("heading");
  });

  it("gives every question its kind when the teacher says so, and counts them again", () => {
    const editor = fakeEditor([question("a"), question("b")]);
    open(editor);
    expect(document.body.querySelector(".chalklee-type-coverage-questions")?.textContent).toContain("2 道没写题类");
    press([...document.body.querySelectorAll<HTMLButtonElement>(".chalklee-type-coverage-assign > button")].find(item => item.textContent === "练习")!);
    expect([0, 1].map(index => editor.doc().child(index).attrs.category)).toEqual(["practice", "practice"]);
    expect(document.body.querySelector(".chalklee-type-coverage-questions")?.textContent).toContain("练习 2");
    expect(document.body.querySelector(".chalklee-type-coverage-assign")).toBeNull();
    expect(document.body.querySelector(".chalklee-type-coverage-notice")?.textContent).toContain("都设为练习");
  });

  it("goes to a paragraph and closes, so the caret is in the paper", () => {
    const editor = fakeEditor([text("a", "学习目标")]);
    const onClose = open(editor);
    press(button("找到"));
    expect(editor.onLocate).toHaveBeenCalledWith(1);
    expect(onClose).toHaveBeenCalled();
  });

  it("closes on Escape", () => {
    const onClose = open(fakeEditor([text("a", "学习目标")]));
    act(() => {
      document.body.querySelector(".chalklee-type-coverage")!.dispatchEvent(Object.assign(
        new (document.defaultView as unknown as { Event: typeof Event }).Event("keydown", { bubbles: true }), { key: "Escape" }
      ));
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("says so when there is nothing left to confirm", () => {
    open(fakeEditor([schema.nodes.heading.create({ id: "h", level: 2 }, schema.text("学习目标")), text("p", "正文一段。")]));
    expect(rows()).toEqual([]);
    expect(document.body.querySelector(".chalklee-type-coverage-empty")?.textContent).toContain("段落类型都标好了");
  });

  it("asks the AI about the listed paragraphs and takes its level, with how sure it is", async () => {
    const editor = fakeEditor([schema.nodes.heading.create({ id: "h", level: 1 }, schema.text("二次根式")), text("a", "学习目标")]);
    open(editor);
    classifyBlocks.mockResolvedValue({ unanswered: 0, blocks: [{ id: "a", type: "heading-3", confidence: 0.9, reason: "短行、在标题下面一级" }] });
    await act(async () => { button("用 AI 再看一遍（1 段）").click(); });
    const row = rows()[0];
    expect(row.textContent).toContain("AI 90%：标题 3");
    expect(row.textContent).toContain("短行、在标题下面一级");
    expect(row.querySelector("input")?.checked).toBe(true);
    // 它说标题 3，按下按钮就按标题 3 设，字不动。
    press(button("设为标题（1 段）"));
    expect(editor.doc().child(1).type.name).toBe("heading");
    expect(editor.doc().child(1).attrs.level).toBe(3);
  });

  it("leaves a line unticked when the AI reads it as body text or is unsure of itself", async () => {
    const editor = fakeEditor([text("a", "学习目标"), text("b", "（一）最简二次根式")]);
    open(editor);
    classifyBlocks.mockResolvedValue({ unanswered: 1, blocks: [
      { id: "a", type: "paragraph", confidence: 0.95 },
      { id: "b", type: "heading-2", confidence: 0.4 }
    ] });
    await act(async () => { button("用 AI 再看一遍（2 段）").click(); });
    expect(rows().map(row => row.getAttribute("data-skipped"))).toEqual(["true", "true"]);
    expect(button("设为标题").disabled).toBe(true);
    expect(document.body.querySelector(".chalklee-type-coverage-ai-row small")?.textContent)
      .toContain("2 段拿不准或说是正文，先没勾");
    // 老师不同意，自己勾上照样能设。
    act(() => { rows()[1].querySelector<HTMLInputElement>("input")!.click(); });
    expect(button("设为标题（1 段）").disabled).toBe(false);
  });

  it("keeps the rule's own list when the AI cannot be asked", async () => {
    const editor = fakeEditor([text("a", "学习目标")]);
    open(editor);
    classifyBlocks.mockRejectedValue(new Error("请先在设置的“ChalkLee AI”中添加模型服务。"));
    await act(async () => { button("用 AI 再看一遍（1 段）").click(); });
    expect(document.body.querySelector(".chalklee-type-coverage-ai-row small")?.textContent)
      .toContain("AI 没能看：请先在设置的“ChalkLee AI”中添加模型服务。");
    expect(rows().map(row => row.textContent)).toEqual(["学习目标短行、没有句末标点标题 2找到"]);
  });
});
