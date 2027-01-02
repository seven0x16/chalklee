import { paragraph, type WordAsset, type WordBlock, type WordPaperLayer, type WordParagraph, type WordSection } from "../model";
import { StyleReader } from "./styleReader";
import type { WsdAssets } from "./assets";
import { columnTrack } from "./columns";
import { drawEdge, edgeStyles } from "./edge";
import { defaultTextSize, paperScale } from "./metrics";
import { type Binary, isCanvas } from "./binary";
import { draw, masterLayers, type DrawingStyles, type Layer, type PageArtwork } from "./drawing";
import { collectArtwork, pageArtwork, type PageRecord } from "./pageRecords";
import { reverseMargins } from "./paperGeometry";
import { printColor, type paperSettings } from "./styles";

/** Numbered text pages can have two empty canvases and a separate
 * footer field. Bits 2–4 select the vertical edge, 5–7 the alignment.
 * Inside and outside numbering alternate by printed page number. */
function plainFooter(data: Binary, start: number, end: number, styles: DrawingStyles) {
  const second = start + 82, pos = second + 55;
  if (pos + 12 > end || data.int(start + 28) || !isCanvas(data, second) || data.int(second + 28)) return;
  return footerNumber(data, pos, end, styles);
}

function footerNumber(data: Binary, pos: number, end: number, styles: DrawingStyles) {
  if (pos + 12 > end) return;
  const flags = data.word(pos);
  let format: string;
  try { format = new StyleReader(data, pos + 8, end).string(4096); } catch { return; }
  return numberBlock({ flags, format, font: styles.fonts.get(data.word(pos + 2)) ?? {} },
    data.signedWord(pos + 6) * 40 * paperScale, data.signedWord(pos + 4) * 40 * paperScale);
}

function numberBlock({ flags, font, format }: NonNullable<PageRecord["legacyNumber"]>,
  inset = 2000 * paperScale, distance = 2000 * paperScale) {
  const vertical = flags >> 2 & 7, horizontal = flags >> 5 & 7;
  if (flags & 1 || vertical > 4 || horizontal > 4 || !format || /[\x00-\x1f]/.test(format)) return;
  const block = paragraph("");
  block.textStyle = { ...font, size: font.size ?? defaultTextSize };
  const height = block.textStyle.size ?? defaultTextSize;
  // The counter and the last page of this numbering sequence may occur
  // more than once. A doubled number sign denotes a literal sign.
  for (const part of format.split(/(#[nc#])/)) {
    if (part === "#n") block.inlines.push({ kind: "page-number" });
    else if (part === "#c") block.inlines.push({ kind: "page-number", reference: "last" });
    else if (part) block.inlines.push({ kind: "text", text: part === "##" ? "#" : part, style: {} });
  }
  const variant = (even: boolean): WordParagraph => {
    const edge = vertical === 2 ? "middle" : vertical === 1 || vertical >= 3 && (vertical === 4) === even ? "bottom" : "top";
    const right = horizontal === 2 || horizontal >= 3 && (horizontal === 3) === even;
    const side = horizontal === 1 ? { align: "center" as const }
      : right ? { align: "right" as const, right: inset } : { align: "left" as const, left: inset };
    return { ...block, style: { ...side, linePixels: height },
      printFolio: { edge, distance, format: flags >> 8 & 15 } };
  };
  return { block: variant(false), even: horizontal >= 3 || vertical >= 3 ? variant(true) : undefined,
    skipFirst: !(flags & 2), offset: distance + height };
}

export interface SectionMaster {
  key: number;
  page: WordSection["page"];
  primary?: Layer;
  cover?: Layer;
  facing?: Layer;
  mirror: boolean;
  record?: PageRecord;
  slides?: WordSection[];
  empty?: boolean;
  formRows?: { height: number; pageBreak: boolean; columnBreak?: boolean }[];
  styles: DrawingStyles;
  footer?: ReturnType<typeof footerNumber>;
}

export function boundMaster(data: Binary, record: PageRecord): SectionMaster {
  return {
    record, key: record.key, page: record.page, styles: record.styles, mirror: record.mirror,
    primary: record.primary.layer, cover: record.cover?.layer, facing: record.facing?.layer,
    footer: record.legacyNumber ? numberBlock(record.legacyNumber) : record.number < 0 ? undefined : footerNumber(data, record.number, record.start, record.styles)
  };
}

/** Resolve paper variants and the document-local palette before decoding
 * inline pictures. The same palette is used for the stationery and figures. */
export function sectionMasters(data: Binary, masters: ReturnType<typeof paperSettings>, starts: number[],
  palettes: Map<number, string[]>, fallback: DrawingStyles, from?: number, pages?: PageRecord[]): SectionMaster[] | undefined {
  if (pages) return pages.map(record => boundMaster(data, record));
  let layers: Layer[];
  try { layers = masterLayers(data, starts[0], from); } catch { return; }
  const byKey = new Map(masters.map((m, i) => {
    const end = masters[i + 1]?.start ?? starts[0];
    const primary = layers.find(l => l.start === m.start);
    // The style mask precedes the optional first and facing canvases, in
    // that order. An empty canvas still consumes its slot in the stream.
    const pos = primary?.end ?? end;
    const mask = pos < end ? data.word(pos - 4) : 0;
    const cover = mask & 0x100 ? layers.find(l => l.start === pos) : undefined;
    const facing = mask & 0x200 ? layers.find(l => l.start >= pos + (mask & 0x100 ? 1 : 0) && l.start < end) : undefined;
    const mirror = !!facing && mask === 0x200;
    const palette = pos < end && pos - m.start >= 23 && data.word(pos - 21) === 8
      ? palettes.get(data.word(pos - 23)) : undefined;
    const styles = palette ? { ...fallback, palette } : fallback;
    const footer = !primary ? plainFooter(data, m.start, end, styles) : undefined;
    return [m.key, { ...m, primary, cover, facing, mirror, styles, footer }] as const;
  }));
  if (byKey.size !== masters.length) return;
  const sections = starts.map(start => {
    // The first page is preceded by the page-list count. Only the
    // reference inside the page property record identifies the master.
    if (start < 95 || data.word(start - 95) !== 0x2001 || data.word(start - 69) !== 0x2020) return;
    return byKey.get(data.word(start - 81));
  });
  return sections.every(m => m !== undefined) ? sections : undefined;
}

interface FormPage {
  master: SectionMaster;
  page: WordSection["page"];
  number: number;
  layer?: Layer;
  artwork?: PageArtwork;
}

/** Empty paragraphs in forms still advance to the next column or sheet.
 * Only the referenced format participates. A paper library can contain
 * many unrelated designs, including several with the same dimensions. */
function boundForms(masters: SectionMaster[], firstNumber: number, title?: { block: WordParagraph; asset: WordAsset }) {
  const sheets: FormPage[] = [];
  let number = firstNumber;
  for (const master of masters) {
    const rec = master.record!;
    const { page, formRows = [] } = master;
    number = rec.firstNumber || number;
    const capacity = page.height - page.top - page.bottom;
    const count = rec.columns?.count ?? 1;
    let used = 0, column = 0;
    let heading: { sheet: number; image: NonNullable<PageArtwork["title"]> } | undefined;
    const advance = (height: number, pageBreak = false, columnBreak = false) => {
      if (pageBreak && (column || used)) { column += columnBreak ? 1 : count - column % count; used = 0; }
      if (used && used + height > capacity + .01) { column++; used = 0; }
      used += height;
    };
    if (title) {
      const { block, asset } = title, image = block.inlines[0];
      if (image.kind !== "image" || !image.width || !image.height || block.print?.anchor || masters.length !== 1) return;
      const leading = block.print?.leading ?? 0;
      const gap = block.print?.blankHeight ?? 0, lines = block.print?.blankLines ?? 0;
      for (let i = 0; i < lines; i++) advance(gap / lines);
      const track = () => rec.columns ? columnTrack(rec.columns, column % count) : { width: page.width - page.left - page.right, left: 0 };
      const fit = () => Math.min(1, track().width / image.width!, capacity / image.height!);
      if (used && used + image.height * fit() + leading > capacity + .01) { column++; used = 0; }
      const scale = fit();
      const w = image.width * scale, h = image.height * scale;
      advance(h + leading);
      heading = { sheet: Math.floor(column / count), image: { asset, width: w, height: h,
        x: track().left + (track().width - w) / 2, y: used - h - leading / 2 } };
    }
    for (const row of formRows) advance(row.height, row.pageBreak, row.columnBreak);
    for (let i = 0; i <= Math.floor(column / count); i++, number++) {
      if (sheets.length >= 2000) throw new RangeError();
      const even = number % 2 === 0;
      const part = (!i && rec.cover || even && rec.facing) || rec.primary;
      const artwork = pageArtwork(rec, part);
      if (heading?.sheet === i) artwork.title = heading.image;
      const bounds = even && rec.mirror ? { ...page, left: page.right, right: page.left } : page;
      sheets.push({ master, page: bounds, number, artwork });
    }
  }
  return sheets;
}

function legacyForms(masters: SectionMaster[], layers: Layer[], firstNumber: number) {
  const byLayer = new Map<number, SectionMaster>();
  for (const m of masters) {
    for (const layer of [m.primary, m.cover, m.facing]) if (layer) byLayer.set(layer.start, m);
  }
  if (layers.some(l => !byLayer.has(l.start))) return;
  return layers.map((layer, i): FormPage => {
    const master = byLayer.get(layer.start)!;
    const page = master.mirror && layer.start === master.facing?.start
      ? { ...master.page, left: master.page.right, right: master.page.left } : master.page;
    return { master, page, number: firstNumber + i, layer };
  });
}

/** Keep the page margins inside a form image so the same registration
 * coordinates survive conversion. Publish assets only after all sheets
 * have been read, including an optional title from the first column. */
export function formSections(data: Binary, masters: SectionMaster[], layers: Layer[],
  images: Map<number, WordAsset>, assets: WsdAssets, firstNumber: number, centered: ReadonlySet<number>,
  title?: { block: WordParagraph; asset: WordAsset }, sectionIndex = 0) {
  const bound = masters.every(m => m.record);
  if (title && (!bound || title.block.inlines.length !== 1 || title.block.inlines[0].kind !== "image")) return;
  const sheets = bound ? boundForms(masters, firstNumber, title)
    : legacyForms(masters, layers, firstNumber);
  if (!sheets?.length || bound && !sheets.some(s => s.artwork?.layers.length || s.artwork?.fills.length)) return;
  const sections: WordSection[] = [];
  const start = assets.items.length;
  let last = -1;
  for (const [index, { master, layer, page, number, artwork }] of sheets.entries()) {
    if (last < index) {
      last = index;
      while (last + 1 < sheets.length) {
        const next = sheets[last + 1].master;
        if (next !== sheets[last].master && next.record?.firstNumber) break;
        last++;
      }
    }
    // An explicitly blank side of a bound form still takes up a sheet.
    // Do not substitute the primary design or shift the facing pages.
    if (artwork && !artwork.layers.length && !artwork.fills.length && !artwork.title) {
      artwork.fills.push({ brush: 0xffffffff, alpha: 1 });
    }
    const art = draw(data, layer?.start ?? 0, layer?.end ?? 0, images, master.styles, { artwork, master: { page, number, last: sheets[last].number, centered } });
    if (!art || art.incomplete) { assets.rollback(start); return; }
    const { width, height } = page;
    let section = sections.at(-1);
    if (!section || section.page.width !== width || section.page.height !== height) {
      section = { fullPageImages: true, page: { width, height, top: 0, left: 0, right: 0, bottom: 0 },
        blocks: [], header: [], footer: [] };
      sections.push(section);
    }
    const asset = assets.add(art.asset);
    section.blocks.push({ ...paragraph(`ee-form-${sectionIndex}-${index}`), styleId: "ee-page", style: { after: 0 }, pageBreakBefore: !!section.blocks.length,
      inlines: [{ kind: "image", asset, width: art.width, height: art.height, alt: "EE 图形页" }] });
  }
  return sections;
}

function runningText(record: PageRecord | undefined, previous: PageRecord["header"], kind: "header" | "footer") {
  if (!record || record.legacyNumber) return record?.[kind];
  const source = record.flags >> (kind === "header" ? 7 : 10) & 3;
  if (source === 0) return previous;
  return source === 1 ? undefined : record[kind];
}

/** A master can occur several times. Render its artwork once, after the
 * body, so a damaged or oversize background cannot displace illustrations. */
export function textSections(data: Binary, sections: SectionMaster[], starts: number[], offsets: number[],
  blocks: WordBlock[], images: Map<number, WordAsset>, assets: WsdAssets) {
  const cache = new Map<string, WordSection["paperArt"]>();
  const pairs = new Map<string, WordSection["printPair"]>();
  const result: WordSection[] = [], used: SectionMaster[] = [];
  let head: PageRecord["header"], foot: PageRecord["footer"];
  for (const [index, master] of sections.entries()) {
    const body = blocks.slice(offsets[index], offsets[index + 1]);
    if (!master) continue;
    head = runningText(master.record, head, "header");
    foot = runningText(master.record, foot, "footer");
    if (master.record?.graphic) {
      const { width, height } = master.page;
      if (body[0]?.kind === "paragraph") body[0].pageBreakBefore = false;
      result.push({ blocks: body, page: { width, height, left: 0, right: 0, top: 0, bottom: 0 },
        header: [], footer: [], fullPageImages: true });
      used.push(master);
      for (const slide of master.slides ?? []) { result.push(slide); used.push(master); }
      continue;
    }
    if (!body.length && master.empty && master.record) {
      const sheets = boundForms([master], master.record.firstNumber || 1);
      if (sheets?.every(s => !s.artwork?.layers.length && !s.artwork?.fills.length)) {
        // Keep the actual paper, margins, running text and page fields. An
        // empty paragraph is sufficient and leaves no synthetic image asset.
        for (let i = 0; i < sheets.length; i++) {
          body.push({ ...paragraph(`ee-empty-${index}-${i}`), pageBreakBefore: i > 0 });
        }
      }
    }
    if (!body.length) {
      if (master.record) {
        const centered = new Set([...(master.styles.paragraphs ?? [])].flatMap(([key, style]) => style.align === "center" ? [key] : []));
        const forms = formSections(data, [master], [], images, assets, master.record.firstNumber || 1, centered, undefined, index);
        for (const section of forms ?? []) { result.push(section); used.push(master); }
      }
      continue;
    }
    const { page, primary, cover, facing, mirror, styles, footer, record } = master;
    const key = [master.key, record && record.flags & 24, record?.fillKey, record?.local.layer?.start].join("/");
    if (!cache.has(key)) {
      const pair = record?.pair;
      const bounds = pair?.sheet ?? page;
      const renderLayer = (pageBounds: WordSection["page"], artwork?: PageArtwork, layer?: Layer): WordPaperLayer | null | undefined => {
        if (artwork && !artwork.layers.length && !artwork.fills.length) return null;
        const fields: WordPaperLayer["fields"] = [];
        let drawing;
        try {
          drawing = draw(data, layer?.start ?? 0, layer?.end ?? 0, images, styles, { artwork, master: { page: pageBounds, fields } });
        } catch { return; }
        if (!drawing) return;
        const asset = assets.tryAdd(drawing.asset);
        if (asset !== undefined) return { asset, fields };
        styles.warnings?.add("插图数据量较大，部分 EE 页面背景未能显示。");
      };
      const render = (layer: Layer | undefined, part: "primary" | "cover" | "facing", flip = false) => {
        const paper = record?.[part];
        if (!layer && !paper) return;
        const artwork = record && paper ? pair ? collectArtwork([{ layer: paper.layer }]) : pageArtwork(record, paper) : undefined;
        return renderLayer(flip ? reverseMargins(bounds, record?.mirrorVertical) : bounds, artwork, layer);
      };
      if (pair && record) {
        // Paper artwork spans the sheet. Format and page artwork start
        // at the current leaf's text origin, including on a right page.
        const parts = [record.design, record.local];
        const overlay = renderLayer(bounds, collectArtwork(parts.map(({ layer }) => ({ layer })))) ?? undefined;
        const ink = (part?: PageRecord["primary"]) => part && renderLayer(bounds,
          collectArtwork([part, ...parts].map(({ fill }) => ({ fill }))));
        pairs.set(key, { ...pair, overlay, fills: {
          odd: ink(record.primary) ?? undefined, first: ink(record.cover), even: ink(record.facing)
        } });
      }
      const odd = render(primary, "primary") ?? undefined;
      // A plain master still governs text metrics, question spacing and
      // anchors. A blank primary layer can also have a decorated verso.
      const flip = pair?.mirror ?? mirror;
      const even = pair?.mirror && record && !record.facing && primary ? render(primary, "primary", true) : render(facing, "facing", flip);
      cache.set(key, { odd, first: render(cover, "cover"), even, mirror, mirrorVertical: record?.mirrorVertical, theme: styles.theme });
    }
    used.push(master);
    const start = record?.firstNumber ?? data.word(starts[index] - 71);
    const parity = (record?.flags ?? 0) & 3;
    const printPageParity = parity === 1 ? "odd" : parity === 2 ? "even" : undefined;
    const firstEven = printPageParity ? printPageParity === "even" : !!start && start % 2 === 0;
    const oddHead = head?.regular ?? [];
    const numbered = (blocks: WordBlock[] = [], even = false, first = false) => {
      if (!footer || first && footer.skipFirst) return blocks;
      return [...blocks, even ? footer.even ?? footer.block : footer.block];
    };
    const hideHeader = !!(record && record.flags & 0x40);
    const hideFooter = !!(record && record.flags & 0x200);
    const first = head?.first || foot?.first || footer?.skipFirst || hideHeader || hideFooter;
    const opening = (even: boolean) => ({
      header: hideHeader ? [] : head?.first ?? (even && head?.even || oddHead),
      footer: numbered(hideFooter ? [] : foot?.first ?? (even && foot?.even || foot?.regular), even, true)
    });
    const initial = opening(firstEven);
    const even = head?.even || foot?.even || footer?.even;
    const standalone = footer?.block.printFolio?.edge === "bottom" && !foot?.regular?.length;
    result.push({ blocks: body, page: standalone ? { ...page, footer: Math.max(0, Math.min(page.bottom, page.bottom - footer.offset)) } : page,
      header: oddHead, footer: numbered(foot?.regular),
      ...(first ? { titlePage: true, firstHeader: initial.header, firstFooter: initial.footer,
        ...(!start && !printPageParity && even && { printEvenFirst: opening(true) }) } : {}),
      ...(even ? { evenAndOddHeaders: true, evenHeader: head?.even ?? oddHead, evenFooter: numbered(foot?.even ?? foot?.regular, true) } : {}),
      paperArt: cache.get(key), printPair: pairs.get(key), printColumns: record?.columns, printColumnRanges: record?.columnRanges,
      ...(head || foot ? { printRunningGap: record?.runningGap ?? { header: 1200 * paperScale, footer: 1200 * paperScale } } : {}),
      printInset: record?.inset, printPageParity, pageNumberStart: start || undefined });
  }
  return result.length ? { sections: result, masters: used } : undefined;
}

/** Paragraph graphics belong to the document's style sheet, even when
 * no master matches. Add them after all illustrations and page layers. */
export function decorateSections(data: Binary, sections: WordSection[], assets: WsdAssets,
  sheet: { edgeStart: number; inks: Map<number, number>; edges?: ReturnType<typeof edgeStyles> }, limit: number,
  fallback: DrawingStyles, images: Map<number, WordAsset>, masters?: SectionMaster[]) {
  const edges = sheet.edges ?? edgeStyles(data, sheet.edgeStart, limit, images);
  const { inks } = sheet;
  const decorations = new Map<number, number>();
  for (const [index, section] of sections.entries()) {
    const { blocks: body, page } = section;
    const master = masters?.[index];
    const styles = master?.styles ?? fallback;
    const key = master?.key ?? 0;
    const enable = () => {
      if (master) section.paperArt ??= { mirror: false, theme: styles.theme };
      else section.paragraphTheme = styles.theme;
    };
    const font = (id: number) => {
      const ink = inks.get(id);
      return { ...styles.fonts.get(id), ...(ink !== undefined ? { color: printColor(ink, styles) } : {}) };
    };
    for (const block of body) {
      if (block.kind !== "paragraph" || !block.print) continue;
      if (block.print.box?.fill || block.print.box?.color) enable();
      if (block.print.edge === undefined || !edges.size) continue;
      if (!block.heading && block.styleId !== "ee-question" && block.styleId !== "ee-prose") continue;
      const id = block.print.edge, edge = edges.get(id);
      if (!edge) continue;
      const scale = paperScale * (block.print.font?.size ?? defaultTextSize) / edge.size;
      const width = edge.width * scale, height = edge.height * scale;
      if (width > page.width || height > page.height / 2 || width < 1 || height < 1) continue;
      const ref = key * 65536 + id;
      if (!decorations.has(ref)) {
        const asset = assets.tryAdd(drawEdge(edge, styles, images));
        if (asset === undefined) styles.warnings?.add("插图数据量较大，部分 EE 段落装饰未能显示。");
        decorations.set(ref, asset ?? -1);
      }
      const asset = decorations.get(ref)!;
      if (asset < 0) continue;
      enable();
      block.print.decoration = { asset, width, height, full: edge.full, labelX: edge.labelX * scale, labelY: edge.labelY * scale,
        outset: edge.outset && { left: edge.outset.left * scale, top: edge.outset.top * scale,
          right: edge.outset.right * scale, bottom: edge.outset.bottom * scale },
        cuts: edge.cuts?.map(value => value * scale),
        start: edge.start * scale, end: edge.end * scale, baseline: edge.baseline * scale, align: edge.align,
        marker: font(edge.markerFont), body: font(edge.bodyFont) };
    }
  }
}
