import { describe, expect, it } from "vitest";
import { compileSplitRules, DEFAULT_SPLIT_RULES, isConfiguredNonQuestion, matchQuestionPrefix, normalizeSplitRules, questionStartAt, splitRulesForPrompt } from "./splitRules";

describe("split rules", () => {
  it("recognizes custom question prefixes and captures the number", () => {
    const compiled = compileSplitRules(DEFAULT_SPLIT_RULES);
    expect(matchQuestionPrefix("例1 计算下列式子", compiled)).toMatchObject({ number: "1" });
    expect(matchQuestionPrefix("例题2．已知", compiled)).toMatchObject({ number: "2" });
    expect(matchQuestionPrefix("练习12、填空", compiled)).toMatchObject({ number: "12" });
    expect(matchQuestionPrefix("普通段落", compiled)).toBeUndefined();
  });

  it("lets custom prefixes win over built-in numeric anchors", () => {
    expect(questionStartAt("例3 如图", DEFAULT_SPLIT_RULES)).toBe("例3");
    expect(questionStartAt("例3. 如图", DEFAULT_SPLIT_RULES)).toBe("例3");
    expect(questionStartAt("例3、如图", DEFAULT_SPLIT_RULES)).toBe("例3");
    expect(questionStartAt("6. 已知", DEFAULT_SPLIT_RULES)).toBe("6");
    expect(questionStartAt("1.36 的平方根", DEFAULT_SPLIT_RULES)).toBeUndefined();
  });

  it("honors non-question exclusions", () => {
    const compiled = compileSplitRules(DEFAULT_SPLIT_RULES);
    expect(isConfiguredNonQuestion("注意事项：请涂写答题卡", compiled)).toBe(true);
    expect(questionStartAt("1. 注意事项：请涂写答题卡", DEFAULT_SPLIT_RULES)).toBeUndefined();
  });

  it("drops invalid and oversized patterns without throwing", () => {
    const rules = normalizeSplitRules({
      questionPrefixes: ["例#", "([", "x".repeat(400)],
      answerMarkers: 5,
      analysisMarkers: ["解析[:：]"],
      nonQuestionPatterns: [],
    });
    expect(rules.questionPrefixes).toEqual(["例#"]);
    expect(rules.answerMarkers).toEqual(DEFAULT_SPLIT_RULES.answerMarkers);
    expect(() => splitRulesForPrompt(rules)).not.toThrow();
    expect(matchQuestionPrefix("例7", compileSplitRules(rules))).toMatchObject({ number: "7" });
  });

  it("accepts a custom prefix set supplied by the teacher", () => {
    const rules = normalizeSplitRules({ questionPrefixes: ["测试#"] });
    expect(questionStartAt("测试9 作答", rules)).toBe("测试9");
    expect(questionStartAt("例9 作答", rules)).toBeUndefined();
  });
});
