import { describe, expect, it } from "vitest";
import { figureSvgFromReply, figureSvgIssues, figureViewBox } from "./redrawFigure";

const drawing = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><line x1="0" y1="150" x2="400" y2="150" stroke="#000"/></svg>';

describe("a figure drawn again by the model", () => {
  it("takes the drawing out of a fenced or a plain reply", () => {
    expect(figureSvgFromReply("这是重绘结果：\n```svg\n" + drawing + "\n```\n希望合适")).toBe(drawing);
    expect(figureSvgFromReply("好的。" + drawing)).toBe(drawing);
    expect(figureSvgFromReply(drawing)).toBe(drawing);
  });

  it("finds nothing when the reply holds no complete drawing", () => {
    expect(figureSvgFromReply("我无法重绘这张图。")).toBeUndefined();
    expect(figureSvgFromReply('<svg viewBox="0 0 10 10"><line')).toBeUndefined();
  });

  it("reads the coordinate box that scales the drawing", () => {
    expect(figureViewBox(drawing)).toEqual({ width: 400, height: 300 });
    expect(figureViewBox('<svg viewBox="0,0,400,300"></svg>')).toEqual({ width: 400, height: 300 });
    expect(figureViewBox('<svg viewBox="0 0 0 300"></svg>')).toBeUndefined();
    expect(figureViewBox("<svg></svg>")).toBeUndefined();
  });

  it("accepts a clean drawing that keeps the picture's proportions", () => {
    expect(figureSvgIssues(drawing, { width: 800, height: 600 })).toEqual([]);
  });

  it("refuses a drawing that cannot scale, or that would change the picture's shape", () => {
    expect(figureSvgIssues("<svg><line/></svg>")).toEqual(["缺少可用的 viewBox，无法按宽度缩放。"]);
    expect(figureSvgIssues(drawing, { width: 800, height: 200 }).join("")).toContain("宽高比与原图相差");
  });

  it("refuses a drawing that runs a script or loads something from elsewhere", () => {
    const scripted = '<svg viewBox="0 0 400 300"><script>alert(1)</script></svg>';
    expect(figureSvgIssues(scripted, { width: 400, height: 300 }).join("")).toContain("不能包含脚本");
    const remote = '<svg viewBox="0 0 400 300"><image href="https://a.test/x.png"/></svg>';
    expect(figureSvgIssues(remote, { width: 400, height: 300 }).join("")).toContain("不能引用网址");
  });
});
