/**
 * The pictures a paper holds, in the order they are printed, with the size each one takes on the page.
 * The editor passes its live ProseMirror document; tests pass plain JSON. Both are walked the same way.
 */
export interface ChalkLeeFigure {
  /** The picture node's id — how it is found again after earlier pictures on the page have changed size. */
  id: string;
  assetId: string;
  /** The width it takes on the page, in points; 0 when the document does not say. */
  widthPt: number;
  /** The question it stands in, when it stands in one. */
  question: string | null;
  inline: boolean;
}

type FigureNode = { type?: unknown; attrs?: Record<string, unknown>; content?: unknown };
type FigureChild = { type?: unknown; attrs?: Record<string, unknown>; content?: unknown };

/** Below this, a picture looks soft on paper: about 200 dots per inch where it is printed. */
export const SMALL_FIGURE_DPI = 200;

function typeName(node: FigureNode): string {
  if (typeof node.type === "string") return node.type;
  const name = (node.type as { name?: unknown } | undefined)?.name;
  return typeof name === "string" ? name : "";
}

function childrenOf(node: FigureNode): FigureChild[] {
  const content = (node as { content?: unknown }).content;
  if (Array.isArray(content)) return content as FigureChild[];
  const nested = (content as { content?: unknown } | undefined)?.content;
  return Array.isArray(nested) ? nested as FigureChild[] : [];
}

function questionLabel(node: FigureNode): string | null {
  const number = node.attrs?.number;
  return typeof number === "string" || typeof number === "number" ? String(number) : null;
}

/** Every picture in the document, in reading order, each labelled with the question that holds it. */
export function chalkLeeFigures(root: unknown): ChalkLeeFigure[] {
  const found: ChalkLeeFigure[] = [];
  const visit = (node: FigureNode, question: string | null) => {
    if (!node || typeof node !== "object") return;
    const type = typeName(node);
    // A question inside a question — a small sub-question — keeps the outer number, which is what a teacher looks for.
    const label = type === "question" ? question ?? questionLabel(node) : question;
    if (type === "image" || type === "imageInline") {
      const id = String(node.attrs?.id ?? ""), assetId = String(node.attrs?.assetId ?? "");
      if (id && assetId) {
        const widthPt = Number(node.attrs?.widthPt);
        found.push({ id, assetId, widthPt: Number.isFinite(widthPt) && widthPt > 0 ? widthPt : 0, question: label, inline: type === "imageInline" });
      }
    }
    for (const child of childrenOf(node)) visit(child as FigureNode, label);
  };
  visit(root as FigureNode, null);
  return found;
}

/**
 * How sharp a picture is where it is printed. A big file squeezed into a small frame is sharp; a small file
 * stretched across the page is not, whatever its pixel count says on its own.
 */
export function figureEffectiveDpi(pixelWidth: number, widthPt: number): number | null {
  if (!(pixelWidth > 0) || !(widthPt > 0)) return null;
  return pixelWidth / (widthPt / 72);
}

/** Whether this picture is soft enough to be worth drawing again. Unknown sizes are kept: they cannot be judged. */
export function figureLooksSoft(dpi: number | null): boolean {
  return dpi === null || dpi < SMALL_FIGURE_DPI;
}
