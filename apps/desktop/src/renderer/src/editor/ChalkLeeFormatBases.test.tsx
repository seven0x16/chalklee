import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { EditorState, Selection, type Transaction } from "@tiptap/pm/state";
import type { MarkerRuleSet } from "../../../shared/conversion/markerRules";
import { ChalkLeeDocumentNode, ChalkLeeHeadingNode, ChalkLeeParagraphNode } from "./extensions/nodes";
import { chalkLeeStructuralExtensions } from "./extensions/questionNodes";
import { ChalkLeeFormatBasesDialog } from "./ChalkLeeFormatBases";

let root: Root;
let container: HTMLElement;

const schema = getSchema([
  StarterKit.configure({ document: false, paragraph: false, heading: false }),
  ChalkLeeDocumentNode, ChalkLeeParagraphNode, ChalkLeeHeadingNode, ...chalkLeeStructuralExtensions
]);
const text = (id: string, words: string) => schema.nodes.paragraph.create({ id }, schema.text(words));
const question = (id: string, words: string) => schema.nodes.question.create({ id, number: { mode: "auto" } },
  schema.nodes.questionStem.create({ id: `${id}_stem` }, text(`${id}_body`, words)));

/** An editor the dialog can read and dispatch into, hearing its own changes as the real one does. */
function fakeEditor(content: Parameters<typeof schema.nodes.doc.create>[1]) {
  const doc = schema.nodes.doc.create(null, content);
  let state = EditorState.create({ doc, selection: Selection.atStart(doc) });
  const listeners = new Set<() => void>();
  return {
    get state() { return state; },
    on(_event: string, listener: () => void) { listeners.add(listener); },
    off(_event: string, listener: () => void) { listeners.delete(listener); },
    view: { dispatch(transaction: Transaction) { state = state.apply(transaction); for (const listener of listeners) listener(); } },
    chain() {
      return { focus() { return this; }, setTextSelection() { return this; }, scrollIntoView() { return this; }, run() { return true; } };
    }
  };
}

const EXAMPLE: MarkerRuleSet["rules"][number] = { id: "r1", kind: "question", prefix: "例", number: "arabic", suffix: "．", category: "example" };
const saved: MarkerRuleSet = {
  version: 1,
  rules: [EXAMPLE, { id: "r2", kind: "answer", prefix: "【答案】", number: "none", suffix: "" }]
};
/** The markers the workspace keeps for this test; a test may start from others. */
let stored: MarkerRuleSet = saved;
const saveConversionRules = vi.fn(async (rules: MarkerRuleSet) => rules);

beforeEach(() => {
  const { window, document } = parseHTML("<html><body><div id='root'></div></body></html>");
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.getElementById("root")!;
  root = createRoot(container);
  Object.assign(window, { chalkLee: { getConversionRules: async () => stored, saveConversionRules } });
  stored = saved;
  saveConversionRules.mockClear();
});

afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

const rowInputs = () => [...document.body.querySelectorAll<HTMLInputElement>(".chalklee-format-bases-row input:not([type=checkbox])")];
const ticks = () => [...document.body.querySelectorAll<HTMLInputElement>(".chalklee-format-bases-remove input")];
const button = (label: string) => [...document.body.querySelectorAll<HTMLButtonElement>(".chalklee-format-bases button")]
  .find(item => item.textContent?.trim() === label)!;
const summary = () => document.body.querySelector(".chalklee-format-bases-preview")?.textContent ?? "";
const press = (element: Element) => act(() => { (element as HTMLElement).click(); });
const open = async (editor: ReturnType<typeof fakeEditor>, onClose = vi.fn()) => {
  await act(async () => { root.render(<ChalkLeeFormatBasesDialog editor={editor as never} onClose={onClose} />); });
  return onClose;
};

describe("整理文档", () => {
  it("opens with the markers the workspace keeps, and what the paper's own questions print", async () => {
    const editor = fakeEditor([question("a", "例1．计算"), question("b", "例2．化简"), question("c", "练习3．解方程")]);
    await open(editor);
    // 工作区里的题目标记排成一行行；答案标记不是依据，不列出来。
    expect(rowInputs().map(input => input.value)).toEqual(["例1．"]);
    expect(ticks().map(tick => tick.checked)).toEqual([true]);
    // 原稿里另外的一种开头，点一下就写进来。
    expect(document.body.querySelector(".chalklee-format-bases-add")?.textContent).toContain("练习1．");
    expect(summary()).toContain("能找到 2 道题");
    expect(summary()).toContain("例题 2");
  });

  it("sets the questions' kinds and takes the markers out of their words, then keeps the workspace's markers", async () => {
    const editor = fakeEditor([question("a", "例1． 计算下列各式的值"), question("b", "例2．化简")]);
    await open(editor);
    expect(button("整理 2 道题").disabled).toBe(false);
    await act(async () => { button("整理 2 道题").click(); });
    expect([0, 1].map(index => editor.state.doc.child(index).attrs.category)).toEqual(["example", "example"]);
    expect([0, 1].map(index => editor.state.doc.child(index).textContent)).toEqual(["计算下列各式的值", "化简"]);
    // 题类选了才算依据；答案标记照旧留着。
    expect(saveConversionRules).toHaveBeenCalledWith({
      version: 1,
      rules: [expect.objectContaining({ prefix: "【答案】" }), expect.objectContaining({ prefix: "例", category: "example" })]
    });
    expect(document.body.querySelector(".chalklee-format-bases-notice")?.textContent).toContain("已整理 2 道题");
  });

  it("leaves the words when the workspace keeps the marker's words", async () => {
    stored = { version: 1, rules: [{ ...EXAMPLE, removeText: false }] };
    const editor = fakeEditor([question("a", "例1．计算")]);
    await open(editor);
    expect(ticks().map(tick => tick.checked)).toEqual([false]);
    expect(summary()).not.toContain("个字");
    await act(async () => { button("整理 1 道题").click(); });
    expect(editor.state.doc.child(0).textContent).toBe("例1．计算");
    expect(editor.state.doc.child(0).attrs.category).toBe("example");
    expect(saveConversionRules.mock.calls[0][0].rules.find(rule => rule.kind === "question")).toMatchObject({ removeText: false });
  });

  it("says so when the writings match nothing, and closes on Escape", async () => {
    const editor = fakeEditor([question("a", "计算下列各式的值")]);
    const onClose = await open(editor);
    expect(summary()).toContain("还没有对上题");
    expect(button("整理").disabled).toBe(true);
    act(() => {
      document.body.querySelector(".chalklee-format-bases")!.dispatchEvent(Object.assign(
        new (document.defaultView as unknown as { Event: typeof Event }).Event("keydown", { bubbles: true }), { key: "Escape" }
      ));
    });
    expect(onClose).toHaveBeenCalled();
  });
});
