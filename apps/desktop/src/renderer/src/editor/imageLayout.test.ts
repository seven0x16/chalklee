import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { closeHistory, history, redo, undo } from "@tiptap/pm/history";
import { DOMParser, DOMSerializer } from "@tiptap/pm/model";
import { parseHTML } from "linkedom";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import { EditorView } from "@tiptap/pm/view";
import { describe, expect, it, vi } from "vitest";
import { createChalkLeeArchive, readChalkLeeArchive, validateChalkLeeSemantics } from "@chalklee/format";
import { ChalkLeeDocumentNode, ChalkLeeImageNode, ChalkLeeInlineImageNode, ChalkLeeParagraphNode } from "./extensions/nodes";
import { ChalkLeeBoxNode } from "./extensions/boxNodes";
import { chalkLeeStructuralExtensions } from "./extensions/questionNodes";
import { chalkLeeAlignAllImagesTransaction, chalkLeeAlignImageTransaction, chalkLeeAutomaticRowOf, chalkLeeDropImageTransaction, chalkLeeImageLayoutTransaction, chalkLeeImagePairs, chalkLeeImageRole, chalkLeeNudgeImageTransaction, chalkLeeMoveImageTransaction, chalkLeePairImagesTransaction, chalkLeeRepairImagePairs, findChalkLeeImage } from "./imageLayout";
import { placeImageAt } from "./imagePlacement";
import { locateChalkLeeImageDrop } from "./imageDrag";
import { CHALKLEE_IMAGE_LAYOUT_EVENT, chalkLeeImagePairPlugin, chalkLeeImageRowRange, observeChalkLeeImageSlot } from "./imagePairs";
import { createEmptyChalkLeeDocument, regenerateChalkLeeNodeIds, sanitizeChalkLeeEditorJson } from "./editing";

const schema = getSchema([StarterKit.configure({ document: false, paragraph: false }), ChalkLeeDocumentNode, ChalkLeeParagraphNode, ChalkLeeImageNode, ChalkLeeInlineImageNode, ChalkLeeBoxNode, ...chalkLeeStructuralExtensions]);
const p = (text = "", id = "p") => schema.nodes.paragraph.create({ id, textAlign: "right" }, text ? schema.text(text) : undefined);
const img = (id = "img") => schema.nodes.image.create({ id, assetId: "asset", widthPt: 120, heightPt: 60, caption: "示意图" });
const q = (id: string) => schema.nodes.question.create({ id }, schema.nodes.questionStem.create({ id: `${id}-stem` }, [p("题干", `${id}-p`), img(`${id}-img`)]));
const stateFor = (...children: Parameters<typeof schema.nodes.doc.create>[1][]) => EditorState.create({ schema, plugins: [history(), chalkLeeImagePairPlugin()], doc: schema.nodes.doc.create(null, children.flat() as never) });
const apply = (state: EditorState, tr: Transaction | null) => { expect(tr).not.toBeNull(); return state.apply(tr!); };

it("follows current pairing slots after suspension, replacement and unmount", () => {
  const { document, window } = parseHTML("<main><div data-image-pair><i data-chalklee-image-slot='one'></i></div><b data-chalklee-image-slot='two'></b></main>");
  const content = document.querySelector("main") as unknown as HTMLElement;
  const pair = content.firstElementChild as HTMLElement;
  let frame: FrameRequestCallback | undefined;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frame = callback; return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => { frame = undefined; });
  const paint = () => { const next = frame; frame = undefined; next?.(0); };
  const announce = () => content.dispatchEvent(new window.Event(CHALKLEE_IMAGE_LAYOUT_EVENT));
  const one = vi.fn(), two = vi.fn();
  const stopOne = observeChalkLeeImageSlot(content, "one", one);
  const stopTwo = observeChalkLeeImageSlot(content, "two", two);
  try {
    paint();
    expect(one).toHaveBeenLastCalledWith(pair.firstElementChild);
    expect(two).toHaveBeenLastCalledWith(content.lastElementChild);
    pair.dataset.suspended = "true";
    announce(); paint();
    expect(one).toHaveBeenLastCalledWith(null);

    delete pair.dataset.suspended;
    pair.innerHTML = "<em data-chalklee-image-slot='one'></em>";
    stopTwo();
    announce(); paint();
    expect(one).toHaveBeenLastCalledWith(pair.firstElementChild);
    expect(two).toHaveBeenCalledTimes(2);
  } finally {
    stopOne();
    stopTwo();
    vi.unstubAllGlobals();
  }
});

describe("image flow and ownership", () => {
  it("preserves mounted pictures and follows their drop boundaries through earlier edits and undo", () => {
    const { window, document } = parseHTML("<html><body><main></main></body></html>");
    vi.stubGlobal("window", window);
    vi.stubGlobal("innerHeight", 0);
    vi.stubGlobal("document", document);
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    Object.defineProperty(document, "getSelection", { value: () => null });
    const stem = schema.nodes.questionStem.create({ id: "stem" }, [p("Body"), img("a"), img("b")]);
    const state = stateFor(p("Title", "title"), schema.nodes.question.create({ id: "q" }, stem));
    let editor: EditorView | undefined;
    try {
      const view = editor = new EditorView(document.querySelector("main"), { state });
      const row = () => view.dom.querySelector<HTMLElement>("[data-automatic-image-row]")!;
      const slot = row().firstElementChild!;
      const check = () => {
        const range = chalkLeeImageRowRange(row())!;
        expect(view.state.doc.slice(range.from, range.to).content.content.map(node => node.attrs.id)).toEqual(["a", "b"]);
        expect(row().firstElementChild).toBe(slot);
        return range.from;
      };
      const start = check();
      view.dispatch(view.state.tr.insertText("new ", 1));
      expect(check()).toBe(start + 4);
      expect(undo(view.state, view.dispatch)).toBe(true);
      expect(check()).toBe(start);
      const previous = row();
      view.dispatch(view.state.tr.setNodeAttribute(start, "widthPt", 85));
      expect((row().firstElementChild as HTMLElement).style.width).toBe("85pt");
      expect(chalkLeeImageRowRange(previous)).toBeUndefined();
      view.dispatch(chalkLeeNudgeImageTransaction(view.state, "a", "right")!);
      expect([...row().children].map(cell => cell.getAttribute("data-chalklee-image-slot"))).toEqual(["b", "a"]);
    } finally {
      editor?.destroy();
      vi.unstubAllGlobals();
    }
  });

  it("embeds into preceding text, moves between characters, splits back preserving text/format/metadata and undo", () => {
    let state = stateFor(p("甲乙丙"), img());
    const original = state.doc;
    state = apply(state, chalkLeeImageLayoutTransaction(state, "img", "inline"));
    expect(state.doc.childCount).toBe(1);
    expect(state.doc.firstChild!.lastChild!.type.name).toBe("imageInline");
    state = state.apply(closeHistory(state.tr));
    state = apply(state, chalkLeeMoveImageTransaction(state, "img", 2));
    expect(state.doc.firstChild!.child(0).text).toBe("甲");
    state = state.apply(closeHistory(state.tr));
    state = apply(state, chalkLeeImageLayoutTransaction(state, "img", "block"));
    expect(state.doc.childCount).toBe(3);
    expect(state.doc.child(0).textContent).toBe("甲");
    expect(state.doc.child(2).textContent).toBe("乙丙");
    expect(state.doc.child(0).attrs.textAlign).toBe("right");
    expect(state.doc.child(2).attrs.textAlign).toBe("right");
    expect(state.doc.child(0).attrs.id).not.toBe(state.doc.child(2).attrs.id);
    expect(state.doc.child(1).attrs.assetId).toBe("asset");
    expect(state.doc.child(1).attrs.caption).toBe("示意图");
    const dispatch = (tr: Transaction) => { state = state.apply(tr); };
    undo(state, dispatch); undo(state, dispatch); undo(state, dispatch);
    expect(state.doc.eq(original)).toBe(true);
    redo(state, dispatch);
    expect(findChalkLeeImage(state.doc, "img")!.node.type.name).toBe("imageInline");
  });

  it("wraps the preceding paragraph within its original question", () => {
    let state = stateFor(q("a"), q("b"));
    state = apply(state, chalkLeeImageLayoutTransaction(state, "b-img", "wrap-right"));
    expect(state.doc.firstChild!.eq(q("a"))).toBe(true);
    expect(state.doc.lastChild!.firstChild!.firstChild!.attrs.id).toBe("b-img");
    expect(findChalkLeeImage(state.doc, "b-img")!.node.attrs.layout).toBe("wrap-right");
  });

  it("creates a paragraph for a lone image and converts back without empty extra paragraphs", () => {
    let state = stateFor(img());
    state = apply(state, chalkLeeImageLayoutTransaction(state, "img", "inline"));
    expect(state.doc.firstChild!.type.name).toBe("paragraph");
    state = apply(state, chalkLeeImageLayoutTransaction(state, "img", "block"));
    expect(state.doc.childCount).toBe(1);
    expect(state.doc.firstChild!.type.name).toBe("image");
  });

  it("pairs adjacent questions without moving assets; detaches an orphan after deletion and preserves undo", () => {
    let state = stateFor(q("a"), q("b"), q("c"));
    state = apply(state, chalkLeePairImagesTransaction(state, "b-img", "a-img"));
    expect(chalkLeeImagePairs(state.doc)).toHaveLength(1);
    expect(state.doc.firstChild!.firstChild!.lastChild!.attrs.id).toBe("a-img");
    const paired = state.doc;
    state = state.apply(closeHistory(state.tr).delete(state.doc.firstChild!.nodeSize, state.doc.firstChild!.nodeSize + state.doc.child(1).nodeSize));
    expect(chalkLeeRepairImagePairs(state)).toBeNull();
    expect(findChalkLeeImage(state.doc, "a-img")!.node.attrs.imagePairId).toBeNull();
    // Repairs are part of the deletion's history event.
    undo(state, tr => { state = state.apply(tr); });
    expect(state.doc.eq(paired)).toBe(true);
  });

  it("rejects nonadjacent, same-question and boxed pairs; clears copied row references", () => {
    let state = stateFor(q("a"), p("隔开"), q("b"));
    expect(chalkLeePairImagesTransaction(state, "a-img", "b-img")).toBeNull();
    expect(chalkLeePairImagesTransaction(state, "a-img", "a-img")).toBeNull();
    state = stateFor(schema.nodes.box.create({ id: "box" }, q("a")), q("b"));
    expect(chalkLeePairImagesTransaction(state, "a-img", "b-img")).toBeNull();
    state = stateFor(q("a"), q("b"));
    state = apply(state, chalkLeePairImagesTransaction(state, "a-img", "b-img"));
    const copy = regenerateChalkLeeNodeIds(state.doc.firstChild!.toJSON());
    expect(copy.content![0].content![1].attrs!.imagePairId).toBeUndefined();
    expect(copy.content![0].content![1].attrs!.assetId).toBe("asset");
  });

  it("re-pairs without leaving multiple rows on a question and repairs nonadjacency", () => {
    let state = stateFor(q("a"), q("b"), q("c"));
    state = apply(state, chalkLeePairImagesTransaction(state, "a-img", "b-img"));
    state = apply(state, chalkLeePairImagesTransaction(state, "b-img", "c-img"));
    expect(findChalkLeeImage(state.doc, "a-img")!.node.attrs.imagePairId).toBeNull();
    expect(chalkLeeImagePairs(state.doc)[0].images.map(i => i.node.attrs.id)).toEqual(["b-img", "c-img"]);
    state = state.apply(state.tr.insert(state.doc.child(0).nodeSize + state.doc.child(1).nodeSize, p("隔开")));
    expect(chalkLeeRepairImagePairs(state)).toBeNull();
    expect(chalkLeeImagePairs(state.doc)).toHaveLength(0);
  });

  it("keeps images reachable by keyboard and refuses moves outside the document", () => {
    let state = stateFor(p("甲"), img(), p("乙", "next"));
    state = apply(state, chalkLeeNudgeImageTransaction(state, "img", "up"));
    expect(state.doc.firstChild!.attrs.id).toBe("img");
    expect(chalkLeeNudgeImageTransaction(state, "img", "up")).toBeNull();
    state = apply(state, chalkLeeNudgeImageTransaction(state, "img", "down"));
    expect(state.doc.child(1).attrs.id).toBe("img");
    expect(chalkLeeMoveImageTransaction(state, "img", -1)).toBeNull();
  });

  it("aligns a picture line with left and right arrows and switches a wrapped picture's side", () => {
    let state = stateFor(p("甲"), img(), p("乙", "next"));
    state = apply(state, chalkLeeNudgeImageTransaction(state, "img", "right"));
    expect(findChalkLeeImage(state.doc, "img")!.node.attrs.textAlign).toBe("right");
    expect(chalkLeeNudgeImageTransaction(state, "img", "right")).toBeNull();
    state = apply(state, chalkLeeNudgeImageTransaction(state, "img", "left"));
    state = apply(state, chalkLeeNudgeImageTransaction(state, "img", "left"));
    expect(findChalkLeeImage(state.doc, "img")!.node.attrs.textAlign).toBe("left");
    state = apply(state, chalkLeeImageLayoutTransaction(state, "img", "wrap-right"));
    state = apply(state, chalkLeeNudgeImageTransaction(state, "img", "left"));
    expect(findChalkLeeImage(state.doc, "img")!.node.attrs.layout).toBe("wrap-left");
    expect(chalkLeeNudgeImageTransaction(state, "img", "left")).toBeNull();
    expect(chalkLeeAlignImageTransaction(state, "img", "center")).toBeNull();
    // Wrapping put it before the text it wraps; moving it down keeps it wrapped beside the next text.
    expect(state.doc.child(0).attrs.id).toBe("img");
    state = apply(state, chalkLeeNudgeImageTransaction(state, "img", "down"));
    expect([state.doc.child(0).attrs.id, state.doc.child(1).attrs.id, state.doc.child(2).attrs.id]).toEqual(["p", "img", "next"]);
    expect(findChalkLeeImage(state.doc, "img")!.node.attrs.layout).toBe("wrap-left");
  });
  it("aligns all pictures in one undoable step, skipping paired and text-embedded pictures", () => {
    const wrap = schema.nodes.image.create({ id: "wrap", assetId: "asset-wrap", layout: "wrap-right", textAlign: "right" });
    const plain = img("plain");
    const textPic = schema.nodes.paragraph.create({ id: "text" }, [schema.text("甲"), schema.nodes.imageInline.create({ ...img("intext").attrs })]);
    const figure = schema.nodes.paragraph.create({ id: "figure", textAlign: "center" }, [schema.nodes.imageInline.create({ ...img("fig").attrs })]);
    const row = schema.nodes.paragraph.create({ id: "row", textAlign: "right" }, [
      schema.nodes.imageInline.create({ ...img("r1").attrs }), schema.nodes.imageInline.create({ ...img("r2").attrs })
    ]);
    let state = stateFor(q("a"), q("b"), wrap, plain, textPic, figure, row);
    state = apply(state, chalkLeePairImagesTransaction(state, "a-img", "b-img"));
    const original = state.doc;
    const embeddedBefore = state.doc.child(4).attrs.textAlign;
    const inlineBefore = findChalkLeeImage(state.doc, "intext")!.node.attrs.textAlign;
    const pairedBefore = findChalkLeeImage(state.doc, "b-img")!.node.attrs.textAlign;
    const batch = chalkLeeAlignAllImagesTransaction(state, "left");
    expect(batch).not.toBeNull();
    state = apply(state, batch);
    expect(findChalkLeeImage(state.doc, "wrap")!.node.attrs).toMatchObject({ layout: "wrap-left", insetPt: null });
    expect(findChalkLeeImage(state.doc, "plain")!.node.attrs).toMatchObject({ textAlign: "left", insetPt: null });
    expect(state.doc.child(4).attrs.textAlign).toBe(embeddedBefore);
    expect([state.doc.child(5).attrs.textAlign, state.doc.child(6).attrs.textAlign]).toEqual(["left", "left"]);
    expect(findChalkLeeImage(state.doc, "intext")!.node.attrs.textAlign).toBe(inlineBefore);
    expect(findChalkLeeImage(state.doc, "a-img")!.node.attrs.imagePairId).not.toBeNull();
    expect(findChalkLeeImage(state.doc, "b-img")!.node.attrs.textAlign).toBe(pairedBefore);
    expect(chalkLeeAlignAllImagesTransaction(state, "left")).toBeNull();
    let undone = state;
    undo(undone, tr => { undone = undone.apply(tr); });
    expect(undone.doc.eq(original)).toBe(true);
  });
});

describe("moving picture lines", () => {
  const picture = (id: string) => schema.nodes.imageInline.create({ id, assetId: `asset-${id}`, widthPt: 120, heightPt: 60, layout: "block" });
  const line = (id: string, ...pictures: string[]) => schema.nodes.paragraph.create({ id, textAlign: "center" }, pictures.map(picture));
  const text = (content: string, id: string) => schema.nodes.paragraph.create({ id }, schema.text(content));
  const ids = (state: EditorState) => { const out: string[] = []; state.doc.forEach(node => out.push(node.attrs.id ?? node.type.name)); return out; };
  const undoAll = (state: EditorState) => { let next = state; while (undo(next, tr => { next = next.apply(tr); })); return next; };

  it("removes stale pair links pasted into a line and locates its picture after undo", () => {
    let state = stateFor(text("甲", "a"), line("fig", "f"));
    const original = findChalkLeeImage(state.doc, "f")!;
    state = state.apply(state.tr.insertText("乙", 1));
    const moved = findChalkLeeImage(state.doc, "f")!;
    expect(moved.pos).toBe(original.pos + 1);
    const pasted = picture("copy");
    state = state.apply(state.tr.insert(moved.pos, pasted.type.create({ ...pasted.attrs, imagePairId: "missing" })));
    expect(findChalkLeeImage(state.doc, "copy")!.node.attrs.imagePairId).toBeNull();
    expect(findChalkLeeImage(state.doc, "f")!.pos).toBe(moved.pos + pasted.nodeSize);
    expect(findChalkLeeImage(undoAll(state).doc, "f")).toEqual(original);
  });

  it("tells figure lines, picture rows and pictures in text apart", () => {
    const state = stateFor(line("fig", "f"), line("row", "r1", "r2"), schema.nodes.paragraph.create({ id: "t" }, [schema.text("甲"), picture("t1")]), img("b"));
    expect(["f", "r1", "t1", "b"].map(id => chalkLeeImageRole(state.doc, findChalkLeeImage(state.doc, id)!.pos))).toEqual(["figure", "row", "text", "block"]);
  });

  it("moves a figure line whole, keeping its alignment, and refuses a move to where it already is", () => {
    let state = stateFor(text("甲", "a"), line("fig", "f"), text("乙", "b"));
    const original = state.doc;
    expect(chalkLeeDropImageTransaction(state, "f", { kind: "line", pos: 3 })).toBeNull();
    expect(chalkLeeDropImageTransaction(state, "f", { kind: "line", pos: 6 })).toBeNull();
    state = apply(state, chalkLeeDropImageTransaction(state, "f", { kind: "line", pos: state.doc.content.size }));
    expect(ids(state)).toEqual(["a", "b", "fig"]);
    expect(state.doc.lastChild!.attrs.textAlign).toBe("center");
    expect(state.selection.from).toBe(findChalkLeeImage(state.doc, "f")!.pos);
    expect(undoAll(state).doc.eq(original)).toBe(true);
  });

  it("wraps a figure line beside text as one step, and leaves a wrapped picture where it is", () => {
    let state = stateFor(text("甲", "a"), line("fig", "f"), text("乙", "b"));
    const original = state.doc;
    state = apply(state, chalkLeeDropImageTransaction(state, "f", { kind: "wrap", pos: 6, side: "right" }));
    expect(ids(state)).toEqual(["a", "f", "b"]);
    const wrapped = findChalkLeeImage(state.doc, "f")!;
    expect(wrapped.node.type.name).toBe("image");
    expect(wrapped.node.attrs).toMatchObject({ layout: "wrap-right", assetId: "asset-f", widthPt: 120 });
    expect(chalkLeeDropImageTransaction(state, "f", { kind: "wrap", pos: wrapped.pos + 1, side: "right" })).toBeNull();
    // Dropped on a line of its own it stops wrapping.
    state = apply(state, chalkLeeDropImageTransaction(state, "f", { kind: "line", pos: state.doc.content.size }));
    expect(findChalkLeeImage(state.doc, "f")!.node.attrs.layout).toBe("block");
    expect(undoAll(state).doc.eq(original)).toBe(true);
  });

  it("reorders a picture row, takes a picture out of it and lets another picture join it", () => {
    let state = stateFor(line("row", "r1", "r2"), text("乙", "b"), img("blk"));
    state = apply(state, chalkLeeNudgeImageTransaction(state, "r1", "right"));
    expect(state.doc.firstChild!.content.content.map(node => node.attrs.id)).toEqual(["r2", "r1"]);
    expect(chalkLeeNudgeImageTransaction(state, "r1", "right")).toBeNull();
    state = apply(state, chalkLeeNudgeImageTransaction(state, "r1", "down"));
    expect(state.doc.firstChild!.childCount).toBe(1);
    expect(state.doc.child(1).attrs).toMatchObject({ textAlign: "center" });
    expect(state.doc.child(1).attrs.id).not.toBe("row");
    expect(state.doc.child(1).firstChild!.attrs.id).toBe("r1");
    state = apply(state, chalkLeeDropImageTransaction(state, "blk", { kind: "inline", pos: 1 }));
    expect(state.doc.firstChild!.content.content.map(node => [node.type.name, node.attrs.id])).toEqual([["imageInline", "blk"], ["imageInline", "r2"]]);
  });

  it("starts a picture row from two pictures on their own lines, keeping their look and alignment", () => {
    const standalone = (id: string) => schema.nodes.image.create({ id, assetId: `asset-${id}`, widthPt: 120, heightPt: 60, layout: "block", textAlign: "left", spaceBeforePt: 2 });
    let state = stateFor(text("甲", "a"), standalone("x"), standalone("y"), line("fig", "f"), text("乙", "b"));
    const original = state.doc;
    state = apply(state, chalkLeeDropImageTransaction(state, "y", { kind: "beside", with: "x", after: true }));
    expect(ids(state)[0]).toBe("a");
    expect(state.doc.child(1).attrs.textAlign).toBe("left");
    expect(state.doc.child(1).content.content.map(node => [node.type.name, node.attrs.id, node.attrs.assetId, node.attrs.widthPt])).toEqual([["imageInline", "x", "asset-x", 120], ["imageInline", "y", "asset-y", 120]]);
    expect(chalkLeeImageRole(state.doc, findChalkLeeImage(state.doc, "y")!.pos)).toBe("row");
    expect(state.selection.from).toBe(findChalkLeeImage(state.doc, "y")!.pos);
    expect(undoAll(state).doc.eq(original)).toBe(true);
    // A figure line goes in before; a wrapped picture is not a line of its own.
    state = stateFor(standalone("x"), line("fig", "f"), schema.nodes.image.create({ id: "w", assetId: "asset-w", layout: "wrap-right" }), text("乙", "b"));
    state = apply(state, chalkLeeDropImageTransaction(state, "f", { kind: "beside", with: "x", after: false }));
    expect(state.doc.firstChild!.content.content.map(node => node.attrs.id)).toEqual(["f", "x"]);
    expect(ids(state).includes("fig")).toBe(false);
    expect(chalkLeeDropImageTransaction(state, "x", { kind: "beside", with: "w", after: true })).toBeNull();
  });

  it("moves a picture within its automatic row with left and right, and out of it with up and down", () => {
    const stem = (state: EditorState) => { const out: string[] = []; state.doc.firstChild!.firstChild!.forEach(node => out.push(node.attrs.id)); return out; };
    let state = stateFor(schema.nodes.question.create({ id: "q" }, schema.nodes.questionStem.create({ id: "s" }, [text("题干", "t"), img("a"), img("b"), text("后文", "z")])));
    expect(chalkLeeAutomaticRowOf(state.doc, "a")?.images.map(image => image.node.attrs.id)).toEqual(["a", "b"]);
    state = apply(state, chalkLeeNudgeImageTransaction(state, "a", "right"));
    expect(stem(state)).toEqual(["t", "b", "a", "z"]);
    expect(chalkLeeNudgeImageTransaction(state, "a", "right")).toBeNull();
    // Its alignment is the row's: left and right never take it out of the row.
    expect(findChalkLeeImage(state.doc, "a")!.node.attrs.textAlign ?? "center").toBe("center");
    state = apply(state, chalkLeeNudgeImageTransaction(state, "a", "up"));
    expect(stem(state)).toEqual(["a", "t", "b", "z"]);
    expect(chalkLeeAutomaticRowOf(state.doc, "a")).toBeNull();
  });

  it("keeps a paragraph in a stem that loses its only figure", () => {
    const question = schema.nodes.question.create({ id: "q" }, schema.nodes.questionStem.create({ id: "q-stem" }, line("fig", "f")));
    let state = stateFor(question, text("正文", "b"));
    state = apply(state, chalkLeeDropImageTransaction(state, "f", { kind: "line", pos: state.doc.content.size }));
    const stem = state.doc.firstChild!.firstChild!;
    expect(stem.childCount).toBe(1);
    expect(stem.firstChild!.type.name).toBe("paragraph");
    expect(stem.firstChild!.childCount).toBe(0);
    expect(ids(state)).toEqual(["q", "b", "fig"]);
  });

  it("pairs converted figure lines of adjacent questions, keeping each picture in its own question", () => {
    const question = (id: string) => schema.nodes.question.create({ id }, schema.nodes.questionStem.create({ id: `${id}-stem` }, [p("题干", `${id}-p`), line(`${id}-line`, `${id}-f`)]));
    let state = stateFor(question("a"), question("b"));
    state = apply(state, chalkLeePairImagesTransaction(state, "b-f", "a-f"));
    const pairs = chalkLeeImagePairs(state.doc);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].images.map(image => [image.node.type.name, image.question.attrs.id])).toEqual([["image", "a"], ["image", "b"]]);
    expect(state.doc.child(0).firstChild!.childCount).toBe(2);
    expect(state.doc.child(1).firstChild!.lastChild!.attrs.assetId).toBe("asset-b-f");
  });

  it("aligns a figure line through its paragraph and embeds it into neighbouring text", () => {
    let state = stateFor(text("甲乙", "a"), line("fig", "f"), text("丙", "b"));
    state = apply(state, chalkLeeAlignImageTransaction(state, "f", "right"));
    expect(state.doc.child(1).attrs.textAlign).toBe("right");
    expect(chalkLeeAlignImageTransaction(state, "f", "right")).toBeNull();
    state = apply(state, chalkLeeImageLayoutTransaction(state, "f", "inline"));
    expect(ids(state)).toEqual(["a", "b"]);
    expect(state.doc.firstChild!.lastChild!.attrs.id).toBe("f");
    expect(chalkLeeAlignImageTransaction(state, "f", "center")).toBeNull();
    const alone = stateFor(line("fig", "f"));
    expect(chalkLeeImageLayoutTransaction(alone, "f", "inline")).toBeNull();
  });
});

describe("free image placement", () => {
  const placement = { layout: "wrap-right", textAlign: "right", insetPt: 21.5, offsetYPt: 9.25 } as const;

  it.each(["block", "wrap-right"])("moves a %s image past text while the pointer is still over the original image", layout => {
    const down = layout === "block";
    const picture = schema.nodes.image.create({ ...img().attrs, layout, textAlign: "right" });
    const stem = schema.nodes.questionStem.create({ id: "stem" }, [p("甲", "a"), p("乙", "b"), picture, p("丙", "c"), p("丁", "d")]);
    const state = stateFor(schema.nodes.question.create({ id: "one" }, stem), q("two"));
    const { document } = parseHTML('<main><p></p><p></p><div><figure data-chalklee-image data-node-id="img"><img></figure></div><p></p><p></p></main>');
    const dom = document.querySelector("main")!, image = dom.querySelector("img")!;
    const box = (top: number, height: number, left = 0) => ({ left, right: 600, top, bottom: top + height, width: 600 - left, height }) as DOMRect;
    document.elementFromPoint = () => image;
    dom.getBoundingClientRect = () => box(0, 600);
    image.getBoundingClientRect = () => box(140, 100, 480);
    const blocks = new Map<number, Element>();
    let top = 100;
    stem.forEach((node, offset, index) => {
      const element = dom.children[index];
      const rect = box(top, node === picture ? (down ? 100 : 0) : 20);
      element.getBoundingClientRect = () => rect;
      Object.defineProperty(element, "getClientRects", { value: () => [rect] });
      blocks.set(2 + offset, element);
      top = rect.bottom;
    });
    const pos = findChalkLeeImage(state.doc, "img")!.pos;
    const view = { dom, nodeDOM: (at: number) => blocks.get(at), posAtCoords: () => ({ pos, inside: pos }) } as unknown as EditorView;
    const preview = locateChalkLeeImageDrop(view, state, "img", 540, down ? 198 : 177, { width: 120, height: 100, grabY: down ? .25 : .7 });
    expect(preview?.hint.box.top).toBe(down ? 180 : 100);
    const changed = apply(state, chalkLeeDropImageTransaction(state, "img", preview!.drop));
    const children = changed.doc.firstChild!.firstChild!.content.content;
    expect(children.map(child => child.attrs.id)).toEqual(down ? ["a", "b", "c", "d", "img"] : ["img", "a", "b", "c", "d"]);
    expect(findChalkLeeImage(changed.doc, "img")!.node.attrs).toMatchObject({ layout, offsetYPt: null, assetId: "asset" });
    expect(changed.doc.lastChild).toBe(state.doc.lastChild);
    undo(changed, tr => expect(changed.apply(tr).doc.eq(state.doc)).toBe(true));
  });

  it("keeps the grab point at any zoom and snaps only near an alignment", () => {
    const column = { left: 100, right: 900 };
    const size = { width: 200, height: 100, grabX: .25, grabY: .8 };
    const move = (x: number, y: number, wrap = true) => placeImageAt(x, y, size, column, 100, wrap, 1.5, 980, []);
    expect(move(670, 223)).toEqual({
      placement: { layout: "wrap-right", textAlign: "right", insetPt: 40, offsetYPt: 21.5 },
      box: { left: 620, top: 143, width: 200, height: 100 }
    });
    expect(move(152, 182).placement).toMatchObject({ layout: "wrap-left", insetPt: 0, offsetYPt: 0 });
    expect(move(448, 201, false).placement).toMatchObject({ textAlign: "center", insetPt: 0 });
    expect(move(436, 201, false).placement).toMatchObject({ textAlign: "left", insetPt: 143 });
    expect(move(850, 85).box).toMatchObject({ left: 700, top: 100 });
    const other = { left: 226, right: 346, width: 120, top: 148, bottom: 208 } as DOMRect;
    expect(placeImageAt(279, 226, size, column, 100, true, 1.5, 980, [other]).box).toMatchObject({ left: 226, top: 148 });
  });

  it("repositions a lone picture without adding paragraphs and moves it between questions in one undo step", () => {
    const only = schema.nodes.question.create({ id: "a" }, schema.nodes.questionStem.create({ id: "a-stem" }, img()));
    let state = stateFor(only, q("b"));
    const original = state.doc;
    state = apply(state, chalkLeeDropImageTransaction(state, "img", { kind: "place", pos: 2, placement: { ...placement, layout: "block" } }));
    const moved = state.doc;
    expect(moved.firstChild!.firstChild!.childCount).toBe(1);
    expect(moved.nodeAt(2)!.attrs).toMatchObject({ offsetYPt: 9.25, insetPt: 21.5, assetId: "asset" });
    state = apply(state, chalkLeeDropImageTransaction(state, "img", { kind: "place", pos: only.nodeSize + 2, placement }));
    expect(state.doc.firstChild!.firstChild!.firstChild!.type.name).toBe("paragraph");
    expect(state.doc.lastChild!.firstChild!.firstChild!.attrs).toMatchObject({ ...placement, id: "img", caption: "示意图" });
    const dispatch = (tr: Transaction) => { state = state.apply(tr); };
    undo(state, dispatch);
    expect(state.doc.eq(moved)).toBe(true);
    undo(state, dispatch);
    expect(state.doc.eq(original)).toBe(true);
    redo(state, dispatch);
    expect(state.doc.eq(moved)).toBe(true);
  });

  it("keeps the figure's spacing and clears offsets when embedded or paired", () => {
    const figure = schema.nodes.paragraph.create({ id: "fig", spaceAfterPt: 16 }, schema.nodes.imageInline.create(img().attrs));
    const initial = stateFor(schema.nodes.question.create({ id: "a" }, schema.nodes.questionStem.create({ id: "s" }, [p("字"), figure])), q("b"));
    const state = apply(initial, chalkLeeDropImageTransaction(initial, "img", { kind: "place", pos: 2, placement }));
    expect(state.doc.nodeAt(2)!.attrs).toMatchObject({ ...placement, spaceAfterPt: 16, caption: "示意图" });
    const aligned = apply(state, chalkLeeAlignImageTransaction(state, "img", "right"));
    expect(aligned.doc.nodeAt(2)!.attrs).toMatchObject({ insetPt: null, offsetYPt: 9.25 });
    for (const tr of [chalkLeeImageLayoutTransaction(state, "img", "inline"), chalkLeePairImagesTransaction(state, "img", "b-img")]) {
      expect(findChalkLeeImage(apply(state, tr).doc, "img")!.node.attrs).toMatchObject({ insetPt: null, offsetYPt: null, assetId: "asset" });
    }
  });

  it("round-trips positioned pictures through the clipboard and an archive", async () => {
    const initial = stateFor(img(), p("图旁文字"));
    const state = apply(initial, chalkLeeDropImageTransaction(initial, "img", { kind: "place", pos: 0, placement }));
    const { document } = parseHTML("<html><body></body></html>");
    const fragment = DOMSerializer.fromSchema(schema).serializeFragment(state.doc.content, { document: document as never });
    document.body.appendChild(fragment as never);
    const pasted = DOMParser.fromSchema(schema).parse(document.body as never);
    expect(pasted.firstChild!.attrs).toMatchObject(placement);
    const file = createEmptyChalkLeeDocument("题图");
    file.content = sanitizeChalkLeeEditorJson(state.doc.toJSON()) as typeof file.content;
    const reopened = await readChalkLeeArchive(await createChalkLeeArchive(file, [{ id: "asset", path: "assets/asset.png", mediaType: "image/png", data: new Uint8Array([1, 2, 3]) }]));
    expect(schema.nodeFromJSON(reopened.document.content).eq(state.doc)).toBe(true);
    expect(reopened.assets.asset).toEqual(new Uint8Array([1, 2, 3]));
  });
});

describe("image persistence", () => {
  it.each(["image", "imageInline"])("preserves %s clipboard metadata without copying row membership", type => {
    const { document } = parseHTML("<html><body></body></html>");
    const node = schema.nodes[type].create({ ...img().attrs, src: "data:image/png;base64,AAAA", imagePairId: "pair-source" });
    const parent = type === "imageInline" ? schema.nodes.paragraph.create(null, node) : node;
    const dom = DOMSerializer.fromSchema(schema).serializeNode(parent, { document: document as never });
    document.body.appendChild(dom as never);
    const parsed = DOMParser.fromSchema(schema).parse(document.body as never);
    const image = findChalkLeeImage(parsed, "img")!.node;
    expect(image.attrs.assetId).toBe("asset");
    expect(image.attrs.widthPt).toBe(120);
    expect(image.attrs.caption).toBe("示意图");
    expect(image.attrs.src).toBe("data:image/png;base64,AAAA");
    expect(image.attrs.layout).toBe(type === "image" ? null : "block");
    expect(image.attrs.imagePairId).toBeNull();
    expect(image.type.name).toBe(type);
  });

  it("round-trips inline, wrap and paired attributes; semantic validation checks inline assets/ids", async () => {
    let state = stateFor(q("a"), q("b"), p("正文", "body"), img("inline"), img("wrap"));
    state = apply(state, chalkLeePairImagesTransaction(state, "a-img", "b-img"));
    state = apply(state, chalkLeeImageLayoutTransaction(state, "inline", "inline"));
    state = apply(state, chalkLeeImageLayoutTransaction(state, "wrap", "wrap-left"));
    const document = createEmptyChalkLeeDocument("图片排版");
    document.content = sanitizeChalkLeeEditorJson(state.doc.toJSON()) as typeof document.content;
    const reopened = await readChalkLeeArchive(await createChalkLeeArchive(document));
    const doc = schema.nodeFromJSON(reopened.document.content);
    expect(doc.eq(state.doc)).toBe(true);
    expect(validateChalkLeeSemantics(reopened.document)).toEqual([]);
    expect(validateChalkLeeSemantics(reopened.document, reopened.manifest).some(i => i.code === "missing-asset" && i.path.includes("content"))).toBe(true);
  });
});
