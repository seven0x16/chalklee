import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { QuestionBankCopy, QuestionBankResult } from "../../../shared/questionBank/search";
import { QuestionLibraryInspector, type QuestionLibraryPicked } from "./QuestionLibraryInspector";

let root: Root;

beforeEach(() => {
  const { window, document } = parseHTML("<html><body><div id='root'></div></body></html>");
  Object.assign(window, {
    innerWidth: 1040, innerHeight: 680, chalkLee: { platform: "darwin" },
    requestAnimationFrame: vi.fn(() => 1), cancelAnimationFrame: vi.fn()
  });
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("Node", window.Node);
  vi.stubGlobal("CustomEvent", window.CustomEvent);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  // linkedom has no popover: the 题类 menu is shown as a popover in the browser, and as a plain element here.
  const proto = window.HTMLElement.prototype as unknown as Record<string, unknown>;
  proto.showPopover = () => {};
  proto.hidePopover = () => {};
  const elementMatches = window.Element.prototype.matches;
  proto.matches = function matches(this: Element, selector: string) { return selector === ":popover-open" ? false : elementMatches.call(this, selector); };
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.getElementById("root")!);
});

afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

function copy(index: number, overrides: Partial<QuestionBankCopy> = {}): QuestionBankCopy {
  return {
    path: `/workspace/paper-${index}.chalklee`,
    relativePath: `paper-${index}.chalklee`,
    documentTitle: `九年级数学试卷 ${index}`,
    questionId: `q-${index}`,
    number: String(index),
    contentHash: "hash",
    section: "一、选择题",
    copied: false,
    ...overrides
  };
}

function questionWithCopies(duplicates: QuestionBankCopy[], overrides: Partial<QuestionBankResult> = {}): QuestionBankResult {
  return {
    path: "/workspace/paper-1.chalklee",
    relativePath: "paper-1.chalklee",
    documentTitle: "九年级数学试卷 1",
    questionId: "q-1",
    number: "1",
    section: "一、选择题",
    type: "选择题",
    typeGiven: true,
    writing: false,
    group: false,
    stem: "已知函数",
    options: [],
    subQuestions: [],
    subQuestionCount: 0,
    answer: "A",
    analysis: "",
    imageCount: 0,
    score: 3,
    difficulty: "medium",
    tags: [],
    years: [],
    grades: [],
    contentHash: "hash",
    renderHash: "render",
    paper: { widthPx: 600, heightPx: 120, solutionsPx: 60 },
    copiedFrom: null,
    figures: [],
    order: 0,
    duplicates,
    ...overrides
  };
}

function render(question: QuestionBankResult, expandSourcesRequest = 0, onOpenPaper = vi.fn()) {
  act(() => {
    root.render(
      <QuestionLibraryInspector
        width={280}
        hidden={false}
        question={question}
        expandSourcesRequest={expandSourcesRequest}
        onSave={vi.fn(async () => ({ papers: 1, failed: [], undoId: null, error: null }))}
        onUndo={vi.fn(async () => ({ restored: 1, kept: [] }))}
        onOpenPaper={onOpenPaper}
      />
    );
  });
  return { onOpenPaper };
}

const sourceRows = () => Array.from(document.querySelectorAll<HTMLButtonElement>(".question-library-source-row"));
const moreButton = () => document.querySelector<HTMLButtonElement>(".question-library-source-more");

describe("QuestionLibraryInspector 已选题目的题类", () => {
  function renderInspector(question: QuestionBankResult | null, picked: QuestionLibraryPicked | null) {
    act(() => {
      root.render(
        <QuestionLibraryInspector width={280} hidden={false} question={question} picked={picked}
          onSave={vi.fn(async () => ({ papers: 1, failed: [], undoId: null, error: null }))}
          onUndo={vi.fn(async () => ({ restored: 1, kept: [] }))}
          onOpenPaper={vi.fn()} />
      );
    });
  }
  const trigger = () => document.body.querySelector<HTMLButtonElement>(".question-library-picked-category .app-select-trigger");
  const options = () => [...document.body.querySelectorAll<HTMLButtonElement>(".app-select-menu .app-select-option")];

  it("sets one 题类 for every ticked question, 未设置 clearing it, and leaves the single-question note out", async () => {
    const onCategory = vi.fn();
    renderInspector(null, { count: 2, onCategory });
    expect(document.querySelector(".question-library-picked")?.getAttribute("aria-label")).toBe("已选题目的题类");
    expect(document.querySelector(".question-library-picked header")?.textContent).toContain("已选 2 题");
    expect(document.body.textContent).not.toContain("未选择题目");
    expect(trigger()?.textContent).toBe("设题类");
    act(() => trigger()!.click());
    expect(options().map(option => option.textContent)).toEqual(["例题", "练习", "作业", "未设置"]);
    await act(async () => { options().find(option => option.textContent === "练习")!.click(); });
    expect(onCategory).toHaveBeenLastCalledWith("practice");
    act(() => trigger()!.click());
    await act(async () => { options().find(option => option.textContent === "未设置")!.click(); });
    expect(onCategory).toHaveBeenLastCalledWith(null);
  });

  it("leaves 题类 out with nothing ticked, and holds it while another save is under way", () => {
    renderInspector(questionWithCopies([]), null);
    expect(document.querySelector(".question-library-picked")).toBeNull();
    renderInspector(questionWithCopies([]), { count: 1, busy: true, onCategory: vi.fn() });
    expect(trigger()?.disabled).toBe(true);
  });
});

describe("QuestionLibraryInspector sources list", () => {
  it("omits the copy count for a single source and opens that document on click", () => {
    const { onOpenPaper } = render(questionWithCopies([]));
    expect(document.querySelector(".question-library-source > header")?.textContent).toBe("来源");
    expect(sourceRows()).toHaveLength(1);
    expect(moreButton()).toBeNull();
    act(() => sourceRows()[0].click());
    expect(onOpenPaper).toHaveBeenCalledWith(expect.objectContaining({ path: "/workspace/paper-1.chalklee", questionId: "q-1" }));
  });

  it("shows the copy count and collapses beyond 3 sources until expanded", () => {
    const question = questionWithCopies([
      copy(2, { copied: true, number: "5" }),
      copy(3),
      copy(4),
      copy(5)
    ]);
    render(question);

    expect(document.querySelector(".question-library-source > header > small")?.textContent).toBe("5 份文档");
    expect(sourceRows().map(row => row.querySelector("span")?.textContent)).toEqual([
      "九年级数学试卷 1",
      "九年级数学试卷 2",
      "九年级数学试卷 3"
    ]);
    // One line each, the title then where in the document; a copy says it was inserted from the library.
    expect(sourceRows()[1].querySelector("small")?.textContent).toBe("第 5 题，从题库插入");
    expect(moreButton()?.textContent).toBe("展开其余 2 份");

    act(() => moreButton()!.click());
    expect(sourceRows()).toHaveLength(5);
    expect(moreButton()?.textContent).toBe("收起");

    act(() => moreButton()!.click());
    expect(sourceRows()).toHaveLength(3);
  });

  it("expands all sources when requested via card copy badge and resets when selecting another question", () => {
    const first = questionWithCopies([copy(2), copy(3), copy(4)]);
    const second = questionWithCopies([copy(6), copy(7), copy(8)], {
      path: "/workspace/paper-5.chalklee",
      relativePath: "paper-5.chalklee",
      documentTitle: "九年级数学试卷 5",
      questionId: "q-5"
    });

    render(first, 1);
    expect(sourceRows()).toHaveLength(4);
    expect(moreButton()?.textContent).toBe("收起");

    render(second, 1);
    expect(sourceRows()).toHaveLength(3);
    expect(moreButton()?.textContent).toBe("展开其余 1 份");
  });
});
