import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChalkLeeRootNode } from "@chalklee/format";
import type { ChalkLeeLayout } from "../../../shared/document/layouts";
import { ChalkLeeSaveTemplateDialog } from "./ChalkLeeSaveTemplate";

let root: Root;

const saveLayout = vi.fn(async (layout: ChalkLeeLayout) => [layout]);

beforeEach(() => {
  const { window, document } = parseHTML("<html><body><div id='root'></div></body></html>");
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.getElementById("root")!);
  Object.assign(window, { chalkLee: { listLayouts: async () => [{ name: "我的模板" }], saveLayout } });
  saveLayout.mockClear();
});

afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

const panel = () => document.body.querySelector<HTMLFormElement>(".chalklee-save-template")!;
const input = () => document.body.querySelector<HTMLInputElement>(".chalklee-save-template-name input")!;
const hint = () => document.body.querySelector(".chalklee-save-template-hint")?.textContent ?? "";
const buttons = () => [...document.body.querySelectorAll<HTMLButtonElement>(".chalklee-save-template footer button")];
const submit = () => buttons()[1];
/** The form submitted as pressing 存为模板 does; the test DOM does not submit a form from a click. */
const proceed = () => act(() => { panel().dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); });

describe("另存为模板", () => {
  it("suggests a name from the template the document follows, and saves the look under it", async () => {
    const onSaved = vi.fn();
    const design = { css: ":root{--x:1}" };
    const layout: ChalkLeeLayout = { name: "二次根式", design };
    await act(async () => { root.render(<ChalkLeeSaveTemplateDialog layout={layout} onSaved={onSaved} onClose={vi.fn()} />); });
    expect(input().value).toBe("二次根式 副本");
    await proceed();
    // 样子照旧存下去，名字跟着模板一起改，免得设计里的名字还叫旧的那个。
    expect(saveLayout).toHaveBeenCalledWith({ name: "二次根式 副本", design: { css: ":root{--x:1}", name: "二次根式 副本" } });
    expect(onSaved).toHaveBeenCalledWith("二次根式 副本");
  });

  it("a document that never took a template starts from 我的模板", async () => {
    await act(async () => { root.render(<ChalkLeeSaveTemplateDialog layout={{ name: "" }} onSaved={vi.fn()} onClose={vi.fn()} />); });
    expect(input().value).toBe("我的模板");
  });

  it("keeps the document's own words in the template when asked, so new documents open laid out like it", async () => {
    const content = { type: "doc", content: [] } as ChalkLeeRootNode;
    await act(async () => {
      root.render(<ChalkLeeSaveTemplateDialog layout={{ name: "讲义" }} contentLayout={{ name: "讲义", content }}
        onSaved={vi.fn()} onClose={vi.fn()} />);
    });
    expect(document.body.querySelector(".chalklee-save-template-content")?.textContent).toContain("连里面的段落一起存");
    await proceed();
    // 不勾的时候只存样子。
    expect(saveLayout).toHaveBeenLastCalledWith({ name: "讲义 副本" });
    const sw = document.body.querySelector<HTMLElement>(".chalklee-save-template-content [role=switch]")!;
    act(() => { sw.click(); });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    await proceed();
    expect(saveLayout).toHaveBeenLastCalledWith({ name: "讲义 副本", content });
  });

  it("says when the name is taken, and saves over it only when asked", async () => {
    // A document with no template of its own starts from 我的模板, which here is already taken.
    await act(async () => { root.render(<ChalkLeeSaveTemplateDialog layout={{ name: "" }} onSaved={vi.fn()} onClose={vi.fn()} />); });
    expect(hint()).toContain("已有同名模板“我的模板”");
    expect(submit().textContent).toBe("替换模板");
  });

  it("closes from 取消 and on Escape, the template untouched", async () => {
    const onClose = vi.fn();
    await act(async () => { root.render(<ChalkLeeSaveTemplateDialog layout={{ name: "复盘" }} onSaved={vi.fn()} onClose={onClose} />); });
    act(() => { buttons()[0].click(); });
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => {
      panel().dispatchEvent(Object.assign(new (document.defaultView as unknown as { Event: typeof Event }).Event("keydown", { bubbles: true }), { key: "Escape" }));
    });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(saveLayout).not.toHaveBeenCalled();
  });

  it("keeps the dialog open and says why when saving fails", async () => {
    saveLayout.mockRejectedValueOnce(new Error("模板库不可写"));
    const onSaved = vi.fn();
    await act(async () => { root.render(<ChalkLeeSaveTemplateDialog layout={{ name: "复盘" }} onSaved={onSaved} onClose={vi.fn()} />); });
    await proceed();
    expect(onSaved).not.toHaveBeenCalled();
    expect(document.body.querySelector(".chalklee-save-template-error")?.textContent).toBe("模板库不可写");
  });
});

