import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { history, undo } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import { ChalkLeeBlockMathNode, ChalkLeeDocumentNode, ChalkLeeHeadingNode, ChalkLeeInlineMathNode, ChalkLeeParagraphNode } from "./extensions/nodes";
import { chalkLeeStructuralExtensions } from "./extensions/questionNodes";
import { chalkLeeCleanupScan, chalkLeeCleanupTransaction } from "./cleanup";

const schema = getSchema([
  StarterKit.configure({ document: false, paragraph: false, heading: false }),
  ChalkLeeDocumentNode,
  ChalkLeeParagraphNode,
  ChalkLeeHeadingNode,
  ChalkLeeBlockMathNode,
  ChalkLeeInlineMathNode,
  ...chalkLeeStructuralExtensions
]);

const paragraph = (id: string, text: string, attrs: Record<string, unknown> = {}) =>
  schema.nodes.paragraph.create({ id, ...attrs }, text ? schema.text(text) : undefined);
const doc = (...content: ProseMirrorNode[]) => schema.nodes.doc.create(null, content);
const state = (content: ProseMirrorNode[]) => EditorState.create({ schema, doc: doc(...content), plugins: [history()] });
const texts = (node: ProseMirrorNode) => node.content.content.map(child => child.textContent);

function cleaned(content: ProseMirrorNode[], kinds?: Parameters<typeof chalkLeeCleanupScan>[1]) {
  const initial = state(content);
  const transaction = chalkLeeCleanupTransaction(initial, kinds ?? ["leading", "trailing", "inner", "blank"]);
  return transaction ? initial.apply(transaction).doc : initial.doc;
}

describe("智能清理", () => {
  it("clears the spaces a paragraph opens and closes with, which the template's indent replaces", () => {
    const plan = chalkLeeCleanupScan(doc(paragraph("a", "　 解方程　 ")));
    expect(plan.counts).toMatchObject({ leading: 1, trailing: 1, inner: 0, blank: 0 });
    expect(plan.items[0]).toMatchObject({ kind: "leading", before: "　 解方程　 ", after: "解方程　 " });
    expect(texts(cleaned([paragraph("a", "　 解方程　 ")]))).toEqual(["解方程"]);
  });

  it("joins the spaces inside a paragraph, keeping one where Chinese meets English or a number meets its unit", () => {
    // 两边都是中文：整串去掉；中文夹英文、数量加单位、英文单词之间：留一个。
    expect(texts(cleaned([paragraph("a", "解　　方程")]))).toEqual(["解方程"]);
    expect(texts(cleaned([paragraph("a", "已知　　x+1=3")]))).toEqual(["已知 x+1=3"]);
    expect(texts(cleaned([paragraph("a", "长 3　　cm")]))).toEqual(["长 3 cm"]);
    expect(texts(cleaned([paragraph("a", "the　　answer")]))).toEqual(["the answer"]);
    // 英文标点后面照英文的写法留一个空格。
    expect(texts(cleaned([paragraph("a", "see Fig.　　3")]))).toEqual(["see Fig. 3"]);
  });

  it("leaves a blank made of spaces alone: there the spaces are the line to fill in", () => {
    expect(chalkLeeCleanupScan(doc(paragraph("a", "已知（　　）成立"))).items).toEqual([]);
    expect(chalkLeeCleanupScan(doc(paragraph("a", "填 (   ) 里"))).items).toEqual([]);
    expect(texts(cleaned([paragraph("a", "已知（　　）成立")]))).toEqual(["已知（　　）成立"]);
  });

  it("leaves the special spaces alone, and the words of a formula", () => {
    expect(chalkLeeCleanupScan(doc(paragraph("a", "a\u00A0\u00A0b"))).items).toEqual([]);
    const withMath = schema.nodes.paragraph.create({ id: "a" }, [
      schema.text("求　　方程 "),
      schema.nodes.mathInline.create({ latex: "x  +  1" }),
      schema.text(" 的值")
    ]);
    // 段落里的空格照清，公式里的两个空格一个字都不动。
    expect(chalkLeeCleanupScan(doc(withMath)).counts.inner).toBe(1);
    const after = cleaned([withMath]);
    expect(after.firstChild?.child(1).attrs.latex).toBe("x  +  1");
    expect(after.firstChild?.child(0).textContent).toBe("求方程 ");
    // 整行只有一个公式：没有字可清，也不算空行。
    const onlyMath = schema.nodes.paragraph.create({ id: "m" }, [schema.nodes.mathInline.create({ latex: "a  =  b" })]);
    expect(chalkLeeCleanupScan(doc(onlyMath)).items).toEqual([]);
    expect(chalkLeeCleanupScan(doc(schema.nodes.blockMath.create({ id: "b", latex: "a  =  b" }))).items).toEqual([]);
  });

  it("keeps one line where several are empty, and never a line inside a question or a box", () => {
    const blank = (id: string) => paragraph(id, "");
    const spaced = paragraph("spaced", "　 ");
    const question = schema.nodes.question.create({ id: "q", number: { mode: "auto" } },
      schema.nodes.questionStem.create({ id: "stem" }, [paragraph("stem_text", "题干"), blank("stem_blank"), blank("stem_blank2")]));
    const content = [paragraph("a", "第一段"), blank("b1"), spaced, blank("b3"), question];
    const plan = chalkLeeCleanupScan(doc(...content));
    // 连着三行空（中间那行只有空格），留第一行，后面两行清掉。
    expect(plan.counts.blank).toBe(2);
    const after = cleaned(content);
    expect(after.content.content.map(node => node.type.name)).toEqual(["paragraph", "paragraph", "question"]);
    expect(after.child(1).textContent).toBe("");
    // 题目里的两行空是书写位置，照旧。
    expect(after.child(2).child(0).childCount).toBe(3);
  });

  it("cleans only the kinds it is asked for, in one step that undo puts back", () => {
    const content = [paragraph("a", "　 解　　方程　 "), paragraph("b", ""), paragraph("c", "")];
    const only = chalkLeeCleanupScan(doc(...content), ["leading"]);
    expect(only.counts).toEqual({ leading: 1, trailing: 0, inner: 0, blank: 0 });
    const initial = state(content);
    const transaction = chalkLeeCleanupTransaction(initial, ["leading", "trailing", "inner", "blank"])!;
    const applied = initial.apply(transaction);
    expect(applied.doc.textContent).toBe("解方程");
    let restored = applied;
    undo(applied, (back: Transaction) => { restored = applied.apply(back); });
    expect(restored.doc.eq(initial.doc)).toBe(true);
    // 没有可清的地方就不给事务，按钮按下去什么都不发生。
    expect(chalkLeeCleanupTransaction(state([paragraph("a", "干净的一段")]), ["leading", "inner"])).toBeNull();
  });
});
