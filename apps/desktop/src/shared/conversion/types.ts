import type { ChalkLeeBlockNode, ChalkLeeConvertedPart, ChalkLeePageAppearance } from "@chalklee/format";
import type { WorkspaceFileNode } from "../contracts";
import type { SplitRules } from "./splitRules";
import type { PageRange } from "./parts";

/** The service conversion and the assistant currently use (see aiProviders for the full list). */
export interface AiSettings {
  baseUrl: string;
  model: string;
  structureModel?: string;
  hasApiKey: boolean;
  /** An active service with its key (or a keyless local service) and a model, ready to use. */
  ready: boolean;
  serviceName?: string;
  /** Who provides the model, so a teacher whose balance ran out can be sent where it is topped up. */
  provider?: string;
}

export interface ImportImage {
  id: string;
  dataUrl: string;
  /** Source drawing for an image with editable labels. The preview and recognition input stay PNG. */
  sourceSvg?: string;
  widthPt: number;
  heightPt: number;
  pageBounds?: [number, number, number, number];
  /** An isolated printed option marker omitted from the source-page crop. */
  prefixMask?: [number, number, number, number];
  /** Strokes of another figure or of the text erased from the source-page crop: one page-image pixel [x, y] of each. */
  eraseInk?: [number, number][];
  /** The question a figure belongs to by its printed caption ("第5题图"), wherever on the paper it is printed. */
  questionNumber?: string;
  role?: "formula-preview" | "inline-image";
}

export interface ImportUnit {
  id: string;
  label: string;
  page?: number;
  /** Normalized [x, y, width, height] (0..1) of the source PDF page when a spread was split into halves. */
  sourceRegion?: [number, number, number, number];
  /**
   * Where each block lies on the PDF page, by its ref: [left, top, width, height] in thousandths of the page. Known from
   * OCR, a text layer and crops; a block a model wrote from the page alone has none.
   */
  sourceBoxes?: Record<string, [number, number, number, number]>;
  text?: string;
  /** A scanned page, read from its picture: one with no text layer, or only the hidden one a scanner adds. */
  scanned?: boolean;
  /** Optional cached OCR data; never substitutes for original pixels or review. */
  ocrReference?: { status: "unverified-reference"; coordinateSystem: string; [key: string]: unknown };
  /** Positioned native PDF text. A candidate still needs an independent layout check. */
  pdfText?: { candidate: boolean; reason: string; blocks: ChalkLeeBlockNode[]; lines: { ref: string; text: string; box: [number, number, number, number] }[]; omittedMargins: string[];
    /** Runs of type with Chinese in them and their places, also on a page whose formulas leave it no lines: only for
     * telling which words a visual reading left out. */
    words?: { text: string; box: [number, number, number, number] }[];
    /** Visible native glyph positions are diagnostic clues, verified against the corresponding pixels. */
    scriptRegions?: { box: [number, number, number, number]; base: string; aboveLeft: string; belowLeft: string }[];
    /** Formula strips the glyph positions cannot settle, recognized from their pixels before the native text is used. */
    regions?: { ref: string; text: string; box: [number, number, number, number] }[];
    /** Frames the page draws round words (`box`, in thousandths of the page) and the lines in each (`refs`): a conversion
     * keeps the words of one together as one framed passage. */
    frames?: ImportPageFrame[];
    /** The page as converting by rules reads it, where that differs: whatever the text layer cannot hold is cut from the
     * page in its place, figures (`figure`) with their labels, and the page is never left whole for its pictures. A
     * figure captioned with its question ("第5题图") names it (`question`); a ruled table is cut whole (`table`). Its last
     * paragraph may run to the edge of its column unfinished (`runsOver`), its first start at the left edge with no number
     * of its own (`opensFlush`): one paragraph the page break cut in two. */
    local?: { reason: string; blocks: ChalkLeeBlockNode[]; lines: { ref: string; text: string; box: [number, number, number, number] }[];
      /** Printed fractions with products on two distinct baselines, one entry per occurrence. */
      baselineFractions?: string[];
      regions?: { ref: string; text: string; box: [number, number, number, number]; figure?: boolean; question?: string; table?: boolean; erase?: [number, number, number, number][] }[];
      runsOver?: boolean; opensFlush?: boolean; frames?: ImportPageFrame[] } };
  /** Source content is fixed and must be referenced; includes recognized PDF content. */
  nativeReferences?: boolean;
  /** The source's editable paragraph and character formatting can be kept. */
  wsd?: boolean;
  /** Paragraphs explicitly identified as prose by the original. */
  proseRefs?: string[];
  /** Numbered prompts identified by the original, even when two sections start with identical words. */
  promptRefs?: string[];
  /** An explicit match between a worked solution line and its prompt, including across chunks. */
  solutionOwners?: Record<string, string>;
  /** Entries in parts with interleaved solutions. Label is present only at a part's start. */
  exerciseParts?: Record<string, { prompt: string; label?: string }>;
  sourceRoles?: Record<string, "body" | "heading" | "answer" | "analysis">;
  /** A visually confirmed compact answer key can omit its printed answer title. */
  answerStartRef?: string;
  /** Computed across the source, so an answer continuation retains its owner. */
  sourceQuestionNumbers?: Record<string, string>;
  /** Derived from the already validated preceding unit, never from OCR guesses. */
  continuation?: { type: "question" | "questionGroup"; number: string; parentNumbers?: string[] };
  /** Figures still found wrong after the repairs they are allowed, kept as cropped for the teacher to check: the
   * figure's asset and what the last check found. */
  figureDoubts?: { assetId: string; issue: string }[];
  /** Lines where the reading and the text layer still disagree, kept as read for the teacher to check: the paragraph
   * and the text-layer line, read with fewer blanks than printed, or left out (`missing`, at the paragraph after it).
   * On a scan, `unsettled` is a line whose correction couldn't be made. */
  textDoubts?: { ref: string; issue: string; missing?: true; unsettled?: true; /** What to check there, in the teacher's words. */ note?: string }[];
  blocks: ChalkLeeBlockNode[];
  images: ImportImage[];
  /** Objects the PDF draws on this page, each by itself. Some are figures and some formulas: they are only used in place
   * of a figure found on the page, and no model is shown them. */
  drawings?: ImportImage[];
}

/** The pages of a PDF converted this time, and the converted pages beside them that are read along (`context`). */
export interface ImportPart extends PageRange { context: number[] }

/**
 * An original converted after the first into the same ChalkLee: its answers, printed in a file of their own. Its pages
 * follow the first's in `units`, numbered on from them (`firstPage`); a Word original's paragraphs follow the first's.
 */
export interface JoinedOriginal {
  sourcePath: string;
  sourceSnapshotPath?: string;
  sourceHash: string;
  /** For a PDF: the number its first page has among the units, and how many pages it has. */
  firstPage?: number;
  pageCount?: number;
  /** Where it is in the workspace, as the document's provenance names it. */
  relativePath?: string;
}

export interface PreparedImport {
  /** The teacher's own question markers, for a conversion by rules; preparation and organizing read them alike. */
  splitRules?: SplitRules;
  /** Existing import whose immutable source is being retried; its saved progress is reused. */
  retryOf?: string;
  /** The ChalkLee this result updates as a new version, merged with the teacher's edits, instead of a new file. */
  into?: string;
  sourcePath: string;
  /** Immutable source captured when a background conversion is submitted. */
  sourceSnapshotPath?: string;
  sourceHash: string;
  /** A separate cache for this conversion, instead of the one shared by every conversion of the same original. */
  cacheScope?: string;
  /** The model the last run used, when another: its progress is where this one goes on from. */
  cacheFrom?: { baseUrl: string; model: string };
  /** Models earlier runs of this conversion used besides this run's, in order, for its record. */
  earlierModels?: string[];
  /** No automatic run follows this one, so what it reaches is delivered, the rest organized by the program. */
  deliverUnfinished?: boolean;
  page: ChalkLeePageAppearance;
  /** How many pages a PDF has. `units` holds only those of `part` when one was chosen. */
  pageCount?: number;
  part?: ImportPart;
  /** Originals converted after this one into the same ChalkLee, as its answers printed on their own. */
  joined?: JoinedOriginal[];
  units: ImportUnit[];
  warnings: string[];
  mathType?: { total: number; native: number };
  /**
   * The size a PDF's body text is printed at, by page number, in the points its figures are measured in: one size for
   * all the pages of a file, found over them. Figures are drawn in proportion with the converted text by it.
   */
  printedBodyPt?: Record<string, number>;
  /** The looks of the original's frames in colour, by the words in each (`framedWordsKey`). */
  frameLooks?: Record<string, ImportFrameLook>;
  /** Original paragraph references that carry one or more named locations. */
  sourceBookmarks?: Record<string, string[]>;
}

export interface ImportProgress {
  sourcePath: string;
  completed: number;
  total: number;
  message: string;
  stage?: "finalizing" | "saving" | "reviewing";
  /** Sources whose current content passed the independent review, while proofreading. */
  reviewed?: number;
  sourcePreserved?: number;
}

export interface ImportNotice {
  message: string;
  page?: number;
  /** The original `page` is of, when it is not the first: an answer file converted with its paper. */
  sourceId?: string;
  nodeId?: string;
  /** Verified question owners. nodeId alone can be only a page/part locator. */
  questionIds?: string[];
}

/** A local correction to a working source block; the original extraction stays intact. */
export interface SourceFragmentEdit {
  ref: string;
  /** Node path relative to the source block; only content/child-index pairs are allowed. */
  path: (string | number)[];
  kind: "typo" | "recognition" | "image-formula";
  before: string;
  after: string;
  reason: string;
  evidenceImageId?: string;
}
export interface SourceFragmentRevision extends SourceFragmentEdit {
  unitId: string;
  beforeHash: string;
  afterHash: string;
  evidenceHash?: string;
  /** The exact extracted block before its first revision. */
  originalBlock?: ChalkLeeBlockNode;
}

/** Explicit settings for a conversion run; omitted values retain the usual defaults. */
export interface ImportExecutionOptions {
  reasoningEffort?: "low" | "medium" | "high";
  requestTimeoutMs?: number;
  reviewTimeoutMs?: number;
  reviewApi?: "chat-completions" | "responses";
}

export interface ImportRecord {
  documentId: string;
  sourceName: string;
  sourcePath: string;
  sourceHash: string;
  model: string;
  /** Every model it was converted with, in order, when more than one: as when one's balance ran out and it went on with another. */
  models?: string[];
  createdAt: string;
  warnings: ImportNotice[];
  questionCount: number;
  unitCount: number;
  /** Of a PDF converted in parts: its number of pages, and the parts done so far. */
  pages?: ConvertedPageCount;
  /** The originals converted after the first into this ChalkLee, as its answers printed on their own. */
  joined?: { sourceName: string; sourcePath: string; sourceHash: string }[];
  conversion?: { strategy: "staged-v1" | "autonomous-v1" | "rules-v1"; status?: "converted" | "draft";
    /** PDF recognition was frozen before the shared reference-based structuring stage. */
    sourceReferences?: boolean;
    sourceRevisions?: SourceFragmentRevision[];
    /** A whole first draft the teacher has not yet had proofread against the original ("pending"), or one that was ("done"). */
    proofread?: "pending" | "done";
    /** A delivered conversion's places worth checking; continuing lets ChalkLee AI organize them again. */
    followUp?: ImportFollowUp;
    units?: ImportUnitResult[]; structureModel: string; execution?: ImportExecutionOptions; calls: ImportModelCall[]; cachedUnits: number; answers?: ImportAnswerReport; formulas?: { native: number; recognized: number; unresolved: number }; agent?: { rounds: number; resumed: boolean; actions: ImportReviewAction[]; previewPages: number; /** What the agent checked against the original and kept, and why. */ kept?: { issue: string; reason: string }[] }; reviews?: { unit: string; completed: boolean; actions: ImportReviewAction[] }[];
    /** Knowledge-point tags ChalkLee AI put on the delivered copy: the preset course it drew on, and how many questions got tags. */
    /** `early`: how many kept the tags chosen while the paper was still being organized. */
    tags?: { course: string | null; questions: number; early?: number };
    /** What tidying by the teacher's 转换要求 did: places changed, requirements left alone and why, edits not taken. */
    requirements?: { changed: number; notDone: Array<{ requirement: string; reason: string }>; rejected: number };
    /** Places in a mathematics paper where plain typed letters and expressions were written as formulas, or units set upright. */
    plainMath?: number;
    /** Pages external AI read with OCR while converting, by service: its starting document's and those it asked for. */
    ocrPages?: { service: string; pages: number[] }[];
    timing?: ImportTiming };
}

/** One place a teacher should look at, and why. */
export interface ImportFollowUpItem {
  /** Printed number of the question; absent for a page kept as its image. */
  question?: string;
  /** The page of the original it is on, when the original has pages. */
  page?: number;
  /** The original `page` is of, when it is not the first: an answer file converted with its paper. */
  sourceId?: string;
  /** Words printed at this place, to find it in an original without fixed pages, or near it when it has no number. */
  sourceText?: string;
  /** The paragraph, or the picture, it is about. Where a number comes again, as in a book, only these tell places apart. */
  nodeId?: string;
  assetId?: string;
  /** About the whole question `nodeId` is in, as when its options were left in its stem: that question is shown. */
  whole?: boolean;
  reason: string;
}

export interface ImportFollowUp {
  /** Printed numbers of the questions to check. */
  questions: string[];
  /** PDF pages kept as their original image. */
  pages: number[];
  /** The balance, the Key or the model stopped the run, which only settings can change. */
  service?: string;
  items?: ImportFollowUpItem[];
  /** Part of it was left to the program, so running the AI again can still improve it. */
  rerun?: boolean;
}

export interface ImportUnitResult {
  id: string;
  label: string;
  page?: number;
  status: "converted" | "source-preserved";
  stage?: "transcribe" | "review" | "structure" | "agent";
  reason?: string;
  nodeId?: string;
  recognition?: "native-text" | "visual";
  recognitionReason?: string;
  /** The OCR service the page's text was read with, by its name among the providers. */
  ocr?: string;
  /** The conversion model read the page from its picture after OCR could not read it. */
  ocrFallback?: true;
}

export interface ImportAnswerReport {
  entries: number;
  matched: number;
  unmatched: number;
  conflicting: number;
  /** Of a PDF converted in parts: answers whose questions are on pages not converted yet. */
  waiting?: number;
  /** Also of one: the answers not with their questions yet, and the answer key's own titles, for the next part. */
  pending?: ImportPendingAnswer[];
  keyTitles?: string[];
  links: { sourceNodeId: string; questionNodeId: string; number: string; regions: string[] }[];
}

/** An answer not with its question yet. It stands in the document as ordinary paragraphs, starting at `nodeId`. */
export interface ImportPendingAnswer {
  nodeId: string;
  number: string;
  parents: string[];
  rootOnly?: boolean;
  /** Each region follows its own label paragraph (`id`) with this many blocks. */
  regions: { type: "questionAnswer" | "questionAnalysis"; id: string; blocks: number }[];
}

export interface ConvertedPageCount { count: number; parts: ChalkLeeConvertedPart[] }

/** Only some pages of the original are here: 1 to `through` without a gap, and perhaps others. */
export interface PartialOriginal { through: number }

export interface ImportReviewAction { tool: string; args: Record<string, unknown>; ok: boolean; error?: string; report?: string }

export interface ImportModelCall {
  stage: string;
  model: string;
  input: number;
  output: number;
  cacheRead: number;
  totalTokens: number;
  /** The reply was cut short before the service reported its usage, which is worked out from what had arrived. */
  estimated?: true;
  /** From the start of the request to the end of the reply. */
  durationMs?: number;
  /** When the reply ended, in milliseconds since the epoch. */
  endedAt?: number;
  /** The page or part the call worked on, when it worked on one. */
  unit?: string;
}

/** Wall-clock time of a conversion's steps, for finding where it waits. */
export interface ImportTiming {
  /** Reading and recognizing the pages. */
  prepareMs?: number;
  /** Organizing questions and checking the rendered result. */
  assembleMs?: number;
  /** Rendering sharper figures, tagging and writing the file. */
  saveMs?: number;
}

export interface ImportResult {
  file: WorkspaceFileNode;
  record: ImportRecord;
}

export interface ImportHistory {
  record: ImportRecord;
  /** Absent once the original was changed or removed: ChalkLee keeps no copy of it. */
  source?: WorkspaceFileNode;
  /**
   * The answer files converted after it into the same document, in the order of `record.joined`, the document's sources
   * `joined_1`, `joined_2`: each where its content now is, or null once it was changed or removed.
   */
  joined?: (WorkspaceFileNode | null)[];
  /** A Markdown note still where it was converted from, edited since; the document does not follow it. */
  editedSource?: WorkspaceFileNode;
}

/** Where a page frames some words, and the lines it frames. */
/** How an original draws a frame round words, where it is more than a plain black line. */
export interface ImportFrameLook { color?: string; fill?: string; widthPt?: number; dashed?: boolean; rounded?: boolean }
export interface ImportPageFrame { box: [number, number, number, number]; refs: string[] }

/** A page's text layer as a conversion with a model reads it: without the reading converting by rules keeps apart and
 * the frames the conversion keeps after, so what was recognized and saved for a page before still matches it. */
export const modelPdfText = (pdfText: ImportUnit["pdfText"]): ImportUnit["pdfText"] => {
  if (!pdfText?.local && !pdfText?.frames) return pdfText;
  const { local: _rules, frames: _frames, ...rest } = pdfText;
  return rest;
};
