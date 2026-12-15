import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHALKLEE_SAVE_AS_TEMPLATE_EVENT, askChalkLeeSaveAsTemplate, takeChalkLeeSaveAsTemplateRequest } from "./templateCommands";

let heard: Array<string | null> = [];

beforeEach(() => {
  const { window } = parseHTML("<html><body></body></html>");
  vi.stubGlobal("window", window);
  heard = [];
  window.addEventListener(CHALKLEE_SAVE_AS_TEMPLATE_EVENT, (event) => {
    heard.push((event as CustomEvent<{ path: string | null }>).detail.path);
  });
});

afterEach(() => { vi.unstubAllGlobals(); });

describe("另存为模板的叫法", () => {
  it("says which document is meant, so its editor answers and the others do not", () => {
    askChalkLeeSaveAsTemplate("/讲义/第一讲.chalklee");
    expect(heard).toEqual(["/讲义/第一讲.chalklee"]);
    // 别的那一份不当真，问过的这一份只答一次。
    expect(takeChalkLeeSaveAsTemplateRequest("/讲义/第二讲.chalklee")).toBe(false);
    expect(takeChalkLeeSaveAsTemplateRequest("/讲义/第一讲.chalklee")).toBe(true);
    expect(takeChalkLeeSaveAsTemplateRequest("/讲义/第一讲.chalklee")).toBe(false);
  });

  it("asks for the document being edited when no path is given", () => {
    askChalkLeeSaveAsTemplate();
    expect(heard).toEqual([null]);
    // 没有指名的那一声不留着，免得下次打开哪份文档都弹一次。
    expect(takeChalkLeeSaveAsTemplateRequest("/讲义/第一讲.chalklee")).toBe(false);
  });
});
