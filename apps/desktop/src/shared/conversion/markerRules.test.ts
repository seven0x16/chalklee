import { describe, expect, it } from "vitest";
import { compileSplitRules, matchQuestionPrefix } from "./splitRules";
import { compileMarkerRules, defaultMarkerRules, markerExample, markerFromLine, markerMatch, markerRegExp, markerRuleFromExample, normalizeMarkerRules, type MarkerKind, type MarkerRuleSet } from "./markerRules";

const set = (...rules: [MarkerKind, string][]): MarkerRuleSet => ({ version: 1, rules: rules.map(([kind, example], index) => markerRuleFromExample(kind, example, `r${index}`)!) });
const compiled = (value: MarkerRuleSet) => compileSplitRules(compileMarkerRules(value));

describe("marker rules", () => {
  it("takes the number in a written marker for any number, and keeps the rest as printed", () => {
    expect(markerRuleFromExample("question", "例1．", "a")).toEqual({ id: "a", kind: "question", prefix: "例", number: "arabic", suffix: "．" });
    expect(markerRuleFromExample("question", "第一题", "a")).toMatchObject({ prefix: "第", number: "chinese", suffix: "题" });
    expect(markerRuleFromExample("analysis", "【点拨】", "a")).toMatchObject({ prefix: "【点拨】", number: "none" });
    expect(markerRuleFromExample("question", "12", "a")).toBeUndefined();
    expect(markerExample(markerRuleFromExample("question", "【例 2】", "a")!)).toBe("【例1】");
  });

  it("finds the marker with another number, either width of its marks and spaces or none", () => {
    const rules = compiled(set(["question", "【例1】"]));
    expect(matchQuestionPrefix("【例12】已知", rules)).toMatchObject({ number: "12" });
    expect(matchQuestionPrefix("[例 3] 已知", rules)).toMatchObject({ number: "3" });
    expect(matchQuestionPrefix("1. 【例3】已知", rules)).toMatchObject({ number: "3" });
    expect(matchQuestionPrefix("见【例3】", rules)).toBeUndefined();
  });

  it("keeps characters a pattern would read as syntax as printed text", () => {
    const rules = compiled(set(["question", "Q#1."], ["analysis", "(*)提示"]));
    expect(matchQuestionPrefix("Q#4． 计算", rules)).toMatchObject({ number: "4" });
    expect(matchQuestionPrefix("Q4. 计算", rules)).toBeUndefined();
    expect(rules.analysisMarkers[0].test("（*）提示：先画图")).toBe(true);
  });

  it("takes the marker a line begins with, and none from a line that begins with words", () => {
    expect(markerFromLine("【点拨】由题意可知")).toBe("【点拨】");
    expect(markerFromLine("例3．已知函数")).toBe("例3．");
    expect(markerFromLine("例 12 已知")).toBe("例 12");
    expect(markerFromLine("变式1-1 计算")).toBe("变式1");
    expect(markerFromLine("第二题 填空")).toBe("第二题");
    expect(markerFromLine("Example 4: Find x")).toBe("Example 4:");
    expect(markerFromLine("点拨：先画图")).toBe("点拨：");
    // Words with a number in them, an option, or a number alone are no marker.
    for (const line of ["共3道小题", "下列说法正确的是（  ）", "A．一", "A：甲", "3. 计算", "已知函数f(x)=x2"]) expect(markerFromLine(line)).toBeUndefined();
    // A number alone is read already: it makes no marker of its own.
    expect(markerRuleFromExample("question", markerFromLine("例3．")!)).toMatchObject({ prefix: "例", number: "arabic", suffix: "．" });
  });

  it("turns a marker the teacher calls a heading into a section, never a question", () => {
    const rules = compileMarkerRules(set(["heading", "一、"], ["heading", "模块二 提高题"], ["question", "例1．"]));
    expect(rules.headings?.map(heading => heading.level)).toEqual([2, 2]);
    // "一、" opens a Chinese-numbered line; the marker without a number matches the line as printed.
    expect(compileSplitRules(rules).headings![0].pattern.test("一、选择题")).toBe(true);
    expect(compileSplitRules(rules).headings![1].pattern.test("模块二  提高题")).toBe(true);
    // A heading marker is not also a question marker.
    const read = compileSplitRules(rules);
    expect(read.questionPrefixes).toHaveLength(1);
    expect(matchQuestionPrefix("例1．计算", read)).toMatchObject({ number: "1" });
    expect(matchQuestionPrefix("一、选择题", read)).toBeUndefined();
  });

  it("keeps the level a heading marker was saved with, and gives one that says otherwise level 2", () => {
    const saved = normalizeMarkerRules({ rules: [
      { kind: "heading", prefix: "一", number: "chinese", suffix: "、", level: 1 },
      { kind: "heading", prefix: "【专题】", number: "none", suffix: "", level: 9 },
      { kind: "heading", prefix: "◆", number: "none", suffix: "" },
      { kind: "question", prefix: "例", number: "arabic", suffix: "．", level: 4 }
    ] });
    expect(saved.rules.map(rule => rule.level)).toEqual([1, 6, 2, undefined]);
    expect(compileMarkerRules(saved).headings?.map(heading => heading.level)).toEqual([1, 6, 2]);
  });

  it("starts with no markers, and keeps only markers that make sense from a saved list", () => {
    expect(defaultMarkerRules().rules).toEqual([]);
    expect(normalizeMarkerRules(undefined)).toEqual(defaultMarkerRules());
    expect(normalizeMarkerRules({ rules: [{ kind: "answer", prefix: "答：", number: "none" }, { kind: "question", prefix: "", number: "none" }, { kind: "other", prefix: "x", number: "none" }] }).rules)
      .toEqual([{ id: "marker_1", kind: "answer", prefix: "答：", number: "none", suffix: "" }]);
  });

  it("reads the marker as printed and the number it counts with", () => {
    const rule = markerRuleFromExample("question", "例题1．", "a")!;
    expect(markerMatch(rule, "例题12． 计算下列各式的值")).toEqual({ text: "例题12．", length: 5, number: 12 });
    // 标记后面的字一个不动，只有标记本身会被删掉。
    expect(markerMatch(rule, "例题12． 计算下列各式的值")?.length).toBe("例题12．".length);
    expect(markerMatch(rule, "计算下列各式的值")).toBeNull();
    const letter = markerRuleFromExample("question", "A.", "b")!;
    expect(markerMatch(letter, "a． 甲、乙")).toMatchObject({ text: "a．", length: 2 });
    expect(markerRegExp(letter)?.flags).toContain("i");
  });

  it("keeps a kind of question and whether its marker leaves the words, for marking a document by basis", () => {
    const saved = normalizeMarkerRules({ version: 1, rules: [
      { id: "a", kind: "question", prefix: "例", number: "arabic", suffix: "．", category: "example" },
      { id: "b", kind: "question", prefix: "练习", number: "arabic", suffix: "．", category: "practice", removeText: true },
      { id: "c", kind: "question", prefix: "作业", number: "arabic", suffix: "．", category: "homework", removeText: false },
      // 题类只认三种，且只有题目的标记才有题类。
      { id: "d", kind: "question", prefix: "变式", number: "arabic", suffix: "．", category: "variant" },
      { id: "e", kind: "heading", prefix: "一", number: "chinese", suffix: "、", category: "example" }
    ] });
    expect(saved.rules.map(rule => [rule.id, rule.category, rule.removeText])).toEqual([
      ["a", "example", undefined], ["b", "practice", undefined], ["c", "homework", false], ["d", undefined, undefined], ["e", undefined, undefined]
    ]);
  });
});
