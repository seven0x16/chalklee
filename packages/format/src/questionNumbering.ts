import type { ChalkLeeBoxFrame, ChalkLeeBoxStyle, ChalkLeeQuestionNumbering } from "./types";

export type ChalkLeeQuestionNumberStyle = NonNullable<ChalkLeeQuestionNumbering["style"]>;

/** Question numbers with every choice made, so screen, print and Word write them the same. */
export type ChalkLeeQuestionNumberLook = {
  style: ChalkLeeQuestionNumberStyle;
  subStyle: NonNullable<ChalkLeeQuestionNumbering["subStyle"]>;
  fontWeight: "normal" | "bold";
  color: string;
  frame: boolean;
};

/** Numbers are deep blue unless the document picks a colour: in colour they match the answer and analysis labels,
 * in black and white they print almost black. question-numbers.css uses the same colour. */
export const CHALKLEE_QUESTION_NUMBER_COLOR = "#113264";

export function chalkLeeQuestionNumberLook(numbering: ChalkLeeQuestionNumbering | undefined): ChalkLeeQuestionNumberLook {
  return {
    style: numbering?.style ?? "dot",
    subStyle: numbering?.subStyle ?? "paren",
    fontWeight: numbering?.fontWeight ?? "bold",
    color: numbering?.color ?? CHALKLEE_QUESTION_NUMBER_COLOR,
    frame: numbering?.frame ?? false
  };
}

/**
 * The width a question number takes before the stem, in points: the stem starts here and its later lines line up
 * with it. The paper's question-numbers.css uses the same widths.
 */
export function chalkLeeQuestionNumberSlotPt(numbering: ChalkLeeQuestionNumbering | undefined): number {
  const look = chalkLeeQuestionNumberLook(numbering);
  if (look.frame || look.style === "paren") return 22;
  return look.style === "comma" ? 21 : 18;
}

/** Circled numbers exist for 1 to 50 only. */
export const CHALKLEE_CIRCLED_NUMBER_MAX = 50;

export function chalkLeeCircledNumber(value: number): string | null {
  if (!Number.isInteger(value) || value < 1 || value > CHALKLEE_CIRCLED_NUMBER_MAX) return null;
  const code = value <= 20 ? 0x2460 + value - 1 : value <= 35 ? 0x3251 + value - 21 : 0x32b1 + value - 36;
  return String.fromCodePoint(code);
}

/** A number written in a style; a circled number past ㊿ is written as "51.". */
export function chalkLeeQuestionNumberText(style: ChalkLeeQuestionNumberStyle, value: number): string {
  switch (style) {
    case "comma": return `${value}、`;
    case "paren": return `(${value})`;
    case "circle": return chalkLeeCircledNumber(value) ?? `${value}.`;
    case "plain": return String(value);
    default: return `${value}.`;
  }
}

/**
 * The number a teacher's own label stands for, when it is only a number in one of the ways numbers are written:
 * "3", "3.", "3、", "(3)", "（3）" or "③". Null for labels with letters or words, such as "例1" or "A1".
 */
export function chalkLeeQuestionLabelValue(label: string): number | null {
  const written = label.trim();
  const digits = written.match(/^[(（]?\s*(\d{1,4})\s*[)）]?\s*[.．、]?$/);
  if (digits && (/^[(（]/.test(written) === /[)）]\s*[.．、]?$/.test(written))) return Number(digits[1]);
  for (let value = 1; value <= CHALKLEE_CIRCLED_NUMBER_MAX; value += 1) if (chalkLeeCircledNumber(value) === written) return value;
  return null;
}

/**
 * The number a question prints. A teacher's own number that is only a number follows the style, however it was
 * typed; one with letters or words, such as "例1", is printed as written.
 */
export function chalkLeeQuestionLabelText(style: ChalkLeeQuestionNumberStyle, label: string): string {
  const value = chalkLeeQuestionLabelValue(label);
  return value === null ? label.trim() : chalkLeeQuestionNumberText(style, value);
}

/**
 * How a teacher names a question by its number: 第 3 题 (题组 3 for a group), the number read however it was typed,
 * "(3)" or "③"; a number with words in it names the question by itself, as 例1, 【变式1-1】 and A1 do.
 */
export function chalkLeeQuestionNumberName(label: string, group = false): string {
  const written = label.trim();
  if (/[\p{Script=Han}【】]/u.test(written) || /^[A-Za-z]+\d/.test(written)) return written;
  const value = chalkLeeQuestionLabelValue(written);
  const shown = value === null ? written : String(value);
  return group ? `题组 ${shown}` : `第 ${shown} 题`;
}

type CountedNode = {
  type?: string;
  attrs?: { id?: unknown; number?: { mode?: string } | null; styleRef?: unknown; label?: unknown; runtimeFrame?: unknown; category?: unknown } | null;
};

/** A question group whose subquestions take the paper's numbers: it shows no number and takes none itself. */
export const chalkLeeGroupContinuesNumbers = (node: CountedNode) => node.type === "questionGroup" && node.attrs?.number?.mode === "continue";

/** A document's box styles, enough to tell which boxes their title numbers. */
export type ChalkLeeFrameNumberSource = {
  boxStyles?: Readonly<Record<string, ChalkLeeBoxStyle | undefined>>;
  defaults?: { boxStyleRef?: string };
};

/**
 * The frame that numbers a box by its title (`frame.numbered`), or null. Editor boxes carry their frame as resolved
 * from the style; a stored document's are found through its styles.
 */
export function chalkLeeNumberingFrame(node: CountedNode, styles?: ChalkLeeFrameNumberSource): ChalkLeeBoxFrame | null {
  if (node.type !== "box") return null;
  const attrs = node.attrs ?? {};
  const frame = "runtimeFrame" in attrs ? attrs.runtimeFrame as ChalkLeeBoxFrame | null | undefined
    : styles?.boxStyles?.[String(attrs.styleRef ?? styles.defaults?.boxStyleRef ?? "")]?.frame;
  return frame?.numbered ? frame : null;
}

const isQuestion = (node: CountedNode) => node.type === "question" || node.type === "questionGroup";

const CHINESE_DIGITS = "〇一二三四五六七八九";

/** 1 to 99 in Chinese numerals, as 题型十二 is counted; other counts stay in digits. */
export function chalkLeeChineseNumber(value: number): string {
  if (!Number.isInteger(value) || value < 1 || value > 99) return String(value);
  const tens = Math.floor(value / 10), ones = value % 10;
  return `${tens > 1 ? CHINESE_DIGITS[tens] : ""}${tens ? "十" : ""}${ones ? CHINESE_DIGITS[ones] : ""}`;
}

type FrameNumberStyle = ChalkLeeBoxFrame["numberStyle"];

/**
 * True when a frame title is written with its number, as 例1 and 变式1-1 are, or 题型三 where boxes are counted in
 * Chinese: it is printed as written.
 */
export const chalkLeeFrameTitleHasNumber = (title: string, numberStyle?: FrameNumberStyle) =>
  /\d\s*$/.test(title) || numberStyle === "chinese" && /[一二三四五六七八九十]\s*$/.test(title);

/** A frame title followed by its number: 例1, 变式2, Example 3; 题型一 when counted in Chinese; 变式1-1 when given so. */
export function chalkLeeFrameNumberTitle(title: string, number: number | string, numberStyle?: FrameNumberStyle): string {
  const text = title.trim();
  if (chalkLeeFrameTitleHasNumber(text, numberStyle)) return text;
  const written = typeof number === "number" && numberStyle === "chinese" ? chalkLeeChineseNumber(number) : String(number);
  return `${text}${/[A-Za-z]$/.test(text) ? " " : ""}${written}`;
}

/** How the first box of a numbered style reads, as its thumbnail shows it: 例1, 【例1】, 例一 or 变式1-1. */
export function chalkLeeFrameNumberSample(title: string, frame: Pick<ChalkLeeBoxFrame, "numberStyle" | "numberBrackets">): string {
  const name = chalkLeeFrameNumberTitle(title, frame.numberStyle === "sub" ? "1-1" : 1, frame.numberStyle);
  return frame.numberBrackets ? `【${name}】` : name;
}

/** A box its title numbers: its count among boxes with the same title, and what is printed and said of it and of the question it holds. */
export type ChalkLeeFrameNumber = {
  /** Among boxes with the same title; for a `sub` style, since the box it follows. */
  count: number;
  /** The printed title, as 例2 or 【例2】; empty when the question hides it. */
  title: string;
  /** How the box and its question are named, as 例2, even with its title hidden. */
  name: string;
  /** What is printed after the title as written: its number (2, 二, 1-2), or nothing when the title writes its own. */
  number: string;
  /** Whether the title and number are printed in 【】. */
  brackets: boolean;
};

/**
 * Counts question numbers as the paper prints them, for every place that shows or names them (screen, print, Word,
 * ChalkLee AI): questions and groups in order, those in a box with the rest, every question taking a place whether
 * its number is shown or not. A group's subquestions count from 1, or on from the paper's numbers when the group
 * continues them. A box its title numbers (例1, 例2) counts among boxes with the same title, each title on its own, or
 * in a `sub` style after the box it follows (变式1-1); holding a single question, it names it so, and the question
 * takes no place among the paper's. Call `box` for each box before counting what is in it.
 */
export function chalkLeeQuestionCounter(styles?: ChalkLeeFrameNumberSource) {
  let paper = 0;
  const titles = new Map<string, number>();
  // 题类各自的计数：例题数例1、例2…，练习从练习1重数，互不相干。
  const groups = new Map<string, number>();
  // The last box numbered by its title in a way other than `sub`, which `sub` boxes count after (变式1-1, 变式1-2).
  let lead: { count: number } | null = null;
  const subs = new Map<string, { lead: { count: number } | null; count: number }>();
  // The single question of the numbered box last counted, which it names.
  let boxed: { id: string; number: ChalkLeeFrameNumber } | null = null;
  const named = (node: CountedNode) => boxed !== null && isQuestion(node) && String(node.attrs?.id ?? "") === boxed.id;
  return {
    /** A box, before what is in it: its number when its title numbers it, else null. */
    box(node: CountedNode, content: readonly CountedNode[] = []): ChalkLeeFrameNumber | null {
      boxed = null;
      const frame = chalkLeeNumberingFrame(node, styles);
      if (!frame) return null;
      const own = typeof node.attrs?.label === "string" ? node.attrs.label.trim() : null;
      const label = own || frame.label.trim();
      const style = frame.numberStyle;
      let count: number, written: string;
      if (style === "sub") {
        const last = subs.get(label);
        count = last && last.lead === lead ? last.count + 1 : 1;
        subs.set(label, { lead, count });
        written = lead ? `${lead.count}-${count}` : String(count);
      } else {
        count = (titles.get(label) ?? 0) + 1;
        titles.set(label, count);
        written = style === "chinese" ? chalkLeeChineseNumber(count) : String(count);
        lead = { count };
      }
      const name = chalkLeeFrameNumberTitle(label, written, style);
      const brackets = Boolean(frame.numberBrackets);
      const number = { count, title: own === "" ? "" : brackets ? `【${name}】` : name, name, number: chalkLeeFrameTitleHasNumber(label, style) ? "" : written, brackets };
      const questions = content.filter(isQuestion);
      if (questions.length === 1) boxed = { id: String(questions[0].attrs?.id ?? ""), number };
      return number;
    },
    /** The place of a question or group outside a group; null for a group that leaves its numbers to its subquestions or the question a numbered box names. */
    next(node: CountedNode): number | null {
      return chalkLeeGroupContinuesNumbers(node) || named(node) ? null : ++paper;
    },
    /** For the question a numbered box names (例1), the box's number; null for others. */
    frame(node: CountedNode): ChalkLeeFrameNumber | null {
      return named(node) ? boxed!.number : null;
    },
    /** Counts a group's subquestions. */
    group(node: CountedNode): () => number {
      if (chalkLeeGroupContinuesNumbers(node)) return () => ++paper;
      let sub = 0;
      return () => ++sub;
    },
    /**
     * A question's place among the questions of its own category, counted in reading order: 例1, 例2, then 练习1.
     * Null for a question of no category, which keeps the paper's numbers. Call it for every question, in order.
     */
    category(node: CountedNode): number | null {
      const name = typeof node.attrs?.category === "string" ? node.attrs.category.trim() : "";
      if (!name) return null;
      const count = (groups.get(name) ?? 0) + 1;
      groups.set(name, count);
      return count;
    }
  };
}
