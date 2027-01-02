import { parseHTML } from "linkedom";
import { describe, expect, it } from "vitest";
import { scriptBaseline } from "./equationScripts";
import { fractionDescent, fractionExtents, fractionOffsets } from "./equationFractions";
import { paragraph, type WordParagraph, type WordTable } from "../model";
import { paragraphPageCut } from "../pagination";
import { answerPitch, blankOverlap, blankPitch, runPitch, tabTextPitch, canvasMetrics, fractionClearance, paperScale, questionBefore, rowPitch } from "./metrics";
import { canvasOffset, canvasPosition, canvasTop, floatCanvas, wrapProfile } from "./anchors";
import { wrapBands } from "./wrapOutline";
import { Binary } from "./binary";
import { positionTable } from "./table";
import { answerAreaCut, answerOffsets, blankRowCut, clearQuestionFigures, continuationInset, fitSectionStart, paintTableFrame, printBlocks, printedRows, stylePrintNode } from "./print";

function fractionContentHeight(...args: Parameters<typeof fractionExtents>) {
  const { top, bottom } = fractionExtents(...args)!;
  return top + bottom;
}

describe("EE print layout", () => {
  it("uses the paper grid for mixed faces, fixed blank lines and single-face tab leaders", () => {
    expect(runPitch(14, 28, 7, "楷体", true, true)).toBeCloseTo(47 * 64 * paperScale);
    expect(runPitch(14, 21, 7, "楷体", true, true)).toBeCloseTo(21.80);
    expect(blankPitch(14, 28, 7, "微软雅黑")).toBeCloseTo(46 * 64 * paperScale);
    expect(blankOverlap(14, 21, 7, "宋体")).toBeCloseTo(42 * paperScale);
    expect(blankOverlap(14, 28, 7, "宋体")).toBe(0);
    expect(tabTextPitch(14, 21, "宋体", undefined, 7)).toBeCloseTo(2220 * paperScale);
    expect(tabTextPitch(14, 28, "宋体", undefined, 7)).toBe(28);
    const title = tabTextPitch(14, 21, "微软雅黑", "Times New Roman", 7, ["微软雅黑", "Times New Roman", "宋体"]);
    expect(title).toBeCloseTo((1272 + 293 + 2 * 370) * paperScale);
  });

  it("keeps a common bar while allowing tall ink on either side of a fraction", () => {
    const digits = fractionOffsets(20, 0, 10);
    expect(digits.numerator).toBeCloseTo(-4.6);
    expect(digits.denominator).toBeCloseTo(19);
    const deep = fractionOffsets(20, 5, 10);
    expect(deep.numerator).toBeCloseTo(-8.4);
    expect(deep.denominator).toBe(digits.denominator);
    const tall = fractionOffsets(20, 0, 17);
    expect(tall.numerator).toBe(digits.numerator);
    expect(tall.denominator).toBeCloseTo(22);
    expect(fractionOffsets(20, 0, 10, .125).denominator).toBeCloseTo(17.5);
  });

  it("uses a CJK cell's depth only for the fixed-width alphabet", () => {
    const { document } = parseHTML("<html><body></body></html>");
    const row = document.createElement("mrow");
    row.innerHTML = '<mi data-ee-face="fzletter">y</mi><mo>−</mo><mn>2</mn>';
    const typography = { punctuation: "full" as const, minimumWidth: .5, script: .6, nestedScript: .6,
      variableFace: "Times New Roman" as const };
    expect(fractionDescent(row, 16, 3.5, typography)).toBe(2);
    expect(fractionDescent(row, 16, .5, typography)).toBe(.5);
    expect(fractionDescent(row, 16, 3.5)).toBe(3.5);
    row.innerHTML += '<mi data-ee-face="Times New Roman">p</mi>';
    expect(fractionDescent(row, 16, 3.5, typography)).toBe(3.5);
    row.innerHTML = '<mo>(</mo><mi data-ee-face="fzletter">y</mi><mo>)</mo>';
    expect(fractionDescent(row, 16, 3.5, typography)).toBe(3.5);
  });

  it("balances an asymmetric fraction only when enclosed by another pair of fences", () => {
    const { document } = parseHTML("<html><body></body></html>");
    const expr = document.createElement("math");
    const pair = (content: string) => `<mrow><mo fence>(</mo><mrow>${content}</mrow><mo fence>)</mo></mrow>`;
    const fraction = `<mfrac><mrow>${pair("<mn>3</mn>")}</mrow><mrow><mn>4</mn></mrow></mfrac>`;
    expr.innerHTML = fraction;
    expect(fractionContentHeight(expr)).toBeCloseTo(2.07);
    expr.innerHTML = pair(fraction);
    expect(fractionContentHeight(expr)).toBeCloseTo(2.24);
    expect(fractionContentHeight(expr, { punctuation: "full", minimumWidth: .5, script: .6, nestedScript: .6,
      fenceModes: 3 << 2, fenceTolerance: .1 })).toBeCloseTo(2.07);
  });

  it("balances a simple fenced fraction with the document's denominator gap", () => {
    const { document } = parseHTML("<html><body></body></html>");
    const expr = document.createElement("math");
    expr.innerHTML = '<mrow><mo fence>(</mo><mrow><mfrac><mrow><mi>D</mi></mrow><mrow><mn>2</mn></mrow></mfrac>' +
      '</mrow><mo fence>)</mo></mrow>';
    for (const gap of [.125, .2]) {
      const extent = fractionContentHeight(expr, { punctuation: "full", minimumWidth: 1, script: .6,
        nestedScript: .6, denominatorGap: gap });
      expect(extent).toBeCloseTo(2 * (.75 + gap));
      expect(24 + 2 * fractionClearance(14, 7, 28, 24, 0, extent)).toBeCloseTo(extent * 14 + 7);
    }
  });

  it("accounts for the radical above a complete stack and the denominator clearance below the rule", () => {
    const { document } = parseHTML("<html><body></body></html>");
    const expr = document.createElement("math");
    expr.innerHTML = "<msqrt><mrow><mfrac><mrow><mn>1</mn></mrow><mrow><mn>2</mn></mrow></mfrac></mrow></msqrt>";
    for (const gap of [.125, .2]) {
      const bounds = fractionExtents(expr, { punctuation: "full", minimumWidth: 1, script: .6,
        nestedScript: .6, denominatorGap: gap })!;
      expect(bounds.top).toBeCloseTo(.75 + .12 + 1 / 8);
      expect(bounds.bottom).toBeCloseTo(.75 + gap);
    }
  });

  it("adds a radical's top leading to the correct side of the bar", () => {
    const { document } = parseHTML("<html><body></body></html>");
    const expr = document.createElement("math");
    const bars = "<mrow><mrow><mo fence>|</mo><mrow><mi>t</mi></mrow><mo fence>|</mo></mrow></mrow>";
    const root = "<mrow><msqrt><mrow><mn>2</mn><mo>+</mo><mn>5</mn></mrow></msqrt></mrow>";
    expr.innerHTML = `<mfrac>${bars}${root}</mfrac>`;
    const lower = fractionExtents(expr)!;
    expect(lower.top).toBeGreaterThan(1.12);
    expect(lower.bottom).toBeCloseTo(.75 + 1 / 8 + .2);
    expr.innerHTML = `<mfrac>${root}${bars}</mfrac>`;
    const upper = fractionExtents(expr)!;
    expect(upper.top).toBeCloseTo(.75 + 1 / 8 + .12);
    expect(upper.bottom).toBeCloseTo(lower.top + .08);
    expect(upper.top + upper.bottom).toBeCloseTo(lower.top + lower.bottom);
  });

  it("reserves the measured descent of a power next to a fraction bar", () => {
    const { document } = parseHTML("<html><body></body></html>");
    const expr = document.createElement("math");
    expr.innerHTML = "<mfrac><mrow><msup><mrow><mi>y</mi></mrow><mrow><mn>2</mn></mrow></msup></mrow><mrow><mn>3</mn></mrow></mfrac>";
    const power = expr.querySelector("msup")!;
    const extent = (depth: number) => fractionContentHeight(expr, undefined, new Map([[power, depth]]))!;
    expect(extent(.01)).toBeCloseTo(extent(.05));
    expect(extent(.21) - extent(.05)).toBeCloseTo(.16);
  });

  it("uses the base letter's typeface for a power in a fraction", () => {
    const { document } = parseHTML("<html><body></body></html>");
    const expr = document.createElement("math");
    expr.innerHTML = '<mfrac><mrow><msup><mrow><mi data-ee-face="Times New Roman">a</mi></mrow>' +
      '<mn>2</mn></msup></mrow><mrow><mn>3</mn></mrow></mfrac>';
    expect(fractionExtents(expr)!.top).toBeCloseTo(891 / 1107 + .05 + .12);
    expr.querySelector("mi")!.setAttribute("data-ee-face", "FS Math Type");
    expect(fractionExtents(expr)!.top).toBeCloseTo(1005 / 1221 + .05 + .12);
  });

  it("positions indices from the text baseline and reserves clearance for tall script content", () => {
    expect(scriptBaseline(true, 20, 8, 1)).toBeCloseTo(-7);
    expect(scriptBaseline(true, 20, 8, 1, 16)).toBeCloseTo(-9);
    expect(scriptBaseline(false, 20, 8, 2)).toBeCloseTo(3);
    const above = scriptBaseline(true, 20, 8, 4) + 4;
    const below = scriptBaseline(false, 20, 12, 2) - 12;
    expect(above).toBeCloseTo(-6);
    expect(below).toBeCloseTo(-5);
    expect(below - above).toBeCloseTo(1);
  });

  it("aligns embedded canvases to the requested edge or baseline without losing the text descent", () => {
    const box = (mode: number) => canvasMetrics(mode, 100, 14, 28, 7);
    expect(box(0)).toEqual(box(4));
    expect(box(0).bottom).toBeGreaterThan(box(0).top);
    expect(box(1).top).toBeGreaterThan(box(1).bottom);
    expect(box(2).descent).toBeCloseTo(50 - .3 * 14, 1);
    expect(box(3).descent).toBe(0);
    expect(box(-401).descent).toBeCloseTo(400 * paperScale);
  });

  it("keeps the picture on its text baseline when it can use extra leading", () => {
    const box = (borrow: boolean, height = 100) =>
      canvasMetrics(0, height, 14, 28, 7, { baseline: true, borrow });
    expect(box(true).top).toBe(0);
    expect(box(false).top).toBeCloseTo(Math.floor(3.5 / paperScale) * paperScale);
    expect(box(true).bottom).toBeCloseTo(box(false).bottom);
    expect(box(true).descent).toBe(box(false).descent);
    expect(box(true, 6)).toEqual(box(false, 6));
  });

  it("aligns cell and choice row baselines separately for the text and symbol faces", () => {
    const pitch = 2540 * paperScale;
    expect(rowPitch(14, pitch, 7, "宋体")).toBeCloseTo(39 * 64 * paperScale);
    expect(rowPitch(14, pitch, 7, "宋体", true)).toBeCloseTo(40 * 64 * paperScale);
    expect(rowPitch(14, 21, 7, "宋体")).toBe(21);
    expect(rowPitch(14, pitch, 7, undefined)).toBe(pitch);
  });

  it("counts both paragraph margins towards the question gap without removing a larger margin", () => {
    const step = 16 * paperScale;
    expect(questionBefore(50 * step, 75 * step)).toBeCloseTo(75 * step);
    expect(questionBefore(50 * step, 15 * step, 25 * step)).toBeCloseTo(25 * step);
    expect(questionBefore(50 * step, 0, 60 * step)).toBe(0);
    expect(questionBefore(50.5 * step, 0, 10.9 * step)).toBeCloseTo(40 * step);
    expect(answerAreaCut(0, 590, 600, { blankLines: 1, role: 8, questionGap: 8, metrics: { before: 12 } })).toBe(600);
  });

  it("snaps each half of an answer line before reserving multiple lines", () => {
    expect(answerPitch(14, 28, "宋体") * 10).toBeCloseTo(272.126, 3);
    expect(answerPitch(14, 28)).toBe(28);
  });

  it("shares a column's free space with the answer area ending on the column boundary", () => {
    const { document } = parseHTML("<html></html>");
    const blocks = new Map<string, WordParagraph>();
    const boxes = [0, 120, 145, 250, 480].map((top, i) => {
      const el = document.createElement("p"), block = paragraph(String(i));
      const answerHeight = [0, 80, 0, 80, 200][i];
      block.print = { blankLines: 1, role: 8, answerHeight, answerMinimum: 15, answerExpand: i !== 3, answerWritten: i === 1 ? 20 : 0 };
      blocks.set(block.id, block);
      el.dataset.wordBlock = block.id;
      return { el, top };
    });
    const result = answerOffsets(boxes, blocks, 0, 4, 0, 480, 540)!;
    expect(result.offsets.has(boxes[0].el)).toBe(false);
    for (const box of boxes.slice(1, 4)) expect(result.offsets.get(box.el)).toBeCloseTo(20, 1);
    expect(result.extra).toBeCloseTo(60, 1);
    // A shortened final area competes with the first one for space.
    const reduced = answerOffsets(boxes, blocks, 0, 4, 0, 420, 420)!;
    expect(reduced.offsets.get(boxes[2].el)).toBeCloseTo(-20, 1);
    expect(reduced.extra).toBeCloseTo(0, 1);
    expect(answerOffsets(boxes, blocks, 4, 5, 480, 530, 600)).toBeUndefined();
  });

  it("clips sloping borders at the row top and changes edges where two pictures cross", () => {
    const a = { side: "left" as const, order: 0, x: 100, y: 10, bottom: 110,
      contour: [[0, 0], [100, 100], [0, 100]] as [number, number][] };
    const b = { ...a, order: 1, contour: [[0, 0], [100, 0], [0, 100]] as [number, number][] };
    expect(wrapBands([a, b], 240, 10, 30, 90)).toEqual([
      { top: 0, bottom: 30, from: 70, to: 40 }, { top: 30, bottom: 60, from: 40, to: 70 }
    ]);
    const c = { ...a, contour: [[0, 0], [80, 0], [20, 50], [80, 100], [0, 100]] as [number, number][] };
    expect(wrapBands([c], 240, 0, 50, 70)).toEqual([
      { top: 0, bottom: 10, from: 32, to: 20 }, { top: 10, bottom: 20, from: 20, to: 32 }
    ]);
  });

  it("reserves only the outermost edge of two overlapping drawings beside a solution", () => {
    const a = { side: "right", order: 1, x: 210, y: 20, bottom: 105 } as const;
    const b = { ...a, order: 2, x: 235, y: 60, bottom: 160 };
    const combined = wrapProfile([a, b], 400, 15, 5)!;
    expect(combined.horizontal).toBe(175);
    expect(combined.height).toBe(155);
    expect(wrapProfile([a, b], 400, 15, 112)).toMatchObject({ horizontal: 150, height: 48 });
    expect(wrapProfile([a, b], 400, 15, 165)).toBeUndefined();
  });

  it("moves an anchored canvas in whole millimetres relative to its saved origin", () => {
    const margin = 19, origin = 183;
    const at = (units: number) => (canvasPosition(margin + units * paperScale, margin, origin) - margin) / paperScale;
    expect(at(origin + 600)).toBeCloseTo(origin + 400);
    expect(at(origin + 601)).toBeCloseTo(origin + 800);
    expect(at(origin - 799)).toBeCloseTo(origin - 400);
    expect(at(origin - 800)).toBeCloseTo(origin - 800);
  });

  it("assigns a following figure by its midpoint and confines its visible edges", () => {
    expect(canvasTop(80, 100, 100, 300)).toBe(100);
    expect(canvasTop(115, 100, 100, 300)).toBe(115);
    expect(canvasTop(250, 100, 100, 300)).toBe(200);
    expect(canvasTop(251, 100, 100, 300)).toBeUndefined();
    expect(canvasTop(100, 201, 100, 300)).toBeUndefined();
  });

  it("keeps every part of the same math row together and divides the leading at the next row", () => {
    const ink = [{ top: 47, bottom: 63 }, { top: 10, bottom: 43 }, { top: 26, bottom: 36 }, { top: 18, bottom: 34 }];
    expect(printedRows({ top: 5, bottom: 65 }, ink, 20)).toEqual([{ top: 5, bottom: 45 }, { top: 45, bottom: 65 }]);
    expect(ink[1]).toEqual({ top: 10, bottom: 43 });
    expect(printedRows({ top: 0, bottom: 20 }, [], 20)).toEqual([{ top: 0, bottom: 20 }]);
  });

  it("uses available leading between a fraction and plain rows, preserving consecutive fractions", () => {
    const height = (pitch: number, plain: number) => 24 + 2 * fractionClearance(14, 7, pitch, 24, plain);
    expect(height(28, 0)).toBeCloseTo(31.36);
    expect(height(28, 2)).toBeCloseTo(28);
    expect(height(28, 1)).toBeCloseTo((31.36 + 28) / 2);
    expect(height(21, 2)).toBeCloseTo(height(21, 0));
    expect(fractionClearance(14, 7, 28, 36, 2)).toBe(0);
  });

  it("fits a writing area only when the minimum still fits and allows a locked area to span pages", () => {
    const area = { blankLines: 1, role: 8, answerHeight: 120, answerMinimum: 80 };
    expect(answerAreaCut(0, 580, 620, area)).toBe(620);
    expect(answerAreaCut(0, 560, 620, area)).toBe(500);
    expect(answerAreaCut(0, 560, 620, { ...area, answerLocked: true })).toBe(560);
    expect(answerAreaCut(500, 560, 620, area)).toBe(560);
  });

  it("consumes a partial last empty line before a question and keeps whole blank lines", () => {
    const question = { role: 8, blankLines: 3, blankHeight: 72, questionGap: 8 };
    expect(answerAreaCut(0, 580, 600, question)).toBe(600);
    expect(answerAreaCut(0, 568, 600, question)).toBe(568);
    // At 540 there is only room for 20 of the first row's 24 pixels.
    // Its entire height must still precede the other two rows and gap.
    expect(answerAreaCut(0, 540, 600, question)).toBe(520);
    expect(answerAreaCut(0, 558, 600, question)).toBe(544);
  });

  it("discards partial paragraph spacing at a soft break without consuming blank rows", () => {
    const heading = { role: 5, blankLines: 1, metrics: { before: 12 } };
    expect(answerAreaCut(0, 590, 600, heading)).toBe(600);
    expect(answerAreaCut(0, 572, 600, heading)).toBe(572);
    const lines = { role: 0, blankLines: 1, blankHeight: 28, blankTrailing: 7, blankLeading: 7 };
    expect(answerAreaCut(0, 595, 600, lines)).toBe(600);
    expect(answerAreaCut(0, 580, 600, lines)).toBe(572);
    expect(answerAreaCut(0, 580, 600, { ...lines, blankHeight: 63, blankLines: 3, blankTrailing: 0 })).toBe(579);
  });

  const text = (styleId: string, role: number): WordParagraph => ({
    ...paragraph(styleId), styleId, print: { blankLines: 0, role }, inlines: [{ kind: "text", text: "正文", style: {} }]
  });
  const drawing = (asset: number) => ({ kind: "image" as const, asset, width: 100, height: 100, alt: "图" });

  it("snaps plain CJK prose above and below the baseline without shortening mixed lines", () => {
    const body = text("ee-prose", 8);
    body.print = { ...body.print!, font: { font: "宋体", size: 14 }, metrics: { linePixels: 22.4 }, leading: 7 };
    const mixed = { ...body, inlines: [{ kind: "text" as const, text: "正文A", style: {} }] };
    const raised = { ...body, inlines: [{ kind: "text" as const, text: "正文", style: { size: 18 } }] };
    const printed = printBlocks([body, mixed, raised, { ...body, marker: "(1)" }], 400) as WordParagraph[];
    expect(printed[0].style.linePixels).toBeCloseTo(36 * 64 * paperScale);
    for (const row of printed.slice(1)) expect(row.style.linePixels).toBeCloseTo(37 * 64 * paperScale);
    expect(body.print.metrics?.linePixels).toBe(22.4);
  });

  it("separates a hanging question's continuation indent from its first-line artwork", () => {
    const source = text("ee-question", 8);
    source.print!.decoration = { asset: 1, width: 73, height: 22, full: false, labelX: 20, labelY: 12,
      start: 54, end: 72, baseline: 12, align: 0, marker: {}, body: {} };
    source.print!.metrics = { left: 3, indent: 40 };
    source.print!.spacing = 0xe6;
    expect(printBlocks([source], 400)[0]).toMatchObject({ style: { left: 43, indent: -40 } });
    source.print!.spacing = 0xe4;
    expect(printBlocks([source], 400)[0]).toMatchObject({ style: { left: 57, indent: -54 } });
  });

  it("allows a floating image to paint beyond its own custom wrap boundary", () => {
    const row = text("ee-prose", 0);
    floatCanvas(row, { x: 0, y: 0, horizontal: 10, align: 3, contour: [[.25, 0], [.75, .5], [.25, 1]] },
      { width: 400, pageHeight: 500 }, drawing(1), 1);
    expect(row.drawings?.[0].x.offset).toBeCloseTo(325, 1);
    const wrap = row.print!.wrap!;
    expect(wrap.x).toBeCloseTo(350, 1);
    expect(wrapProfile([wrap], 400, 0, 25)?.horizontal).toBeCloseTo(50, 1);
    expect(wrapBands([wrap], 400, 0, 10, 20).length).toBeGreaterThan(0);
  });

  it("retains spacing and manual breaks around an inline picture when fitting its frame", () => {
    const input = text("ee-prose", 0);
    const first = { kind: "text" as const, text: "    ", style: {} };
    const last = { ...first, text: "\n" };
    input.style.align = "center";
    input.inlines = [first, drawing(2), last];
    const [result] = printBlocks([input], 180, 300) as WordParagraph[];
    expect(result.inlines).toEqual([first, { ...drawing(2), frameInset: 0 }, last]);
    expect(result.style.keepLines).toBe(true);
    expect(input.inlines).toEqual([first, drawing(2), last]);
  });

  it("keeps the page number inside a decorated entry and lets its shadow span later lines", () => {
    const toc = text("ee-prose", 14);
    toc.inlines = [{ kind: "text", text: "第一章\t138", style: {} }];
    toc.print!.decoration = { asset: 1, width: 120, height: 22, full: true, labelX: 20, labelY: 12,
      start: 40, end: 100, baseline: 12, align: 0, marker: {}, body: {} };
    const shadow = { ...paragraph("shadow"), inlines: [{ ...drawing(2), width: 18, height: 500 }],
      print: { role: 0, blankLines: 0, anchor: { x: -2000, y: -600, horizontal: 14 } } };
    const printed = printBlocks([toc, shadow, text("ee-prose", 30)], 400, 600) as WordParagraph[];
    expect(printed).toHaveLength(2);
    expect(printed[0].style.tabStops).toMatchObject([{ position: 379.5, align: "right" }]);
    expect(printed[0].drawings?.[0]).toMatchObject({ behind: true, height: 500 });
    const children = [0, 24].map(top => ({ style: { marginTop: "0px" }, dataset: {}, getBoundingClientRect: () => ({ top }) }));
    clearQuestionFigures({ children } as unknown as HTMLElement, printed);
    expect(children[1].style.marginTop).toBe("0px");
    expect(toc.drawings).toBeUndefined();
  });

  it("does not displace following prose for a foreground canvas placed below its anchor", () => {
    for (const horizontal of [13, 14, 15]) {
      const figure = { ...paragraph("layer"), inlines: [drawing(2)],
        print: { role: 0, blankLines: 0, anchor: { x: 1, y: 12000, horizontal } } };
      const printed = printBlocks([text("ee-prose", 0), figure, text("ee-prose", 0)], 500, 600) as WordParagraph[];
      expect(printed).toHaveLength(2);
      expect(printed[0].drawings?.[0].behind).toBe(horizontal === 14);
      expect(printed[0].print?.wrap).toBeUndefined();
      const children = [0, 21].map(top => ({ style: { marginTop: "0px" }, dataset: {}, getBoundingClientRect: () => ({ top }) }));
      clearQuestionFigures({ children } as unknown as HTMLElement, printed);
      expect(children[1].style.marginTop).toBe("0px");
    }
  });

  it("places each canvas of the same paragraph independently and leaves the editable row intact", () => {
    const left = { x: 4001, y: 1200, horizontal: 13 };
    const right = { x: -15997, y: 14000, horizontal: 13 };
    const figures = { ...paragraph("figures"), inlines: [drawing(1), drawing(2)],
      print: { role: 0, blankLines: 0, anchor: left, additionalAnchors: [right] } };
    const input = [text("ee-question", 8), figures, text("ee-analysis", 10)];
    const printed = printBlocks(input, 500, 700) as WordParagraph[];
    expect(printed).toHaveLength(2);
    const layers = printed[0].drawings!;
    expect(layers.map(d => d.content)).toMatchObject([{ asset: 1 }, { asset: 2 }]);
    expect(layers[0].x.offset).toBeCloseTo(4000 * paperScale);
    expect(layers[1].x.offset).toBeGreaterThan(300);
    expect(layers[1].y.offset).toBeCloseTo(14000 * paperScale);
    expect(figures.inlines).toHaveLength(2);
    expect(input[0].drawings).toBeUndefined();
    const short = printBlocks(input, 500, 180) as WordParagraph[];
    expect(short[0].drawings).toBeUndefined();
    expect(short[1].inlines).toHaveLength(2);
  });

  it("keeps overlapping and separated exclusions on the original paragraph", () => {
    const first = { x: -5602, y: 1000, horizontal: 12 };
    const inset = { x: -5202, y: 2000, horizontal: 12 };
    const lower = { x: 0, y: 18000, horizontal: 10, align: 3 };
    const pictures = [drawing(1), { ...drawing(2), width: 64, height: 55 }, drawing(3)];
    const block = { ...paragraph("images"), inlines: pictures,
      print: { role: 0, blankLines: 0, anchor: first, additionalAnchors: [inset, lower] } };
    const input: WordParagraph[] = [text("ee-prose", 0), block];
    const result = printBlocks(input, 500, 800) as WordParagraph[];
    expect(result).toHaveLength(1);
    const { print, drawings } = result[0];
    expect(drawings?.map(d => d.content)).toEqual(pictures);
    const [inner, bottom] = print!.additionalWraps!;
    expect(inner.side).toBe(print!.wrap!.side);
    expect(inner.y).toBeGreaterThan(print!.wrap!.y);
    expect(bottom.y).toBeGreaterThan(print!.wrap!.bottom);
    expect(input[0].print?.wrap).toBeUndefined();
  });

  it("retains the offset of an answer illustration rising into the previous line", () => {
    const picture = { ...paragraph("figure"), inlines: [drawing(2)], print: {
      role: 0, blankLines: 0, anchor: { x: -12001, y: -2000, horizontal: 13 }
    } };
    const content = [text("ee-question", 8), text("ee-answer", 9), picture, text("ee-answer", 9)];
    const printed = printBlocks(content, 500, 700) as WordParagraph[];
    expect(printed).toHaveLength(3);
    expect(printed[1].drawings![0].y.offset).toBeCloseTo(-2000 * paperScale);
  });

  it("moves a standalone illustration together with its leading across a fractional page edge", () => {
    const source = { ...text("ee-continuation", 0), inlines: [drawing(0)] };
    const [row] = printBlocks([source], 400, 600) as WordParagraph[];
    expect(paragraphPageCut(0, 600, 600, [{ top: 596.5, bottom: 704, lines: [], ...row.style }])).toBe(596.5);
    expect(source.style.keepLines).toBeUndefined();
  });

  it("adds the paragraph and table margins on the same page without carrying them across a break", () => {
    const paragraph = text("ee-prose", 0);
    paragraph.print!.metrics = { before: 7, after: 5 };
    const table: WordTable = { kind: "table", id: "grid", rows: [], widths: [80], headerRows: 0,
      printSpacing: { before: 3, after: 4 } };
    const hard = { ...table, printSpacing: { ...table.printSpacing!, pageBreakBefore: true } };
    expect(printBlocks([paragraph, table, table, paragraph, hard, { ...paragraph, pageBreakBefore: true }], 200)).toMatchObject([
      { style: { before: 7 } }, { printSpacing: { before: 8 } }, { printSpacing: { before: 7 } },
      { style: { before: 11 } }, { printSpacing: { before: 3 } }, { style: { before: 7 } }
    ]);
    expect(table.printSpacing).toEqual({ before: 3, after: 4 });
    expect(paragraph.print?.metrics).toEqual({ before: 7, after: 5 });
  });

  it("resolves fixed, aligned and automatic table widths against the paragraph without changing the editable grid", () => {
    const table: WordTable = { kind: "table", id: "grid", rows: [], widths: [40, 60], width: 100, headerRows: 0,
      printAnchor: { x: -10160 + 2, flags: 0x8000, left: 20, right: 10 } };
    const fit = { ...table, printAnchor: { ...table.printAnchor!, flags: 0x28000 }, align: "center" as const };
    const before = JSON.stringify(table);
    const printed = printBlocks([table, { ...table, align: "right" }, fit], 530);
    expect(printed).toMatchObject([{ indent: 174 }, { indent: 420 }, { indent: 20, width: 500, widths: [200,300] }]);
    expect(JSON.stringify(table)).toBe(before);
  });

  it("limits manual table offsets to the column while keeping paragraph alignment independent", () => {
    const table: WordTable = { kind: "table", id: "grid", rows: [], widths: [256, 192], width: 448, headerRows: 0,
      printAnchor: { x: 3 - 50800, flags: 0x8000, left: 32, right: 10 } };
    const [manual, aligned, outside] = printBlocks([table, { ...table, align: "left" },
      { ...table, printAnchor: { ...table.printAnchor!, x: 2 + 50800 } }], 510);
    expect(manual).toMatchObject({ indent: 20, width: 448 });
    expect(aligned).toMatchObject({ indent: 32 });
    expect(outside).toMatchObject({ indent: 62 });
  });

  it.each([[0x0107010f, 96], [0x01070210, 346]])("interprets table offsets for version %i", (version, expected) => {
    const bytes = new Uint8Array(36);
    const view = new DataView(bytes.buffer);
    view.setUint32(8, version, true);
    view.setInt32(12, 10160 + 2, true);
    const table: WordTable = { kind: "table", id: "grid", rows: [], widths: [100], width: 100, headerRows: 0 };
    positionTable(new Binary(bytes), table, 12, { first: true });
    expect(printBlocks([table], 500)[0]).toMatchObject({ indent: expected });
    expect(view.getInt32(12, true)).toBe(10160 + 2);
  });

  it("keeps the table grid editable while decoding a signed floating offset and four exclusion edges", () => {
    const bytes = new Uint8Array(36);
    const view = new DataView(bytes.buffer);
    view.setUint32(8, 0x02000837, true);
    view.setInt32(16, -254, true);
    view.setUint32(21, 0xc100, true);
    [800,400,600,200].forEach((n, index) => view.setUint16(25 + index * 2, n, true));
    const table: WordTable = { kind: "table", id: "grid", rows: [], widths: [80, 40], width: 120, headerRows: 0 };
    positionTable(new Binary(bytes), table, 12, { first: true });
    const [printed] = printBlocks([table], 500);
    expect(printed).toMatchObject({ printAnchor: { floating: {
      y: -254 * paperScale, left: 800 * paperScale, top: 400 * paperScale,
      right: 600 * paperScale, bottom: 200 * paperScale
    } } });
    expect(table.widths).toEqual([80, 40]);
    view.setUint32(21, 0x8100, true);
    positionTable(new Binary(bytes), table, 12, { first: true });
    expect(table.printAnchor?.floating).toBeUndefined();
  });

  it("uses the cached first-line position for an aligned table at a paragraph start", () => {
    const bytes = new Uint8Array(24);
    const data = new Binary(bytes);
    const grid: WordTable = { kind: "table", id: "grid", rows: [], widths: [120], width: 120, headerRows: 0 };
    const metrics = { left: 28, indent: 14 };
    const left = 185 * 16 * 96 / 10160, firstLine = 277 * 16 * 96 / 10160;
    bytes[10] = 0x90;
    positionTable(data, grid, 0, { metrics, first: true });
    expect(grid.printAnchor?.left).toBeCloseTo(left + firstLine);
    positionTable(data, grid, 0, { metrics, first: false });
    expect(grid.printAnchor?.left).toBeCloseTo(left);
    bytes[10] = 0x94;
    positionTable(data, grid, 0, { metrics, first: true });
    expect(grid.printAnchor?.left).toBeCloseTo(left);
  });

  it("follows the alignment override of a wrapped illustration and carries the exclusion to later text", () => {
    const intro = text("ee-prose", 0);
    intro.print!.metrics = { left: 20, right: 10, linePixels: 30 };
    const anchor = { x: 1, y: 0, horizontal: 10, align: 3 };
    const art = { ...paragraph("art"), inlines: [drawing(1)], print: { role: 0, blankLines: 0, anchor } };
    const [owner] = printBlocks([intro, art, text("ee-prose", 0)], 500, 700) as WordParagraph[];
    expect(owner.drawings).toMatchObject([{ y: { offset: 0 }, behind: false }]);
    expect(owner.drawings![0].x.offset).toBeCloseTo(41276 * paperScale);
    expect(owner.print?.wrap).toMatchObject({ side: "right", y: 0, bottom: 100 });
    intro.pageBreakBefore = true;
    intro.print!.metrics.before = 12;
    const printed = printBlocks([text("ee-prose", 0), intro, art], 500, 700) as WordParagraph[];
    expect(printed[1].drawings![0].y.offset).toBe(12);
    expect(printed[1].print?.wrap?.y).toBe(12);
    expect(intro.drawings).toBeUndefined();
    expect(intro.print?.wrap).toBeUndefined();
  });

  it("keeps a floating outline inside the paper while allowing an overhang into either margin", () => {
    const owner = text("ee-analysis", 10);
    const offset = (x: number, relativeToOutline = false) =>
      canvasOffset({ x, y: 0, horizontal: 14, relativeToOutline }, 48000 * paperScale, 8000 * paperScale,
        owner, { left: 30, right: 30 }) / paperScale;
    expect(offset(-7197)).toBeCloseTo(40800);
    expect(offset(-799)).toBeCloseTo(-800);
    expect(offset(-1997)).toBeCloseTo(40000);
    expect(offset(-3999)).toBe(0);
    // A legacy center/right offset counts from a centered/right-aligned canvas.
    expect(offset(402, true)).toBeCloseTo(20400);
    expect(offset(-797, true)).toBeCloseTo(39200);
    expect(offset(402)).toBeCloseTo(24400);
    const old = { x: 402, y: 0, horizontal: 14, relativeToOutline: true };
    expect(canvasOffset(old, 48004 * paperScale, 8000 * paperScale, owner) / paperScale).toBeCloseTo(20404);
  });

  it("preserves an explicit offset beyond the sheet without excluding text or discarding the asset", () => {
    const body = text("ee-continuation", 8);
    const anchor = { x: 12003, y: 700, horizontal: 12, origin: { x: -400, y: -400 }, ownerId: body.id };
    const overlay = { ...paragraph("art"), print: { role: 0, blankLines: 0, anchor }, inlines: [drawing(2)] };
    const [owner, following] = printBlocks([body, overlay, text("ee-prose", 0)], 500, 780,
      { margins: { left: 40, right: 40 } }) as WordParagraph[];
    expect(owner.drawings![0].x.offset).toBeGreaterThan(540);
    expect(owner.drawings![0].content).toMatchObject({ asset: 2 });
    expect(owner.print?.wrap).toBeUndefined();
    expect(following.style.before).toBe(0);
    expect(overlay.inlines[0]).toEqual(drawing(2));
  });

  it("keeps a fixed foreground or background at its frame height across a paragraph break", () => {
    for (const horizontal of [5, 6]) {
      const body = { ...text("ee-answer", 9), pageBreakBefore: true };
      const origin = { x: 400, y: horizontal === 5 ? -12910 : 26800 };
      const anchor = { x: 8001, y: 1400, horizontal, origin, ownerId: body.id };
      const overlay = { ...paragraph("art"), print: { role: 0, blankLines: 0, anchor }, inlines: [drawing(2)] };
      const source = [body, overlay, text("ee-prose", 0)];
      const before = JSON.stringify(source);
      const result = printBlocks(source, 500, 780) as WordParagraph[];
      expect(result).toHaveLength(2);
      const layer = result[0].drawings![0];
      expect(layer.x.offset).toBeCloseTo(8000 * paperScale);
      expect(layer.y).toEqual({ relative: "margin", offset: origin.y * paperScale });
      expect(layer.behind).toBe(horizontal === 6);
      expect(layer.content).toMatchObject({ asset: 2 });
      expect(result[0].print?.wrap).toBeUndefined();
      expect(JSON.stringify(source)).toBe(before);
    }
  });

  it("keeps an illustration attached to the original heading or image paragraph", () => {
    const heading = { ...paragraph("title"), heading: 3, print: { role: 3, blankLines: 0 } };
    const anchor = { x: -11997, y: 2700, horizontal: 10, ownerId: heading.id };
    const art = { ...paragraph("art"), inlines: [drawing(1)], print: { role: 0, blankLines: 0, anchor } };
    const prompt = text("ee-question", 8);
    const title = printBlocks([heading, art, prompt], 540, 720) as WordParagraph[];
    expect(title.map(b => b.id)).toEqual([heading.id, prompt.id]);
    expect(title[0].print?.wrap?.side).toBe("right");
    const base = { ...text("ee-continuation", 8), inlines: [drawing(0)] };
    expect(printBlocks([base, art, prompt], 540, 720)).toHaveLength(3);
    anchor.ownerId = base.id;
    anchor.horizontal = 13;
    expect(printBlocks([base, art, prompt], 540, 720)).toMatchObject([
      { inlines: [{ asset: 0 }], drawings: [{ content: { asset: 1 } }] }, { id: prompt.id }
    ]);
  });

  it("prints a foreground figure over the original and retains both illustrations for conversion", () => {
    const base = { ...text("ee-continuation", 8), inlines: [drawing(0)] };
    const anchor = { x: -6000, y: -14000, horizontal: 13 };
    const overlay = { ...paragraph("overlay"), print: { role: 0, blankLines: 0, anchor }, inlines: [drawing(1)] };
    const content = [text("ee-question", 8), base, text("ee-analysis", 10), overlay];
    const before = JSON.stringify(content);
    const printed = printBlocks(content, 550);
    expect(printed).toHaveLength(3);
    expect(printed[1]).toMatchObject({ style: { keepNext: true }, inlines: [{ kind: "image", asset: 0 }] });
    expect(printed[2]).toMatchObject({ drawings: [{ content: { asset: 1 }, behind: false }] });
    expect(JSON.stringify(content)).toBe(before);
    anchor.y = 1200;
    const separate = printBlocks(content, 550);
    expect(separate[1]).toMatchObject({ inlines: [{ kind: "image", asset: 0 }] });
    expect(separate[2]).toMatchObject({ styleId: "ee-analysis", drawings: [{ content: { asset: 1 }, behind: false }] });
    anchor.y = -14000;
    base.inlines.push(drawing(2));
    expect(printBlocks(content, 550)).toHaveLength(4);
  });

  it("breaks only between whole empty rows in the gap preceding a hard break", () => {
    expect(blankRowCut(200, 599.9, 600, 3, 60)).toBe(580);
    expect(blankRowCut(200, 560, 600, 3, 60)).toBe(560);
    expect(blankRowCut(200, 559, 600, 3, 60)).toBe(540);
    expect(blankRowCut(200, 600, 600, 3, 60)).toBeUndefined();
    expect(blankRowCut(200, 538, 600, 3, 60)).toBeUndefined();
    expect(blankRowCut(580, 599.9, 600, 3, 60)).toBeUndefined();
  });

  it("reserves the original image and blank rows independently of the foreground layer", () => {
    const base = { ...text("ee-continuation", 8), inlines: [drawing(0)] };
    base.print!.blankLines = 1;
    const explanation = text("ee-analysis", 10);
    explanation.print!.blankLines = 2;
    const anchor = { x: 2, y: -12000, horizontal: 13, align: 2 };
    const front = { ...drawing(1), height: 76 };
    const overlay = { ...paragraph("overlay"), inlines: [front], print: { role: 0, blankLines: 0, anchor } };
    const content = [base, explanation, overlay];
    const printed = () => printBlocks(content, 550, 700) as WordParagraph[];
    for (const height of [76, 112]) {
      front.height = height;
      const [figure, answer] = printed();
      expect(figure.style.before).toBe(21);
      expect(figure.inlines[0]).toMatchObject({ asset: 0, height: 100 });
      expect(answer.style.before).toBe(42);
      expect(answer.drawings![0].height).toBe(height);
      expect(answer.drawings![0].y.offset).toBeCloseTo(-12000 * paperScale);
    }
    explanation.pageBreakBefore = true;
    expect(printed()).toHaveLength(3);
    expect(base.style.keepNext).toBeUndefined();
  });

  it("floats a right-hand illustration alongside its solution without consuming or moving the editable graphic", () => {
    const figure = { ...paragraph("float"), inlines: [drawing(2)], print: {
      role: 0, blankLines: 0, anchor: { x: -15997, y: 6500, horizontal: 10 }
    } };
    const content = [text("ee-question", 8), figure, text("ee-analysis", 10)];
    const before = JSON.stringify(content);
    const result = printBlocks(content, 500, 700);
    expect(result).toMatchObject([
      { styleId: "ee-question", drawings: [{ content: { asset: 2 }, x: { relative: "margin" }, y: { relative: "paragraph" } }] },
      { styleId: "ee-analysis" }
    ]);
    const stem = result[0] as WordParagraph;
    expect(stem.print?.wrap?.side).toBe("right");
    expect(stem.print!.wrap!.x).toBeCloseTo(stem.drawings![0].x.offset);
    expect(printBlocks(content, 500, 160)).toHaveLength(3);
    expect(printBlocks([...content.slice(0, 2), text("ee-answer", 9)], 500, 700)).toHaveLength(2);
    expect(JSON.stringify(content)).toBe(before);
  });

  it("places a subquestion diagram relative to the encoded margin and keeps the next answer gap", () => {
    const anchor = { horizontal: 10, x: -19997, y: 1800 };
    const figure = { ...paragraph("float"), inlines: [drawing(1)], print: { role: 0, blankLines: 0, anchor } };
    const next = text("ee-question", 8);
    next.print = { role: 8, blankLines: 4, blankHeight: 150, answerHeight: 210 };
    const blocks = [text("ee-continuation", 8), figure, next];
    const width = 52000 * paperScale;
    const result = () => printBlocks(blocks, width, 700) as WordParagraph[];
    const [part, following] = result();
    expect(part.drawings![0].x.offset).toBeCloseTo(width - 20000 * paperScale);
    expect(part.drawings![0].y.offset).toBeCloseTo(1800 * 96 / 10160);
    expect(following.style.before).toBe(150);
    anchor.x = -3998;
    expect(result()[0].drawings![0].x.offset).toBeCloseTo(width / 2 - 4000 * paperScale);
    anchor.x = 4001;
    expect(result()[0].drawings![0].x.offset).toBeCloseTo(4000 * 96 / 10160);
    expect(blocks[0]).not.toHaveProperty("drawings");
    next.pageBreakBefore = true;
    expect(result()).toHaveLength(3);
  });

  it("reserves leading only for the first contents row on a new page", () => {
    const row = (pageBreakBefore = false): WordParagraph => ({
      ...text("ee-prose", 0), pageBreakBefore,
      inlines: [{ kind: "text", text: "章节\t12", style: {} }],
      print: { role: 0, blankLines: 0, leading: 8, font: { size: 16 }, metrics: { linePixels: 24 } }
    });
    const first = row(), next = row(), restart = row(true), tight = row(true);
    first.print!.blankHeight = 48;
    tight.print!.metrics!.linePixels = 16;
    const input = [first, next, restart, tight];
    const before = JSON.stringify(input);
    const output = printBlocks(input, 400) as WordParagraph[];
    expect(output.map(b => b.style.before)).toEqual([52, 0, 4, 0]);
    expect(output[2].pageBreakBefore).toBe(true);
    expect(JSON.stringify(input)).toBe(before);
  });

  it("uses the first printed line's leading after a page cut through blank rows", () => {
    const first = text("ee-prose", 0);
    Object.assign(first.print!, { leading: 8, font: { size: 16 }, metrics: { linePixels: 24 } });
    const [paragraph] = printBlocks([first], 400) as WordParagraph[];
    expect(paragraph.style.before).toBe(4);
    first.print!.blankLines = 2;
    first.print!.blankLeading = 6;
    expect((printBlocks([first], 400)[0] as WordParagraph).style.before).toBe(45);
    expect(continuationInset(first)).toBe(4);
    expect(continuationInset({ ...first, pageBreakBefore: true })).toBe(0);
  });

  it("only consumes the leading empty rows needed to keep a short section on its page", () => {
    const first = text("ee-prose", 0), second = text("ee-prose", 0);
    first.print!.blankHeight = 40;
    const style = { marginTop: "44px" };
    const flow = { firstElementChild: { style }, lastElementChild: { getBoundingClientRect: () => ({ bottom: 518.5 }) },
      getBoundingClientRect: () => ({ top: 10 }) } as unknown as HTMLElement;
    fitSectionStart(flow, [first, second], 450);
    expect(style.marginTop).toBe("44px");
    second.pageBreakBefore = true;
    fitSectionStart(flow, [first, second], 500);
    expect(style.marginTop).toBe("44px");
    second.pageBreakBefore = false;
    fitSectionStart(flow, [first, second], 500);
    expect(style.marginTop).toBe("35px");
    expect(first.print?.blankHeight).toBe(40);
  });

  it("keeps the content layout for local frames without a matching page master", () => {
    const box = { color: "#445566", width: 1, dash: 0, rounded: false, withIndent: false };
    const first = { ...text("ee-prose", 0), print: { role: 0, frame: 2, box, blankLines: 0 } };
    const second = { ...first, id: "second", print: { ...first.print } };
    const picture = { ...text("ee-prose", 0), inlines: [drawing(1)] };
    const blocks = [first, second, picture];
    const printed = printBlocks(blocks, 500, 700, { localOnly: true }) as WordParagraph[];
    expect(printed.map(b => b.style)).toEqual(blocks.map(b => b.style));
    expect(printed[0].print?.joinBelow).toBe(true);
    expect(printed[1].print?.joinAbove).toBe(true);
    expect(printed[2].inlines).toEqual(picture.inlines);
    expect(first.print).not.toHaveProperty("joinBelow");
  });

  it("uses the larger of the frame and option clearances on each side", () => {
    const { document } = parseHTML("<html><body></body></html>");
    const box = { color: "#667788", width: 160 * paperScale, dash: 0, vertical: 320 * paperScale,
      rounded: false, withIndent: false, openBottom: true };
    const choices = { columns: 2, gap: 1, right: 0, verticalGap: 400 * paperScale,
      prefix: "", suffix: ".", open: "", close: "", fields: [] };
    const row = { ...text("ee-continuation", 8), optionStarts: [0, 2], print: { role: 8, blankLines: 0, frame: 2, box, choices } };
    const blocks = printBlocks([text("ee-question", 8), row, text("ee-answer", 9)], 500);
    const p = document.createElement("p");
    stylePrintNode(p, blocks[1], "#112233", []);
    expect(parseFloat(p.style.paddingTop)).toBeCloseTo(480 * paperScale);
    expect(parseFloat(p.style.paddingBottom)).toBeCloseTo(400 * paperScale);
  });

  it("positions automatic answer captions from the first line, hanging column or fixed origin", () => {
    const answer = (left: number, indent: number, spacing: number, fixed?: number) => ({
      ...text("ee-answer", 9), marker: "【答案】", print: { blankLines: 0, role: 9, spacing,
        metrics: { left, indent }, caption: { fixed, gap: 2 } }
    });
    const printed = printBlocks([answer(20, 4, 0), answer(14, 56, 2), answer(56, 0, 0, 6)], 500);
    expect(printed).toMatchObject([{ style: { left: 20, indent: 4 } },
      { style: { left: 70, indent: -56 } }, { style: { left: 56, indent: -50 } }]);
  });

  it("reserves each outer frame edge once at paper resolution without moving the paragraph text", () => {
    const { document } = parseHTML("<html><body></body></html>");
    const box = { color: "#667788", width: 300 * paperScale, dash: 5, vertical: 10 * paperScale, rounded: true, withIndent: false };
    const content = [1, 2].map(() => ({ ...text("ee-answer", 9), print: { role: 9, frame: 1, box, blankLines: 0 } }));
    const padding = printBlocks(content, 500).map(block => {
      const p = document.createElement("p");
      p.textContent = "正文";
      stylePrintNode(p, block, "#112233", []);
      expect(p.textContent).toBe("正文");
      return [p.style.paddingTop, p.style.paddingBottom].map(n => parseFloat(n) || 0);
    });
    expect(padding[0][0]).toBeCloseTo(304 * paperScale);
    expect(padding[0][1]).toBe(0);
    expect(padding[1][0]).toBe(0);
    expect(padding[1][1]).toBeCloseTo(304 * paperScale);
  });

  it("continues an outline through a table and closes it before a new page", () => {
    const { document } = parseHTML("<html><body></body></html>");
    const box = { fill: "#ffeecc", color: "#994422", width: 1, dash: 0, rounded: true, horizontal: 5, withIndent: false };
    const frame = { frame: 1, box };
    const line = { ...text("ee-answer", 9), print: { role: 9, blankLines: 0, ...frame } };
    const table: WordTable = { kind: "table", id: "grid", rows: [], widths: [56], headerRows: 0,
      printSpacing: { before: 4, after: 6 }, printFrame: frame };
    const [first, grid, last] = printBlocks([line, table, line], 480);
    expect(first).toMatchObject({ print: { boxLeft: -5, joinBelow: true } });
    expect(last).toMatchObject({ print: { boxRight: -5, joinAbove: true } });
    expect(grid).toMatchObject({ printFrame: { boxLeft: -5, boxRight: -5, joinAbove: true, joinBelow: true } });
    const content = document.createElement("div");
    paintTableFrame(content, grid as WordTable, "#440000", { top: 30, bottom: 90 }, 10, 120, 0);
    const underlay = content.firstElementChild as HTMLElement;
    expect(underlay.style.background).toBe(box.fill);
    expect(underlay.style.top).toBe("16px");
    expect(underlay.style.height).toBe("70px");
    const closed = printBlocks([line, table, { ...line, pageBreakBefore: true }], 480)[1] as WordTable;
    expect(closed.printFrame?.joinBelow).toBeFalsy();
    expect(closed.printSpacing!.after).toBeGreaterThan(6);
    expect(table.printSpacing).toEqual({ before: 4, after: 6 });
    expect(table.printFrame).toEqual({ frame: 1, box });
  });

  it("joins adjacent paragraphs sharing a frame, stopping at an explicit blank", () => {
    const blocks = [1, 2, 3].map(i => ({ ...text("ee-prose", 13), print: { role: 13, frame: 2, blankLines: i === 3 ? 1 : 0 } }));
    expect(printBlocks(blocks, 500)).toMatchObject([
      { print: { joinAbove: false, joinBelow: true } },
      { print: { joinAbove: true, joinBelow: false } },
      { print: { joinAbove: false, joinBelow: false } }
    ]);
  });

  it("keeps space for writing around a right-hand figure and aligns contents page numbers", () => {
    const toc = text("ee-prose", 29);
    toc.inlines = ["小节", "\t", "2"].map(text => ({ kind: "text", text, style: {} }));
    const exercise = text("ee-question", 8), next = text("ee-question", 8);
    next.print!.blankLines = 10;
    const right = { ...paragraph("float"), inlines: [drawing(1)], print: { role: 0, blankLines: 0, anchor: { x: -15997, y: 6500, horizontal: 10 } } };
    const result = printBlocks([toc, exercise, right, next], 500) as WordParagraph[];
    expect(result[0].style.tabStops).toMatchObject([{ align: "right", leader: "dot" }]);
    expect(result[2].style.align).toBe("right");
    const image = result[2].inlines[0];
    expect(image.kind === "image" && image.height! + result[2].style.before! + result[3].style.before!).toBeCloseTo(10 * result[3].style.linePixels!);
  });
});
