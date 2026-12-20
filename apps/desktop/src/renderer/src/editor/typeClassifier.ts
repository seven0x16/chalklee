import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { CHALKLEE_TYPE_ASK_LIMIT, type ChalkLeeTypeAnswer, type ChalkLeeTypeAskBlock } from "../../../shared/ai/blockTypes";
import {
  CHALKLEE_BLOCK_TYPES, chalkLeeBlockTypeName, chalkLeeBlockTypeOf,
  type ChalkLeeBlockType, type ChalkLeeTypeSuggestion
} from "./typeCoverage";

/** AI 判到这么有把握才默认勾上；比这低的，老师自己看一眼再说。 */
export const CHALKLEE_TYPE_SURE = 0.6;

const words = (node: ProseMirrorNode) => node.textContent.replace(/\s+/g, " ").trim();

/** 一次要问 AI 的东西：哪一份、问哪些段、还有多少段这一轮问不完。 */
export type ChalkLeeTypeAsk = { title: string; blocks: ChalkLeeTypeAskBlock[]; rest: number };

/**
 * 把清单里的候选变成要问的段落：每段带上它上文最近的标题和紧接的一行，规律够它判断层级，又不把整份讲义送出去。
 * 一次只问得下 `limit` 段，剩下的留给下一轮（这一轮改过的段不再出现在清单里，正好接着问）。
 */
export function chalkLeeTypeAskFrom(
  doc: ProseMirrorNode, suggestions: readonly ChalkLeeTypeSuggestion[], limit = CHALKLEE_TYPE_ASK_LIMIT
): ChalkLeeTypeAsk {
  const tops: ProseMirrorNode[] = [];
  const offsets: number[] = [];
  doc.forEach((node, offset) => { tops.push(node); offsets.push(offset); });
  const title = words(tops.find(node => node.type.name === "heading" && Number(node.attrs.level) === 1) ?? doc).slice(0, 40);
  const indexOf = (position: number) => {
    const found = offsets.indexOf(position);
    return found >= 0 ? found : offsets.findIndex(offset => offset > position);
  };
  const sectionOf = (index: number) => {
    for (let at = index - 1; at >= 0; at -= 1) if (tops[at].type.name === "heading") return words(tops[at]).slice(0, 40);
    return "";
  };
  const nextOf = (index: number) => {
    for (let at = index + 1; at < tops.length; at += 1) if (chalkLeeBlockTypeOf(tops[at])) return words(tops[at]).slice(0, 60);
    return "";
  };
  const asked = suggestions.slice(0, limit).map(item => {
    const index = indexOf(item.position);
    const node = index >= 0 ? tops[index] : null;
    const section = index >= 0 ? sectionOf(index) : "";
    const next = index >= 0 ? nextOf(index) : "";
    return {
      id: item.id,
      words: (node ? words(node) : item.words).slice(0, 60),
      ...(section ? { section } : {}),
      ...(next ? { next } : {}),
      guess: { type: item.value, reason: item.reason }
    } satisfies ChalkLeeTypeAskBlock;
  });
  return { title: title || "这一份讲义", blocks: asked, rest: Math.max(0, suggestions.length - limit) };
}

/** 清单里一行：规则猜的，加上 AI 说的。 */
export type ChalkLeeTypeReviewed = ChalkLeeTypeSuggestion & {
  /** AI 说的类型；它说正文或没答时为 undefined。 */
  ai?: ChalkLeeBlockType;
  /** AI 的把握，0 到 1；没答时没有。 */
  confidence?: number;
  /** 这一行写出来的理由：AI 的判断，或规则原来的理由。 */
  note: string;
  /** 默认不勾：AI 说它是正文，或它自己拿不准，留给老师看一眼。 */
  skip: boolean;
};

/**
 * AI 的答复合回清单：它认出来的照它改类型（正文不算一种改法——候选本来就在正文里，它这么说就是这条建议不必
 * 要了）；把握低的先不勾，理由写在行上。AI 没答的段落保持规则的样子，老师照旧自己决定。
 */
export function chalkLeeTypeReviewed(suggestions: readonly ChalkLeeTypeSuggestion[], answer: ChalkLeeTypeAnswer): ChalkLeeTypeReviewed[] {
  const verdicts = new Map(answer.blocks.map(block => [block.id, block]));
  return suggestions.map(item => {
    const verdict = verdicts.get(item.id);
    if (!verdict) return { ...item, note: item.reason, skip: false };
    const type = CHALKLEE_BLOCK_TYPES.includes(verdict.type as ChalkLeeBlockType) ? verdict.type as ChalkLeeBlockType : null;
    if (!type) return { ...item, note: item.reason, skip: false };
    const confidence = verdict.confidence ?? 0.5;
    const said = `AI ${Math.round(confidence * 100)}%：${chalkLeeBlockTypeName(type)}`;
    if (type === "paragraph") return { ...item, ai: type, confidence, note: `${said}，不必改`, skip: true };
    return {
      ...item, ...(type !== item.value ? { value: type } : {}), ai: type, confidence,
      note: verdict.reason ? `${said}，${verdict.reason}` : said, skip: confidence < CHALKLEE_TYPE_SURE
    };
  });
}
