import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChalkLeeLineSteps } from "./ChalkLeeLineSteps";

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  const { window, document } = parseHTML("<html><body><div id='root'></div></body></html>");
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.getElementById("root")!;
  root = createRoot(container);
});

afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

const buttons = () => [...container.querySelectorAll<HTMLButtonElement>(".chalklee-line-step")];
const button = (label: string) => container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
const shown = () => container.querySelector(".chalklee-line-steps-target")?.textContent ?? "";

describe("行距按键", () => {
  it("写着要改哪一类、现在是几倍，按一下就往上或往下走一步", () => {
    const onStep = vi.fn();
    act(() => root.render(<ChalkLeeLineSteps target="h2" lineHeight={1.6} onStep={onStep} />));
    expect(shown()).toContain("标题 2");
    expect(shown()).toContain("1.6 倍");
    expect(button("增大这一类的行距")?.title).toContain("标题 2");
    act(() => button("增大这一类的行距")!.click());
    expect(onStep).toHaveBeenLastCalledWith(1);
    act(() => button("减小这一类的行距")!.click());
    expect(onStep).toHaveBeenLastCalledWith(-1);
  });

  it("这一类跟随模板时只写类型，并说明现在是跟着模板", () => {
    act(() => root.render(<ChalkLeeLineSteps target="q.practice.stem" lineHeight={null} onStep={vi.fn()} />));
    expect(shown()).toContain("练习·题干");
    expect(shown()).not.toContain("倍");
    expect(button("增大这一类的行距")?.title).toContain("跟随模板");
  });

  it("光标不在段落上时按键不可按，并说清该怎么办", () => {
    act(() => root.render(<ChalkLeeLineSteps target={null} lineHeight={null} onStep={vi.fn()} />));
    expect(buttons().map(item => item.disabled)).toEqual([true, true]);
    expect(shown()).toBe("行距");
    expect(buttons()[0].title).toContain("把光标放到要调行距的段落上");
  });
});
