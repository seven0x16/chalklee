import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compileScheme, type RuleScheme } from "../../../shared/conversion/splitSchemes";
import { RuleDraftDialog } from "./RuleDraftDialog";

let root: Root;
let container: HTMLElement;

const scheme: RuleScheme = {
  id: "ai_1", name: "描述生成 · 12-01 21:49", note: "每题以数字加点开头",
  rules: [
    { id: "q1", group: "question", enabled: true, prefix: "", number: "arabic", suffix: "re:[.．、]?", strip: true, numberMode: "auto" },
    { id: "a1", group: "answer", enabled: false, prefix: "【答案】", number: "none", suffix: "" }
  ]
};
const draft = { scheme, unsupported: ["页脚的第 X 页不算题"], dropped: 0, rejected: [], regex: compileScheme(scheme) };

const render = (props: Partial<Parameters<typeof RuleDraftDialog>[0]> = {}) => {
  const onConfirmed = vi.fn(async () => {});
  const onClose = vi.fn();
  act(() => root.render(<RuleDraftDialog sampleSeed={"1. 已知 a+b=3\n2．下列各式中"} onClose={onClose} onConfirmed={onConfirmed} {...props} />));
  return { onConfirmed, onClose };
};
const button = (text: string) => Array.from(document.body.querySelectorAll("button")).find(item => item.textContent?.includes(text));
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

beforeEach(() => {
  const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>');
  vi.stubGlobal("window", window); vi.stubGlobal("document", document); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  (window as unknown as { chalkLee: unknown }).chalkLee = { draftSplitScheme: vi.fn(async () => draft), readSplitSample: vi.fn(async () => "") };
  container = document.getElementById("root")!; root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

describe("building a scheme from one sentence", () => {
  it("shows the rules it derived, how they cut the sample, and the regex behind them", async () => {
    render();
    expect(button("让 AI 整理规则")!.hasAttribute("disabled")).toBe(false);
    await act(async () => { button("让 AI 整理规则")!.click(); });
    await settle();

    const api = (window as unknown as { chalkLee: { draftSplitScheme: ReturnType<typeof vi.fn> } }).chalkLee;
    expect(api.draftSplitScheme).toHaveBeenCalledWith({ description: "", sample: "1. 已知 a+b=3\n2．下列各式中" });
    expect(document.body.textContent).toContain("识别到 2 道题");
    expect(document.body.querySelector(".rule-draft-rules")!.textContent).toContain("按全卷顺序自动编号");
    expect(Array.from(document.body.querySelectorAll(".rule-draft-hits li")).map(item => item.className)).toEqual(["is-question", "is-question"]);
    expect(document.body.querySelector(".rule-draft-unsupported")!.textContent).toContain("页脚的第 X 页不算题");
    expect(document.body.querySelector(".rule-draft-regex pre")!.textContent).toContain("^[ \\t]*(\\d{1,3})[.．、]?");
  });

  it("starts from the Markdown original's own first lines, without being asked", async () => {
    (window as unknown as { chalkLee: { readSplitSample: ReturnType<typeof vi.fn> } }).chalkLee.readSplitSample = vi.fn(async () => "1. 甲\n2. 乙");
    render({ sampleSeed: "", sourcePath: "/w/讲义.md" });
    await settle();
    expect((document.body.querySelector("textarea.is-sample") as HTMLTextAreaElement).value).toBe("1. 甲\n2. 乙");
  });

  it("saves the scheme under the name shown, and hands it over for the conversion", async () => {
    const { onConfirmed } = render();
    await act(async () => { button("让 AI 整理规则")!.click(); });
    await settle();
    await act(async () => { button("保存方案并转换")!.click(); });
    await settle();
    expect(onConfirmed).toHaveBeenCalledWith(expect.objectContaining({ id: "ai_1", name: "描述生成 · 12-01 21:49" }));
  });

  it("goes back to the description without losing what was typed", async () => {
    render();
    await act(async () => { button("让 AI 整理规则")!.click(); });
    await settle();
    await act(async () => { button("返回修改")!.click(); });
    expect(document.body.querySelector(".rule-draft-rules")).toBeNull();
    expect((document.body.querySelector("textarea.is-sample") as HTMLTextAreaElement).value).toBe("1. 已知 a+b=3\n2．下列各式中");
  });

  it("says what went wrong instead of showing a scheme it does not have", async () => {
    (window as unknown as { chalkLee: { draftSplitScheme: ReturnType<typeof vi.fn> } }).chalkLee.draftSplitScheme =
      vi.fn(async () => { throw new Error("Error invoking remote method 'split-schemes:draft': Error: 请先在设置的 ChalkLee AI 中添加模型服务"); });
    render();
    await act(async () => { button("让 AI 整理规则")!.click(); });
    await settle();
    expect(document.body.querySelector(".rule-draft-error")!.textContent).toBe("请先在设置的 ChalkLee AI 中添加模型服务");
    expect(document.body.querySelector(".rule-draft-rules")).toBeNull();
  });
});
