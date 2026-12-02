import type { ChalkLeeBlockNode, ChalkLeeInlineNode } from "@chalklee/format";

/** A picture a Markdown lesson writes as a web address. */
export interface MarkdownPictureRef {
  /** Where `![alt](url)` sits in the source text. */
  start: number;
  end: number;
  alt: string;
  url: string;
}

const REMOTE_PICTURE = /!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g;

/** Pictures one rule conversion fetches: a lesson's figures, not an image host. */
export const LOCAL_PICTURE_LIMIT = 30;

/** Every web-address picture in the Markdown, in reading order. A local path is left to the reader. */
export function markdownPictureRefs(text: string): MarkdownPictureRef[] {
  const refs: MarkdownPictureRef[] = [];
  for (const match of text.matchAll(REMOTE_PICTURE)) {
    const start = match.index ?? 0;
    refs.push({ start, end: start + match[0].length, alt: match[1].trim() || "图片", url: match[2] });
  }
  return refs;
}

/** The token left in the text where a downloaded picture belongs; the rule converter treats it as ordinary text. */
export const pictureToken = (index: number) => `[[chalklee:image:${index}]]`;

/** One download per address, however many times the same picture is printed, so the paper stores it once. */
export function pictureDownloads(refs: MarkdownPictureRef[]): { url: string; refs: MarkdownPictureRef[] }[] {
  const groups = new Map<string, { url: string; refs: MarkdownPictureRef[] }>();
  for (const ref of refs) {
    const group = groups.get(ref.url);
    if (group) group.refs.push(ref);
    else groups.set(ref.url, { url: ref.url, refs: [ref] });
  }
  return [...groups.values()];
}

const TOKEN = /\[\[chalklee:image:\d+\]\]/g;

/** Swap each picture whose bytes arrived for its token, highest offset first so earlier offsets stay valid. */
export function replacePictureRefs(text: string, replacements: { ref: MarkdownPictureRef; token?: string }[]): string {
  let result = text;
  for (const { ref, token } of [...replacements].sort((left, right) => right.ref.start - left.ref.start)) {
    if (token) result = result.slice(0, ref.start) + token + result.slice(ref.end);
  }
  return result;
}

export interface ResolvedPicture {
  token: string;
  assetId: string;
  widthPt: number;
  heightPt?: number;
  alt: string;
}

function splitTokens(text: string, pictures: Map<string, ResolvedPicture>, createId: () => string): ChalkLeeInlineNode[] {
  const parts = text.split(/(\[\[chalklee:image:\d+\]\])/g), output: ChalkLeeInlineNode[] = [];
  for (const part of parts) {
    if (!part) continue;
    const picture = pictures.get(part);
    if (!picture) { output.push({ type: "text", text: part }); continue; }
    // An inline picture carries no marks: the surrounding bold or italic belongs to the words.
    output.push({ type: "imageInline", attrs: {
      id: createId(), assetId: picture.assetId, widthPt: picture.widthPt,
      ...(picture.heightPt ? { heightPt: picture.heightPt } : {}), alt: picture.alt
    } });
  }
  return output;
}

function rewrite(value: unknown, pictures: Map<string, ResolvedPicture>, createId: () => string): unknown {
  if (Array.isArray(value)) {
    const output: unknown[] = [];
    for (const child of value) {
      const item = child as { type?: string; text?: unknown };
      if (item?.type === "text" && typeof item.text === "string" && item.text.match(TOKEN)) {
        output.push(...splitTokens(item.text, pictures, createId));
        continue;
      }
      output.push(rewrite(child, pictures, createId));
    }
    return output;
  }
  if (!value || typeof value !== "object") return value;
  const node = value as Record<string, unknown>;
  if (!Array.isArray(node.content)) return value;
  return { ...node, content: rewrite(node.content, pictures, createId) };
}

/**
 * Put downloaded pictures where the rule converter left their tokens, keeping each picture inside the question,
 * option or answer it was printed in. Blocks without a token come back untouched.
 */
export function applyPictureTokens(
  nodes: ChalkLeeBlockNode[],
  pictures: ResolvedPicture[],
  createId: () => string = () => `node_${crypto.randomUUID()}`
): ChalkLeeBlockNode[] {
  if (!pictures.length) return nodes;
  return rewrite(nodes, new Map(pictures.map(picture => [picture.token, picture])), createId) as ChalkLeeBlockNode[];
}
