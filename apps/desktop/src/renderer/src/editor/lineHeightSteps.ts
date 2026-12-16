import type { EditorState, Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { CHALKLEE_STANDARD_APPEARANCE, chalkLeeStyleKeyFor } from "@chalklee/format";
import { chalkLeeStyleLookIn, chalkLeeStyleTransaction } from "./paragraphStyleEdits";

/** 一次增大或减小的幅度：0.1 倍，落在 0.05 的网格上，1.5 增到 1.6、1.75 增到 1.85。 */
export const CHALKLEE_LINE_STEP = .1;

/** 行距能走到的地方，与样式表允许的范围一致。 */
export const CHALKLEE_LINE_MIN = .8;
export const CHALKLEE_LINE_MAX = 4;

/** 行距走一步；走到 0.8 或 4 就停在那儿，再按也不会越界。 */
export function chalkLeeLineHeightStep(current: number, direction: 1 | -1): number {
  // 0.05 的网格：模板给的行距常是 1.75、1.85 这样的值，走一步仍要落在好念的档上。
  const next = Math.round((current + direction * CHALKLEE_LINE_STEP) * 20) / 20;
  return Math.min(CHALKLEE_LINE_MAX, Math.max(CHALKLEE_LINE_MIN, next));
}

/** 题目的几个部分各有样式键；题组材料没有，它照模板排。 */
const QUESTION_REGION_NODES: Readonly<Record<string, "stem" | "option" | "material" | "answer" | "analysis">> = {
  questionStem: "stem", option: "option", questionMaterial: "material", questionAnswer: "answer", questionAnalysis: "analysis"
};

/**
 * 光标所在的那一段属于哪一类：标题按级别、正文按正文、题里的段落按“哪一类题的哪一部分”，
 * 顶部的增减按键就是改这一类，全文同类一起变。
 * 老师起过名字的段落（role）按自己的名字画，在题里也一样。
 */
export function chalkLeeLineStyleKeyAtCaret(state: EditorState): string | null {
  const { $from } = state.selection;
  const parent = $from.parent;
  if (parent.type.name !== "paragraph" && parent.type.name !== "heading") return null;
  const own = chalkLeeStyleKeyFor({ type: parent.type.name, attrs: parent.attrs });
  // 单独起了名字的段落按自己的名字画，比题目的一部分更近，先认它。
  if (own?.startsWith("role.")) return own;
  let part: string | null = null;
  let category: string | null = null;
  let inQuestion = false;
  for (let depth = $from.depth - 1; depth > 0; depth--) {
    const node = $from.node(depth);
    const name = node.type.name;
    if (!part) part = QUESTION_REGION_NODES[name] ?? null;
    if (name === "question" || name === "questionGroup") {
      inQuestion = true;
      // 子题没定题类时跟着题组：纸上也是按最近那一类的样式画的。
      const value = node.attrs.category;
      if (!category && typeof value === "string" && value) category = value;
    }
    if (part && category) break;
  }
  if (part === "material") return null;
  if (part) return category ? `q.${category}.${part}` : `q.${part}`;
  // 题目自身的段落与解答区没有自己的样式键，改正文也管不到它们。
  return inQuestion ? null : own;
}

/** 这一段现在看起来的行距倍数，模板给的值也算；量不出来时返回 null。 */
export function chalkLeeShownLineHeight(element: Element | null): number | null {
  if (!element || typeof window === "undefined" || typeof window.getComputedStyle !== "function") return null;
  const style = window.getComputedStyle(element);
  const line = Number.parseFloat(style?.lineHeight ?? "");
  const size = Number.parseFloat(style?.fontSize ?? "");
  return Number.isFinite(line) && Number.isFinite(size) && size > 0 ? Math.round((line / size) * 100) / 100 : null;
}

/**
 * 光标那一段现在看起来的行距：这一类还没自己的行距（跟随模板）时，增减从这里走起。
 * 量的是纸上真在画的那一段，所以模板写下的行距、以及段落自己带的直接行距都算数。
 */
export function chalkLeeLineHeightAtCaret(view: EditorView): number | null {
  const { $from } = view.state.selection;
  if ($from.parent.type.name !== "paragraph" && $from.parent.type.name !== "heading") return null;
  const element = view.nodeDOM($from.before($from.depth)) as Element | null;
  return element && typeof element.closest === "function" ? chalkLeeShownLineHeight(element) : null;
}

export type ChalkLeeLineHeightChange = { transaction: Transaction; lineHeight: number };

/**
 * 把某一类段落的行距增减一步，写进文档的样式表：这一类在全文一起变，一次撤销。
 * `shown` 是光标那一段现在看起来的倍数——这一类跟随模板时，从它走起。
 */
export function chalkLeeLineHeightTransaction(
  state: EditorState, key: string, direction: 1 | -1, shown?: number | null
): ChalkLeeLineHeightChange | null {
  const own = chalkLeeStyleLookIn(state, key).lineHeight;
  const base = own ?? shown ?? CHALKLEE_STANDARD_APPEARANCE.body.lineHeight;
  const lineHeight = chalkLeeLineHeightStep(base, direction);
  // 已经在这一头了：不写一条和原来一样的行距，也不留一个空步骤。
  if (own === lineHeight) return null;
  const transaction = chalkLeeStyleTransaction(state, key, { lineHeight });
  return transaction ? { transaction, lineHeight } : null;
}
