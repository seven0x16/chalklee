import { coordinateAxes } from "./axes";
import { BondGroup, chemicalBond } from "./bonds";
import { readTable, type TableStyles } from "./table";
import { brushCost, brushFill, imagePixels, imageSource, readBrush } from "./brush";
import { defaultTextSize, paperScale } from "./metrics";
import { inkOpacity, printColor } from "./styles";
import { dimension } from "./dimensions";
import { bindCaps, lineCap } from "./lineCaps";
import { pen } from "./pen";
import { QuestionLayout, type choiceStyle } from "./choices";
import { crossoverPath, jointFigure, linkPath } from "./lineShapes";
import { type Point, identity, apply, compose, pathBounds, pathData } from "./geometry";
import { readContours } from "./contours";
import { readRepetition, repeatInk } from "./repetition";
import { gridPath, scaleDrawing } from "./scales";
import { liquid } from "./liquid";
import { formText, readFrame, textArea } from "./formText";
import { romanLabelUnits } from "./labelBoxes";
import { formulaLabel, frameLabel, readFormulaLabel, type LabelPicture } from "./formulaLabels";
import { embeddedPicture, mediaEnd, mediaSymbol, picturePlacement } from "./embedded";
import type { IndexedPicture } from "./pictures";
import { adjustedPicture, adjustmentCost } from "./imageAdjustments";
import { diagramTable } from "./diagramTable";
import type { ParagraphStyle, TextStyle, WordAsset, WordInline, WordPageSettings, WordPaperLayer, WordPrintMathRun, WordPrintTypography, WordTabStop } from "../model";
import { type Binary, type Matrix, type StringLookup, canvasFlags, canvasTail, escapeXml, holderEnd, isCanvas, labelAnchor, readLine, readMatrix } from "./binary";
import type { PageFill } from "./styleSheet";

export type { Matrix } from "./binary";

const rgb = (data: Binary, p: number) => "#" + [2, 1, 0].map(i => data.byte(p + i).toString(16).padStart(2, "0")).join("");
const connector = (kind: number, tag: number) => kind === 0x3a03 && (tag >= 0x9001 && tag <= 0x9003 || tag === 0x9404);

/** Keep the labels of a child drawing in the same document as its parent.
 * The only vector sources here are our own canvases and metafile renderers.
 * Each placement needs its own namespace for clips, filters and patterns. */
function pictureElement(asset: WordAsset | null, key: number | "title", x: number, y: number, width: number, height: number, stretch = false) {
  const box = () => `x="${x}" y="${y}" width="${width}" height="${height}"`;
  // A lone bitmap can defer its data URI until the whole frame is known.
  // NUL cannot occur in the generated XML or in a data URI.
  const href = () => asset ? imageSource(asset) : "\0";
  const image = () => stretch
    ? `<image preserveAspectRatio="none" ${box()} href="${href()}"/>`
    : `<image href="${href()}" ${box()}/>`;
  if (asset?.mime !== "image/svg+xml") return image();
  const svg = new TextDecoder().decode(asset.bytes);
  if (!svg.includes("<text") && !svg.includes("data-chalklee-math=")) return image();
  const header = svg.slice(0, svg.indexOf(">") + 1);
  const view = / viewBox="([-+\d.eE ]+)"/.exec(header)?.[1];
  if (!view || !svg.endsWith("</svg>")) return image();
  const join = header.includes('stroke-linejoin="round"') ? "round" : "miter";
  // An image clips at its fitted edges. A nested SVG would otherwise
  // expose out-of-frame ink in the unused space on either side.
  if (!stretch && !header.includes('preserveAspectRatio="none"')) {
    const [, , w, h] = view.split(" ").map(Number);
    if (!(w > 0 && h > 0)) return image();
    const scale = Math.min(width / w, height / h);
    x += (width - scale * w) / 2;
    y += (height - scale * h) / 2;
    width = scale * w;
    height = scale * h;
  }
  let body = svg.slice(header.length);
  if (body.includes(' id="')) {
    body = body.replace(/<[^<>]+>/g, tag =>
      tag.replace(/ (?:id="|href="#|[\w-]+="url\(#)/g, prefix => prefix + `pic${key}-`));
  }
  return `<svg ${box()} viewBox="${view}" preserveAspectRatio="none" overflow="hidden" stroke-linejoin="${join}">` + body;
}

/** Only the first two points bound the picture on paper. The third
 * packs the left/right and top/bottom crop in ten-thousandths of the
 * original image. Keep the original pixels, including on mirrored axes. */
function placedPicture(asset: WordAsset | null, key: number, [x, y]: Point, [x2, y2]: Point, crop?: Point) {
  const width = Math.abs(x2 - x), height = Math.abs(y2 - y);
  const flip = x2 < x || y2 < y;
  const leftEdge = flip ? 0 : x, topEdge = flip ? 0 : y;
  let picture: string;
  if (crop && (crop[0] || crop[1])) {
    const left = crop[0] & 0xffff, right = crop[0] >> 16, top = crop[1] & 0xffff, bottom = crop[1] >> 16;
    const w = Math.max(10, 10000 - left - right), h = Math.max(10, 10000 - top - bottom);
    picture = `<svg x="${leftEdge}" y="${topEdge}" width="${width}" height="${height}" viewBox="${left} ${top} ${w} ${h}" preserveAspectRatio="none" overflow="hidden">`
      + pictureElement(asset, key, 0, 0, 10000, 10000, true) + "</svg>";
  } else picture = pictureElement(asset, key, leftEdge, topEdge, width, height, true);
  return flip ? `<g transform="translate(${x} ${y}) scale(${x2 < x ? -1 : 1} ${y2 < y ? -1 : 1})">${picture}</g>` : picture;
}

/** Named theme ink is also resolved in the frame styles, as a BGR color. */
export function drawingTheme(data: Binary, until: number) {
  for (let p = until - 8; p >= 0; p--) {
    if (data.word(p) === 0x4002 && data.byte(p + 2) === 0x1e && data.byte(p + 6) === 255) return rgb(data, p + 3);
  }
  return "#185ca8";
}

const textUnits = (text: string) => Array.from(text).reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 0.58 : 1), 0);

// A point label uses either a nine-position anchor or independently
// positioned axes. Fractional offsets are relative to the label rectangle,
// while outside offsets are distances from the nearest edge in paper units.
function pointLabelOffset(mode: number, offset: number, extent: number) {
  if (!mode) return 0;
  if (!Number.isFinite(offset) || Math.abs(offset) > 1e7) throw new RangeError();
  if (mode === 1) return (offset - .5) * extent;
  return (mode === 2 ? -1 : 1) * (extent / 2 + offset);
}

function labelRows(rows: string[], [x,y]: Point, [x2,y2]: Point) {
  const width = Math.abs(x2-x), height = Math.abs(y2-y);
  if (width && height && rows.some(text => text.length > 24)) {
    const units = rows.reduce((n, row) => n + textUnits(row), 0);
    const wrap = Math.max(12, Math.ceil(Math.sqrt(units * width * 1.2 / height)));
    rows = rows.flatMap(row => {
      const lines = [""];
      let used = 0;
      for (const c of row) {
        const advance = c.charCodeAt(0) < 128 ? 0.58 : 1;
        if (used + advance > wrap && !/[，。！？、：；）】,.!?)”]/.test(c)) { lines.push(""); used = 0; }
        lines[lines.length-1] += c;
        used += advance;
      }
      return lines;
    });
  }
  const step = height / Math.max(1, rows.length);
  const lengths = rows.map(textUnits);
  const size = Math.min(step * 0.83, width / lengths.reduce((max, n) => Math.max(max, n), 1));
  const numbered = rows.length > 1 && rows.every(row => /^\s*\d+[.．、]?\s*$/.test(row));
  const anchor = numbered ? "start" : "middle";
  return rows.map((text, i) => text ? `<text x="${numbered ? Math.min(x,x2) : (x+x2)/2}" y="${Math.min(y,y2)+step*(i+0.5)}" font-size="${size}" dominant-baseline="central" text-anchor="${anchor}">${escapeXml(text)}</text>` : "").join("");
}

export interface Thumbnail { resume: number; asset: WordAsset }
export interface Layer { start: number; end: number; count?: number }
export interface PageArtwork {
  layers: Layer[];
  fills: PageFill[];
  title?: { asset: WordAsset; x: number; y: number; width: number; height: number };
}

/** Background pages are stored before the body. Keep the full list of layer
 * boundaries, including empty layers, so artwork never spills across pages. */
export function masterLayers(data: Binary, until: number, from = 20) {
  const layers: Layer[] = [];
  for (let p = from; p + 32 <= until; p++) {
    if (!isCanvas(data, p)) continue;
    if (layers.length) layers.at(-1)!.end = Math.min(p, layers.at(-1)!.end);
    const { count } = canvasHeader(data, p);
    if (data.word(p - 2) !== 1 || count + 4 > until || data.int(count) <= 0) continue;
    const id = data.word(p - 4);
    if (id > 256 && id !== 1200 && id !== 512 && id !== 768) continue;
    if (layers.length >= 256) throw new RangeError();
    layers.push({ start: p, end: until });
  }
  return layers;
}

export interface DrawingStyles {
  getString?: StringLookup;
  getAutoText?: StringLookup;
  warnings?: Set<string>;
  numbering?: { number: number; last: number };
  tableFormat?: Pick<TableStyles, "cells" | "paragraphs" | "runs" | "math">;
  typography?: WordPrintTypography;
  math?: ReadonlyMap<number, WordPrintMathRun["face"]>;
  latinFaces?: ReadonlyMap<number, WordPrintMathRun["face"]>;
  symbolFaces?: ReadonlyMap<number, string>;
  inks?: ReadonlyMap<number, number>;
  backgrounds?: ReadonlyMap<number, number>;
  tabs?: ReadonlyMap<number, number>;
  tabStops?: ReadonlyMap<number, WordTabStop[]>;
  dimensions?: ReadonlyMap<number, import("./dimensionStyles").DimensionStyle>;
  boxes?: ReadonlyMap<number, import("./equationBox").BoxStyle>;
  inlineBoxes?: Map<number, import("./equationBox").BoxStyle>;
  fonts: Map<number, TextStyle>;
  palette: string[];
  theme: string;
  rowRules?: ReadonlyMap<number, { ink: number; dash: number }>;
  paragraphs?: ReadonlyMap<number, { frame?: number; align?: ParagraphStyle["align"]; columns?: number; tabs?: number } & import("./choices").RoleStyle>;
  hidden?: Uint8Array;
  exam?: ReturnType<typeof choiceStyle>;
}
type MasterSheet = { page: WordPageSettings } & (
  | Pick<WordPaperLayer, "fields">
  | { number: number; last: number; centered: ReadonlySet<number> }
);

export type PictureCache = WeakMap<WordAsset, Map<string, WordAsset>>;

interface DrawOptions {
  pictureCache?: PictureCache;
  sheet?: { width: number; height: number; left?: number; top?: number };
  artwork?: PageArtwork;
  cursor?: { end: number };
  thumbnails?: Map<number, Thumbnail>;
  slide?: (start: number, limit: number) => Thumbnail;
  master?: MasterSheet;
  /** Stop after the declared shapes and frame, even if the enclosing
   * paragraph contains more graphics or inline equations. */
  stream?: "inline" | "floating";
  /** An empty embedded page can still have explicit paper bounds. */
  keepFrame?: boolean;
  depth?: number;
}

/** The name, its optional border and the point it marks are separate
 * pieces of ink. The frame follows the text transform. Its pen and
 * the point radius are specified in the canvas coordinate system. */
function pointLabel(data: Binary, pos: number, limit: number, [x, y]: Point, m: Matrix, shapeFlags: number,
  styles: DrawingStyles, include: (m: Matrix, point: Point) => void) {
  const version = data.int(8), key = data.word(pos), margin = data.word(pos + 2);
  const n = data.byte(pos + 4), sup = data.byte(pos + 5), sub = data.byte(pos + 6), flags = data.byte(pos + 7);
  const offsets = version >= 0x01000202;
  const position = offsets ? data.byte(pos + 8) : flags & 15;
  const dx = offsets ? data.float(pos + 9) : 0, dy = offsets ? data.float(pos + 13) : 0;
  const start = pos + (offsets ? 17 : 8), end = start + 2 * (n + sup + sub);
  if (end > limit) throw new RangeError();
  const text = data.text(start, n), prime = data.text(start + n * 2, sup), suffix = data.text(start + (n + sup) * 2, sub);
  const font = styles.fonts.get(key);
  const em = Math.min(6400, (font?.size ?? defaultTextSize) / paperScale);
  const padding = flags & 0x20 ? margin : 0;
  const italic = !font || !!font.italic;
  const roman = font?.latinFont === "Times New Roman" || font?.font === "Times New Roman";
  const units = (s: string) => roman ? romanLabelUnits(s, italic) : textUnits(s);
  const advance = roman ? units(text) : Math.max(.68, units(text));
  const width = em * (advance + units(prime) + units(suffix) * .7) + 2 * padding;
  const height = em + 2 * padding;
  const cx = x + (position & 0xf0 ? pointLabelOffset(position >> 4 & 3, dx, width) : (position % 3 - 1) * width / 2);
  const cy = y + (position & 0xf0 ? pointLabelOffset(position >> 6, dy, height) : (Math.floor(position / 3) - 1) * height / 2);
  const l = cx - width/2, r = cx + width/2, t = cy - height/2, b = cy + height/2;
  const corners = [apply(m, [l,t]), apply(m, [r,t]), apply(m, [r,b]), apply(m, [l,b])];
  for (const p of corners) include(identity, p);
  const hideMark = shapeFlags & 0x20000000;
  const background = hideMark ? undefined : styles.backgrounds?.get(key);
  const dot = !hideMark && flags & 0x10 && (version >= 0x02000735 || (flags & 15) !== 4);
  let frame = "", mark = "";
  if (background || flags & 0x20 || dot) {
    const hasPen = end + 12 <= limit;
    const ink = hasPen ? data.ink(end) : 0xff01;
    const weight = hasPen ? data.int(end + 8) : 80;
    const color = printColor(ink, styles);
    if (background || flags & 0x20) {
      const border = flags & 0x20 ? ` stroke="${color}" stroke-opacity="${inkOpacity(ink)}" ${pen(hasPen ? data.int(end + 4) : 0, weight)}` : "";
      const fill = background ? `fill="${printColor(background, styles)}" fill-opacity="${inkOpacity(background)}"` : 'fill="none"';
      frame = `<polygon points="${corners.join(" ")}" ${fill}${border}/>`;
    }
    if (dot) {
      const [px, py] = apply(m, [x, y]), radius = Math.min(100000, Math.max(100, weight * 2));
      include(identity, [px - radius, py - radius]); include(identity, [px + radius, py + radius]);
      mark = `<circle cx="${px}" cy="${py}" r="${radius}" fill="${color}" fill-opacity="${inkOpacity(ink)}"/>`;
    }
  }
  const subscript = suffix ? `<tspan dy="${em * .24}" font-size="70%">${escapeXml(suffix)}</tspan>` : "";
  const family = roman || !font?.font ? "Times New Roman, serif" : escapeXml(font.font).replaceAll('"', "&quot;") + ", serif";
  const name = `<text x="${cx}" y="${cy}" font-size="${em}" fill="${font?.color ?? "#171717"}" text-anchor="middle" dominant-baseline="central" font-family="${family}" font-style="${italic ? "italic" : "normal"}"${font?.bold ? ' font-weight="bold"' : ""}>${escapeXml(text + prime)}${subscript}</text>`;
  const caption = shapeFlags & 0x10000000 ? "" : `<g transform="matrix(${m.join(" ")})">${name}</g>`;
  return { end, svg: frame + caption + mark };
}

/** In a text paragraph, the four margins of a free frame are stored in
 * hundredths of a millimetre before its transform. Embedded canvases also
 * carry a baseline selector after the transform, floating canvases do not. */
function canvasInsets(data: Binary, start: number, end: number) {
  if (start < 10 || data.byte(8) < 0x32 || end - start < 52) return;
  const embedded = data.word(start - 6) === 0x40;
  if (!embedded && data.word(start - 10) !== 0x81) return;
  const flags = data.word(canvasFlags(data, start)) & 0x3000;
  if (flags === 0x1000) return [400, 400, 400, 400];
  if (flags) return;
  const tail = end - (embedded ? 4 : 0);
  let p = tail - 1;
  if (data.byte(p) !== 0) {
    if (data.byte(p - 8) === 0x30) p -= 8;
    else if ([0x10, 0x20].includes(data.byte(p - 4))) p -= 4;
    else return;
  }
  const margins = [8, 6, 4, 2].map(offset => data.signedWord(p - offset) * 4);
  if (margins.every(v => Math.abs(v) <= 20000)) return margins;
}

function canvasHeader(data: Binary, start: number) {
  const properties = canvasFlags(data, start);
  // Before 1.9.6 the flags occupied one word. Only canvases
  // with bit 15 set also stored a background color.
  const count = properties + (data.int(8) >= 0x01090629 ? 8 : data.word(properties) & 0x8000 ? 6 : 2);
  return { properties, count };
}

/** Read through a declared canvas, including the frame of a blank layer.
 * A master can consist entirely of empty placeholders. Their formatting
 * is serialized in full even though they have no paint to contribute. */
export function readLayer(data: Binary, start: number, limit: number, images: Map<number, WordAsset>, styles: DrawingStyles) {
  if (!isCanvas(data, start)) throw new RangeError();
  const { properties, count } = canvasHeader(data, start);
  if (count + 4 > limit) throw new RangeError();
  if (!data.int(count)) return { end: canvasTail(data, properties, count + 4, limit, false).end };
  const cursor = { end: 0 };
  const result = renderDrawing(data, start, limit, images, styles, { stream: "floating", cursor }, true);
  if (!cursor.end || result?.incomplete) throw new RangeError();
  return { end: cursor.end, layer: result ? { start, end: cursor.end } : undefined };
}

/** Only emit locally generated SVG primitives.
 * Paths with multiple contours carry their transform last. */
export function draw(data: Binary, start: number, end: number, images: Map<number, WordAsset>, styles: DrawingStyles, options: DrawOptions = {}) {
  if (!options.stream && (options.artwork || start + 20 <= end && data.word(start) === 0x2020)) {
    // Keep page-number fields transactional when retrying a partially
    // supported layer with the compatibility reader.
    const target = options.master;
    const master = target && "fields" in target ? { page: target.page, fields: [] } : target;
    try {
      const result = renderDrawing(data, start, end, images, styles, { ...options, master }, true);
      if (result && !result.incomplete) {
        if (master && "fields" in master && target && "fields" in target) target.fields.push(...master.fields);
        return result;
      }
    } catch { /* A layer may belong to an earlier record layout. */ }
  }
  return renderDrawing(data, start, end, images, styles, options, !!options.stream);
}

function renderDrawing(data: Binary, start: number, end: number, images: Map<number, IndexedPicture>, styles: DrawingStyles,
  options: DrawOptions, sequential: boolean) {
  const { sheet, thumbnails, master, artwork } = options;
  if (master && "number" in master) styles = { ...styles, numbering: master };
  const { fonts } = styles;
  const records: Layer[] = [];
  const svg: string[] = [];
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity, incomplete = false;
  let budget = 100_000, pictureBytes = 0;
  let bitmap: WordAsset | undefined;
  let glyph: string | undefined, glyphStyle: TextStyle | undefined;
  const layers = artwork?.layers ?? [{ start, end }];
  let owner: Layer | undefined;
  if (!sequential) for (const layer of layers) {
    const from = records.length;
    const { count } = canvasHeader(data, layer.start);
    for (let p = count + 4; p + 12 < layer.end; p++) {
      const child = thumbnails?.get(p);
      if (child) {
        if (records.length > from) records.at(-1)!.end = p;
        records.push({ start: p, end: child.resume });
        p = child.resume - 1;
        continue;
      }
      const annotation = data.word(p) === 0x3e00 && data.word(p + 6) === 0xffff && (data.word(p + 8) & 0xfe00) === 0x8000;
      const object = data.word(p) === 0x3700 && data.word(p + 8) === 0xd083;
      if (!annotation && !object && !connector(data.word(p), data.word(p + 8))) {
        if (data.byte(p) < 8 || data.byte(p) > 15 || data.byte(p + 1) < 0x30 || data.byte(p + 1) > 0x3a) continue;
        const allowed = data.word(p) === 0x330f ? 0x8d : 0x8c;
        if (data.word(p + 6) !== 0xffff && data.byte(8) > 0x18 || (data.byte(p + 5) & ~allowed)) continue;
      }
      if (records.length > from) records.at(-1)!.end = p;
      records.push({ start: p, end: layer.end });
      if (records.length > 5000) throw new RangeError();
    }
    if (records.length - from < data.int(count)) incomplete = true;
  }
  let pos = 0, limit = 0;
  const take = (n: number) => {
    if (n < 0 || pos + n > limit) throw new RangeError();
    pos += n; return pos - n;
  };
  const byte = () => data.byte(take(1)), word = () => data.word(take(2)), int = () => data.int(take(4));
  const matrix = () => readMatrix(data, take);
  const strokeInk = () => data.ink(take(4));
  const points = () => {
    const n = word();
    if (!n || n * 8 > limit - pos || (budget -= n) < 0) throw new RangeError();
    return Array.from({ length: n }, (): Point => [int(), int()]);
  };
  const include = (m: Matrix, point: Point) => {
    const [x, y] = apply(m, point);
    if (!Number.isFinite(x + y) || Math.abs(x) > 1e7 || Math.abs(y) > 1e7) throw new RangeError();
    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
  };
  function includeBox(m: Matrix, l: number, t: number, r: number, b: number) {
    include(m, [l,t]); include(m, [r,t]); include(m, [l,b]); include(m, [r,b]);
  }
  const linear = ([a,b,c,d]: Matrix): WordPaperLayer["fields"][number]["matrix"] =>
    a === 1 && b === 0 && c === 0 && d === 1 ? undefined : [a,b,c,d];
  // Reuse the static artwork across pages, but resolve a whole page
  // label together so the width of one field also shifts its neighbours.
  function pageLabel(rows: { inlines: WordInline[]; font: TextStyle }[], m: Matrix, center: () => Point) {
    if (!rows.some(row => row.inlines.some(i => i.kind === "page-number"))) return false;
    if (!master || !("fields" in master) || rows.some(r => r.inlines.some(i => i.kind !== "page-number" && i.kind !== "text"))) {
      styles.warnings?.add("部分 EE 图形中的页码无法确定，请对照原稿核对。");
      return false;
    }
    const parts: NonNullable<WordPaperLayer["fields"][number]["parts"]> = [];
    for (const [index, row] of rows.entries()) {
      if (index) parts.push({ text: "\n" });
      for (const i of row.inlines) {
        if (i.kind === "text") parts.push({ text: i.text });
        if (i.kind === "page-number") parts.push({ reference: i.reference ?? "current" });
      }
    }
    const point = center();
    include(m, point);
    const [x, y] = apply(m, point);
    const { color = "#171717", size = defaultTextSize } = rows[0].font;
    const content = parts.length === 1 && "reference" in parts[0] ? parts[0] : { parts };
    master.fields.push({ x: x * paperScale + master.page.left, y: y * paperScale + master.page.top, color, size, matrix: linear(m), ...content });
    return true;
  }
  const color = (p: number) => printColor(data.int(p), styles);
  const picture = (key: number) => {
    const asset = images.get(key);
    if (!asset || pictureBytes + asset.bytes.length > 16 * 1024 * 1024) return;
    pictureBytes += asset.bytes.length;
    return asset;
  };
  if (master && artwork) {
    const { page } = master;
    for (const [i, { brush, alpha }] of artwork.fills.entries()) {
      const paint = brushFill(brush, "paper" + i, styles, svg, picture);
      if (paint === "none") { incomplete = true; continue; }
      const opacity = typeof brush === "number" ? alpha * inkOpacity(brush) : alpha;
      svg.push(`<rect x="${-page.left / paperScale}" y="${-page.top / paperScale}" width="${page.width / paperScale}" height="${page.height / paperScale}" fill="${paint}" opacity="${opacity}"/>`);
      left = top = 0;
    }
  }
  // In a form a short label may follow its own outlined cell. Keep
  // only the immediately preceding box, in common page coordinates.
  let cell: { center: Point; width: number; height: number } | undefined;
  // Movable canvases and transformed groups store their outer matrix
  // after the children. Keep geometry, ink and variable fields together
  // until the enclosing coordinate system is known.
  function beginLayer(parent: Matrix) {
    const bounds = [left, top, right, bottom];
    left = top = Infinity;
    right = bottom = -Infinity;
    return { bounds, parent, from: svg.length, field: master && "fields" in master ? master.fields.length : 0 };
  }
  function endLayer({ bounds, parent, from, field }: ReturnType<typeof beginLayer>, outer: Matrix) {
    const m = compose(parent, outer);
    const [l, t, r, b] = [left, top, right, bottom];
    [left, top, right, bottom] = bounds;
    if (Number.isFinite(l)) includeBox(m, l, t, r, b);
    if (!linear(m) && !m[4] && !m[5]) return;
    if (svg.length > from) svg.push(`<g transform="matrix(${m.join(" ")})">${svg.splice(from).join("")}</g>`);
    if (master && "fields" in master) {
      const { left, top } = master.page;
      for (const f of master.fields.slice(field)) {
        const [x, y] = apply(m, [(f.x - left) / paperScale, (f.y - top) / paperScale]);
        f.x = x * paperScale + left;
        f.y = y * paperScale + top;
        f.matrix = f.matrix ? linear(compose(m, [...f.matrix, 0, 0])) : linear(m);
      }
    }
  }
  const rootBonds = new BondGroup();
  const groups: {
    remaining: number; transform: Matrix; bonds: BondGroup; layer?: ReturnType<typeof beginLayer>;
    repeat?: { tile: ReturnType<typeof readRepetition>; from: number; initialBudget: number };
  }[] = [];
  function finishGroup(outer: Matrix = identity) {
    const { remaining, repeat, transform, bonds, layer } = groups.pop()!;
    bonds.finish();
    if (remaining) incomplete = true;
    if (repeat && repeat.from < svg.length) {
      const { from, initialBudget, tile } = repeat;
      // Count expanded geometry, including any nested repetition.
      const cost = Math.max(initialBudget - budget, svg.length - from);
      if ((budget -= cost * (tile.count - 1)) < 0) throw new RangeError();
      svg.push(repeatInk(tile, transform, svg.splice(from).join("")));
    }
    if (layer) endLayer(layer, outer);
  }
  let margins: number[] | undefined, frame: number[] | undefined, contour: Point[] | undefined;
  let imageLine: number | undefined;
  let baseline: number | undefined, translation: { x: number; y: number } | undefined;
  // The canvas counts top-level shapes. A group owns its children and
  // has a transform and a property word *after* its last child. Advance
  // the same cursor used to draw the geometry, without scanning payload
  // bytes for a possible next object.
  const header = data.shapeHeaderBytes;
  let count = 0;
  let streamMatrix: Matrix | undefined;
  function* canvasRecords(offset: number, boundary: number, movable: boolean): Generator<Layer> {
    // A page's first layer is fixed. Later layers have their own
    // transform after the last shape, including any nested groups.
    const layer = movable ? beginLayer(identity) : undefined;
    const { properties, count: countAt } = canvasHeader(data, offset);
    pos = countAt + 4;
    limit = boundary;
    count = data.int(countAt);
    let remaining = count, total = 0;
    if (remaining < 0 || remaining > 5000 || pos > boundary) throw new RangeError();
    while (remaining || groups.length) {
      if (!groups.length) remaining--;
      if (++total > 5000 || pos + header + 2 > boundary) throw new RangeError();
      const kind = data.word(pos), tag = data.word(pos + header), child = thumbnails?.get(pos);
      // The word preceding the segment is a role reference. Only
      // shapes with no assigned role use the null index (0xffff).
      if (![0x3008, 0x3109, 0x320b, 0x330f, 0x3700, 0x3908, 0x3a08, 0x3e00].includes(kind) && !connector(kind, tag)) throw new RangeError();
      yield { start: pos, end: boundary };
      if (child && tag === 0xa020) take(child.resume - pos);
      else if (kind === 0x330f) take(1);
      else if (kind === 0x3908) take(holderEnd(data, pos) - pos);
      else if (kind === 0x3109 && tag === 0x600d) take(12);
      else if (kind === 0x3109 && tag === 0x6006) take(16);
      else if (!(kind === 0x3109 || kind === 0x3008 && tag === 0xb001 ||
          kind === 0x320b || kind === 0x3e00 || kind === 0x3700 || connector(kind, tag) ||
          kind === 0x3a08 && (tag & 0xfe00) === 0x7000)) throw new RangeError();
      while (groups.length && !groups.at(-1)!.remaining) {
        finishGroup(matrix());
        if (data.int(8) >= 0x01070615) take(2);
      }
    }
    rootBonds.finish();
    const tail = canvasTail(data, properties, pos, limit, options.stream === "inline");
    if (layer) endLayer(layer, tail.transform ?? identity);
    pos = tail.end;
    if (options.cursor) options.cursor.end = pos;
    margins = tail.margins;
    baseline = tail.baseline;
    if (options.stream && tail.transform && !options.keepFrame) {
      const [a, b, c, d, x, y] = tail.transform;
      if (options.stream === "floating") translation = { x, y };
      if (linear(tail.transform)) streamMatrix = [a, b, c, d, 0, 0];
    }
    if (options.stream) {
      frame = tail.frame;
      contour = tail.contour;
    }
    if (options.stream) end = pos;
  }
  function* orderedLayers() {
    for (const layer of layers) {
      const page = !options.stream && layer.start >= 4 && data.word(layer.start - 4) === 0x2011;
      const n = layer.count ?? (page ? data.word(layer.start - 2) : 1);
      if (layer.count === 0) {
        if (options.cursor) options.cursor.end = layer.start;
        continue;
      }
      if (n < 1 || n > 64) throw new RangeError();
      let p = layer.start;
      for (let i = 0; i < n; i++) {
        // Further canvases in a page list carry their layer ID in the
        // same field where the root canvas uses the null index.
        if (p + 20 > layer.end || data.word(p) !== 0x2020 || !i && !data.firstSlides && !isCanvas(data, p)) throw new RangeError();
        yield* canvasRecords(p, layer.end, i > 0);
        p = pos;
      }
    }
  }
  function pictureInLabel(child: number): LabelPicture {
    const layerEnd = owner?.end ?? end;
    const depth = (options.depth ?? 0) + 1;
    if (depth > 4) throw new RangeError();
    const art = draw(data, child, layerEnd, images, styles, { stream: "inline", depth });
    if (!art || art.incomplete || (pictureBytes += art.asset.bytes.length) > 16 * 1024 * 1024) throw new RangeError();
    const width = art.paperWidth / paperScale, height = art.paperHeight / paperScale;
    const svg = pictureElement(art.asset, child, 0, -height / 2, width, height);
    return { end: art.end, width, height, svg };
  }
  let nestedEnd = 0;
  for (const { start: at, end: until } of sequential ? orderedLayers() : records) {
    // A nested label canvas owns its groups. The compatibility scan also
    // sees their signatures, but they are not siblings of the label.
    if (!sequential && at < nestedEnd) continue;
    const previousCell = cell;
    cell = undefined;
    const payload = at + header;
    pos = payload + 2; limit = until;
    if (!owner || at < owner.start || at >= owner.end) {
      while (groups.length) finishGroup();
      rootBonds.finish();
      owner = layers.find(l => at >= l.start && at < l.end);
      nestedEnd = 0;
    }
    while (groups.length && !groups.at(-1)!.remaining) finishGroup();
    const group = groups.at(-1), parent = group?.transform ?? identity;
    const bonds = group?.bonds ?? rootBonds;
    if (group) group.remaining--;
    const tag = data.word(payload), shapeFlags = data.int(at + 2);
    try {
      let shape = "", m: Matrix;
      // Constraint handles have no ink. Most do not affect the frame.
      if (data.word(at) === 0x3a08 && (tag & 0xfe00) === 0x7000) {
        if (sequential) {
          const transform = matrix(), handles = points();
          if (tag !== 0x7001 && tag !== 0x7002) {
            if (tag < 0x7101 || tag > 0x710d) throw new RangeError();
            take(word() * 8);
            if (tag === 0x7106) take(16); // bounds for two-axis movement
            if (tag === 0x7108) {
              take(12); // angular positions
              const x = int(), y = int(), radius = int();
              // A standalone rotation control reserves its circular path
              // in the inline canvas. A group uses its own visible bounds.
              if (!group && options.stream === "inline" && radius > 0 && handles.length === 1 &&
                  Math.abs(Math.hypot(handles[0][0] - x, handles[0][1] - y) - radius) <= 1) {
                const [cx, cy] = apply(transform, [x, y]);
                const [a, b, c, d] = transform;
                const dx = radius * Math.hypot(a, c), dy = radius * Math.hypot(b, d);
                include(identity, [cx - dx, cy - dy]);
                include(identity, [cx + dx, cy + dy]);
              }
            }
            if (tag === 0x7109) take(8);
            if (tag >= 0x710a && tag <= 0x710c) take(4);
          }
        }
        continue;
      }
      if (data.word(at) === 0x330f) {
        const caps = data.byte(at + 2) & 0x30;
        pos = payload + (caps ? 16 : 12);
        const flags = byte(), fill = !!(flags & 16);
        if (sequential && flags & ~0x3b) throw new RangeError();
        const contour = readContours(data, at, flags, parent, {
          take, points,
          charge: count => { if ((budget -= count) < 0) throw new RangeError(); }
        });
        const { bounds, paths, outline } = contour;
        shape = contour.shape;
        m = contour.transform;
        include(identity, [bounds.left, bounds.top]);
        include(identity, [bounds.right, bounds.bottom]);
        const strokeColor = data.ink(payload);
        const ink = strokeColor ? printColor(strokeColor, styles) : "none";
        let paint = "none", opacity = 1;
        if (fill) {
          const type = byte();
          opacity = byte() / 255;
          // Keep the decoded outline if the paint record is damaged.
          try {
            const brush = readBrush(data, type, take);
            if (typeof brush === "number") opacity *= inkOpacity(brush);
            else {
              if ((budget -= brushCost(brush)) < 0) throw new RangeError();
              brush.matrix = contour.brushMatrix(brush.matrix);
            }
            paint = brushFill(brush, "b" + at, styles, svg, picture);
            if (paint === "none") incomplete = true;
          } catch { incomplete = true; }
        }
        if (flags & 32) {
          if (paint !== "none") {
            svg.push(`<g transform="matrix(${m.join(" ")})" fill="${paint}" fill-opacity="${opacity}">${shape}</g>`);
            paint = "none";
          }
          svg.push(liquid(data, take(14), shape, m, styles, bounds,
            count => { if ((budget -= count) < 0) throw new RangeError(); }));
        }
        if (master && "number" in master && shape.startsWith("<rect ") && paint === "none" &&
            ink !== "none" && !m[1] && !m[2]) {
          const { left, top, right, bottom } = bounds;
          const strokeWidth = Math.abs(data.int(payload + 8));
          cell = { center: [(left + right)/2, (top + bottom)/2],
            width: right - left - strokeWidth, height: bottom - top - strokeWidth };
        }
        const stroke = pen(data.byte(payload + 4), data.int(payload + 8));
        const alpha = inkOpacity(strokeColor);
        const ends: string[] = [];
        if (caps && paths.length && alpha) {
          const first = data.word(payload + 12), last = data.word(payload + 14);
          const weight = Math.max(2, Math.min(10000, data.int(payload + 8)));
          const lines = paths.map((path, i) => bindCaps(path, i === 0 ? first : 0, i === paths.length - 1 ? last : 0, weight));
          if (!outline && lines.some((line, i) => line.stroke !== paths[i])) {
            const body = `<path d="${lines.map(line => pathData(line.stroke)).join("")}" fill="none"/>`;
            shape = paint === "none" ? body : `<g stroke="none">${shape}</g>${body}`;
          }
          for (const tail of [false, true]) {
            const cap = lineCap(tail ? last : first, tail ? lines[lines.length - 1].tail : lines[0].head, tail, weight, ink,
              printColor(0xff02, styles), point => include(m, point));
            if (cap === undefined) incomplete = true;
            else if (cap) ends.push(alpha === 1 ? cap : `<g opacity="${alpha}">${cap}</g>`);
          }
        }
        if (outline) shape = `<g stroke="none">${shape}</g><g fill="none">${outline}</g>`;
        shape = `<g fill="${paint}" fill-opacity="${opacity}" stroke="${ink}" stroke-opacity="${alpha}" ${stroke}>${shape}</g>` + ends.join("");
      } else if (tag === 0xa002) {
        const { x, y, ax, ay, mode: anchor, end: after } = labelAnchor(data, payload);
        pos = after;
        m = compose(parent, matrix());
        const layerEnd = owner?.end ?? end;
        const box = readFormulaLabel(data, pos, layerEnd, styles, pictureInLabel, 1000, !sequential);
        const mode = box.bare && !anchor ? 4 : anchor;
        pos = box.end;
        if (box.pictures.length) {
          if (pos > layerEnd) throw new RangeError();
          nestedEnd = pos;
        }
        const { rows } = box;
        if (sequential ? !rows.length || pos > layerEnd : !box.pictures.length && pos > limit) throw new RangeError();
        if (shapeFlags & 0x10000000) continue;
        const background = data.ink(payload + 3);
        // Standalone equation labels keep a 50-unit inset on every side.
        const place = () => formulaLabel(box, x, y, mode, ax, ay, 50);
        const panel = background ? place() : undefined;
        if (panel) {
          const { left, top, width, height } = panel;
          include(m, [left, top]);
          include(m, [left + width, top + height]);
          svg.push(`<rect transform="matrix(${m.join(" ")})" x="${left}" y="${top}" width="${width}" height="${height}" ` +
            `fill="${printColor(background, styles)}" fill-opacity="${inkOpacity(background)}"/>`);
        }
        if (pageLabel(rows, m, () => {
          if (rows.length === 1 && mode === 4 && !ax && !ay) return [x, y];
          const label = panel ?? place();
          return [label.left + label.width / 2, label.top + label.height / 2];
        })) continue;
        const single = rows.length === 1 && rows[0].inlines.length === 1 ? rows[0].inlines[0] : undefined;
        if ((master || sheet) && single?.kind === "text" && mode === 4 && !single.printFrame && !ax && !ay) {
          const label = single.text, font = rows[0].font;
          const size = font?.size ?? defaultTextSize, color = font?.color ?? "#171717";
          include(m, [x,y]);
          let cx = x, cy = y, em = size / paperScale;
          let family = font?.font === "微软雅黑" ? "sans-serif" : "serif";
          if (previousCell && !m[1] && !m[2] && m[0] && m[3] && /^[A-Z0-9]$/.test(label)) {
            const { center: [mx, my], width, height } = previousCell;
            const [px, py] = apply(m, [x, y]);
            if (Math.abs(mx - px) < width / 4 && Math.abs(my - py) < height / 4) {
              cx += (mx - px) / m[0];
              cy += (my - py) / m[3];
              em = Math.min(em, width / Math.abs(m[0]), height / Math.abs(m[3]));
              if (font?.latinFont === "Times New Roman") family = "Times New Roman, serif";
            }
          }
          shape = `<text x="${cx}" y="${cy}" fill="${color}" text-anchor="middle" dominant-baseline="central" font-size="${em}" font-family="${family}">${escapeXml(label)}</text>`;
        } else {
          const label = panel ?? place();
          if ((mode & 15) > 8) bonds.labels.push({ anchor: apply(m, [x,y]), transform: m, box: label });
          include(m, [label.left, label.top]);
          include(m, [label.left + label.width, label.top + label.height]);
          shape = label.svg;
        }
      } else {
        const local = matrix();
        const groupRect = tag === 0xb001 && data.word(at) === 0x3008;
        const reset = groupRect && data.int(8) < 0x01070511;
        const layer = sequential && groupRect && !reset && data.int(at + 2) & 0x08000000 ? beginLayer(parent) : undefined;
        m = reset ? parent : layer ? local : compose(parent, local);
        if (data.word(at) === 0x3e00) {
          const annotation = dimension(data, tag, pos, limit, point => include(m, point), styles, pen, pictureInLabel);
          pos = annotation.end;
          svg.push(`<g transform="matrix(${m.join(" ")})">${annotation.svg}</g>`);
          continue;
        }
        if (tag === 0xa040) {
          take(word() * 8);
          const radius = data.float(take(4)), x = data.float(take(4)), y = data.float(take(4));
          take(4);
          if (!(radius > 0 && radius <= 1e6)) throw new RangeError();
          mediaEnd(data, take);
          include(m, [x - radius, y - radius]); include(m, [x + radius, y + radius]);
          svg.push(`<g transform="matrix(${m.join(" ")})">${mediaSymbol(x - radius, y - radius, 2 * radius, 2 * radius, "audio")}</g>`);
          continue;
        }
        const pts = points();
        if (connector(data.word(at), tag)) {
          take(8); // Two pairs of object and attachment references
          const route = tag === 0x9002 || tag === 0x9003 ? byte() : 0;
          const reserve = (n: number) => { if ((budget -= n) < 0) throw new RangeError(); };
          const path = tag === 0x9404 ? crossoverPath(pts, reserve) :
            linkPath(pts, tag === 0x9003, route, Array.from({ length: route & 15 }, int));
          if (tag !== 0x9404) reserve(path.points.length - pts.length);
          // Connector bends follow the shape. Line pens and terminal
          // decorations use the transformed path in canvas coordinates.
          path.points = path.points.map(point => apply(m, point));
          m = identity;
          const bounds = pathBounds([path], m);
          include(identity, [bounds.left, bounds.top]);
          include(identity, [bounds.right, bounds.bottom]);
          const color = strokeInk(), style = int(), width = int(), ink = printColor(color, styles);
          const weight = Math.max(2, Math.min(10000, width));
          const head = word(), end = word(), line = bindCaps(path, head, end, weight);
          shape = `<path d="${pathData(line.stroke)}" fill="none" stroke="${ink}" ${pen(style, width)}/>`;
          for (const tail of [false, true]) {
            const cap = lineCap(tail ? end : head, tail ? line.tail : line.head, tail, weight, ink, printColor(0xff02, styles), point => include(m, point));
            if (cap === undefined) incomplete = true;
            else shape += cap;
          }
          svg.push(`<g transform="matrix(${m.join(" ")})" opacity="${inkOpacity(color)}">${shape}</g>`);
          continue;
        }
        if ([0x6003, 0x6004, 0x6005, 0x6007, 0x6009, 0x600a, 0x600b].includes(tag) || tag >= 0x5001 && tag <= 0x5005) {
          const scale = scaleDrawing(data, tag, pos, limit, pts, styles, point => include(m, point), pen);
          if ((budget -= scale.cost) < 0) throw new RangeError();
          pos = scale.end;
          svg.push(`<g transform="matrix(${m.join(" ")})">${scale.svg}</g>`);
          continue;
        }
        // The crop of a picture does not extend its visible bounds.
        const pictureFrame = tag === 0xa010 || tag === 0xa100 || tag === 0xa030;
        const textFrame = tag === 0xa004 || tag === 0xa008 || tag === 0xafff;
        const rectangle = data.int(8) >= 0x0106070b ? 5 : 1;
        const frameLimit = sequential ? limit : owner?.end ?? end;
        if (textFrame || tag === 0xa001 || pictureFrame || tag === 0xa020 && !thumbnails?.has(at)) {
          take(rectangle);
          if (data.int(8) >= 0x0106070b) {
            // The optional prompt is an editing aid. Consume its entire
            // text box without painting it over the object's own content.
            const prompt = readFrame(data, pos, frameLimit, styles, pictureInLabel);
            pos = prompt.end;
            if (prompt.pictures.length) nestedEnd = pos;
          }
        }
        for (const pt of pictureFrame ? pts.slice(0, 2) : pts) include(m, pt);
        const [[x,y], second] = pts;
        if (tag === 0x6010 && data.word(at) === 0x3109) {
          const flags = byte();
          // Compute the original nominal length before trimming the
          // bond to adjoining formula labels.
          if (!second) throw new RangeError();
          const unit = data.int(8) < 0x01000303
            ? Math.trunc(Math.hypot(second[0] - x, second[1] - y) / 100) : data.signedWord(take(2));
          const color = strokeInk(), style = int(), width = int();
          const index = svg.push("") - 1;
          bonds.pending.push(() => {
            const bond = chemicalBond(bonds.trim(pts, m), flags, unit, printColor(color, styles), printColor(0xff02, styles),
              Math.max(1, Math.min(10000, width)), pen(style, width), point => include(m, point),
              count => { if ((budget -= count) < 0) throw new RangeError(); });
            svg[index] = `<g transform="matrix(${m.join(" ")})" opacity="${inkOpacity(color)}">${bond}</g>`;
          });
          continue;
        } else if (tag === 0x6002 && data.word(at) === 0x3109 && second) {
          take(rectangle);
          const cols = byte(), rows = byte(), ink = strokeInk(), style = int(), weight = int();
          if ((budget -= cols + rows + 2) < 0) throw new RangeError();
          const path = gridPath(pts[0], second, cols, rows, m, point => include(identity, point));
          m = identity;
          shape = `<path d="${path}" fill="none" stroke="${printColor(ink, styles)}" stroke-opacity="${inkOpacity(ink)}" ${pen(style, weight)}/>`;
        } else if (tag === 0xb001) {
          if (groups.length >= 16) throw new RangeError();
          if (sequential) take(rectangle + (data.int(8) >= 0x0109092d ? 20 : 0));
          const mode = data.word(at + 2) & 0x7000;
          const bytes = data.int(8) >= 0x01070511 ? 24 : 16;
          const repeat = mode ? {
            tile: readRepetition(data, sequential ? take(bytes) : limit - bytes - 2,
              [Math.min(x, second[0]), Math.min(y, second[1])], mode === 0x7000),
            from: svg.length, initialBudget: budget
          } : undefined;
          groups.push({ remaining: sequential ? word() : data.word(limit - 2), transform: m, repeat, layer, bonds: new BondGroup() });
          continue;
        } else if (tag === 0xa001 && data.word(pos + 4) === 0x180 && second) {
          const count = data.int(pos + 6);
          if (count < 1 || count > 128 || (budget -= count) < 0) throw new RangeError();
          const { table, geometryEnd } = readTable(data, pos + 4, "", () => { throw new RangeError(); }, limit,
            { colors: styles, ...styles.tableFormat });
          pos = geometryEnd;
          shape = diagramTable(table, pts[0], second, styles, point => include(m, point),
            (rows, center) => pageLabel(rows, m, () => center));
        } else if (tag === 0xa001) {
          // Compact grids can still carry paragraph roles inside each cell.
          if (!second) throw new RangeError();
          const count = data.int(pos + 6);
          if (count < 1 || count > 128) throw new RangeError();
          pos += 14;
          const cells: string[] = [];
          for (let cell = 0; cell < count; cell++) {
            const rows = data.int(pos + 2);
            if (rows < 1 || rows > 100) throw new RangeError();
            pos += 6;
            const lines: string[] = [], questions = new QuestionLayout(data.int(8));
            for (let i = 0; i < rows; i++) {
              const line = readLine(data, pos);
              if (/[\x04-\x08]/.test(line.text)) throw new RangeError();
              const trailer = line.end + data.controlBytes(line.text);
              const style = (styles.tableFormat?.paragraphs ?? styles.paragraphs)?.get(data.paragraphStyle(trailer));
              const visibility = questions.visibility(style, styles);
              if (visibility !== "omit") lines.push(visibility === "show" ? line.text : "");
              pos = data.paragraphEnd(trailer);
            }
            pos = data.paragraphBoxEnd(pos) + 15;
            if (pos > limit) throw new RangeError();
            cells.push(lines.join(" "));
          }
          shape = labelRows(cells, pts[0], second);
        } else if (textFrame) {
          const frame = readFrame(data, pos, frameLimit, styles, pictureInLabel);
          const { rows, pictures } = frame;
          pos = frame.end;
          if (!rows.length || rows.every(row => row.spaceOnly)) {
            if (pictures.length) nestedEnd = pos;
            continue;
          }
          if (pictures.length) nestedEnd = pos;
          const visibleRows = rows.filter(row => !row.spaceOnly);
          if (visibleRows.some(row => row.inlines.some(i => i.kind === "page-number")) &&
            pageLabel(visibleRows.map(row => ({ inlines: row.inlines, font: fonts.get(row.font) ?? {} })), m,
              () => [(pts[0][0] + second[0]) / 2, (pts[0][1] + second[1]) / 2])) continue;
          const area = textArea(pts[0], second, frame.inset);
          const formatted = frame.rich
            ? frameLabel(frame.rich, pictures, area.start, area.end, styles)
            : formText(data, rows, area.start, area.end, fonts, master && "number" in master ? master.centered : undefined);
          shape = formatted ?? labelRows(rows.map(r => r.spaceOnly ? "" : r.text), area.start, area.end);
          if (!shape) continue;
        } else if (tag === 0x600e) {
          const flags = int(), stature = int();
          const angles = Array.from({ length: 13 }, () => data.float(take(4)));
          const lengths = Array.from({ length: 13 }, word);
          const ink = strokeInk(), style = int(), width = int();
          const { outline, d } = jointFigure(pts[0], flags, stature, angles, lengths, point => {
            include(m, point);
            return apply(m, point);
          });
          const fill = flags < 0 ? flags | 0xff000000 : (flags & 0x40000000) ? flags & 0xffffff : ink;
          const stroke = printColor(ink, styles), face = printColor(fill, styles);
          svg.push(`<g opacity="${inkOpacity(ink)}"><path d="${outline}" fill="${face}"/>`
            + `<path d="${d}${face === stroke ? "" : outline}" fill="none" stroke="${stroke}" stroke-linecap="round" ${pen(style, width)}/></g>`);
          continue;
        } else if (tag === 0x600d) {
          const label = pointLabel(data, pos, limit, pts[0], m, shapeFlags, styles, include);
          pos = label.end;
          svg.push(label.svg);
          continue;
        } else if (tag === 0x6006) {
          take(10);
          const n = byte();
          const text = data.text(take(n*2), n);
          shape = labelRows([text], pts[0], second);
        } else if (tag === 0x6001) {
          const ink = strokeInk();
          int();
          const radius = Math.min(100000, Math.max(50, int()));
          const [cx, cy] = apply(m, [x, y]);
          m = identity;
          include(m, [cx - radius, cy - radius]); include(m, [cx + radius, cy + radius]);
          shape = `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${printColor(ink, styles)}" fill-opacity="${inkOpacity(ink)}"/>`;
        } else if (tag === 0x5006) {
          const axes = coordinateAxes(data, pts, pos, limit, point => include(m, point), styles, color, pictureInLabel, count => {
            if ((budget -= count) < 0) throw new RangeError();
          });
          shape = axes.svg;
          pos = axes.end;
        } else if (tag === 0xc081 || tag === 0xd083) {
          if (!second) throw new RangeError();
          if (tag === 0xd083) take(5);
          const ink = strokeInk(), style = int(), weight = int();
          if (data.word(at) === 0x3700) {
            const asset = embeddedPicture(data, take);
            if (asset && (pictureBytes += asset.bytes.length) <= 16 * 1024 * 1024) shape = placedPicture(asset, at, pts[0], second);
            else incomplete = true;
          }
          if (ink && weight > 0) {
            shape += `<rect x="${Math.min(x,second[0])}" y="${Math.min(y,second[1])}" width="${Math.abs(second[0]-x)}" height="${Math.abs(second[1]-y)}" fill="none" stroke="${printColor(ink, styles)}" stroke-opacity="${inkOpacity(ink)}" ${pen(style, weight)}/>`;
          }
        } else if (pictureFrame || (tag === 0xa020 && (thumbnails || options.slide))) {
          if (!second) throw new RangeError();
          const placement = pictureFrame ? picturePlacement(data, take) : undefined;
          if ((budget -= adjustmentCost(placement?.adjustments)) < 0) throw new RangeError();
          if (tag === 0xa030) mediaEnd(data, take);
          let slide = thumbnails?.get(at);
          if (tag === 0xa020 && !slide && sequential && options.slide) {
            slide = options.slide(pos, limit);
            take(slide.resume - pos);
          }
          const resource = placement && images.get(placement.key);
          const asset = placement ? resource : slide?.asset;
          if (!asset && (tag === 0xa030 || tag === 0xa100)) {
            const symbol = mediaSymbol(x, y, second[0] - x, second[1] - y, tag === 0xa030 ? "video" : "camera");
            svg.push(`<g transform="matrix(${m.join(" ")})">${symbol}</g>`);
            continue;
          }
          if (!asset || (pictureBytes += asset.bytes.length) > 16 * 1024 * 1024) throw new RangeError();
          const alone = sequential ? count === 1 && !group : records.length === 1;
          if (alone && tag === 0xa010 && options.stream === "inline" && resource?.descent &&
              resource.descent < second[1] - y) {
            // The baseline passes through the horizontal midpoint. Map
            // that point with the picture before adding canvas margins.
            const middle = x + Math.trunc((second[0] - x) / 2);
            imageLine = apply(m, [middle, second[1] - resource.descent])[1];
          }
          // Some imports store even an option's punctuation as a one-glyph
          // metafile. Only unwrap a plain text record with no other artwork.
          if (!placement?.adjustments && alone && asset.mime === "image/svg+xml" && asset.bytes.length <= 2048) {
            const source = new TextDecoder().decode(asset.bytes);
            glyph = source.match(/^<svg [^>]+><text [^>]+><tspan [^>]+>([\p{L}\p{N}\p{P}])<\/tspan><\/text><\/svg>$/u)?.[1];
            if (glyph && imageLine !== undefined) {
              const em = Number(source.match(/ font-size="([^"]+)"/)?.[1]);
              const view = Number(source.match(/ viewBox="0 0 [\d.]+ ([\d.]+)"/)?.[1]);
              const size = (second[1] - y) * Math.abs(m[3]) * paperScale * em / view;
              if (size >= 1 && size <= 100) glyphStyle = {
                size, font: source.match(/ font-family="([^"&]+)"/)?.[1],
                color: source.match(/ fill="(#[\da-f]{6})"/i)?.[1],
                bold: / font-weight="(?:[7-9]00|bold)"/.test(source), italic: source.includes(' font-style="italic"')
              };
            }
          }
          if (placement) {
            const defer = alone && options.pictureCache && options.stream && !artwork && !placement.adjustments && asset.mime !== "image/svg+xml";
            if (defer) bitmap = asset;
            shape = adjustedPicture(placedPicture(defer ? null : asset, at, pts[0], second, pts[2]), placement.adjustments, styles, "photo" + at,
              placement.adjustments ? imagePixels(asset) : undefined);
          } else {
            shape = pictureElement(asset, at, x, y, second[0] - x, second[1] - y, !!master);
          }
        } else throw new RangeError();
      }
      svg.push(`<g transform="matrix(${m.join(" ")})">${shape}</g>`);
    } catch (error) {
      if (sequential) throw error;
      incomplete = true;
    }
  }
  while (groups.length) finishGroup();
  rootBonds.finish();
  if (artwork?.title) {
    const { asset, x, y, width, height } = artwork.title;
    svg.push(pictureElement(asset, "title", x / paperScale, y / paperScale, width / paperScale, height / paperScale));
    left = top = 0;
  }
  if (!svg.length || !Number.isFinite(left)) {
    if (!sequential || incomplete) return null;
    if (options.keepFrame && master && "number" in master) {
      left = top = right = bottom = 0;
    } else if (options.keepFrame && frame && frame[0] < frame[2] && frame[1] < frame[3]) {
      [left, top, right, bottom] = frame;
      margins = [0, 0, 0, 0];
    } else return null;
  }
  // A standalone canvas retains the paper bounds, even if only a small area is inked.
  const insets = options.stream ? margins : !master && !sheet ? canvasInsets(data, start, end) : undefined;
  if (insets) {
    const [l, t, r, b] = insets;
    if (right + r > left - l) { left -= l; right += r; }
    if (bottom + b > top - t) { top -= t; bottom += b; }
  }
  // Automatic frames retain any larger extent set by the author. An
  // equal pair of edges records the center of an unconstrained axis.
  if (frame) {
    const [l, t, r, b] = frame;
    if (l !== r) { left = Math.min(left, l); right = Math.max(right, r); }
    if (t !== b) { top = Math.min(top, t); bottom = Math.max(bottom, b); }
  }
  if (streamMatrix) {
    // Inline and floating artwork is cropped in local coordinates.
    // Position the cropped result separately to avoid applying a move twice.
    const [l, t, r, b] = [left, top, right, bottom];
    left = top = Infinity; right = bottom = -Infinity;
    includeBox(streamMatrix, l, t, r, b);
    svg.push(`<g transform="matrix(${streamMatrix.join(" ")})">${svg.splice(0).join("")}</g>`);
    glyph = undefined;
    if (imageLine !== undefined) imageLine = apply(streamMatrix, [(l+r)/2, imageLine])[1];
  }
  // Custom borders are stored around the center of the solid drawing,
  // independently of its page translation. The outer viewport must
  // preserve all ink even when the wrap boundary runs inside a shape.
  if (contour) {
    const cx = Math.trunc((left + right) / 2), cy = Math.trunc((top + bottom) / 2);
    let x1 = Infinity, x2 = -Infinity, y1 = Infinity, y2 = -Infinity;
    for (const [x, y] of contour) {
      x1 = Math.min(x1, x); x2 = Math.max(x2, x);
      y1 = Math.min(y1, y); y2 = Math.max(y2, y);
    }
    if (x1 < x2 && y1 < y2) {
      left = Math.min(left, cx + x1); top = Math.min(top, cy + y1);
      right = Math.max(right, cx + x2); bottom = Math.max(bottom, cy + y2);
      contour = contour.map(([x, y]) => [(cx + x - left) / (right - left), (cy + y - top) / (bottom - top)]);
    } else contour = undefined;
  }
  const pad = master || insets || contour ? 0 : sheet ? 2000 : 1050;
  const w = master ? master.page.width / paperScale : sheet?.width ?? Math.max(1, right - left + pad * 2);
  const h = master ? master.page.height / paperScale : sheet?.height ?? Math.max(1, bottom - top + pad * 2);
  if (master) { left = -master.page.left / paperScale; top = -master.page.top / paperScale; }
  else if (sheet) { left = pad - (sheet.left ?? pad); top = pad - (sheet.top ?? pad); }
  if (baseline === 0 && imageLine !== undefined) {
    const depth = Math.round(bottom + pad - imageLine);
    if (depth >= 0 && depth <= h) baseline = -depth - 1;
  }
  const scale = Math.min(sheet ? 600/w : 1/145, 600/w, 780/h);
  const width = Math.max(1, Math.round(w*scale)), height = Math.max(1, Math.round(h*scale));
  // Separate canvases can partially hide one another. The background
  // covers the outline, including the frame margins. Zero is transparent.
  if (options.stream) {
    const { properties, count } = canvasHeader(data, start);
    const ink = count - properties >= 6 ? data.int(count - 4) : 0;
    if (ink && inkOpacity(ink)) {
      svg.unshift(`<rect x="${left - pad}" y="${top - pad}" width="${w}" height="${h}" fill="${printColor(ink, styles)}" fill-opacity="${inkOpacity(ink)}"/>`);
    }
  }
  // Keep the viewport proportional to the native frame. Rounding a thin
  // strip's two dimensions separately introduces visible side gutters.
  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${w*scale*3}" height="${h*scale*3}" viewBox="${left-pad} ${top-pad} ${w} ${h}" stroke-linejoin="round">${svg.join("")}</svg>`;
  // Compare the complete frame before expanding a repeated photograph.
  const cached = bitmap && options.pictureCache?.get(bitmap)?.get(source);
  const asset = cached ?? {
    bytes: new TextEncoder().encode(bitmap ? source.replace("\0", imageSource(bitmap)) : source),
    mime: "image/svg+xml"
  };
  return { asset, width, height, end,
    picture: bitmap && !cached ? { bitmap, frame: source } : undefined,
    contour,
    origin: translation && { x: Math.round(left - pad + translation.x), y: Math.round(top - pad + translation.y) },
    baseline, frameInset: insets && Math.max(0, Math.min(insets[0], insets[2])) * paperScale,
    paperWidth: w * paperScale, paperHeight: h * paperScale, incomplete, glyph: height <= 32 ? glyph : undefined, glyphStyle };
}
