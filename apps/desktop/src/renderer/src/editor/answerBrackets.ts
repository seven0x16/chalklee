import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode, ResolvedPos } from "@tiptap/pm/model";
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import {
  ANSWER_BRACKET_INLINE, ANSWER_BRACKET_PICTURE, answerBracketWritten, CHALKLEE_ANSWER_BRACKET_WIDTH, chalkLeeAnswerBracketOf, chalkLeeAnswerBracketRoom, chalkLeeAnswerBracketText, chalkLeeAnsweredInBracket,
  isChalkLeeAnswerBracketPlace, type ChalkLeeAnswerBracketChoice
} from "../../../shared/document/answerBracket";
import { chalkLeeBlankAnswers, chalkLeeBracketAnswer, chalkLeeStemBlanks } from "../../../shared/document/answersInStem";
import { blockDecorationSet } from "./blockDecorations";
import type { ChalkLeeEditorLayout } from "./layoutAppearance";
import { chalkLeeInlineProseEdit } from "./paragraphEdits";
import { onlyQuestionNumbersChanged } from "./questionNumberStep";
import { chalkLeeQuestionTypeMark, chalkLeeQuestionTypeMarks } from "./questionTypeMarks";
import { insertChalkLeeChoiceBracket } from "./answerBracketInsertion";

/**
 * Where the paper prints the bracket its choice and 判断 questions are answered in, and the room inside it when it is
 * the same on every question; `inStem`, the teacher's answers printed in the brackets and on the lines to fill in.
 */
interface Printing { place: ChalkLeeAnswerBracketChoice; width?: number; inStem?: boolean }
/** Null for a paper that prints each bracket where and as it is written, and the answers under the questions. */
function chalkLeeAnswerBracketPrinting(doc: ProseMirrorNode): Printing | null {
  const layout = doc.attrs.runtimeLayout as ChalkLeeEditorLayout | null, place = layout?.answerBracket, width = layout?.answerBracketWidth;
  const inStem = layout?.answersInStem ? { inStem: true } : {};
  return isChalkLeeAnswerBracketPlace(place) ? { place, width, ...inStem } : width ? { place: "stem", width, ...inStem } : inStem.inStem ? { place: "stem", inStem: true } : null;
}

/** A question's bracket, placed from the question's start. */
interface Drawn {
  /** The answer typed in it; "" for none. */
  answer: string;
  /** Printed elsewhere than its words have it. */
  moves: boolean;
  /** The bracket in the stem's words with the spaces before it; null for one that is only drawn. */
  words: { gap: number; from: number; to: number; lineEnd: number; paragraph: [number, number]; split: boolean; afterPicture: boolean } | null;
  /** The stem opens with a line of text, which the bracket before the number is drawn from; else it stands by the number itself. */
  onLine: boolean;
}

const inlineWords = (line: ProseMirrorNode) => line.textBetween(0, line.content.size, undefined, leaf =>
  leaf.type.name === "hardBreak" ? "\n" : leaf.type.name === "imageInline" ? ANSWER_BRACKET_PICTURE : ANSWER_BRACKET_INLINE);

function read(question: ProseMirrorNode, place: ChalkLeeAnswerBracketChoice, adds: boolean): Drawn | null {
  const stem = question.firstChild;
  if (stem?.type.name !== "questionStem") return null;
  const lines: Array<{ start: number; text: string; node: ProseMirrorNode }> = [];
  stem.forEach((node, offset) => { if (node.type.name === "paragraph") lines.push({ start: offset + 3, text: inlineWords(node), node }); });
  let blank = false, fixed = false;
  stem.descendants((node, _position, parent) => {
    if (node.type.name === "blank") blank = true;
    if (node.type.name === "mathInline" || node.type.name === "blockMath") fixed ||= answerBracketWritten(String(node.attrs.latex ?? ""));
    else if (node.type.name === "tableCell" || parent?.type.name === "tableCell") fixed ||= answerBracketWritten(node.textContent);
  });
  const found = chalkLeeAnswerBracketOf({ lines: lines.map(line => line.text), blank, fixed }, place);
  if (!found || !found.spot && !adds) return null;
  const { spot, moves } = found;
  const first = stem.firstChild;
  const onLine = first?.type.name === "paragraph" && (stem.childCount > 1 || first.childCount > 0);
  if (!spot) return { answer: "", moves, words: null, onLine };
  const { start, text, node } = lines[spot.line], lineBreak = text.indexOf("\n", spot.to);
  let parts = 0;
  node.nodesBetween(spot.from, spot.to, () => { parts++; });
  return { answer: spot.answer, moves, onLine,
    words: { gap: start + spot.gap, from: start + spot.from, to: start + spot.to, lineEnd: start + (lineBreak < 0 ? text.length : lineBreak),
      paragraph: [start - 1, start - 1 + node.nodeSize], split: parts > 1, afterPicture: text[spot.from - 1] === ANSWER_BRACKET_PICTURE } };
}

// A question is read once for each way it can print: typing in one leaves the rest of a book as they were.
const readings = new WeakMap<ProseMirrorNode, Map<string, Drawn | null>>();
function readingOf(question: ProseMirrorNode, place: ChalkLeeAnswerBracketChoice, adds: boolean) {
  let known = readings.get(question);
  if (!known) readings.set(question, known = new Map());
  const key = `${place}${adds}`;
  if (!known.has(key)) known.set(key, read(question, place, adds));
  return known.get(key) ?? null;
}

const em = (value: number) => `${Math.round(value * 1000) / 1000}em`;

/** The letter spacing that leaves a bracket `width` characters of room inside, whatever spaces or letters were typed in it; none for one as it is written. */
const evenSpacing = (text: string, width?: number) => width ? (width - chalkLeeAnswerBracketRoom(text.slice(1, -1))) / (text.length - 1) : 0;

/**
 * How a bracket is drawn `width` wide. At the right end the blank half a full-width ） has after its curve goes past the
 * end. The spacing after its last character is no room in it: the teacher's letters are put in the middle without it.
 */
const drawnStyle = (text: string, width: number | undefined, atRight: boolean) => {
  const spacing = evenSpacing(text, width);
  return `letter-spacing:${em(spacing)};margin-right:${em(-spacing - (atRight && text.endsWith("）") ? .5 : 0))};--chalklee-answer-bracket-trail:${em(spacing)}`;
};

/** The room a bracket is drawn with that the teacher's `letters` are printed in: half a character on each side of them, however narrow it is typed. */
const roomFor = (written: string, width: number | undefined, letters: string | null) =>
  letters ? Math.max(width ?? chalkLeeAnswerBracketRoom(written.slice(1, -1)), chalkLeeAnswerBracketRoom(letters) + 1) : width;

const span = (className: string, text?: string, style?: string) => {
  const element = document.createElement("span");
  element.className = className;
  if (style) element.setAttribute("style", style);
  element.contentEditable = "false";
  // Drawn by the style sheet: text of the page itself would be measured, found and copied as the question's words.
  if (text !== undefined) element.dataset.bracket = text;
  return element;
};

// An inline picture or formula can extend below the bracket. Only the distance
// below its text needs tracking, independent of scrolling, zoom and horizontal moves.
let bracketDepths: ResizeObserver | undefined;
function watchBracketDepth(depth: HTMLElement) {
  if (typeof ResizeObserver === "undefined") return;
  bracketDepths ??= new ResizeObserver(entries => {
    for (const { target, contentRect } of entries) {
      target.parentElement?.style.setProperty("--chalklee-bracket-depth", contentRect.height ? `${contentRect.height}px` : "");
    }
  });
  bracketDepths.observe(depth);
}

/** Keeps a bracket's room at the end of its line and marks the line's right end; `drawn` shows it there too, with `letters` in it. */
const roomWidget = (text: string, style: string, drawn: boolean, letters: string | null) => () => {
  const holder = span("chalklee-answer-bracket-end");
  const depth = span("chalklee-answer-bracket-depth");
  holder.append(...["room", ...(drawn ? ["right"] : [])].map(name => {
    const element = span(`chalklee-answer-bracket-${name}`, text, style);
    if (name === "right" && letters) element.dataset.answerInBracket = letters;
    return element;
  }), span("chalklee-answer-bracket-edge"), depth);
  watchBracketDepth(depth);
  return holder;
};

/**
 * The bracket before the number with the teacher's `letters` in it, over the one drawn there: the same brackets and
 * room, only the letters showing.
 */
const frontLetters = (letters: string, room: number) => {
  const text = chalkLeeAnswerBracketText(letters, room), at = text.indexOf(letters);
  const holder = span("chalklee-answer-in-bracket-front");
  holder.style.setProperty("--chalklee-answer-bracket-spacing", em(evenSpacing(text, room)));
  const part = (value: string, shown: boolean) => { const element = document.createElement(shown ? "b" : "i"); element.textContent = value; return element; };
  holder.append(part(text.slice(0, at), false), part(letters, true), part(text.slice(at + letters.length), false));
  return holder;
};

/** A question's own answer and where it is. */
function answerOf(question: ProseMirrorNode, position: number) {
  let found: { node: ProseMirrorNode; position: number } | null = null;
  question.forEach((part, offset) => { if (!found && part.type.name === "questionAnswer") found = { node: part, position: position + 1 + offset }; });
  return found as { node: ProseMirrorNode; position: number } | null;
}

/** The answer under a question is printed in it instead: it shows again only while the caret is at it (`openedAnswer`). */
const answerAway = (answer: { node: ProseMirrorNode; position: number }) =>
  Decoration.node(answer.position, answer.position + answer.node.nodeSize, { "data-answer-in-stem": "" }, { answerBracket: "inStem", answerAway: true });

/** A fill-in question's answer on its lines, a part on each, where it parts as the stem has lines. */
function blankAnswers(question: ProseMirrorNode, position: number, answer: { node: ProseMirrorNode; position: number }): Decoration[] {
  const stem = question.firstChild;
  if (stem?.type.name !== "questionStem") return [];
  const lines: number[] = [];
  stem.descendants((node, at) => { if (node.type.name === "blank") lines.push(position + 2 + at); });
  const parts = lines.length ? chalkLeeBlankAnswers(answer.node.toJSON(), lines.length) : null;
  if (!parts) return [];
  return [...lines.map((at, index) => Decoration.node(at, at + 1, {
    // What the line shows, as it is told apart from what it showed before.
    "data-answer-in-blank": parts[index].map(node => node.type === "text" ? node.text : `$${node.attrs?.latex ?? ""}$`).join("")
  }, { answerBracket: "inStem", chalkLeeBlankAnswer: parts[index] })), answerAway(answer)];
}

function bracketDecorations(doc: ProseMirrorNode, state: EditorState | null, { place, width, inStem }: Printing, from = 0, to = doc.content.size): Decoration[] {
  const decorations: Decoration[] = [];
  const visit = (question: ProseMirrorNode, position: number, group: { type: string | null; options: boolean } | null) => {
    const own = question.childCount > 1 && question.content.content.some(part => part.type.name === "optionGroup" && part.childCount > 0);
    const type = (state && chalkLeeQuestionTypeMark(state, String(question.attrs.id))?.type) ?? question.attrs.typeName ?? group?.type ?? null;
    if (question.type.name === "questionGroup") {
      question.forEach((part, offset) => {
        if (part.type.name === "subQuestionList") part.forEach((sub, at) => visit(sub, position + offset + at + 2, { type, options: own }));
      });
      return;
    }
    const adds = chalkLeeAnsweredInBracket(own, type);
    const answer = inStem ? answerOf(question, position) : null;
    // A question answered by a letter of the choices its group shares has its bracket moved, and none added.
    if (!adds && !group?.options) {
      if (answer) decorations.push(...blankAnswers(question, position, answer));
      return;
    }
    const drawn = readingOf(question, place, adds);
    if (!drawn) return;
    const { words, moves } = drawn, id = String(question.attrs.id);
    // The teacher's letters in a bracket that has none typed in it.
    const letters = answer && !drawn.answer ? chalkLeeBracketAnswer(answer.node.toJSON()) : null;
    const inBracket = (shown: boolean) => letters && shown ? { "data-answer-in-bracket": letters } : {};
    // Where the letters show, the answer under the question goes: in the bracket in the words, one moved to the right, or one before the number.
    const shown = Boolean(letters) && (!moves ? Boolean(words && !words.split) : place === "beforeNumber" ? drawn.onLine : Boolean(words));
    if (shown) decorations.push(answerAway(answer!));
    if (!moves) {
      if (!words || !width && !letters) return;
      const start = position + words.from, end = position + words.to, written = doc.textBetween(start, end);
      const room = roomFor(written, width, shown ? letters : null);
      if (!room || !width && room === chalkLeeAnswerBracketRoom(written.slice(1, -1))) {
        if (!words.split) decorations.push(Decoration.inline(start, end, { class: "chalklee-answer-in-bracket", ...inBracket(true) }, { answerBracket: "inStem" }));
        return;
      }
      const spacing = drawnStyle(written, room, false);
      // Over several pieces of text, the spacing stops short of the closing one, which takes none after it.
      decorations.push(words.split ? Decoration.inline(start, end - 1, { style: spacing.split(";")[0] }, { answerBracket: "wide" })
        : Decoration.inline(start, end, { class: "chalklee-answer-bracket-wide chalklee-answer-in-bracket", style: spacing, ...inBracket(true) }, { answerBracket: "wide" }));
      return;
    }
    if (words && (place === "beforeNumber" || words.split)) {
      decorations.push(Decoration.inline(position + words.gap, position + words.to, { class: "chalklee-answer-bracket-away" }, { answerBracket: "away" }));
    }
    if (place === "beforeNumber") {
      const room = width ?? CHALKLEE_ANSWER_BRACKET_WIDTH, text = chalkLeeAnswerBracketText(drawn.answer, room);
      decorations.push(Decoration.node(position, position + question.nodeSize, { "data-answer-bracket": drawn.onLine ? "line" : "number", style: `--chalklee-answer-bracket:"${text}";--chalklee-answer-bracket-room:${room}` }, { answerBracket: "question" }));
      if (drawn.onLine) decorations.push(Decoration.widget(position + 3, () => {
        const front = span("chalklee-answer-bracket-front", text, `--chalklee-answer-bracket-spacing:${em(evenSpacing(text, room))}`);
        if (letters) front.append(frontLetters(letters, room));
        return front;
      }, { side: -3, ignoreSelection: true, marks: [], key: `bracket:${id}:${text}:${room}:${letters ?? ""}` }));
      return;
    }
    if (!words) return;
    const written = doc.textBetween(position + words.from, position + words.to), style = drawnStyle(written, roomFor(written, width, shown ? letters : null), true);
    if (!words.split) {
      // Give the native caret a boundary in the text flow after an inline image.
      // Otherwise Chromium draws it at the absolutely positioned opening bracket.
      if (words.afterPicture) decorations.push(Decoration.widget(position + words.from, () => span("chalklee-answer-bracket-caret"),
        { side: 1, ignoreSelection: true, marks: [], key: `bracket-caret:${id}` }));
      // Spaces typed to push the bracket to the right have nothing left to push; one between words and bracket stays.
      if (words.from > words.gap + 1) decorations.push(Decoration.inline(position + words.gap, position + words.from, { class: "chalklee-answer-bracket-away" }, { answerBracket: "spaces" }));
      decorations.push(Decoration.inline(position + words.from, position + words.to, { class: "chalklee-answer-bracket-right", style, ...inBracket(true) }, { answerBracket: "right" }));
    }
    decorations.push(Decoration.node(position + words.paragraph[0], position + words.paragraph[1], { class: "chalklee-answer-bracket-line" }, { answerBracket: "line" }));
    decorations.push(Decoration.widget(position + words.lineEnd, roomWidget(written, style, words.split, letters), {
      side: 1, ignoreSelection: true, marks: [], key: `bracket-end:${id}:${written}:${width ?? ""}:${words.split}:${letters ?? ""}`,
      destroy: holder => { if (holder.lastChild) bracketDepths?.unobserve(holder.lastChild as Element); }
    }));
  };
  const top = (node: ProseMirrorNode, position: number) => {
    if (node.type.name === "box") node.forEach((child, offset) => top(child, position + 1 + offset));
    else if (node.type.name === "question" || node.type.name === "questionGroup") visit(node, position, null);
  };
  doc.forEach((node, position) => { if (position < to && position + node.nodeSize > from) top(node, position); });
  return decorations;
}

export const chalkLeeAnswerBracketDecorations = (doc: ProseMirrorNode, state: EditorState | null = null) => {
  const printing = chalkLeeAnswerBracketPrinting(doc);
  return printing ? blockDecorationSet(doc, bracketDecorations(doc, state, printing)) : DecorationSet.empty;
};

interface BracketState { printing: Printing | null; decorations: DecorationSet }
const bracketsKey = new PluginKey<BracketState>("chalkLeeAnswerBrackets");

/** A right-aligned answer is still editable text. An inline picture dropped
 * on it belongs with the preceding words, never between the parentheses. */
export function pictureBeforeAnswer(state: EditorState, pos: number) {
  const brackets = bracketsKey.getState(state);
  if (brackets?.printing?.place !== "right") return null;
  const [mark] = brackets.decorations.find(pos, pos, spec =>
    spec.answerBracket === "right" || spec.answerBracket === "away" || spec.answerBracket === "spaces");
  if (!mark) return null;
  // Keep the spaces previously used for manual alignment hidden with the bracket.
  const gap = mark.spec.answerBracket === "right" &&
    brackets.decorations.find(mark.from, mark.from, spec => spec.answerBracket === "spaces")[0];
  return (gap || mark).from;
}

const DRAWN = (spec: { answerBracket?: string; key?: string }) => Boolean(spec.answerBracket) || Boolean(spec.key?.startsWith("bracket"));

/** Reads again the one block typed in. */
function retyped(transaction: Transaction, current: DecorationSet, state: EditorState, printing: Printing): DecorationSet {
  const { doc } = transaction;
  let decorations = current.map(transaction.mapping, doc);
  const blocks = new Set<number>();
  transaction.steps.forEach((step, index) => step.getMap().forEach((_from, _to, start) => {
    blocks.add(doc.resolve(Math.min(transaction.mapping.slice(index + 1).map(start), doc.content.size)).before(1));
  }));
  for (const from of blocks) {
    const to = from + doc.nodeAt(from)!.nodeSize;
    const old = decorations.find(from, to, DRAWN).filter(mark => mark.from >= from && mark.to <= to), next = bracketDecorations(doc, state, printing, from, to);
    const same = old.length === next.length && next.every(mark => old.some(before => before.from === mark.from && before.to === mark.to && sameMark(before, mark)));
    if (!same) decorations = decorations.remove(old).add(doc, next);
  }
  return decorations;
}
const sameMark = (a: Decoration, b: Decoration) => a.spec.key === b.spec.key && a.spec.answerBracket === b.spec.answerBracket && attrsOf(a) === attrsOf(b);
const attrsOf = (mark: Decoration) => JSON.stringify((mark as unknown as { type: { attrs?: unknown } }).type.attrs ?? null);

/**
 * What is out of sight where the caret stands: a bracket printed elsewhere, behind which it would look the same as
 * before it, or the spaces that led to one, behind which the bracket itself starts.
 */
function outOfSight(state: EditorState) {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  const at = selection.from;
  const mark = bracketsKey.getState(state)?.decorations.find(at, at, spec => spec.answerBracket === "away" || spec.answerBracket === "spaces").find(found => found.from <= at && at <= found.to);
  return mark ? { from: mark.from, to: mark.to, at, spaces: mark.spec.answerBracket === "spaces" } : null;
}

/** The answer of the question `$at` is in, where it is printed in the question instead of under it. */
function printedAnswer(state: EditorState, $at: ResolvedPos) {
  const decorations = bracketsKey.getState(state)?.decorations;
  let depth = $at.depth;
  while (depth > 0 && $at.node(depth).type.name !== "question") depth--;
  if (!depth || !decorations) return null;
  const start = $at.before(depth), end = $at.after(depth);
  return decorations.find(start, end, spec => spec.answerAway === true).find(mark => mark.from > start && mark.to < end) ?? null;
}

/**
 * The answer printed in its question that the caret has come to, in the answer or in the bracket or line it is printed
 * on. It shows under the question meanwhile, to be changed; anywhere else in the question, the paper stays as printed.
 */
function openedAnswer(state: EditorState) {
  const { selection } = state, { from, to } = selection;
  const answer = printedAnswer(state, selection.$from);
  if (!answer || from >= answer.from && to <= answer.to) return answer;
  const decorations = bracketsKey.getState(state)!.decorations;
  const printed = selection instanceof NodeSelection
    ? decorations.find(from, to, spec => Boolean(spec.chalkLeeBlankAnswer)).some(mark => mark.from === from && mark.to === to)
    : decorations.find(from, to).some(mark => mark.from < from && mark.to > to && printsLetters(mark));
  return printed ? answer : null;
}
const printsLetters = (mark: Decoration) => Boolean((mark as unknown as { type: { attrs?: Record<string, string> } }).type.attrs?.["data-answer-in-bracket"]);

export const ChalkLeeAnswerBracketExtension = Extension.create({
  name: "chalkLeeAnswerBrackets",
  addKeyboardShortcuts() {
    return { "Mod-Shift-k": () => insertChalkLeeChoiceBracket(this.editor.view) };
  },
  addProseMirrorPlugins: () => [new Plugin<BracketState>({
    key: bracketsKey,
    state: {
      init: (_config, state) => ({ printing: chalkLeeAnswerBracketPrinting(state.doc), decorations: chalkLeeAnswerBracketDecorations(state.doc, state) }),
      apply: (transaction, value, before, state) => {
        const printing = transaction.docChanged ? chalkLeeAnswerBracketPrinting(transaction.doc) : value.printing;
        const retypedAs = chalkLeeQuestionTypeMarks(before) !== chalkLeeQuestionTypeMarks(state);
        if (!printing) return value.printing ? { printing, decorations: DecorationSet.empty } : value;
        if (printing.place === value.printing?.place && printing.width === value.printing.width && printing.inStem === value.printing.inStem && !retypedAs) {
          if (!transaction.docChanged || onlyQuestionNumbersChanged(transaction)) return value;
          if (chalkLeeInlineProseEdit(transaction)) return { printing, decorations: retyped(transaction, value.decorations, state, printing) };
        }
        return { printing, decorations: chalkLeeAnswerBracketDecorations(transaction.doc, state) };
      }
    },
    appendTransaction: (_transactions, _before, state) => {
      const hidden = outOfSight(state);
      if (!hidden || hidden.at === hidden.from || hidden.spaces && hidden.at === hidden.to) return null;
      return state.tr.setSelection(TextSelection.create(state.doc, hidden.from)).setStoredMarks(state.storedMarks);
    },
    props: {
      decorations: state => {
        const decorations = bracketsKey.getState(state)?.decorations, opened = decorations && openedAnswer(state);
        return opened ? decorations.add(state.doc, [Decoration.node(opened.from, opened.to, { class: "is-answer-open" })]) : decorations;
      },
      // A click on the letters printed in a bracket is for the answer they come from: the caret goes on in it.
      handleClick: (view, position, event) => {
        if (!view.editable || event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || !(event.target instanceof Element)) return false;
        if (!event.target.closest("[data-answer-in-bracket], .chalklee-answer-bracket-front") || view.dom.closest(".hide-answers, .solutions-at-end")) return false;
        const answer = printedAnswer(view.state, view.state.doc.resolve(position));
        if (!answer) return false;
        view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(answer.to), -1)).scrollIntoView());
        view.focus();
        return true;
      },
      // After a formula there is no text for an input method to write in but the bracket's own: it shows until the words are in.
      handleDOMEvents: {
        compositionstart: view => { if (outOfSight(view.state) && !view.state.selection.$from.nodeBefore?.isText) view.dom.dataset.composingAtBracket = ""; return false; },
        compositionend: view => { delete view.dom.dataset.composingAtBracket; return false; },
        blur: view => { delete view.dom.dataset.composingAtBracket; return false; }
      },
      // The caret stops once at what is out of sight: going on, or deleting the next character, starts behind it.
      handleKeyDown: (view, event) => {
        if (!["ArrowRight", "ArrowLeft", "Delete", "Backspace"].includes(event.key) || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey || event.isComposing) return false;
        const { state } = view, hidden = outOfSight(state);
        if (!hidden) return false;
        const { from, to, at, spaces } = hidden, behind = state.doc.resolve(to), next = behind.nodeAfter;
        const ahead = at === from, past = to + (next?.isText ? 1 : next?.nodeSize ?? 0);
        const move = (selection: Selection | null) => { if (selection) view.dispatch(state.tr.setSelection(selection).scrollIntoView()); return true; };
        if (event.key === "ArrowRight" && ahead) return move(spaces ? TextSelection.create(state.doc, to) : next ? Selection.near(state.doc.resolve(past), 1) : Selection.findFrom(state.doc.resolve(behind.after()), 1));
        if (event.key === "ArrowLeft" && !ahead) return move(TextSelection.create(state.doc, from));
        const cut = event.key === "Backspace" && !ahead ? [from, to] : event.key === "Delete" && ahead && (spaces || next) ? spaces ? [from, to] : [to, past] : null;
        if (!cut) return false;
        view.dispatch(state.tr.delete(cut[0], cut[1]).scrollIntoView());
        return true;
      }
    }
  })]
});
