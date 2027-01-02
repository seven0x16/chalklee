import { sourceFormat } from "../../shared/document/kinds";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { cropImportFigure } from "./sharpFigures";
import { importAppearance, importText, parseImportReply, regenerateImportIds } from "../../shared/conversion/importDocument";
import { CHALKLEE_SCHEMA_VERSION, canonicalChalkLeeKind, canonicalChalkLeeKinds } from "@chalklee/format";
import type { ChalkLeeArchiveAssetInput, ChalkLeeBlockNode, ChalkLeeDocument, ChalkLeeInlineNode } from "@chalklee/format";
import type { ImportUnit, PreparedImport } from "../../shared/conversion/types";
import { expandPdfImportBlocks } from "./pdfReply";
import { assertWordImportPlan, normalizeWordImportPlan, plainTitlesInQuestions, type MisprintedAnswers, type WordPaperContext } from "./wordPlan";
import { withoutEmptyParts, withPartsBeside } from "./replyParts";
import { mergeAdjacentBlanks, sliceInlineContent, tidyWordInlines, wordPrefixLength, wordSourceEntries, wordSourceText } from "../../shared/conversion/wordSource";
import { importAnswerBracket, importQuestionAnchors, importQuestionLabel, printedBlankNumbers } from "../../shared/conversion/questionAnchors";
import { answerEntryPlan } from "./answers";
import { dropLeadingText, leadingText } from "./importNumbers";
import { removePrintedSolutionLabel } from "./solutionLabels";
import { importImageAsset } from "./importImageBytes";
import { chalkLeeMarksWithoutFont } from "../../shared/document/textMarks";

export function makeDocument(title: string, input: PreparedImport, sourcePath: string): ChalkLeeDocument {
  const now = new Date().toISOString();
  return {
    schemaVersion: CHALKLEE_SCHEMA_VERSION, id: `document_${randomUUID()}`,
    metadata: { title, createdAt: now, updatedAt: now },
    content: { type: "doc", content: [] }, appearance: importAppearance(input.page),
    provenance: { method: "import", sources: [{ id: "original", type: sourceFormat(input.sourcePath), fileName: path.basename(input.sourcePath), relativePath: sourcePath, sha256: input.sourceHash }], anchors: [] }
  };
}

export function walk(value: unknown, visit: (node: Record<string, any>) => void): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) { value.forEach(item => walk(item, visit)); return; }
  const node = value as Record<string, any>;
  visit(node);
  if (Array.isArray(node.content)) node.content.forEach(child => walk(child, visit));
}

export function prepareReply(reply: ReturnType<typeof parseImportReply>, unit: ImportUnit, continuation: ChalkLeeBlockNode | undefined, unitIndex: number, doubts?: string[], misprinted?: MisprintedAnswers, paper?: WordPaperContext) {
  if (unit.nativeReferences) {
    const first = wordSourceEntries(unit.blocks, unit.sourceRoles, unit.sourceQuestionNumbers).find(entry => entry.text.trim());
    const printed = first && importQuestionAnchors(first.text).find(match => match.index === 0)?.[1];
    // A source heading/new printed question is stronger evidence than a model's
    // continuation flag, particularly after question-aware Word chunking.
    if (first?.role === "heading" || (printed && first?.questionNumber === printed && continuation?.type === "question" && continuation.attrs.number.mode === "fixed" && continuation.attrs.number.label !== printed)) reply.continuesPrevious = false;
    reply.blocks = plainTitlesInQuestions(withPartsBeside(normalizeWordImportPlan(withoutEmptyParts(reply.blocks), unit, misprinted)), unit);
    const opening = reply.blocks[0] as any;
    // A native-text page can continue a group whose previous page needed OCR.
    // An empty material wrapper is a continuation only with matching source
    // context and kind, never across a new heading or a different group.
    if (unit.page && first?.role !== "heading" && continuation?.type === "questionGroup" && opening?.type === "questionGroup"
      && opening.kind === continuation.attrs.kind && String(opening.number ?? "") === (continuation.attrs.number.mode === "fixed" ? continuation.attrs.number.label : "")
      && (!opening.material || (Array.isArray(opening.material) && !opening.material.length)) && opening.questions?.length) reply.continuesPrevious = true;
    assertWordImportPlan(reply.blocks, unit, reply.continuesPrevious ? continuation : undefined, doubts, misprinted, paper);
  }
  const originals = new Map<string, Record<string, any>>();
  walk(unit.blocks, node => { if (node.attrs?.id) originals.set(node.attrs.id, node); });
  reply.blocks = unletteredOptionsInStems(reply.blocks, ref => originals.get(ref));
  const assets: ChalkLeeArchiveAssetInput[] = unit.images.filter(image => !unit.page || image.id !== unit.id).map(importImageAsset);
  let cropNumber = 0;
  const hydrate = (value: unknown, depth = 0): unknown => {
    if (depth > 40) throw new Error("转换结果的嵌套层数过多。");
    if (Array.isArray(value)) return value.map(child => hydrate(child, depth + 1));
    if (!value || typeof value !== "object") return value;
    // The reply is copied whole once, below: each node of the copy is its own, and a copy of it per level would copy
    // what is under it again at every level.
    let node = { ...value } as Record<string, any>;
    if (node.ref) {
      const ref = String(node.ref);
      const original = originals.get(node.ref);
      if (!original) throw new Error(`模型引用了不存在的原稿片段：${String(node.ref).slice(0, 100)}`);
      const { stripPrefix: prefix, as, level, align, join, omit, blanks } = node;
      node = structuredClone(original);
      // Discard source fonts before distinguishing a separator space from an underlined answer line.
      if (!unit.wsd) sourceFormatOnly(node);
      let answered: string | undefined;
      if (typeof prefix === "string" && prefix) {
        // A line break opening the paragraph (an OCR line split before "A. …") is not in front of the printed prefix.
        while (node.content?.[0]?.type === "hardBreak") node.content.shift();
        const leading: any[] = [];
        for (const child of node.content ?? []) {
          if (child.type !== "text") break;
          leading.push(child);
        }
        const opening = leading.map(child => child.text).join("");
        // Name the paragraph and what it opens with: without them a refused prefix was retried blindly, 13 times on one paper.
        const refuse = (error: unknown) => new Error(`原稿片段 ${ref} 开头是“${opening.slice(0, 16) || wordSourceText(original).slice(0, 16)}”，不能用 stripPrefix 去掉“${prefix}”（${error instanceof Error ? error.message.replace(/。$/, "") : String(error)}）。只写段落开头实际印着的题号、选项号或标签；开头不是文字时不写 stripPrefix。`);
        let remaining: number;
        try { remaining = wordPrefixLength(opening, prefix); } catch (error) { throw refuse(error); }
        // "(B) 1." taken off: the answer filled in its brackets is the question's, as printed.
        const bracket = importAnswerBracket(opening);
        if (bracket && remaining >= bracket.prefix.trimEnd().length) answered = bracket.answer;
        for (const child of leading) {
          const count = Math.min(remaining, child.text.length);
          child.text = child.text.slice(count);
          remaining -= count;
        }
        if (remaining) throw refuse(new Error("原稿前缀不完整"));
        // The space printed after a number only parts it from the words. Underlined, it is a line to write on.
        for (const child of leading) {
          if (child.marks?.length) break;
          child.text = child.text.trimStart();
          if (child.text) break;
        }
        node.content = node.content.filter((child: { type: string; text?: string }) => child.type !== "text" || child.text);
        if (node.content.every((child: { type: string; text?: string }) => child.type === "text" && !child.text?.trim())) node.content = [];
      }
      if (unit.nativeReferences) {
        if (omit) return { type: OMITTED };
        node = applyRefLayout(node, { as, level, align, blanks }, String(value && (value as { ref: string }).ref));
        if (join) { node.joinsPrevious = (value as { ref: string }).ref; node.joinRow = join === "row"; }
      }
      if (answered) node.printedAnswer = answered;
    }
    if (node.type === "image" && node.attrs?.sourceImage) {
      const source = unit.images.find(image => image.id === node.attrs.sourceImage);
      const crop = node.attrs.crop;
      if (!source || !Array.isArray(crop) || crop.length !== 4 || crop.some(value => !Number.isFinite(value))) throw new Error("题图裁取位置无效。");
      const [x, y, width, height] = crop as number[];
      if (x < 0 || y < 0 || width <= 0 || height <= 0 || x + width > 1001 || y + height > 1001) throw new Error("题图裁取范围超出原稿。");
      const { png: bytes, size, rect } = cropImportFigure(unit, source, [x, y, width, height]);
      const assetId = `${unit.id}_crop_${++cropNumber}`;
      assets.push({ id: assetId, path: `assets/${assetId}.png`, mediaType: "image/png", data: bytes });
      const { sourceImage: _source, crop: _crop, ...attrs } = node.attrs;
      node.attrs = { ...attrs, assetId, widthPt: source.widthPt * rect.width / size.width, heightPt: source.heightPt * rect.height / size.height };
    }
    if (Array.isArray(node.content)) node.content = settleRefLayout(node.content.map((child: unknown) => hydrate(child, depth + 1)) as Record<string, any>[]);
    if (["questionStem", "questionMaterial", "option", "questionAnswer", "questionAnalysis", "tableCell"].includes(node.type) && Array.isArray(node.content)) {
      // Providers sometimes omit the paragraph wrapper. Restore only that
      // structural wrapper, preserving inline text, marks and formulas.
      const blocks: Record<string, any>[] = [];
      let paragraph: Record<string, any> | undefined;
      for (const child of node.content) {
        if (["text", "mathInline", "imageInline", "blank", "hardBreak"].includes(child.type)) {
          if (!paragraph) { paragraph = { type: "paragraph", content: [] }; blocks.push(paragraph); }
          paragraph.content.push(child);
        } else { paragraph = undefined; blocks.push(child); }
      }
      node.content = blocks;
    }
    removePrintedSolutionLabel(node);
    if (["option", "questionAnswer", "questionAnalysis"].includes(node.type) && Array.isArray(node.content)) {
      // A label printed on its own line, such as 【解析】 above 【分析】 or C． above
      // its figure, leaves an empty paragraph once removed; it would show as a blank first line.
      while (node.content.length > 1 && node.content[0].type === "paragraph" && !node.content[0].content?.length) node.content.shift();
    }
    if (["questionStem", "questionMaterial"].includes(node.type) && Array.isArray(node.content)) {
      // So does a question's number read as a line of its own, over the words. Over a picture, its name or a choice, it
      // has a line of its own in print as well.
      const [first, second] = node.content, opening = second?.type === "paragraph" ? second.content?.[0] : undefined;
      if (first?.type === "paragraph" && !first.content?.length && opening?.type === "text" && /^\s*[《“"]?[\p{Script=Han}A-Za-z]/u.test(opening.text) && !/^\s*图\s*\d/.test(opening.text)) node.content.shift();
    }
    return node;
  };
  const plan = answerEntryPlan(reply.blocks);
  // Whatever kind names the model used, the document keeps the one vocabulary.
  // Which node each block of the original became, so the node can be found where the block is printed.
  const sourceNodes = new Map<string, string>();
  let blocks = canonicalChalkLeeKinds(regenerateImportIds(hydrate(structuredClone(unit.page || unit.nativeReferences || plan.entries.length ? expandPdfImportBlocks(plan.blocks, unit.images) : plan.blocks)),
    undefined, (before, after) => { if (originals.has(before)) sourceNodes.set(after, before); })) as ChalkLeeBlockNode[];
  takePrintedAnswers(blocks);
  // The key already carries the printed label as its number. Remove that
  // label only from the corresponding original answer line, before moving it.
  for (const { index } of plan.entries) {
    const entry = blocks[index];
    if (entry.type !== "question" || entry.attrs.number.mode !== "fixed") continue;
    const label = entry.attrs.number.label;
    if (!/\p{L}/u.test(label) || !/\p{N}/u.test(label)) continue;
    for (const region of entry.content) {
      if (region.type !== "questionAnswer" && region.type !== "questionAnalysis") continue;
      const first = region.content[0];
      if (first?.type !== "paragraph") continue;
      const ref = sourceNodes.get(first.attrs.id);
      // A mention after 【解析】 is part of the explanation, even though the
      // region heading was removed when the paragraph was read.
      if (!ref || unit.sourceQuestionNumbers?.[ref] !== label || !wordSourceText(originals.get(ref)).trimStart().startsWith(label)) continue;
      const opening = leadingText(first), text = opening.trimStart();
      const rest = text.slice(label.length);
      if (!text.startsWith(label) || rest && !/^[\s.．、:：]/.test(rest) && importQuestionLabel(text)?.label !== label) continue;
      const stop = rest.match(/^[.．、:：]/)?.[0] ?? "";
      dropLeadingText(first, opening.length - text.length + label.length + stop.length);
    }
  }
  const answers = plan.entries.map(({ index, parents, rootOnly }) => ({ nodeId: blocks[index].attrs.id, parents, ...(rootOnly ? { rootOnly } : {}), continuesPrevious: index === 0 && reply.continuesPrevious, unit: unit.id, unitIndex }));
  const questions = plan.blocks.flatMap((block: any, index) => {
    if (!["question", "questionGroup"].includes(block.type) || plan.entries.some(entry => entry.index === index)) return [];
    if (block.answerFor !== undefined && (!unit.nativeReferences || typeof block.answerFor !== "string" || !block.answerFor.trim())) throw new Error("answerFor 必须引用原题题干的 ref。");
    const refs: string[] = [];
    const collect = (value: any): void => {
      if (!value || typeof value !== "object") return;
      if (value.ref) refs.push(value.ref);
      for (const [key, child] of Object.entries(value)) if (!["answer", "analysis"].includes(key)) collect(child);
    };
    collect(block);
    return [{ nodeId: blocks[index].attrs.id, refs, answerFor: block.answerFor as string | undefined }];
  });
  const removedFormulas = new Map<string, number>();
  if (unit.nativeReferences) {
    // Answers are located by position above; omitted and joined paragraphs leave the top level only now.
    blocks = settleRefLayout(blocks as Record<string, any>[]) as ChalkLeeBlockNode[];
    walk(blocks, node => {
      if (node.type === "optionGroup") clearStrayOptionMarks(node);
      if (!Array.isArray(node.content)) return;
      for (const group of node.content.filter((child: Record<string, any>) => child.type === "optionGroup")) {
        // Problems to work out ("1 + 4 =", "5 - 2 =") are not choices, however they were grouped.
        const stem = node.content.find((child: Record<string, any>) => child.type === "questionStem" || child.type === "questionMaterial");
        if (stem && unansweredEquationOptions(group)) {
          stem.content = [...stem.content ?? [], ...group.content.flatMap((option: Record<string, any>) => option.content ?? [])];
          node.content = node.content.filter((child: Record<string, any>) => child !== group);
          if (node.type === "question" && /choice/.test(node.attrs?.kind ?? "")) node.attrs = { ...node.attrs, kind: "fill-blank" };
          continue;
        }
        const illustration = normalizeCheckboxOptionGroup(group, removedFormulas);
        // A drawing printed after the row of boxed choices is the question's own, as a counter beside "7颗□ 6颗□ 5颗□".
        if (illustration.length && stem) {
          group.content = group.content.slice(0, group.content.length - illustration.length);
          stem.content = [...stem.content ?? [], ...illustration.flatMap(option => option.content ?? [])];
        }
      }
    });
    walk(blocks, node => { if (node.type === "questionMaterial") evenPassageBlanks(node); });
    if (!unit.wsd) keepPassageIndents(blocks);
  }
  if (plan.entries[0]?.index === 0) reply.continuesPrevious = false;
  if (unit.nativeReferences || unit.page) walk(blocks, node => {
    if (node.type === "questionStem" && !node.content?.length) node.content = [{ type: "paragraph", attrs: { id: `node_${randomUUID()}` }, content: [] }];
  });
  return { blocks, assets, answers, questions, removedFormulas, sourceNodes };
}

/**
 * The answers filled in the brackets before the numbers ("(B) 1. A. rainy"), their brackets taken off with the numbers:
 * each goes to its question, unless the question has an answer of its own.
 */
function takePrintedAnswers(blocks: unknown[]): void {
  const take = (node: Record<string, any>): string | undefined => {
    let found: string | undefined;
    walk(node, child => { if (typeof child.printedAnswer === "string") { found ??= child.printedAnswer; delete child.printedAnswer; } });
    return found;
  };
  walk(blocks, node => {
    if (node.type !== "question" || !Array.isArray(node.content)) return;
    const answer = node.content.filter((region: Record<string, any>) => ["questionStem", "optionGroup"].includes(region.type)).map(take).find(Boolean);
    if (!answer || node.content.some((region: Record<string, any>) => region.type === "questionAnswer")) return;
    const at = node.content.findIndex((region: Record<string, any>) => region.type === "questionAnalysis");
    node.content.splice(at < 0 ? node.content.length : at, 0, { type: "questionAnswer", attrs: { id: `node_${randomUUID()}` },
      content: [{ type: "paragraph", attrs: { id: `node_${randomUUID()}` }, content: [{ type: "text", text: answer }] }] });
  });
  // Taken off outside a question's stem and options, it goes with the number, as the number does.
  walk(blocks, node => { delete node.printedAnswer; });
}

/**
 * A converted Word original takes ChalkLee's typography: fonts, sizes, colours,
 * line and paragraph spacing, indents and justification belong to the original's
 * layout and differ from paper to paper. Only what carries meaning stays:
 * emphasis, underlines, dots under words and sub/superscripts, centred or right-aligned titles and
 * signatures, and a reading passage's first-line indent (see keepPassageIndents).
 */
function sourceFormatOnly(node: Record<string, any>): void {
  walk(node, child => {
    if (["paragraph", "heading"].includes(child.type) && child.attrs) {
      const { id, level, textAlign, firstLineIndentPt } = child.attrs;
      child.attrs = { id, ...(level !== undefined ? { level } : {}), ...(["center", "right"].includes(textAlign) ? { textAlign } : {}), ...(firstLineIndentPt > 0 ? { firstLineIndentPt } : {}) };
    }
    if (!Array.isArray(child.marks)) return;
    child.marks = chalkLeeMarksWithoutFont(child.marks);
    if (!child.marks.length) delete child.marks;
  });
}

/**
 * Detects and tidies primary-school checkbox choice groups (e.g. "5个□", "7个□", "10个□" or figure + □).
 * When every option ends with a standalone checkbox (or the group already uses "option.checkbox"), apply
 * the `option.checkbox` style (`marker: "square-after"`) and strip the redundant trailing box glyph so
 * all checkboxes render uniformly without printing invented A/B/C prefixes.
 */
function optionHasTrailingCheckbox(option: Record<string, any>): boolean {
  const lastBlock = option.content?.at(-1);
  if (lastBlock?.type !== "paragraph" || !Array.isArray(lastBlock.content) || !lastBlock.content.length) return false;
  let lastIndex = lastBlock.content.length - 1;
  while (lastIndex >= 0 && lastBlock.content[lastIndex]?.type === "text" && !lastBlock.content[lastIndex].text.trim()) lastIndex--;
  if (lastIndex < 0) return false;
  const tail = lastBlock.content[lastIndex];
  const hasCheckbox = tail.type === "text"
    ? /[□☐◻◽]\s*$/.test(tail.text)
    : tail.type === "blank" ? tail.attrs?.shape === "box"
    : tail.type === "mathInline" && /^\\(?:square|Box)$/.test(String(tail.attrs?.latex ?? "").trim());
  if (!hasCheckbox) return false;
  // Ensure stripping the trailing box leaves real content (text, formula or image).
  const before = lastBlock.content.slice(0, lastIndex);
  const restText = tail.type === "text" ? tail.text.replace(/\s*[□☐◻◽]\s*$/, "").trim() : "";
  return Boolean(restText) || before.some((n: any) => n.type !== "text" || n.text.trim()) || option.content.length > 1;
}

function stripTrailingOptionCheckbox(option: Record<string, any>, removedFormulas?: Map<string, number>): void {
  const lastBlock = option.content?.at(-1);
  if (lastBlock?.type !== "paragraph" || !Array.isArray(lastBlock.content) || !lastBlock.content.length) return;
  while (lastBlock.content.length && lastBlock.content.at(-1)?.type === "text" && !lastBlock.content.at(-1).text.trim()) {
    lastBlock.content.pop();
  }
  const tail = lastBlock.content.at(-1);
  if (!tail) return;
  if (tail.type === "mathInline" && /^\\(?:square|Box)$/.test(String(tail.attrs?.latex ?? "").trim())) {
    const latex = String(tail.attrs.latex);
    removedFormulas?.set(latex, (removedFormulas.get(latex) ?? 0) + 1);
    lastBlock.content.pop();
  } else if (tail.type === "blank" && tail.attrs?.shape === "box") {
    lastBlock.content.pop();
    const text = lastBlock.content.at(-1);
    if (text?.type === "text") text.text = text.text.replace(/[ \t\u3000]+$/, "");
  } else if (tail.type === "text") {
    const cleaned = tail.text.replace(/[ \t\u3000]*[□☐◻◽][ \t\u3000]*$/, "");
    if (cleaned) tail.text = cleaned;
    else lastBlock.content.pop();
  }
  while (lastBlock.content.length && lastBlock.content.at(-1)?.type === "text" && !lastBlock.content.at(-1).text.trim()) {
    lastBlock.content.pop();
  }
}

/** A choice's letter as printed before it, "A.", "（B）" or "①", or a box to tick it in. */
const PRINTED_CHOICE = /^\s*(?:[A-Ha-h]\s*[.．、:：)）]|[（(]\s*[A-Ha-h]\s*[)）]|[①-⑳])|[□☐]/;

/**
 * Options a model lettered itself in a question it does not call a choice are the question's own lines: a row of
 * pairs to compare or of sums to work out, printed side by side with no letters, read "A" to "H". Each goes back to the
 * stem, where items printed side by side are set out in rows. Options with a printed letter, a box or a picture stay.
 */
export function unletteredOptionsInStems(blocks: unknown[], original: (ref: string) => Record<string, any> | undefined): unknown[] {
  const marked = (node: any): boolean => ["image", "imageInline"].includes(node?.type) || node?.type === "blank" && node.attrs?.shape === "box" || (node?.content ?? []).some(marked);
  const unlettered = (option: any) => !option?.images?.length && Array.isArray(option?.content) && option.content.length > 0 && option.content.every((part: any) => {
    const printed = typeof part?.ref === "string" && !part.stripPrefix ? original(part.ref) : undefined;
    const text = printed && importText(printed).trim();
    return !!text && !PRINTED_CHOICE.test(text) && !marked(printed);
  });
  const settle = (block: any): any => {
    if (!block || typeof block !== "object") return block;
    if (block.type === "questionGroup" && Array.isArray(block.questions)) return { ...block, questions: block.questions.map(settle) };
    if (block.type !== "question" || !Array.isArray(block.options) || block.options.length < 2 || block.optionMarker
      || /choice|true-false/.test(canonicalChalkLeeKind(block.kind, false, { options: true })) || !block.options.every(unlettered)) return block;
    const { options, optionLayout: _layout, ...question } = block;
    return { ...question, stem: [...(Array.isArray(block.stem) ? block.stem : block.stem == null ? [] : [block.stem]), ...options.flatMap((option: any) => option.content)] };
  };
  return blocks.map(settle);
}

/** Every option is a single equation left open after its "=", as in a row of mental-arithmetic problems. */
function unansweredEquationOptions(group: Record<string, any>): boolean {
  const options: Record<string, any>[] = Array.isArray(group.content) ? group.content : [];
  if (options.length < 3) return false;
  const open = (latex: string) => /=\s*(?:\\quad|\\qquad|\\,|\\ |\s)*$/.test(latex) && /\d/.test(latex);
  return options.every(option => {
    const blocks = (option.content ?? []).filter((block: Record<string, any>) => block.type !== "paragraph" || (block.content ?? []).some((node: Record<string, any>) => node.type !== "text" || node.text.trim()));
    if (blocks.length !== 1) return false;
    const [block] = blocks;
    if (block.type === "blockMath") return open(String(block.attrs?.latex ?? ""));
    if (block.type !== "paragraph") return false;
    const text = (block.content as Record<string, any>[]).map(node => node.type === "text" ? node.text : node.type === "mathInline" ? node.attrs?.latex ?? "" : "\uFFFC").join("").trim();
    return !text.includes("\uFFFC") && open(text);
  });
}

/**
 * Returns the options at the end of a boxed-choice row that have no box of their own but hold a drawing: the
 * question's illustration printed to the right of the choices, not another choice.
 */
function normalizeCheckboxOptionGroup(group: Record<string, any>, removedFormulas?: Map<string, number>): Record<string, any>[] {
  const options: Record<string, any>[] = Array.isArray(group.content) ? group.content : [];
  if (options.length < 2) return [];
  const boxed = options.map(optionHasTrailingCheckbox);
  const explicit = group.attrs?.styleRef === "option.checkbox";
  if (!explicit && !boxed.every(Boolean)) return [];
  const lastBoxed = boxed.lastIndexOf(true);
  const holdsImage = (node: Record<string, any>): boolean => node.type === "imageInline" || node.type === "image" || (Array.isArray(node.content) && node.content.some(holdsImage));
  const illustration = boxed.filter(Boolean).length >= 2 && lastBoxed < options.length - 1 && options.slice(lastBoxed + 1).every(holdsImage)
    ? options.slice(lastBoxed + 1) : [];
  group.attrs = { ...(group.attrs ?? {}), styleRef: "option.checkbox" };
  for (const option of options) {
    if (optionHasTrailingCheckbox(option)) stripTrailingOptionCheckbox(option, removedFormulas);
  }
  return illustration;
}

const OMITTED = "omittedSource";
/**
 * Layout the agent may give an original paragraph without changing its words:
 * heading or body text and heading level, alignment, and printed blank numbers
 * (a grammar-fill "46" between spaces) turned into answer blanks.
 */
function applyRefLayout(node: Record<string, any>, layout: { as?: string; level?: number; align?: string; blanks?: string[] }, ref: string): Record<string, any> {
  if (layout.as && ["paragraph", "heading"].includes(node.type)) {
    // A re-leveled paragraph takes ChalkLee's alignment unless the agent sets one; the original's is often a conversion leftover.
    const { level: _level, textAlign: _align, ...attrs } = node.attrs ?? {};
    // The paper's title heads a centred masthead with the grade, subject and exam details below it.
    node = layout.as === "heading" ? { ...node, type: "heading", attrs: { ...attrs, level: layout.level ?? 2, ...(layout.level === 1 && !layout.align ? { textAlign: "center" } : {}) } } : { ...node, type: "paragraph", attrs };
  }
  if (layout.align && ["paragraph", "heading"].includes(node.type)) {
    const { textAlign: _align, ...attrs } = node.attrs ?? {};
    node.attrs = layout.align === "left" ? attrs : { ...attrs, textAlign: layout.align };
  }
  if (layout.blanks?.length) node.content = markPrintedBlanks(node.content ?? [], layout.blanks, ref);
  return node;
}

function markPrintedBlanks(content: ChalkLeeInlineNode[], labels: string[], ref: string): ChalkLeeInlineNode[] {
  let output = content;
  for (const label of labels) {
    // Already a numbered blank in the source: nothing to replace.
    if (output.some(node => node.type === "blank" && node.attrs.label === label)) continue;
    const plain = output.map(node => node.type === "text" ? node.text : node.type === "hardBreak" ? "\n" : "\uFFFC").join("");
    // A passage may start with “4. [blank]” and mention 4 again later.
    // Bind that printed prefix to the existing answer line, rather than
    // guessing which occurrence to replace or creating a second blank.
    const leading = plain.match(new RegExp(`^[ \\t]*${label}[.．][ \\t]*\\uFFFC`));
    if (leading) {
      const at = leading[0].length - 1;
      const blank = sliceInlineContent(output, at, at + 1)[0];
      if (blank?.type === "blank" && !blank.attrs.label) {
        output = [{ ...blank, attrs: { ...blank.attrs, label } }, ...sliceInlineContent(output, at + 1, plain.length)];
        continue;
      }
    }
    const matches = printedBlankNumbers(plain, label);
    if (matches.length !== 1) throw new Error(`段落 ${ref} 中有 ${matches.length} 处“${label}”；blanks 只能把原稿中恰好出现一次的题号换成填空。`);
    let start = matches[0].index!, end = start + matches[0][0].length;
    while (start > 0 && /[ \t_]/.test(plain[start - 1])) start--;
    while (end < plain.length && /[ \t_]/.test(plain[end])) end++;
    const blank: ChalkLeeInlineNode = { type: "blank", attrs: { id: `node_${randomUUID()}`, label, widthPt: 60 } };
    output = [...sliceInlineContent(output, 0, start), ...(start > 0 ? [{ type: "text" as const, text: " " }] : []), blank,
      ...(end < plain.length ? [{ type: "text" as const, text: " " }] : []), ...sliceInlineContent(output, end, plain.length)];
  }
  return mergeAdjacentBlanks(tidyWordInlines(output));
}

/** Reconnect explicitly referenced continuations without retyping source content. */
function settleRefLayout(nodes: Record<string, any>[]): Record<string, any>[] {
  const output: Record<string, any>[] = [];
  for (const node of nodes) {
    if (node?.type === OMITTED) continue;
    if (!node?.joinsPrevious) { output.push(node); continue; }
    const previous = output.at(-1);
    if (node.type === "table" && previous?.type === "table") {
      const rows = [...previous.content, ...node.content], columns = previous.content[0]?.content.length;
      if (!columns || rows.some(row => row.content.length !== columns || row.content.some((cell: any) =>
        (cell.attrs?.colspan ?? 1) !== 1 || (cell.attrs?.rowspan ?? 1) !== 1))) throw new Error(`表格 ${node.joinsPrevious} 的列数或合并单元格与前表不一致，不能直接接续。`);
      const continued = [...node.content];
      // A bracketed label broken over a page is one cell, not two table rows.
      // Only infer this when the tables are explicitly joined and every other
      // cell in the incoming row is empty; independent data rows stay intact.
      const firstCells = continued[0]?.content ?? [];
      const populated = firstCells.map((cell: any, index: number) => importText(cell).trim() ? index : -1).filter((index: number) => index >= 0);
      const openCellContinues = populated.length === 1 && (() => {
        const column = populated[0], before = importText(previous.content.at(-1).content[column]);
        const after = importText(firstCells[column]);
        const balance = (text: string) => [...text].reduce((sum, char) => sum + (/[（(]/.test(char) ? 1 : /[）)]/.test(char) ? -1 : 0), 0);
        return balance(before) > 0 && balance(before + after) === 0 && /^[^（(]*[）)]/.test(after);
      })();
      if (node.joinRow || openCellContinues) {
        const last = previous.content.at(-1), first = continued.shift();
        for (let column = 0; column < columns; column++) {
          const before = last.content[column].content, after = first.content[column].content;
          // Join only the broken paragraph; preserve additional paragraphs,
          // formulas and images in the same source order inside each cell.
          if (["paragraph", "heading"].includes(before.at(-1)?.type) && ["paragraph", "heading"].includes(after[0]?.type))
            after[0].joinsPrevious = node.joinsPrevious;
          last.content[column].content = settleRefLayout([...before, ...after]);
        }
      }
      previous.content.push(...continued);
      continue;
    }
    if (node.joinRow) throw new Error(`原稿 ${node.joinsPrevious} 的 join:"row" 只用于跨页表格的断行。`);
    // A join with nothing joinable before it in its region changes nothing; the paragraph stays as it is.
    if (!previous || !["paragraph", "heading"].includes(previous.type) || !["paragraph", "heading"].includes(node.type)) {
      const { joinsPrevious: _join, joinRow: _row, ...alone } = node;
      output.push(alone);
      continue;
    }
    const before = importText(previous), after = importText(node);
    const space = /[^\s\u2e80-\u9fff\uff00-\uffef-]$/.test(before) && /^[^\s\u2e80-\u9fff\uff00-\uffef,.;:!?)]/.test(after) ? [{ type: "text", text: " " }] : [];
    previous.content = mergeAdjacentBlanks(tidyWordInlines([...(previous.content ?? []), ...space, ...(node.content ?? [])] as ChalkLeeInlineNode[]));
  }
  return output;
}

/** Only a reading passage keeps its first-line indent; elsewhere ChalkLee's own spacing applies. */
function keepPassageIndents(nodes: Record<string, any>[], passage = false): void {
  for (const node of nodes) {
    if (["paragraph", "heading"].includes(node.type) && !passage && node.attrs?.firstLineIndentPt !== undefined) delete node.attrs.firstLineIndentPt;
    if (Array.isArray(node.content)) keepPassageIndents(node.content, passage || node.type === "questionMaterial");
  }
}

/** A passage's numbered blanks are one kind of answer line, so they share one length however the original drew each. */
function evenPassageBlanks(material: Record<string, any>): void {
  const blanks: Record<string, any>[] = [];
  walk(material, node => { if (node.type === "blank" && node.attrs?.label) blanks.push(node); });
  if (blanks.length < 2) return;
  const widths = blanks.map(blank => Number(blank.attrs.widthPt) || 60).sort((a, b) => a - b);
  const width = Math.max(60, widths[Math.floor(widths.length / 2)]);
  for (const blank of blanks) blank.attrs.widthPt = width;
}

const OPTION_MARKS = ["bold", "italic", "underline", "strike"];
/** A style covering one whole option but not its siblings is a slip in the original (option A alone in italics), not meaning. */
function clearStrayOptionMarks(group: Record<string, any>): void {
  const options = (group.content ?? []).filter((option: Record<string, any>) => option.type === "option");
  if (options.length < 2) return;
  const texts = options.map((option: Record<string, any>) => { const nodes: Record<string, any>[] = []; walk(option, node => { if (node.type === "text") nodes.push(node); }); return nodes; });
  for (const mark of OPTION_MARKS) {
    const whole = texts.map((nodes: Record<string, any>[]) => {
      const visible = nodes.filter(node => node.text.trim());
      return visible.length > 0 && visible.every(node => node.marks?.some((item: { type: string }) => item.type === mark));
    });
    if (!whole.some(Boolean) || whole.every(Boolean)) continue;
    texts.forEach((nodes: Record<string, any>[], index: number) => {
      if (whole[index]) for (const node of nodes) {
        node.marks = node.marks?.filter((item: { type: string }) => item.type !== mark);
        if (!node.marks?.length) delete node.marks;
      }
    });
  }
}
