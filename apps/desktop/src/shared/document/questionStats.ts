/** Counts the questions actually stored in a ChalkLee document, and whether they carry answers/analyses. */

export interface ChalkLeeQuestionStats {
  total: number;
  withAnswer: number;
  withAnalysis: number;
  withoutAnswer: number;
  withoutAnalysis: number;
}

type StatsNode = {
  type?: unknown;
  text?: unknown;
  content?: unknown;
};

const CONTENT_ONLY_NODES = new Set([
  "mathInline", "blockMath", "image", "imageInline", "blank", "answerLines", "graphic", "table", "hardBreak"
]);

/**
 * The stats panel reads the live editor document (`editor.state.doc`), a ProseMirror
 * Node where `type` is a NodeType object and `content` is a Fragment. The same
 * helper is also fed plain JSON (tests, archives). Normalise both shapes so the
 * counts are identical no matter which representation is passed in.
 */
function nodeType(node: StatsNode): string {
  if (typeof node.type === "string") return node.type;
  if (node.type && typeof node.type === "object") {
    const name = (node.type as { name?: unknown }).name;
    if (typeof name === "string") return name;
  }
  return "";
}

function nodeChildren(node: StatsNode): unknown[] {
  if (Array.isArray(node.content)) return node.content;
  // ProseMirror Fragment: children live in `fragment.content`.
  const content = node.content as { content?: unknown } | undefined;
  if (content && Array.isArray(content.content)) return content.content;
  return [];
}

/** A region printed only by an empty placeholder does not count as written content. */
function hasContent(node: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  const value = node as StatsNode;
  if (typeof value.text === "string" && value.text.trim()) return true;
  const children = nodeChildren(value);
  const type = nodeType(value);
  if (!children.length && CONTENT_ONLY_NODES.has(type)) return type !== "hardBreak";
  return children.some(hasContent);
}

function hasRegion(question: StatsNode, type: string): boolean {
  return nodeChildren(question).some(child =>
    !!child && typeof child === "object" && nodeType(child as StatsNode) === type && hasContent(child));
}

export function chalkLeeQuestionStats(root: unknown): ChalkLeeQuestionStats {
  const stats: ChalkLeeQuestionStats = { total: 0, withAnswer: 0, withAnalysis: 0, withoutAnswer: 0, withoutAnalysis: 0 };
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const value = node as StatsNode;
    if (nodeType(value) === "question") {
      stats.total++;
      const answer = hasRegion(value, "questionAnswer"), analysis = hasRegion(value, "questionAnalysis");
      if (answer) stats.withAnswer++; else stats.withoutAnswer++;
      if (analysis) stats.withAnalysis++; else stats.withoutAnalysis++;
    }
    nodeChildren(value).forEach(visit);
  };
  visit(root);
  return stats;
}
