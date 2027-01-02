import { getSchema, type Extension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { EditorState, NodeSelection, TextSelection, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chalkLeeAnswerBracketOf } from "../../../shared/document/answerBracket";
import { ChalkLeeAnswerBracketExtension } from "./answerBrackets";
import { chalkLeeChoiceBracketTransaction, insertChalkLeeChoiceBracket } from "./answerBracketInsertion";
import { ChalkLeeBlankTypingExtension, chalkLeeBlankButtonLabel, chalkLeeBlankShortcut } from "./blankTyping";
import { ChalkLeeBlankNode, ChalkLeeDocumentNode, ChalkLeeInlineMathNode, ChalkLeeParagraphNode } from "./extensions/nodes";
import { chalkLeeStructuralExtensions } from "./extensions/questionNodes";

const schema = getSchema([
  StarterKit.configure({ document: false, paragraph: false }),
  ChalkLeeDocumentNode, ChalkLeeParagraphNode, ChalkLeeBlankNode, ChalkLeeInlineMathNode, ...chalkLeeStructuralExtensions
]);
const text = (value: string) => ({ type: "text", text: value });
const paragraph = (content: unknown[]) => ({ type: "paragraph", attrs: { id: "p" }, content });
const line = (...content: unknown[]): ProseMirrorNode => schema.nodeFromJSON({ type: "doc", content: [paragraph(content)] });
const question = (id: string, ...lines: unknown[][]): ProseMirrorNode => schema.nodeFromJSON({
  type: "doc",
  content: [{ type: "question", attrs: { id, number: { mode: "auto" } }, content: [
    { type: "questionStem", attrs: { id: `${id}:stem` }, content: lines.map(paragraph) }
  ] }]
});
/** Where `needle` starts in the doc's text, moved `offset` characters into it. */
function at(doc: ProseMirrorNode, needle: string, offset = 0) {
  let found = -1;
  doc.descendants((node, position) => {
    if (found >= 0) return false;
    if (node.isText && node.text!.includes(needle)) found = position + node.text!.indexOf(needle) + offset;
    return true;
  });
  if (found < 0) throw new Error(`没有找到：${needle}`);
  return found;
}
const caret = (doc: ProseMirrorNode, position: number, end = position) => EditorState.create({ doc, selection: TextSelection.create(doc, position, end) });
const keys = (extension: Extension) => {
  const build = extension.config.addKeyboardShortcuts as ((this: unknown) => Record<string, () => boolean>) | undefined;
  return build ? Object.keys(build.call({ editor: {} })) : [];
};

function fakeView(state: EditorState, editable = true) {
  let current = state;
  return {
    get state() { return current; },
    editable,
    dispatch(transaction: Transaction) { current = current.apply(transaction); },
    focus: vi.fn()
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("选择题括号的快捷键", () => {
  it("按键绑在编辑器上：Ctrl+K 填空线，Ctrl+Shift+K 选择题括号", () => {
    expect(keys(ChalkLeeBlankTypingExtension)).toEqual(["Mod-k"]);
    expect(keys(ChalkLeeAnswerBracketExtension)).toEqual(["Mod-Shift-k"]);
  });

  it("没有选中文字时在光标处插入（　　），光标留在两个空格中间", () => {
    const doc = line(text("最小的数是"));
    const state = caret(doc, at(doc, "最小的数是", "最小的数是".length));
    const next = state.apply(chalkLeeChoiceBracketTransaction(state)!);
    expect(next.doc.textContent).toBe("最小的数是（　　）");
    expect(next.doc.textBetween(next.selection.from - 1, next.selection.from + 1)).toBe("\u3000\u3000");
    // 接着打 A，答案落在括号正中。
    const typed = next.apply(next.tr.insertText("A", next.selection.from, next.selection.from));
    expect(typed.doc.textContent).toBe("最小的数是（　A　）");
    expect(chalkLeeAnswerBracketOf({ lines: [typed.doc.textContent], blank: false, fixed: false }, "stem")?.spot?.answer).toBe("A");
  });

  it("插入在行内公式后面，公式不参与括号识别", () => {
    const doc = schema.nodeFromJSON({ type: "doc", content: [paragraph([
      text("若"), { type: "mathInline", attrs: { id: "m", latex: "x=2" } }, text("，则等于")
    ])] });
    const state = caret(doc, at(doc, "，则等于", "，则等于".length));
    const next = state.apply(chalkLeeChoiceBracketTransaction(state)!);
    expect(next.doc.textContent).toBe("若，则等于（　　）");
    expect(next.doc.firstChild!.child(1).type.name).toBe("mathInline");
  });

  it("选中文字时不改动选区，跨段选区也一样", () => {
    const doc = line(text("正确的是甲"));
    expect(chalkLeeChoiceBracketTransaction(caret(doc, at(doc, "正确"), at(doc, "正确", 2)))).toBeNull();
    const two = schema.nodeFromJSON({ type: "doc", content: [paragraph([text("第一段")]), paragraph([text("第二段")])] });
    expect(chalkLeeChoiceBracketTransaction(caret(two, at(two, "第一段"), at(two, "第二段", 2)))).toBeNull();
  });

  it("光标已经在空括号里，或同一题干已有空括号时，不再插入", () => {
    const inside = line(text("正确的是（　　）。"));
    const empty = at(inside, "（");
    expect(chalkLeeChoiceBracketTransaction(caret(inside, empty + 2))).toBeNull();
    expect(chalkLeeChoiceBracketTransaction(caret(inside, empty + 1))).toBeNull();
    // 紧挨着括号外侧不在括号里。
    expect(chalkLeeChoiceBracketTransaction(caret(inside, empty))).not.toBeNull();
    // 半角括号和只写了两个空格的一样算已有。
    for (const written of ["( )", "（）", "（  ）"]) {
      const doc = question("q", [text(`正确的是${written}。`)]);
      expect(chalkLeeChoiceBracketTransaction(caret(doc, at(doc, "。")))).toBeNull();
    }
    // 题干里另起一段写了括号，也算这道题已经有了。
    const stem = question("q", [text("正确的是")], [text("（　　）")]);
    expect(chalkLeeChoiceBracketTransaction(caret(stem, at(stem, "正确的是", 4)))).toBeNull();
  });

  it("另一道没有括号的题照常可以插入；公式里的括号不算数", () => {
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [
        { type: "question", attrs: { id: "q1", number: { mode: "auto" } }, content: [
          { type: "questionStem", attrs: { id: "s1" }, content: [paragraph([text("正确的是（　　）。")])] }
        ] },
        { type: "question", attrs: { id: "q2", number: { mode: "auto" } }, content: [
          { type: "questionStem", attrs: { id: "s2" }, content: [paragraph([
            text("若"), { type: "mathInline", attrs: { id: "m", latex: "f(x)=(A)" } }, text("，则")
          ])] }
        ] }
      ]
    });
    const state = caret(doc, at(doc, "，则", 2));
    const next = state.apply(chalkLeeChoiceBracketTransaction(state)!);
    expect(next.doc.child(1).textContent).toBe("若，则（　　）");
    expect(next.doc.child(0).textContent).toBe("正确的是（　　）。");
  });

  it("只读视图或非段落里不生效", () => {
    const doc = line(text("正确的是"));
    const state = caret(doc, at(doc, "正确的是", 4));
    const readOnly = fakeView(state, false);
    expect(insertChalkLeeChoiceBracket(readOnly as unknown as EditorView)).toBe(false);
    expect(readOnly.state.doc.textContent).toBe("正确的是");
    const view = fakeView(state);
    expect(insertChalkLeeChoiceBracket(view as unknown as EditorView)).toBe(true);
    expect(view.state.doc.textContent).toBe("正确的是（　　）");
    expect(view.state.selection.from).toBe(state.selection.from + 2);
    expect(view.focus).toHaveBeenCalled();
  });
});

describe("填空线按钮上的快捷键提示", () => {
  const doc = line(text("当x=2时取最大值 max"));
  const mathDoc = schema.nodeFromJSON({ type: "doc", content: [paragraph([
    text("当"), { type: "mathInline", attrs: { id: "m", latex: "x=2" } }, text("时取最大值 max")
  ])] });
  const withBlank = schema.nodeFromJSON({ type: "doc", content: [paragraph([
    text("结果是"), { type: "blank", attrs: { id: "b", widthPt: 72, answer: "3" } }
  ])] });

  it("按平台显示 Ctrl+K 或 ⌘K", () => {
    vi.stubGlobal("window", { chalkLee: { platform: "win32" } });
    expect(chalkLeeBlankShortcut()).toBe("Ctrl+K");
    vi.stubGlobal("window", { chalkLee: { platform: "darwin" } });
    expect(chalkLeeBlankShortcut()).toBe("⌘K");
  });

  it("能插入或转换时带上快捷键，不能时只说明原因", () => {
    vi.stubGlobal("window", { chalkLee: { platform: "win32" } });
    expect(chalkLeeBlankButtonLabel(caret(doc, at(doc, "时")))).toBe("填空线（Ctrl+K）");
    expect(chalkLeeBlankButtonLabel(caret(doc, at(doc, "时"), at(doc, "时", 5)))).toBe("选中内容变填空（Ctrl+K）");
    expect(chalkLeeBlankButtonLabel(caret(mathDoc, at(mathDoc, "时"), at(mathDoc, "时", 3)))).toBe("选中内容变填空（Ctrl+K）");
    const acrossDoc = schema.nodeFromJSON({ type: "doc", content: [paragraph([text("第一段")]), paragraph([text("第二段")])] });
    const across = caret(acrossDoc, at(acrossDoc, "第一段"), at(acrossDoc, "第二段", 2));
    expect(chalkLeeBlankButtonLabel(across)).toBe("填空线仅支持同一段里的文字和公式");
    const chosenBlank = EditorState.create({ doc: withBlank, selection: NodeSelection.create(withBlank, at(withBlank, "结果是", 3)) });
    expect(chalkLeeBlankButtonLabel(chosenBlank)).toBe("填空变回文字（Ctrl+K）");
  });
});
