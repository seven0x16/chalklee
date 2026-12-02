import { describe, expect, it } from "vitest";
import { compileSplitRules, DEFAULT_SPLIT_RULES, hasMarkedLine, matchQuestionPrefix } from "./splitRules";
import {
  compileScheme, copySchemeName, createRuleEntry, createScheme, createSchemeBundle, DEFAULT_SCHEMES, defaultSchemeSet,
  describeScheme, guessRuleFromLine, importIntoSchemeSet, normalizeScheme, normalizeSchemeSet, previewScheme,
  readSchemeBundle, ruleEntryPattern, ruleFromGuess, schemeDigest, schemeFromSplitRules, schemeRef, schemeSummary,
  SCHEME_BUNDLE_FORMAT, SCHEME_BUNDLE_VERSION, findScheme, type RuleEntry, type RuleGroup, type RuleScheme
} from "./splitSchemes";

const entry = (value: Partial<RuleEntry>): RuleEntry => ({ id: "r", group: "question", enabled: true, prefix: "", number: "arabic", suffix: "", ...value });

const schemeWith = (rules: RuleEntry[]): RuleScheme => ({ id: "test", name: "测试方案", rules });

const prefixHit = (rules: RuleEntry[], text: string) => {
  const compiled = compileSplitRules(compileScheme(schemeWith(rules)));
  const match = matchQuestionPrefix(text, compiled);
  return match ? { label: match.label, number: match.number } : undefined;
};

describe("one marker rule", () => {
  it("reads a literal prefix and an Arabic number", () => {
    expect(prefixHit([entry({ prefix: "例", suffix: "re:[.．、:：]?" })], "例3. 已知…")).toEqual({ label: "例3.", number: "3" });
  });

  it("tolerates a project number or symbol ahead of the marker", () => {
    const rule = entry({ prefix: "练习", ignoreSpace: true, ignorePrefixNoise: true });
    expect(prefixHit([rule], "1. 练习5 计算")).toEqual({ label: "1. 练习5", number: "5" });
    expect(prefixHit([rule], "（一）练习2　求值")).toEqual({ label: "（一）练习2", number: "2" });
    expect(prefixHit([rule], "练习7 化简")).toEqual({ label: "练习7", number: "7" });
  });

  it("does not use the noise allowance when the rule does not ask for it", () => {
    const rule = entry({ prefix: "练习", number: "arabic" });
    expect(prefixHit([rule], "1. 练习5 计算")).toBeUndefined();
  });

  it("matches Chinese, letter and multi-level numbers", () => {
    expect(prefixHit([entry({ number: "chinese", suffix: "re:[、.．]" })], "一、选择题")).toEqual({ label: "一、", number: "一" });
    expect(prefixHit([entry({ number: "letter", prefix: "第", suffix: "组" })], "第B组 材料")).toEqual({ label: "第B组", number: "B" });
    expect(prefixHit([entry({ number: "multi-dash", prefix: "变式", ignoreSpace: true })], "变式1-1 已知")).toEqual({ label: "变式1-1", number: "1-1" });
    expect(prefixHit([entry({ number: "multi-dot", prefix: "题" })], "题2.3 判断")).toEqual({ label: "题2.3", number: "2.3" });
  });

  it("keeps the captured number in the first group, as every consumer expects", () => {
    const compiled = compileSplitRules(compileScheme(schemeWith([entry({ prefix: "例", suffix: "re:[.．、:：]?" })])));
    const match = compiled.questionPrefixes[0].exec("例12. 题目");
    expect(match?.[1]).toBe("12");
  });

  it("drops a rule that says nothing", () => {
    expect(ruleEntryPattern(entry({ prefix: "", number: "none", suffix: "" }))).toBeUndefined();
    expect(normalizeScheme({ rules: [{ group: "question", prefix: "", number: "none", suffix: "" }] }).rules).toEqual([]);
  });

  it("leaves disabled rules out of the compiled format", () => {
    const rules = [entry({ prefix: "例" }), entry({ id: "off", prefix: "练习", enabled: false })];
    expect(compileScheme(schemeWith(rules)).questionPrefixes).toHaveLength(1);
  });
});

describe("schemes", () => {
  it("keeps the old configuration converting exactly as before", () => {
    const migrated = schemeFromSplitRules(DEFAULT_SPLIT_RULES);
    const compiled = compileScheme(migrated);
    expect(compiled.questionPrefixes).toEqual(DEFAULT_SPLIT_RULES.questionPrefixes);
    expect(compiled.answerMarkers).toEqual(DEFAULT_SPLIT_RULES.answerMarkers);
    expect(compiled.analysisMarkers).toEqual(DEFAULT_SPLIT_RULES.analysisMarkers);
    expect(compiled.nonQuestionPatterns).toEqual(DEFAULT_SPLIT_RULES.nonQuestionPatterns);
  });

  it("keeps answer and analysis rules off in the built-in schemes", () => {
    for (const scheme of DEFAULT_SCHEMES) {
      const compiled = compileScheme(scheme);
      expect(compiled.answerMarkers).toEqual([]);
      expect(compiled.analysisMarkers).toEqual([]);
      expect(compiled.questionPrefixes.length).toBeGreaterThan(0);
    }
  });

  it("describes what the AI has to follow, by group and by end of region", () => {
    const text = describeScheme(DEFAULT_SCHEMES[0]);
    expect(text).toContain("通用讲义");
    expect(text).toContain("形如「例1.」的行");
    expect(text).toContain("题号按原样印出");
    expect(text).toContain("遇到下一道题、答案即结束");
    expect(text).not.toContain("【答案】");
    // The note is the only place a requirement with no rule can live, so the agent has to hear it.
    expect(text).toContain(`备注：${DEFAULT_SCHEMES[0].note}`);
  });

  it("tells the AI what a rule tolerates, not just what it matches", () => {
    const text = describeScheme(schemeWith([entry({ prefix: "例", ignoreSpace: true, ignorePrefixNoise: true })]));
    expect(text).toContain("标记内的空格可有可无");
    expect(text).toContain("标记前的项目号可有可无");
  });

  it("changes its digest only when a rule changes what it matches", () => {
    const base = schemeWith([entry({ prefix: "例" })]);
    const renamed = { ...base, name: base.name };
    const changed = schemeWith([entry({ prefix: "练习" })]);
    expect(schemeDigest(base)).toBe(schemeDigest(renamed));
    expect(schemeDigest(base)).not.toBe(schemeDigest(changed));
    expect(schemeRef(base)).toMatchObject({ id: "test", name: "测试方案" });
  });

  it("falls back to the built-ins for a broken or empty file", () => {
    expect(normalizeSchemeSet(null).schemes.length).toBe(DEFAULT_SCHEMES.length);
    expect(normalizeSchemeSet({ schemes: [] }).schemes[0].id).toBe(DEFAULT_SCHEMES[0].id);
    const kept = normalizeSchemeSet({ activeSchemeId: "missing", schemes: [{ id: "a", name: "甲", rules: [{ group: "question", prefix: "例", number: "arabic" }] }] });
    expect(kept.activeSchemeId).toBe("a");
    expect(kept.schemes[0].rules[0].prefix).toBe("例");
  });

  it("gives every built-in an id the menu can name", () => {
    const set = defaultSchemeSet();
    expect(findScheme(set)?.id).toBe(set.activeSchemeId);
    expect(findScheme(set, "math-exam")?.name).toBe("数学试卷");
  });
});

describe("scheme editing helpers", () => {
  it("starts a new rule on a numbered line, which is what most handouts print", () => {
    const rule = createRuleEntry("answer");
    expect(rule.group).toBe("answer");
    expect(rule.enabled).toBe(true);
    expect(ruleEntryPattern(rule)).toBe("^[ \\t]*(\\d{1,3})");
  });

  it("gives every new rule and scheme its own id", () => {
    const ids = [createRuleEntry("question").id, createRuleEntry("question").id, createScheme("甲").id, createScheme("乙").id];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("starts an empty scheme with one question rule but a copy with the source rules", () => {
    expect(createScheme("新方案").rules).toHaveLength(1);
    const copy = createScheme("副本", DEFAULT_SCHEMES[1]);
    expect(copy.rules).toHaveLength(DEFAULT_SCHEMES[1].rules.length);
    expect(copy.id).not.toBe(DEFAULT_SCHEMES[1].id);
    expect(copy.rules.map(rule => rule.id)).not.toEqual(DEFAULT_SCHEMES[1].rules.map(rule => rule.id));
    expect(copy.builtin).toBeUndefined();
  });

  it("names a copy so it never repeats an existing name", () => {
    expect(copySchemeName("数学试卷", ["数学试卷"])).toBe("数学试卷 副本");
    expect(copySchemeName("数学试卷", ["数学试卷", "数学试卷 副本"])).toBe("数学试卷 副本 2");
    expect(copySchemeName("数学试卷", ["数学试卷", "数学试卷 副本", "数学试卷 副本 2"])).toBe("数学试卷 副本 3");
  });

  it("summarizes what a scheme covers, counting only the rules that are on", () => {
    expect(schemeSummary(DEFAULT_SCHEMES[1])).toBe("题目 4（另有 4 条已关闭）");
    expect(schemeSummary(DEFAULT_SCHEMES[3])).toBe("题目 2");
    expect(schemeSummary({ id: "x", name: "空", rules: [] })).toBe("没有启用的规则");
  });
});

describe("trying a scheme on pasted lines", () => {
  const kinds = (scheme: RuleScheme, text: string) => previewScheme(scheme, text).map(line => line.kind);

  it("reads a marker the scheme names as the start of a question", () => {
    const lines = previewScheme(DEFAULT_SCHEMES[0], "例1. 计算：(-3)+5\n说明文字");
    expect(lines[0]).toMatchObject({ kind: "question", marker: "例1" });
    expect(lines[1].kind).toBe("body");
  });

  it("marks the line a rule excludes even though it looks numbered", () => {
    const scheme = schemeWith([
      entry({ prefix: "例" }),
      entry({ id: "skip", group: "ignore", prefix: "注意事项", number: "none" })
    ]);
    expect(kinds(scheme, "注意事项：答题前请填写姓名")).toEqual(["ignore"]);
  });

  it("keeps answer and analysis markers inert until a question has started", () => {
    const scheme = schemeWith([
      entry({ prefix: "例" }),
      entry({ id: "a", group: "answer", prefix: "【答案】", number: "none" }),
      entry({ id: "x", group: "analysis", prefix: "解析", number: "none" })
    ]);
    expect(kinds(scheme, "【答案】A\n解析：先比较绝对值")).toEqual(["body", "body"]);
    expect(kinds(scheme, "例1. 题干\n【答案】A\n解析：先比较绝对值")).toEqual(["question", "answer", "analysis"]);
  });

  it("reads options only inside a question's stem", () => {
    const scheme = schemeWith([entry({ prefix: "例" })]);
    expect(kinds(scheme, "例1. 题干\nA. 3\nB. 4")).toEqual(["question", "option", "option"]);
    expect(kinds(scheme, "A. 3")).toEqual(["body"]);
  });

  it("skips blank lines and keeps the rest in order", () => {
    const lines = previewScheme(DEFAULT_SCHEMES[0], "例1. 甲\n\n例2. 乙\n");
    expect(lines.map(line => line.text)).toEqual(["例1. 甲", "例2. 乙"]);
  });
});

describe("building a rule from an example line", () => {
  it("splits a Chinese prefix, a number and the punctuation after it", () => {
    expect(guessRuleFromLine("例1. 计算：(-3)+5")).toEqual({ prefix: "例", number: "arabic", suffix: "." });
    expect(guessRuleFromLine("例1、计算")).toEqual({ prefix: "例", number: "arabic", suffix: "、" });
    expect(guessRuleFromLine("例题12．已知")).toEqual({ prefix: "例题", number: "arabic", suffix: "．" });
  });

  it("keeps a bracketed prefix and its closing bracket", () => {
    expect(guessRuleFromLine("【例题】3 已知")).toEqual({ prefix: "【例题】", number: "arabic", suffix: "" });
    expect(guessRuleFromLine("（1）计算")).toEqual({ prefix: "（", number: "arabic", suffix: "）" });
  });

  it("treats a bare number and a Chinese number as markers of their own", () => {
    expect(guessRuleFromLine("1. 下列各数")).toEqual({ prefix: "", number: "arabic", suffix: "." });
    expect(guessRuleFromLine("一、选择题")).toEqual({ prefix: "", number: "chinese", suffix: "、" });
    expect(guessRuleFromLine("A. 选项内容")).toEqual({ prefix: "", number: "letter", suffix: "." });
  });

  it("falls back to a word marker for a line without a number", () => {
    expect(guessRuleFromLine("【答案】A")).toEqual({ prefix: "【答案】", number: "none", suffix: "" });
    expect(guessRuleFromLine("注意事项：答题前请填写姓名")).toEqual({ prefix: "注意事项", number: "none", suffix: "" });
    expect(guessRuleFromLine("解析：先比较绝对值")).toEqual({ prefix: "解析", number: "none", suffix: "" });
  });

  it("leaves arithmetic and empty lines alone", () => {
    expect(guessRuleFromLine("1.36 的平方根")).toBeUndefined();
    expect(guessRuleFromLine("   ")).toBeUndefined();
  });

  it("builds a rule that matches the line it came from", () => {
    for (const line of ["例1. 计算：(-3)+5", "（1）计算", "第12题 已知", "一、选择题", "A. 选项内容"]) {
      const rule = ruleFromGuess("question", guessRuleFromLine(line)!);
      expect(ruleEntryPattern(rule), line).toBeDefined();
      expect(prefixHit([rule], line), line).toBeTruthy();
    }
  });

  it("builds answer and exclusion markers that match the line they came from", () => {
    for (const [line, group] of [["【答案】A", "answer"], ["注意事项：答题前", "ignore"]] as const) {
      const rule = ruleFromGuess(group as RuleGroup, guessRuleFromLine(line)!);
      const compiled = compileSplitRules(compileScheme(schemeWith([rule])));
      const list = group === "answer" ? compiled.answerMarkers : compiled.nonQuestionPatterns;
      expect(hasMarkedLine(line, list), line).toBe(true);
    }
  });

  it("prints the original number for a marked question and numbers a bare one itself", () => {
    const marked = ruleFromGuess("question", guessRuleFromLine("例1. 计算")!);
    expect(marked).toMatchObject({ strip: true, numberMode: "fixed", label: "例{n}", ignoreSpace: true, ignorePrefixNoise: true });
    const bare = ruleFromGuess("question", guessRuleFromLine("1. 下列")!);
    expect(bare.numberMode).toBe("auto");
    expect(bare.label).toBeUndefined();
  });

  it("does not strip or number a rule for answers and excluded lines", () => {
    const answer = ruleFromGuess("answer", guessRuleFromLine("【答案】A")!);
    expect(answer).toMatchObject({ group: "answer", numberMode: "none", strip: false });
  });
});

describe("sharing schemes as a file", () => {
  it("writes a bundle that names its format and keeps the rules", () => {
    const bundle = createSchemeBundle([DEFAULT_SCHEMES[1]]);
    expect(bundle.format).toBe(SCHEME_BUNDLE_FORMAT);
    expect(bundle.version).toBe(SCHEME_BUNDLE_VERSION);
    expect(bundle.schemes[0].name).toBe("数学试卷");
    expect(bundle.schemes[0].builtin).toBeUndefined();
    expect(bundle.schemes[0].rules).toHaveLength(DEFAULT_SCHEMES[1].rules.length);
  });

  it("reads its own bundle, a whole saved set, a single scheme or a bare array", () => {
    const bundle = JSON.parse(JSON.stringify(createSchemeBundle([DEFAULT_SCHEMES[0]])));
    expect(readSchemeBundle(bundle).schemes).toHaveLength(1);
    expect(readSchemeBundle(defaultSchemeSet()).schemes).toHaveLength(DEFAULT_SCHEMES.length);
    expect(readSchemeBundle(DEFAULT_SCHEMES[1]).schemes[0].name).toBe("数学试卷");
    expect(readSchemeBundle([DEFAULT_SCHEMES[1], DEFAULT_SCHEMES[2]]).schemes).toHaveLength(2);
    expect(readSchemeBundle("not a scheme").schemes).toHaveLength(0);
  });

  it("counts the rules it had to drop instead of failing the import", () => {
    const read = readSchemeBundle({
      schemes: [{
        id: "broken", name: "半坏", rules: [
          { group: "question", prefix: "例", number: "arabic" },
          { group: "question" },
          { group: "nonsense", prefix: "例" }
        ]
      }]
    });
    expect(read.schemes).toHaveLength(1);
    expect(read.schemes[0].rules).toHaveLength(1);
    expect(read.skipped).toBe(2);
  });

  it("adds imports under a new id and a name that does not collide, the first one current", () => {
    const set = defaultSchemeSet();
    const imported = { ...DEFAULT_SCHEMES[1], rules: DEFAULT_SCHEMES[1].rules.map(rule => ({ ...rule })) };
    const result = importIntoSchemeSet(set, [imported]);
    const added = result.set.schemes.find(scheme => scheme.name === "数学试卷 副本")!;
    expect(result.names).toEqual(["数学试卷 副本"]);
    expect(added.id).not.toBe(imported.id);
    expect(added.builtin).toBeUndefined();
    expect(result.set.activeSchemeId).toBe(added.id);
    expect(result.set.schemes).toHaveLength(set.schemes.length + 1);
  });

  it("leaves the set untouched when there was nothing to import", () => {
    const set = defaultSchemeSet();
    expect(importIntoSchemeSet(set, []).set).toBe(set);
  });
});
