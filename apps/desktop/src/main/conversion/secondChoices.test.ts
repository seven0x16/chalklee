import { describe, expect, it } from "vitest";
import { assertImportDocument, importAppearance, importText } from "../../shared/conversion/importDocument";
import { makeDocument } from "./documentImport";
import { secondRunAt, splitSecondChoiceRuns } from "./secondChoices";

let next = 0;
const id = () => `node_${++next}`;
const text = (value: string) => ({ type: "text", text: value });
const line = (...content: object[]) => ({ type: "paragraph", attrs: { id: id() }, content });
const option = (label: string) => ({ type: "option", attrs: { id: id(), label }, content: [line(text(`选项${label}`))] });
const choices = (letters: string) => ({ type: "optionGroup", attrs: { id: id(), layout: "auto" }, content: [...letters].map(option) });
const answer = (value: string) => ({ type: "questionAnswer", attrs: { id: id() }, content: [line(text(value))] });
const analysis = (value: string) => ({ type: "questionAnalysis", attrs: { id: id() }, content: [line(text(value))] });
const question = (number: string, stem: string[], ...regions: object[]) => ({
  type: "question", attrs: { id: id(), kind: "single-choice", number: { mode: "fixed", label: number } },
  content: [{ type: "questionStem", attrs: { id: id() }, content: stem.map(value => line(text(value))) }, ...regions]
});
const group = (number: string, ...questions: object[]) => ({ type: "questionGroup", attrs: { id: id(), kind: "composite", number: { mode: "fixed", label: number } }, content: [
  { type: "questionMaterial", attrs: { id: id() }, content: [line(text("材料"))] }, { type: "subQuestionList", attrs: { id: id() }, content: questions }] });

function split(...blocks: any[]) {
  const document = makeDocument("试卷", { sourcePath: "/w/paper.pdf", sourceHash: "a".repeat(64), warnings: [], page: importAppearance().page, units: [] } as never, "/w/paper.pdf");
  document.content.content = blocks;
  const notices = splitSecondChoiceRuns(document);
  assertImportDocument(document);
  return { document, blocks: document.content.content as any[], notices };
}

/** Each question as "number|stem|A,B": the letters it holds and how many there are. */
const shape = (block: any): string => {
  const question = block.type === "questionGroup" ? block.content[1].content.at(-1) : block;
  const stem = (question.content[0].content ?? []).map((paragraph: any) => importText(paragraph)).join("/");
  const letters = (question.content.find((region: any) => region.type === "optionGroup")?.content ?? []).map((choice: any) => choice.attrs.label).join("");
  const number = question.attrs.number.mode === "fixed" ? question.attrs.number.label : "—";
  return `${number}|${stem}|${letters}`;
};

describe("a question that holds two sets of choices", () => {
  it("places the second run where a second one begins", () => {
    expect(secondRunAt(["A", "B", "C", "D"])).toBe(-1);
    expect(secondRunAt(["A", "B", "A", "B"])).toBe(2);
    expect(secondRunAt(["A", "B", "C", "A"])).toBe(3);
    expect(secondRunAt([])).toBe(-1);
    // Matching sections repeat their letters on purpose, one row per pair: they are not split.
    expect(secondRunAt(["A", "B", "C", "D", "E", "F", "G"])).toBe(-1);
  });

  it("makes a question of the second set, unnumbered because no number could be read", () => {
    const { blocks, notices } = split(question("3", ["下列正确的是"], choices("ABAB"), answer("B")));
    expect(blocks).toHaveLength(2);
    expect(blocks.map(shape)).toEqual(["3|下列正确的是|AB", "—||AB"]);
    // The answer printed after the choices belongs to the question that ends there.
    expect(blocks[0].content.some((region: any) => region.type === "questionAnswer")).toBe(false);
    expect(blocks[1].content.filter((region: any) => ["questionAnswer", "questionAnalysis"].includes(region.type))).toHaveLength(1);
    expect(notices).toEqual(["第3题里出现了第二组选项，说明下一题的题号没有被识别；已把它切成单独的一道题。若切错了，请在切题规则里补上那一题的题号写法。"]);
  });

  it("takes the line above the second set as its stem when that line opens a question", () => {
    const { blocks } = split(question("3", ["下列正确的是", "（2）求该函数的解析式"], choices("ABAB")));
    expect(blocks.map(shape)).toEqual(["3|下列正确的是|AB", "—|（2）求该函数的解析式|AB"]);
  });

  it("leaves a line above that is the end of the first question's stem", () => {
    const { blocks } = split(question("3", ["下列正确的是"], choices("ABAB")));
    expect(shape(blocks[0])).toBe("3|下列正确的是|AB");
    expect(shape(blocks[1])).toBe("—||AB");
  });

  it("leaves a question whose choices each have their own letter alone", () => {
    const { blocks, notices } = split(question("3", ["下列正确的是"], choices("ABCD")));
    expect(blocks).toHaveLength(1);
    expect(shape(blocks[0])).toBe("3|下列正确的是|ABCD");
    expect(notices).toEqual([]);
  });

  it("splits a passage's own question too", () => {
    const { blocks } = split(group("二", question("(1)", ["读下文"], choices("ABAB"))));
    expect(blocks).toHaveLength(1);
    const list = blocks[0].content[1].content;
    expect(list).toHaveLength(2);
    expect(list.map(shape)).toEqual(["(1)|读下文|AB", "—||AB"]);
  });

  it("names an unnumbered question in the notice without inventing a number", () => {
    const unnumbered = { ...question("3", ["下列正确的是"], choices("ABAB")) };
    unnumbered.attrs = { ...unnumbered.attrs, number: { mode: "none" } } as never;
    const { notices } = split(unnumbered);
    expect(notices[0]).toContain("有一道题里出现了第二组选项");
  });

  it("splits two questions in one document, each in its own place", () => {
    const { blocks } = split(
      question("1", ["甲"], choices("ABAB")),
      line(text("中间一段话")),
      question("3", ["乙"], choices("CDCD"))
    );
    expect(blocks.map(block => block.type)).toEqual(["question", "question", "paragraph", "question", "question"]);
    expect(blocks.map(block => block.type === "paragraph" ? importText(block) : shape(block))).toEqual([
      "1|甲|AB", "—||AB", "中间一段话", "3|乙|CD", "—||CD"
    ]);
  });
});
