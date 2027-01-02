import { assetUrl, type WordAssetUrls } from "../assetUrls";
import type { WordBlock, WordParagraph, WordTable, WordPrintTypography, WordSection } from "../model";
import type { LineBand } from "../pagination";
import { markRowRule } from "./rowRules";
import { canvasOffset, floatCanvas, floatingAnchor, printTable } from "./anchors";
import { fenceGroup, fenceSize, limitScale } from "./equationSizes";
import { closingDelimiter, scriptFraction } from "./equationScripts";
import { stylePinyin } from "./pinyin";
import { styleEquationRows } from "./equationRows";
import { choiceLabelWidth, optionLabel } from "./choices";
import { mathOperator, setCaptionText, usesCjkCells } from "./composition";
import { legacyCjkFaces } from "./styles";
import { applyParagraphIndent, blankOverlap, bodyAscent, canvasMetrics, defaultTextSize, formulaLeading, framePadding, leaderPitch, mixedLineHeight, paperScale, paragraphEdge, rowPitch, runPitch, songAscent, symbolAscent, tabTextPitch } from "./metrics";

type Paper = NonNullable<WordSection["paperArt"]>;
const size = defaultTextSize, line = size * 1.5;
let metricContext: CanvasRenderingContext2D | null | undefined;
function frameOf(block?: WordBlock) {
  return block?.kind === "paragraph" ? block.print : block?.printFrame;
}

function sameFrame(print: NonNullable<WordTable["printFrame"]>, other?: WordBlock) {
  const next = frameOf(other);
  if (!next?.frame) return false;
  // Boxed instructions can have separate title and body border styles.
  const a = print.box, b = next.box;
  return next.frame === print.frame || !!(a && b && a.fill === b.fill && a.color === b.color &&
    a.dash === b.dash && a.width === b.width && a.rounded === b.rounded);
}
function picture(block?: WordBlock) {
  if (block?.kind !== "paragraph") return;
  const content = block.inlines.filter(i => i.kind !== "text" || i.text.trim());
  if (content.length === 1 && content[0].kind === "image") return content[0];
}

/** The number is placed relative to the text rectangle. It never
 * participates in the flow of the running header or footer. */
export function folioPosition(block: WordParagraph, page: WordSection["page"]) {
  const field = block.printFolio;
  if (!field) return;
  const height = block.style.linePixels ?? block.textStyle.size ?? size;
  const { edge, distance } = field, { align, left = 0, right = 0 } = block.style;
  const top = edge === "top" ? page.top - distance - height : edge === "bottom"
    ? page.height - page.bottom + distance : (page.height + page.top - page.bottom - height) / 2;
  const width = page.width - page.left - page.right;
  if (edge === "middle" && align !== "center") {
    return { top, left: align === "right" ? page.left + width + right : page.left - width - left, width };
  }
  return { top, left: page.left + left - right, width };
}

export function paperBackground(art: Pick<Paper, "first" | "odd" | "even">, urls: WordAssetUrls, even: boolean, number: number, first = false) {
  const layer = first && art.first !== undefined ? art.first : even && art.even !== undefined ? art.even : art.odd;
  const url = layer && assetUrl(urls, layer.asset);
  if (!layer || !url) return "";
  const host = document.createElement("div"), img = document.createElement("img");
  img.alt = ""; img.src = url;
  img.style.cssText = "display:block;width:100%;height:100%;position:absolute;inset:0;object-fit:fill";
  host.append(img);
  for (const field of layer.fields) {
    const label = document.createElement("span");
    label.style.cssText = "position:absolute;transform:translate(-50%, -50%)";
    if (field.matrix) label.style.transform += ` matrix(${field.matrix.join(",")},0,0)`;
    Object.assign(label.style, { left: field.x + "px", top: field.y + "px", color: field.color, fontSize: field.size + "px" });
    if (field.parts) {
      label.style.whiteSpace = "pre";
      label.style.textAlign = "center";
      for (const part of field.parts) {
        if ("text" in part) label.append(part.text);
        else {
          const value = document.createElement("span");
          value.dataset.wordPageNumber = part.reference;
          value.textContent = String(number);
          label.append(value);
        }
      }
    } else {
      if (field.reference) label.dataset.wordPageNumber = field.reference;
      label.textContent = String(number);
    }
    host.append(label);
  }
  return host.innerHTML;
}

// Margins collapse between neighbouring blocks in the browser. The
// print layout adds the two distances, including around data tables.
function precedingSpace(previous: WordBlock | undefined) {
  if (previous?.kind === "paragraph") return previous.pageBreakAfter ? 0 : previous.style.after ?? 0;
  return previous?.printSpacing?.after ?? 0;
}

// A minimum baseline interval wider than the text and its leading is
// stored on the paper grid. Stacked objects, fields and frames have
// their own ascent and descent and need the full interval to fit them.
function textPitch(block: WordParagraph, print: NonNullable<WordParagraph["print"]>, pitch: number) {
  if (!print.font || print.leading === undefined || pitch <= (block.textStyle.size ?? size) + print.leading ||
      print.box || print.decoration || print.caption || block.drawings?.length ||
      print.choices?.fields.length || print.mathRuns?.some(run => run.blank)) return pitch;
  if (block.inlines.some(node => node.kind !== "text" &&
      (node.kind !== "math" || node.printBlank || /<(?:mfrac|mtable|mover)\b/.test(node.mathml ?? "")))) return pitch;
  if (block.optionStarts && !print.mathRuns && block.inlines.every(node => node.kind === "text")) {
    return rowPitch(block.textStyle.size ?? size, pitch, print.leading, block.textStyle.font);
  }
  // A plain CJK line uses the same font above and below the baseline.
  // Snap those distances separately. A marker or mixed run can supply
  // different limits, so leave its interval to the mixed layout.
  const face = print.font.font;
  if (face && block.styleId === "ee-prose" && !block.marker && !print.mathRuns && block.inlines.length &&
      block.inlines.every(node => node.kind === "text" && !node.style.font && !node.style.size &&
        !node.style.vertical && !node.style.offset && /^[\p{Script=Han}\u3000-\u303f\uff01-\uff5e“”‘’…—①-⑳]+$/u.test(node.text))) {
    const interval = runPitch(block.textStyle.size ?? size, pitch, print.leading, face, false, false);
    if (interval !== undefined) return interval;
  }
  const grid = 64 * paperScale;
  return Math.floor(pitch / grid + 1e-8) * grid;
}

/** Rebuild the paper flow from the editable sequence. Track positioned
 * drawings separately so the inline content still controls the row height. */
export function printBlocks(blocks: WordBlock[], width: number, pageHeight = Infinity,
  { localOnly, columns, margins, inset }: { localOnly?: boolean; columns?: boolean; inset?: boolean; margins?: { left: number; right: number } } = {}) {
  if (blocks.some(block => block.printHidden)) blocks = blocks.filter(block => !block.printHidden);
  const result: WordBlock[] = [];
  for (const [i, source] of blocks.entries()) {
    if (source.kind === "table") {
      let table = printTable(source, width);
      if (table.printFrame) table = { ...table, printFrame: { ...table.printFrame } };
      const spacing = table.printSpacing;
      const after = precedingSpace(result.at(-1));
      result.push(after && spacing?.before && !spacing.pageBreakBefore
        ? { ...table, printSpacing: { ...spacing, before: spacing.before + after } } : table);
      continue;
    }
    if (!source.print) { result.push(source); continue; }
    const { role, blankLines, blankHeight, anchor, metrics, frame, font } = source.print;
    const gap = Math.min(blankHeight ?? blankLines * line, columns ? 2000 * pageHeight : 40 * line);
    const before = source.pageBreakBefore && i ? 0 : gap;
    const print = { ...source.print };
    const next = blocks[i + 1], previous = blocks[i - 1];
    if (frame) {
      print.joinAbove = !gap && !source.pageBreakBefore && sameFrame(print, previous);
      print.joinBelow = next?.kind === "paragraph" && !next.print?.blankLines && !next.pageBreakBefore && sameFrame(print, next);
    }
    // Without a bound master, retain the content layout and its figures.
    // Only the numbered frame itself needs its native text metrics.
    if (localOnly && !print.decoration) {
      result.push(print.box?.color || print.box?.fill ? { ...source, print } : source);
      continue;
    }
    const block: WordParagraph = { ...source, print,
      textStyle: { ...source.textStyle, size: source.heading === 1 ? 24 : size, ...font },
      style: { ...source.style, lineHeight: undefined, linePixels: line, after: 0, ...metrics, before: before + (metrics?.before ?? 0) } };
    // layoutWord already starts a fresh page for a new section. A second
    // break at a nonzero top margin would produce an empty first leaf.
    if (!i) block.pageBreakBefore = false;
    const { style } = block;
    if (style.linePixels) style.linePixels = textPitch(block, print, style.linePixels);
    // The editable outline keeps a heading with its text by default.
    // On paper a heading may end the column unless its own style binds it.
    if (metrics) style.keepNext = metrics.keepNext;
    if (block.heading && print.labelLayout && block.markerStyle) {
      // The automatic label contributes its face and weight. Its size
      // follows the paragraph even when another level shares the label.
      block.markerStyle = { ...block.markerStyle, size: block.textStyle.size };
    }
    if (print.decoration) {
      const { marker, body } = print.decoration;
      block.markerStyle = { size: block.textStyle.size, bold: false, ...marker };
      if (block.styleId !== "ee-question") {
        block.marker ??= print.label;
        block.textStyle = { ...block.textStyle, latinFont: undefined, bold: false, ...body };
      }
    }
    if (i === blocks.length - 1 && !block.pageBreakAfter) style.after = 0;
    if (metrics && block.styleId === "ee-prose" && !block.optionStarts) applyParagraphIndent(style, print.spacing);
    if (block.heading && !print.illustrated) {
      // On a numbered heading, the hanging indent reserves a column
      // for the marker. Wrapped lines start under the heading text.
      if (block.marker && print.labelLayout && (print.spacing ?? 0) & 2 && style.indent && style.align !== "center") {
        style.left = (style.left ?? 0) + style.indent;
        style.indent = -style.indent;
        style.align ??= "justify";
      } else style.indent = 0;
      // An editable outline uses bold by default at every level. The
      // paper uses the weight encoded by the paragraph's own face.
      if (font || block.heading === 1) block.textStyle.bold = font?.bold ?? false;
    }
    if (!block.optionStarts && !block.marker && (print.spacing ?? 0) & 2 && style.indent &&
        (block.styleId === "ee-continuation" || block.styleId === "ee-answer" || block.styleId === "ee-analysis")) {
      // A continuation keeps the text column reserved by a hanging
      // question or answer label, including when it wraps onto a new row.
      style.left = (style.left ?? 0) + style.indent;
      style.indent = 0;
    }
    if (block.optionStarts) {
      if (print.choices) {
        const gapAt = (other?: WordBlock) => !!other && !(other.kind === "paragraph" && other.optionStarts);
        print.choices = { ...print.choices, gapAbove: gapAt(previous), gapBelow: gapAt(next) };
      }
      // Move the first-line indent outside the option grid. Applying it
      // to just the first cell forces the last cell onto a separate line.
      style.left = (style.left ?? 0) + (style.indent ?? 0);
      style.indent = 0;
      style.keepLines = true;
    }
    if (frame && !role && style.align === "center") style.indent = 0;
    if (!localOnly && block.pageBreakBefore && gap && previous?.kind === "paragraph" && !previous.print?.anchor) {
      // Blank lines belong to the preceding page, including those which
      // run onto a leaf of their own before an explicit page break.
      const prior = result.at(-1);
      if (prior?.kind === "paragraph" && prior !== previous) prior.style.after = gap;
    }
    if ((style.left ?? 0) + (style.right ?? 0) + (style.indent ?? 0) > width - 16) {
      style.indent = style.left = style.right = 0;
    }
    // The editable row groups the illustrations. On paper each one has
    // its own origin and wrapping mode, all relative to the same text.
    const owner = result.at(-1);
    if (!localOnly && anchor && print.additionalAnchors && owner?.kind === "paragraph" && owner.print &&
        owner !== previous && owner.id === previous?.id && (!anchor.ownerId || anchor.ownerId === owner.id) &&
        !!owner.printSpaceOnly === !!block.printSpaceOnly) {
      const anchors = [anchor, ...print.additionalAnchors];
      const placed = { ...owner, print: { ...owner.print } };
      // Publish the group together. If an image cannot be placed, keep
      // the original row with every graphic and no extra overlay.
      if (anchors.length === block.inlines.length && anchors.every((a, j) => {
        const item = block.inlines[j];
        return item.kind === "image" && floatingAnchor(a) &&
          floatCanvas(placed, a, { width, pageHeight, margins, overlap: !owner.pageBreakBefore },
            item, i + j / anchors.length) !== undefined;
      })) {
        result[result.length - 1] = placed;
        continue;
      }
    }
    const image = picture(block);
    if (!localOnly && image?.width && image.height) {
      // The leading around an isolated picture belongs to the same row.
      // Cutting through it would clone the image into both page fragments.
      style.keepLines = true;
      const w = image.width, h = image.height;
      const room = Math.max(1, width - (style.left ?? 0) - (style.right ?? 0));
      const inset = anchor ? 0 : Math.min(image.frameInset ?? 0, Math.max(0, (w - room) / 2));
      const scale = Math.min(1, (room + 2 * inset) / w);
      style.indent = 0;
      const height = h * scale;
      // An inline picture can have an explicit indent, trailing spaces
      // or line breaks. They participate in the same row as the picture.
      const fitted = { ...image, width: w * scale, height, frameInset: inset };
      block.inlines = anchor ? [fitted] : block.inlines.map(item => item === image ? fitted : item);
      if (anchor && floatingAnchor(anchor)) {
        const candidate = anchor.ownLine ? block : result.at(-1);
        const owner = candidate?.kind === "paragraph" && !!candidate.printSpaceOnly === !!block.printSpaceOnly && (anchor.ownLine || (candidate !== previous &&
          candidate.id === previous?.id && (anchor.ownerId ? candidate.id === anchor.ownerId : !picture(candidate)))) ? candidate : undefined;
        const question = owner?.styleId === "ee-question", subquestion = owner?.styleId === "ee-continuation";
        const explanation = owner?.styleId === "ee-answer" || owner?.styleId === "ee-analysis" || owner?.styleId === "ee-prose";
        const follows = next?.kind === "paragraph" && !next.pageBreakBefore &&
          (next.styleId === "ee-analysis" || next.styleId === "ee-answer" || next.styleId === "ee-continuation" ||
            (subquestion && next.styleId === "ee-question" && next.print?.answerHeight));
        // An explicit writing area already accounts for space below the
        // stem. A floating picture must not add a second copy of that gap.
        const standalone = question && anchor.align !== undefined && (!next ||
          (next.kind === "paragraph" && next.styleId === "ee-question" && next.print?.blankHeight));
        // A saved owner takes precedence over the surrounding paragraph
        // roles. It can be a heading or even an inline picture underneath.
        if (owner && (anchor.ownerId || anchor.ownLine || explanation || standalone || ((question || subquestion) && follows))) {
          // A foreground canvas can extend upward from the next paragraph
          // over an inline illustration. Keep both drawings and the real
          // blank rows between them even if the top layer is opaque.
          const priorIndex = result.length - (anchor.ownLine ? 1 : 2);
          const prior = result[priorIndex];
          const base = prior?.kind === "paragraph" && !prior.pageBreakAfter && !owner.pageBreakBefore
            && anchor.horizontal === 13 && anchor.y < 0 ? picture(prior) : undefined;
          const gap = owner.style.before ?? 0;
          const distance = -anchor.y * paperScale;
          const overlap = !!base?.height && distance > gap && distance - height < gap + base.height;
          // A signed offset can also place a drawing across the text or
          // empty lines above its owner, independently of a base picture.
          const above = !owner.pageBreakBefore && !(prior?.kind === "paragraph" && prior.pageBreakAfter) && anchor.y < 0 &&
            (distance <= gap || !!prior && (prior.kind !== "paragraph" || !prior.inlines.some(item => item.kind === "image")));
          const x = floatCanvas(owner, anchor, { width, pageHeight, margins, overlap: overlap || above }, { ...image, width: w * scale, height },
            i);
          if (x !== undefined) {
            if (overlap && prior?.kind === "paragraph") {
              result[priorIndex] = { ...prior, style: { ...prior.style, keepNext: true } };
            }
            if (anchor.ownLine) {
              block.inlines = [];
              block.style.align = undefined;
              result.push(block);
            }
            continue;
          }
        }
        if (owner && (question || subquestion)) {
          const x = canvasOffset(anchor, width, w * scale, owner);
          style.align = "right";
          style.right = Math.max(0, width - x - w * scale);
          style.before = Math.max(0, Math.min(3 * line, anchor.y * paperScale - 2.5 * line));
        }
      }
      if (image.width / image.height > 6 && image.width >= width * .8) {
        if (before > 10 * line) { block.pageBreakBefore = true; style.before = 0; }
        if (!metrics) style.keepNext = true;
      }
    } else if (block.styleId === "ee-prose" && /\t\d+\s*$/.test(block.inlines.map(t => t.kind === "text" ? t.text : "").join(""))) {
      if (role !== 29 && metrics?.indent === undefined) style.indent = 0;
      // An illustrated entry aligns the right tab to the end of the
      // text area inside its frame. The end cap occupies its own space.
      const edge = print.decoration;
      const cap = edge ? edge.width - edge.end : 0;
      const hint = print.tabs?.at(-1);
      style.tabStops ??= [{ position: width - (style.right ?? 0) - cap - .5, align: "right",
        leader: hint?.right ? hint.leader : "dot" }];
      style.keepLines = true;
      if (!font && role === 29) style.left = 2.4 * size;
      else if (!font) { block.textStyle.bold = true; block.textStyle.font = "黑体"; }
    } else if (frame && !print.caption) {
      style.align ??= "justify";
    } else if (block.heading && block.print?.illustrated) {
      if (print.decoration) style.linePixels = Math.max(style.linePixels ?? 0, print.decoration.height);
      // Template headings already carry paragraph spacing. Only synthesize
      // surrounding space when no native metrics could be read.
      if (block.heading !== 1) {
        style.before = metrics ? before + (metrics.before ?? 0) : block.pageBreakBefore ? 0 : 10;
        style.after = metrics ? (metrics.after ?? 0) : 8;
      }
    } else if (block.styleId === "ee-analysis" || block.styleId === "ee-answer") {
      if (!metrics) style.left = 54;
      if (block.marker) {
        // An inline caption starts at the first-line indent. A hanging
        // one shares the reserved space, and a fixed caption starts at
        // its own position relative to the column.
        if (print.caption) {
          if ((print.spacing ?? 0) & 2 && style.indent) {
            style.left = (style.left ?? 0) + style.indent;
            style.indent = -style.indent;
          }
          if (print.caption.fixed !== undefined) style.indent = print.caption.fixed - (style.left ?? 0);
        } else style.indent = -(style.left || 54);
        block.markerStyle = { color: "#ff0000", bold: true, size: block.textStyle.size, ...block.markerStyle };
      }
    } else if (block.styleId === "ee-question") {
      // An explicit hanging indent sets the continuation column.
      // The illustrated label can extend beyond it on the first row.
      const indent = style.indent ?? 0;
      const hanging = ((print.spacing ?? 0) & 2) && indent > 0 ? indent
        : Math.max(indent, print.decoration?.start ?? 0) || (print.illustrated ? 54 : 20);
      style.left = (style.left ?? 0) + hanging;
      if (block.marker && !block.print?.illustrated && !metrics) style.after = 3;
      style.indent = -hanging;
      // A score on its own introduces the question on the next line.
      style.keepNext ||= (!metrics && !!picture(next)) || !!(next?.kind === "paragraph" && next.styleId === "ee-continuation" &&
        !next.optionStarts && block.inlines.length === 1 && block.inlines[0].kind === "text" &&
        /^[（(][^）)]{1,18}[）)]$/.test(block.inlines[0].text.trim()));
      if (!block.print?.illustrated && previous?.kind === "paragraph" && previous.print?.anchor && before) {
        // The reserved answer lines include the preceding floating drawing.
        const prev = picture(result.at(-1));
        const prior = result.at(-1);
        const gap = prior?.kind === "paragraph" ? prior.style.before ?? 0 : 0;
        if (prev) style.before = Math.max(0, before - (prev.height ?? 0) - gap);
      }
    }
    if (print.blankTrailing && style.before && !block.pageBreakBefore && !print.answerHeight &&
        print.leading !== undefined && style.linePixels && block.inlines.every(item => item.kind === "text")) {
      const overlap = blankOverlap(block.textStyle.size ?? size, style.linePixels, print.leading, block.textStyle.font);
      style.before -= Math.min(style.before, print.blankTrailing / 2, overlap);
    }
    // Without a main-table frame, estimate opening space from the
    // half-leading of the first visible row or its preceding blank.
    if (!inset && (!i || block.pageBreakBefore)) {
      const room = Math.max(0, (style.linePixels ?? 0) - (block.textStyle.size ?? size));
      const leading = !i && blankLines ? print.blankLeading : undefined;
      style.before = (style.before ?? 0) + (leading ?? Math.min(room, print.leading ?? 0)) / 2;
    }
    if (!block.pageBreakBefore && style.before) style.before += precedingSpace(result.at(-1));
    result.push(block);
  }
  if (!localOnly) alignFrames(result);
  return result;
}

/** Joined paragraphs share the widest outline while each keeps its own
 * indents. Negative margins allow a frame to extend into the paper margin. */
function alignFrames(blocks: WordBlock[]) {
  // Anchored diagrams have now been attached to their owner. Two rows
  // separated by such a diagram still share a continuous border.
  for (const [index, block] of blocks.entries()) {
    const print = frameOf(block), next = blocks[index + 1], adjacent = frameOf(next);
    const pageBreak = next?.kind === "paragraph" ? next.pageBreakBefore : next?.printSpacing?.pageBreakBefore;
    if (!print?.frame || !adjacent || pageBreak || adjacent.blankLines || !sameFrame(print, next)) continue;
    print.joinBelow = adjacent.joinAbove = true;
    if (block.kind === "paragraph" && next.kind === "paragraph") {
      // Without a top margin the preceding bottom margin sets the gap.
      next.style.before ||= block.style.after;
    }
  }
  for (let from = 0; from < blocks.length; from++) {
    const first = frameOf(blocks[from]);
    if (!first?.box) continue;
    const group = [blocks[from]];
    while (frameOf(group.at(-1))?.joinBelow) {
      const next = blocks[from + group.length], frame = frameOf(next);
      if (!frame?.joinAbove || !frame.box) break;
      group.push(next);
    }
    from += group.length - 1;
    for (const side of ["left", "right"] as const) {
      let outer = Infinity;
      for (const item of group) {
        const box = frameOf(item)!.box!;
        const indent = item.kind === "paragraph" ? item.style[side] : item.printFrame?.[side];
        outer = Math.min(outer, (box.withIndent ? indent ?? 0 : 0) - (box.horizontal ?? 0));
      }
      for (const item of group) {
        if (item.kind === "paragraph") item.style[side] = (item.style[side] ?? 0) - outer;
        frameOf(item)![side === "left" ? "boxLeft" : "boxRight"] = outer;
      }
    }
  }
  for (const block of blocks) {
    if (block.kind !== "table" || !block.printFrame?.box) continue;
    const { box, joinAbove, joinBelow } = block.printFrame;
    const spacing = block.printSpacing ?? { before: 0, after: 0 };
    block.printSpacing = { ...spacing,
      before: spacing.before + (joinAbove ? 0 : paragraphEdge((box.before ?? 0) + (box.vertical ?? 0) + (box.openTop ? 0 : box.width))),
      after: spacing.after + (joinBelow ? 0 : paragraphEdge((box.after ?? 0) + (box.vertical ?? 0) + (box.openBottom ? 0 : box.width))) };
  }
}

/** Keep a short section together when the only overflow is caused by
 * leading empty rows. Explicit page breaks and answer areas are fixed. */
export function fitSectionStart(flow: HTMLElement, blocks: WordBlock[], height: number) {
  const first = blocks[0];
  if (first?.kind !== "paragraph" || !first.print?.blankHeight || !flow.firstElementChild ||
      blocks.some(b => b.kind !== "paragraph" || b.pageBreakBefore || b.pageBreakAfter ||
        b.print?.answerHeight || b.drawings?.length)) return;
  const node = flow.firstElementChild as HTMLElement;
  const space = parseFloat(node.style.marginTop);
  const excess = Math.ceil(flow.lastElementChild!.getBoundingClientRect().bottom - flow.getBoundingClientRect().top - height);
  if (excess > 0 && excess <= Math.min(first.print.blankHeight, space)) node.style.marginTop = space - excess + "px";
}

/** Empty rows stored before a hard break are real lines. When the
 * remaining space cannot fit the last row, move it as a whole, even
 * if the overflow would fall inside the renderer's subpixel tolerance. */
export function blankRowCut(start: number, target: number, end: number, count: number, gap: number) {
  if (count < 1 || gap <= 0 || target >= end || target <= end - gap) return;
  const pitch = gap / count;
  const cut = end - Math.ceil((end - target) / pitch) * pitch;
  if (cut > start + .5 && cut <= target) return cut;
}

/** A printed row includes its half-leading, even when the only ink
 * is a subscript or a fraction. Browser font boxes can overhang into
 * a neighbour. Group by vertical overlap, then cut the intervening
 * space halfway between the two rows. */
export function printedRows({ top, bottom }: LineBand, ink: LineBand[], pitch: number): LineBand[] {
  if (ink.length < 2 || bottom - top <= pitch + .5) return [{ top, bottom }];
  const rows: LineBand[] = [];
  for (const part of [...ink].sort((a, b) => a.top - b.top || b.bottom - a.bottom)) {
    const row = rows.at(-1);
    if (row && row.bottom - part.top > Math.min(row.bottom - row.top, part.bottom - part.top) / 2) {
      row.bottom = Math.max(row.bottom, part.bottom);
    }
    else rows.push({ ...part });
  }
  rows[0].top = top;
  rows[rows.length - 1].bottom = bottom;
  for (let i = 1; i < rows.length; i++) {
    const previous = rows[i - 1], current = rows[i];
    previous.bottom = current.top = (previous.bottom + current.top) / 2;
  }
  return rows;
}

/** Paragraph and question spacing only separate rows on the same page.
 * Do not consume explicit blank rows when dropping that spacing.
 * A writing area may contract to the room on the page, up to its minimum.
 * Below that minimum an unlocked area starts on the next page. */
export function answerAreaCut(pageTop: number, cut: number, nextTop: number, print: NonNullable<WordParagraph["print"]>) {
  const { answerHeight, answerMinimum = 0, answerLocked } = print;
  const separation = Math.max(print.questionGap ?? 0, print.metrics?.before ?? 0);
  if (separation && nextTop >= cut && nextTop - cut <= separation + .5) return nextTop;
  // A question gap follows its empty lines. If the cut has already
  // entered the last empty line, a fraction of that line and the gap
  // alone must not indent the next page. Keep intact lines and explicit
  // writing areas, including any minimum and lock constraints.
  if (!answerHeight && print.questionGap && print.blankLines && print.blankHeight &&
      nextTop > cut && nextTop - cut < separation + print.blankHeight / print.blankLines) return nextTop;
  if (!answerHeight && print.blankLines && print.blankHeight && nextTop > cut) {
    // Only the surplus above the blank row height can be discarded.
    const trailing = print.blankTrailing ?? 0;
    if (nextTop - cut <= separation + trailing) return nextTop;
    // Restart at a row boundary, even if the last page ended inside
    // the leading whitespace of an otherwise unbroken paragraph.
    return blankRowCut(pageTop, cut, nextTop - separation, print.blankLines, print.blankHeight) ?? cut;
  }
  if (!answerHeight || nextTop <= cut || nextTop - cut > answerHeight) return cut;
  const start = nextTop - answerHeight;
  if (cut - start >= answerMinimum - .5) return nextTop;
  if (answerLocked || start <= pageTop + .5) return cut;
  return start;
}

/** Distribute spare column height in proportion to the requested writing
 * areas. The gap preceding the first question of the next column can
 * belong to this one. Leave flow coordinates intact for subsequent cuts. */
export function answerOffsets(boxes: readonly { el: HTMLElement; top: number }[], blocks: ReadonlyMap<string, WordBlock>,
  first: number, end: number, top: number, cut: number, limit: number) {
  const areas = [];
  let room = Math.max(0, limit - cut), total = 0;
  for (let index = first; index <= end && index < boxes.length; index++) {
    const box = boxes[index], block = blocks.get(box.el.dataset.wordBlock!);
    if (block?.kind !== "paragraph" || block.pageBreakBefore || !block.print?.answerHeight) continue;
    const { answerHeight: height, answerMinimum = 0, answerWritten = 0, answerExpand, metrics } = block.print;
    const start = box.top - (metrics?.before ?? 0) - height;
    if (start < top - .5 || start >= cut) continue;
    const current = Math.min(height, cut - start);
    if (current < answerMinimum - .5 || !answerExpand && current >= height - .5) continue;
    areas.push({ index, height, current, answerMinimum, answerWritten, answerExpand });
    room += current + answerWritten;
    total += height + answerWritten;
  }
  if (!areas.length || Math.abs(room - total) < paperScale) return;
  const offsets = new Map<HTMLElement, number>();
  let shift = 0, index = first;
  for (const area of areas) {
    for (; index < area.index; index++) if (shift) offsets.set(boxes[index].el, shift);
    const requested = area.height + area.answerWritten;
    const share = Math.floor(room * (requested / total) / paperScale) * paperScale - area.answerWritten;
    const allocated = Math.max(area.answerMinimum, area.answerExpand ? share : Math.min(share, area.height));
    shift += allocated - area.current;
    room -= allocated + area.answerWritten;
    total -= requested;
  }
  for (; index < end; index++) offsets.set(boxes[index].el, shift);
  return { offsets, extra: shift };
}

/** Leave enough space for the whole diagram before the next question.
 * Measure first, then apply all clearances together to avoid repeated
 * layout. A taller solution or an existing writing area already suffices. */
export function clearQuestionFigures(flow: HTMLElement, blocks: WordBlock[], firstNew = 0) {
  const nodes = Array.from(flow.children) as HTMLElement[];
  const changes: [HTMLElement, number][] = [];
  for (const [index, block] of blocks.entries()) {
    if (block.kind !== "paragraph" || !nodes[index]) continue;
    // Layers without a text exclusion may span any number of later
    // paragraphs. Their containing paragraph does not own that space.
    const drawings = block.drawings?.filter(d => !d.overlay && !d.behind);
    if (!drawings?.length) continue;
    if ((block.styleId === "ee-prose" || block.heading) && block.print?.wrap) continue;
    let next = index + 1;
    for (; next < blocks.length; next++) {
      const following = blocks[next];
      if (following.kind !== "paragraph" || following.pageBreakBefore ||
          !["ee-analysis", "ee-answer", "ee-continuation"].includes(following.styleId ?? "")) break;
    }
    const target = nodes[next];
    // Earlier targets already include their clearance. A picture before
    // the batch boundary can still need space at the first new question.
    if (next < firstNew || !target || target.dataset.breakBefore) continue;
    const extent = Math.max(...drawings.map(d => d.y.offset + d.height));
    const needed = nodes[index].getBoundingClientRect().top + extent - target.getBoundingClientRect().top;
    if (needed > 0) {
      const gap = Math.max(parseFloat(target.style.marginTop) || 0, parseFloat(nodes[next - 1].style.marginBottom) || 0);
      changes.push([target, gap + needed]);
    }
  }
  for (const [node, space] of changes) node.style.marginTop = space + "px";
}

/** When a paragraph flows into the next column its first row has no
 * preceding descent to share. Joined frames also reserve their inset at
 * the cut, even though their side borders continue without a top rule. */
export function continuationInset(block?: WordBlock, tableTop?: number) {
  if (block?.kind !== "paragraph" || !block.print) return 0;
  const { leading, joinAbove, box, choices } = block.print;
  // The gap above options separates them from the preceding prompt.
  // At a column break it shares the opening space of the table.
  if (tableTop !== undefined && block.optionStarts && choices?.gapAbove && !box) {
    return -Math.min(tableTop, choices.verticalGap ?? (block.textStyle.size ?? size) / 4);
  }
  const frame = joinAbove && box ? (box.color ? box.width : 0) + (box.vertical ?? 0) : 0;
  // The blank rows before the paragraph stay on the previous page.
  // The first visible row here supplies its own half-leading.
  const before = tableTop !== undefined || block.pageBreakBefore || block.optionStarts ? 0 : (leading ?? 0) / 2;
  return frame + before;
}

/** Minimum extent in em, excluding the paragraph's leading. The
 * browser's text strut can otherwise hide short radicals and accents. */
function inlineMathExtent(math: Element, ascent: number, typography?: WordPrintTypography) {
  // A wide accent on a simple base shares the two 1/20-em side
  // bearings of the box. The arch adds .13 em plus its 1/8-em rise.
  const accent = math.querySelector('mover[accent="true"] > mo[stretchy="true"]:last-child');
  if (accent && /^[~^⏜⎴⏝ˇ]$/.test(accent.textContent ?? "") &&
      !math.querySelector("mover mover, munder, munderover, msup, msub, msubsup, msqrt, mroot, mtable")) {
    return 1 + .13 + 1 / 8 - 2 / 20;
  }
  if (math.querySelector("mover")) return 1.3;
  // A single-line delimiter balances its own face around the math
  // axis. The surrounding text contributes a separate ascent.
  const fence = math.querySelector("[data-ee-fence-face]");
  if (fence && !math.querySelector("msub, msup, msubsup, mroot, msqrt, munder, munderover, [data-ee-face=fzletter]")) {
    const face = fence.getAttribute("data-ee-fence-face")!;
    const high = bodyAscent(face) || symbolAscent;
    const group = fenceGroup(fence.querySelector("mo[fence]")?.textContent ?? null);
    const limits = fenceSize(high - .3, 1 - high + .3, group, typography);
    return Math.max(ascent, limits.top + .3) + limits.bottom - .3;
  }
  // A fixed-cell operand retains the full ascent above the axis.
  // Enclosing delimiters balance both sides, even for short letters.
  if (math.querySelector("mo[fence]") && math.querySelector("[data-ee-face=fzletter]") &&
      !math.querySelector("msub, msup, msubsup, mroot, msqrt, munder, munderover")) {
    return 2 * (songAscent - .3);
  }
  const index = math.querySelector("msup, msub, msubsup");
  // A prime on a simple base stays inside the normal text ascent.
  // A power on a stacked or fenced base can still raise the line.
  if (index?.localName === "msup" && index === math.firstElementChild && !index.nextElementSibling &&
      !index.firstElementChild?.querySelector("mfrac, msqrt, mroot, msup, msub, msubsup, mo[fence]") &&
      /^[′″‴⁗]+$/.test(index.lastElementChild?.textContent ?? "")) return 0;
  // Fallback math fonts do not stretch the fence around a powered
  // expression. Under a radical add the root's own top leading as well.
  const raised = 1.16;
  if (math.querySelector("msqrt msup mo[fence], mroot msup mo[fence]")) return raised + 1 / 8;
  if (!index && math.querySelector("msqrt") && !math.querySelector("msqrt msqrt, mroot, mo[fence]")) {
    // A radical adds one eighth of an em above the operand, with at
    // least one fifth below the baseline outside a surrounding box.
    return Math.max(ascent, .7 + 1 / 8) + .2;
  }
  if (math.querySelector("msqrt, mroot")) return index ? 1.15 : 1.125;
  if (index?.localName === "msubsup" && index.querySelector("msub") && index.querySelector("msup")) {
    // A second, smaller index in each slot keeps the descent of the
    // first index in addition to the offset of the lower slot.
    return ascent + .15 + (typography?.script ?? .6) * (1 - 891 / 1107);
  }
  if (math.querySelector("msup mo[fence]") && math.querySelector("[data-ee-face=fzletter]")) return raised;
  if (index?.localName === "msub" && !math.querySelector("msup, msubsup, msub msub") &&
      Array.from(math.querySelectorAll("msub > :last-child"))
        .every(row => /^[A-Z0-9△▱]+$/.test(row.textContent ?? ""))) {
    return symbolAscent + .2;
  }
  return index ? 1.08 : 0;
}

function applyFontMetrics(el: HTMLElement, block: WordParagraph, print: NonNullable<WordParagraph["print"]>,
  typography?: WordPrintTypography) {
  const pitch = block.style.linePixels, family = el.style.fontFamily;
  if (!pitch || !family) return .8;
  const context = metricContext ??= document.createElement("canvas").getContext?.("2d");
  if (!context) return .8;
  const font = (el.style.fontWeight || "normal") + " 1000px ";
  context.font = font + family;
  const { fontBoundingBoxAscent: above, fontBoundingBoxDescent: below } = context.measureText("国");
  if (!(above > 0 && below > 0 && Number.isFinite(above + below))) return .8;
  const ascent = above / (above + below);
  if (!el.dataset.eeLeaders && !print.mathRuns) return ascent;

  const em = block.textStyle.size ?? size;
  // A substitute face may have a very tall line box. Keep the printed
  // cell's ascent and descent for CJK text, even on rows with leaders.
  const legacy = legacyCjkFaces.has(block.textStyle.font ?? "");
  const fixed = legacy && !block.textStyle.latinFont;
  let height = mixedLineHeight(em, pitch, fixed ? songAscent : above, fixed ? 1 - songAscent : below, print.leading);
  if (el.dataset.eeLeaders && !print.vertical && block.inlines.some(node => node.kind === "text" && node.text.includes("\t"))) {
    const symbol = print.mathRuns?.some(run => run.face === "PM Extra" || run.face === "FS Math Type");
    if (symbol) {
      height = leaderPitch(em, pitch, block.textStyle.font, print.leading, height, !!((print.spacing ?? 0) & 0x100));
    } else {
      // The leader is painted after alignment. Its own font metrics
      // do not enter the line. Digits and CJK characters still share
      // the maximum ascent and descent of the faces used for text.
      height = tabTextPitch(em, pitch, block.textStyle.font, block.textStyle.latinFont, print.leading, print.tabTextFaces);
    }
  }
  if (!el.dataset.eeLeaders && print.mathRuns && block.textStyle.font &&
      !usesCjkCells(block.inlines, print.mathRuns, !!block.optionStarts, typography) &&
      block.inlines.some(item => item.kind === "text" && /[\p{Script=Han}，、；：．]/u.test(item.text))) {
    const roman = print.mathRuns.some(run => run.face === "Times New Roman");
    const symbol = print.mathRuns.some(run => run.face === "PM Extra" || run.face === "FS Math Type");
    const interval = (roman || symbol) && !((print.spacing ?? 0) & 0x100) &&
      (pitch <= em + (print.leading ?? 0) || !print.decoration && !block.optionStarts && block.inlines.every(node => node.kind === "text"))
      ? runPitch(em, pitch, print.leading, block.textStyle.font, roman, symbol) : undefined;
    let difference = 0;
    // Symbol runs have their own descent even without a Latin font.
    if (interval !== undefined) height = interval;
    else if (block.textStyle.font === "宋体" && symbol) {
      difference = songAscent - symbolAscent;
    } else if (legacy && block.textStyle.latinFont) {
      difference = Math.abs(songAscent - ascent);
    } else if (block.textStyle.latinFont && family.includes(",")) {
      // Canvas can report the first family's metrics even when it lacks
      // the requested ideograph. Measure the CJK fallback independently.
      context.font = font + family.slice(family.indexOf(",") + 1);
      const cjk = context.measureText("国");
      const total = cjk.fontBoundingBoxAscent + cjk.fontBoundingBoxDescent;
      if (total > 0 && Number.isFinite(total)) difference = Math.abs(cjk.fontBoundingBoxAscent / total - ascent);
    }
    height = Math.max(height, Math.min(pitch, em + (print.leading ?? 0)) + em * difference);
  }
  el.style.lineHeight = height + "px";
  // Empty paragraphs already carry their own pitch. A later mixed
  // line can grow around its math without stretching those rows.
  return ascent;
}

type Decoration = NonNullable<NonNullable<WordParagraph["print"]>["decoration"]>;

/** Expand the title area to fit the text. Additional cuts outside this
 * area split the remaining width, preserving symbols and end caps. */
function headingStrip(strip: HTMLElement, edge: Decoration, image: string) {
  const { width, start, end, cuts } = edge;
  const { left: extraLeft = 0, right: extraRight = 0, top = 0, bottom = 0 } = edge.outset ?? {};
  const painted = width + extraLeft + extraRight;
  const above = -top + "px", below = -bottom + "px";
  let container = strip, offset = 0, limit = width;
  if (edge.full && cuts?.length) {
    container = document.createElement("span");
    Object.assign(container.style, { display: "inline-flex", verticalAlign: "top", width: "100%", textIndent: "0" });
    const stops = [0, ...cuts, width];
    for (let i = 1; i < stops.length; i++) {
      const from = stops[i - 1], to = stops[i];
      if (from <= start && to >= end) {
        offset = from; limit = to;
        strip.style.minWidth = to - from + "px";
        container.append(strip);
      } else {
        const fixed = document.createElement("span");
        Object.assign(fixed.style, { flex: "0 0 " + (to - from) + "px", position: "relative" });
        const fill = document.createElement("span");
        Object.assign(fill.style, { position: "absolute", top: above, bottom: below,
          left: (from ? 0 : -extraLeft) + "px", right: (to === width ? -extraRight : 0) + "px",
          background: image + " " + (from ? -from - extraLeft : 0) + "px 0 / " + painted + "px 100% no-repeat" });
        fixed.append(fill);
        container.append(fixed);
      }
      if (to === width) break;
      const extend = document.createElement("span");
      const x = 100 * (to + extraLeft) / painted, half = Math.min(x, 100 - x, 50 / painted);
      Object.assign(extend.style, { flex: "1 0 0", marginTop: above, marginBottom: below, borderImageSource: image, borderImageWidth: "0",
        borderImageSlice: `0 ${100 - x - half}% 0 ${x - half}% fill` });
      container.append(extend);
    }
  } else if (edge.full) strip.style.width = "100%";
  const left = start - offset, right = limit - end;
  strip.style.paddingInline = left + "px " + right + "px";
  const background = document.createElement("span");
  Object.assign(background.style, { position: "absolute", top: above, bottom: below, pointerEvents: "none", overflow: "hidden",
    left: (offset ? 0 : -extraLeft) + "px", right: (limit === width ? -extraRight : 0) + "px" });
  const layer = document.createElement("span");
  const prefix = start + extraLeft, suffix = width - end + extraRight;
  Object.assign(layer.style, { position: "absolute", top: "0", bottom: "0",
    left: (offset ? -offset - extraLeft : 0) + "px", right: (limit === width ? 0 : limit - width - extraRight) + "px",
    borderStyle: "solid", borderWidth: "0 " + suffix + "px 0 " + prefix + "px", borderColor: "transparent",
    borderImageSource: image, borderImageSlice: `0 ${suffix / painted * 100}% 0 ${prefix / painted * 100}% fill` });
  background.append(layer);
  strip.append(background);
  return { container, offset };
}

/** Apply print treatments without changing the editable paragraph. */
export function stylePrintNode(el: HTMLElement, block: WordBlock, theme: string, urls: WordAssetUrls, typography?: WordPrintTypography) {
  if (block.kind !== "paragraph" || !block.print) return;
  if (block.print.metrics && !block.print.anchor) {
    // Resolve the logical indents first. The paper caches the first
    // line and subsequent lines as separate absolute positions. A
    // fixed caption keeps its own position within the column.
    const { left = 0, right = 0, indent = 0 } = block.style;
    const { boxLeft = 0, boxRight = 0, caption } = block.print;
    const rest = paragraphEdge(left + boxLeft);
    const first = caption?.fixed ?? paragraphEdge(left + boxLeft + indent);
    el.style.paddingLeft = Math.max(0, rest - boxLeft) + "px";
    el.style.paddingRight = Math.max(0, paragraphEdge(right + boxRight) - boxRight) + "px";
    if (indent || first !== rest) el.style.textIndent = (first - rest) + "px";
  }
  if (block.print.rowRule && !block.printSpaceOnly) markRowRule(el, block.print.rowRule);
  // Prefer a lighter Song fallback for regular body text. A single-weight
  // family still resolves to its regular face.
  if (!block.textStyle.bold) {
    const face = block.textStyle.font ?? "";
    el.style.fontWeight = face === "宋体" || legacyCjkFaces.has(face) ? "300" : "normal";
  }
  if (block.print.distributed && block.style.align === "justify") el.style.textAlignLast = "justify";
  // An embedded drawing participates in the same line metrics as text.
  // Tall objects need half the additional leading on each side. Absolute
  // anchors already include the reserved distance to the following row.
  if (!block.print.anchor && block.print.leading !== undefined && el.querySelector("img")) {
    const leading = Math.floor(block.print.leading / (paperScale * 2)) * paperScale;
    const single = picture(block), inset = single?.frameInset;
    const last = block.inlines.at(-1);
    if (single && last?.kind === "text" && last.text.endsWith("\n")) {
      // A terminal soft break starts one more row. Pre-wrapped text
      // needs an inline box on that row to preserve its line height.
      const end = el.ownerDocument.createElement("span");
      end.style.display = "inline-block";
      el.append(end);
    }
    const sources = block.inlines.filter(item => item.kind === "image");
    let sourceIndex = 0;
    for (const image of el.querySelectorAll<HTMLElement>("img")) {
      if (image.closest(".chalk-word-drawing")) continue;
      const source = sources[sourceIndex++];
      if (inset) {
        image.style.maxWidth = "none";
        // An oversized line has no free space for centering or end
        // alignment. Let its transparent frame consume the shortage
        // without pulling the left edge past the paragraph origin.
        image.style.marginInline = "0 " + (-2 * inset) + "px";
      } else image.style.marginInline = ".05em";
      if (source?.height && source.printBaseline !== undefined) {
        const em = block.textStyle.size ?? size;
        const baseline = !single || !!block.optionStarts;
        const box = canvasMetrics(source.printBaseline, source.height, em, block.style.linePixels ?? em,
          block.print.leading, { baseline, borrow: !!((block.print.spacing ?? 0) & 0x100) });
        image.style.marginBlock = box.top + "px " + box.bottom + "px";
        if (baseline) image.style.verticalAlign = -(box.bottom + box.descent) + "px";
      } else if (block.optionStarts) image.style.verticalAlign = "baseline";
      else image.style.marginBlock = leading + "px";
    }
  }
  if (block.style.tabStops?.some(stop => stop.leader === "dot")) {
    // A dot leader is a repeating baseline glyph with a quarter-em advance.
    el.dataset.eeLeaders = block.textStyle.bold ? "bold" : "normal";
  }
  // Forced breaks are cut at the border box, excluding margins.
  if (block.pageBreakBefore && block.style.before) {
    el.style.paddingTop = block.style.before + "px";
    el.style.marginTop = "0";
  }
  const edge = block.print.decoration;
  const ascent = el.dataset.eeLeaders || block.print.mathRuns || edge
    ? applyFontMetrics(el, block, block.print, typography) : .8;
  if (block.heading === 1 && block.style.align === "center") {
    // A trailing tab on a centered title carries a right-aligned note.
    const tab = el.querySelector<HTMLElement>("[data-word-tab]");
    const note = el.lastElementChild as HTMLElement | null;
    if (tab && note && !tab.parentElement?.textContent && tab.parentElement?.nextElementSibling === note &&
        !note.querySelector("img, math")) {
      el.style.position = "relative";
      tab.remove();
      Object.assign(note.style, { position: "absolute", right: "0", bottom: "0" });
    }
  }
  if (block.optionStarts) {
    const choices = block.print.choices;
    const pictures = el.querySelector("img");
    for (const [index, option] of el.querySelectorAll<HTMLElement>(":scope > [data-word-option]").entries()) {
      option.style.paddingRight = choices ? "0" : "2.5em";
      // Different picture heights still share one option-label baseline.
      if (pictures) option.style.verticalAlign = "baseline";
      const label = option.firstElementChild?.firstChild;
      if (label?.nodeType !== 3) continue;
      const original = /^[A-Z]+．/.exec(label.textContent ?? "")?.[0];
      if (!original) continue;
      const mark = document.createElement("span");
      mark.style.color = choices?.labelColor ?? theme;
      mark.textContent = choices ? optionLabel(choices, index) : original;
      if (choices) {
        mark.style.display = "inline-block";
        mark.style.whiteSpace = "pre";
        mark.style.width = choiceLabelWidth(mark.textContent, choices.labelFace) + "em";
      }
      label.textContent = (label.textContent ?? "").slice(original.length);
      label.before(mark);
    }
  }
  if ((block.print.mathRuns || typography) && !block.optionStarts && !block.style.align &&
      (block.styleId === "ee-analysis" || block.styleId === "ee-question" || block.styleId === "ee-continuation")) el.style.textAlign = "justify";
  for (const text of el.querySelectorAll<MathMLElement>("math mtext")) text.style.fontFamily = el.style.fontFamily;
  // Centered arrow annotations are lines of text at the base size. A
  // nested subscript still takes its own scale from the equation style.
  for (const label of el.querySelectorAll<MathMLElement>("math mo[minsize] ~ *, math [data-ee-shaft] ~ *")) {
    const tag = label.parentElement!.localName;
    const above = tag === "mover" || tag === "munderover" && !label.nextElementSibling;
    label.style.fontSize = "1em";
    label.style.setProperty("math-style", "normal");
    if (above) label.style.paddingBottom = ".25em";
    else label.style.paddingTop = ".25em";
  }
  for (const fraction of el.querySelectorAll<MathMLElement>("mfrac")) {
    fraction.setAttribute("displaystyle", "true");
    const small = fraction.hasAttribute("data-ee-small");
    if (small) {
      const scale = fraction.closest("[data-ee-box], msub, msup, msubsup") ? typography?.boxFraction : typography?.smallFraction;
      fraction.style.fontSize = (scale ?? .8) + "em";
    }
    // The bar overhangs the wider row. Short fractions also reserve
    // a minimum span, so their single digits stay clear of either end.
    if (fraction.hasAttribute("linethickness")) continue;
    for (const row of fraction.querySelectorAll<MathMLElement>(":scope > mrow")) {
      row.style.paddingInline = small ? ".1125em" : ".15em";
      row.style.minWidth = ".9em";
      row.style.boxSizing = "border-box";
    }
    // The rule begins one quarter of a side bearing inside the box.
    fraction.style.paddingLeft = small ? ".0375em" : ".05em";
    fraction.style.paddingRight = small ? ".1125em" : ".15em";
  }
  // The ink of a stacked fraction or equation system can extend beyond
  // the text strut. Allow clearance above and below its bounding box.
  const leading = formulaLeading(block.print), borrowed = (block.print.leading ?? 0) - leading;
  const clearance = (em: number) => borrowed ? Math.max(0, em * (block.textStyle.size ?? size) - borrowed / 2) + "px" : em + "em";
  for (const math of el.querySelectorAll("math")) {
    const fraction = math.querySelector("mfrac"), rows = math.querySelectorAll("mtr");
    const holder = math.parentElement;
    if (!holder) continue;
    // A stacked formula starts its own inline formatting context. Inheriting
    // a question's hanging indent can collapse its entire advance to zero.
    if (fraction || rows.length) holder.style.textIndent = "0";
    if (math.querySelector(":scope > [data-ee-circle]:only-child")) continue;
    if (fraction && scriptFraction(math)) {
      // Keep the base on the text baseline. A fraction in a script
      // needs room on the script's side only.
      holder.style.display = "inline-block";
      holder.style.whiteSpace = "nowrap";
      if (math.firstElementChild?.localName === "msub") holder.style.paddingBottom = clearance(.34);
      else holder.style.paddingTop = clearance(.34);
      continue;
    }
    const em = parseFloat(holder.style.fontSize) || (block.textStyle.size ?? size);
    if (!fraction && !rows.length) {
      const reading = math.querySelector<MathMLElement>(":scope > [data-ee-pinyin]:only-child");
      if (reading) {
        stylePinyin(reading, holder, em, leading, bodyAscent(block.textStyle.font) || ascent);
        continue;
      }
      // Stacked annotations may occupy a full-size box on either side
      // of a text base. Only the annotated side grows beyond the strut.
      const stack = math.querySelector(":scope > [data-ee-stack=full]:only-child");
      if (stack && !stack.querySelector("msub, msup, munder, mover, munderover, msqrt, mroot")) {
        const above = stack.localName !== "munder" ? em : 0;
        const below = stack.localName !== "mover" ? em : 0;
        const bottom = (1 - ascent) * em + below + leading / 2;
        Object.assign(holder.style, { display: "inline-block", textIndent: "0", lineHeight: "1",
          boxSizing: "border-box", height: above + em + below + leading + "px",
          paddingTop: above + "px", verticalAlign: -bottom + "px" });
        for (const row of Array.from(stack.children).slice(1)) row.setAttribute("scriptlevel", "0");
        continue;
      }
      // A power on a typed closing delimiter starts .35 em inside
      // the full-height cell. Only its remaining ascent extends it.
      const power = math.firstElementChild;
      if (power?.localName === "msup" && !power.nextElementSibling && closingDelimiter(power) &&
          /^\d+$/.test(power.lastElementChild?.textContent ?? "")) {
        const extent = 1 + Math.max(0, .7 * (typography?.script ?? .6) - .35);
        const height = extent * em + leading;
        if (height > (parseFloat(el.style.lineHeight) || 0)) holder.style.lineHeight = height + "px";
        continue;
      }
      // Short indices fit in the mixed Latin/CJK strut. Use the
      // script's cap height and baseline shift instead of adding a
      // second allowance for the surrounding font's descent.
      if (parseFloat(el.style.lineHeight) > em + leading && math.querySelector("msup, msub, msubsup") &&
          !math.querySelector("mo[fence], mroot, msqrt, munder, mover, msup msup, msub msub, msubsup :is(msup, msub)") &&
          Array.from(math.querySelectorAll(":is(msub, msup, msubsup) > :not(:first-child)"))
            .every(row => /^\d+$/.test(row.textContent ?? "") ||
              row.parentElement?.localName === "msup" && .35 + .7 * (typography?.script ?? .6) <= (bodyAscent(block.textStyle.font) || ascent) &&
              /^[A-Za-z0-9+−-]+$/.test(row.textContent ?? "") && !/[gjpqy]/.test(row.textContent ?? ""))) continue;
      const latinOnly = math.querySelector("[data-ee-fence-face]") &&
        !block.inlines.some(item => item.kind === "text" && /[\p{Script=Han}，、；：．]/u.test(item.text));
      const extent = inlineMathExtent(math, latinOnly ? symbolAscent : bodyAscent(block.textStyle.font) || ascent, typography);
      const height = extent * em + leading;
      if (extent && height > (block.style.linePixels ?? 0)) holder.style.lineHeight = height + "px";
      continue;
    }
    Object.assign(holder.style, { display: "inline-block", verticalAlign: "middle",
      letterSpacing: "normal", lineHeight: "1", paddingBlock: clearance(rows.length ? .09 : .28) });
    if (rows.length) styleEquationRows(math, holder, em, leading, typography);
  }
  // The equation box selects the size list. Each script is relative to
  // its own base, including those inside reduced fractions and matrices.
  for (const script of el.querySelectorAll<MathMLElement>("msub > :last-child, msup > :last-child, msubsup > :not(:first-child), [data-ee-limit]")) {
    const scale = limitScale(typography, script.dataset.eeLimit, !!script.closest("[data-ee-box]"));
    script.style.fontSize = scale + "em";
    // A script on a zero-width character starts a separate index. Keep
    // its inter-character gap and the previous index's right bearing.
    const index = script.parentElement!;
    const spacer = index.firstElementChild?.querySelector(':scope > mspace[width="0em"]:only-child');
    if (spacer) {
      const separation = .18 + scale / 4;
      spacer.setAttribute("width", (index.parentElement?.localName === "math" ? separation : separation / 2) + "em");
    }
  }
  // An empty equation line retains a half-em slot between delimiters.
  for (const row of el.querySelectorAll<MathMLElement>("mo[fence] + mrow:empty")) row.style.paddingRight = ".5em";
  // The normal inter-operator gap is halved within equation boxes.
  for (const op of el.querySelectorAll<MathMLElement>("math mo")) {
    if (op.closest("[data-ee-shaft]")) {
      if (op.textContent === "-") op.textContent = "−";
      op.setAttribute("lspace", "0");
      op.setAttribute("rspace", "0");
      continue;
    }
    if (typography && /^[，、；：]$/.test(op.textContent ?? "")) {
      op.setAttribute("lspace", "0");
      op.setAttribute("rspace", "0");
      op.style.letterSpacing = (typography.punctuation === "center" ? 0 : typography.minimumWidth - 1) + "em";
      continue;
    }
    // Infinity is an operand. The surrounding signs own the spacing.
    if (op.textContent === "∞") {
      op.setAttribute("lspace", "0");
      op.setAttribute("rspace", "0");
      continue;
    }
    if (!mathOperator(op.textContent ?? "")) continue;
    const previous = op.previousElementSibling;
    if (/^[+−±-]$/.test(op.textContent ?? "") && (!previous || (previous.localName === "mo" &&
        (mathOperator(previous.textContent ?? "") || /^[([{]$/.test(previous.textContent ?? ""))))) {
      op.setAttribute("lspace", "0");
      op.setAttribute("rspace", "0");
      continue;
    }
    if (previous) op.setAttribute("lspace", ".09em");
    if (op.nextElementSibling && previous) {
      const next = op.nextElementSibling;
      const sign = next.localName === "mo" && /^[+−±-]$/.test(next.textContent ?? "");
      op.setAttribute("rspace", sign ? "0" : ".09em");
    }
  }
  for (const op of el.querySelectorAll("msub mo")) {
    op.setAttribute("lspace", "0"); op.setAttribute("rspace", "0");
  }
  if (block.print.vertical) {
    const parent = el.dataset.wordOptions ? ":scope > [data-word-option]" : ":scope";
    for (const piece of el.querySelectorAll<HTMLElement>(parent + " > :is(span, img)")) {
      if (piece.matches(".chalk-word-drawing, .chalk-word-marker, [data-word-tab], [data-word-note-ref]") ||
          piece.style.verticalAlign === "super" || piece.style.verticalAlign === "sub") continue;
      piece.style.verticalAlign = block.print.vertical;
      // A fixed paragraph line-height would force even a larger run to
      // occupy the default text box, neutralizing top/bottom alignment.
      const em = parseFloat(piece.style.fontSize);
      if (piece.style.fontSize.endsWith("px") && em > (block.textStyle.size ?? size) && !piece.style.lineHeight) {
        piece.style.lineHeight = Math.max(block.style.linePixels ?? 0, em + (block.print.leading ?? 0)) + "px";
      }
    }
  }
  // The options already carry a complete line, including leading. The
  // parent strut can otherwise add a second descent below every grid row.
  if (el.dataset.wordOptions && el.style.lineHeight) {
    for (const option of Array.from(el.children)) (option as HTMLElement).style.lineHeight = el.style.lineHeight;
    el.style.lineHeight = "0";
  }
  let marker = el.querySelector<HTMLElement>(".chalk-word-marker");
  const artwork = edge && assetUrl(urls, edge.asset);
  if (!marker && artwork && block.styleId !== "ee-question") {
    marker = document.createElement("span");
    el.prepend(marker);
  }
  if (!marker && block.heading && block.print.illustrated && block.textStyle.color === "#ffffff") {
    const title = document.createElement("span");
    Object.assign(title.style, { display: "inline-block", color: "white", background: theme, paddingInline: ".8em",
      borderRadius: ".25em", maxWidth: "100%", boxSizing: "border-box", verticalAlign: "top" });
    while (el.firstChild) title.append(el.firstChild);
    el.append(title);
  }
  if (!marker) return styleFrame(el, block, theme);
  marker.style.textIndent = "0";
  if (edge && artwork) {
    const strip = document.createElement("span");
    const heading = block.styleId !== "ee-question";
    const width = heading ? edge.width : Math.max(edge.start, Math.abs(block.style.indent ?? 0));
    Object.assign(strip.style, { position: "relative", display: "inline-block", textIndent: "0", boxSizing: "border-box",
      minWidth: `min(100%, ${width}px)`, minHeight: edge.height + "px", verticalAlign: heading ? "top" : "middle", maxWidth: "100%" });
    const image = `url("${artwork}")`;
    const { container, offset } = heading ? headingStrip(strip, edge, image) : { container: strip, offset: 0 };
    if (heading) {
      const labelWidth = 2 * Math.min(edge.labelX, edge.start - edge.labelX);
      if (labelWidth > 0) marker.dataset.eeLabelWidth = String(labelWidth);
    } else if (edge.outset) {
      const fill = document.createElement("span");
      const { left, right, top, bottom } = edge.outset;
      Object.assign(fill.style, { position: "absolute", pointerEvents: "none", left: -left + "px", top: -top + "px",
        width: edge.width + left + right + "px", height: edge.height + top + bottom + "px",
        background: image + " 0 0 / 100% 100% no-repeat" });
      strip.append(fill);
    } else {
      strip.style.background = image + " 0 0 / " + edge.width + "px " + edge.height + "px no-repeat";
    }
    Object.assign(marker.style, { position: "absolute", whiteSpace: "nowrap", transform: "translateX(-50%)",
      left: (edge.labelX - offset) + "px", top: (edge.labelY - (block.markerStyle?.size ?? size) * .34) + "px",
      lineHeight: "0", textAlign: "center" });
    marker.textContent = block.marker ?? "";
    // A pictorial prefix is part of the paths. Keep its text in the
    // marker for selection and accessibility, but print the digits once.
    if (!heading && block.print.label && block.marker !== block.print.label) {
      const label = block.print.label;
      const index = block.marker?.indexOf(label) ?? -1;
      if (index < 0) marker.textContent = label;
      else {
        const hidden = (text: string) => {
          const part = document.createElement("span");
          part.style.fontSize = "0";
          part.textContent = text;
          return part;
        };
        const text = block.marker!;
        marker.replaceChildren(hidden(text.slice(0, index)), label, hidden(text.slice(index + label.length)));
      }
    }
    marker.replaceWith(container);
    strip.append(marker);
    if (heading) {
      const pad = framePadding(edge.height, edge.baseline, block.textStyle.size ?? size,
        block.print.metrics?.linePixels ?? edge.height, ascent, block.print.leading);
      const before = (parseFloat(el.style.paddingTop) || 0) + (block.heading && block.pageBreakBefore && !block.print.metrics ? size : 0);
      el.style.paddingTop = before + pad.top + "px";
      el.style.paddingBottom = pad.bottom + "px";
      const content = document.createElement("span");
      Object.assign(content.style, { display: "block", textAlign: edge.align === 2 ? "center" : edge.align === 1 ? "right" : "left",
        lineHeight: edge.height + "px", position: "relative",
        top: (edge.baseline - edge.height / 2 - (block.textStyle.size ?? size) * .34) + "px" });
      while (container.nextSibling) content.append(container.nextSibling);
      strip.append(content);
      // The strip's own text and padding set the entire heading height.
      el.style.lineHeight = "0";
    }
  } else if (block.styleId === "ee-question" || (block.heading && block.print.labelLayout)) {
    // The list marker has its own typeface but shares the paragraph baseline.
    // Its browser font strut must not add leading to every question.
    const layout = block.print.labelLayout;
    Object.assign(marker.style, { display: "inline-block", minWidth: Math.abs(block.style.indent ?? 20) + "px",
      paddingRight: (layout?.gap ?? .2) + "em", boxSizing: "border-box", lineHeight: "0", textAlign: layout?.align ?? "right",
      whiteSpace: "nowrap", fontWeight: block.markerStyle?.bold ? "bold" : "normal" });
    marker.textContent = block.heading ? block.marker ?? "" : block.print.label ?? block.marker?.replace(/．$/, ".") ?? "";
    // The final ideographic separator takes half an em in a list label.
    if (/[、．，]$/.test(marker.textContent)) {
      const separator = document.createElement("span");
      separator.textContent = marker.textContent.slice(-1);
      marker.textContent = marker.textContent.slice(0, -1);
      separator.style.letterSpacing = "-.5em";
      marker.append(separator);
    }
  } else if (block.styleId === "ee-analysis" || block.styleId === "ee-answer") {
    const { caption } = block.print;
    setCaptionText(marker, block.marker ?? "");
    const reserve = caption?.fixed !== undefined && !((block.print.spacing ?? 0) & 2) ? block.print.metrics?.indent ?? 0 : 0;
    Object.assign(marker.style, { display: "inline-block", boxSizing: "border-box", whiteSpace: "nowrap", lineHeight: "0",
      minWidth: Math.max(0, reserve - (block.style.indent ?? 0)) + "px",
      paddingRight: (caption?.gap ?? .2 * (block.textStyle.size ?? size)) + "px" });
  }
  styleFrame(el, block, theme);
}

function styleFrame(el: HTMLElement, block: WordParagraph, theme: string) {
  if (!block.print) return;
  const { joinAbove, joinBelow, box, boxLeft, choices } = block.print;
  // A choice group and a frame both set a minimum clearance at each
  // end. Paragraph spacing and hard-break insets remain independent.
  const gap = block.optionStarts ? choices?.verticalGap ?? (block.textStyle.size ?? size) / 4 : 0;
  const addInset = (padding: string, inset: number) => padding ? `calc(${padding} + ${inset}px)` : inset + "px";
  const clearance = (gap: number, outside: number, stroke: number) =>
    paragraphEdge(Math.max(gap, outside + (box?.vertical ?? 0) + stroke)) - outside;
  const framed = box && boxLeft !== undefined;
  const above = choices?.gapAbove === false ? 0 : gap, below = choices?.gapBelow === false ? 0 : gap;
  const topSpace = framed && !joinAbove ? clearance(above, box.before ?? 0, box.openTop ? 0 : box.width) : above;
  const bottomSpace = framed && !joinBelow ? clearance(below, box.after ?? 0, box.openBottom ? 0 : box.width) : below;
  if (topSpace > 0) el.style.paddingTop = addInset(el.style.paddingTop, topSpace);
  if (bottomSpace > 0) el.style.paddingBottom = addInset(el.style.paddingBottom, bottomSpace);
  if (block.print.frame) paintFrame(el, block.print, theme, block);
}

export function paintTableFrame(content: HTMLElement, table: WordTable, theme: string,
  { top, bottom }: { top: number; bottom: number }, start: number, end: number, shift: number) {
  const frame = table.printFrame;
  if (!frame?.box) return;
  const joinAbove = frame.joinAbove || top < start - .25;
  const joinBelow = frame.joinBelow || bottom > end + .25;
  const from = Math.max(start, top - (table.printSpacing?.before ?? 0) + (joinAbove ? 0 : frame.box.before ?? 0));
  const to = Math.min(end, bottom + (table.printSpacing?.after ?? 0) - (joinBelow ? 0 : frame.box.after ?? 0));
  const el = content.ownerDocument.createElement("div");
  el.setAttribute("aria-hidden", "true");
  paintFrame(el, { ...frame, joinAbove, joinBelow }, theme);
  Object.assign(el.style, { position: "absolute", pointerEvents: "none", left: "0", right: "0",
    top: shift + from - start + "px", height: to - from + "px" });
  content.append(el);
}

function paintFrame(el: HTMLElement, frame: NonNullable<WordTable["printFrame"]>, theme: string, block?: WordParagraph) {
  const { joinAbove, joinBelow, box, boxLeft, boxRight } = frame;
  const radius = box && !box.rounded ? "0" : ".5em";
  const top = joinAbove || box?.openTop ? "0" : radius, bottom = joinBelow || box?.openBottom ? "0" : radius;
  Object.assign(el.style, { boxSizing: "border-box", background: box?.fill ?? "transparent",
    borderRadius: [top, top, bottom, bottom].join(" ") });
  const compound = box && box.dash >= 5 && box.dash <= 14;
  const lineStyle = compound ? "double" : box?.dash === 2 ? "dotted" : box?.dash ? "dashed" : "solid";
  const width = Math.max(compound ? 3 : .5, box?.width ?? 1);
  let rule = el;
  if (boxLeft !== undefined) {
    el.style.marginLeft = boxLeft + "px";
    el.style.marginRight = boxRight + "px";
    if (block && !joinAbove && box?.before) el.style.marginTop = box.before + (block.pageBreakBefore ? 0 : block.style.before ?? 0) + "px";
    if (block && !joinBelow && box?.after) el.style.marginBottom = box.after + (block.style.after ?? 0) + "px";
    if (box?.color || box?.fill && joinAbove) {
      // Ink and reserved space have different resolutions. CSS borders
      // round to device pixels, which would change the page breaks.
      if (block) el.style.paddingLeft = Math.max(box.color ? width : 0, block.style.left ?? 0) + "px";
      if (block) el.style.paddingRight = Math.max(box.color ? width : 0, block.style.right ?? 0) + "px";
      el.style.position = "relative";
      el.style.border = "none";
      rule = el.ownerDocument.createElement("span");
      rule.setAttribute("aria-hidden", "true");
      rule.dataset.eeRule = "";
      Object.assign(rule.style, { position: "absolute", inset: "0", pointerEvents: "none", borderRadius: "inherit" });
      if (joinAbove && block?.style.before) {
        // Cover the inter-paragraph margin without moving text, figures
        // or the measured cut positions inside a continuous frame.
        el.style.isolation = "isolate";
        rule.style.zIndex = "-1";
        rule.style.top = -block.style.before + "px";
        rule.style.background = box.fill ?? "transparent";
      }
      el.append(rule);
    }
  }
  rule.style.border = box && !box.color ? "none" : width + "px " + lineStyle + " " + (box?.color ?? theme);
  if (joinAbove || box?.openTop) rule.style.borderTop = "none";
  if (joinBelow || box?.openBottom) rule.style.borderBottom = "none";
}

/** A paragraph border spans the whole paragraph. Ruled paper has a
 * separate stroke for every visual line in a paragraph or table cell. */
export function paintRowRules(root: HTMLElement) {
  const range = document.createRange();
  for (const layer of root.querySelectorAll<SVGSVGElement>("svg[data-ee-row-rule]")) {
    const el = layer.parentElement!;
    const r = el.getBoundingClientRect(), origin = layer.getBoundingClientRect();
    const top = r.top + (parseFloat(el.style.paddingTop) || 0);
    const bottom = r.bottom - (parseFloat(el.style.paddingBottom) || 0);
    const left = parseFloat(el.style.paddingLeft) || 0;
    const right = origin.width - (parseFloat(el.style.paddingRight) || 0);
    const pitch = parseFloat(el.style.lineHeight) || parseFloat(el.dataset.wordLinePixels ?? "");
    const ink: LineBand[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      if (text.parentElement?.closest("math,[aria-hidden]")) continue;
      range.selectNodeContents(text);
      for (const rect of range.getClientRects()) if (rect.height) ink.push(rect);
    }
    for (const item of el.querySelectorAll("img,math,br")) {
      const rect = item.getBoundingClientRect();
      if (rect.height) ink.push(rect);
    }
    const rows = printedRows({ top, bottom }, ink, pitch);
    layer.firstElementChild!.setAttribute("d", rows.map(row =>
      `M${left} ${row.bottom - origin.top} H${Math.max(left, right)}`).join(" "));
  }
}
