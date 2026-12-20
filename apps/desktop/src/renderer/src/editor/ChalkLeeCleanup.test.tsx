import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { history } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { EditorState, Selection, type Transaction } from "@tiptap/pm/state";
import { ChalkLeeDocumentNode, ChalkLeeParagraphNode } from "./extensions/nodes";
import { chalkLeeStructuralExtensions } from "./extensions/questionNodes";
import { ChalkLeeCleanupDialog } from "./ChalkLeeCleanup";

let root: Root;
let container: HTMLElement;

const schema = getSchema([
  StarterKit.configure({ document: false, paragraph: false }),
  ChalkLeeDocumentNode,
  ChalkLeeParagraphNode,
  ...chalkLeeStructuralExtensions
]);
const paragraph = (id: string, text: string) => schema.nodes.paragraph.create({ id }, text ? schema.text(text) : undefined);

/** An editor the dialog can read and dispatch into, hearing its own changes as the real one does. */
function fakeEditor(content: ProseMirrorNode[]) {
  const doc = schema.nodes.doc.create(null, content);
  let state = EditorState.create({ doc, selection: Selection.atStart(doc), plugins: [history()] });
  const listeners = new Set<() => void>();
  const editor = {
    get state() { return state; },
    on(_event: string, listener: () => void) { listeners.add(listener); },
    off(_event: string, listener: () => void) { listeners.delete(listener); },
    view: {
      dispatch(transaction: Transaction) {
        state = state.apply(transaction);
        for (const listener of listeners) listener();
      }
    },
    chain() {
      return {
        focus() { return this; },
        setTextSelection() { return this; },
        scrollIntoView() { return this; },
        run() { return true; }
      };
    }
  };
  return { editor, doc: () => state.doc };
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

const rows = () => [...document.body.querySelectorAll<HTMLElement>(".chalklee-cleanup-list > li")];
const counts = () => Object.fromEntries(rows().map(row => [
  row.querySelector(".chalklee-cleanup-name")?.textContent,
  row.querySelector(".chalklee-cleanup-count")?.textContent
]));
const button = (label: string) => [...document.body.querySelectorAll<HTMLButtonElement>(".chalklee-cleanup button")]
  .find(item => item.textContent === label)!;
const press = (element: Element | undefined) => act(() => { (element as HTMLElement).click(); });

function open(content: ProseMirrorNode[]) {
  const harness = fakeEditor(content);
  act(() => root.render(<ChalkLeeCleanupDialog editor={harness.editor as never} onClose={() => {}} />));
  return harness;
}

describe("智能清理", () => {
  it("counts what is there to clean, and shows a sample with the spaces drawn out", () => {
    open([paragraph("a", "　 解方程　 "), paragraph("b", "解　　方程"), paragraph("c", ""), paragraph("d", "")]);
    expect(counts()).toEqual({ 段首空格: "1", 段尾空格: "1", 段内多余空格: "1", 多余空行: "1" });
    const sample = rows()[0].querySelector(".chalklee-cleanup-sample code")?.textContent;
    // 空格在清单里是看得见的记号，不然看不出要清哪儿。
    expect(sample).toBe("□·解方程□·");
    expect(button("清理 4 处")).toBeTruthy();
  });

  it("cleans only the kinds left ticked, and says how many it cleared", () => {
    const harness = open([paragraph("a", "　 解　　方程　 "), paragraph("b", ""), paragraph("c", "")]);
    const inner = rows()[2].querySelector("input")!;
    press(inner);
    expect(button("清理 3 处")).toBeTruthy();
    press(button("清理 3 处"));
    // 段首段尾的清掉了，段内的那两个空格因为取消勾选留了下来。
    expect(harness.doc().textContent).toBe("解　　方程");
    // 空行照旧删掉一行：连着空的只留一行。
    expect(harness.doc().content.content.map(node => node.type.name)).toEqual(["paragraph", "paragraph"]);
    expect(document.body.querySelector(".chalklee-cleanup-notice")?.textContent).toContain("已清理 3 处");
    // 清完之后清单跟着重读，按钮空下来。
    // 取消勾选的那一类还在：清单照实说还剩 1 处。
    expect(counts()).toEqual({ 段首空格: "0", 段尾空格: "0", 段内多余空格: "1", 多余空行: "0" });
    expect(button("清理").hasAttribute("disabled")).toBe(true);
  });

  it("offers nothing to press on a paper that is already clean", () => {
    open([paragraph("a", "干净的一段"), paragraph("b", "the answer")]);
    expect(button("清理").hasAttribute("disabled")).toBe(true);
    expect(document.body.querySelector(".chalklee-cleanup-lead")?.textContent).toContain("没有多余的空格和空行");
  });
});
