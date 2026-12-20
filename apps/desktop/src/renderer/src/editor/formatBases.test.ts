import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { EditorState, Selection } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import { ChalkLeeDocumentNode, ChalkLeeHeadingNode, ChalkLeeParagraphNode } from "./extensions/nodes";
import { ChalkLeeBoxNode } from "./extensions/boxNodes";
import { chalkLeeStructuralExtensions } from "./extensions/questionNodes";
import { chalkLeeBasisCandidates, chalkLeeBasisMatches, chalkLeeBasisSummary, chalkLeeFormatBasesTransaction } from "./formatBases";
import type { MarkerRule } from "../../../shared/conversion/markerRules";

const schema = getSchema([
  StarterKit.configure({ document: false, paragraph: false, heading: false }),
  ChalkLeeDocumentNode, ChalkLeeParagraphNode, ChalkLeeHeadingNode, ChalkLeeBoxNode, ...chalkLeeStructuralExtensions
]);
const text = (id: string, words: string) => schema.nodes.paragraph.create({ id }, schema.text(words));
const question = (id: string, words: string, number: Record<string, unknown> = { mode: "auto" }) => schema.nodes.question.create(
  { id, number },
  schema.nodes.questionStem.create({ id: `${id}_stem` }, text(`${id}_body`, words))
);
const doc = (content: Parameters<typeof schema.nodes.doc.create>[1]) => schema.nodes.doc.create(null, content);
const stateOf = (document: ReturnType<typeof doc>) => EditorState.create({ doc: document, selection: Selection.atStart(document) });

const rule = (over: Partial<MarkerRule> & { prefix: string }): MarkerRule =>
  ({ id: over.prefix, kind: "question", number: "arabic", suffix: "．", ...over });
const EXAMPLE = rule({ prefix: "例", category: "example" });
const PRACTICE = rule({ prefix: "练习", category: "practice" });

const heads = (document: ReturnType<typeof doc>) => {
  const found: { category: unknown; number: unknown; words: string }[] = [];
  document.forEach(node => {
    if (node.type.name === "question") found.push({ category: node.attrs.category, number: node.attrs.number, words: node.textContent });
  });
  return found;
};

describe("整理依据 read from a document", () => {
  it("finds the marker a question opens with, and the words after it", () => {
    const document = doc([question("a", "例1．计算下列各式的值"), question("b", "练习2．化简")]);
    const second = document.child(0).nodeSize;
    expect(chalkLeeBasisMatches(document, [EXAMPLE, PRACTICE])).toEqual([
      {
        id: "a", position: 0, category: "example", marker: "例1．",
        remove: { from: 3, to: 6 }, autoNumber: true, words: "计算下列各式的值"
      },
      {
        id: "b", position: second, category: "practice", marker: "练习2．",
        remove: { from: second + 3, to: second + 7 }, autoNumber: true, words: "化简"
      }
    ]);
  });

  it("takes the longest marker that fits, so 例题 is not read as 例", () => {
    const document = doc([question("a", "例题3 计算")]);
    const [match] = chalkLeeBasisMatches(document, [
      rule({ prefix: "例", number: "none", suffix: "", category: "example" }),
      rule({ prefix: "例题", number: "none", suffix: "", category: "example" })
    ]);
    expect(match.marker).toBe("例题");
    expect(match.words).toBe("3 计算");
  });

  it("keeps the printed marker when the basis says not to delete it", () => {
    const document = doc([question("a", "例1．计算")]);
    expect(chalkLeeBasisMatches(document, [{ ...EXAMPLE, removeText: false }])[0]).toMatchObject({ remove: null, marker: "例1．" });
  });

  it("marks a question whose number is typed as it prints, with no text to delete", () => {
    const document = doc([question("a", "计算下列各式的值", { mode: "fixed", label: "例1" }), question("b", "化简", { mode: "fixed", label: "3" })]);
    expect(chalkLeeBasisMatches(document, [EXAMPLE])).toEqual([
      { id: "a", position: 0, category: "example", marker: "例1", remove: null, autoNumber: true, words: "计算下列各式的值" }
    ]);
  });

  it("marks the questions a box holds, and counts what it found", () => {
    const inside = question("in", "练习4． 解方程");
    const document = doc([
      question("a", "例1．计算"), schema.nodes.box.create({ id: "box", label: "随堂练习" }, [inside]), question("b", "没有标记的一段")
    ]);
    const matches = chalkLeeBasisMatches(document, [EXAMPLE, PRACTICE]);
    expect(matches.map(match => [match.id, match.category])).toEqual([["a", "example"], ["in", "practice"]]);
    expect(chalkLeeBasisSummary(matches)).toEqual({ total: 2, byCategory: { example: 1, practice: 1, homework: 0 }, removed: 8 });
  });

  it("reads nothing from a document whose questions carry no such marker", () => {
    expect(chalkLeeBasisMatches(doc([question("a", "计算")]), [EXAMPLE, PRACTICE])).toEqual([]);
    // 没有题类的规则不是依据：那只是转换时用来切段的标记。
    expect(chalkLeeBasisMatches(doc([question("a", "例1．计算")]), [rule({ prefix: "例" })])).toEqual([]);
  });

  it("reads the writings the document's questions open with again and again, the number counted as any", () => {
    const document = doc([
      question("a", "例1．计算"), question("b", "例2．化简"), question("c", "练习3．解方程"),
      question("d", "计算下列各式的值"), question("e", "【变式1】先化简"), question("f", "【变式2】再求值")
    ]);
    expect(chalkLeeBasisCandidates(document)).toEqual([
      { marker: "【变式1】", count: 2 }, { marker: "例1．", count: 2 }, { marker: "练习1．", count: 1 }
    ]);
    // 已经写成依据的写法不再提议。
    expect(chalkLeeBasisCandidates(document, ["例1．"])).toEqual([{ marker: "【变式1】", count: 2 }, { marker: "练习1．", count: 1 }]);
  });
});

describe("整理依据 applied to a document", () => {
  it("sets each question's kind and number, and takes the marker out of its words, in one step", () => {
    const document = doc([question("a", "例1． 计算下列各式的值", { mode: "fixed", label: "1" }), question("b", "练习2．化简")]);
    const transaction = chalkLeeFormatBasesTransaction(stateOf(document), [EXAMPLE, PRACTICE])!;
    const after = stateOf(document).apply(transaction).doc;
    expect(heads(after)).toEqual([
      { category: "example", number: { mode: "auto" }, words: "计算下列各式的值" },
      { category: "practice", number: { mode: "auto" }, words: "化简" }
    ]);
  });

  it("keeps a question unnumbered when the paper does not number it, and leaves the rest of the words alone", () => {
    const document = doc([question("a", "例1．计算", { mode: "none" }), question("b", "正文一样的一段")]);
    const after = stateOf(document).apply(chalkLeeFormatBasesTransaction(stateOf(document), [EXAMPLE])!).doc;
    expect(heads(after)).toEqual([
      { category: "example", number: { mode: "none" }, words: "计算" },
      { category: null, number: { mode: "auto" }, words: "正文一样的一段" }
    ]);
  });

  it("changes nothing when no question carries a marker of the table", () => {
    expect(chalkLeeFormatBasesTransaction(stateOf(doc([question("a", "计算")])), [EXAMPLE])).toBeNull();
  });
});
