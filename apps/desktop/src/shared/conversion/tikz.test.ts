import { describe, expect, it } from "vitest";
import { tikzDocument, tikzFromReply, tikzProblems } from "./tikz";

const drawing = "\\begin{tikzpicture}\\draw (0,0)--(2,1);\\end{tikzpicture}";

describe("the drawing a reply holds", () => {
  it("takes the picture out of prose and a code fence", () => {
    expect(tikzFromReply(`这是重绘结果：\n\n\`\`\`latex\n${drawing}\n\`\`\`\n\n已尽量保持比例。`)).toBe(drawing);
  });

  it("gives nothing back when there is no complete picture", () => {
    expect(tikzFromReply("我无法重绘这张图。")).toBeUndefined();
    expect(tikzFromReply("\\begin{tikzpicture}\\draw (0,0)--(1,1);")).toBeUndefined();
  });

  it("refuses a reply that cuts one picture into several", () => {
    expect(tikzFromReply(`${drawing}\n${drawing}`)).toBeUndefined();
  });

  it("keeps a lone picture that a model wrote twice as begin/end pairs only once", () => {
    expect(tikzFromReply(`\\begin{tikzpicture}% 说明\n\\draw (0,0)--(1,1);\n\\end{tikzpicture}`)).toContain("% 说明");
  });
});

describe("what a drawing may not do", () => {
  it("accepts an ordinary line drawing", () => {
    expect(tikzProblems(drawing)).toEqual([]);
    expect(tikzProblems("\\begin{tikzpicture}\\node at (0,0) {$x^2$};\\end{tikzpicture}")).toEqual([]);
  });

  it("refuses anything that could read, write or run something", () => {
    for (const command of ["\\input{/etc/passwd}", "\\write18{calc}", "\\includegraphics{a.png}", "\\usepackage{tikz}", "\\special{ps: x}"]) {
      const source = `\\begin{tikzpicture}\\draw (0,0)--(1,1);${command}\\end{tikzpicture}`;
      expect(tikzProblems(source).join()).toContain("不允许的命令");
    }
  });

  it("refuses a fragment, an empty figure and unbalanced braces", () => {
    expect(tikzProblems("\\draw (0,0)--(1,1);").join()).toContain("完整的 tikzpicture");
    expect(tikzProblems("")).toEqual(["没有画出内容。"]);
    expect(tikzProblems("\\begin{tikzpicture}\\end{tikzpicture}").join()).toContain("没有任何绘制命令");
    expect(tikzProblems("\\begin{tikzpicture}\\draw (0,0)--(1,1);\\node at (0,0) {x;\\end{tikzpicture}").join()).toContain("花括号");
  });

  it("refuses a brace that closes before it opens", () => {
    expect(tikzProblems("\\begin{tikzpicture}\\draw (0,0)--(1,1);}\\end{tikzpicture}").join()).toContain("花括号");
  });
});

describe("the document handed to the compiler", () => {
  it("wraps the drawing in the packages the skill's figures use", () => {
    const document = tikzDocument(drawing);
    expect(document).toContain("\\documentclass[tikz,border=2pt]{standalone}");
    expect(document).toContain("\\usepackage{ctex}");
    expect(document).toContain(drawing);
    expect(document.trimEnd().endsWith("\\end{document}")).toBe(true);
  });
});
