import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BatchRedrawDialog, type BatchFigureRow } from "./BatchRedrawDialog";

let root: Root;
beforeEach(() => {
  const { window, document } = parseHTML("<html><body><div id='root'></div></body></html>");
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("Node", window.Node);
  vi.stubGlobal("Event", window.Event);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.HTMLElement.prototype.focus = vi.fn();
  root = createRoot(document.getElementById("root")!);
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

const rows: BatchFigureRow[] = [
  { id: "a", question: "1", widthPt: 300, pixelWidth: 400, pixelHeight: 300, dpi: 96, thumb: null },
  { id: "b", question: "2", widthPt: 300, pixelWidth: 1600, pixelHeight: 1200, dpi: 384, thumb: null },
  { id: "c", question: null, widthPt: 200, pixelWidth: 300, pixelHeight: 200, dpi: 108, thumb: null }
];

function mount(overrides: { initialSelected?: string[]; run?: ReturnType<typeof vi.fn>; close?: () => void } = {}) {
  const run = overrides.run ?? vi.fn(async (ids: string[]) => ids.map(id => ({ id, question: null, reason: "缺宏包" })));
  const close = overrides.close ?? vi.fn();
  act(() => root.render(<BatchRedrawDialog rows={rows} mode="local" onModeChange={vi.fn()}
    initialSelected={overrides.initialSelected ?? []} onClose={close} run={run as never} />));
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  const list = () => Array.from(dialog.querySelectorAll<HTMLElement>(".batch-redraw-list li"));
  const click = async (element: Element) => {
    await act(async () => { element.dispatchEvent(new window.Event("click", { bubbles: true })); });
  };
  const count = () => dialog.querySelector(".batch-redraw-count")!.textContent;
  return { dialog, list, count, click, run, close };
}

describe("the batch panel", () => {
  it("shows only the pictures that print soft, with the question and the dpi each has", () => {
    const { list, dialog } = mount();
    // Rows are in the panel's own order; the sharp one is hidden by the default filter.
    expect(list()).toHaveLength(2);
    expect(list()[0].querySelector(".batch-redraw-where")!.textContent).toBe("题 1");
    expect(list()[0].querySelector(".batch-redraw-size")!.textContent).toContain("96 dpi");
    expect(list()[1].querySelector(".batch-redraw-where")!.textContent).toBe("正文");
    expect(dialog.textContent).toContain("全文共 3 张");
  });

  it("keeps the pictures the page already had selected", () => {
    const { count, dialog } = mount({ initialSelected: ["a"] });
    expect(count()).toContain("已选 1 张");
    expect(dialog.querySelector<HTMLButtonElement>("button[data-primary]")!.textContent).toContain("重绘 1 张");
  });

  it("draws only what is picked, in page order, and reports what failed", async () => {
    const { click, run, dialog } = mount({ initialSelected: ["a", "c"] });
    await click(dialog.querySelector("button[data-primary]")!);
    expect(run).toHaveBeenCalledTimes(1);
    expect(vi.mocked(run).mock.calls[0][0]).toEqual(["a", "c"]);
    expect(vi.mocked(run).mock.calls[0][1]).toBe("local");
    expect(dialog.textContent).toContain("2 张没有重绘");
    expect(dialog.textContent).toContain("缺宏包");
  });

  it("stops instead of drawing when nothing is picked", async () => {
    const { click, run, dialog } = mount();
    const primary = dialog.querySelector<HTMLButtonElement>("button[data-primary]")!;
    expect(primary.disabled).toBe(true);
    await click(primary);
    expect(run).not.toHaveBeenCalled();
  });

  it("says so when the document has no pictures at all", () => {
    act(() => root.render(<BatchRedrawDialog rows={[]} mode="vector" onModeChange={vi.fn()}
      initialSelected={[]} onClose={vi.fn()} run={vi.fn()} />));
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("没有图片");
  });
});
