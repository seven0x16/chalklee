import type { ChalkLeeAnswerBracketPlace } from "@chalklee/format";
import { courseQuestionTypeName } from "../questionBank/questionTypes";

/** Where a paper prints the bracket its choice and 判断 questions are answered in; `stem`, where the words have it, writes nothing. */
export type ChalkLeeAnswerBracketChoice = "stem" | ChalkLeeAnswerBracketPlace;
export const CHALKLEE_ANSWER_BRACKET_PLACES: ReadonlyArray<{ id: ChalkLeeAnswerBracketChoice; name: string }> = [
  { id: "stem", name: "题干后" }, { id: "right", name: "靠右" }, { id: "beforeNumber", name: "题号前" }
];
export const isChalkLeeAnswerBracketPlace = (value: unknown): value is ChalkLeeAnswerBracketPlace => value === "right" || value === "beforeNumber";

/** How wide a bracket can be made, in characters of room inside it. */
export const CHALKLEE_ANSWER_BRACKET_WIDTHS = [1, 1.5, 2, 2.5, 3, 4, 5, 6] as const;
/** The room in one printed before the number when the paper does not say: for a letter, the same on every question. */
export const CHALKLEE_ANSWER_BRACKET_WIDTH = 2;
/** What stands for one thing that is not text in a line's words: a picture, or anything read as part of the sentence. */
export const ANSWER_BRACKET_PICTURE = "\uE000", ANSWER_BRACKET_INLINE = "\uFFFC";

/** A question as its bracket is looked for: each line of its stem, one character for every inline thing. */
export interface AnswerBracketQuestion {
  lines: readonly string[];
  /** The stem has a line to fill in. */
  blank: boolean;
  /** A bracket stands where it cannot be moved from: in a formula or a table. */
  fixed: boolean;
}
export interface AnswerBracketSpot {
  line: number;
  /** The spaces before it, which go with it, then the bracket itself. */
  gap: number; from: number; to: number;
  /** A letter or mark typed in it; "" for none. */
  answer: string;
}

const EMPTY = /[（(][\s\u3000]*[)）]/g;
/** The empty answer brackets written in a line, such as （　　）, where they stand in its words. */
export const chalkLeeEmptyAnswerBrackets = (text: string) =>
  [...text.matchAll(EMPTY)].map(match => ({ from: match.index!, to: match.index! + match[0].length }));
const FILLED = /[（(][\s\u3000]*([A-H](?:[\s\u3000、，,]*[A-H]){0,3}|[√×✓✗✔✘])[\s\u3000]*[)）]/g;
const WRITTEN_IN_TEX = /[（(]\s*(?:\\q?quad\s*)+[)）]/;
const ENDS = new RegExp(`^[\\s\\u3000]*[。．.，,；;：:？?！!]*[\\s\\u3000${ANSWER_BRACKET_PICTURE}]*`);
/** ①…②… after the bracket are the statements to choose from: the question itself ends with the bracket. */
const STATEMENTS = /^[①-⑳⑴-⒇]/;

/** A formula or cell with a bracket to answer in, as `M∩N=(\quad)`. */
export const answerBracketWritten = (text: string) => WRITTEN_IN_TEX.test(text) || /[（(][\s\u3000]*[)）]/.test(text);

/** The bracket a question is answered in, and whether it ends what is asked; "fixed" for several or one in a formula. */
function spotOf({ lines, fixed }: AnswerBracketQuestion): { spot: AnswerBracketSpot; ends: boolean; endsLine: boolean } | "fixed" | null {
  const found = (pattern: RegExp) => lines.flatMap((text, line) => [...text.matchAll(pattern)].map(match => {
    const from = match.index!, to = from + match[0].length;
    const after = text.slice(to).replace(ENDS, "");
    return { line, gap: from - /[\s\u3000]*$/.exec(text.slice(0, from))![0].length, from, to, answer: match[1]?.replace(/[\s\u3000]+/g, "") ?? "",
      endsLine: !after, ends: !after || STATEMENTS.test(after) };
  }));
  const empty = found(EMPTY);
  if (fixed || empty.length > 1 || lines.some(text => WRITTEN_IN_TEX.test(text))) return "fixed";
  const one = empty[0] ?? found(FILLED).filter(match => match.ends).at(-1);
  if (!one) return null;
  const { ends, endsLine, ...spot } = one;
  return { spot, ends, endsLine };
}

/** English sentences, where a line marks the gap in the words and the letter chosen goes in the bracket before the number. */
const mostlyEnglish = (lines: readonly string[]) => {
  const words = lines.join(" ");
  return (words.match(/[A-Za-z]{2,}/g)?.length ?? 0) > (words.match(/[\u4e00-\u9fff]/g)?.length ?? 0);
};

/**
 * The bracket a choice or 判断 question is answered in, for a paper that prints them at `place`: `spot`, the one in its
 * words, or null for one only drawn, before the number of a question written without any. `moves` is false for one that
 * stays where its words have it: all of them at `stem`, and one inside a sentence. Null for a question with none to
 * print: it has several or one in a formula or a table, or it is a Chinese question with a line for the answer.
 */
export function chalkLeeAnswerBracketOf(question: AnswerBracketQuestion, place: ChalkLeeAnswerBracketChoice): { spot: AnswerBracketSpot | null; moves: boolean } | null {
  const found = spotOf(question);
  if (found === "fixed") return null;
  if (found) return { spot: found.spot, moves: place === "right" ? found.endsLine : place === "beforeNumber" && found.ends };
  return place !== "beforeNumber" || question.blank && !mostlyEnglish(question.lines) ? null : { spot: null, moves: true };
}

/** Whether a question is answered in a bracket: one with choices of its own, or a 判断题. */
export const chalkLeeAnsweredInBracket = (hasOptions: boolean, type: string | null | undefined) =>
  hasOptions || Boolean(type && courseQuestionTypeName(type, null) === "判断题");

/** The room some text takes inside a bracket, in characters. */
export const chalkLeeAnswerBracketRoom = (text: string) =>
  [...text].reduce((sum, letter) => sum + (letter === "\u3000" ? 1 : letter === "\u2002" ? .5 : /\s/.test(letter) ? .25 : .7), 0);

/** A bracket with `width` characters of room inside, to the nearest half, and the answer typed in it in the middle. */
export function chalkLeeAnswerBracketText(answer: string, width: number) {
  const room = (characters: number) => { const halves = Math.max(0, Math.round(characters * 2)); return "\u3000".repeat(halves >> 1) + "\u2002".repeat(halves % 2); };
  if (!answer) return `（${room(width)}）`;
  const side = room(Math.max(.5, (width - chalkLeeAnswerBracketRoom(answer)) / 2));
  return `（${side}${answer}${side}）`;
}

type Json = { type: string; attrs?: Record<string, any>; text?: string; marks?: unknown[]; content?: Json[] };
const inside = (node: Json, test: (node: Json) => boolean): boolean => test(node) || (node.content ?? []).some(child => inside(child, test));
const words = (node: Json): string => node.type === "text" ? node.text ?? "" : node.type === "hardBreak" ? "\n"
  : node.type === "imageInline" ? ANSWER_BRACKET_PICTURE : ANSWER_BRACKET_INLINE;

/** Whether a stem has a bracket where it cannot be moved from: in a formula or a table. */
const fixedIn = (blocks: readonly Json[]) => blocks.some(block => inside(block, node => /^(mathInline|blockMath)$/.test(node.type) ? answerBracketWritten(String(node.attrs?.latex ?? ""))
  : node.type === "table" && inside(node, cell => cell.type === "text" && answerBracketWritten(cell.text ?? ""))));

/** The room a teacher types in a bracket to answer in: （　　）. */
const ROOM = "\u3000\u3000";

/**
 * A stem's blocks with the room a teacher types in the one empty bracket its words have to answer in, where they leave
 * it less than a character, as words read from a picture lose the spaces of （　　）; null where there is nothing to give.
 */
export function chalkLeeAnswerBracketRoomed(stemBlocks: readonly unknown[]): Json[] | null {
  const blocks = structuredClone(stemBlocks) as Json[];
  const lines = blocks.flatMap((block, index) => block.type === "paragraph" ? [{ index, text: (block.content ?? []).map(words).join("") }] : []);
  const found = chalkLeeAnswerBracketOf({ lines: lines.map(line => line.text), blank: false, fixed: fixedIn(blocks) }, "stem");
  if (!found?.spot || found.spot.answer) return null;
  const { spot } = found, { index, text } = lines[spot.line];
  if (chalkLeeAnswerBracketRoom(text.slice(spot.from + 1, spot.to - 1)) >= 1) return null;
  let at = 0, given = false;
  blocks[index].content = (blocks[index].content ?? []).map(node => {
    const start = at;
    at += node.type === "text" ? node.text!.length : 1;
    // A bracket written in one piece of text, as it is read.
    if (given || node.type !== "text" || start > spot.from || at < spot.to) return node;
    given = true;
    return { ...node, text: node.text!.slice(0, spot.from - start + 1) + ROOM + node.text!.slice(spot.to - start - 1) };
  });
  return given ? blocks : null;
}

/**
 * A saved question's stem as a paper prints it that has its brackets at `place`, `width` characters wide: the bracket
 * made as wide in its words, or taken out of them when it is printed elsewhere, as `moved`, whose `block` tells which of
 * the stem's blocks ended in it, -1 for none. Null when it prints as written.
 */
export function chalkLeeAnswerBracketPrinted(stem: { content?: unknown[] }, place: ChalkLeeAnswerBracketChoice, width?: number): { content: Json[]; moved: { text: string; block: number } | null } | null {
  const blocks = structuredClone(stem.content ?? []) as Json[];
  const lines = blocks.flatMap((block, index) => block.type === "paragraph" ? [{ index, text: (block.content ?? []).map(words).join("") }] : []);
  const found = chalkLeeAnswerBracketOf({
    lines: lines.map(line => line.text),
    blank: blocks.some(block => inside(block, node => node.type === "blank")),
    fixed: fixedIn(blocks)
  }, place);
  if (!found || !found.moves && !width) return null;
  const { spot, moves } = found;
  const shown = place === "beforeNumber" && moves ? width ?? CHALKLEE_ANSWER_BRACKET_WIDTH : width;
  if (!spot) return { content: blocks, moved: { text: chalkLeeAnswerBracketText("", shown!), block: -1 } };
  const { index, text: line } = lines[spot.line], block = blocks[index], from = moves ? spot.gap : spot.from;
  const text = shown ? chalkLeeAnswerBracketText(spot.answer, shown) : line.slice(spot.from, spot.to);
  let at = 0, put = moves ? "" : text;
  block.content = (block.content ?? []).flatMap(node => {
    const start = at, size = node.type === "text" ? node.text!.length : 1;
    at += size;
    if (at <= from || start >= spot.to) return [node];
    const left = node.type === "text" ? node.text!.slice(0, Math.max(0, from - start)) + put + node.text!.slice(Math.min(size, Math.max(0, spot.to - start))) : "";
    put = "";
    return left ? [{ ...node, text: left }] : [];
  });
  return { content: blocks, moved: moves ? { text, block: index } : null };
}

/**
 * A stem's blocks with `letters` written in the bracket its words have, between its spaces, carrying `marks` of their
 * own; null for a stem without one bracket of nothing but spaces in its words.
 */
export function chalkLeeAnswerBracketFilled(stemBlocks: readonly unknown[], letters: string, marks: readonly Json[]): Json[] | null {
  const blocks = structuredClone(stemBlocks) as Json[];
  const lines = blocks.flatMap((block, index) => block.type === "paragraph" ? [{ index, text: (block.content ?? []).map(words).join("") }] : []);
  const found = chalkLeeAnswerBracketOf({
    lines: lines.map(line => line.text), blank: false,
    fixed: blocks.some(block => inside(block, node => /^(mathInline|blockMath)$/.test(node.type) && answerBracketWritten(String(node.attrs?.latex ?? ""))))
  }, "stem");
  if (!found?.spot || found.spot.answer) return null;
  const { spot } = found, { index, text } = lines[spot.line], block = blocks[index];
  const written = text.slice(spot.from, spot.to), inner = written.slice(1, -1);
  // As wide as it was, and wide enough for the letters with half a character on each side.
  const room = Math.max(chalkLeeAnswerBracketRoom(inner), chalkLeeAnswerBracketRoom(letters) + 1);
  const filled = chalkLeeAnswerBracketText(letters, room), at = filled.indexOf(letters);
  const before = written[0] + filled.slice(1, at), after = filled.slice(at + letters.length, -1) + written.at(-1);
  let offset = 0, put = true;
  block.content = (block.content ?? []).flatMap(node => {
    const start = offset, size = node.type === "text" ? node.text!.length : 1;
    offset += size;
    if (offset <= spot.from || start >= spot.to) return [node];
    const head = node.text!.slice(0, Math.max(0, spot.from - start)), tail = node.text!.slice(Math.min(size, Math.max(0, spot.to - start)));
    const own = (value: string) => value ? [{ ...node, text: value }] : [];
    const parts = [...own(head), ...(put ? [...own(before), { ...node, text: letters, marks: [...node.marks as Json[] ?? [], ...marks] }, ...own(after)] : []), ...own(tail)];
    put = false;
    return parts;
  });
  return blocks;
}
