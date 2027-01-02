import type { WordPrintTypography } from "../model";
import type { XmlNode } from "../xml";
import { type Box, move } from "./labelBoxes";

/** Keep the measurement and the drawing pass separate. An alignment mark
 * in the last row can change the advance of every cell above it. */
export function labelMatrix(node: XmlNode, em: number, color: string, typography: WordPrintTypography | undefined,
  measure: (cell: XmlNode) => Box & { anchor?: number }): Box {
  const matrix = "data-ee-matrix" in node.attrs;
  const fixed = node.attrs["data-ee-gap"];
  const inner = "data-ee-inner" in node.attrs;
  const across = node.attrs["data-ee-horizontal"];
  const hGap = across === undefined ? (typography?.matrixColumnGap ?? 1) * em : Math.max(0, Number(across));
  const vGap = matrix ? (typography?.matrixRowGap ?? .5) * em
    : fixed !== undefined ? Math.max(0, Number(fixed)) : node.attrs.rowspacing === "0" ? 0 : .2 * em;
  const equal = Number(node.attrs["data-ee-equal"]);
  return layoutLabelCells(node.children.map(row => row.children.map(cell =>
    ({ box: measure(cell), style: cell.attrs.style ?? "" }))), { em, color, hGap, vGap, inner, equal, horizontal: across !== undefined });
}

type LabelCell = { box: Box & { anchor?: number }; style: string };

/** The same alignment rules apply to rows in standalone labels and
 * grids nested inside a formula. Positions are relative to the midline. */
export function layoutLabelCells(input: LabelCell[][],
  { em, color, hGap, vGap, inner, equal, horizontal }: { em: number; color: string; hGap: number; vGap: number;
    inner: boolean; equal: number; horizontal: boolean },
  place?: (box: Box, x: number, y: number) => void): Box {
  const widths: number[] = [], anchors: number[] = [], tails: number[] = [];
  let maxHeight = 0;
  const rows = input.map(row => {
    let above = em/2, below = em/2;
    row.forEach(({ box }, j) => {
      above = Math.max(above, box.above);
      below = Math.max(below, box.below);
      if (box.anchor !== undefined) {
        anchors[j] = Math.max(anchors[j] ?? 0, box.anchor);
        tails[j] = Math.max(tails[j] ?? 0, box.width - box.anchor);
      }
      widths[j] = Math.max(widths[j] ?? 0, box.width, (anchors[j] ?? 0) + (tails[j] ?? 0));
    });
    maxHeight = Math.max(maxHeight, above + below);
    return { above, below, cells: row };
  });
  if (!widths.length) throw new RangeError();
  if (inner && horizontal) {
    // Interior items share their side bearings with their neighbours.
    // The outermost edges are flush with the box.
    const minimum = maxHeight + 5 * hGap;
    widths.forEach((width, j) => {
      const extra = Math.max(0, minimum - width - hGap);
      widths[j] += !j || j === widths.length - 1 ? extra / 2 : extra;
    });
  }
  if (inner) anchors.forEach((_, j) => { anchors[j] = widths[j] - tails[j]; });
  if (equal & 4) widths.fill(Math.max(...widths));
  const width = widths.reduce((w, size) => w + size + hGap, -hGap);
  const heightOf = (row: typeof rows[number]) => equal & 8 ? maxHeight : row.above + row.below;
  const outer = inner && !horizontal ? vGap : 0;
  const height = rows.reduce((h, row) => h + heightOf(row) + vGap, outer - vGap);
  let y = (outer - height) / 2;
  const svg: string[] = [];
  for (const [i, row] of rows.entries()) {
    let x = 0;
    const size = heightOf(row);
    for (const [j, { box, style }] of row.cells.entries()) {
      const dx = inner && horizontal && !j ? 0
        : inner && horizontal && j === widths.length - 1 ? widths[j] - box.width
        : box.anchor !== undefined ? anchors[j] - box.anchor
        : (widths[j] - box.width) * (style.includes("text-align:left") ? 0 : style.includes("text-align:right") ? 1 : .5);
      const dy = style.includes("vertical-align:top") ? box.above :
        style.includes("vertical-align:bottom") ? size - box.below : (size + row.above - row.below)/2;
      const rule = (side: string, d: string) => {
        const border = style.match(new RegExp("border-" + side + ":([.0-9]+)em (solid|dashed|dotted)"));
        if (!border) return;
        const [, weight, type] = border;
        const dash = type === "solid" ? "" : ` stroke-dasharray="${em * (type === "dotted" ? .05 : .2)} ${em * .12}"`;
        svg.push(`<path d="${d}" stroke="${color}" stroke-width="${em * Number(weight)}"${dash}/>`);
      };
      const left = x - (j ? hGap/2 : 0), top = y - (i ? vGap/2 : 0);
      const right = x + widths[j] + (j + 1 < widths.length ? hGap/2 : 0);
      const bottom = y + size + (i + 1 < rows.length ? vGap/2 : 0);
      rule("left", `M${left} ${top}V${bottom}`);
      rule("top", `M${left} ${top}H${right}`);
      rule("right", `M${right} ${top}V${bottom}`);
      rule("bottom", `M${left} ${bottom}H${right}`);
      place?.(box, x + dx, y + dy);
      svg.push(move(box, x + dx, y + dy));
      x += widths[j] + hGap;
    }
    y += size + vGap;
  }
  return { width, above: height/2, below: height/2, svg: svg.join("") };
}
