import { Extension, Node } from "@tiptap/core";
import { ReactNodeViewRenderer, type ReactNodeViewRendererOptions } from "@tiptap/react";
import { AttrStep, ReplaceStep } from "@tiptap/pm/transform";
import { GapCursor } from "@tiptap/pm/gapcursor";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { QuestionNumberStep, removedPaperQuestions } from "../questionNumberStep";
import { chalkLeeExistingPictureEdit, chalkLeeQuestionBodyEdit } from "../paragraphEdits";
import { paperViewport } from "../paperViewport";
import { ChalkLeeQuestionSolutionNode } from "../groupSolutions";
import { editableBlockView } from "./editableBlockView";
import { commonIdAttribute } from "./nodes";
import { QuestionNodeView } from "./QuestionNodeView";
import { chalkLeeOptionGroupNodeView, chalkLeeOptionNodeView } from "./optionNodeViews";
import { chalkLeeRegionAssistantWidget } from "../regionAssistant";

import { carryPaperRange, hasFollowingPaperBlocks } from "../paperRange";
import { chalkLeeFrameNumberOf } from "../autoNumbers";
import { chalkLeeQuestionTypeMarkOf } from "../questionTypeMarks";

/** Text within an existing nonempty stem is drawn by ProseMirror itself. The
 * React wrapper only needs refreshing when its controls/structure change. */
export function plainQuestionStemEdit(before: ProseMirrorNode, after: ProseMirrorNode): boolean {
  if (before.type.name !== "question" || !before.sameMarkup(after) || before.attrs.sourceBlankId) return false;
  const start = before.content.findDiffStart(after.content), end = before.content.findDiffEnd(after.content);
  if (start === null || !end) return false;
  const inStem = (node: ProseMirrorNode, endPosition: number) => {
    const from = node.resolve(start), to = node.resolve(Math.max(start, endPosition));
    if (from.depth !== 2 || from.node(1).type.name !== "questionStem" || from.parent.type.name !== "paragraph"
      || !from.sameParent(to) || !from.parent.textContent.trim()) return null;
    return node.slice(from.pos, to.pos).content.content.every(child => child.isText) ? from : null;
  };
  const left = inStem(before, end.a), right = inStem(after, end.b);
  return Boolean(left && right && left.node(1).sameMarkup(right.node(1)) && left.parent.sameMarkup(right.parent));
}

const sameTypeMark = (before: readonly Decoration[], after: readonly Decoration[]) => {
  const left = chalkLeeQuestionTypeMarkOf(before), right = chalkLeeQuestionTypeMarkOf(after);
  return left?.type === right?.type && left?.role === right?.role;
};

const QUESTION_EDITOR_EVENTS = /^(key|beforeinput$|input$|textInput$|composition|paste$|copy$|cut$)/;

function chalkLeeQuestionStopEvent({ event }: { event: Event }) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return false;
  const question = target.closest(".chalklee-question-object");
  const content = target.closest(".chalklee-question-object-content");
  if (content && question?.contains(content)) return false;
  if (target.closest(".chalklee-question-object-head, .chalklee-question-note, .chalklee-question-outside-gap-target")) return true;
  if (QUESTION_EDITOR_EVENTS.test(event.type)) return false;
  return !event.type.startsWith("drag") && event.type !== "drop";
}

const questionNodeViewOptions: Partial<ReactNodeViewRendererOptions> = {
  stopEvent: chalkLeeQuestionStopEvent,
  update: ({ oldNode, newNode, oldDecorations, newDecorations, updateProps }) => {
    if (oldNode !== newNode && !plainQuestionStemEdit(oldNode, newNode)
      || chalkLeeFrameNumberOf(oldDecorations)?.name !== chalkLeeFrameNumberOf(newDecorations)?.name
      || sameTypeMark(oldDecorations, newDecorations) === false) updateProps();
    return true;
  }
};

const Question = Node.create({
  name: "question",
  group: "block boxQuestion",
  content: "questionStem optionGroup? questionAnswer? questionAnalysis?",
  draggable: true,
  isolating: true,
  defining: true,
  addAttributes: () => ({
    ...commonIdAttribute,
    number: { default: { mode: "auto" } },
    category: { default: null },
    sourceBlankId: { default: null },
    runtimeAuthoringSource: { default: null, rendered: false },
    score: { default: null },
    difficulty: { default: null },
    typeName: { default: null },
    tags: { default: null },
    styleRef: { default: null },
    note: { default: null, rendered: false },
    citation: { default: null, rendered: false },
    answerSpace: { default: null, rendered: false }
  }),
  parseHTML: () => [{ tag: "section[data-chalklee-question]" }],
  renderHTML: ({ node }) => ["section", {
    "data-chalklee-question": "", "data-node-id": node.attrs.id,
    ...(node.attrs.category ? { "data-chalklee-category": node.attrs.category } : {})
  }, 0],
  addNodeView: () => ReactNodeViewRenderer(QuestionNodeView, questionNodeViewOptions)
});

const QuestionGroup = Node.create({
  name: "questionGroup",
  group: "block boxQuestion",
  content: "questionMaterial optionGroup? subQuestionList questionAnswer? questionAnalysis? questionSolution*",
  draggable: true,
  isolating: true,
  defining: true,
  addAttributes: () => ({
    ...commonIdAttribute,
    number: { default: { mode: "auto" } },
    category: { default: null },
    sourceBlankId: { default: null },
    score: { default: null },
    difficulty: { default: null },
    typeName: { default: null },
    tags: { default: null },
    styleRef: { default: null },
    note: { default: null, rendered: false },
    citation: { default: null, rendered: false }
  }),
  parseHTML: () => [{ tag: "section[data-chalklee-question-group]" }],
  renderHTML: ({ node }) => ["section", {
    "data-chalklee-question-group": "", "data-node-id": node.attrs.id,
    ...(node.attrs.category ? { "data-chalklee-category": node.attrs.category } : {})
  }, 0],
  addNodeView: () => ReactNodeViewRenderer(QuestionNodeView, questionNodeViewOptions)
});

function regionNode(name: string, content: string, region: string) {
  const defaultLabel = region === "answer" ? "答案" : region === "analysis" ? "解析" : null;
  return Node.create({
    name,
    content,
    isolating: true,
    addAttributes: () => ({
      ...commonIdAttribute,
      styleRef: { default: null },
      // Written by ChalkLee AI and not yet checked: the label says so until the teacher confirms it.
      origin: { default: null, rendered: false },
      runtimeCss: { default: null, rendered: false },
      runtimeLabel: { default: null, rendered: false }
    }),
    parseHTML: () => [{ tag: `section[data-chalklee-region="${region}"]` }],
    addNodeView: () => editableBlockView,
    renderHTML: ({ node }) => ["section", {
      "data-chalklee-region": region,
      "data-node-id": node.attrs.id,
      "data-empty": node.childCount === 0 ? "true" : undefined,
      // The stylesheet adds “（AI）” after the label, unless the paper leaves the marks out (styles/app/question-regions.css).
      "data-label": node.attrs.runtimeLabel ?? defaultLabel,
      "data-origin": node.attrs.origin === "ai" ? "ai" : undefined,
      style: node.attrs.runtimeCss
    }, 0]
  });
}

/** Answer/analysis presentation from the document's own styles, by style reference. */
export type ChalkLeeRegionRuntimeStyles = Record<"questionAnswer" | "questionAnalysis", {
  defaultRef: string;
  styles: Record<string, { css: string | null; label: string }>;
}>;

export function chalkLeeRegionRuntimeAttrs(styles: ChalkLeeRegionRuntimeStyles, type: "questionAnswer" | "questionAnalysis", styleRef: unknown) {
  const set = styles[type];
  return set.styles[typeof styleRef === "string" ? styleRef : set.defaultRef] ?? set.styles[set.defaultRef]
    ?? { css: null, label: type === "questionAnswer" ? "答案" : "解析" };
}

/** Regions added while editing (property toggles, markers, Enter, templates)
 * show exactly like the ones loaded from the file. */
export function chalkLeeRegionStyleTransaction(state: EditorState) {
  const styles = state.doc.attrs.runtimeRegionStyles as ChalkLeeRegionRuntimeStyles | null;
  if (!styles) return null;
  const transaction = state.tr;
  state.doc.descendants((node, position) => {
    if (node.isTextblock) return false;
    if (node.type.name !== "questionAnswer" && node.type.name !== "questionAnalysis") return;
    const { css, label } = chalkLeeRegionRuntimeAttrs(styles, node.type.name, node.attrs.styleRef);
    if (node.attrs.runtimeCss !== css || node.attrs.runtimeLabel !== label) {
      transaction.setNodeMarkup(position, undefined, { ...node.attrs, runtimeCss: css, runtimeLabel: label }, node.marks);
    }
  });
  if (!transaction.docChanged) return null;
  if (state.storedMarks) transaction.setStoredMarks(state.storedMarks);
  return transaction;
}

export const ChalkLeeRegionStyleExtension = Extension.create({
  name: "chalkLeeRegionStyles",
  addProseMirrorPlugins() {
    return [new Plugin({
      key: new PluginKey("chalkLeeRegionStyles"),
      // Inline text cannot create a region or change its style reference.
      appendTransaction: (transactions, _oldState, state) =>
        transactions.some(tr => tr.docChanged && !chalkLeeQuestionBodyEdit(tr)) ? chalkLeeRegionStyleTransaction(state) : null
    })];
  }
});

/**
 * An answer or analysis with nothing written yet shows where to write, like an empty option, and offers
 * ChalkLee AI to write it while the caret is in it.
 */
export const ChalkLeeEmptyRegionExtension = Extension.create({
  name: "chalkLeeEmptyRegions",
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [new Plugin({
      key: new PluginKey("chalkLeeEmptyRegions"),
      props: {
        decorations(state) {
          const decorations: Decoration[] = [];
          const { from, to } = state.selection;
          // These are transient controls. The view asks for them again on
          // every range change, even when the selection hasn't moved.
          const [start, end] = paperViewport(editor)?.bounds(state.doc) ?? [0, state.doc.content.size];
          state.doc.nodesBetween(start, end, (node, position) => {
            if (node.isTextblock) return false;
            if (node.type.name !== "questionAnswer" && node.type.name !== "questionAnalysis") return;
            const first = node.firstChild;
            if (node.childCount === 1 && first?.type.name === "paragraph" && first.content.size === 0 && first.attrs.listType == null) {
              const caret = from > position && to < position + node.nodeSize;
              decorations.push(Decoration.node(position, position + node.nodeSize, { "data-blank": "true", ...(caret ? { "data-caret": "true" } : {}) }));
              const $region = state.doc.resolve(position);
              let questionId: string | null = null;
              for (let depth = $region.depth; depth > 0 && !questionId; depth--) {
                const ancestor = $region.node(depth);
                if (ancestor.type.name === "question" || ancestor.type.name === "questionGroup") questionId = String(ancestor.attrs.id ?? "") || null;
              }
              const part = node.type.name === "questionAnswer" ? "answer" : "analysis";
              if (questionId) {
                // After the empty line, so the line stays the region's first child.
                decorations.push(Decoration.widget(position + node.nodeSize - 1, () => chalkLeeRegionAssistantWidget(questionId, part), {
                  side: 1, ignoreSelection: true, stopEvent: () => true, key: `region-assistant-${questionId}-${part}`
                }));
              }
            }
            return false;
          });
          return DecorationSet.create(state.doc, decorations);
        }
      }
    })];
  }
});

const QuestionStem = regionNode("questionStem", "questionBlock+", "stem");
const QuestionMaterial = regionNode("questionMaterial", "questionBlock+", "material");
const QuestionAnswer = regionNode("questionAnswer", "questionBlock*", "answer");
const QuestionAnalysis = regionNode("questionAnalysis", "questionBlock*", "analysis");

const OptionGroup = Node.create({
  name: "optionGroup",
  content: "option*",
  isolating: true,
  addAttributes: () => ({
    ...commonIdAttribute,
    layout: { default: "auto" },
    styleRef: { default: null },
    runtimeMarker: { default: null, rendered: false }
  }),
  parseHTML: () => [{ tag: "section[data-chalklee-options]" }],
  renderHTML: ({ node }) => ["section", {
    "data-chalklee-options": "",
    "data-layout": node.attrs.layout,
    "data-node-id": node.attrs.id
  }, 0],
  addNodeView: () => ({ node }) => chalkLeeOptionGroupNodeView(node)
});

const Option = Node.create({
  name: "option",
  content: "questionBlock+",
  isolating: true,
  addAttributes: () => ({
    ...commonIdAttribute,
    label: { default: "" },
    runtimeAuthoringSource: { default: null, rendered: false },
    styleRef: { default: null },
    runtimeMarker: { default: null, rendered: false }
  }),
  parseHTML: () => [{ tag: "div[data-chalklee-option]" }],
  renderHTML: ({ node }) => ["div", {
    "data-chalklee-option": "",
    "data-label": node.attrs.label,
    "data-node-id": node.attrs.id
  }, 0],
  addNodeView: () => ({ node }) => chalkLeeOptionNodeView(node)
});

const SubQuestionList = Node.create({
  name: "subQuestionList",
  content: "question+",
  isolating: true,
  addAttributes: () => ({ id: { default: null } }),
  parseHTML: () => [{ tag: "section[data-chalklee-subquestions]" }],
  renderHTML: ({ node }) => ["section", { "data-chalklee-subquestions": "", "data-node-id": node.attrs.id }, 0]
});

export const chalkLeeStructuralExtensions = [
  Question,
  QuestionGroup,
  QuestionStem,
  QuestionMaterial,
  QuestionAnswer,
  QuestionAnalysis,
  OptionGroup,
  Option,
  SubQuestionList,
  ChalkLeeQuestionSolutionNode
];

/** Typing or erasing text within a single text block cannot add an ID or
 * change the last block. A picture resized in place also keeps its original ID. */
function preservesIdsAndTail(transaction: Transaction) {
  if (chalkLeeExistingPictureEdit(transaction)) return true;
  if (removedPaperQuestions(transaction)) {
    const last = transaction.doc.lastChild;
    return Boolean(last && !needsTrailingEditingParagraph(last.type.name));
  }
  return transaction.steps.every((step, index) => {
    if (step instanceof QuestionNumberStep || step instanceof AttrStep && step.attr === "number") return true;
    if (!(step instanceof ReplaceStep) || step.slice.openStart || step.slice.openEnd ||
        step.slice.content.content.some(node => !node.isText)) return false;
    const from = transaction.docs[index].resolve(step.from);
    return from.parent.isTextblock && step.to <= from.end();
  });
}

export const ChalkLeeStableIdExtension = Extension.create({
  name: "chalkLeeStableIds",
  addProseMirrorPlugins() {
    const verified = new WeakSet<ProseMirrorNode>();
    return [new Plugin({
      key: new PluginKey("chalkLeeStableIds"),
      // Check a virtual document before its first input. Missing or duplicate
      // IDs and an unfinished tail still take the regular repair path.
      state: {
        init: (_, state) => {
          const doc = state.doc;
          if (paperViewport(this.editor) && doc.lastChild && !needsTrailingEditingParagraph(doc.lastChild.type.name)) {
            const seen = new Set<string>();
            let valid = true;
            doc.descendants(node => {
              if (!valid) return false;
              if (!node.type.spec.attrs?.id) return;
              const id = node.attrs.id;
              if (typeof id !== "string" || !id || seen.has(id)) valid = false;
              else seen.add(id);
            });
            if (valid) verified.add(doc);
          }
          return null;
        },
        apply: () => null
      },
      // Numbering, heading context and stripes need the same range before
      // plugins calculate their decorations, including for appended repairs.
      filterTransaction(transaction) {
        carryPaperRange(transaction.before, transaction.doc);
        return true;
      },
      appendTransaction(transactions, oldState, newState) {
        if (!transactions.some((transaction) => transaction.docChanged)) return null;
        if (verified.has(oldState.doc) && transactions.every(preservesIdsAndTail)) {
          verified.add(newState.doc);
          return null;
        }
        const seen = new Set<string>();
        const repair = newState.tr;
        newState.doc.descendants((node, position) => {
          if (!node.type.spec.attrs?.id) return;
          const currentId = typeof node.attrs.id === "string" ? node.attrs.id : "";
          if (currentId && !seen.has(currentId)) {
            seen.add(currentId);
            return;
          }
          const nextId = `node_${crypto.randomUUID()}`;
          seen.add(nextId);
          repair.setNodeMarkup(position, undefined, { ...node.attrs, id: nextId }, node.marks);
        });
        const lastNode = repair.doc.lastChild;
        if (!lastNode || (!hasFollowingPaperBlocks(oldState.doc) && needsTrailingEditingParagraph(lastNode.type.name))) {
          repair.insert(repair.doc.content.size, newState.schema.nodes.paragraph.create({ id: `node_${crypto.randomUUID()}` }));
        }
        // Administrative ID/tail repairs must not clear formatting at an empty caret.
        if (repair.docChanged && newState.storedMarks) repair.setStoredMarks(newState.storedMarks);
        verified.add(repair.doc);
        return repair.docChanged ? repair : null;
      }
    })];
  }
});

export const ChalkLeeQuestionOutsideKeyboardExtension = Extension.create({
  name: "chalkLeeQuestionOutsideKeyboard",
  priority: 1_000,
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const transaction = this.editor.state.tr;
        if (!insertChalkLeeParagraphAtGap(transaction)) return false;
        this.editor.view.dispatch(transaction.scrollIntoView());
        return true;
      }
    };
  }
});

export function insertChalkLeeParagraphAtGap(transaction: Transaction) {
  const selection = transaction.selection;
  if (!(selection instanceof GapCursor) || selection.$from.parent.type.name !== "doc") return false;
  const paragraph = transaction.doc.type.schema.nodes.paragraph.create({ id: `node_${crypto.randomUUID()}` });
  const position = selection.from;
  transaction.insert(position, paragraph);
  transaction.setSelection(TextSelection.create(transaction.doc, position + 1));
  return true;
}

function needsTrailingEditingParagraph(name: string) {
  return name === "question"
    || name === "answerLines"
    || name === "questionGroup"
    || name === "table"
    || name === "image"
    || name === "graphic"
    || name === "blockMath"
    || name === "box"
    || name === "pageBreak"
    || name === "divider";
}
