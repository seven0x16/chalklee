import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SPLIT_RULES } from "../../shared/conversion/splitRules";
import { DEFAULT_SCHEMES, compileScheme, ruleExample } from "../../shared/conversion/splitSchemes";
import { activateScheme, readSchemeSet, resolveScheme, splitSchemesPath, writeSchemeSet } from "./splitSchemes";
import { splitRulesPath } from "./splitRules";

let root: string;
beforeEach(async () => { root = await realpath(await mkdtemp(path.join(tmpdir(), "chalklee-schemes-"))); });
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

describe("切题方案 storage", () => {
  it("starts from the built-ins with the first one active", async () => {
    const set = await readSchemeSet(root);
    expect(set.schemes.map(scheme => scheme.id)).toEqual(DEFAULT_SCHEMES.map(scheme => scheme.id));
    expect(set.activeSchemeId).toBe(DEFAULT_SCHEMES[0].id);
    const resolved = await resolveScheme(root);
    expect(resolved.scheme.name).toBe("通用讲义");
    expect(resolved.rules.questionPrefixes).toEqual(compileScheme(DEFAULT_SCHEMES[0]).questionPrefixes);
    expect(resolved.ref.digest).toMatch(/^[0-9a-f]{8}$/);
  });

  it("brings the old single configuration back as the active scheme", async () => {
    await mkdir(path.join(root, ".chalklee"), { recursive: true });
    await writeFile(splitRulesPath(root), JSON.stringify({ ...DEFAULT_SPLIT_RULES, questionPrefixes: ["^例(\\d{1,3})"] }));
    const set = await readSchemeSet(root);
    expect(set.activeSchemeId).toBe("legacy");
    expect(set.schemes.at(-1)?.name).toBe("旧规则");
    const { rules } = await resolveScheme(root);
    expect(rules.questionPrefixes).toEqual(["^例(\\d{1,3})"]);
  });

  it("saves, activates and resolves a scheme by id", async () => {
    const set = await readSchemeSet(root);
    const custom = {
      ...set.schemes[0], id: "mine", name: "我的讲义", builtin: false,
      rules: [...set.schemes[0].rules, { id: "q-review", group: "question" as const, enabled: true, prefix: "【点评", number: "arabic" as const, suffix: "】" }]
    };
    await writeSchemeSet(root, { version: 2, activeSchemeId: "mine", schemes: [...set.schemes, custom] });
    const saved = await readSchemeSet(root);
    expect(saved.activeSchemeId).toBe("mine");
    expect(saved.schemes.find(scheme => scheme.id === "mine")?.rules.length).toBe(set.schemes[0].rules.length + 1);

    await activateScheme(root, "math-exam");
    expect((await readSchemeSet(root)).activeSchemeId).toBe("math-exam");
    const { scheme, rules } = await resolveScheme(root);
    expect(scheme.id).toBe("math-exam");
    expect(rules.questionPrefixes.length).toBeGreaterThan(0);
  });

  it("resolves a named scheme even when another one is active", async () => {
    const { scheme } = await resolveScheme(root, "primary-oral");
    expect(scheme.id).toBe("primary-oral");
    expect(ruleExample(scheme.rules[0])).toBe("1");
  });

  it("rejects activating a scheme that does not exist", async () => {
    await expect(activateScheme(root, "nope")).rejects.toThrow("没有这个切题方案");
  });

  it("writes the schemes beside the workspace settings", async () => {
    await writeSchemeSet(root, await readSchemeSet(root));
    const written = await import("node:fs/promises").then(fs => fs.readFile(splitSchemesPath(root), "utf8"));
    expect(JSON.parse(written)).toMatchObject({ version: 2, activeSchemeId: DEFAULT_SCHEMES[0].id });
  });
});
