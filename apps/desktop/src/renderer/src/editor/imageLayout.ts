import { blockContentKinds, PICTURE } from "./blockContent";
import { chalkLeeQuestionNames } from "./questionNames";
import { closeHistory } from "@tiptap/pm/history";
import { Fragment, Slice, type Node as PMNode } from "@tiptap/pm/model";
import { NodeSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { dropPoint } from "@tiptap/pm/transform";
import type { ImagePlacement } from "./imagePlacement";
import { chalkLeeAutomaticImageRows } from "./imageRows";

const resetPosition = { insetPt: null, offsetYPt: null };

export type ChalkLeeImageLayout = "auto" | "block" | "inline" | "wrap-left" | "wrap-right";
export const isChalkLeeImage = (node: PMNode | null | undefined): node is PMNode => Boolean(node && ["image", "imageInline"].includes(node.type.name));
// Pointer moves repeatedly resolve the same picture against the same immutable
// document. A transaction or undo automatically selects the right positions.
const lastImage = new WeakMap<PMNode, { node: PMNode; pos: number }>();
export function findChalkLeeImage(doc: PMNode, id: string) {
  const cached = lastImage.get(doc);
  if (cached && cached.node.attrs.id === id) return cached;
  let result: { node: PMNode; pos: number } | null = null;
  doc.descendants((node, pos) => {
    if (!(blockContentKinds(node) & PICTURE)) return false;
    if (isChalkLeeImage(node) && node.attrs.id === id) result = { node, pos };
  });
  if (result) lastImage.set(doc, result);
  return result as { node: PMNode; pos: number } | null;
}
function selectImage(tr: Transaction, id: string, knownPosition?: number) {
  const image = knownPosition == null ? findChalkLeeImage(tr.doc, id) : { pos: knownPosition };
  return image ? tr.setSelection(NodeSelection.create(tr.doc, image.pos)).scrollIntoView() : tr;
}

/** Convert at the existing anchor. Splitting preserves paragraph formatting and all image metadata. */
export function chalkLeeImageLayoutTransaction(state: EditorState, id: string, layout: ChalkLeeImageLayout) {
  const found = findChalkLeeImage(state.doc, id);
  if (!found || (layout === "inline" && !state.schema.nodes.imageInline)) return null;
  const { node, pos } = found;
  if (layout === "inline" && chalkLeeImageRole(state.doc, pos) === "figure") return embedFigureTransaction(state, id);
  const attrs = { ...node.attrs, ...resetPosition, imagePairId: null, layout: layout === "auto" ? null : layout === "inline" ? "block" : layout };
  const tr = closeHistory(state.tr);
  const $pos = state.doc.resolve(pos);
  if (layout === "inline" && node.type.name === "image") {
    const image = state.schema.nodes.imageInline.create(attrs);
    const before = $pos.nodeBefore, after = state.doc.resolve(pos + node.nodeSize).nodeAfter;
    if (before?.isTextblock && before.canReplaceWith(before.childCount, before.childCount, image.type)) {
      tr.delete(pos, pos + node.nodeSize).insert(pos - 1, image);
    } else if (after?.isTextblock && after.canReplaceWith(0, 0, image.type)) {
      tr.delete(pos, pos + node.nodeSize).insert(pos + 1, image);
    } else {
      tr.replaceWith(pos, pos + node.nodeSize, state.schema.nodes.paragraph.create({ id: `node_${crypto.randomUUID()}` }, image));
    }
  } else if (layout !== "inline" && node.isInline) {
    const paragraph = $pos.parent;
    const left = paragraph.content.cut(0, $pos.parentOffset);
    const right = paragraph.content.cut($pos.parentOffset + node.nodeSize);
    const blocks: PMNode[] = [];
    if (left.size) blocks.push(paragraph.copy(left));
    blocks.push(state.schema.nodes.image.create(attrs));
    if (right.size) blocks.push(paragraph.type.create({ ...paragraph.attrs, id: left.size ? `node_${crypto.randomUUID()}` : paragraph.attrs.id }, right, paragraph.marks));
    const start = $pos.before();
    const parent = $pos.node($pos.depth - 1);
    const index = $pos.index($pos.depth - 1);
    if (!parent.canReplace(index, index + 1, Fragment.from(blocks))) return null;
    tr.replaceWith(start, $pos.after(), blocks);
  } else {
    if (node.attrs.layout === attrs.layout && !node.attrs.imagePairId) return null;
    tr.setNodeMarkup(pos, undefined, attrs, node.marks);
  }
  // A floating image must precede the text it wraps. Keep the anchor in the same region.
  if (layout.startsWith("wrap-")) {
    const current = findChalkLeeImage(tr.doc, id)!;
    const $current = tr.doc.resolve(current.pos);
    const previous = $current.nodeBefore;
    if (previous?.isTextblock) {
      tr.delete(current.pos, current.pos + current.node.nodeSize).insert(current.pos - previous.nodeSize, current.node);
    }
  }
  return selectImage(tr, id);
}

export function chalkLeeMoveImageTransaction(state: EditorState, id: string, destination: number) {
  const found = findChalkLeeImage(state.doc, id);
  if (!found || destination < 0 || destination > state.doc.content.size) return null;
  if (destination >= found.pos && destination <= found.pos + found.node.nodeSize) return null;
  const image = found.node.type.create({ ...found.node.attrs, imagePairId: null }, null, found.node.marks);
  const tr = closeHistory(state.tr).delete(found.pos, found.pos + found.node.nodeSize);
  const mapped = tr.mapping.map(destination);
  const target = dropPoint(tr.doc, mapped, new Slice(Fragment.from(image), 0, 0));
  if (target == null) return null;
  // Inline drops never silently create a new paragraph or leave the intended text line.
  if (image.isInline && !tr.doc.resolve(target).parent.inlineContent) return null;
  tr.insert(target, image);
  if (tr.doc.eq(state.doc)) return null;
  return selectImage(tr, id);
}

export type ChalkLeePairImage = { node: PMNode; pos: number; question: PMNode; questionPos: number; index: number; label: string };
/** `rowAt` is where the shared row is drawn: after the second question's stem and options, before its answer and
 * analysis, so the solutions shown under it can continue on the next page while the pictures stay with the prompts. */
export type ChalkLeeImagePair = { id: string; images: [ChalkLeePairImage, ChalkLeePairImage]; from: number; to: number; rowAt: number };

const candidateCache = new WeakMap<PMNode, ChalkLeePairImage[]>();

/** Only direct stem images of adjacent, unframed top-level questions are eligible: block
 * pictures, and figure lines (a stem paragraph holding one picture), which pairing makes block. */
export function chalkLeePairCandidates(doc: PMNode): ChalkLeePairImage[] {
  const cached = candidateCache.get(doc);
  if (cached) return cached;
  const images: ChalkLeePairImage[] = [];
  // Named by the numbers the paper prints; questions in a box are numbered with the paper but their pictures are not paired.
  const names = chalkLeeQuestionNames(doc);
  doc.forEach((question, questionPos, index) => {
    if (question.type.name !== "question") return;
    if (question.attrs.sourceBlankId) return;
    const stem = question.firstChild;
    if (stem?.type.name !== "questionStem") return;
    const label = question.attrs.number?.mode === "none" ? "" : names.get(String(question.attrs.id)) ?? "";
    stem.forEach((node, offset) => {
      if (node.type.name === "image") images.push({ node, pos: questionPos + 2 + offset, question, questionPos, index, label });
      else if (chalkLeePictureParagraph(node)) {
        const pictures: ChalkLeePairImage[] = [];
        node.forEach((child, inner) => {
          if (child.type.name === "imageInline") pictures.push({ node: child, pos: questionPos + 3 + offset + inner, question, questionPos, index, label });
        });
        if (pictures.length === 1) images.push(pictures[0]);
      }
    });
  });
  candidateCache.set(doc, images);
  return images;
}

export function chalkLeeImagePairs(doc: PMNode): ChalkLeeImagePair[] {
  const groups = new Map<string, ChalkLeePairImage[]>();
  for (const image of chalkLeePairCandidates(doc)) {
    const id = image.node.attrs.imagePairId;
    if (image.node.type.name !== "image") continue;
    if (typeof id !== "string" || !id) continue;
    groups.set(id, [...(groups.get(id) ?? []), image]);
  }
  const claimed = new Set<number>();
  const pairs: ChalkLeeImagePair[] = [];
  for (const [id, images] of groups) {
    if (images.length !== 2 || images[1].index !== images[0].index + 1 || images.some(i => claimed.has(i.index))) continue;
    images.forEach(i => claimed.add(i.index));
    const second = images[1], to = second.questionPos + second.question.nodeSize;
    let rowAt = to;
    second.question.forEach((child, offset) => {
      if (rowAt === to && (child.type.name === "questionAnswer" || child.type.name === "questionAnalysis")) rowAt = second.questionPos + 1 + offset;
    });
    pairs.push({ id, images: images as [ChalkLeePairImage, ChalkLeePairImage], from: images[0].questionPos, to, rowAt });
  }
  return pairs;
}

export function chalkLeePairImagesTransaction(state: EditorState, firstId: string, secondId: string) {
  const candidates = chalkLeePairCandidates(state.doc);
  const first = candidates.find(i => i.node.attrs.id === firstId), second = candidates.find(i => i.node.attrs.id === secondId);
  if (!first || !second || Math.abs(first.index - second.index) !== 1) return null;
  const id = `pair_${crypto.randomUUID()}`;
  const tr = closeHistory(state.tr);
  // One row per question. Re-pairing cleanly detaches the previous companion.
  const previous = new Set(candidates.filter(i => i.index === first.index || i.index === second.index).map(i => i.node.attrs.imagePairId).filter(Boolean));
  state.doc.descendants((node, pos) => {
    if (isChalkLeeImage(node) && previous.has(node.attrs.imagePairId)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, imagePairId: null });
  });
  // Later one first, so a figure line turned into a block picture does not shift the other.
  for (const item of [first, second].sort((a, b) => b.pos - a.pos)) {
    const attrs = { ...item.node.attrs, ...resetPosition, layout: "block", imagePairId: id };
    if (item.node.isInline) {
      const $pos = tr.doc.resolve(item.pos);
      tr.replaceWith($pos.before(), $pos.after(), state.schema.nodes.image.create(attrs));
    } else tr.setNodeMarkup(item.pos, undefined, attrs, item.node.marks);
  }
  return selectImage(tr, firstId);
}

export function chalkLeeRepairImagePairs(state: EditorState) {
  const valid = new Set(chalkLeeImagePairs(state.doc).flatMap(pair => pair.images.map(image => image.node.attrs.id)));
  const tr = state.tr;
  state.doc.descendants((node, pos) => {
    if (isChalkLeeImage(node) && node.attrs.imagePairId && !valid.has(node.attrs.id)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, imagePairId: null });
  });
  return tr.docChanged ? tr : null;
}

export type ChalkLeeImageAlign = "left" | "center" | "right";
/** How a picture sits in the flow. A paragraph holding only pictures is a picture line,
 * as conversion writes figures: one picture is a figure on its own line, several a row. */
export type ChalkLeeImageRole = "block" | "figure" | "row" | "text";
export type ChalkLeeImageDrop =
  | { kind: "place"; pos: number; placement: ImagePlacement }
  | { kind: "line"; pos: number }
  | { kind: "wrap"; pos: number; side: "left" | "right" }
  | { kind: "inline"; pos: number }
  | { kind: "beside"; with: string; after: boolean }
  | { kind: "pair"; with: string };

const newNodeId = () => `node_${crypto.randomUUID()}`;

export function chalkLeePictureParagraph(node: PMNode | null | undefined) {
  if (!node?.isTextblock) return false;
  let pictures = 0, other = false;
  node.forEach(child => {
    if (child.type.name === "imageInline") pictures++;
    else if (!(child.type.name === "hardBreak" || (child.isText && !child.text!.trim()))) other = true;
  });
  return pictures > 0 && !other;
}

export function chalkLeeImageRole(doc: PMNode, pos: number): ChalkLeeImageRole {
  if (!doc.nodeAt(pos)?.isInline) return "block";
  const paragraph = doc.resolve(pos).parent;
  if (!chalkLeePictureParagraph(paragraph)) return "text";
  let pictures = 0;
  paragraph.forEach(child => { if (child.type.name === "imageInline") pictures++; });
  return pictures === 1 ? "figure" : "row";
}

/** Where the picture sits across its line; null when it moves with the text. */
export function chalkLeeImageAlignment(doc: PMNode, pos: number): ChalkLeeImageAlign | null {
  const node = doc.nodeAt(pos);
  if (!node) return null;
  const role = chalkLeeImageRole(doc, pos);
  if (role === "text") return null;
  if (role === "block") {
    if (node.attrs.layout === "wrap-left") return "left";
    if (node.attrs.layout === "wrap-right") return "right";
    return node.attrs.textAlign === "left" || node.attrs.textAlign === "right" ? node.attrs.textAlign : "center";
  }
  const align = doc.resolve(pos).parent.attrs.textAlign;
  return align === "center" || align === "right" ? align : "left";
}

/** A picture line keeps its paragraph and aligns with it; a wrapped picture changes side. */
export function chalkLeeAlignImageTransaction(state: EditorState, id: string, align: ChalkLeeImageAlign) {
  const found = findChalkLeeImage(state.doc, id);
  if (!found || found.node.attrs.imagePairId || (!found.node.attrs.insetPt && chalkLeeImageAlignment(state.doc, found.pos) === align)) return null;
  const { node, pos } = found;
  const role = chalkLeeImageRole(state.doc, pos);
  if (role === "text") return null;
  const tr = closeHistory(state.tr);
  if (role === "block") {
    const wrapped = String(node.attrs.layout ?? "").startsWith("wrap-");
    if (wrapped && align === "center") return null;
    tr.setNodeMarkup(pos, undefined, wrapped ? { ...node.attrs, insetPt: null, layout: `wrap-${align}` } : { ...node.attrs, insetPt: null, textAlign: align }, node.marks);
  } else {
    const $pos = state.doc.resolve(pos);
    tr.setNodeMarkup($pos.before(), undefined, { ...$pos.parent.attrs, textAlign: align }, $pos.parent.marks);
  }
  return selectImage(tr, id);
}

/** Aligns every picture in the document at once, as one undoable change. */
export function chalkLeeAlignAllImagesTransaction(state: EditorState, align: ChalkLeeImageAlign) {
  const tr = closeHistory(state.tr);
  const paragraphs = new Set<number>();
  let changed = false;
  state.doc.descendants((node, pos) => {
    if (!isChalkLeeImage(node) || node.attrs.imagePairId) return;
    const role = chalkLeeImageRole(state.doc, pos);
    if (role === "text") return;
    if (!node.attrs.insetPt && chalkLeeImageAlignment(state.doc, pos) === align) return;
    if (role === "block") {
      const wrapped = String(node.attrs.layout ?? "").startsWith("wrap-");
      if (wrapped && align === "center") return;
      tr.setNodeMarkup(pos, undefined, wrapped
        ? { ...node.attrs, insetPt: null, layout: `wrap-${align}` }
        : { ...node.attrs, insetPt: null, textAlign: align }, node.marks);
      changed = true;
      return;
    }
    const paragraphPos = state.doc.resolve(pos).before();
    if (paragraphs.has(paragraphPos)) return;
    paragraphs.add(paragraphPos);
    const paragraph = state.doc.resolve(pos).parent;
    tr.setNodeMarkup(paragraphPos, undefined, { ...paragraph.attrs, textAlign: align }, paragraph.marks);
    changed = true;
  });
  return changed ? tr : null;
}

function removeFromFlow(tr: Transaction, from: number, node: PMNode) {
  const $from = tr.doc.resolve(from);
  // A region that must hold a block keeps an empty paragraph to type in.
  if ($from.parent.canReplace($from.index(), $from.index() + 1)) tr.delete(from, from + node.nodeSize);
  else tr.replaceWith(from, from + node.nodeSize, tr.doc.type.schema.nodes.paragraph.create({ id: newNodeId() }));
}

/** One undoable move. `place` keeps a position relative to a block in the flow.
 * `line` puts the picture on its own line at a block boundary; `wrap`
 * floats it beside the text block that starts at `pos`; `inline` places it in text or a
 * picture row. Positions refer to `state.doc`. A figure line moves with its paragraph. */
export function chalkLeeDropImageTransaction(state: EditorState, id: string, drop: ChalkLeeImageDrop) {
  if (drop.kind === "pair") return chalkLeePairImagesTransaction(state, id, drop.with);
  if (drop.kind === "beside") return besideBlockImageTransaction(state, id, drop.with, drop.after);
  const found = findChalkLeeImage(state.doc, id);
  if (!found || drop.pos < 0 || drop.pos > state.doc.content.size) return null;
  const { node, pos } = found;
  const { schema } = state;
  const role = chalkLeeImageRole(state.doc, pos);
  const $pos = state.doc.resolve(pos);
  const attrs = { ...node.attrs, ...resetPosition, imagePairId: null };
  const from = role === "figure" ? $pos.before() : pos;
  const removed = role === "figure" ? $pos.parent : node;
  let insert: PMNode;
  if (drop.kind === "place") {
    const { layout, textAlign, insetPt, offsetYPt } = drop.placement;
    if (role === "text" || ![insetPt, offsetYPt].every(n => Number.isFinite(n) && n >= 0)) return null;
    const paragraph = role === "figure" ? removed.attrs : null;
    insert = schema.nodes.image.create({
      ...attrs, layout, textAlign, insetPt: insetPt || null, offsetYPt: offsetYPt || null,
      spaceBeforePt: paragraph?.spaceBeforePt ?? node.attrs.spaceBeforePt,
      spaceAfterPt: paragraph?.spaceAfterPt ?? node.attrs.spaceAfterPt
    });
  } else if (drop.kind === "line") {
    insert = role === "figure" ? removed
      : node.isInline ? schema.nodes.paragraph.create(role === "row" ? { ...$pos.parent.attrs, id: newNodeId() } : { id: newNodeId() }, node.type.create(attrs, null, node.marks))
      : node.type.create(String(node.attrs.layout ?? "").startsWith("wrap-") ? { ...attrs, layout: "block" } : attrs, null, node.marks);
  } else if (drop.kind === "wrap") {
    insert = schema.nodes.image.create({ ...attrs, layout: `wrap-${drop.side}` });
  } else {
    insert = node.isInline ? node.type.create(attrs, null, node.marks) : schema.nodes.imageInline.create({ ...attrs, layout: "block" });
  }
  const tr = closeHistory(state.tr);
  // Repositioning the only picture in a required region must not leave a filler paragraph.
  if (drop.kind !== "inline" && (drop.pos === from || drop.pos === from + removed.nodeSize)) {
    const at = state.doc.resolve(from);
    if (insert.eq(removed) || !at.parent.canReplaceWith(at.index(), at.index() + 1, insert.type)) return null;
    return selectImage(tr.replaceWith(from, from + removed.nodeSize, insert), id, drop.kind === "place" ? from : undefined);
  }
  removeFromFlow(tr, from, removed);
  const target = tr.mapping.map(drop.pos);
  const $target = tr.doc.resolve(target);
  if ($target.parent.inlineContent !== (drop.kind === "inline")) return null;
  if (!$target.parent.canReplaceWith($target.index(), $target.index(), insert.type)) return null;
  tr.insert(target, insert);
  if (tr.doc.eq(state.doc)) return null;
  return selectImage(tr, id, drop.kind === "place" ? target : undefined);
}

/** A picture dropped beside a picture on its own line makes a picture row with it, aligned as that picture was. */
function besideBlockImageTransaction(state: EditorState, id: string, otherId: string, after: boolean) {
  const found = findChalkLeeImage(state.doc, id), other = findChalkLeeImage(state.doc, otherId);
  if (!found || !other || id === otherId || other.node.isInline || other.node.attrs.imagePairId
    || String(other.node.attrs.layout ?? "").startsWith("wrap-")) return null;
  const role = chalkLeeImageRole(state.doc, found.pos);
  if (role === "text") return null;
  const { schema } = state;
  const align = chalkLeeImageAlignment(state.doc, other.pos) ?? "center";
  const $pos = state.doc.resolve(found.pos);
  const from = role === "figure" ? $pos.before() : found.pos;
  const tr = closeHistory(state.tr);
  removeFromFlow(tr, from, role === "figure" ? $pos.parent : found.node);
  const target = findChalkLeeImage(tr.doc, otherId)!;
  const picture = (node: PMNode) => schema.nodes.imageInline.create({ ...node.attrs, ...resetPosition, layout: "block", imagePairId: null }, null, node.marks);
  const pictures = [picture(target.node), picture(found.node)];
  const line = schema.nodes.paragraph.create({ id: newNodeId(), textAlign: align }, after ? pictures : pictures.reverse());
  const $target = tr.doc.resolve(target.pos);
  if (!$target.parent.canReplace($target.index(), $target.index() + 1, Fragment.from(line))) return null;
  tr.replaceWith(target.pos, target.pos + target.node.nodeSize, line);
  return selectImage(tr, id);
}

/** Embedding a figure line places the picture at the end of the text before it,
 * otherwise at the start of the text after it. */
function embedFigureTransaction(state: EditorState, id: string) {
  const found = findChalkLeeImage(state.doc, id)!;
  const $pos = state.doc.resolve(found.pos);
  const start = $pos.before(), end = $pos.after();
  const before = $pos.node($pos.depth - 1).maybeChild($pos.index($pos.depth - 1) - 1);
  const after = $pos.node($pos.depth - 1).maybeChild($pos.index($pos.depth - 1) + 1);
  const text = (block: PMNode | null) => Boolean(block?.isTextblock && block.textContent.trim() && !chalkLeePictureParagraph(block));
  if (text(before)) return chalkLeeDropImageTransaction(state, id, { kind: "inline", pos: start - 1 });
  if (text(after)) return chalkLeeDropImageTransaction(state, id, { kind: "inline", pos: end + 1 });
  return null;
}

/** Arrow keys on the move handle: up and down move a picture line past its neighbour;
 * left and right align it, change the side it wraps on, or step through a picture row.
 * A picture in running text moves one character at a time. */
/** The automatic row a block picture is shown in, if it shares one with other pictures. */
export function chalkLeeAutomaticRowOf(doc: PMNode, id: string) {
  return chalkLeeAutomaticImageRows(doc).find(row => row.images.some(image => image.node.attrs.id === id)) ?? null;
}

export function chalkLeeNudgeImageTransaction(state: EditorState, id: string, direction: "up" | "down" | "left" | "right") {
  const image = findChalkLeeImage(state.doc, id);
  if (!image || image.node.attrs.imagePairId) return null;
  const role = chalkLeeImageRole(state.doc, image.pos);
  const back = direction === "up" || direction === "left";
  if (role === "text") return chalkLeeMoveImageTransaction(state, id, image.pos + (back ? -1 : 2));
  // A picture in an automatic row changes places within it, or leaves past the block beside the row.
  const row = role === "block" ? chalkLeeAutomaticRowOf(state.doc, id) : null;
  if (row) {
    if (direction === "left" || direction === "right") {
      const sibling = row.images[row.images.findIndex(item => item.node.attrs.id === id) + (back ? -1 : 1)];
      return sibling ? chalkLeeDropImageTransaction(state, id, { kind: "line", pos: back ? sibling.pos : sibling.pos + sibling.node.nodeSize }) : null;
    }
    const beside = back ? state.doc.resolve(row.from).nodeBefore : state.doc.resolve(row.to).nodeAfter;
    return beside ? chalkLeeDropImageTransaction(state, id, { kind: "line", pos: back ? row.from - beside.nodeSize : row.to + beside.nodeSize }) : null;
  }
  const $pos = state.doc.resolve(image.pos);
  if (direction === "left" || direction === "right") {
    if (role === "row") {
      const sibling = $pos.parent.maybeChild($pos.index() + (back ? -1 : 1));
      if (!sibling) return null;
      return chalkLeeDropImageTransaction(state, id, { kind: "inline", pos: back ? image.pos - sibling.nodeSize : image.pos + image.node.nodeSize + sibling.nodeSize });
    }
    const order: ChalkLeeImageAlign[] = ["left", "center", "right"];
    const current = chalkLeeImageAlignment(state.doc, image.pos)!;
    const wrapped = String(image.node.attrs.layout ?? "").startsWith("wrap-");
    const next = wrapped ? (back ? "left" : "right") : order[order.indexOf(current) + (back ? -1 : 1)];
    return next ? chalkLeeAlignImageTransaction(state, id, next) : null;
  }
  if (role === "row") return chalkLeeDropImageTransaction(state, id, { kind: "line", pos: back ? $pos.before() : $pos.after() });
  const start = role === "figure" ? $pos.before() : image.pos;
  const line = role === "figure" ? $pos.parent : image.node;
  const sibling = back ? state.doc.resolve(start).nodeBefore : state.doc.resolve(start + line.nodeSize).nodeAfter;
  if (!sibling) return null;
  const pos = back ? start - sibling.nodeSize : start + line.nodeSize + sibling.nodeSize;
  const layout = String(image.node.attrs.layout ?? "");
  return chalkLeeDropImageTransaction(state, id, role === "block" && layout.startsWith("wrap-")
    ? { kind: "wrap", pos, side: layout === "wrap-left" ? "left" : "right" } : { kind: "line", pos });
}
