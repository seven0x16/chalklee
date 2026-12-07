import { describe, expect, it } from "vitest";
import { compileSplitRules, headingLevelAt, isConfiguredNonQuestion, matchQuestionPrefix, questionStartAt, type SplitRules } from "./splitRules";

const rules = (value: Partial<SplitRules>): SplitRules => ({ version: 1, questionPrefixes: [], answerMarkers: [], analysisMarkers: [], nonQuestionPatterns: [], ...value });

describe("split rules", () => {
  it("captures the number a question marker prints", () => {
    const compiled = compileSplitRules(rules({ questionPrefixes: ["^[ \\t]*例[ \\t]*(\\d{1,3})"] }));
    expect(matchQuestionPrefix("例12 计算", compiled)).toEqual({ label: "例12", number: "12" });
    expect(matchQuestionPrefix("见例1", compiled)).toBeUndefined();
  });

  it("reads the teacher's markers first, then the printed numbers the built-in reading knows", () => {
    const compiled = compileSplitRules(rules({ questionPrefixes: ["^[ \\t]*例[ \\t]*(\\d{1,3})[ \\t]*[.．]"], nonQuestionPatterns: ["^[ \\t]*注意事项"] }));
    expect(questionStartAt("例3. 如图", compiled)).toBe("例3");
    expect(questionStartAt("6. 已知", compiled)).toBe("6");
    expect(questionStartAt("1.36 的平方根", compiled)).toBeUndefined();
    expect(isConfiguredNonQuestion("1. 注意事项：请涂写答题卡", compiled)).toBe(true);
    expect(questionStartAt("1. 注意事项：请涂写答题卡", compiled)).toBeUndefined();
  });

  it("reads the labels worked examples and practice are commonly printed with, without the teacher setting them", () => {
    const compiled = compileSplitRules(rules({}));
    const labels = ["【例1】已知", "例2．已知", "例3已知函数", "例4 中国古代", "变式5的", "练习6计算", "【典例4】已知", "【变式1-2】已知", "跟踪训练3 已知", "【对点训练1】已知", "练习2．计算", "习题5、计算", "练1 计算", "第6题（12分）已知"];
    expect(labels.map(text => questionStartAt(text, compiled))).toEqual(["【例1】", "例2", "例3", "例4", undefined, "练习6", "【典例4】", "【变式1-2】", "跟踪训练3", "【对点训练1】", "练习2", "习题5", "练1", "第6题"]);
    // Mentions, a set of exercises and words running on are not labels.
    for (const text of ["例1的方法同样适用", "例1中的结论", "例1和例2都用到了", "例1、例2都用到了", "习题1.2", "第1题中的结论", "【例1已知"]) expect(matchQuestionPrefix(text, compiled)).toBeUndefined();
    // The teacher's markers come first.
    expect(matchQuestionPrefix("例3．已知", compileSplitRules(rules({ questionPrefixes: ["^[ \\t]*例[ \\t]*(\\d{1,3})[ \\t]*[.．]"] })))).toEqual({ label: "例3．", number: "3" });
  });

  it("gives a line the heading level the teacher marked it with", () => {
    const compiled = compileSplitRules(rules({ headings: [{ pattern: "^[ \\t]*([一二三四五六七八九十]{1,3})[ \\t]*、", level: 1 }, { pattern: "^[ \\t]*◆ 基础题", level: 3 }] }));
    expect(headingLevelAt("一、选择题", compiled)).toBe(1);
    expect(headingLevelAt("◆ 基础题", compiled)).toBe(3);
    expect(headingLevelAt("1．下列正确的是", compiled)).toBeUndefined();
    // A level that is not a heading, or a source that does not compile, is left out.
    expect(headingLevelAt("一、选择题", compileSplitRules(rules({ headings: [{ pattern: "^一", level: 0 }, { pattern: "([", level: 2 }] })))).toBeUndefined();
  });

  it("leaves out a source that does not compile or is too long", () => {
    const compiled = compileSplitRules(rules({ questionPrefixes: ["([", "x".repeat(400), "^练"] }));
    expect(compiled.questionPrefixes).toHaveLength(1);
  });
});
