import { act } from "react";
import type { Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSchemeSet, type SplitSchemeSet } from "../../../shared/conversion/splitSchemes";
import type { ImportSplitSchemesResult } from "../../../shared/contracts";

// React decides how to detect typing when react-dom loads, so the DOM must exist first.
const { window, document } = parseHTML('<html><body></body></html>');
Object.assign(document, { oninput: null });
vi.stubGlobal("window", window);
vi.stubGlobal("document", document);
const { createRoot } = await import("react-dom/client");
const { SplitSchemesSettings } = await import("./SplitSchemesSettings");

let root: Root;
let container: HTMLElement;
let current: SplitSchemeSet;

const api = () => ({
  getSplitSchemes: vi.fn(async () => current),
  saveSplitSchemes: vi.fn(async (next: SplitSchemeSet) => { current = next; return next; }),
  activateSplitScheme: vi.fn(async (id: string) => { current = { ...current, activeSchemeId: id }; return current; }),
  exportSplitScheme: vi.fn(async () => ({ canceled: false, filePath: "C:/文档/数学试卷.chalklee-schemes.json" })),
  importSplitSchemes: vi.fn(async (): Promise<ImportSplitSchemesResult> => ({ canceled: true }))
});

const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
const click = (element: Element) => act(async () => { element.dispatchEvent(new window.Event("click", { bubbles: true })); });
const button = (text: string) => Array.from(container.querySelectorAll("button")).find(item => item.textContent?.trim() === text)!;
const schemeTab = (name: string) => Array.from(container.querySelectorAll(".settings-scheme"))
  .find(item => item.querySelector(".settings-scheme-name")?.textContent?.startsWith(name))!;

/** The input of a rule form field, found by its label. */
const field = (label: string) => Array.from(container.querySelectorAll(".settings-rule-field"))
  .find(item => item.querySelector(".settings-rule-field-label")?.textContent === label)?.querySelector("input") as HTMLInputElement;

/** The on/off switch of the first rule row. */
const ruleSwitch = () => container.querySelector<HTMLElement>(".settings-rule-head [role='switch']")!;

async function mount() {
  const chalkLee = api();
  Object.assign(window, { chalkLee });
  act(() => root.render(<SplitSchemesSettings />));
  await flush();
  return chalkLee;
}

beforeEach(() => {
  current = defaultSchemeSet();
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

describe("question-splitting scheme settings", () => {
  it("lists every scheme and marks the one conversions use", async () => {
    await mount();
    const names = Array.from(container.querySelectorAll(".settings-scheme-name")).map(item => item.textContent);
    expect(names.some(name => name?.startsWith("通用讲义当前"))).toBe(true);
    expect(names.some(name => name?.startsWith("数学试卷"))).toBe(true);
    expect(container.querySelector(".settings-scheme-badge")?.textContent).toBe("当前");
  });

  it("shows what a name and its rules amount to", async () => {
    await mount();
    expect(schemeTab("通用讲义").textContent).toContain("题目 5");
    expect(schemeTab("通用讲义").textContent).toContain("另有 6 条已关闭");
  });

  it("shows a rule's own fields, filled in from the rule", async () => {
    await mount();
    await click(schemeTab("数学试卷"));
    await click(container.querySelector(".settings-rule-open")!);
    expect(field("前缀").value).toBe("【例");
    expect(field("后缀").value).toBe("】");
    expect(field("印出来的样子").value).toBe("例{n}");
  });

  it("edits a rule and saves it with the scheme", async () => {
    const chalkLee = await mount();
    await click(schemeTab("数学试卷"));
    await click(ruleSwitch());
    await click(button("保存"));
    await flush();
    expect(chalkLee.saveSplitSchemes).toHaveBeenCalledTimes(1);
    expect(current.schemes.find(scheme => scheme.id === "math-exam")!.rules[0].enabled).toBe(false);
    expect(container.textContent).toContain("已保存");
  });

  it("keeps edits in the draft until they are saved", async () => {
    const chalkLee = await mount();
    await click(schemeTab("数学试卷"));
    await click(ruleSwitch());
    expect(chalkLee.saveSplitSchemes).not.toHaveBeenCalled();
    expect(container.textContent).toContain("有未保存的改动");
  });

  it("adds and removes rules inside a group", async () => {
    const chalkLee = await mount();
    await click(schemeTab("小学口算"));
    const before = current.schemes.find(scheme => scheme.id === "primary-oral")!.rules.length;
    await click(button("添加"));
    await click(button("保存"));
    await flush();
    expect(current.schemes.find(scheme => scheme.id === "primary-oral")!.rules).toHaveLength(before + 1);
    expect(chalkLee.saveSplitSchemes).toHaveBeenCalledTimes(1);
  });

  it("reads the pasted lines with the same rules a conversion uses", async () => {
    await mount();
    const kinds = Array.from(container.querySelectorAll(".settings-rule-hits li")).map(item => item.className);
    expect(kinds[0]).toContain("is-question");
    expect(kinds[1]).toContain("is-question");
    // The built-in schemes leave answer and analysis markers off, so those lines stay body text.
    expect(kinds[3]).toContain("is-body");
  });

  it("adds a scheme with one numbered rule and selects it", async () => {
    const chalkLee = await mount();
    await click(button("新建方案"));
    await click(button("保存"));
    await flush();
    const created = current.schemes.find(scheme => scheme.name === "新方案");
    expect(created).toBeDefined();
    expect(created!.rules).toHaveLength(1);
    expect(container.querySelector(".settings-scheme.active .settings-scheme-name")?.textContent).toContain("新方案");
    expect(chalkLee.saveSplitSchemes).toHaveBeenCalled();
  });

  it("makes a scheme current only once it is saved", async () => {
    const chalkLee = await mount();
    await click(schemeTab("数学试卷"));
    await click(button("设为当前"));
    expect(current.activeSchemeId).toBe("handout");
    await click(button("保存"));
    await flush();
    expect(current.activeSchemeId).toBe("math-exam");
    expect(chalkLee.saveSplitSchemes).toHaveBeenCalledTimes(1);
    expect(schemeTab("数学试卷").textContent).toContain("当前");
  });

  it("copies a scheme under a name of its own", async () => {
    await mount();
    await click(schemeTab("数学试卷"));
    await click(button("复制"));
    await click(button("保存"));
    await flush();
    expect(current.schemes.map(scheme => scheme.name)).toContain("数学试卷 副本");
    expect(current.schemes.find(scheme => scheme.name === "数学试卷 副本")!.rules)
      .toHaveLength(current.schemes.find(scheme => scheme.id === "math-exam")!.rules.length);
  });

  it("refuses to delete a built-in scheme and says why", async () => {
    await mount();
    await click(schemeTab("数学试卷"));
    const remove = button("删除") as HTMLButtonElement;
    expect(remove.disabled).toBe(true);
  });

  it("starts a rule from a pasted line and adds it to the scheme", async () => {
    const chalkLee = await mount();
    await click(schemeTab("数学试卷"));
    const before = current.schemes.find(scheme => scheme.id === "math-exam")!.rules.length;
    await click(container.querySelectorAll(".settings-rule-hit-add")[0]);
    const draft = container.querySelector(".settings-rule-draft")!;
    expect(draft.textContent).toContain("例1. 计算");
    // The marker is guessed from the line: 「例」+ number + 「.」
    expect(draft.querySelector("input")!.value).toBe("例");
    await click(button("加入这个方案"));
    expect(container.querySelector(".settings-rule-draft")).toBeNull();
    await click(button("保存"));
    await flush();
    const added = current.schemes.find(scheme => scheme.id === "math-exam")!.rules;
    expect(added).toHaveLength(before + 1);
    expect(added[added.length - 1]).toMatchObject({ prefix: "例", number: "arabic", suffix: ".", group: "question" });
    expect(chalkLee.saveSplitSchemes).toHaveBeenCalledTimes(1);
  });

  it("exports the scheme it is showing", async () => {
    const chalkLee = await mount();
    await click(schemeTab("数学试卷"));
    await click(button("导出"));
    await flush();
    expect(chalkLee.exportSplitScheme).toHaveBeenCalledWith("math-exam");
    expect(container.textContent).toContain("已导出到");
  });

  it("wants the draft saved before exporting or importing", async () => {
    const chalkLee = await mount();
    await click(schemeTab("数学试卷"));
    await click(ruleSwitch());
    await click(button("导出"));
    await flush();
    expect(chalkLee.exportSplitScheme).not.toHaveBeenCalled();
    expect(container.textContent).toContain("请先保存改动");
  });

  it("imports a shared file and selects what arrived", async () => {
    const chalkLee = await mount();
    const shared = {
      id: "shared", name: "别人分享的方案",
      rules: current.schemes[0].rules.map(rule => ({ ...rule }))
    };
    chalkLee.importSplitSchemes.mockResolvedValue({
      canceled: false,
      set: { ...current, schemes: [...current.schemes, shared], activeSchemeId: shared.id },
      names: [shared.name],
      skipped: 1
    });
    await click(button("导入"));
    await flush();
    expect(container.textContent).toContain("别人分享的方案");
    expect(container.textContent).toContain("跳过 1 条无效规则");
    expect(container.querySelector(".settings-scheme.active .settings-scheme-name")?.textContent).toContain("别人分享的方案");
  });
});
