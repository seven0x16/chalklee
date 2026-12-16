import type { ChalkLeeDocument, ChalkLeeStyleTable } from "@chalklee/format";

/**
 * Paragraph formatting a style now owns. A paragraph that set any of these by hand wins over the style sheet with the
 * inline style it writes, so taking a template's styles has to take them off, or the template would not show.
 */
const DIRECT_BLOCK_ATTRS = [
  "textAlign", "indentLeftPt", "indentRightPt", "firstLineIndentPt", "lineHeight", "spaceBeforePt", "spaceAfterPt"
] as const;

/** The block types a paragraph style covers; everything else — questions, boxes, tables — keeps its own look. */
const STYLED_BLOCKS = new Set(["paragraph", "heading"]);

export type ChalkLeeStylesTaken = {
  /** How many paragraphs had hand-set formatting taken off. */
  cleared: number;
  /** How many paragraphs had a whole-paragraph font taken off its runs. */
  runs: number;
};

type Node = { type?: unknown; attrs?: Record<string, unknown>; marks?: unknown[]; content?: unknown[] };

/**
 * Takes hand-set paragraph formatting off every paragraph and heading, so all of them follow the style sheet. A
 * paragraph set by `role` keeps the role and a list keeps its kind — those say what the paragraph is, not how it looks.
 *
 * A font set on every run of a paragraph is the same formatting written inside the text: it goes. A word set apart
 * inside a paragraph — one bold word, one red word — stays, being content.
 */
export function chalkLeeTakeStyles(document: ChalkLeeDocument, table: ChalkLeeStyleTable | undefined): { document: ChalkLeeDocument; taken: ChalkLeeStylesTaken } {
  const next = structuredClone(document);
  const taken: ChalkLeeStylesTaken = { cleared: 0, runs: 0 };
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const current = node as Node;
    if (typeof current.type === "string" && STYLED_BLOCKS.has(current.type)) {
      if (takeBlockFormatting(current)) taken.cleared += 1;
      if (takeWholeRunFont(current)) taken.runs += 1;
    }
    for (const child of current.content ?? []) visit(child);
  };
  for (const node of next.content.content) visit(node);
  return { document: table ? next : document, taken };
}

function takeBlockFormatting(node: Node): boolean {
  let changed = false;
  for (const attr of DIRECT_BLOCK_ATTRS) {
    if (node.attrs && node.attrs[attr] != null) {
      delete node.attrs[attr];
      changed = true;
    }
  }
  return changed;
}

/** Removes a text style every run of the paragraph shares; null when the runs differ or none carries one. */
function takeWholeRunFont(node: Node): boolean {
  const runs: Node[] = [];
  const collect = (child: unknown) => {
    if (!child || typeof child !== "object") return;
    const item = child as Node;
    if (item.type === "text") { runs.push(item); return; }
    for (const nested of item.content ?? []) collect(nested);
  };
  for (const child of node.content ?? []) collect(child);
  if (!runs.length) return false;
  const shared = runs.map(run => (run.marks ?? []).find(mark => (mark as { type?: unknown })?.type === "textStyle"));
  const first = shared[0];
  if (!first) return false;
  const key = JSON.stringify(first);
  if (!shared.every(mark => JSON.stringify(mark) === key)) return false;
  for (const run of runs) {
    run.marks = (run.marks ?? []).filter(mark => (mark as { type?: unknown })?.type !== "textStyle");
    // A run with no marks left says so by having none, as the editor writes it.
    if (!run.marks.length) delete run.marks;
  }
  return true;
}
