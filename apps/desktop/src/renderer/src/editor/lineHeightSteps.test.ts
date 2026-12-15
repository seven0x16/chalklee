import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { history, undo } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { EditorState, NodeSelection, TextSelection, type Transaction } from "@tiptap/pm/state";
import { parseHTML } from "linkedom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChalkLeeDocumentNode, ChalkLeeHeadingNode, ChalkLeeParagraphNode } from "./extensions/nodes";
import { chalkLeeStructuralExtensions } from "./extensions/questionNodes";
import {
  chalkLeeLineHeightStep, chalkLeeLineHeightTransaction, chalkLeeLineStyleKeyAtCaret, chalkLeeShownLineHeight
} from "./lineHeightSteps";

const schema = getSchema([
  StarterKit.configure({ document: false, paragraph: false, heading: false }),
  ChalkLeeDocumentNode,
  ChalkLeeParagraphNode,
  ChalkLeeHeadingNode,
  ...chalkLeeStructuralExtensions
]);

const paragraph = (id: string, text: string, attrs: Record<string, unknown> = {}) =>
  schema.nodes.paragraph.create({ id, ...attrs }, text ? schema.text(text) : undefined);
const heading = (id: string, level: number, text: string) => schema.nodes.heading.create({ id, level }, text ? schema.text(text) : undefined);
const stateOf = (...content: ProseMirrorNode[]) =>
  EditorState.create({ schema, doc: schema.nodes.doc.create({ runtimeLayout: {} }, content), plugins: [history()] });

afterEach(() => { vi.unstubAllGlobals(); });

describe("行距走一步", () => {
  it("走 0.1 倍，落在 0.05 的网格上", () => {
    expect(chalkLeeLineHeightStep(1.5, 1)).toBe(1.6);
    expect(chalkLeeLineHeightStep(1.5, -1)).toBe(1.4);
    expect(chalkLeeLineHeightStep(1.75, 1)).toBe(1.85);
    expect(chalkLeeLineHeightStep(1.75, -1)).toBe(1.65);
    // 标准行距不是整档，走一步落到好念的档上。
    expect(chalkLeeLineHeightStep(1.485714, 1)).toBe(1.6);
    expect(chalkLeeLineHeightStep(1.485714, -1)).toBe(1.4);
  });

  it("走到 0.8 或 4 就停住", () => {
    expect(chalkLeeLineHeightStep(.8, -1)).toBe(.8);
    expect(chalkLeeLineHeightStep(.85, -1)).toBe(.8);
    expect(chalkLeeLineHeightStep(4, 1)).toBe(4);
    expect(chalkLeeLineHeightStep(3.95, 1)).toBe(4);
  });
});

describe("量这一段现在看起来的行距", () => {
  it("按字号折成倍数", () => {
    const { window, document } = parseHTML("<html><body><p>正文</p></body></html>");
    vi.stubGlobal("window", window);
    (window as unknown as { getComputedStyle: unknown }).getComputedStyle = () => ({ lineHeight: "24px", fontSize: "16px" });
    expect(chalkLeeShownLineHeight(document.querySelector("p"))).toBe(1.5);
  });

  it("量不出来时不猜", () => {
    expect(chalkLeeShownLineHeight(null)).toBeNull();
  });
});

describe("按类型改行距", () => {
  it("把一类的行距写进样式表，别的类型不动", () => {
    const initial = stateOf(heading("h", 2, "第一节"), paragraph("a", "正文"));
    const change = chalkLeeLineHeightTransaction(initial, "h2", 1, 1.5)!;
    expect(change.lineHeight).toBe(1.6);
    const styles = initial.apply(change.transaction).doc.attrs.runtimeLayout.styles;
    expect(styles.paragraphs.h2).toMatchObject({ id: "h2", name: "标题 2", look: { lineHeight: 1.6 } });
    expect(styles.paragraphs.body).toBeUndefined();
  });

  it("这一类还没自己的行距时，从光标那一段看起来的倍数走起", () => {
    const initial = stateOf(heading("h", 2, "第一节"));
    expect(chalkLeeLineHeightTransaction(initial, "h2", 1, 1.75)!.lineHeight).toBe(1.85);
    expect(chalkLeeLineHeightTransaction(initial, "h2", -1, 1.75)!.lineHeight).toBe(1.65);
  });

  it("已经在最小或最大那头，就不给事务", () => {
    const initial = stateOf(heading("h", 2, "第一节"));
    const atMax = initial.apply(chalkLeeLineHeightTransaction(initial, "h2", 1, 4)!.transaction);
    expect(chalkLeeLineHeightTransaction(atMax, "h2", 1)).toBeNull();
    const atMin = initial.apply(chalkLeeLineHeightTransaction(initial, "h2", -1, .8)!.transaction);
    expect(chalkLeeLineHeightTransaction(atMin, "h2", -1)).toBeNull();
  });

  it("一步撤销，回到原来的样子", () => {
    const initial = stateOf(heading("h", 2, "第一节"));
    const applied = initial.apply(chalkLeeLineHeightTransaction(initial, "h2", 1, 1.5)!.transaction);
    let restored = applied;
    undo(applied, (back: Transaction) => { restored = applied.apply(back); });
    expect(restored.doc.eq(initial.doc)).toBe(true);
  });
});

describe("光标所在的那一类", () => {
  /** 把光标放进 id 是 `id` 的那一段。 */
  const caretIn = (initial: EditorState, id: string) => {
    let inside = 0;
    initial.doc.descendants((node, position) => {
      if (node.attrs.id !== id) return;
      inside = position + 1;
      return false;
    });
    return initial.apply(initial.tr.setSelection(TextSelection.create(initial.doc, inside)));
  };

  it("在标题上按标题的级别，在正文里按正文", () => {
    const initial = stateOf(heading("h", 2, "第一节"), paragraph("a", "正文"));
    expect(chalkLeeLineStyleKeyAtCaret(caretIn(initial, "h"))).toBe("h2");
    expect(chalkLeeLineStyleKeyAtCaret(caretIn(initial, "a"))).toBe("body");
  });

  it("在题里按“哪一类题的哪一部分”", () => {
    const question = schema.nodes.question.create({ id: "q", number: { mode: "auto" }, category: "practice" }, [
      schema.nodes.questionStem.create({ id: "q_stem" }, [paragraph("stem", "题干")]),
      schema.nodes.optionGroup.create({ id: "q_options" }, [schema.nodes.option.create({ id: "q_a" }, [paragraph("option", "选项")])]),
      schema.nodes.questionAnswer.create({ id: "q_answer" }, [paragraph("answer", "答案")]),
      schema.nodes.questionAnalysis.create({ id: "q_analysis" }, [paragraph("analysis", "解析")])
    ]);
    const initial = stateOf(question);
    expect(chalkLeeLineStyleKeyAtCaret(caretIn(initial, "stem"))).toBe("q.practice.stem");
    expect(chalkLeeLineStyleKeyAtCaret(caretIn(initial, "option"))).toBe("q.practice.option");
    expect(chalkLeeLineStyleKeyAtCaret(caretIn(initial, "answer"))).toBe("q.practice.answer");
    expect(chalkLeeLineStyleKeyAtCaret(caretIn(initial, "analysis"))).toBe("q.practice.analysis");
  });

  it("没定题类的题照通用的一套，子题跟着题组", () => {
    const loose = schema.nodes.question.create({ id: "z", number: { mode: "auto" } },
      schema.nodes.questionStem.create({ id: "z_stem" }, [paragraph("loose", "题干")]));
    expect(chalkLeeLineStyleKeyAtCaret(caretIn(stateOf(loose), "loose"))).toBe("q.stem");
    const group = schema.nodes.questionGroup.create({ id: "g", category: "homework" }, [
      schema.nodes.subQuestionList.create(null, [schema.nodes.question.create({ id: "g_q", number: { mode: "auto" } },
        schema.nodes.questionStem.create({ id: "g_stem" }, [paragraph("child", "子题")]))])
    ]);
    expect(chalkLeeLineStyleKeyAtCaret(caretIn(stateOf(group), "child"))).toBe("q.homework.stem");
  });

  it("题组材料与解答区没有自己的样式键，改哪一类都管不到", () => {
    const group = schema.nodes.questionGroup.create({ id: "g", category: "example" }, [
      schema.nodes.questionMaterial.create({ id: "g_material" }, [paragraph("material", "材料")])
    ]);
    expect(chalkLeeLineStyleKeyAtCaret(caretIn(stateOf(group), "material"))).toBeNull();
  });

  it("老师单独起了名字的段落按自己的名字，在题里也一样", () => {
    const initial = stateOf(paragraph("r", "提示", { role: "tip" }));
    expect(chalkLeeLineStyleKeyAtCaret(caretIn(initial, "r"))).toBe("role.tip");
    const question = schema.nodes.question.create({ id: "q", number: { mode: "auto" }, category: "practice" },
      schema.nodes.questionStem.create({ id: "q_stem" }, [paragraph("inside", "提示", { role: "tip" })]));
    expect(chalkLeeLineStyleKeyAtCaret(caretIn(stateOf(question), "inside"))).toBe("role.tip");
  });

  it("不在段落上时没有目标，按键不可按", () => {
    const initial = stateOf(paragraph("a", "正文"));
    const placed = initial.apply(initial.tr.setSelection(NodeSelection.create(initial.doc, 0)));
    expect(chalkLeeLineStyleKeyAtCaret(placed)).toBeNull();
  });
});
