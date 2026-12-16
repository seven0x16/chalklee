import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuestionPickBar } from "./QuestionPickBar";

let root: Root;
let container: HTMLElement;

const props = () => ({
  count: 3, documents: 1, pickAll: null as { count: number; title: string } | null, invertible: 8, pickScope: "library" as const,
  insertInto: null, removal: null, busy: false,
  onPickAll: vi.fn(), onInvert: vi.fn(), onCategory: vi.fn() as ((category: string | null) => void) | null,
  onAsk: vi.fn(), onBasket: vi.fn(), onInsert: vi.fn(), onRemoval: vi.fn(), onCompose: vi.fn(), onClear: vi.fn()
});

beforeEach(() => {
  const { window, document } = parseHTML("<html><body><div id='root'></div></body></html>");
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // linkedom has no popover: the menu is shown as a popover in the browser, and as a plain element here.
  const proto = window.HTMLElement.prototype as unknown as Record<string, unknown>;
  proto.showPopover = () => {};
  proto.hidePopover = () => {};
  const elementMatches = window.Element.prototype.matches;
  proto.matches = function matches(this: Element, selector: string) { return selector === ":popover-open" ? false : elementMatches.call(this, selector); };
  // Events must be the ones this window dispatches; the editor's "only one menu open" one included.
  vi.stubGlobal("CustomEvent", (window as unknown as { CustomEvent?: unknown }).CustomEvent ?? window.Event);
  // The bar measures the room it has; there is no layout here, so it is told there is plenty.
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  container = document.getElementById("root")!;
  root = createRoot(container);
});

afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

const buttons = () => [...document.body.querySelectorAll<HTMLButtonElement>(".question-pick-bar button")];
const button = (label: string) => buttons().find(item => item.textContent === label);
const press = (element: Element | undefined) => act(() => { (element as HTMLElement).click(); });

function show(overrides: Partial<ReturnType<typeof props>> = {}) {
  const merged = { ...props(), ...overrides };
  act(() => root.render(<QuestionPickBar {...merged} />));
  return merged;
}

describe("选题条", () => {
  it("offers 反选 beside 全选, and inverts what is listed", () => {
    const bar = show();
    const invert = button("反选");
    expect(invert?.title).toContain("列出的 8 题");
    press(invert);
    expect(bar.onInvert).toHaveBeenCalledTimes(1);
    // Nothing listed to invert: no 反选 to press.
    show({ invertible: 0 });
    expect(button("反选")).toBeUndefined();
  });

  it("sets 题类 for the ticked questions at once, 未设置 clearing it", () => {
    const bar = show();
    const trigger = document.body.querySelector<HTMLButtonElement>(".question-pick-category .app-select-trigger");
    expect(trigger?.textContent).toBe("设题类");
    press(trigger ?? undefined);
    const options = () => [...document.body.querySelectorAll<HTMLButtonElement>(".app-select-menu .app-select-option")];
    expect(options().map(option => option.textContent)).toEqual(["例题", "练习", "作业", "未设置"]);
    press(options().find(option => option.textContent === "练习"));
    expect(bar.onCategory).toHaveBeenLastCalledWith("practice");
    press(document.body.querySelector(".question-pick-category .app-select-trigger") ?? undefined);
    press(options().find(option => option.textContent === "未设置"));
    expect(bar.onCategory).toHaveBeenLastCalledWith(null);
  });

  it("leaves 题类 out where the questions cannot be written", () => {
    show({ onCategory: null });
    expect(document.body.querySelector(".question-pick-category")).toBeNull();
  });
});
