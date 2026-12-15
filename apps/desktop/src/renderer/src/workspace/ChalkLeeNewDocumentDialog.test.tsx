import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChalkLeeLayout } from "../../../shared/document/layouts";
import { CHALKLEE_BUILTIN_LAYOUTS } from "../../../shared/document/layouts";
import type { ChalkLeeRootNode } from "@chalklee/format";
import { ChalkLeeNewDocumentDialog } from "./ChalkLeeNewDocumentDialog";

let root: Root;

beforeEach(() => {
  const { window, document } = parseHTML("<html><body><div id='root'></div></body></html>");
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.getElementById("root")!);
});

afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

const choices = () => [...document.body.querySelectorAll<HTMLButtonElement>(".chalklee-new-document-choice")];
const labels = () => choices().map(choice => choice.getAttribute("title"));
const hint = () => document.body.querySelector(".chalklee-new-document-hint")?.textContent ?? "";
const pick = (label: string) => choices().find(choice => choice.getAttribute("title")?.startsWith(label))!;
const dialog = () => document.body.querySelector(".chalklee-new-document")!;
const footer = (label: string) => [...document.body.querySelectorAll<HTMLButtonElement>(".chalklee-new-document footer button")]
  .find(item => item.textContent?.trim() === label)!;

const skeleton = { type: "doc", content: [{ type: "paragraph", attrs: { id: "p1" }, content: [] }] } as ChalkLeeRootNode;
const layouts: ChalkLeeLayout[] = [{ name: "我的讲义" }, { name: "带骨架", content: skeleton }];

describe("新建时选模板", () => {
  it("offers the standard look first, then the teacher's templates, saying which bring words", async () => {
    await act(async () => { root.render(<ChalkLeeNewDocumentDialog name="第三讲.chalklee" layouts={layouts} onPick={vi.fn()} onClose={vi.fn()} />); });
    expect(labels()).toEqual(["标准外观：跟随应用现在的样子", "我的讲义", "带骨架（带内容）"]);
    expect(choices()[0].getAttribute("aria-checked")).toBe("true");
    expect(document.body.querySelector(".chalklee-new-document-choice small")?.textContent).toBe("标准外观");
    expect(hint()).toContain("新建后也能随时在模板里换");
  });

  it("creates the document in the template picked", async () => {
    const onPick = vi.fn();
    await act(async () => { root.render(<ChalkLeeNewDocumentDialog name="第三讲.chalklee" layouts={layouts} onPick={onPick} onClose={vi.fn()} />); });
    act(() => { pick("我的讲义").click(); });
    expect(pick("我的讲义").getAttribute("aria-checked")).toBe("true");
    expect(hint()).toContain("《第三讲》会照“我的讲义”排好");
    act(() => { footer("新建").click(); });
    expect(onPick).toHaveBeenCalledWith({ name: "我的讲义" });
  });

  it("makes the standard look when nothing is picked, and closes from 取消", async () => {
    const onPick = vi.fn(), onClose = vi.fn();
    await act(async () => { root.render(<ChalkLeeNewDocumentDialog name="第三讲" layouts={layouts} onPick={onPick} onClose={onClose} />); });
    act(() => { footer("取消").click(); });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onPick).not.toHaveBeenCalled();
    act(() => { footer("新建").click(); });
    expect(onPick).toHaveBeenCalledWith({ name: "无" });
  });

  it("offers the templates the app ships, the plain look still first", async () => {
    await act(async () => { root.render(<ChalkLeeNewDocumentDialog name="第三讲.chalklee" layouts={[...CHALKLEE_BUILTIN_LAYOUTS]} onPick={vi.fn()} onClose={vi.fn()} />); });
    expect(labels().slice(1)).toEqual(CHALKLEE_BUILTIN_LAYOUTS.map(layout => layout.name).filter(name => name !== "无"));
    expect(choices()[0].getAttribute("aria-checked")).toBe("true");
  });

  it("closes on Escape without making anything", async () => {
    const onPick = vi.fn(), onClose = vi.fn();
    await act(async () => { root.render(<ChalkLeeNewDocumentDialog name="第三讲" layouts={layouts} onPick={onPick} onClose={onClose} />); });
    act(() => {
      dialog().dispatchEvent(Object.assign(new (document.defaultView as unknown as { Event: typeof Event }).Event("keydown", { bubbles: true }), { key: "Escape" }));
    });
    expect(onClose).toHaveBeenCalled();
    expect(onPick).not.toHaveBeenCalled();
  });
});
