import { createHash, randomUUID } from "node:crypto";
import { readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { chalkLeeGraphicSvgFile, openChalkLeeArchiveForReading, type ChalkLeeArchiveReader, type ChalkLeeDocument, type ChalkLeeImageAttrs } from "@chalklee/format";
import type { WorkspaceDirectoryNode } from "../../shared/contracts";
import { documentNote } from "../../shared/document/note";
import { DEFAULT_TAGGING_PREFERENCES, KNOWLEDGE_KEY, normalizeTaggingPreferences, subjectKnowledgeGroup, type TaggingChange, type TaggingPreferences } from "../../shared/questionBank/taggingScope";
import { chalkLeeContentHasMath } from "../../shared/document/bodyFonts";
import {
  assignDuplicateGroups,
  extractDraftQuestionEntry,
  extractQuestionBankEntries,
  isQuestionCollectionPath,
  joinWorkspacePath,
  normalizeQuestionBankRequest,
  prepareQuestionBankSearch,
  publicQuestionBankEntry,
  storedQuestionBankEntry,
  QUESTION_COLLECTION_FOLDER,
  questionCollectionDocumentName,
  questionCopies,
  questionDuplicatePartition,
  questionDuplicateBucket,
  questionSurroundings,
  summarizeQuestionBank,
  rememberQuestionCandidates,
  invalidateQuestionGroups,
  type IndexedQuestion,
  type PreparedQuestionBankSearch,
  type QuestionBankChange,
  type QuestionBankEntry,
  type QuestionBankIndexStatus,
  type QuestionBankOrphans,
  type QuestionBankOverview,
  type QuestionBankRemovals,
  type QuestionBankSearchRequest,
  type QuestionBankSearchResponse,
  type QuestionBasketDraft,
  type QuestionBasketItem,
  type QuestionBasketReference,
  type QuestionSnapshot,
  type QuestionThumbnail,
  normalizeQuestionFolder
} from "../../shared/questionBank/search";
import { paperIndexData, type PaperData, type PaperReader } from "./paperIndexData";
import {
  indexKnowledgeEntry, knowledgeBlocks, normalizeKnowledgeRequest, publicKnowledgeEntry, searchKnowledge,
  type IndexedKnowledge, type KnowledgeEntry, type KnowledgeSearchResponse, type KnowledgeSnapshot
} from "../../shared/questionBank/knowledge";
import { documentFingerprint, documentKind, inspectWorkspaceDocument } from "../workspace/files";
import { openWorkspaceArchiveValidationCache, type WorkspaceArchiveValidationCache } from "../workspace/archiveValidationCache";
import { workspaceStorageDirectory } from "../workspace/storage";
import { EMPTY_QUESTION_TAG_TREE, normalizeQuestionTagTree, type QuestionTagTree } from "../../shared/questionBank/tagTree";
import { collectAssetIds, findQuestionNode, snapshotFromArchive, standaloneSubquestion } from "../../shared/questionBank/snapshot";
import { findSubquestion, subquestionNumber } from "../../shared/questionBank/groupPart";
import { workspacePapers, type WorkspacePaper } from "./workspacePapers";
import { DuplicatePartitions } from "./duplicatePartitions";
import { DocumentQuestionStorage, type CachedSearchData } from "./packedQuestions";
import { readQuestionCache, writeQuestionCache } from "./cacheFile";
import { figurePrintCandidateKeys, pictureFigurePrint, sameFigurePrint } from "./figurePrints";
import {
  REMOVED_QUESTIONS_VERSION, addRemovedQuestions, followRemovedQuestions, removedQuestionMatcher, restoreRemovedQuestions, sanitizeRemovedQuestions,
  type RemovedQuestionCopy, type RemovedQuestionRecord
} from "./removedQuestions";

// Bump when QuestionBankEntry changes shape or meaning so stale caches are re-indexed.
// Earlier indexes can omit whole questions previously embedded in a solution.
const CACHE_VERSION = 23;
/** Bump when what is found as knowledge by headings, or which documents are left to go through, changes. */
const KNOWLEDGE_RULE = 2;
const BASKET_VERSION = 1;
const TAG_TREE_VERSION = 1;
const MAX_BASKET_ITEMS = 300;
const INDEX_CONCURRENCY = 4;
const LARGE_PAPER_BYTES = 16 * 1024 * 1024;
/** Recently read papers, so a page of library cards from one paper parses it once. */
const ARCHIVE_CACHE = 6;
const ARCHIVE_ASSET_CACHE_BYTES = 4 * 1024 * 1024;
const ARCHIVE_CACHE_BYTES = 48 * 1024 * 1024;
const SEARCH_CACHE_SIZE = 4;
const SEARCH_CACHE_TAGS = 1_000;
const RECENT_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;

type CachedEntry = Omit<QuestionBankEntry, "path">;
interface IndexedDocument {
  relativePath: string;
  size: number;
  modifiedAt: number;
  fingerprint?: string;
  createdAt?: number | Promise<number>;
  failed: boolean;
  /** The teacher's note on the document, which the file tree and AI tools search too. */
  note?: string;
  questions: IndexedQuestion[];
  /** Its explanations, such as a 考点's definitions and method, for the library's 知识. */
  knowledge: IndexedKnowledge[];
  /** Its knowledge marked by ChalkLee AI or the teacher, or not yet and worth having ChalkLee AI go through. */
  knowledgeState?: KnowledgeState;
  surroundings?: ReturnType<typeof questionSurroundings>;
  repeatedQuestionIds?: boolean;
}
type IndexUpdate = { path: string; root: string; generation: number; cancelled: boolean; done: Array<() => void> };
interface IndexCache {
  version: number;
  /** Identifies the base snapshot so an old overlay is ignored after compaction. */
  cacheId?: string;
  /** Figure prints by figure id; null for a picture that cannot be compared by its look. */
  figures?: Record<string, string | null>;
  /** Height over width of pictures whose documents do not say, by sha256; null when the file could not be read. */
  aspects?: Record<string, number | null>;
}
/** Entries leave out the document's note, kept once per document. */
type CachedKnowledge = Omit<KnowledgeEntry, "path" | "documentNote">;
type KnowledgeState = "marked" | "open";
type CachedDocument = { relativePath: string; size: number; modifiedAt: number; fingerprint?: string; failed: boolean; note?: string; entries?: CachedEntry[]; pages?: string[]; searchData?: CachedSearchData; knowledge?: CachedKnowledge[]; knowledgeState?: KnowledgeState; knowledgeRule?: number };
type IndexOverlay = {
  version: number; baseId: string;
  removed: string[];
  figures: Record<string, string | null>; aspects: Record<string, number | null>;
};
type CacheState = {
  baseId: string | null;
  changes: Set<string>;
  figures: Map<string, string | null>;
  aspects: Map<string, number | null>;
  dirtyDocuments: Set<string>;
  dirtyFigures: Set<string>;
  dirtyAspects: Set<string>;
};
const emptyCacheState = (): CacheState => ({ baseId: null, changes: new Set(), figures: new Map(), aspects: new Map(),
  dirtyDocuments: new Set(), dirtyFigures: new Set(), dirtyAspects: new Set() });
const CACHE_OVERLAY_DOCUMENTS = 128;
const CACHE_OVERLAY_FIGURES = 2_000;

type JsonNode = { type?: string; attrs?: Record<string, any>; content?: JsonNode[] };

/**
 * Workspace-wide question index. Saved ChalkLee content only: unsaved editor
 * changes appear after the document is saved. Results are cached under
 * `.chalklee/question-bank/` and refreshed per file from watcher events.
 */
export class QuestionBankIndex {
  private root: string | null = null;
  private generation = 0;
  private opening: Promise<void> = Promise.resolve();
  private documents = new Map<string, IndexedDocument>();
  private readonly partitions = new DuplicatePartitions();
  private readonly candidates = new WeakSet<IndexedQuestion>();
  private dirtyPartitions = new Set<number>();
  private waitingFigurePartitions = new Set<number>();
  private questions: IndexedQuestion[] = [];
  private appendFrom?: number;
  private readonly questionStorage = new DocumentQuestionStorage();
  private knowledge: IndexedKnowledge[] = [];
  private overviewCache?: { calculatedAt: number; expiresAt: number; value: QuestionBankOverview };
  private searches = new Map<string, PreparedQuestionBankSearch>();
  private revision = 0;
  private tagRevision = 0;
  private status: QuestionBankIndexStatus = { state: "idle", indexedDocuments: 0, totalDocuments: 0, questionCount: 0, failedDocuments: 0 };
  private rebuildTimer: ReturnType<typeof setTimeout> | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private cacheState = emptyCacheState();
  private cacheWrite: Promise<unknown> = Promise.resolve();
  private basketWrite: Promise<unknown> = Promise.resolve();
  private tagTree: QuestionTagTree = EMPTY_QUESTION_TAG_TREE;
  private tagTreeLoad: Promise<unknown> = Promise.resolve();
  private tagTreeWrite: Promise<unknown> = Promise.resolve();
  /** Questions the teacher took out of the library; the documents keep them. */
  private removed: RemovedQuestionRecord[] = [];
  private removedMatch = removedQuestionMatcher([]);
  private removedLoad: Promise<unknown> = Promise.resolve();
  private removedWrite: Promise<unknown> = Promise.resolve();
  private removedRevision = 0;
  private readonly isRemoved = (question: IndexedQuestion) => this.removedMatch(question);
  private archives = new Map<string, { fingerprint: string; bytes: number; pending: boolean; archive: Promise<ChalkLeeArchiveReader> }>();
  private pendingUpdates = new Map<string, IndexUpdate>();
  private activeUpdates = new Map<string, IndexUpdate>();
  private verifiedArchives?: Pick<WorkspaceArchiveValidationCache, "has">;
  /** How figures look, read only for questions whose wording already matches another paper's. */
  private figurePrints = new Map<string, string | null>();
  private figureAspects = new Map<string, number | null>();
  private printing: Promise<void> | null = null;

  constructor(private readonly options: { largePaperReader?: PaperReader; changed?(change: QuestionBankChange): void; rebuildDelayMs?: number; persistDelayMs?: number } = {}) {}

  /** Start indexing a newly opened workspace; resolves once every document has been read. */
  open(root: string, workspace: WorkspaceDirectoryNode | WorkspacePaper[], validationCacheDirectory?: string): Promise<void> {
    const files = Array.isArray(workspace) ? workspace : workspacePapers(workspace);
    return this.opening = this.openWorkspace(root, files, validationCacheDirectory);
  }

  private async openWorkspace(root: string, files: WorkspacePaper[], validationCacheDirectory?: string): Promise<void> {
    const generation = ++this.generation;
    this.clearTimers();
    this.cancelUpdates();
    this.cacheState = emptyCacheState();
    this.root = root;
    this.documents.clear();
    this.partitions.clear();
    this.dirtyPartitions.clear();
    this.waitingFigurePartitions.clear();
    this.questions = [];
    this.appendFrom = undefined;
    this.questionStorage.clear();
    this.knowledge = [];
    this.overviewCache = undefined;
    this.searches.clear();
    this.archives.clear();
    this.verifiedArchives = undefined;
    this.figurePrints.clear();
    this.figureAspects.clear();
    this.tagTree = EMPTY_QUESTION_TAG_TREE;
    this.tagTreeLoad = this.loadTagTree(root).then(tagTree => this.updateTagTree(tagTree, generation));
    this.setRemovedRecords([]);
    this.removedLoad = readWorkspaceRemovedQuestions(root).then(records => { if (generation === this.generation) this.setRemovedRecords(records); });
    this.status = { state: "indexing", indexedDocuments: 0, totalDocuments: files.length, questionCount: 0, failedDocuments: 0 };
    const [{ documents: cache, figures, aspects, state }, , , verifiedArchives] = await Promise.all([
      this.readCache(root, files), this.tagTreeLoad, this.removedLoad,
      validationCacheDirectory ? openWorkspaceArchiveValidationCache(validationCacheDirectory, root) : undefined
    ]);
    if (generation !== this.generation) return;
    this.verifiedArchives = verifiedArchives;
    this.cacheState = state;
    this.figurePrints = figures;
    this.figureAspects = aspects;
    let cachedRows = 0;
    for (const document of cache.values()) cachedRows += document?.questions.length ?? 0;
    this.partitions.reserve(cachedRows);
    const pending: WorkspacePaper[] = [];
    for (const file of files) {
      const relativePath = this.relative(file.path);
      const cached = cache.get(relativePath);
      if (cached) {
        this.setIndexedDocument(file.path, cached, false);
      } else {
        pending.push(file);
        state.dirtyDocuments.add(relativePath);
      }
      cache.delete(relativePath);
    }
    for (const relativePath of cache.keys()) state.dirtyDocuments.add(relativePath);
    this.status = { state: pending.length ? "indexing" : "ready", indexedDocuments: files.length - pending.length, totalDocuments: files.length, questionCount: 0, failedDocuments: 0 };
    this.rebuild();
    if (!pending.length) { if (state.dirtyDocuments.size) this.schedulePersist(); return; }
    const scanReader = pending.length >= 128 ? this.options.largePaperReader?.forScan() : undefined;
    // Start the large-paper reader before the rest of the index fills up.
    // It serializes its own jobs, so keep one slot for it and leave the
    // other slots free for small papers, even with many large ones queued.
    const large = scanReader ? pending.filter(file => file.size >= LARGE_PAPER_BYTES) : [];
    const ordinary = large.length ? pending.filter(file => file.size < LARGE_PAPER_BYTES) : pending;
    const jobs = ordinary.values();
    const worker = async (papers: IterableIterator<WorkspacePaper>) => {
      for (const file of papers) {
        if (generation !== this.generation) return;
        await this.indexFile(root, file.path, generation, undefined, scanReader);
        if (generation !== this.generation) return;
        this.status = { ...this.status, indexedDocuments: this.status.indexedDocuments + 1 };
        this.scheduleRebuild();
      }
    };
    const readers = large.length ? [worker(large.values())] : [];
    const count = Math.min(INDEX_CONCURRENCY - readers.length, ordinary.length);
    for (let i = 0; i < count; i++) readers.push(worker(jobs));
    try { await Promise.all(readers); }
    finally { await scanReader?.close(); }
    if (generation !== this.generation) return;
    this.status = { ...this.status, state: "ready" };
    this.rebuild();
    if (pending.length) this.schedulePersist();
  }

  close() {
    this.generation++;
    this.clearTimers();
    this.cancelUpdates();
    this.cacheState = emptyCacheState();
    this.root = null;
    this.documents.clear();
    this.partitions.clear();
    this.dirtyPartitions.clear();
    this.waitingFigurePartitions.clear();
    this.questions = [];
    this.appendFrom = undefined;
    this.questionStorage.clear();
    this.knowledge = [];
    this.overviewCache = undefined;
    this.searches.clear();
    this.archives.clear();
    this.verifiedArchives = undefined;
    this.figurePrints.clear();
    this.figureAspects.clear();
    this.tagTree = EMPTY_QUESTION_TAG_TREE;
    this.setRemovedRecords([]);
    this.status = { state: "idle", indexedDocuments: 0, totalDocuments: 0, questionCount: 0, failedDocuments: 0 };
  }

  /** Re-read one ChalkLee after it was added, saved or changed on disk. */
  async update(filePath: string): Promise<void> {
    const root = this.root, generation = this.generation;
    if (!root || documentKind(filePath) !== "chalklee" || isInternalPath(root, filePath)) return;
    await this.opening;
    if (generation !== this.generation) return;
    return new Promise<void>(resolve => {
      let job = this.pendingUpdates.get(filePath);
      if (!job) {
        job = { path: filePath, root, generation, cancelled: false, done: [] };
        this.pendingUpdates.set(filePath, job);
      }
      job.done.push(resolve);
      this.pumpUpdates();
    });
  }

  private pumpUpdates() {
    if (this.activeUpdates.size >= INDEX_CONCURRENCY) return;
    for (const [filePath, job] of this.pendingUpdates) {
      if (this.activeUpdates.size >= INDEX_CONCURRENCY) break;
      // Changes to a file are processed in order; one later read is enough
      // for all events that arrived while the current read was in flight.
      if (this.activeUpdates.has(filePath)) continue;
      this.pendingUpdates.delete(filePath);
      this.activeUpdates.set(filePath, job);
      const current = () => !job.cancelled && job.generation === this.generation;
      const known = this.documents.has(filePath);
      void this.indexFile(job.root, filePath, job.generation, current).then(changed => {
        if (!changed || !current()) return;
        const delta = Number(this.documents.has(filePath)) - Number(known);
        if (delta) this.status = { ...this.status, totalDocuments: this.status.totalDocuments + delta, indexedDocuments: this.status.indexedDocuments + delta };
        this.scheduleRebuild();
        this.schedulePersist();
      }).finally(() => {
        this.activeUpdates.delete(filePath);
        job.done.forEach(done => done());
        this.pumpUpdates();
      });
    }
  }

  private cancelUpdates(contains: (file: string) => boolean = () => true) {
    for (const [file, job] of this.pendingUpdates) if (contains(file)) {
      this.pendingUpdates.delete(file);
      job.cancelled = true;
      job.done.forEach(done => done());
    }
    for (const [file, job] of this.activeUpdates) if (contains(file)) job.cancelled = true;
  }

  /** Forget a removed file, or every file below a removed directory. */
  async remove(entryPath: string) {
    if (!this.root) return;
    const generation = this.generation;
    await this.opening;
    if (generation !== this.generation) return;
    const contains = (file: string) => file === entryPath || file.startsWith(`${entryPath}${path.sep}`);
    this.cancelUpdates(contains);
    let removed = 0;
    for (const filePath of [...this.documents.keys()]) {
      if (contains(filePath)) { this.setIndexedDocument(filePath, undefined); removed++; }
    }
    if (!removed) return;
    this.overviewCache = undefined;
    this.status = { ...this.status, totalDocuments: Math.max(0, this.status.totalDocuments - removed), indexedDocuments: Math.max(0, this.status.indexedDocuments - removed) };
    this.scheduleRebuild();
    this.schedulePersist();
  }

  search(input: QuestionBankSearchRequest | unknown): QuestionBankSearchResponse {
    const { limit, ...request } = normalizeQuestionBankRequest(input);
    const tagCount = request.tagUnits?.reduce((count, unit) => count + unit.length, 0) ?? 0;
    const key = tagCount <= SEARCH_CACHE_TAGS ? JSON.stringify(request) : null;
    let prepared = key === null ? undefined : this.searches.get(key);
    if (prepared && key !== null) {
      this.searches.delete(key);
      this.searches.set(key, prepared);
    } else {
      prepared = prepareQuestionBankSearch(this.questions, request, {
        tagTree: this.tagTree,
        removed: this.isRemoved,
        documentModifiedAt: filePath => this.documents.get(filePath)?.modifiedAt ?? 0
      });
      if (key !== null) {
        if (this.searches.size >= SEARCH_CACHE_SIZE) {
          const oldest = this.searches.keys().next();
          if (!oldest.done) this.searches.delete(oldest.value);
        }
        this.searches.set(key, prepared);
      }
    }
    return { revision: this.revision, searchVersion: this.searchVersion, ...prepared.page(limit), status: this.status };
  }

  private get searchVersion() {
    return `${this.generation}:${this.revision}:${this.tagRevision}:${this.removedRevision}`;
  }

  searchIfChanged(input: unknown, knownVersion: string): QuestionBankSearchResponse | null {
    return this.status.state === "ready" && knownVersion === this.searchVersion ? null : this.search(input);
  }

  /** Knowledge in the workspace: explanations under headings and in boxes, one card per explanation. */
  searchKnowledge(input: unknown): KnowledgeSearchResponse {
    const request = normalizeKnowledgeRequest(input);
    const pending = this.knowledgeToOrganize({ folders: request.folders, document: request.document }).documents.length;
    return {
      revision: this.revision,
      ...searchKnowledge(this.knowledge, request, {
        tagTree: this.tagTree,
        documentModifiedAt: filePath => this.documents.get(filePath)?.modifiedAt ?? 0
      }),
      pending,
      status: this.status
    };
  }

  /**
   * The documents ChalkLee AI may go through for their knowledge: not yet marked and likely to hold some, in these
   * folders (with their subfolders) or anywhere, or only the one `document` names. Test papers are left out, so going through a folder costs nothing for them.
   */
  knowledgeToOrganize(input: unknown): { documents: Array<{ path: string; relativePath: string }>; marked: number } {
    const value = (input && typeof input === "object" ? input : {}) as { folders?: unknown; document?: unknown };
    const folders = Array.isArray(value.folders) ? value.folders.map(normalizeQuestionFolder).filter((folder): folder is string => Boolean(folder)) : [];
    const only = typeof value.document === "string" && value.document ? value.document : null;
    const inScope = (relativePath: string) => (!only || relativePath === only) && (!folders.length || folders.some(folder => relativePath.startsWith(`${folder}/`)));
    const documents: Array<{ path: string; relativePath: string }> = [];
    let marked = 0;
    for (const [filePath, document] of this.documents) {
      if (document.failed || !inScope(document.relativePath)) continue;
      if (document.knowledgeState === "marked") marked++;
      else if (document.knowledgeState === "open") documents.push({ path: filePath, relativePath: document.relativePath });
    }
    documents.sort((left, right) => left.relativePath.localeCompare(right.relativePath, "zh-CN", { numeric: true }));
    return { documents, marked };
  }

  /** The same explanation wherever the library holds it, this one first, as its card shows them as one. */
  knowledgeCopies(filePath: string, knowledgeId: string): Array<{ path: string; relativePath: string; knowledgeId: string }> {
    const entry = this.knowledge.find(item => item.path === filePath && item.knowledgeId === knowledgeId);
    if (!entry) return [];
    return [entry, ...this.knowledge.filter(item => item.core === entry.core && item !== entry)]
      .map(item => ({ path: item.path, relativePath: item.relativePath, knowledgeId: item.knowledgeId }));
  }

  /** One piece of knowledge as saved now, with its pictures, for its card or for putting it in a document. */
  async knowledgeSnapshot(filePath: string, knowledgeId: string): Promise<KnowledgeSnapshot> {
    const root = this.requireRoot();
    if (documentKind(filePath) !== "chalklee") throw new Error("只能从 ChalkLee 中读取知识。");
    const archive = await this.readArchive(root, filePath);
    const relativePath = this.relative(filePath);
    const found = knowledgeBlocks(archive.document, relativePath, knowledgeId);
    if (!found) throw new Error("这段知识已不存在，可能已被修改或删除，请重新搜索。");
    const nodes = structuredClone(found.blocks) as KnowledgeSnapshot["nodes"];
    const assetIds = new Set<string>();
    for (const node of nodes) collectAssetIds(node as JsonNode, assetIds);
    const assets: KnowledgeSnapshot["assets"] = [];
    for (const asset of archive.manifest.assets) {
      if (!assetIds.has(asset.id)) continue;
      const data = await archive.readAsset(asset.id);
      assets.push({ id: asset.id, path: asset.path, mediaType: asset.mediaType, sha256: asset.sha256, data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer });
    }
    const { provenance: _provenance, ...shell } = archive.document;
    return {
      location: { path: filePath, relativePath, documentTitle: documentTitle(filePath), knowledgeId },
      title: found.title,
      contentHash: createHash("sha256").update(JSON.stringify(nodes)).digest("hex").slice(0, 16),
      nodes,
      assets,
      document: { ...shell, content: { ...shell.content, content: nodes } } as ChalkLeeDocument,
      paper: { hasMath: chalkLeeContentHasMath(archive.document.content) },
      tags: found.tags
    };
  }

  /** Workspace totals; a ChalkLee counts as recent when its file was created within the last week. */
  async overview(now = Date.now()): Promise<QuestionBankOverview> {
    if (!this.root) return { documents: 0, questions: 0, tags: 0, recentDocuments: 0, recentQuestions: 0 };
    const cached = this.overviewCache;
    if (cached && now >= cached.calculatedAt && now < cached.expiresAt) return { ...cached.value };

    const documents = this.documents.size, questions = this.questions;
    const recent = new Set<string>(), pending: Promise<void>[] = [];
    const threshold = now - RECENT_PERIOD_MS;
    let expiresAt = Infinity;
    const countRecent = (filePath: string, createdAt: number) => {
      if (createdAt > threshold) {
        recent.add(filePath);
        expiresAt = Math.min(expiresAt, createdAt + RECENT_PERIOD_MS);
      }
    };
    for (const [filePath, document] of this.documents) {
      const createdAt = document.createdAt;
      if (typeof createdAt === "number") {
        countRecent(filePath, createdAt);
      } else {
        // A caller may supply a tree without creation times. Share that lookup and retry transient failures.
        const lookup = createdAt ?? (document.createdAt = stat(filePath).then(info => document.createdAt = info.birthtimeMs, () => {
          document.createdAt = undefined;
          return 0;
        }));
        pending.push(lookup.then(value => countRecent(filePath, value)));
      }
    }
    if (pending.length) {
      // This overview needs its current snapshot even if the scan advances.
      this.appendFrom = undefined;
      await Promise.all(pending);
    }
    const value = { documents, recentDocuments: recent.size, ...summarizeQuestionBank(questions, recent, this.isRemoved) };
    // Waiting for disk may overlap a workspace switch or an index change.
    if (!pending.length) this.overviewCache = { calculatedAt: now, expiresAt, value };
    return { ...value };
  }

  /**
   * The saved question with its referenced images, read fresh from disk for preview or insertion. `part` reads
   * subquestion `questionId` by itself with its group's material, as the basket holds one.
   */
  async snapshot(filePath: string, questionId: string, includeSolutionAssets = true, part = false): Promise<QuestionSnapshot> {
    const root = this.requireRoot();
    if (documentKind(filePath) !== "chalklee") throw new Error("只能从 ChalkLee 中读取题目。");
    const archive = await this.readArchive(root, filePath);
    const number = part ? this.partNumber(filePath, archive.document, questionId) : this.findEntry(filePath, questionId)?.number ?? "";
    return snapshotFromArchive(archive, { path: filePath, relativePath: this.relative(filePath), documentTitle: documentTitle(filePath), questionId, number }, includeSolutionAssets, part);
  }

  /** The question's first figure, stem first, for compact basket rows; null when it has none. */
  async thumbnail(filePath: string, questionId: string): Promise<QuestionThumbnail | null> {
    const root = this.requireRoot();
    if (documentKind(filePath) !== "chalklee") return null;
    const archive = await this.readArchive(root, filePath);
    const node = findQuestionNode(archive.document.content.content as JsonNode[], questionId);
    if (!node) return null;
    const image = firstImage(node);
    if (!image) return null;
    if (image.redraw) return { mediaType: "image/svg+xml", data: new TextEncoder().encode(chalkLeeGraphicSvgFile(image.redraw.svg)).buffer };
    const { assetId } = image;
    const asset = archive.manifest.assets.find(candidate => candidate.id === assetId);
    if (!asset) return null;
    const data = await archive.readAsset(assetId);
    return { mediaType: asset.mediaType, data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer };
  }

  /** The saved copies the library shows as one question with this one, this one first; empty when it is not indexed. */
  copies(filePath: string, questionId: string): QuestionBankEntry[] {
    this.requireRoot();
    // Group by what is saved now, not by the last debounced rebuild.
    if (this.rebuildTimer) this.rebuild();
    return this.savedCopies(filePath, questionId).map(publicQuestionBankEntry);
  }

  /** The saved copies of several questions at once, for a library edit that changes many of them in one call. */
  copiesMany(targets: ReadonlyArray<{ filePath: string; questionId: string }>): QuestionBankEntry[][] {
    this.requireRoot();
    if (this.rebuildTimer) this.rebuild();
    return targets.map(target => this.savedCopies(String(target.filePath ?? ""), String(target.questionId ?? "")).map(publicQuestionBankEntry));
  }

  /**
   * The questions that leave the library with these files or folders: in no document outside them and not taken out of
   * the library, one copy of each, in the order of the documents' paths. What 收录题目 holds was kept already and stays
   * out, and nothing is offered when the collection itself would go. `fresh`, after the documents were saved, waits
   * for the whole index and re-reads them first; otherwise an index still being built answers `ready: false`.
   */
  async orphans(entries: string[], fresh = false): Promise<QuestionBankOrphans> {
    const root = this.requireRoot(), generation = this.generation;
    const inside = (file: string) => entries.some(entry => file === entry || file.startsWith(`${entry}${path.sep}`));
    const collection = joinWorkspacePath(root, QUESTION_COLLECTION_FOLDER);
    if (inside(collection) || inside(path.join(collection, `${questionCollectionDocumentName()}.chalklee`))) return { ready: true, total: 0, questions: [] };
    if (fresh) {
      await this.opening;
      await this.removedLoad;
      if (generation !== this.generation) throw new Error("工作区已切换。");
      await Promise.all([...this.documents.keys()].filter(inside).map(file => this.update(file)));
      if (generation !== this.generation) throw new Error("工作区已切换。");
    } else if (this.status.state !== "ready") return { ready: false, total: 0, questions: [] };
    if (this.rebuildTimer) this.rebuild();
    const documents = [...this.documents.entries()].filter(([file, document]) => inside(file) && !isQuestionCollectionPath(document.relativePath))
      .sort(([, left], [, right]) => left.relativePath.localeCompare(right.relativePath, "zh-Hans-CN", { numeric: true }));
    const seen = new Set<string>();
    const taken = new Set<string>();
    const questions: QuestionBankOrphans["questions"] = [];
    for (const [, document] of documents) for (const question of document.questions) {
      if (this.removedMatch(question)) continue;
      seen.add(question.duplicateGroup);
      if (taken.has(question.duplicateGroup)) continue;
      if (this.savedCopies(question.path, question.questionId, question).some(copy => !inside(copy.path))) continue;
      taken.add(question.duplicateGroup);
      questions.push({ path: question.path, questionId: question.questionId, tags: [...question.tags], years: [...question.years], grades: [...question.grades] });
    }
    return { ready: true, total: seen.size, questions };
  }

  /** A saved question or group as the library lists it; for a subquestion, the part the basket takes of its group. */
  async entry(filePath: string, questionId: string): Promise<QuestionBankEntry | null> {
    this.requireRoot();
    await this.update(filePath);
    const question = this.findEntry(filePath, questionId);
    return question ? publicQuestionBankEntry(question) : this.partEntry(filePath, questionId);
  }

  /** How the paper names a subquestion with its group, as 1(2). */
  private partNumber(filePath: string, document: ChalkLeeDocument, subId: string) {
    const found = findSubquestion(document.content.content as never, subId);
    if (!found) return "";
    const group = typeof found.group.attrs?.id === "string" ? this.findEntry(filePath, found.group.attrs.id) : undefined;
    return subquestionNumber(found.group, subId, group?.number ?? "");
  }

  /**
   * Subquestion `subId` of a saved paper as the basket lists it taken by itself: its group's material with only it,
   * read from the file, since the library indexes whole questions and groups. Null when the paper has no such
   * subquestion that stands alone, or cannot be read.
   */
  private async partEntry(filePath: string, subId: string): Promise<QuestionBankEntry | null> {
    const root = this.requireRoot();
    if (documentKind(filePath) !== "chalklee") return null;
    let archive: ChalkLeeArchiveReader;
    try { archive = await this.readArchive(root, filePath); } catch { return null; }
    const relativePath = this.relative(filePath);
    const taken = standaloneSubquestion(archive.document, relativePath, subId);
    if (!taken) return null;
    const alone = { ...archive.document, content: { ...archive.document.content, content: [taken.node] } } as ChalkLeeDocument;
    const assetHashes = new Map(archive.manifest.assets.map(asset => [asset.id, asset.sha256]));
    const [entry] = extractQuestionBankEntries(alone, { path: filePath, relativePath, documentTitle: documentTitle(filePath), assetHashes });
    if (!entry) return null;
    const group = this.findEntry(filePath, taken.groupId);
    return { ...entry, questionId: subId, partOf: taken.groupId, number: this.partNumber(filePath, archive.document, subId), order: group?.order ?? entry.order };
  }

  async readBasket(): Promise<QuestionBasketItem[]> {
    const root = this.requireRoot();
    await this.basketWrite;
    let references: QuestionBasketReference[] = [];
    try {
      const file = path.join(await workspaceStorageDirectory(root, ["question-bank"], false), "basket.json");
      const parsed = JSON.parse(await readFile(file, "utf8"));
      if (parsed?.version === BASKET_VERSION && Array.isArray(parsed.items)) references = sanitizeBasket(parsed.items);
    } catch { /* No basket yet, or an unreadable one: start empty. */ }
    return await this.resolveBasketItems(references);
  }

  async writeBasket(items: unknown): Promise<QuestionBasketItem[]> {
    const root = this.requireRoot();
    const references = sanitizeBasket(items);
    const resolved = await this.resolveBasketItems(references);
    const write = this.basketWrite.then(async () => {
      const directory = await workspaceStorageDirectory(root, ["question-bank"], true);
      // Knowledge is kept without a question id, which a version knowing only questions passes over;
      // added from a paper, it keeps the content found for it, so a later edit shows as changed.
      const saved = references.map(({ questionId, ...rest }, index) => rest.knowledgeId
        ? { ...rest, contentHash: rest.contentHash || (resolved[index].knowledge ? resolved[index].contentHash : "") }
        : { ...rest, questionId });
      await writeAtomic(path.join(directory, "basket.json"), JSON.stringify({ version: BASKET_VERSION, items: saved }));
    });
    this.basketWrite = write.catch(() => undefined);
    await write;
    return resolved;
  }

  /** Documents with questions carrying any of these tags, as last indexed, and how many such questions each has. */
  /** Saved ChalkLee documents with a note, for finding a document by what the teacher wrote about it. */
  documentNotes(): Array<{ path: string; note: string }> {
    return [...this.documents].flatMap(([filePath, document]) => document.note ? [{ path: filePath, note: document.note }] : []);
  }

  documentsWithTags(tags: readonly string[]): Array<{ path: string; questions: number }> {
    const wanted = new Set(tags);
    return [...this.documents].flatMap(([filePath, document]) => {
      const questions = document.questions.filter(question => question.tags.some(tag => wanted.has(tag))).length;
      return questions ? [{ path: filePath, questions }] : [];
    });
  }

  /** Only saved questions still in the library are eligible for retroactive tagging. */
  taggingPapers() {
    this.requireRoot();
    if (this.status.state !== "ready") throw new Error("题库还在整理中，请稍后再试。");
    return [...this.documents].flatMap(([file, document]) => {
      const ids = document.questions.filter(item => !this.isRemoved(item)).map(item => item.questionId);
      return ids.length ? [{ file, ids }] : [];
    });
  }

  /** The teacher's tag groups for this workspace; empty until any is made. */
  async readTagTree(): Promise<QuestionTagTree> {
    this.requireRoot();
    await this.tagTreeLoad;
    await this.tagTreeWrite;
    return this.tagTree;
  }

  async writeTagTree(input: unknown): Promise<QuestionTagTree> {
    const root = this.requireRoot();
    const generation = this.generation;
    const tagTree = normalizeQuestionTagTree(input);
    // After the initial load, so a slow read cannot replace what was just written.
    const write = Promise.all([this.tagTreeLoad, this.tagTreeWrite]).then(async () => {
      await writeWorkspaceTagTree(root, tagTree);
      this.updateTagTree(tagTree, generation);
    });
    this.tagTreeWrite = write.catch(() => undefined);
    await write;
    return tagTree;
  }

  private loadTagTree(root: string): Promise<QuestionTagTree> { return readWorkspaceTagTree(root); }

  /** Every saved copy of the questions out of the library, and those taken out before they were saved. */
  async readRemoved(): Promise<QuestionBankRemovals> {
    await this.removedLoad;
    return { questions: 0, removed: this.removedCopies() };
  }

  /**
   * Takes questions out of the library (`removed` true) or puts them back, each with every copy the library shows
   * as the same question. Only the library's record changes; the documents stay as they are.
   */
  async setRemoved(input: unknown, removed: unknown): Promise<QuestionBankRemovals> {
    const root = this.requireRoot(), generation = this.generation;
    await this.removedLoad;
    if (generation !== this.generation) throw new Error("工作区已切换。");
    const targets = (Array.isArray(input) ? input : []).slice(0, 2000).flatMap(item => {
      const { path: filePath, questionId } = (item ?? {}) as Record<string, unknown>;
      if (typeof filePath !== "string" || typeof questionId !== "string" || !questionId || questionId.length > 200) return [];
      const relativePath = this.relative(filePath);
      return relativePath && !relativePath.startsWith("../") && !path.isAbsolute(relativePath) ? [{ filePath, questionId, relativePath }] : [];
    });
    // A paper saved just now is read first, so each question is taken out with every copy the library knows of it.
    if (this.status.state === "ready") {
      await Promise.all([...new Set(targets.map(target => target.filePath))].map(filePath => this.update(filePath)));
      if (generation !== this.generation) throw new Error("工作区已切换。");
      if (this.rebuildTimer) this.rebuild();
    }
    const copies: RemovedQuestionCopy[] = [];
    const questions = new Set<string>();
    for (const target of targets) {
      const own = this.findEntry(target.filePath, target.questionId);
      const group = this.savedCopies(target.filePath, target.questionId, own);
      const found = [...(own ? [own] : []), ...group.filter(copy => copy.key !== own?.key)];
      questions.add(group[0]?.duplicateGroup ?? `${target.relativePath}\u0000${target.questionId}`);
      if (!found.length) copies.push({ relativePath: target.relativePath, questionId: target.questionId });
      for (const copy of found) copies.push({ relativePath: copy.relativePath, questionId: copy.questionId, contentHash: copy.contentHash });
    }
    const next = removed === true ? addRemovedQuestions(this.removed, copies) : restoreRemovedQuestions(this.removed, copies);
    if (next !== this.removed) {
      this.setRemovedRecords(next);
      this.revision++;
      this.options.changed?.({ revision: this.revision, status: this.status });
      await this.saveRemoved(root, next);
    }
    return { questions: questions.size, removed: this.removedCopies() };
  }

  private setRemovedRecords(records: RemovedQuestionRecord[]) {
    this.removed = records;
    this.removedMatch = removedQuestionMatcher(records);
    this.searches.clear();
    this.overviewCache = undefined;
    this.removedRevision++;
  }

  private saveRemoved(root: string, records: readonly RemovedQuestionRecord[]) {
    const write = this.removedWrite.then(async () => {
      const directory = await workspaceStorageDirectory(root, ["question-bank"], true);
      await writeAtomic(path.join(directory, "removed.json"), JSON.stringify({ version: REMOVED_QUESTIONS_VERSION, items: records }));
    });
    this.removedWrite = write.catch(() => undefined);
    return write;
  }

  private removedCopies(): Array<{ path: string; questionId: string }> {
    if (!this.removed.length || !this.root) return [];
    const result = new Map<string, { path: string; questionId: string }>();
    const add = (filePath: string, questionId: string) => result.set(`${filePath}\u0000${questionId}`, { path: filePath, questionId });
    const groups = new Set<string>();
    for (const question of this.questions) {
      if (!this.removedMatch(question) || groups.has(question.duplicateGroup)) continue;
      groups.add(question.duplicateGroup);
      for (const copy of this.savedCopies(question.path, question.questionId, question)) add(copy.path, copy.questionId);
    }
    // A question just saved, or not yet saved at all, is known by its own record until the index catches up.
    for (const document of this.documents.values()) for (const question of document.questions) {
      if (this.removedMatch(question)) add(question.path, question.questionId);
    }
    for (const record of this.removed) add(joinWorkspacePath(this.root, record.relativePath), record.questionId);
    return [...result.values()];
  }

  private updateTagTree(tagTree: QuestionTagTree, generation: number) {
    if (generation !== this.generation) return;
    this.tagTree = tagTree;
    this.searches.clear();
    this.tagRevision++;
  }

  private async resolveBasketItems(references: QuestionBasketReference[]): Promise<QuestionBasketItem[]> {
    // For renamed papers, look through the library once for just the IDs and
    // saved contents the basket needs. Keep the first match in document order.
    let moved: Map<string, Map<string, IndexedQuestion | null>> | undefined;
    const findMoved = (reference: QuestionBasketReference) => {
      if (!moved) {
        moved = new Map();
        for (const item of references) {
          if (item.knowledgeId || item.draft || item.groupId) continue;
          let hashes = moved.get(item.questionId);
          if (!hashes) moved.set(item.questionId, hashes = new Map());
          hashes.set(item.contentHash, null);
        }
        for (const document of this.documents.values()) for (const question of document.questions) {
          const hashes = moved.get(question.questionId);
          if (hashes?.get(question.contentHash) === null) hashes.set(question.contentHash, question);
        }
      }
      return moved.get(reference.questionId)?.get(reference.contentHash);
    };
    return Promise.all(references.map(reference => reference.groupId && !reference.knowledgeId && !reference.draft
      ? this.resolveBasketPart(reference)
      : this.resolveBasketItem(reference, findMoved)));
  }

  /** A subquestion taken by itself, read from its paper; a paper renamed or moved is followed by its group's id. */
  private async resolveBasketPart(reference: QuestionBasketReference): Promise<QuestionBasketItem> {
    const filePath = joinWorkspacePath(this.root ?? "", reference.relativePath);
    let entry = await this.partEntry(filePath, reference.questionId);
    if (!entry) {
      for (const [other, document] of this.documents) {
        if (other === filePath || !document.questions.some(question => question.questionId === reference.groupId)) continue;
        const moved = await this.partEntry(other, reference.questionId);
        if (moved?.contentHash === reference.contentHash) { entry = moved; break; }
      }
    }
    if (!entry) return { ...reference, status: this.status.state === "ready" ? "missing" : "pending", entry: null };
    return {
      ...reference,
      relativePath: entry.relativePath,
      groupId: entry.partOf ?? reference.groupId,
      status: entry.contentHash === reference.contentHash ? "ready" : "changed",
      entry
    };
  }

  private resolveBasketItem(reference: QuestionBasketReference,
    findMoved: (reference: QuestionBasketReference) => IndexedQuestion | null | undefined): QuestionBasketItem {
    if (reference.knowledgeId) {
      const knowledgeId = reference.knowledgeId;
      const exact = this.documents.get(joinWorkspacePath(this.root ?? "", reference.relativePath))?.knowledge.find(entry => entry.knowledgeId === knowledgeId);
      // A document renamed or moved keeps its blocks' ids: follow the same content.
      const moved = exact ? undefined : this.knowledge.find(entry => entry.knowledgeId === knowledgeId && entry.contentHash === reference.contentHash);
      const found = exact ?? moved;
      if (!found) return { ...reference, status: this.status.state === "ready" ? "missing" : "pending", entry: null, knowledge: null };
      return {
        ...reference,
        relativePath: found.relativePath,
        // Added from a paper before the library had read it: as it is now.
        contentHash: reference.contentHash || found.contentHash,
        status: !reference.contentHash || found.contentHash === reference.contentHash ? "ready" : "changed",
        entry: null,
        knowledge: publicKnowledgeEntry(found)
      };
    }
    if (reference.draft) {
      const entry = extractDraftQuestionEntry(reference.draft, reference.relativePath, reference.questionId);
      return { ...reference, contentHash: entry.contentHash, status: "ready", entry };
    }
    // Per-document lookup sees a just re-indexed file before the debounced rebuild.
    const exact = this.findEntry(joinWorkspacePath(this.root ?? "", reference.relativePath), reference.questionId);
    // Renamed or moved documents keep their question IDs: follow the same content.
    const question = exact ?? findMoved(reference);
    if (!question) return { ...reference, status: this.status.state === "ready" ? "missing" : "pending", entry: null };
    return {
      ...reference,
      relativePath: question.relativePath,
      status: question.contentHash === reference.contentHash ? "ready" : "changed",
      entry: publicQuestionBankEntry(question)
    };
  }

  /** Verify the path and file fingerprint before reusing a parsed paper. Callers copy what they return. */
  private async readArchive(root: string, filePath: string) {
    const verifiedArchives = this.verifiedArchives;
    const { canonicalFile, fileStats } = await inspectWorkspaceDocument(root, filePath);
    const { size } = fileStats;
    const fingerprint = documentFingerprint(fileStats);
    const cached = this.archives.get(canonicalFile);
    if (cached?.fingerprint === fingerprint) {
      this.archives.delete(canonicalFile);
      this.archives.set(canonicalFile, cached);
      return cached.archive;
    }
    const archive = readFile(canonicalFile).then(async (bytes): Promise<ChalkLeeArchiveReader> => {
      // The scan verified the entire archive. Compare the bytes we actually read,
      // including when a file was replaced between stat and readFile.
      const reader = cachePreviewAssets(await openChalkLeeArchiveForReading(bytes));
      if (!verifiedArchives?.has(createHash("sha256").update(bytes).digest("hex"))) {
        // A new or changed archive must still pass every asset check before
        // previewing. Discard inflated bytes as we go instead of keeping an
        // entire paper's pictures in the preview cache.
        for (const asset of reader.manifest.assets) await reader.readAsset(asset.id);
      }
      return reader;
    });
    const entry = { fingerprint, archive, bytes: size + ARCHIVE_ASSET_CACHE_BYTES, pending: true };
    this.archives.set(canonicalFile, entry);
    this.trimArchives();
    void archive.then(() => {
      entry.pending = false;
      if (this.archives.get(canonicalFile) === entry) this.trimArchives();
    }, () => { if (this.archives.get(canonicalFile) === entry) this.archives.delete(canonicalFile); });
    return archive;
  }

  private trimArchives() {
    let retained = [...this.archives.values()].reduce((total, entry) => total + entry.bytes, 0);
    for (const [key, entry] of this.archives) {
      if (this.archives.size <= ARCHIVE_CACHE && retained <= ARCHIVE_CACHE_BYTES) break;
      // While a large paper is being verified, concurrent requests share the
      // same read. Once settled it can be dropped even if no other entry fits.
      if (entry.pending) continue;
      this.archives.delete(key);
      retained -= entry.bytes;
    }
  }

  private async indexFile(root: string, filePath: string, generation: number, current = () => generation === this.generation, scanReader?: PaperReader): Promise<boolean> {
    const relativePath = this.relative(filePath);
    let createdAt: number | undefined;
    try {
      const { canonicalFile, fileStats } = await inspectWorkspaceDocument(root, filePath);
      if (!current()) return false;
      // Basket reads recheck the same file identity and change time after a
      // restart. Keep device/inode numbers out of the portable workspace.
      const fingerprint = createHash("sha256")
        .update(documentFingerprint(fileStats)).digest("hex");
      if (this.documents.get(filePath)?.fingerprint === fingerprint) return false;
      createdAt = fileStats.birthtimeMs;
      const location = { path: filePath, relativePath, documentTitle: documentTitle(filePath) };
      const reader = fileStats.size >= LARGE_PAPER_BYTES ? this.options.largePaperReader : scanReader;
      const data: PaperData | undefined = reader ? await reader.read(root, location, this.figureAspects, current)
        : await paperIndexData({ bytes: await readFile(canonicalFile), location }, this.figureAspects, current);
      if (!data || !current()) return false;
      const { entries, knowledge, knowledgeState, note } = data;
      const questions = data.packed
        ? this.questionStorage.restore(data.packed.pages, { path: filePath, relativePath, documentNote: note }, data.packed.searchData)
        : this.questionStorage.index(entries);
      for (const [hash, aspect] of data.added) {
        this.figureAspects.set(hash, aspect);
        this.cacheState.dirtyAspects.add(hash);
      }
      this.setIndexedDocument(filePath, { relativePath, size: fileStats.size, modifiedAt: fileStats.mtimeMs, fingerprint, createdAt, failed: false,
        ...(note ? { note } : {}), questions, knowledge: knowledge.map(indexKnowledgeEntry), ...(knowledgeState ? { knowledgeState } : {}) });
    } catch (error) {
      if (!current()) return false;
      if ((error as NodeJS.ErrnoException).code === "ENOENT" && !this.documents.has(filePath)) return false;
      if ((error as NodeJS.ErrnoException).code === "ENOENT") this.setIndexedDocument(filePath, undefined);
      else this.setIndexedDocument(filePath, { relativePath, size: -1, modifiedAt: -1, createdAt, failed: true, questions: [], knowledge: [] });
    }
    this.overviewCache = undefined;
    return true;
  }

  /** Where questions with these IDs are saved, for cards that kept a question and look for it again. */
  locate(questionIds: readonly string[]): Array<{ path: string; relativePath: string; documentTitle: string; questionId: string }> {
    const wanted = new Set(questionIds);
    if (!wanted.size) return [];
    const found: Array<{ path: string; relativePath: string; documentTitle: string; questionId: string }> = [];
    for (const document of this.documents.values()) {
      for (const question of document.questions) {
        if (!wanted.has(question.questionId)) continue;
        wanted.delete(question.questionId);
        found.push({ path: question.path, relativePath: question.relativePath, documentTitle: question.documentTitle, questionId: question.questionId });
      }
      if (!wanted.size) break;
    }
    return found;
  }

  private savedCopies(filePath: string, questionId: string, known?: IndexedQuestion) {
    const document = this.documents.get(filePath);
    if (document && !document.repeatedQuestionIds && !this.rebuildTimer && this.status.state === "ready") {
      const own = known ?? this.findEntry(filePath, questionId);
      if (own && this.partitions.get(questionDuplicateBucket(own)) === own) return [own];
    }
    return questionCopies(this.questions, filePath, questionId);
  }

  private findEntry(filePath: string, questionId: string) {
    const document = this.documents.get(filePath);
    return document?.questions.find(question => question.questionId === questionId);
  }

  private setIndexedDocument(filePath: string, document: IndexedDocument | undefined, dirty = true) {
    const before = this.documents.get(filePath);
    if (before) this.appendFrom = undefined;
    if (dirty) this.cacheState.dirtyDocuments.add(document?.relativePath ?? before?.relativePath ?? this.relative(filePath));
    for (const question of before?.questions ?? []) {
      const key = questionDuplicateBucket(question);
      if (this.partitions.remove(question)) this.dirtyPartitions.add(key);
      else this.dirtyPartitions.delete(key);
    }
    if (!document) { this.documents.delete(filePath); return; }
    document.repeatedQuestionIds = new Set(document.questions.map(question => question.questionId)).size !== document.questions.length;
    this.documents.set(filePath, document);
    for (const question of document.questions) {
      const changed = this.partitions.add(question);
      if (changed !== undefined) this.dirtyPartitions.add(changed);
    }
  }

  private rebuild() {
    if (this.rebuildTimer) { clearTimeout(this.rebuildTimer); this.rebuildTimer = null; }
    // During an initial scan, a new document goes at the end of the map.
    // Avoid copying all previously published rows at every progress tick.
    // A replacement, deletion or pending async overview requires a new list.
    const documents = [...this.documents.values()];
    let questions: IndexedQuestion[];
    if (this.appendFrom !== undefined) {
      questions = this.questions;
      invalidateQuestionGroups(questions);
      for (let i = this.appendFrom; i < documents.length; i++) {
        for (const question of documents[i].questions) questions.push(question);
      }
    } else {
      questions = new Array<IndexedQuestion>(documents.reduce((size, doc) => size + doc.questions.length, 0));
      let position = 0;
      for (const document of documents) for (const question of document.questions) questions[position++] = question;
    }
    this.appendFrom = this.status.state === "indexing" ? documents.length : undefined;
    // Figures that differ in bytes are compared by look once read; until then the questions stay apart.
    const unread = new Set<string>();
    const figureKeys = new Map<string, string[]>();
    for (const key of this.dirtyPartitions) {
      const partition = this.partitions.get(key);
      if (!partition) continue;
      if (!(partition instanceof Set)) {
        this.candidates.delete(partition);
        partition.duplicateGroup = partition.key;
        continue;
      }
      const consider = (figure: string) => {
        if (!this.figurePrints.has(figure) && figure.startsWith("sha256:")) {
          unread.add(figure);
          this.waitingFigurePartitions.add(key);
        }
      };
      // A hash collision is only a candidate. Compare exact partitions before applying
      // the size limits and figure matching rules within each genuine partition.
      const exact = new Map<string, IndexedQuestion[]>();
      for (const question of partition) {
        this.candidates.add(question);
        const signature = questionDuplicatePartition(question);
        const matches = exact.get(signature);
        if (matches) matches.push(question);
        else exact.set(signature, [question]);
      }
      for (const candidates of exact.values()) {
        assignDuplicateGroups(candidates, (left, right) => {
          consider(left); consider(right);
          const a = this.figurePrints.get(left), b = this.figurePrints.get(right);
          return a != null && b != null && sameFigurePrint(a, b);
        }, question => {
          const document = this.documents.get(question.path);
          if (!document) return undefined;
          document.surroundings ??= questionSurroundings(document.questions);
          return document.surroundings.get(question.key);
        }, { consider, keys: figure => {
          let keys = figureKeys.get(figure);
          if (!keys) {
            const print = this.figurePrints.get(figure);
            keys = print == null ? [] : figurePrintCandidateKeys(print);
            figureKeys.set(figure, keys);
          }
          return keys;
        } });
      }
    }
    this.dirtyPartitions.clear();
    if (!documents.some(document => document.repeatedQuestionIds)) {
      rememberQuestionCandidates(questions, this.partitions.size === questions.length ? undefined : this.candidates);
    }
    this.questions = questions;
    this.knowledge = documents.flatMap(document => document.knowledge);
    this.overviewCache = undefined;
    this.searches.clear();
    // Records follow their questions into moved documents and through edits.
    const followed = this.root ? followRemovedQuestions(this.removed, questions) : null;
    if (followed && this.root) {
      this.setRemovedRecords(followed);
      void this.saveRemoved(this.root, followed).catch(() => undefined);
    }
    if (unread.size) this.printFigures(unread, questions);
    this.revision++;
    const failedDocuments = documents.filter(document => document.failed).length;
    this.status = { ...this.status, questionCount: questions.length, failedDocuments };
    this.options.changed?.({ revision: this.revision, status: this.status });
  }

  /** Reads how these figures look from a paper holding each, then regroups; one batch at a time. */
  private printFigures(figures: ReadonlySet<string>, questions: readonly IndexedQuestion[]) {
    const root = this.root, generation = this.generation;
    if (this.printing || !root) return;
    const papers = new Map<string, Set<string>>(), assigned = new Set<string>();
    for (const question of questions) for (const figure of question.figures) {
      if (!figures.has(figure) || assigned.has(figure)) continue;
      assigned.add(figure);
      papers.set(question.path, (papers.get(question.path) ?? new Set()).add(figure));
    }
    this.printing = (async () => {
      for (const [filePath, needed] of papers) {
        const archive = await this.readArchive(root, filePath).catch(() => null);
        if (generation !== this.generation) return;
        if (archive) for (const asset of archive.manifest.assets) {
          const figure = `sha256:${asset.sha256}`;
          if (!needed.has(figure)) continue;
          const data = await archive.readAsset(asset.id).catch(() => undefined);
          if (generation !== this.generation) return;
          this.figurePrints.set(figure, pictureFigurePrint(asset.mediaType, data));
          this.cacheState.dirtyFigures.add(figure);
        }
        // A paper that cannot be read leaves its figures apart from every other.
        for (const figure of needed) if (!this.figurePrints.has(figure)) {
          this.figurePrints.set(figure, null);
          this.cacheState.dirtyFigures.add(figure);
        }
      }
    })().finally(() => {
      this.printing = null;
      for (const key of this.waitingFigurePartitions) this.dirtyPartitions.add(key);
      this.waitingFigurePartitions.clear();
      if (this.root && this.dirtyPartitions.size) this.scheduleRebuild();
      if (generation === this.generation) this.schedulePersist();
    });
  }

  private scheduleRebuild() {
    if (this.rebuildTimer) return;
    this.rebuildTimer = setTimeout(() => this.rebuild(), this.options.rebuildDelayMs ?? 250);
  }

  private schedulePersist() {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    const root = this.root, generation = this.generation;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      // The initial cache, or a delta, should contain the completed indexing
      // batch rather than be rewritten again as its figures finish.
      if (this.status.state === "indexing" || this.printing) return;
      if (root && generation === this.generation) void this.persist(root, generation).catch(() => undefined);
    }, this.options.persistDelayMs ?? 1500);
  }

  /** Flush pending index work; used by tests and before quitting. */
  async flush() {
    await Promise.all([...this.activeUpdates.values(), ...this.pendingUpdates.values()].map(job => new Promise<void>(resolve => job.done.push(resolve))));
    if (this.rebuildTimer) this.rebuild();
    while (this.printing) {
      await this.printing;
      if (this.rebuildTimer) this.rebuild();
    }
    if (this.root && (this.persistTimer || this.cacheState.dirtyDocuments.size || this.cacheState.dirtyFigures.size || this.cacheState.dirtyAspects.size)) {
      if (this.persistTimer) clearTimeout(this.persistTimer);
      this.persistTimer = null;
      await this.persist(this.root, this.generation);
    }
    await this.cacheWrite;
    await this.basketWrite;
    await this.tagTreeWrite;
    await this.removedWrite;
  }

  /** User-authored basket and tag changes must finish. An unfinished search index
   * or image comparison is disposable: rebuilding it next time is safe. */
  async shutdown() {
    this.clearTimers();
    try {
      // Keep the useful completed batch when this costs no further indexing.
      if (this.root && this.status.state === "ready" && !this.activeUpdates.size && !this.pendingUpdates.size && !this.printing
        && (this.cacheState.dirtyDocuments.size || this.cacheState.dirtyFigures.size || this.cacheState.dirtyAspects.size)) {
        await this.persist(this.root, this.generation);
      }
    } finally {
      this.close();
      await Promise.all([this.cacheWrite, this.basketWrite, this.tagTreeWrite, this.removedWrite]);
    }
  }

  private async readCache(root: string, files: WorkspacePaper[]) {
    const documents = new Map<string, IndexedDocument | null>(), figures = new Map<string, string | null>(), aspects = new Map<string, number | null>();
    const state = emptyCacheState();
    const empty = () => ({ documents: new Map<string, IndexedDocument | null>(), figures: new Map<string, string | null>(),
      aspects: new Map<string, number | null>(), state: emptyCacheState() });
    const byPath = new Map(files.map(file => [this.relative(file.path), file]));
    const readDocument = (cached: CachedDocument) => {
      if (typeof cached?.relativePath !== "string" || (!Array.isArray(cached.entries) && !Array.isArray(cached.pages))) throw new Error("Invalid cached paper");
      const relativePath = cached.relativePath;
      const file = byPath.get(relativePath);
      // Knowledge cached before it had grades or its paper's size, or a document left to go through by an older rule, is
      // read again from its document; other documents stay as cached.
      const knowledgeCurrent = (cached.knowledge ?? []).every(entry => Array.isArray(entry?.autoGrades) && typeof entry?.paper?.widthPx === "number")
        && (cached.knowledgeState !== "open" || cached.knowledgeRule === KNOWLEDGE_RULE);
      if (file && !cached.failed && cached.size === file.size && cached.modifiedAt === file.modifiedAt && knowledgeCurrent) {
        const note = documentNote(cached.note) ?? undefined;
        const location = { path: file.path, relativePath, ...(note ? { documentNote: note } : {}) };
        documents.set(relativePath, { relativePath, size: cached.size, modifiedAt: cached.modifiedAt, createdAt: file.createdAt, failed: cached.failed,
          fingerprint: typeof cached.fingerprint === "string" ? cached.fingerprint : undefined,
          ...(note ? { note } : {}),
          questions: Array.isArray(cached.pages) ? this.questionStorage.restore(cached.pages, location, cached.searchData)
            : this.questionStorage.index(cached.entries!.map(entry => ({ ...entry, ...location }))),
          knowledge: (cached.knowledge ?? []).map(entry => indexKnowledgeEntry({ ...entry, path: file.path, relativePath, ...(note ? { documentNote: note } : {}) })),
          ...(cached.knowledgeState ? { knowledgeState: cached.knowledgeState } : {}) });
      } else {
        documents.set(relativePath, null);
      }
    };
    try {
      const directory = await workspaceStorageDirectory(root, ["question-bank"], false);
      const cache = await readQuestionCache<IndexCache, CachedDocument>(path.join(directory, "index.json"),
        header => header?.version === CACHE_VERSION, readDocument);
      if (!cache) return empty();
      state.baseId = typeof cache.cacheId === "string" ? cache.cacheId : "";
      for (const [figure, print] of Object.entries(cache.figures ?? {})) if (typeof print === "string" || print === null) figures.set(figure, print);
      for (const [sha256, aspect] of Object.entries(cache.aspects ?? {})) if (typeof aspect === "number" || aspect === null) aspects.set(sha256, aspect);
      // Only overlays written against this base can supersede it. A damaged
      // overlay is not a reason to trust potentially older cached entries.
      const overlay = await readQuestionCache<IndexOverlay, CachedDocument>(path.join(directory, "index-changes.json"),
        header => header?.version === cache.version && header.baseId === state.baseId, document => {
          readDocument(document);
          state.changes.add(document.relativePath);
        }).catch(error => {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
          return undefined;
        });
      if (overlay) {
        if (!Array.isArray(overlay.removed)) return empty();
        for (const relativePath of overlay.removed) {
          if (typeof relativePath !== "string") return empty();
          documents.delete(relativePath);
          state.changes.add(relativePath);
        }
        for (const [figure, print] of Object.entries(overlay.figures ?? {})) if (typeof print === "string" || print === null) {
          figures.set(figure, print); state.figures.set(figure, print);
        }
        for (const [sha256, aspect] of Object.entries(overlay.aspects ?? {})) if (typeof aspect === "number" || aspect === null) {
          aspects.set(sha256, aspect); state.aspects.set(sha256, aspect);
        }
      }
      return { documents, figures, aspects, state };
    } catch { return empty(); }
  }

  private persist(root: string, generation: number) {
    const write = this.cacheWrite.then(() => generation === this.generation ? this.writeCache(root) : undefined);
    this.cacheWrite = write.catch(() => undefined);
    return write;
  }

  private cachedDocument(document: IndexedDocument): CachedDocument {
    const pages = this.questionStorage.cachePages(document.questions);
    return {
      relativePath: document.relativePath, size: document.size, modifiedAt: document.modifiedAt, failed: document.failed,
      fingerprint: document.fingerprint,
      ...(document.note ? { note: document.note } : {}),
      ...(pages ?? { entries: document.questions.map(question => {
        const { path: _path, documentNote: _note, ...entry } = storedQuestionBankEntry(question);
        return entry;
      }) }),
      ...(document.knowledge.length ? { knowledge: document.knowledge.map(item => {
        const { path: _path, documentNote: _note, ...entry } = publicKnowledgeEntry(item);
        return entry;
      }) } : {}),
      ...(document.knowledgeState ? { knowledgeState: document.knowledgeState } : {}),
      ...(document.knowledgeState === "open" ? { knowledgeRule: KNOWLEDGE_RULE } : {})
    };
  }

  private *cachedDocuments(documents: Iterable<IndexedDocument>) {
    for (const document of documents) yield this.cachedDocument(document);
  }

  private async writeCache(root: string) {
    const state = this.cacheState;
    const { dirtyDocuments, dirtyFigures, dirtyAspects } = state;
    if (!dirtyDocuments.size && !dirtyFigures.size && !dirtyAspects.size && state.baseId !== null) return;
    // New updates may arrive while this atomic write is in flight.
    state.dirtyDocuments = new Set(); state.dirtyFigures = new Set(); state.dirtyAspects = new Set();
    try {
      const compact = state.baseId === null
        || new Set([...state.changes.keys(), ...dirtyDocuments]).size > CACHE_OVERLAY_DOCUMENTS
        || new Set([...state.figures.keys(), ...dirtyFigures, ...state.aspects.keys(), ...dirtyAspects]).size > CACHE_OVERLAY_FIGURES;
      const directory = await workspaceStorageDirectory(root, ["question-bank"], true);
      if (state !== this.cacheState) return;
      if (compact) {
        const used = new Set<string>();
        for (const document of this.documents.values()) for (const question of document.questions) for (const figure of question.figures) used.add(figure);
        const cache = {
          version: CACHE_VERSION, cacheId: randomUUID(),
          figures: Object.fromEntries([...this.figurePrints].filter(([figure]) => used.has(figure))),
          aspects: Object.fromEntries([...this.figureAspects].filter(([sha256]) => used.has(`sha256:${sha256}`)))
        };
        const documents = [...this.documents.values()].filter(document => document.size >= 0);
        await writeQuestionCache(path.join(directory, "index.json"), cache, this.cachedDocuments(documents));
        // Even if interrupted here, the former overlay has another base id.
        state.baseId = cache.cacheId;
        state.changes.clear(); state.figures.clear(); state.aspects.clear();
        await unlink(path.join(directory, "index-changes.json")).catch(() => undefined);
      } else {
        const changes = new Set([...state.changes, ...dirtyDocuments]), figures = new Map(state.figures), aspects = new Map(state.aspects);
        const changed: IndexedDocument[] = [], removed: string[] = [];
        for (const relativePath of changes) {
          const document = this.documents.get(joinWorkspacePath(root, relativePath));
          if (document && document.size >= 0) changed.push(document);
          else removed.push(relativePath);
        }
        for (const figure of dirtyFigures) if (this.figurePrints.has(figure)) figures.set(figure, this.figurePrints.get(figure)!);
        for (const hash of dirtyAspects) if (this.figureAspects.has(hash)) aspects.set(hash, this.figureAspects.get(hash)!);
        const overlay = {
          version: CACHE_VERSION, baseId: state.baseId!,
          removed,
          figures: Object.fromEntries(figures), aspects: Object.fromEntries(aspects)
        };
        await writeQuestionCache(path.join(directory, "index-changes.json"), overlay, this.cachedDocuments(changed));
        state.changes = changes; state.figures = figures; state.aspects = aspects;
      }
    } catch (error) {
      for (const relativePath of dirtyDocuments) state.dirtyDocuments.add(relativePath);
      for (const figure of dirtyFigures) state.dirtyFigures.add(figure);
      for (const hash of dirtyAspects) state.dirtyAspects.add(hash);
      throw error;
    }
  }

  private requireRoot() {
    if (!this.root) throw new Error("尚未打开工作区。");
    return this.root;
  }

  private relative(filePath: string) {
    return path.relative(this.root ?? "", filePath).split(path.sep).join("/");
  }

  private clearTimers() {
    if (this.rebuildTimer) clearTimeout(this.rebuildTimer);
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.rebuildTimer = this.persistTimer = null;
  }
}

/** Share concurrent and recent reads without retaining a whole paper's inflated images. */
function cachePreviewAssets(archive: ChalkLeeArchiveReader): ChalkLeeArchiveReader {
  const sizes = new Map(archive.manifest.assets.map(asset => [asset.id, asset.byteLength]));
  const recent = new Map<string, { data: Promise<Uint8Array>; size: number }>();
  let total = 0;
  return {
    ...archive,
    readAsset(id) {
      const existing = recent.get(id);
      if (existing) {
        recent.delete(id);
        recent.set(id, existing);
        return existing.data;
      }
      const data = archive.readAsset(id);
      const size = sizes.get(id);
      if (size === undefined || size > ARCHIVE_ASSET_CACHE_BYTES) return data;
      const entry = { data, size };
      recent.set(id, entry);
      total += size;
      for (const [key, oldest] of recent) {
        if (total <= ARCHIVE_ASSET_CACHE_BYTES) break;
        recent.delete(key);
        total -= oldest.size;
      }
      void data.catch(() => {
        if (recent.get(id) !== entry) return;
        recent.delete(id);
        total -= size;
      });
      return data;
    }
  };
}


function isInternalPath(root: string, filePath: string) {
  return path.relative(root, filePath).split(path.sep).some(part => part.startsWith("."));
}

const documentTitle = (filePath: string) => path.basename(filePath).replace(/\.chalklee$/i, "");

function findImage(node: JsonNode | undefined): ChalkLeeImageAttrs | null {
  if (!node) return null;
  if ((node.type === "image" || node.type === "imageInline") && typeof node.attrs?.assetId === "string") return node.attrs as unknown as ChalkLeeImageAttrs;
  for (const child of node.content ?? []) {
    const hit = findImage(child);
    if (hit) return hit;
  }
  return null;
}

/** The stem figure first, then any figure in the question, so the thumbnail says what the question is about. */
function firstImage(node: JsonNode): ChalkLeeImageAttrs | null {
  const stem = node.content?.find(child => child.type === "questionStem" || child.type === "questionMaterial");
  return findImage(stem) ?? findImage(node);
}

const MAX_BASKET_DRAFT_BYTES = 512 * 1024;

function sanitizeBasketDraft(input: unknown): QuestionBasketDraft | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const { node, sourceLabel, direction, origin } = input as Record<string, unknown>;
  if (!node || typeof node !== "object" || Array.isArray(node)) return undefined;
  const candidate = node as Record<string, unknown>;
  if ((candidate.type !== "question" && candidate.type !== "questionGroup") || !candidate.attrs || typeof candidate.attrs !== "object" || !Array.isArray(candidate.content)) return undefined;
  const label = typeof sourceLabel === "string" && sourceLabel.trim() ? sourceLabel.trim().slice(0, 200) : "AI 相似题";
  let parsedOrigin: QuestionBasketDraft["origin"];
  if (origin && typeof origin === "object" && !Array.isArray(origin)) {
    const { relativePath, questionId } = origin as Record<string, unknown>;
    if (typeof relativePath === "string" && relativePath && relativePath.length <= 1000 && !relativePath.split("/").includes("..") && !path.isAbsolute(relativePath)
      && typeof questionId === "string" && questionId && questionId.length <= 200) {
      parsedOrigin = { relativePath, questionId };
    }
  }
  const draft: QuestionBasketDraft = {
    node: { type: candidate.type, attrs: candidate.attrs as Record<string, unknown>, content: candidate.content },
    sourceLabel: label,
    ...(typeof direction === "string" && direction.trim() ? { direction: direction.trim().slice(0, 40) } : {}),
    ...(parsedOrigin ? { origin: parsedOrigin } : {})
  };
  if (Buffer.byteLength(JSON.stringify(draft), "utf8") > MAX_BASKET_DRAFT_BYTES) return undefined;
  return draft;
}

function sanitizeBasket(items: unknown): QuestionBasketReference[] {
  if (!Array.isArray(items)) throw new Error("选题篮内容无效。");
  const seen = new Set<string>();
  const result: QuestionBasketReference[] = [];
  for (const item of items.slice(0, MAX_BASKET_ITEMS)) {
    if (!item || typeof item !== "object") continue;
    const { relativePath, questionId, knowledgeId, contentHash, addedAt, insertedInto, draft, groupId } = item as Record<string, unknown>;
    if (typeof relativePath !== "string" || !relativePath || relativePath.length > 1000 || relativePath.split("/").includes("..") || path.isAbsolute(relativePath)) continue;
    if (typeof contentHash !== "string" || contentHash.length > 64) continue;
    // A piece of knowledge, or a question.
    const knowledge = typeof knowledgeId === "string" && knowledgeId && knowledgeId.length <= 200 ? knowledgeId : null;
    if (!knowledge && (typeof questionId !== "string" || !questionId || questionId.length > 200)) continue;
    const key = knowledge ? `${relativePath}\u0000knowledge\u0000${knowledge}` : `${relativePath}\u0000${questionId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const parsedDraft = knowledge ? undefined : sanitizeBasketDraft(draft);
    const part = !knowledge && !parsedDraft && typeof groupId === "string" && groupId && groupId.length <= 200 ? groupId : null;
    result.push({
      relativePath, questionId: knowledge ? "" : questionId as string, contentHash,
      addedAt: typeof addedAt === "number" && Number.isFinite(addedAt) ? addedAt : Date.now(),
      insertedInto: Array.isArray(insertedInto) ? [...new Set(insertedInto.filter((value): value is string => typeof value === "string" && value.length <= 1000))].slice(0, 50) : [],
      ...(parsedDraft ? { draft: parsedDraft } : {}),
      ...(part ? { groupId: part } : {}),
      ...(knowledge ? { knowledgeId: knowledge } : {})
    });
  }
  return result;
}

/** A workspace's tag groups as saved, for when its index is not the open one. */
export async function readWorkspaceTagTree(root: string): Promise<QuestionTagTree> {
  try {
    const file = path.join(await workspaceStorageDirectory(root, ["question-bank"], false), "tags.json");
    const parsed = JSON.parse(await readFile(file, "utf8"));
    if (parsed?.version === TAG_TREE_VERSION) return normalizeQuestionTagTree(parsed);
  } catch { /* No groups yet, or an unreadable file: start without groups. */ }
  return EMPTY_QUESTION_TAG_TREE;
}

export async function writeWorkspaceTagTree(root: string, tagTree: QuestionTagTree): Promise<void> {
  const directory = await workspaceStorageDirectory(root, ["question-bank"], true);
  await writeAtomic(path.join(directory, "tags.json"), JSON.stringify({ version: TAG_TREE_VERSION, groups: tagTree.groups, tags: tagTree.tags }));
}

const TAGGING_PREFERENCES_VERSION = 1;
let taggingPreferencesWrite: Promise<unknown> = Promise.resolve();

export async function readWorkspaceTaggingPreferences(root: string): Promise<TaggingPreferences> {
  await taggingPreferencesWrite;
  return loadTaggingPreferences(root);
}

async function loadTaggingPreferences(root: string): Promise<TaggingPreferences> {
  try {
    const file = path.join(await workspaceStorageDirectory(root, ["question-bank"], false), "tagging.json");
    const parsed = JSON.parse(await readFile(file, "utf8"));
    if (parsed?.version === TAGGING_PREFERENCES_VERSION) return normalizeTaggingPreferences(parsed);
  } catch { /* Not set yet, or an unreadable file: the defaults. */ }
  return DEFAULT_TAGGING_PREFERENCES;
}

/** Changes them one change at a time, so recording a preset's groups and turning a choice on never lose each other. */
export function updateWorkspaceTaggingPreferences(root: string, change: TaggingChange): Promise<TaggingPreferences> {
  const next = taggingPreferencesWrite.then(async () => {
    const current = await loadTaggingPreferences(root);
    const choices = { ...current.choices, ...change.choices };
    // An explicit opt-in can restart a deleted branch. Keep exclusions for groups that still exist.
    if (change.supplementKnowledge === true) {
      const tree = await readWorkspaceTagTree(root);
      for (const [course, choice] of Object.entries(choices)) {
        if (choice?.[KNOWLEDGE_KEY] === false && !subjectKnowledgeGroup(tree, course)) {
          choices[course] = { ...choice };
          delete choices[course][KNOWLEDGE_KEY];
        }
      }
    }
    const updated = normalizeTaggingPreferences({
      ...current,
      ...(typeof change.supplementKnowledge === "boolean" ? { supplementKnowledge: change.supplementKnowledge } : {}),
      choices,
      presets: [...current.presets, ...(change.addPresets ?? [])].filter(id => !change.removePresets?.includes(id))
    });
    const directory = await workspaceStorageDirectory(root, ["question-bank"], true);
    await writeAtomic(path.join(directory, "tagging.json"), JSON.stringify({ version: TAGGING_PREFERENCES_VERSION, ...updated }));
    return updated;
  });
  taggingPreferencesWrite = next.catch(() => undefined);
  return next;
}

async function readWorkspaceRemovedQuestions(root: string): Promise<RemovedQuestionRecord[]> {
  try {
    const file = path.join(await workspaceStorageDirectory(root, ["question-bank"], false), "removed.json");
    const parsed = JSON.parse(await readFile(file, "utf8"));
    if (parsed?.version === REMOVED_QUESTIONS_VERSION) return sanitizeRemovedQuestions(parsed.items);
  } catch { /* Nothing taken out yet, or an unreadable file: every question stays in. */ }
  return [];
}

async function writeAtomic(filePath: string, text: string) {
  const temporary = `${filePath}.${randomUUID()}.next`;
  try {
    await writeFile(temporary, text, { mode: 0o600, flag: "wx" });
    await rename(temporary, filePath);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
}
