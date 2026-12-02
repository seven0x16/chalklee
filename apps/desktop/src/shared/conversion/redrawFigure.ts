import { chalkLeeSvgIssues } from "@chalklee/format";

/** The drawing in a model's reply: its first complete `<svg>…</svg>`, code fences and prose dropped. */
export function figureSvgFromReply(reply: string): string | undefined {
  const fenced = reply.match(/```(?:svg|xml)?\s*([\s\S]*?)```/i);
  const text = fenced ? fenced[1] : reply;
  const start = text.search(/<svg\b/i);
  if (start < 0) return undefined;
  const end = text.toLowerCase().lastIndexOf("</svg>");
  if (end < start) return undefined;
  return text.slice(start, end + "</svg>".length).trim();
}

/** A drawing's own coordinate box: the scaling basis, and how its proportions compare with the picture's. */
export function figureViewBox(svg: string): { width: number; height: number } | undefined {
  const match = svg.match(/\bviewBox\s*=\s*["']([^"']+)["']/i);
  if (!match) return undefined;
  const parts = match[1].trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some(value => !Number.isFinite(value)) || parts[2]! <= 0 || parts[3]! <= 0) return undefined;
  return { width: parts[2]!, height: parts[3]! };
}

/** How far the drawing's proportions may drift from the picture's before it reads as a different figure. */
export const FIGURE_ASPECT_TOLERANCE = 0.1;

/** What has to be fixed before a redrawn figure can take the picture's place on the page. */
export function figureSvgIssues(svg: string, picture?: { width: number; height: number }): string[] {
  const issues = chalkLeeSvgIssues(svg);
  const viewBox = figureViewBox(svg);
  if (!viewBox) { issues.push("缺少可用的 viewBox，无法按宽度缩放。"); return issues; }
  if (picture && picture.width > 0 && picture.height > 0) {
    const expected = picture.width / picture.height, drawn = viewBox.width / viewBox.height;
    const drift = Math.abs(drawn / expected - 1);
    if (drift > FIGURE_ASPECT_TOLERANCE) issues.push(`宽高比与原图相差 ${Math.round(drift * 100)}%，画面会变形。`);
  }
  return issues;
}
