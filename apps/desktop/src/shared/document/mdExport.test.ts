import { describe, expect, it } from "vitest";
import { createChalkLeeArchive, readChalkLeeArchive, type ChalkLeeDocument, type ChalkLeeQuestionNode } from "@chalklee/format";
import { createEmptyChalkLeeDocument } from "./newDocument";
import { createChalkLeeMarkdown } from "./mdExport";

const paragraph = (id: string, text: string) => ({ type: "paragraph" as const, attrs: { id }, content: [{ type: "text" as const, text }] });
const png = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=", "base64"));

const question = (): ChalkLeeQuestionNode => ({ type: "question", attrs: { id: "q1", kind: "choice", number: { mode: "fixed", label: "例1" } }, content: [
  { type: "questionStem", attrs: { id: "q1-stem" }, content: [paragraph("q1-p", "选择正确的结果")] },
  { type: "optionGroup", attrs: { id: "q1-options" }, content: ["A", "B"].map(label => ({ type: "option", attrs: { id: `q1-${label}`, label }, content: [paragraph(`q1-${label}-p`, label === "A" ? "甲" : "乙")] })) },
  { type: "questionAnswer", attrs: { id: "q1-answer" }, content: [paragraph("q1-answer-p", "正确答案甲")] },
  { type: "questionAnalysis", attrs: { id: "q1-analysis" }, content: [paragraph("q1-analysis-p", "推理过程乙")] }
] });

async function archive(document: ChalkLeeDocument) {
  return readChalkLeeArchive(await createChalkLeeArchive(document, [{ id: "picture", path: "assets/picture.png", mediaType: "image/png", data: png }]));
}

describe("Markdown export", () => {
  it("writes question numbers, options and solutions as Markdown", async () => {
    const document = createEmptyChalkLeeDocument("讲义");
    document.content.content.push(question());
    const result = createChalkLeeMarkdown(await archive(document));
    expect(result.markdown).toContain("例1. 选择正确的结果");
    expect(result.markdown).toContain("- A. 甲");
    expect(result.markdown).toContain("**【答案】** 正确答案甲");
    expect(result.markdown).toContain("**【解析】** 推理过程乙");
  });

  it("uses configured answer and analysis markers", async () => {
    const document = createEmptyChalkLeeDocument("讲义");
    document.content.content.push(question());
    const result = createChalkLeeMarkdown(await archive(document), {
      splitRules: { version: 1, questionPrefixes: [], answerMarkers: ["^[ \\t]*答案[:：]"], analysisMarkers: ["^[ \\t]*解析[:：]"], nonQuestionPatterns: [] }
    });
    expect(result.markdown).toContain("**答案** 正确答案甲");
    expect(result.markdown).toContain("**解析** 推理过程乙");
  });

  it("writes images locally and references them with relative paths", async () => {
    const document = createEmptyChalkLeeDocument("讲义");
    document.content.content.push({ type: "image", attrs: { id: "img1", assetId: "picture", alt: "配图" } });
    const result = createChalkLeeMarkdown(await archive(document));
    expect(result.markdown).toContain("![配图](images/picture.png)");
    expect(result.assets).toEqual([{ path: "images/picture.png", data: png }]);
  });

  it("omits answers and analysis when requested", async () => {
    const document = createEmptyChalkLeeDocument("讲义");
    document.content.content.push(question());
    const result = createChalkLeeMarkdown(await archive(document), { answers: false, analysis: false });
    expect(result.markdown).not.toContain("正确答案甲");
    expect(result.markdown).not.toContain("推理过程乙");
  });
});
