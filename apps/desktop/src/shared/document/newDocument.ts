import { CHALKLEE_SCHEMA_VERSION, CHALKLEE_STANDARD_APPEARANCE, type ChalkLeeDocument, type ChalkLeeRootNode } from "@chalklee/format";
import { applyChalkLeeLayout, type ChalkLeeLayout } from "./layouts";

export function createEmptyChalkLeeDocument(
  requestedTitle: string,
  createId: () => string = () => `node_${crypto.randomUUID()}`,
  now = new Date().toISOString()
): ChalkLeeDocument {
  const title = requestedTitle.trim() || "未命名讲义";
  return {
    schemaVersion: CHALKLEE_SCHEMA_VERSION,
    id: `document_${crypto.randomUUID()}`,
    metadata: { title, language: "zh-CN", createdAt: now, updatedAt: now },
    content: {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { id: createId(), level: 1, textAlign: "center", lineHeight: 1.95, spaceBeforePt: 0, spaceAfterPt: 0 },
          content: [{
            type: "text",
            text: title,
            marks: [{ type: "bold" }, { type: "textStyle", attrs: { fontSizePt: 16 } }]
          }]
        },
        { type: "paragraph", attrs: { id: createId() } }
      ]
    },
    appearance: structuredClone(CHALKLEE_STANDARD_APPEARANCE) as ChalkLeeDocument["appearance"],
    provenance: { method: "manual", sources: [] }
  };
}

/**
 * A new document made from a template: its look, its style sheet and — when the template keeps one — its skeleton of
 * words. Every node gets an id of its own, so two documents made from one template never share them.
 *
 * A skeleton that opens with the document's title takes the new document's name there, keeping how that title is set;
 * one that opens with a section head keeps every word as written.
 */
export function createChalkLeeDocumentFromLayout(
  layout: ChalkLeeLayout,
  requestedTitle: string,
  createId: () => string = () => `node_${crypto.randomUUID()}`,
  now = new Date().toISOString()
): ChalkLeeDocument {
  const title = requestedTitle.trim() || "未命名讲义";
  const base = createEmptyChalkLeeDocument(title, createId, now);
  // A template that sets the title's look says how big it is, and a run's own size would win over it: the plain
  // title a new document opens with carries one, so it comes off for the template to speak.
  const plain = layout.styles?.paragraphs?.h1 ? withoutTitleSize(base) : base;
  const skeleton = layout.content ? renameIds(layout.content, createId) : null;
  const withSkeleton = skeleton ? { ...plain, content: withTitle(skeleton, title) } : plain;
  return applyChalkLeeLayout(withSkeleton, layout);
}

/** The document's title heading with no size of its own, so the style sheet's `h1` sets it. */
function withoutTitleSize(document: ChalkLeeDocument): ChalkLeeDocument {
  const first = document.content.content[0] as { type?: unknown; attrs?: Record<string, unknown>; content?: unknown[] } | undefined;
  if (first?.type !== "heading" || Number(first.attrs?.level) !== 1) return document;
  for (const run of (first.content ?? []) as Array<{ type?: unknown; marks?: Array<{ type?: unknown; attrs?: Record<string, unknown> }> }>) {
    if (run.type !== "text" || !Array.isArray(run.marks)) continue;
    run.marks = run.marks.flatMap(mark => {
      if (mark.type !== "textStyle" || !mark.attrs) return [mark];
      const { fontSizePt: _size, ...rest } = mark.attrs;
      return Object.keys(rest).length ? [{ ...mark, attrs: rest }] : [];
    });
  }
  return document;
}

/** The whole tree with a fresh id on every node that has one; nothing else changes. */
function renameIds(root: ChalkLeeRootNode, createId: () => string): ChalkLeeRootNode {
  const next = structuredClone(root);
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const item = node as { attrs?: Record<string, unknown>; content?: unknown[] };
    if (item.attrs && typeof item.attrs.id === "string") item.attrs.id = createId();
    for (const child of item.content ?? []) visit(child);
  };
  for (const node of next.content) visit(node);
  return next;
}

/** The skeleton's own title heading, if it opens with one, now saying the new document's name in the same marks. */
function withTitle(root: ChalkLeeRootNode, title: string): ChalkLeeRootNode {
  const first = root.content[0] as { type?: unknown; attrs?: Record<string, unknown>; content?: unknown[] } | undefined;
  if (first?.type !== "heading" || Number(first.attrs?.level) !== 1) return root;
  const runs = (first.content ?? []) as Array<{ type?: unknown; marks?: unknown[] }>;
  const text = runs.find(run => run.type === "text");
  const marks = text?.marks?.length ? text.marks : [{ type: "bold" }];
  first.content = [{ type: "text", text: title, marks }];
  return root;
}
