/** ChalkLee's read-only Word model. It has no dependency on a vendor document model. */
export interface TextStyle {
  font?: string;
  latinFont?: string;
  size?: number; // CSS px at 96 dpi
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  wavy?: boolean; // The underline is a wavy one.
  emphasis?: boolean; // Dots (or another mark) set at each character.
  strike?: boolean;
  color?: string;
  background?: string;
  highlight?: string; // Word's named text highlight; "none" cancels an inherited highlight.
  vertical?: "sub" | "super";
  offset?: number;
  spacing?: number;
  hidden?: boolean;
}

export interface WordTextFrame {
  shape: number;
  width: number;
  line: "solid" | "dotted" | "dashed";
  minimum: number;
  insetX: number;
  insetY: number;
  gapX: number;
  gapY: number;
  stroke?: string;
  fill?: string;
}

/** A one-character picture can be edited as text while retaining its
 * original width, ink size and baseline in the paper preview. */
export interface WordPrintGlyph {
  width: number;
  height: number;
  descent: number;
  style?: TextStyle;
}

/** Insets as fractions of the source picture. Negative insets extend its bounds. */
export interface WordImageCrop { left: number; top: number; right: number; bottom: number }

export type WordInline =
  | { kind: "text"; text: string; style: TextStyle; printFrame?: WordTextFrame; printChoice?: { length: number; text: string };
      noteRef?: string; noteLabel?: string; printGlyph?: WordPrintGlyph }
  | { kind: "image"; asset: number; width?: number; height?: number; alt: string; crop?: WordImageCrop; mathType?: boolean; frameInset?: number;
      /** Inline canvas alignment code, or an explicit descent encoded as -(units + 1). */
      printBaseline?: number }
  | { kind: "image-placeholder"; width?: number; height?: number; alt: string; mathType?: boolean }
  | { kind: "math"; mathml: string; latex?: string; source?: "omml" | "mathtype"; printFace?: WordPrintMathRun["face"]; printSize?: number;
      printBlank?: WordPrintBlank }
  | { kind: "page-number" | "page-count" | "section-page-count"; style?: TextStyle; format?: WordNumberFormat; reference?: WordPageReference };

/** The last printed number before a restart can differ from both
 * the section length and the number of sheets in the document. */
export type WordPageReference = "current" | "next" | "last";

export type WordNumberFormat = "decimal" | "decimalZero" | "upperRoman" | "lowerRoman" | "upperLetter" | "lowerLetter";

export interface WordAnchorAxis { relative: string; offset: number; align?: string }
export interface WordDrawing {
  x: WordAnchorAxis;
  y: WordAnchorAxis;
  width: number;
  height: number;
  behind: boolean;
  order: number;
  /** Following foreground or background layer without a text exclusion. */
  overlay?: boolean;
  /** Original outline in EE paper units, before the anchored translation. */
  canvasOrigin?: { x: number; y: number };
  /** Count of inlines preceding a canvas that follows a line within its paragraph. */
  canvasAfter?: number;
  group?: { width: number; height: number; left: number; top: number };
  content: Extract<WordInline, { kind: "image" | "image-placeholder" }> | {
    kind: "textbox"; blocks: WordBlock[];
    decoration?: number; // A locally generated SVG asset behind the ordinary text.
    fitToText?: boolean; // spAutoFit with wrap=none: intrinsic width/height, no font scaling.
    inset: { top: number; right: number; bottom: number; left: number };
    vertical: "top" | "center" | "bottom";
  };
}

export interface WordTabStop {
  position: number;
  align: "left" | "right" | "center";
  leader?: "dot" | "hyphen" | "underscore" | "heavy" | "middleDot" | "line";
}
export interface WordBorder {
  style: "none" | "solid" | "double" | "dotted" | "dashed";
  width: number;
  color: string;
  space: number;
}
export type WordBorders = Partial<Record<"top" | "right" | "bottom" | "left" | "insideH" | "insideV" | "between", WordBorder>>;
export interface ParagraphStyle {
  borders?: WordBorders;
  align?: "left" | "center" | "right" | "justify";
  before?: number;
  after?: number;
  beforeLines?: number;
  afterLines?: number;
  contextualSpacing?: boolean;
  snapToGrid?: boolean;
  left?: number;
  right?: number;
  indent?: number;
  lineHeight?: number;
  linePixels?: number;
  lineRule?: "auto" | "exact" | "atLeast";
  lineValue?: number; // Word units, retained while resolving paragraph-style inheritance
  keepNext?: boolean;
  keepLines?: boolean;
  widowControl?: boolean;
  tabs?: number[];
  tabStops?: WordTabStop[];
  defaultTab?: number;
}

export interface WordAnswerMarks {
  rule: boolean;
  thick: boolean;
  triangle: boolean;
}

/** Width and padding of an inline answer field in em. */
export interface WordPrintBlank {
  color?: string; width?: number; hidden?: boolean;
  marks?: WordAnswerMarks;
  /** Keep the rule on the writing line when the answer is taller. */
  raiseAnswer?: boolean;
  markerColor?: string;
  padding?: number; step?: number;
  prefix?: string; suffix?: string;
}

export interface WordPrintMathRun {
  inline: number; start: number; end: number;
  face?: "FS Math Type" | "fzletter" | "PM Extra" | "Times New Roman";
  blank?: WordPrintBlank;
}

export interface WordPrintTypography {
  /** Custom line-end and line-start restrictions, selected by paragraph. */
  lineBreaks?: Array<{ noEnd: string; noStart: string } | undefined>;
  punctuation: "full" | "compact" | "mixed" | "center";
  minimumWidth: number; // em
  /** Per-alphabet defaults for math whose run has no usable face. */
  variableFace?: WordPrintMathRun["face"];
  capitalFace?: WordPrintMathRun["face"];
  greekFace?: WordPrintMathRun["face"];
  greekCapitalFace?: WordPrintMathRun["face"];
  functionFace?: WordPrintMathRun["face"];
  numberFace?: WordPrintMathRun["face"];
  script: number;
  nestedScript: number;
  /** Side limits and centered limits can use independent sizes. */
  sideLimit?: number;
  nestedSideLimit?: number;
  /** Minimum length of a labelled arrow, in em. */
  arrowWidth?: number;
  smallFraction?: number;
  boxFraction?: number;
  /** Bar clearance and maximum imbalance for symmetric fences, in em. */
  denominatorGap?: number;
  fenceTolerance?: number;
  /** Two bits per group, from ordinary fences through parentheses,
   * angle brackets and braces. */
  fenceModes?: number;
  /** Space between neighbouring matrix cells, in em. */
  matrixColumnGap?: number;
  matrixRowGap?: number;
}

/** A table or a floating figure can belong to a question without
 * acquiring the text formatting of the paragraph that contains it. */
type ExerciseRole = "ee-continuation" | "ee-answer" | "ee-analysis";

export interface WordCanvasWrap {
  /** Horizontal page coordinates and offsets from the wrap's top. */
  contour?: [number, number][];
  order: number;
  side: "left" | "right";
  x: number;
  y: number;
  bottom: number;
}

export interface WordCanvasAnchor {
  /** A custom wrap boundary in fractions of the uncropped image. */
  contour?: [number, number][];
  x: number;
  y: number;
  horizontal: number;
  align?: number;
  ownLine?: boolean;
  afterInlines?: number;
  /** Paragraph that contained the floating object before editable extraction. */
  ownerId?: string;
  relativeToOutline?: boolean;
  origin?: { x: number; y: number };
}

export interface WordParagraph {
  exerciseRole?: ExerciseRole;
  /** A master-page number is positioned independently of running text. */
  printFolio?: { edge: "top" | "middle" | "bottom"; distance: number; format: number };
  /** Named locations in this paragraph, with no printed width. */
  bookmarks?: string[];
  /** Printed under the column containing the corresponding inline reference. */
  noteId?: string;
  /** Hidden by the source print settings, retained in the editable model. */
  printHidden?: boolean;
  /** Measure and paginate this content normally but do not print it. */
  printSpaceOnly?: boolean;
  kind: "paragraph";
  id: string;
  styleId?: string;
  inlines: WordInline[];
  drawings?: WordDrawing[];
  style: ParagraphStyle;
  textStyle: TextStyle;
  markStyle?: TextStyle;
  heading?: number;
  /** A named page can be navigated without adding a visible heading. */
  printPageName?: string;
  marker?: string;
  markerStyle?: TextStyle;
  /** First inline of each choice in a paragraph of native options. */
  optionStarts?: number[];
  markerFollow?: "tab" | "space" | "nothing";
  pageBreakBefore?: boolean;
  /** Use the next column for this break when the section has columns. */
  columnBreakBefore?: boolean;
  pageBreakAfter?: boolean;
  sectionBreakAfter?: boolean;
  /** Print hints for text masters. Keep the editable sequence intact. */
  print?: {
    blankLines: number; blankHeight?: number; blankLeading?: number; blankTrailing?: number;
    distributed?: boolean;
    answerHeight?: number; answerMinimum?: number; answerLocked?: boolean;
    answerExpand?: boolean; answerWritten?: number;
    role: number; illustrated?: boolean;
    keepPrevious?: boolean;
    questionGap?: number;
    /** Inline tabs may align an answer or a page number to the right edge. */
    tabs?: { right: boolean; leader?: WordTabStop["leader"] }[];
    /** Ordinary tab-separated fields with a fixed number of columns.
     * These do not imply an option group or introduce choice labels. */
    tabGrid?: { columns: number; right: number; gap: number };
    /** Faces used by the text on either side of a tab, excluding the leader. */
    tabTextFaces?: string[];
    /** UTF-16 intervals within editable text inlines that use the math face. */
    mathRuns?: WordPrintMathRun[];
    spacing?: number;
    vertical?: "top" | "middle" | "bottom";
    choices?: {
      open: string; close: string; prefix: string; suffix: string;
      gap: number; right: number; columns: number; verticalGap?: number;
      gapAbove?: boolean; gapBelow?: boolean;
      labelColor?: string; fieldColor?: string; numberFormat?: number;
      marks?: WordAnswerMarks;
      ruleColor?: string;
      labelFace?: WordPrintMathRun["face"]; fieldFace?: WordPrintMathRun["face"];
      fields: {
        inline: number; width: number; color?: string; font?: string;
        bold?: boolean; italic?: boolean; enlarge?: boolean;
      }[];
    };
    /** A rule underneath each composed line, including empty lines. */
    rowRule?: { color: string; opacity: number; dash: number };
    leading?: number; metrics?: ParagraphStyle; font?: TextStyle; frame?: number; joinAbove?: boolean; joinBelow?: boolean;
    dropCap?: { lines: number; font?: TextStyle; gap: number; ignoreIndent: boolean; separate: boolean };
    box?: {
      fill?: string; color?: string; width: number; dash: number; rounded: boolean; withIndent: boolean;
      openTop?: boolean; openBottom?: boolean;
      horizontal?: number; vertical?: number; before?: number; after?: number;
    };
    boxLeft?: number; boxRight?: number;
    edge?: number; label?: string;
    caption?: { gap: number; fixed?: number };
    labelLayout?: { align: "left" | "center" | "right"; gap: number };
    decoration?: {
      asset: number; width: number; height: number; full: boolean; labelX: number; labelY: number;
      outset?: { left: number; top: number; right: number; bottom: number };
      cuts?: number[];
      baseline: number; start: number; end: number; align: number; marker: TextStyle; body: TextStyle;
    };
    anchor?: WordCanvasAnchor;
    /** Subsequent floating figures attached to the same text line. */
    additionalAnchors?: WordCanvasAnchor[];
    wrap?: WordCanvasWrap;
    additionalWraps?: WordCanvasWrap[];
  };
}

export interface WordCell {
  blocks: WordBlock[];
  printColumns?: WordPrintColumns;
  span: number;
  merge?: "start" | "continue";
  width?: number;
  background?: string;
  borders?: WordBorders;
  diagonalDown?: WordBorder;
  diagonalUp?: WordBorder;
  vertical?: "top" | "center" | "bottom";
  padding?: Partial<Record<"top" | "right" | "bottom" | "left", number>>;
}

export interface WordRowProperties {
  height?: number;
  heightRule?: "auto" | "exact" | "atLeast";
  cantSplit?: boolean;
}

export interface WordTable {
  exerciseRole?: ExerciseRole;
  printHidden?: boolean;
  printSpaceOnly?: boolean;
  kind: "table";
  id: string;
  /** A table on a separate answer sheet belongs on that sheet. */
  preserveAsTable?: boolean;
  /** Common fill behind all cells, including cells with their own translucent fill. */
  background?: string;
  rows: WordCell[][];
  widths: number[];
  headerRows: number;
  rowProperties?: WordRowProperties[];
  borders?: WordBorders;
  // Provisional grid for DOC tables whose row geometry/merges are unsupported.
  legacyGrid?: boolean;
  width?: number;
  /** Paragraph border enclosing an embedded grid and adjacent text. */
  printFrame?: Pick<NonNullable<WordParagraph["print"]>, "frame" | "box" | "boxLeft" | "boxRight" | "joinAbove" | "joinBelow"> & {
    left?: number; right?: number; blankLines?: number;
  };
  /** Placement of an EE data table within its owner paragraph. */
  printAnchor?: {
    x: number; flags: number; left?: number; right?: number;
    floating?: { y: number; left: number; top: number; right: number; bottom: number };
  };
  printSpacing?: { before: number; after: number; pageBreakBefore?: boolean; columnBreakBefore?: boolean; keepPrevious?: boolean };
  indent?: number;
  align?: "left" | "center" | "right";
  padding?: { top: number; right: number; bottom: number; left: number };
}

export type WordBlock = WordParagraph | WordTable;
export interface WordPageSettings {
  width: number;
  height: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
  header?: number;
  footer?: number;
  fixedTop?: boolean;
  fixedBottom?: boolean;
  grid?: { type: "lines" | "linesAndChars" | "snapToChars"; linePitch: number };
}
export interface WordPaperLayer {
  asset: number;
  fields: {
    x: number; y: number; color: string; size: number;
    /** Linear part of the transform around this label's center. */
    matrix?: [number, number, number, number];
    reference?: WordPageReference;
    /** Text and fields share one anchor in a page label. */
    parts?: ({ text: string } | { reference: WordPageReference })[];
  }[];
}
export interface WordPrintColumns {
  count: number;
  width: number;
  gap: number;
  tracks?: { left: number; width: number; gap: number }[];
  balance?: boolean;
  background?: string;
  rule?: { color: string; width: number; dash: number };
}
/** Two independently numbered leaves can occupy a single sheet.
 * Only adjacent leaves that reference the same paper can be paired. */
export interface WordPagePair {
  master: number;
  sheet: WordPageSettings;
  gap: number;
  mirror: boolean;
  rule?: { color: string; opacity: number; width: number; dash: number };
  overlay?: WordPaperLayer;
  fills?: { odd?: WordPaperLayer; first?: WordPaperLayer | null; even?: WordPaperLayer | null };
}
export interface WordSection {
  printPair?: WordPagePair;
  /** Main text area inside the page margins. Running heads and artwork keep the full margins. */
  printInset?: Pick<WordPageSettings, "left" | "top" | "right" | "bottom">;
  /** Signed distances from the text rectangle to each running table. */
  printRunningGap?: { header: number; footer: number };
  /** Text advances through columns before starting a new sheet. */
  printColumns?: WordPrintColumns;
  /** Consecutive regions on one continuous page, indexed by source
   * block. A region without columns spans the whole text area. */
  printColumnRanges?: { start: number; columns?: WordPrintColumns; spacing?: number }[];
  /** Each block is a complete sheet. Keep image sizes for inline conversion. */
  fullPageImages?: boolean;
  /** A document palette for local ornaments when the paper master is unresolved. */
  paragraphTheme?: string;
  /** An explicit null variant is blank. An absent variant inherits the regular design. */
  paperArt?: { first?: WordPaperLayer | null; odd?: WordPaperLayer; even?: WordPaperLayer | null; mirror: boolean; mirrorVertical?: boolean; theme: string };
  blocks: WordBlock[];
  page: WordPageSettings;
  header: WordBlock[];
  footer: WordBlock[];
  /** If numbering continues, the first page parity is known only after pagination. */
  printEvenFirst?: { header: WordBlock[]; footer: WordBlock[] };
  firstHeader?: WordBlock[];
  evenHeader?: WordBlock[];
  firstFooter?: WordBlock[];
  evenFooter?: WordBlock[];
  titlePage?: boolean;
  evenAndOddHeaders?: boolean;
  /** Skip a number at a section boundary without inserting a sheet. */
  printPageParity?: "odd" | "even";
  pageNumberStart?: number;
  pageNumberFormat?: WordNumberFormat;
  breakType?: "nextPage" | "continuous" | "evenPage" | "oddPage";
}
/** A picture's bytes, or — for a picture written as a web address — where to download them. */
export interface WordAsset { bytes: Uint8Array; mime: string; remote?: string }
export interface WordDocument {
  format: "doc" | "docx" | "markdown" | "latex" | "wsd";
  printTypography?: WordPrintTypography;
  sections: WordSection[];
  assets: WordAsset[];
  warnings: string[];
}
export const defaultPage = (): WordPageSettings => ({ width: 793.7, height: 1122.5, top: 96, right: 96, bottom: 96, left: 96 });
export const paragraph = (id: string): WordParagraph => ({ kind: "paragraph", id, inlines: [], style: {}, textStyle: {} });
export const paragraphText = (p: WordParagraph): string => p.inlines.map(i => i.kind === "text" ? i.text : i.kind === "image" || i.kind === "image-placeholder" ? i.alt : "").join("");
