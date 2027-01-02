import { documentKindFamily, isHtmlKind, isLatexKind, isMarkdownKind, type DocumentKind } from "../../shared/document/kinds";
import { decodeLatexSource } from "../../shared/latex/source";
import { pictureAsset } from "../recognize/pictureQuestions";
import { readablePicture } from "../recognize/pictureParts";
import { keepPictureOriginal, listPictureOriginals, readPictureOriginal } from "../workspace/pictureOriginals";
import { readMarkdownSource, decodeMarkdownFile, encodeMarkdownFile, markdownRevision } from "../../shared/markdown/source";
import { lstat, readdir, readFile, realpath, rm, rmdir, writeFile } from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import { parseWord, parseWsd, type WordBlock } from "@chalklee/word";
import { CHALKLEE_FORMAT_VERSION, CHALKLEE_MEDIA_TYPE, chalkLeeCategoryName, chalkLeeOwnAppearanceItems, chalkLeeQuestionNumberName, chalkLeeUsedAssets, chalkLeeHeaderFooter, chalkLeePageDecorationArea, chalkLeePageSize, chalkLeeRunningLineBox, createChalkLeeArchive, normalizeChalkLeeDocument, readChalkLeeArchive, readChalkLeeArchiveMetadata, validateChalkLeeSemantics, type ChalkLeeArchiveAssetInput, type ChalkLeeManifest } from "@chalklee/format";
import { assertImportDocument, regenerateImportIds, validatedImportArchive } from "../../shared/conversion/importDocument";
import { agentDocumentRevision, agentReadableContent, agentQuestionInventory, agentQuestionPictures, patchAgentQuestions, type AgentTextSnapshot, type AgentEditorSnapshot, type AgentQuestionEdit } from "../../shared/agent/editing";
import type { AgentEditorBridge } from "./editorBridge";
import type { ChalkLeeBlockNode, ChalkLeeDocument } from "@chalklee/format";
import { chalkLeeBoxGroup, chalkLeeKindsOfQuestion } from "../../shared/document/blockKinds";
import { chalkLeeClassStyleName, chalkLeeClassStyleOf, chalkLeeUsedClasses } from "../../shared/document/classLooks";
import { AGENT_DESIGN_GUIDE, patchAgentDesign, type AgentDesignPatch } from "../../shared/agent/design";
import { createEmptyChalkLeeDocument } from "../../shared/document/newDocument";
import { documentNote, documentSearchWords, matchDocumentSearch } from "../../shared/document/note";
import { QUESTION_COLLECTION_FOLDER, questionCollectionDocumentName, type QuestionSnapshot } from "../../shared/questionBank/search";
import { prepareQuestionInsertion } from "../../shared/questionBank/questionCopy";
import { chalkLeeLayoutFromDocument, chalkLeeLayoutName, type ChalkLeeLayout } from "../../shared/document/layouts";
import { CHALKLEE_PALETTES, chalkLeePaletteOf, chalkLeeTemplateInPalette } from "../../shared/document/palettes";
import { chalkLeePaperMarks, isChalkLeeSeal, isChalkLeeWatermark } from "../../shared/document/paperMarks";
import { isChalkLeePagePicture } from "../../shared/document/pagePictures";
import { chalkLeeDecorationPresetOf } from "../../shared/document/decorationPresets";
import { chalkLeeCurrentHeadingLevelPreset, chalkLeeCurrentHeadingPreset } from "../../shared/document/headingPresets";
import { chalkLeeClassSolutionPreset, chalkLeeCurrentSolutionPreset } from "../../shared/document/solutionPresets";
import { agentBlockKinds, agentDecorationsOn, agentDesignedLooks, agentTemplateClasses } from "../../shared/agent/looks";
import { isLayoutSamplePath } from "../../shared/document/layoutSample";
import { workspaceEntryName } from "../../shared/workspace/names";
import { createWorkspaceChalkLee, createWorkspaceDirectory, documentKind, isIgnoredName, readWorkspaceDocument, resolveWorkspaceEntry, scanWorkspace, writeWorkspaceDocument } from "../workspace/files";
import { applyHtmlEdits, createWorkspacePage, readWorkspacePage, writeWorkspacePage } from "../workspace/htmlPages";
import type { HtmlPageShots } from "../workspace/htmlPageShots";
import type { HtmlPageStep } from "../workspace/htmlPages";
import { EXPORT_SUFFIX } from "../workspace/pdfExport";
import { saveWsdExport } from "../workspace/wsdExport";
import { agentBackgroundPictures, agentDocumentOutline, agentDocumentText, alignNewAgentBlocks, insertAgentBlocks, moveAgentNodes, removeAgentNodes, updateAgentBlocks, type AgentBlockEdit, type AgentBlockSettings, type AgentContentPosition } from "../../shared/agent/documentEditing";
import { agentContentBlocks } from "./content";
import { AGENT_IMAGE_FILE, agentPictureBackground, hasAgentImages, resolveAgentImages, type AgentImageSources } from "./images";
import type { ImportHistory } from "../../shared/conversion/types";
import type { DocumentVersionReason } from "../../shared/document/versions";
import { questionReviewNotices } from "../../shared/conversion/questionReview";
import type { PreviewView, SourcePages } from "../conversion/previewHost";
import type { PageMeasure } from "../../shared/document/pageMeasure";
import { pictureOnWhite } from "../conversion/visionImage";
import type { SourceOcrResult } from "../conversion/sourceOcr";
import { chalkLeeFixedNumberRunsAfterEdit, chalkLeeSequentialNumbersAsAuto } from "../../shared/document/numbering";
import { outputAnswerSpaceByDefault, outputSolutionsPresent, type DocumentOutputOptions, type PaperVersion } from "../../shared/document/output";
import { questionAttributeValues, questionAttributesOf, questionCategoryByName, questionCopyPatch, questionPaperName, type QuestionAttributeChange, type QuestionAttributePatch, type QuestionCopyEdit } from "../../shared/questionBank/search";
import { knowledgeMarkState, sameKnowledgeMarks, withKnowledgeMarks, type KnowledgeMarkState } from "../../shared/questionBank/knowledgeMarks";
import { knowledgeContentKey, knowledgeEditTarget, withEditedKnowledge, withKnowledgeCopyEdit, withKnowledgeEditUndone, type KnowledgeContentChange, type KnowledgeForEdit } from "../../shared/questionBank/knowledgeEdit";
import { editCardAnchors, restoreCardAnchors } from "../../shared/questionBank/cardSources";
import { clearQuestionAiOrigin, editedQuestionNode, onlyPictureLayoutChanged, questionAssetIds, questionContentKey, questionCopyWithEdit, questionFaceKey, questionPicturePath, type QuestionAssetHashes, type QuestionContentChange, type QuestionContentNode, type QuestionForEdit, type QuestionPicture } from "../../shared/questionBank/contentEdit";

/** Picture sources available for an edit besides PDF pages in the workspace. */
export interface ImagePictures { attachment?: AgentImageSources["attachment"]; outside?: boolean }

/** One question's tags before and after a tag rename. */
export interface TagChange { questionId: string; before: string[]; after: string[] }
/** A block edit as the tools receive it: a replacement in the concise content format, or words to change. */
export type AgentBlockEditInput = { id: string; block: unknown } | { id?: string; find: string; replace: string }
  | { wrap: string[]; kind?: string; label?: string; style?: string } | { merge: string[] } | { id: string; split: true }
  | { pictures: "all" | string[]; align?: "left" | "center" | "right"; background?: "clear" | "white" }
  | AgentBlockSettings
  | { knowledge: Array<{ start: string; end?: string; title?: string; points?: string[] }> };
export interface AgentExportOptions extends DocumentOutputOptions { answers: boolean; analysis: boolean; name?: string; format?: "pdf" | "docx" | "wsd" }

export interface AgentWorkspaceOptions {
  workspace(): Promise<string>;
  editorUrl(file?: string): string;
  changed(path: string, kind?: "added" | "changed"): void;
  editors?: AgentEditorBridge;
  /** `measure` adds to each page where everything on it is. */
  renderPreview?(bytes: Uint8Array, pages?: number[], signal?: AbortSignal, measure?: boolean, version?: PaperVersion): Promise<unknown>;
  /** The real print path, as the toolbar's 导出 with answers or analysis shown or hidden. */
  renderPdf?(bytes: Uint8Array, view: PreviewView): Promise<Uint8Array>;
  renderWsd?(bytes: Uint8Array, view: PreviewView): Promise<Uint8Array>;
  renderDocx?(bytes: Uint8Array, view: PreviewView): Promise<Uint8Array>;
  /** Page images and text of an original PDF. */
  renderSource?(pdf: Uint8Array, pages: number[], signal?: AbortSignal, measure?: boolean): Promise<SourcePages>;
  /** Words and figure places of an original PDF's pages, read by the OCR chosen in settings. */
  recognizeSource?(pdf: Uint8Array, pages: number[] | undefined, root: string, signal?: AbortSignal): Promise<SourceOcrResult>;
  /** Screens of a workspace HTML page as it runs, with the errors it reported. */
  renderPage?(file: string, screens?: number[], steps?: HtmlPageStep[]): Promise<HtmlPageShots>;
  /** Built-in and saved layouts, for document_style_read and applying one by name. */
  layouts?: { list(): Promise<Array<ChalkLeeLayout & { builtIn: boolean }>>; find(name: string): Promise<ChalkLeeLayout | null>; save(layout: ChalkLeeLayout): Promise<unknown> };
  /** The conversion record of a converted ChalkLee, for its questions still to be checked. */
  history?(file: string): Promise<ImportHistory | null>;
  /** Saved ChalkLee documents with a note, so a file search finds a document by what the teacher wrote about it. */
  notes?(): Promise<ReadonlyArray<{ path: string; note: string }>>;
  /** Who edits through this service, for the version kept before each edit (e.g. "ChalkLee AI", "外部 Agent"). */
  agentName?(): string;
  /** How the version kept before each edit is labelled; the teacher's own edits elsewhere in the app count as editing. */
  version?: { reason: DocumentVersionReason; by?: string };
  /**
   * One run of ChalkLee AI: its edits to an open paper undo in one step, and each edited document's content
   * from before the run is kept so the run can be undone from its reply.
   */
  editGroup?: string;
}

interface RunEdit { name: string; before: Uint8Array; revision: string; mixed: boolean; page?: true; markdown?: true }
/** Workspace-relative paths put back, and those left as they are with the reason. */
export interface AgentRunUndo { restored: string[]; skipped: Array<{ path: string; reason: string }> }

const DOCX_TEXT_LIMIT = 8000;
const MAX_PICTURE_FILE_BYTES = 20 * 1024 * 1024;
/** Pictures one question listing hands the model; more are read in a later call by questionIds. */
const MAX_QUESTION_PICTURES = 12;
const MODEL_PICTURE = /^image\/(png|jpeg|gif|webp)$/;
const SYSTEM_LITTER = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);

/** Plain paragraphs of a Word document, for telling what it is without converting it. */
async function docxText(data: Uint8Array) {
  const zip = await JSZip.loadAsync(data);
  const xml = await zip.file("word/document.xml")?.async("string");
  if (!xml) throw new Error("文件不是有效 DOCX。");
  const decode = (text: string) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  const paragraphs = [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)]
    .map(match => [...match[0].matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<m:t(?: [^>]*)?>([^<]*)<\/m:t>/g)].map(part => part[1] ?? (part[2] !== undefined ? part[2] : "\t")).join(""))
    .map(text => decode(text).trim()).filter(Boolean);
  const text = paragraphs.join("\n");
  return { paragraphs: paragraphs.length, text: text.slice(0, DOCX_TEXT_LIMIT), truncated: text.length > DOCX_TEXT_LIMIT };
}

/** General document operations, independent of conversion sessions and models. */
/** Whether any node in the content already carries this ID. */
function documentHasId(nodes: readonly unknown[], id: string): boolean {
  return nodes.some(node => {
    const value = node as { attrs?: { id?: unknown }; content?: unknown[] } | null;
    return value?.attrs?.id === id || (Array.isArray(value?.content) && documentHasId(value.content, id));
  });
}

/** A ChalkLee's knowledge marks before and after a change, so it can be put back. */
export interface KnowledgeMarkChange { path: string; before: KnowledgeMarkState; after: KnowledgeMarkState }

export class AgentWorkspaceService {
  private pending: Promise<unknown> = Promise.resolve();
  /** Documents this run edited, in the order first edited. */
  private readonly runEdits = new Map<string, RunEdit>();
  /** Documents just undone from this run's reply, ready to be restored in one click. */
  private readonly undoneEdits = new Map<string, RunEdit>();
  constructor(private readonly options: AgentWorkspaceOptions) {}

  /** The documents this run changed, relative to the workspace. */
  editedDocuments() {
    return [...this.runEdits.values()].map(edit => edit.name);
  }

  /** The documents just put back from this run's reply, relative to the workspace. */
  undoneDocuments() {
    return [...this.undoneEdits.values()].map(edit => edit.name);
  }

  /**
   * Puts back each document this run changed as it was before the run, unless it has changed since or was also
   * changed by someone else during the run. Putting back is itself an edit, kept as a version and undoable in the paper.
   */
  undoRunEdits(): Promise<AgentRunUndo> {
    return this.applyRunEdits("undo");
  }

  /**
   * Restores each document just put back by `undoRunEdits()`, unless it has changed since.
   * Restoring is itself an edit, kept as a version and undoable in the paper.
   */
  redoRunEdits(): Promise<AgentRunUndo> {
    return this.applyRunEdits("redo");
  }

  private async applyRunEdits(mode: "undo" | "redo"): Promise<AgentRunUndo> {
    const source = mode === "undo" ? this.runEdits : this.undoneEdits;
    const target = mode === "undo" ? this.undoneEdits : this.runEdits;
    const restored: string[] = [], skipped: AgentRunUndo["skipped"] = [];
    const swapped: Array<[string, RunEdit]> = [];
    for (const [file, edit] of [...source].reverse()) {
      const name = edit.name;
      const staleMessage = mode === "undo" ? (edit.page ? "之后又有修改，没有恢复" : "之后又有修改，请在文档中撤销") : "之后又有修改，没有恢复";
      try {
        if (edit.markdown) {
          if (edit.mixed) throw new Error("修改期间文档还有其他改动，请在文档中撤销");
          let previous: Uint8Array | undefined;
          const saved = await this.run(() => this.updateMarkdown(file, edit.revision, { html: readMarkdownSource(edit.before) }, {
            recordRunEdit: false, staleMessage, version: { reason: "restore" }, onBefore: bytes => { previous = bytes; }
          }));
          swapped.push([file, { name, before: previous ?? edit.before, revision: saved.revision, mixed: false, markdown: true }]);
          restored.push(name);
          continue;
        }
        if (edit.page) {
          if (edit.mixed) throw new Error("修改期间网页还有其他改动，没有恢复");
          const saved = await this.run(async () => {
            const root = await this.options.workspace();
            if ((await readWorkspacePage(root, file)).revision !== edit.revision) throw new Error(staleMessage);
            const written = await writeWorkspacePage(root, file, edit.before, edit.revision, { reason: "restore" });
            this.options.changed(file, "changed");
            return written;
          });
          swapped.push([file, { name, before: saved.before, revision: saved.revision, mixed: false, page: true }]);
          restored.push(name);
          continue;
        }
        if (edit.mixed) throw new Error("修改期间文档还有其他改动，请在文档中撤销");
        const current = await this.currentDocument(file);
        if (current.revision !== edit.revision) throw new Error(staleMessage);
        const next = await readChalkLeeArchive(edit.before);
        const assets = next.manifest.assets.map(asset => ({ id: asset.id, path: asset.path, mediaType: asset.mediaType, data: next.assets[asset.id] }));
        let previous: Uint8Array | undefined;
        const saved = await this.updateDocument(file, edit.revision, () => next.document, [], "document", assets, {
          notice: mode === "undo" ? "已撤销 ChalkLee AI 的这次修改" : "已恢复 ChalkLee AI 的这次修改",
          ownStep: true,
          onBefore: bytes => { previous = bytes; }
        });
        swapped.push([file, { name, before: previous ?? edit.before, revision: saved.revision, mixed: false }]);
        restored.push(name);
      } catch (error) {
        skipped.push({ path: name, reason: error instanceof Error ? error.message : (mode === "undo" ? "无法撤销" : "无法恢复") });
      }
    }
    source.clear();
    target.clear();
    for (const [file, entry] of swapped.reverse()) target.set(file, entry);
    return { restored, skipped };
  }
  private run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.pending.then(task, task); this.pending = next.catch(() => undefined); return next;
  }
  private async entry(candidate = ".", directory = false) {
    const root = await realpath(await this.options.workspace());
    const requested = path.resolve(root, candidate);
    if ((await lstat(requested)).isSymbolicLink()) throw new Error("不能操作符号链接。");
    const entry = await resolveWorkspaceEntry(root, requested);
    if (path.relative(root, entry.path).split(path.sep).some(isIgnoredName)) throw new Error("不能操作应用内部文件。");
    if (directory && entry.kind !== "directory") throw new Error("请选择文件夹。");
    if (!directory && entry.kind === "file" && !documentKind(entry.path)) throw new Error("仅支持 PDF、Word、Markdown、HTML 和 ChalkLee 文档。");
    return { root, ...entry };
  }
  /** The workspace this service currently works in. */
  async root() { return realpath(await this.options.workspace()); }
  async list(directory = ".") { const entry = await this.entry(directory, true); return scanWorkspace(entry.path, { workspaceRoot: entry.root }); }
  /** Files and folders whose name, or a document's note, holds every word of the query. */
  async search(query: string, directory = ".", kind?: DocumentKind, limit = 100) {
    const snapshot = await this.list(directory);
    const words = documentSearchWords(query);
    const notes = new Map((await this.options.notes?.().catch(() => []) ?? []).map(item => [item.path, item.note]));
    const matches: { name: string; path: string; kind: string; size?: number; modifiedAt?: number; note?: string }[] = [];
    let total = 0;
    const visit = (node: typeof snapshot.root.children[number]) => {
      const note = node.kind === "file" ? notes.get(node.path) : undefined;
      const found = matchDocumentSearch(words, node.name, note);
      if ((!kind || node.kind === "file" && documentKindFamily(node.extension) === documentKindFamily(kind)) && found.matched) {
        total++;
        if (matches.length < limit) matches.push({ name: node.name, path: node.path, kind: node.kind === "file" ? node.extension : "directory", modifiedAt: node.modifiedAt,
          ...(node.kind === "file" ? { size: node.size } : {}), ...(found.note && note ? { note } : {}) });
      }
      if (node.kind === "directory") node.children.forEach(visit);
    };
    snapshot.root.children.forEach(visit);
    return { root: snapshot.root.path, matches, total, truncated: total > matches.length };
  }
  async info(candidate: string) {
    const entry = await this.entry(candidate), stats = await lstat(entry.path);
    return { name: path.basename(entry.path), path: entry.path, relativePath: entry.relativePath, kind: entry.kind === "file" ? documentKind(entry.path)! : "directory", size: stats.size, modifiedAt: stats.mtimeMs, editable: documentKind(entry.path) === "chalklee" || isMarkdownKind(documentKind(entry.path) ?? ""), previewUrl: this.options.editorUrl(entry.path) };
  }
  createFolder(directory: string, name: string) {
    return this.run(async () => { const entry = await this.entry(directory, true), result = await createWorkspaceDirectory(entry.root, entry.path, name); this.options.changed(result.path); return result; });
  }
  async createDocument(directory: string, name: string, blocks?: unknown[], pictures?: ImagePictures) {
    // Read before the document is begun: a page of an original is read as any other tool reads it.
    const { value, assets } = await this.withImages(blocks ?? [], pictures);
    return this.run(async () => {
      const entry = await this.entry(directory, true), title = name.replace(/\.chalklee$/i, "").trim();
      const empty = createEmptyChalkLeeDocument(title), nodes = value.length ? agentContentBlocks(value) : [];
      // Content opening with a first-level heading names the document: it becomes the title line,
      // in the title's standard look, instead of a second title under it.
      const [first] = nodes, heading = empty.content.content[0];
      if (first?.type === "heading" && first.attrs.level === 1 && heading.type === "heading" && heading.content?.[0]?.type === "text") {
        const text = (first.content ?? []).map(node => node.type === "text" ? node.text : "").join("").trim();
        if (text && first.content?.every(node => node.type === "text")) { heading.content = [{ ...heading.content[0], text }]; nodes.shift(); }
      }
      const document = nodes.length ? insertAgentBlocks(empty, nodes, { at: "end" }) : empty;
      const bytes = await validatedImportArchive(document, assets);
      const result = await createWorkspaceChalkLee(entry.root, entry.path, name, Uint8Array.from(bytes).buffer);
      this.options.changed(result.path); return { ...result, previewUrl: this.options.editorUrl(result.path) };
    });
  }
  createPage(directory: string, name: string, html: string, markdown = false) {
    return this.run(async () => {
      const entry = await this.entry(directory, true), { path: created, revision } = await createWorkspacePage(entry.root, entry.path, name, html, markdown);
      this.options.changed(created); return { path: created, revision };
    });
  }
  async readPage(candidate: string) {
    const info = await this.info(candidate);
    if (!isHtmlKind(info.kind)) throw new Error("只能读取 HTML 页面。");
    const { data: _data, ...page } = await readWorkspacePage(await this.options.workspace(), info.path);
    return page;
  }
  /** The page's source and revision, and how it looks when run, screen by screen. */
  async previewPage(candidate: string, screens?: number[], steps?: HtmlPageStep[]) {
    if (screens && (screens.length < 1 || screens.length > 3 || screens.some(screen => !Number.isInteger(screen) || screen < 1))) throw new Error("每次查看 1–3 屏，从 1 开始。");
    const page = await this.readPage(candidate);
    if (!this.options.renderPage) return { ...page, shots: null };
    return { ...page, shots: await this.options.renderPage(page.path, screens, steps) };
  }
  /** Writes a whole page or a few exact replacements in it; this run can put it back from its reply. */
  updatePage(candidate: string, revision: string, change: { html?: string; edits?: Array<{ find: string; replace: string }> }) {
    return this.run(async () => {
      const entry = await this.entry(candidate);
      if (isMarkdownKind(documentKind(entry.path) ?? "")) return this.updateMarkdown(entry.path, revision, change);
      if (!isHtmlKind(documentKind(entry.path) ?? "")) throw new Error("只能修改 HTML 或 Markdown；ChalkLee 文档用 content_update 等工具修改。");
      if ((change.html === undefined) === !change.edits?.length) throw new Error("请提供完整的 html，或提供 edits，二者选一。");
      const current = await readWorkspacePage(entry.root, entry.path);
      const next = change.html ?? applyHtmlEdits(current.html, change.edits!);
      if (next === current.html) throw new Error("修改后的网页与原来相同。");
      const saved = await writeWorkspacePage(entry.root, entry.path, next, revision, { reason: "assistant", by: this.options.agentName?.() });
      this.options.changed(entry.path, "changed");
      if (this.options.editGroup) {
        this.undoneEdits.clear();
        const earlier = this.runEdits.get(entry.path);
        this.runEdits.set(entry.path, { name: path.relative(entry.root, entry.path).split(path.sep).join("/"), before: earlier?.before ?? saved.before, revision: saved.revision,
          mixed: Boolean(earlier && (earlier.mixed || earlier.revision !== revision)), page: true });
      }
      return { path: saved.path, revision: saved.revision, size: saved.size };
    });
  }
  private async currentMarkdown(candidate: string, snapshots?: AgentTextSnapshot[]) {
    const entry = await this.entry(candidate);
    const source = await readWorkspaceDocument(entry.root, entry.path);
    const encoding = decodeMarkdownFile(source.data);
    const live = snapshots ?? await this.options.editors?.readText(entry.path) ?? [];
    if (new Set(live.map(snapshot => snapshot.revision)).size > 1) throw new Error("多个编辑器中的内容不同，请先保存后再修改。");
    if (live.some(snapshot => snapshot.modifiedAt !== source.modifiedAt)) throw new Error("文档已被其他程序修改，请重新加载后再修改。");
    const text = live[0]?.text ?? encoding.text;
    return { entry, source, encoding, text, revision: await markdownRevision(text) };
  }
  private async updateMarkdown(candidate: string, revision: string, change: { html?: string; edits?: Array<{ find: string; replace: string }> },
    internal: { recordRunEdit?: boolean; staleMessage?: string; version?: { reason: DocumentVersionReason; by?: string }; onBefore?: (bytes: Uint8Array) => void } = {}) {
    if ((change.html === undefined) === !change.edits?.length) throw new Error("请提供完整的 markdown，或提供 edits，二者选一。");
    const prepared = await this.options.editors?.prepareText(candidate);
    try {
      const current = await this.currentMarkdown(candidate, prepared?.snapshots);
      if (current.revision !== revision) throw new Error(internal.staleMessage ?? "文档已被修改，请重新读取后再改。");
      const next = (change.html ?? applyHtmlEdits(current.text, change.edits!)).replace(/\r?\n/g, current.encoding.lineSeparator);
      if (next === current.text) throw new Error("修改后的文档与原来相同。");
      const previous = encodeMarkdownFile(current.text, current.encoding.bom);
      const bytes = encodeMarkdownFile(next, current.encoding.bom);
      prepared?.assertLease();
      const savedAt = await prepared?.save();
      prepared?.assertLease();
      const saved = await writeWorkspaceDocument(current.entry.root, current.entry.path, Uint8Array.from(bytes).buffer, savedAt ?? current.source.modifiedAt, internal.version ?? { reason: "assistant", by: this.options.agentName?.() });
      const warnings = await prepared?.commit(next, saved) ?? [];
      this.options.changed(current.entry.path, "changed");
      const nextRevision = await markdownRevision(next);
      internal.onBefore?.(previous);
      if (this.options.editGroup && internal.recordRunEdit !== false) {
        this.undoneEdits.clear();
        const earlier = this.runEdits.get(current.entry.path);
        this.runEdits.set(current.entry.path, { name: path.relative(current.entry.root, current.entry.path).split(path.sep).join("/"), before: earlier?.before ?? previous, revision: nextRevision, mixed: Boolean(earlier && (earlier.mixed || earlier.revision !== revision)), markdown: true });
      }
      if (warnings.length) throw new Error(`文件已保存，但编辑器同步失败：${warnings.join("；")}`);
      return { path: current.entry.path, revision: nextRevision, size: saved.size };
    } finally { await prepared?.release(); }
  }
  async readDocument(candidate: string) {
    const info = await this.info(candidate);
    if (isMarkdownKind(info.kind)) throw new Error("Markdown 用 document_preview 读取完整原文和 revision，再用 html_update 修改。");
    if (info.kind !== "chalklee") throw new Error(isHtmlKind(info.kind) ? "HTML 网页用 document_preview 查看截图，加 html:true 读取源码。" : "document_outline 读取 ChalkLee 内容；PDF/DOC/DOCX/EE/LaTeX/Markdown 原稿可直接从工作区路径读取，也可用 document_preview 查看页面或用 document_show 在浏览器预览。");
    const archive = await readChalkLeeArchive(await readFile(info.path));
    return { ...info, revision: await agentDocumentRevision(archive.document), document: archive.document, assets: archive.manifest.assets };
  }
  private async currentDocument(candidate: string, snapshots?: AgentEditorSnapshot[], includeResources = false) {
    if (isLayoutSamplePath(candidate)) {
      const live = snapshots ?? await this.options.editors?.read(candidate, includeResources) ?? [];
      if (!live.length) throw new Error("这个模板编辑窗口已关闭。");
      const document = live[0].document;
      const revision = await agentDocumentRevision(document);
      const manifest: ChalkLeeManifest = {
        format: "chalklee",
        formatVersion: CHALKLEE_FORMAT_VERSION,
        mediaType: CHALKLEE_MEDIA_TYPE,
        documentPath: "document.json",
        documentId: document.id,
        createdAt: document.metadata.createdAt,
        updatedAt: document.metadata.updatedAt,
        assets: (live[0].assets ?? []).map(asset => ({ id: asset.id, path: asset.path, mediaType: asset.mediaType, byteLength: Buffer.from(asset.dataBase64, "base64").byteLength, sha256: "" }))
      };
      const assets = Object.fromEntries((live[0].assets ?? []).map(asset => [asset.id, new Uint8Array(Buffer.from(asset.dataBase64, "base64"))]));
      const info = { name: `${document.metadata.title || "模板"}.chalklee`, path: candidate, relativePath: candidate, kind: "chalklee" as const, size: 0, modifiedAt: live[0].modifiedAt ?? Date.now(), editable: true, previewUrl: "" };
      return { info, archive: { document, manifest, assets }, document, assets: live[0].assets, source: "editor" as const, revision };
    }
    const info = await this.info(candidate);
    if (info.kind !== "chalklee") throw new Error("文档编辑仅支持 ChalkLee；PDF/DOC/DOCX/EE/LaTeX 请先转换，Markdown 用 html_update 修改。");
    const source = await readWorkspaceDocument(await this.options.workspace(), info.path);
    const archive = await readChalkLeeArchive(source.data);
    const live = snapshots ?? await this.options.editors?.read(info.path, includeResources) ?? [];
    const revisions = await Promise.all(live.map(snapshot => agentDocumentRevision(snapshot.document)));
    if (new Set(revisions).size > 1) throw new Error("多个编辑器中的内容不同，请先保存并重新加载同一文档后再修改。");
    if (live.some(snapshot => snapshot.modifiedAt !== source.modifiedAt)) throw new Error("已打开的文档与磁盘版本不同，请重新加载后再修改。");
    const document = live[0]?.document ?? archive.document;
    return { info: { ...info, modifiedAt: source.modifiedAt, size: source.size }, archive, document, assets: live[0]?.assets, source: live.length ? "editor" : "disk", revision: revisions[0] ?? await agentDocumentRevision(document) };
  }
  /** Conversion reminders that name a question, for ChalkLee AI to check against the original. */
  private async review(file: string) {
    if (isLayoutSamplePath(file)) return null;
    const history = await this.options.history?.(file).catch(() => null);
    if (!history) return null;
    const notes = questionReviewNotices(history.record.warnings);
    return { source: history.source?.path ?? "原稿已改动或不在工作区", notes: new Map([...notes].map(([id, notices]) => [id, notices.map(notice => `${notice.page ? `原稿第 ${notice.page} 页：` : ""}${notice.message}`)])) };
  }
  /**
   * `images` also returns the listed questions' pictures as data URLs, numbered in `pictures` order, so the model can
   * look at figures and picture options; a sub-question read without its group brings the group's material along.
   */
  readQuestions(candidate: string, options: { questionIds?: string[]; query?: string; includeContent?: boolean; images?: boolean; original?: boolean; limit?: number; offset?: number } = {}) {
    return this.run(async () => {
      const current = await this.currentDocument(candidate, undefined, options.images === true);
      const review = await this.review(current.info.path);
      const inventory = agentQuestionInventory(current.document);
      if (options.questionIds?.some(id => !inventory.some(question => question.id === id))) throw new Error("题目 ID 不存在，请重新读取题目列表。");
      const recognized = await listPictureOriginals(await this.root(), current.document.id).catch(() => []);
      // Read twice from the same picture, a question is checked against the latest.
      const originalOf = (question: { id: string; parentId?: string | null }) => recognized.findLast(({ blocks }) => blocks.includes(question.id) || Boolean(question.parentId && blocks.includes(question.parentId)));
      // A picture is checked as a whole: one of its questions brings the others along.
      const checked = options.original && options.questionIds ? new Set(inventory.filter(({ id }) => options.questionIds!.includes(id)).map(originalOf)) : undefined;
      checked?.delete(undefined);
      const matched = inventory.filter(question => (!options.questionIds || options.questionIds.includes(question.id) || Boolean(checked?.has(originalOf(question))))
        && (!options.query || `${question.number} ${question.section} ${question.text} ${question.node.attrs.tags?.join(" ") ?? ""} ${question.node.attrs.note ?? ""} ${question.node.attrs.citation ?? ""}`.toLocaleLowerCase().includes(options.query.toLocaleLowerCase())));
      const listed = matched.slice(options.offset ?? 0, (options.offset ?? 0) + (options.limit ?? 100));
      const figures = options.images ? this.questionPictures(current, inventory, listed) : undefined;
      const originals = options.original ? await this.originalPictures(current.document.id, listed, originalOf, figures?.pictures.length ?? 0) : undefined;
      return { path: current.info.path, revision: current.revision, source: current.source,
        ...(review ? { original: review.source, toCheck: review.notes.size } : {}),
        total: matched.length, offset: options.offset ?? 0, truncated: matched.length > (options.offset ?? 0) + (options.limit ?? 100),
        questions: listed.map(({ text, node, ...question }) => ({
          ...question, text: text.slice(0, options.original ? 4000 : 500), attrs: node.attrs, ...(review?.notes.get(question.id) ? { toCheck: review.notes.get(question.id) } : {}), ...(options.includeContent ? { content: agentReadableContent(node.content) } : {}),
          ...(originalOf(question) ? { fromPicture: true } : {}),
          ...(figures?.places.get(question.id)?.length ? { images: figures.places.get(question.id) } : {}) })),
        ...(originals ? { originals: originals.places, ...(originals.omitted ? { originalsOmitted: originals.omitted } : {}) } : {}),
        ...(figures || originals ? { pictures: [...figures?.pictures ?? [], ...originals?.pictures ?? []] } : {}), ...(figures?.omitted ? { imagesOmitted: figures.omitted } : {}) };
    });
  }
  /** The pictures the listed questions were recognized from, each in the parts it is best read in, as "images n to m are where these came from". */
  private async originalPictures<Q extends { id: string }>(documentId: string, listed: readonly Q[], originalOf: (question: Q) => { id: string } | undefined, before: number) {
    const root = await this.root(), from = new Map<string, string[]>();
    for (const question of listed) {
      const id = originalOf(question)?.id;
      if (id) from.set(id, [...from.get(id) ?? [], question.id]);
    }
    const pictures: string[] = [], places: Array<{ questionIds: string[]; images: number[] }> = [];
    let omitted = 0;
    for (const [id, questionIds] of from) {
      const picture = await readPictureOriginal(root, documentId, id);
      if (!picture) continue;
      const { parts } = readablePicture(picture);
      if (before + pictures.length + parts.length > MAX_QUESTION_PICTURES && pictures.length) { omitted++; continue; }
      places.push({ questionIds, images: parts.slice(0, MAX_QUESTION_PICTURES).map(part => before + pictures.push(part.dataUrl)) });
    }
    return { pictures, places, omitted };
  }
  /** Each listed question's pictures as "image n is in 题干 / 选项B", with the pictures themselves, unsaved ones included. */
  private questionPictures(current: Awaited<ReturnType<AgentWorkspaceService["currentDocument"]>>, inventory: ReturnType<typeof agentQuestionInventory>, listed: ReturnType<typeof agentQuestionInventory>) {
    const live = new Map(current.assets?.map(asset => [asset.id, asset]));
    const saved = new Map(current.archive.manifest.assets.map(asset => [asset.id, asset.mediaType]));
    const dataUrl = (assetId: string) => {
      const liveAsset = live.get(assetId);
      if (liveAsset) return MODEL_PICTURE.test(liveAsset.mediaType) ? pictureOnWhite(`data:${liveAsset.mediaType};base64,${liveAsset.dataBase64}`) : undefined;
      const data = current.archive.assets[assetId], mediaType = saved.get(assetId);
      return data && mediaType && MODEL_PICTURE.test(mediaType) ? pictureOnWhite(`data:${mediaType};base64,${Buffer.from(data).toString("base64")}`) : undefined;
    };
    const numbers = new Map(inventory.map(question => [question.id, question.number]));
    const listedIds = new Set(listed.map(question => question.id));
    const pictures: string[] = [], numbered = new Map<string, number>(), missed = new Set<string>();
    const places = new Map<string, Array<{ image: number; part: string }>>();
    for (const question of listed) {
      const group = question.parentId && !listedIds.has(question.parentId) ? inventory.find(item => item.id === question.parentId) : undefined;
      const found = [...(group ? agentQuestionPictures(group.node, numbers, true) : []), ...agentQuestionPictures(question.node, numbers)];
      const own: Array<{ image: number; part: string }> = [];
      for (const { assetId, part } of found) {
        let image = numbered.get(assetId);
        if (image === undefined) {
          const url = pictures.length < MAX_QUESTION_PICTURES ? dataUrl(assetId) : undefined;
          if (!url) { if (pictures.length >= MAX_QUESTION_PICTURES) missed.add(assetId); continue; }
          image = pictures.push(url);
          numbered.set(assetId, image);
        }
        own.push({ image, part });
      }
      places.set(question.id, own);
    }
    return { pictures, places, omitted: missed.size };
  }
  /** Headings, paragraphs and questions with ids, for placing new content or finding a question. */
  readOutline(candidate: string) {
    return this.run(async () => {
      const current = await this.currentDocument(candidate);
      const review = await this.review(current.info.path), outline = agentDocumentOutline(current.document);
      if (review) for (const block of outline.blocks) if (review.notes.has(block.id as string)) block.toCheck = review.notes.get(block.id as string)!.length;
      return { path: current.info.path, revision: current.revision, source: current.source, ...(review ? { original: review.source, toCheck: review.notes.size } : {}), ...outline };
    });
  }
  /** The document's text in reading order, with what is unsaved in its editor. */
  readText(candidate: string) {
    return this.run(async () => {
      const current = await this.currentDocument(candidate);
      return { path: current.info.path, revision: current.revision, ...agentDocumentText(current.document) };
    });
  }
  /**
   * Pictures named by source become cropped PNGs; `attachment` reads the pictures sent in the conversation. Image files
   * come from the workspace, outside its internal folder; `outside` lets external agents name any local file too.
   */
  private async withImages<T>(value: T, pictures: ImagePictures = {}) {
    if (!hasAgentImages(value)) return { value, assets: [] as ChalkLeeArchiveAssetInput[] };
    return resolveAgentImages(value, this.imageSources(pictures));
  }
  /** A page or picture to lay a preview beside, named as a picture is: a page of a PDF, measured too, an image file, or a picture sent in the conversation. */
  async referencePicture(reference: { path?: string; page?: number; attachment?: number }, pictures: ImagePictures = {}, signal?: AbortSignal): Promise<{ dataUrl: string; measure?: PageMeasure }> {
    if (reference.attachment !== undefined) {
      const image = pictures.attachment?.(reference.attachment);
      if (!image) throw new Error(`找不到图片 ${reference.attachment}：请用消息“附带图片”中的编号。`);
      return { dataUrl: `data:${image.mimeType};base64,${image.data}` };
    }
    if (!reference.path) throw new Error("参考需要 path（工作区中的 PDF 或图片）或 attachment（对话中附带的图片）。");
    if (AGENT_IMAGE_FILE.test(reference.path) && reference.page === undefined) return { dataUrl: await this.imageSources(pictures).file(reference.path) };
    const source = await this.previewSource(reference.path, [reference.page ?? 1], signal, true), page = "images" in source ? source.images?.[0] : undefined;
    if (!page) throw new Error("参考只能是 PDF 的一页或图片。");
    return { dataUrl: page.dataUrl, ...(page.measure ? { measure: page.measure } : {}) };
  }
  private imageSources(pictures: ImagePictures): AgentImageSources {
    return { attachment: pictures.attachment, page: async (candidate, page) => {
      const source = await this.previewSource(candidate, [page]);
      const image = "images" in source ? source.images?.[0] : undefined;
      if (!image) throw new Error("只能从 PDF 原稿的页面中取图。");
      return image.dataUrl;
    }, file: async candidate => {
      const root = await this.root();
      const file = await realpath(path.resolve(root, candidate)).catch(() => { throw new Error(`找不到图片文件：${candidate}`); });
      if (file.split(path.sep).some(part => part.toLowerCase() === ".chalklee")) throw new Error("不能读取应用内部文件。");
      const relative = path.relative(root, file);
      const inside = relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
      if (!inside && !(pictures.outside && path.isAbsolute(candidate))) throw new Error("图片文件须在工作区中；外部 AI 应用可提供工作区外图片的绝对路径。");
      if (!AGENT_IMAGE_FILE.test(file)) throw new Error("图片文件只支持 PNG 和 JPG。");
      const stats = await lstat(file);
      if (!stats.isFile()) throw new Error(`不是图片文件：${candidate}`);
      if (stats.size > MAX_PICTURE_FILE_BYTES) throw new Error("图片文件超过 20 MB。");
      return `data:image/${/\.png$/i.test(file) ? "png" : "jpeg"};base64,${(await readFile(file)).toString("base64")}`;
    } };
  }
  /** Content whose pictures are parts of one picture, each cut out as an image of its own. */
  withPictures(blocks: unknown[], source: { data: string; mimeType: string }): Promise<{ value: unknown; assets: ChalkLeeArchiveAssetInput[] }> {
    return this.withImages<unknown>(blocks, { attachment: () => source });
  }
  /** Puts content where a picture is, in one undoable edit. False, with nothing written, when that picture is gone or is another one by now. */
  async replacePicture(candidate: string, picture: { id: string; assetId: string }, nodes: ChalkLeeBlockNode[], assets: ChalkLeeArchiveAssetInput[]) {
    let there = true;
    await this.updateDocument(candidate, undefined, document => {
      there = pictureAsset(document, picture.id) === picture.assetId;
      return there ? removeAgentNodes(insertAgentBlocks(document, nodes, { before: picture.id }), [picture.id]) : document;
    }, [], "content", assets);
    return there;
  }
  async keepPicture(_candidate: string, documentId: string, { data, mimeType }: { data: string; mimeType: string }, blocks: string[]) {
    return keepPictureOriginal(await this.root(), documentId, { data: new Uint8Array(Buffer.from(data, "base64")), mediaType: mimeType === "image/jpeg" ? "image/jpeg" : "image/png", blocks });
  }
  async insertContent(candidate: string, blocks: unknown[], position: AgentContentPosition, expectedRevision?: string, pictures?: ImagePictures) {
    const { value, assets } = await this.withImages(blocks, pictures);
    const nodes = agentContentBlocks(value, "insert");
    return this.updateDocument(candidate, expectedRevision, document => insertAgentBlocks(document, nodes, position), [], "content", assets)
      .then(result => ({ ...result, insertedIds: nodes.map(node => node.attrs.id) }));
  }
  /** This month's document under 收录题目/, made (folder too) the first time something is kept. */
  async collectionDocument(now = new Date()) {
    const name = questionCollectionDocumentName(now), file = `${QUESTION_COLLECTION_FOLDER}/${name}.chalklee`;
    // The folder name can be taken by an extensionless file that document lookup ignores.
    const folder = await lstat(path.join(await this.root(), QUESTION_COLLECTION_FOLDER)).catch(error => {
      if (error.code === "ENOENT") return null;
      throw new Error(`无法访问“${QUESTION_COLLECTION_FOLDER}”文件夹，请检查访问权限。`);
    });
    if (folder && !folder.isDirectory()) throw new Error(`请将同名文件“${QUESTION_COLLECTION_FOLDER}”改名后重试。`);
    if (!folder) await this.createFolder(".", QUESTION_COLLECTION_FOLDER);
    else {
      const existing = await this.info(file).catch(() => null);
      if (existing) return existing.path;
    }
    return (await this.createDocument(QUESTION_COLLECTION_FOLDER, name)).path;
  }
  /**
   * Keeps a ready-made question at the end of this month's collection document. Its own ID stays when the
   * document has none like it, so whoever saved it can find it again.
   */
  async collectQuestionNode(node: { type: "question" | "questionGroup"; attrs: Record<string, unknown>; content: unknown[] }) {
    const target = await this.collectionDocument();
    const [fresh] = regenerateImportIds([structuredClone(node)]) as ChalkLeeBlockNode[];
    if (fresh.type !== "question" && fresh.type !== "questionGroup") throw new Error("只能存入题目或题组。");
    const ownId = typeof node.attrs.id === "string" && node.attrs.id ? node.attrs.id : null;
    let questionId = String(fresh.attrs.id);
    const updated = await this.updateDocument(target, undefined, document => {
      if (ownId && !documentHasId(document.content.content, ownId)) questionId = ownId;
      fresh.attrs = { ...fresh.attrs, id: questionId, number: { mode: "auto" } };
      return insertAgentBlocks(document, [fresh], { at: "end" });
    }, [], "content");
    const root = await this.root();
    return { path: updated.path, relativePath: path.relative(root, updated.path).split(path.sep).join("/"), documentTitle: path.basename(updated.path).replace(/\.chalklee$/i, ""), questionId };
  }
  /**
   * Keeps questions before replacing them or deleting their documents, copied to the end of this month's
   * collection document: pictures, answers, citation and type go along, with the tags given here. One edit, undoable
   * where the document is open; the document before it stays a version.
   */
  async keepQuestions(questions: ReadonlyArray<{ snapshot: QuestionSnapshot; tags: string[] }>) {
    const target = await this.collectionDocument();
    // Filled by the edit, which alone knows the document's pictures; the update adds them after it runs.
    const pictures: ChalkLeeArchiveAssetInput[] = [];
    const updated = await this.updateDocument(target, undefined, (document, manifest) => {
      const prepared = prepareQuestionInsertion(questions.map(item => item.snapshot), { document, manifest }, undefined, undefined, { answerSpace: false });
      prepared.nodes.forEach((node, index) => { node.attrs = { ...node.attrs, tags: questions[index].tags }; });
      pictures.splice(0, pictures.length, ...prepared.assets.map(({ sha256: _sha256, ...asset }) => asset));
      return insertAgentBlocks({ ...document, provenance: prepared.provenance }, prepared.nodes as ChalkLeeBlockNode[], { at: "end" });
    }, [], "content", pictures);
    const root = await this.root();
    return { path: updated.path, relativePath: path.relative(root, updated.path).split(path.sep).join("/"), documentTitle: path.basename(updated.path).replace(/\.chalklee$/i, "") };
  }
  /** Deleting is undone like any other edit, and the paper before it is kept as a version; the result says what went. */
  removeContent(candidate: string, ids: string[], expectedRevision?: string) {
    let removed: Array<{ id: string; type: string; label: string }> = [];
    return this.updateDocument(candidate, expectedRevision, document => {
      const outline = agentDocumentOutline(document, 40).blocks;
      const pictures = new Set<string>();
      const visit = (node: any) => { if (["image", "imageInline", "graphic"].includes(node.type) && node.attrs?.id) pictures.add(node.attrs.id); node.content?.forEach(visit); };
      visit(document.content);
      removed = [...new Set(ids)].map(id => {
        const entry = outline.find(block => block.id === id);
        const text = String(entry?.text ?? "").trim();
        const label = entry?.type === "question" || entry?.type === "questionGroup" ? (entry.number ? chalkLeeQuestionNumberName(String(entry.number)) : "一道题")
          : entry?.type === "box" ? `${typeof entry.kind === "string" && chalkLeeBoxGroup(entry.kind) === "knowledge" ? "知识" : "框"}“${String(entry.label ?? "") || text.slice(0, 10)}”` : text === "[图片]" ? "一行图片" : text ? `“${text.slice(0, 14)}${text.length > 14 ? "…" : ""}”`
          : pictures.has(id) ? "一张图片" : "空行";
        return { id, type: String(entry?.type ?? "paragraph"), label };
      });
      return removeAgentNodes(document, ids);
    }, [], "content").then(result => ({ ...result, removedItems: removed }));
  }
  moveContent(candidate: string, ids: string[], position: AgentContentPosition, expectedRevision?: string) {
    return this.updateDocument(candidate, expectedRevision, document => moveAgentNodes(document, ids, position), [], "content");
  }
  async updateContent(candidate: string, input: AgentBlockEditInput[], expectedRevision?: string, pictures?: ImagePictures) {
    const { value: edits, assets } = await this.withImages(input, pictures);
    const prepared: AgentBlockEdit[] = edits.map(edit => {
      if (!("block" in edit)) return edit as AgentBlockEdit;
      const nodes = agentContentBlocks([edit.block]);
      return { id: edit.id, block: nodes[0] };
    });
    for (const edit of prepared) if ("pictures" in edit && edit.background) assets.push(...await this.changeBackgrounds(candidate, edit));
    let replaced = 0;
    // A block set as a kind may bring the kind's style, which an open paper takes and undoes with it.
    const mutation = !isLayoutSamplePath(candidate) && prepared.some(edit => "knowledge" in edit || "wrap" in edit || "kind" in edit || "style" in edit) ? "document" : "content";
    return this.updateDocument(candidate, expectedRevision, document => { const result = updateAgentBlocks(document, prepared); replaced = result.replaced; return result.document; }, [], mutation, assets)
      .then(result => ({ ...result, replaced }));
  }
  /** Makes the pictures a change of background needs and names them on the edit; the paper takes them with the edit. */
  private async changeBackgrounds(candidate: string, edit: Extract<AgentBlockEdit, { pictures: unknown }>): Promise<ChalkLeeArchiveAssetInput[]> {
    const current = await this.run(() => this.currentDocument(candidate, undefined, true));
    const ids = new Set(agentBackgroundPictures(current.document, edit.pictures).map(node => String(node.attrs.assetId)));
    const made: ChalkLeeArchiveAssetInput[] = [], remade = new Map<string, string>();
    for (const { id: assetId, data } of picturesOf(current, ids)) {
      const changed = agentPictureBackground(data, edit.background!);
      if (changed) {
        const id = `agent_image_${crypto.randomUUID().slice(0, 8)}`;
        made.push({ id, path: `assets/${id}.png`, mediaType: "image/png", data: changed });
        remade.set(assetId, id);
      }
      // Each picture takes a moment; the window answers in between.
      await new Promise(resolve => setImmediate(resolve));
    }
    edit.remade = remade;
    return made;
  }
  async updateQuestions(candidate: string, expectedRevision: string | undefined, input: AgentQuestionEdit[], pictures?: ImagePictures) {
    const { value: edits, assets } = await this.withImages(input, pictures);
    // 只这一道 as one of the template's classes needs the template they are in.
    const template = edits.some(edit => edit.patch.look?.style || typeof edit.patch.look?.frame === "string") ? await this.templateOn(candidate) : undefined;
    return this.updateDocument(candidate, expectedRevision, document => patchAgentQuestions(document, edits, undefined, template), edits.map(edit => edit.questionId), undefined, assets);
  }
  /** The content an edit would start from: the open editor's, unsaved changes included, else the file's. */
  readCurrent(candidate: string) {
    return this.run(async () => {
      const current = await this.currentDocument(candidate);
      const assets = new Map(current.archive.manifest.assets.map(asset => [asset.id, asset.mediaType]));
      return { path: current.info.path, revision: current.revision, document: current.document,
        /** A picture saved in the paper, as a data URL. */
        picture: (id: string) => {
          const data = current.archive.assets[id], mediaType = assets.get(id);
          return data && mediaType?.startsWith("image/") ? `data:${mediaType};base64,${Buffer.from(data).toString("base64")}` : undefined;
        } };
    });
  }
  /** Tidies a ChalkLee by the teacher's 转换要求: `tidy` changes a copy of the current content and says what it did. */
  async tidyDocument<T>(candidate: string, expectedRevision: string | undefined, tidy: (document: ChalkLeeDocument) => T) {
    let outcome: T | undefined;
    const result = await this.updateDocument(candidate, expectedRevision, document => { const next = structuredClone(document); outcome = tidy(next); return next; }, [], "content");
    return { ...result, outcome: outcome as T };
  }
  openDocuments() { return (this.options.editors?.paths() ?? []).filter(file => !isLayoutSamplePath(file)); }
  /**
   * Renames tags on every question of a ChalkLee, sub-questions included; several names may become one. Returns each
   * changed question's tags before and after, so the change can be put back.
   */
  async renameTags(candidate: string, names: ReadonlyMap<string, string>) {
    const changes: TagChange[] = [], ids: string[] = [];
    // The ids fill in as the patch runs, before the open editor replaces those questions.
    const result = await this.updateDocument(candidate, undefined, document => {
      for (const { id, node } of agentQuestionInventory(document)) {
        const before: string[] = Array.isArray(node.attrs.tags) ? node.attrs.tags : [];
        if (!before.some(tag => names.has(tag))) continue;
        const after = [...new Set(before.map(tag => names.get(tag) ?? tag))];
        (node.attrs as { tags?: string[] }).tags = after;
        changes.push({ questionId: id, before: [...before], after });
        ids.push(id);
      }
      return document;
    }, ids);
    return { ...result, changes };
  }
  /** Add the matches for one revision in a single undoable edit, without changing any other attribute. */
  async appendQuestionTags(candidate: string, revision: string, additions: ReadonlyMap<string, string[]>) {
    const changes: TagChange[] = [], ids: string[] = [];
    const result = await this.updateDocument(candidate, revision, document => {
      for (const { id, node } of agentQuestionInventory(document)) {
        const tags = additions.get(id);
        if (!tags?.length) continue;
        const before = node.attrs.tags ?? [];
        const after = [...new Set([...before, ...tags])];
        if (after.length === before.length) continue;
        node.attrs.tags = after;
        changes.push({ questionId: id, before: [...before], after });
        ids.push(id);
      }
      return document;
    }, ids);
    return { ...result, changes };
  }

  /** Puts back tags {@link renameTags} changed, on questions that still have them as it left them; returns the ids left alone. */
  async restoreTags(candidate: string, changes: readonly TagChange[]) {
    const kept: string[] = [], ids: string[] = [];
    const result = await this.updateDocument(candidate, undefined, document => {
      const questions = new Map(agentQuestionInventory(document).map(question => [question.id, question.node]));
      for (const change of changes) {
        const node = questions.get(change.questionId);
        const current: string[] = Array.isArray(node?.attrs.tags) ? node!.attrs.tags as string[] : [];
        if (!node || current.join("\u0000") !== change.after.join("\u0000")) { kept.push(change.questionId); continue; }
        if (change.before.length) (node.attrs as { tags?: string[] }).tags = [...change.before];
        else delete (node.attrs as { tags?: string[] }).tags;
        ids.push(change.questionId);
      }
      return document;
    }, ids);
    return { ...result, kept };
  }
  /**
   * A library edit on one copy of a question, worked out against what the paper holds now (an open
   * paper's unsaved state included). Returns the attributes before and after, or null when the copy
   * already read as asked.
   */
  async changeQuestionAttributes(edit: QuestionCopyEdit): Promise<QuestionAttributeChange | null> {
    const { changes, missing } = await this.changeQuestionsAttributes(edit.path, [edit]);
    // Another copy gone since the index read it has nothing left to bring in line.
    if (missing.length && "set" in edit) throw new Error("题目已不存在，请重新搜索。");
    return changes[0] ?? null;
  }
  /** Library edits to several questions of one paper, written once; the ones gone from it are `missing`, the others still change. */
  async changeQuestionsAttributes(path: string, edits: readonly QuestionCopyEdit[]): Promise<{ changes: QuestionAttributeChange[]; missing: string[] }> {
    const changes: Array<Omit<QuestionAttributeChange, "path">> = [], missing: string[] = [];
    const result = await this.updateDocument(path, undefined, document => {
      const nodes = new Map(agentQuestionInventory(document).map(question => [question.id, question.node]));
      const patches: Array<{ questionId: string; patch: { attrs: QuestionAttributePatch } }> = [];
      for (const edit of edits) {
        const node = nodes.get(edit.questionId);
        if (!node) { missing.push(edit.questionId); continue; }
        // A 题类 named is this document's kind of that name, or a kind of its own named so, written into its styles.
        const named = "set" in edit ? questionCategoryByName(document, edit.set) : null;
        if (named) document = named.document;
        const attrs = questionCopyPatch(named ? { ...edit, set: named.set } : edit, questionAttributeValues(node.attrs));
        if (Object.keys(attrs).length) patches.push({ questionId: edit.questionId, patch: { attrs } });
      }
      const patched = withQuestionPatches(document, patches);
      const after = new Map(agentQuestionInventory(patched).map(question => [question.id, question.node]));
      for (const { questionId, patch: { attrs } } of patches) {
        const was = nodes.get(questionId)!.attrs, now = after.get(questionId)!.attrs;
        const change = { before: questionAttributesOf(questionAttributeValues(was), attrs), after: questionAttributesOf(questionAttributeValues(now), attrs) };
        if (JSON.stringify(change.before) === JSON.stringify(change.after)) continue;
        const gaveWay = {
          ...(was.number?.mode === "fixed" && now.number?.mode === "auto" ? { number: was.number } : {}),
          ...(was.ownLook && !now.ownLook ? { ownLook: was.ownLook } : {})
        };
        changes.push({ questionId, ...change, ...(Object.keys(gaveWay).length ? { gaveWay } : {}) });
      }
      return patched;
    }, edits.map(edit => edit.questionId));
    return { changes: result.saved ? changes.map(change => ({ ...change, path: result.path })) : [], missing };
  }
  /** Puts back what {@link changeQuestionsAttributes} changed on one paper, written once; a question whose attributes changed again since keeps them. */
  async restoreQuestionsAttributes(path: string, changes: readonly QuestionAttributeChange[]) {
    const kept: string[] = [];
    const result = await this.updateDocument(path, undefined, document => {
      const nodes = new Map(agentQuestionInventory(document).map(question => [question.id, question.node]));
      return withQuestionPatches(document, changes.flatMap(({ questionId, before, after, gaveWay }) => {
        const attrs = nodes.get(questionId)?.attrs;
        if (!attrs || JSON.stringify(questionAttributesOf(questionAttributeValues(attrs), after)) !== JSON.stringify(after)) { kept.push(questionId); return []; }
        // A number or a look the teacher has given the question since stays.
        return [{ questionId, patch: { attrs: {
          ...before, ...(gaveWay?.number && attrs.number?.mode === "auto" ? { number: gaveWay.number } : {}), ...(gaveWay?.ownLook && !attrs.ownLook ? { ownLook: gaveWay.ownLook } : {})
        } } }];
      }));
    }, changes.map(change => change.questionId));
    return { ...result, kept };
  }
  /**
   * Marks a ChalkLee's knowledge as `next` works it out from what the paper holds now, an open paper's unsaved state
   * included; marks on blocks gone since are left out. Returns the marks before and after, or null when nothing
   * changed. An open paper takes it as one step it can undo.
   */
  async changeKnowledgeMarks(candidate: string, next: (document: ChalkLeeDocument) => KnowledgeMarkState | null, notice?: string): Promise<KnowledgeMarkChange | null> {
    const found: { before?: KnowledgeMarkState; after?: KnowledgeMarkState } = {};
    const result = await this.updateDocument(candidate, undefined, document => {
      const wanted = next(document);
      if (!wanted) return document;
      const ids = new Set(document.content.content.map(node => node.attrs.id));
      const after: KnowledgeMarkState = { marked: wanted.marked, marks: Object.fromEntries(Object.entries(wanted.marks).filter(([id]) => ids.has(id))) };
      const before = knowledgeMarkState(document);
      if (sameKnowledgeMarks(before, after)) return document;
      Object.assign(found, { before, after });
      return withKnowledgeMarks(document, after);
    }, [], "document", [], notice ? { notice } : {});
    return result.saved && found.after ? { path: result.path, before: found.before!, after: found.after } : null;
  }
  /** Puts back what {@link changeKnowledgeMarks} changed, unless the marks have changed since; then they are kept. */
  async restoreKnowledgeMarks(change: KnowledgeMarkChange) {
    const left = { kept: false };
    const result = await this.updateDocument(change.path, undefined, document => {
      if (!sameKnowledgeMarks(knowledgeMarkState(document), change.after)) { left.kept = true; return document; }
      return withKnowledgeMarks(document, change.before);
    }, [], "document");
    return { ...result, kept: left.kept };
  }
  /** Each picture's hash in a saved document, so a copy's pictures can be recognized by what they show. */
  private async assetHashes(candidate: string): Promise<Map<string, string>> {
    const { manifest } = await readChalkLeeArchiveMetadata(await readFile((await this.entry(candidate)).path));
    return new Map(manifest.assets.map(asset => [asset.id, asset.sha256]));
  }
  /** A question's pictures as its document holds them now, unsaved ones included. */
  private async questionAssets(candidate: string, questionId: string): Promise<QuestionPicture[]> {
    const current = await this.run(() => this.currentDocument(candidate, undefined, true));
    const node = agentQuestionInventory(current.document).find(question => question.id === questionId)?.node as QuestionContentNode | undefined;
    return node ? picturesOf(current, questionAssetIds(node)) : [];
  }
  /** A question as its document holds it now, unsaved edits included, with how many documents an edit to it reaches. */
  readQuestionForEdit(candidate: string, questionId: string, copies: ReadonlyArray<{ path: string; questionId: string }> = []) {
    return this.run(async (): Promise<QuestionForEdit> => {
      const current = await this.currentDocument(candidate, undefined, true);
      const found = agentQuestionInventory(current.document).find(question => question.id === questionId);
      if (!found) throw new Error("题目已不存在，请重新搜索。");
      const node = structuredClone(found.node) as QuestionContentNode;
      const assets = picturesOf(current, questionAssetIds(node))
        .map(({ data, ...picture }) => ({ ...picture, data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer }));
      const hashes = new Map(current.archive.manifest.assets.map(asset => [asset.id, asset.sha256]));
      const face = questionFaceKey(node, hashes);
      let syncPapers = 1;
      for (const copy of copies) {
        if (copy.path === current.info.path && copy.questionId === questionId) continue;
        try {
          const other = await this.currentDocument(copy.path);
          const otherNode = agentQuestionInventory(other.document).find(question => question.id === copy.questionId)?.node;
          const otherHashes = new Map(other.archive.manifest.assets.map(asset => [asset.id, asset.sha256]));
          if (face && otherNode && questionFaceKey(otherNode as QuestionContentNode, otherHashes) === face) syncPapers++;
        } catch { /* A copy that cannot be read is reported when saving. */ }
      }
      const { provenance: _provenance, ...shell } = current.document;
      return { path: current.info.path, questionId, node, assets, syncPapers,
        document: { ...shell, content: { ...current.document.content, content: [found.node] } } as ChalkLeeDocument };
    });
  }
  /** Reads a question's saved/in-editor node together with its document's asset sha256 map. */
  async readQuestionWithHashes(candidate: string, questionId: string): Promise<{ path: string; node: QuestionContentNode; hashes: ReadonlyMap<string, string> } | null> {
    const current = await this.run(() => this.currentDocument(candidate));
    const node = agentQuestionInventory(current.document).find(question => question.id === questionId)?.node as QuestionContentNode | undefined;
    if (!node) return null;
    return { path: current.info.path, node: structuredClone(node), hashes: await this.assetHashes(current.info.path) };
  }
  /** Reads a document's asset sha256 map by asset id. */
  readAssetHashes(candidate: string): Promise<ReadonlyMap<string, string>> {
    return this.assetHashes(candidate);
  }
  /**
   * Syncs one question's edit (already saved on `sourcePath`) to copies in other documents that still read the same.
   * Used both by library card edits and by batch answer filling so empty copies get the new answers too.
   */
  async syncQuestionCopies(
    sourcePath: string,
    questionId: string,
    before: QuestionContentNode,
    after: QuestionContentNode,
    copies: ReadonlyArray<{ path: string; questionId: string }>,
    earlierHashes: QuestionAssetHashes = new Map()
  ) {
    // Saving leaves out pictures the edit took out, so what `before` showed is known from before saving.
    const sourceHashes = new Map([...earlierHashes, ...await this.assetHashes(sourcePath)]);
    const changes: QuestionContentChange[] = [], different: string[] = [], failed: string[] = [];
    let error: string | null = null;
    if (questionContentKey(before, sourceHashes) === questionContentKey(after, sourceHashes)
      || onlyPictureLayoutChanged([before], [after], sourceHashes)) return { changes, different, failed, error };
    // A picture the edit brought, such as a cropped or new one, goes to each copy from the edited document.
    let sourcePictures: Promise<QuestionPicture[]> | null = null;
    const pictureOf = async (id: string) => (await (sourcePictures ??= this.questionAssets(sourcePath, questionId))).find(picture => picture.id === id);
    const others = copies.filter(copy => !(copy.path === sourcePath && copy.questionId === questionId));
    for (const [index, copy] of others.entries()) {
      try {
        const copyHashes = await this.assetHashes(copy.path);
        // What the copy shows now: its pictures are kept for undoing, and the edit may need to bring others.
        const current = await this.run(() => this.currentDocument(copy.path, undefined, true));
        const planned = agentQuestionInventory(current.document).find(question => question.id === copy.questionId)?.node as QuestionContentNode | undefined;
        const kept = planned ? picturesOf(current, questionAssetIds(planned)) : [];
        const brought: QuestionPicture[] = [];
        for (const { source } of planned ? questionCopyWithEdit(before, after, planned, sourceHashes, copyHashes)?.pictures ?? [] : []) {
          const picture = await pictureOf(source);
          if (picture) brought.push(picture);
        }
        const found: { change?: ReturnType<typeof replaceCardQuestion>; partial?: boolean; apart?: boolean } = {};
        // Filled while the copy is changed, before the document is written.
        const offered: QuestionPicture[] = [];
        const result = await this.updateDocument(copy.path, undefined, document => {
          const node = agentQuestionInventory(document).find(question => question.id === copy.questionId)?.node as QuestionContentNode | undefined;
          const merged = node ? questionCopyWithEdit(before, after, node, sourceHashes, copyHashes) : null;
          const pictures = merged?.pictures.map(({ source, id }) => {
            const picture = brought.find(candidate => candidate.id === source);
            return picture && { id, mediaType: picture.mediaType, path: questionPicturePath(id, picture.mediaType), data: picture.data };
          }) ?? [];
          // Without a picture it needs, the copy is left as it is rather than shown with a missing one.
          if (!node || !merged || pictures.some(picture => !picture)) { found.apart = true; return document; }
          found.change = replaceCardQuestion(document, node, merged.node, kept);
          found.partial = merged.partial;
          offered.push(...pictures as QuestionPicture[]);
          return document;
        }, [copy.questionId], undefined, offered);
        if (found.apart || found.partial) different.push(questionPaperName(copy.path));
        if (result.saved && found.change) changes.push({ path: result.path, questionId: copy.questionId, ...found.change });
      } catch (reason) {
        failed.push(...others.slice(index).map(other => questionPaperName(other.path)));
        error = reason instanceof Error ? reason.message : String(reason);
        break;
      }
    }
    return { changes, different, failed, error };
  }
  /**
   * A question edited in the library, saved to its own document and then to the copies that read the same. A failure
   * on the edited document changes nothing; a later one keeps what was saved and names the documents left out.
   */
  async saveQuestionContent(edit: { path: string; questionId: string; before: QuestionContentNode; after: QuestionContentNode }, copies: ReadonlyArray<{ path: string; questionId: string }>,
    pictures: ReadonlyArray<Omit<QuestionPicture, "path">> = []) {
    const sourceHashes = await this.assetHashes(edit.path);
    const changes: QuestionContentChange[] = [];
    const own: { change?: ReturnType<typeof replaceCardQuestion> } = {};
    // Pictures the edit takes out are left out of the saved document, so undoing needs them from before.
    const kept = [...questionAssetIds(edit.before)].some(id => !questionAssetIds(edit.after).has(id)) ? await this.questionAssets(edit.path, edit.questionId) : [];
    // New pictures, cropped or put in on the card, join the document's own.
    const used = questionAssetIds(edit.after);
    const offered = pictures.filter(picture => used.has(picture.id)).map(picture => ({ ...picture, path: questionPicturePath(picture.id, picture.mediaType) }));
    const saved = await this.updateDocument(edit.path, undefined, document => {
      const node = agentQuestionInventory(document).find(question => question.id === edit.questionId)?.node as QuestionContentNode | undefined;
      if (!node) throw new Error("题目已不存在，请重新搜索。");
      if (questionContentKey(node, sourceHashes) !== questionContentKey(edit.before, sourceHashes)) throw new Error("这道题已在别处修改，请重新打开编辑。");
      own.change = replaceCardQuestion(document, node, editedQuestionNode(node, edit.after), kept);
      return document;
    }, [edit.questionId], undefined, offered);
    if (saved.saved && own.change) changes.push({ path: saved.path, questionId: edit.questionId, ...own.change });
    // A picture resized or moved is this document's layout; with the content as it was, no copy has anything to take.
    const synced = await this.syncQuestionCopies(saved.path, edit.questionId, edit.before, edit.after, copies, sourceHashes);
    return { changes: [...changes, ...synced.changes], different: synced.different, failed: synced.failed, error: synced.error };
  }
  /** Clears `origin: "ai"` on one question and on copies carrying the same AI-written solution, undoable as a content edit. */
  async confirmQuestionAiSolutions(target: { path: string; questionId: string }, copies: ReadonlyArray<{ path: string; questionId: string }>) {
    const current = await this.run(() => this.currentDocument(target.path));
    const node = agentQuestionInventory(current.document).find(question => question.id === target.questionId)?.node as QuestionContentNode | undefined;
    if (!node) throw new Error("题目已不存在，请重新搜索。");
    const after = clearQuestionAiOrigin(node);
    if (!after) return { changes: [] as QuestionContentChange[], different: [] as string[], failed: [] as string[], error: null as string | null };
    return this.saveQuestionContent({ path: current.info.path, questionId: target.questionId, before: structuredClone(node), after }, copies);
  }
  /** Puts back what {@link saveQuestionContent} wrote, unless the question's content has changed since; then it is kept. */
  async restoreQuestionContent(change: QuestionContentChange) {
    const hashes = await this.assetHashes(change.path);
    const left = { kept: false };
    const result = await this.updateDocument(change.path, undefined, document => {
      const node = agentQuestionInventory(document).find(question => question.id === change.questionId)?.node as QuestionContentNode | undefined;
      if (!node || questionContentKey(node, hashes) !== questionContentKey(change.after, hashes)) { left.kept = true; return document; }
      // Tags, difficulty and score may have been changed since; only the content goes back.
      node.content = structuredClone(change.before.content);
      restoreCardAnchors(document, change.anchors);
      return document;
    }, [change.questionId], undefined, change.pictures ?? []);
    return { ...result, kept: left.kept };
  }
  /** A piece of knowledge as its document holds it now, unsaved edits included, with how many documents an edit to it reaches. */
  readKnowledgeForEdit(candidate: string, knowledgeId: string, copies: ReadonlyArray<KnowledgeCopy> = []) {
    return this.run(async (): Promise<KnowledgeForEdit> => {
      const entry = await this.entry(candidate);
      const current = await this.currentDocument(entry.path, undefined, true);
      const target = knowledgeEditTarget(current.document, relativeTo(entry), knowledgeId);
      if (!target) throw new Error("这段知识已不存在，可能已被修改或删除，请重新搜索。");
      const nodes = structuredClone(target.shown);
      const assets = picturesOf(current, blockAssetIds(nodes))
        .map(({ data, ...picture }) => ({ ...picture, data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer }));
      const hashes = new Map(current.archive.manifest.assets.map(asset => [asset.id, asset.sha256]));
      const key = knowledgeContentKey(target.blocks, hashes);
      let syncPapers = 1;
      for (const copy of copies) {
        if (copy.path === current.info.path && copy.knowledgeId === knowledgeId) continue;
        try {
          const other = await this.currentDocument(copy.path);
          const found = knowledgeEditTarget(other.document, copy.relativePath, copy.knowledgeId);
          if (found && knowledgeContentKey(found.blocks, new Map(other.archive.manifest.assets.map(asset => [asset.id, asset.sha256]))) === key) syncPapers++;
        } catch { /* A copy that cannot be read is reported when saving. */ }
      }
      const { provenance: _provenance, ...shell } = current.document;
      return { path: current.info.path, knowledgeId, nodes, key, assets, syncPapers,
        document: { ...shell, content: { ...current.document.content, content: nodes } } as ChalkLeeDocument };
    });
  }
  /**
   * A piece of knowledge edited in the library, saved to its own document and then to the copies that read the same. A
   * failure on the edited document changes nothing; a later one keeps what was saved and names the documents left out.
   */
  async saveKnowledgeContent(edit: { path: string; knowledgeId: string; key: string; after: QuestionContentNode[] }, copies: ReadonlyArray<KnowledgeCopy>,
    pictures: ReadonlyArray<Omit<QuestionPicture, "path">> = []) {
    const entry = await this.run(() => this.entry(edit.path));
    const relativePath = relativeTo(entry);
    const sourceHashes = await this.assetHashes(entry.path);
    // Pictures the edit takes out are left out of the saved document, so undoing needs them from before.
    const opened = await this.run(() => this.currentDocument(entry.path, undefined, true));
    const was = knowledgeEditTarget(opened.document, relativePath, edit.knowledgeId);
    const kept = was ? picturesOf(opened, blockAssetIds(was.blocks)) : [];
    const used = blockAssetIds(edit.after);
    const offered = pictures.filter(picture => used.has(picture.id)).map(picture => ({ ...picture, path: questionPicturePath(picture.id, picture.mediaType) }));
    const own: Partial<ReturnType<typeof withEditedKnowledge>> = {};
    const saved = await this.updateDocument(entry.path, undefined, document => {
      const target = knowledgeEditTarget(document, relativePath, edit.knowledgeId);
      if (!target) throw new Error("这段知识已不存在，可能已被修改或删除，请重新搜索。");
      if (knowledgeContentKey(target.blocks, sourceHashes) !== edit.key) throw new Error("这段知识已在别处修改，请重新打开编辑。");
      const result = withEditedKnowledge(document, relativePath, edit.knowledgeId, edit.after);
      Object.assign(own, { before: result.before, after: result.after, columnHistory: result.columnHistory, renamed: result.renamed, marks: result.marks, anchors: result.anchors, knowledgeId: result.knowledgeId });
      return result.document;
    }, [], "document", offered, { notice: "已修改知识，可撤销" });
    const changes: KnowledgeContentChange[] = [];
    if (saved.saved && own.before && own.after && own.marks) changes.push({ path: saved.path, before: own.before, after: own.after, columnHistory: own.columnHistory, marks: own.marks, anchors: own.anchors, ...picturesTakenOut(own.before, own.after, kept) });
    const different: string[] = [], failed: string[] = [];
    let error: string | null = null;
    const others = copies.filter(copy => !(copy.path === saved.path && copy.knowledgeId === edit.knowledgeId));
    if (own.before && own.after && others.length && knowledgeContentKey(own.before, sourceHashes) !== knowledgeContentKey(own.after, sourceHashes)
      && !onlyPictureLayoutChanged(own.before, own.after, sourceHashes)) {
      // Saving leaves out pictures the edit took out, so what `before` showed is known from before saving.
      const editedHashes = new Map([...sourceHashes, ...await this.assetHashes(saved.path)]);
      let sourcePictures: Promise<QuestionPicture[]> | null = null;
      const pictureOf = async (id: string) => (await (sourcePictures ??= this.run(async () => picturesOf(await this.currentDocument(saved.path, undefined, true), blockAssetIds(own.after!))))).find(picture => picture.id === id);
      const edited = { before: own.before, after: own.after, renamed: own.renamed === true };
      for (const [index, copy] of others.entries()) {
        try {
          const copyHashes = await this.assetHashes(copy.path);
          const current = await this.run(() => this.currentDocument(copy.path, undefined, true));
          const planned = knowledgeEditTarget(current.document, copy.relativePath, copy.knowledgeId);
          const copyKept = planned ? picturesOf(current, blockAssetIds(planned.blocks)) : [];
          const brought: QuestionPicture[] = [];
          for (const { source } of withKnowledgeCopyEdit(current.document, copy.relativePath, copy.knowledgeId, edited, editedHashes, copyHashes)?.pictures ?? []) {
            const picture = await pictureOf(source);
            if (picture) brought.push(picture);
          }
          const found: { result?: ReturnType<typeof withKnowledgeCopyEdit>; apart?: boolean } = {};
          const copyOffered: QuestionPicture[] = [];
          const result = await this.updateDocument(copy.path, undefined, document => {
            const merged = withKnowledgeCopyEdit(document, copy.relativePath, copy.knowledgeId, edited, editedHashes, copyHashes);
            const needed = merged?.pictures.map(({ source, id }) => {
              const picture = brought.find(candidate => candidate.id === source);
              return picture && { id, mediaType: picture.mediaType, path: questionPicturePath(id, picture.mediaType), data: picture.data };
            }) ?? [];
            // Without a picture it needs, the copy is left as it is rather than shown with a missing one.
            if (!merged || needed.some(picture => !picture)) { found.apart = true; return document; }
            copyOffered.push(...needed as QuestionPicture[]);
            found.result = merged;
            return merged.document;
          }, [], "document", copyOffered, { notice: "已修改知识，可撤销" });
          if (found.apart) different.push(questionPaperName(copy.path));
          else if (result.saved && found.result) changes.push({ path: result.path, before: found.result.before, after: found.result.after, columnHistory: found.result.columnHistory, marks: found.result.marks, anchors: found.result.anchors, ...picturesTakenOut(found.result.before, found.result.after, copyKept) });
        } catch (reason) {
          failed.push(...others.slice(index).map(other => questionPaperName(other.path)));
          error = reason instanceof Error ? reason.message : String(reason);
          break;
        }
      }
    }
    return { changes, different, failed, error, knowledgeId: own.knowledgeId ?? edit.knowledgeId };
  }
  /** Puts back what {@link saveKnowledgeContent} wrote, unless the piece or its document's knowledge has changed since; then it is kept. */
  async restoreKnowledgeContent(change: KnowledgeContentChange) {
    const hashes = await this.assetHashes(change.path);
    const left = { kept: false };
    const result = await this.updateDocument(change.path, undefined, document => {
      const restored = withKnowledgeEditUndone(document, change, hashes);
      if (!restored) { left.kept = true; return document; }
      return restored;
    }, [], "document", change.pictures ?? [], { notice: "已撤销对知识的修改" });
    return { ...result, kept: left.kept };
  }
  readStyle(candidate: string) {
    return this.run(async () => {
      const current = await this.currentDocument(candidate);
      const { appearance } = current.document;
      const layouts = await this.options.layouts?.list().catch(() => []) ?? [], css = appearance.design?.css;
      const { parent: template } = await this.templateOf(current.document).catch(() => ({ parent: undefined }));
      const designed = agentDesignedLooks(current.document, ["h1", "h2", "h3", "h4", "h5", "h6", "solutions", "tables", "subNumbers", ...chalkLeeKindsOfQuestion(appearance.styles, chalkLeeUsedClasses(current.document)).map(category => `number.${category}`)]);
      const inUse = (target: string) => designed[target]?.find(look => look.current)?.name ?? null;
      return { path: current.info.path, revision: current.revision, source: current.source, design: appearance.design ?? null,
        page: appearance.page, body: appearance.body,
        paragraphStyles: Object.fromEntries(Object.entries(appearance.styles?.paragraphs ?? {}).map(([key, style]) => [key, style.look])),
        // Every kind of question the paper has, by name: what it prints and how it looks is written to its number.
        classes: Object.fromEntries(chalkLeeKindsOfQuestion(appearance.styles, chalkLeeUsedClasses(current.document)).map(category => {
          const { kind: _kind, ...settings } = appearance.styles?.categories?.[String(category)] ?? {};
          const own = chalkLeeClassSolutionPreset(css, category), style = template && chalkLeeClassStyleOf({ table: appearance.styles, css: css ?? "", boxStyles: appearance.boxStyles ?? {} }, category,
            { table: template.styles, css: template.design?.css ?? "", boxStyles: template.boxStyles ?? {} });
          return [category, { name: chalkLeeCategoryName(appearance.styles, category), ...(style ? { look: chalkLeeClassStyleName(template.styles, style.from), ...(style.changes.length ? { changed: true } : {}) } : {}),
            ...(own !== "document" ? { solutionLook: own?.name ?? "自定义" } : {}), ...settings }];
        })),
        // The template the document is in and the styles it offers a kind of question; what it is in by name, null where it was written by hand.
        template: template ? { name: template.name, classes: agentTemplateClasses(template) } : null,
        headingLook: chalkLeeCurrentHeadingPreset(css)?.name ?? Object.fromEntries([1, 2, 3, 4].map(level => [`h${level}`, chalkLeeCurrentHeadingLevelPreset(css, level)?.name ?? inUse(`h${level}`)])),
        solutionLook: chalkLeeCurrentSolutionPreset(css)?.name ?? inUse("solutions"),
        // 本文档: the looks the document's own CSS drew, to go back to by name.
        ...(Object.keys(designed).length ? { designedLooks: Object.fromEntries(Object.entries(designed).map(([target, looks]) => [target, looks.map(look => look.name)])) } : {}), kinds: agentBlockKinds(current.document),
        boxStyles: appearance.boxStyles ?? {}, boxStyleRef: appearance.defaults.boxStyleRef ?? null,
        questionStyles: appearance.questionStyles, questionStyleRef: appearance.defaults.questionStyleRef,
        headerFooter: appearance.headerFooter ?? null, headingNumbering: appearance.headingNumbering ?? null, questionNumbering: appearance.questionNumbering ?? null,
        cover: appearance.cover ?? null, tableOfContents: appearance.tableOfContents ?? null,
        // The seal and watermark are read as their settings below, what is in 装饰 by name and setting, not as drawings.
        pageDecorations: (appearance.pageDecorations ?? []).filter(item => !isChalkLeeSeal(item) && !isChalkLeeWatermark(item) && !isChalkLeePagePicture(item) && chalkLeeDecorationPresetOf(item) === null),
        decorations: agentDecorationsOn(current.document).map(({ index: _index, ...item }) => item),
        coverArea: (({ width, height }) => ({ widthPt: Math.round(width * 10) / 10, heightPt: Math.round(height * 10) / 10 }))(chalkLeePageSize(appearance.page)),
        decorationAreas: Object.fromEntries((["left", "right", "content", "page"] as const).map(place => {
          const area = chalkLeePageDecorationArea(appearance.page, place);
          return [place, { widthPt: Math.round(area.width * 10) / 10, heightPt: Math.round(area.height * 10) / 10 }];
        })),
        // Where the header and footer words stand on a right-hand page, for a band drawn under them; when odd and even
        // pages differ, on a left-hand page as well.
        runningLines: (({ page }) => ({
          header: chalkLeeRunningLineBox(page, chalkLeeHeaderFooter(appearance), "header"), footer: chalkLeeRunningLineBox(page, chalkLeeHeaderFooter(appearance), "footer"),
          ...page.differentOddEven ? { evenHeader: chalkLeeRunningLineBox(page, chalkLeeHeaderFooter(appearance), "header", 2), evenFooter: chalkLeeRunningLineBox(page, chalkLeeHeaderFooter(appearance), "footer", 2) } : {}
        }))(appearance),
        layouts: layouts.map(layout => ({ name: layout.name, builtIn: layout.builtIn })),
        palette: chalkLeePaletteOf(appearance.design?.css)?.name ?? null, palettes: CHALKLEE_PALETTES.map(palette => palette.name),
        ...(({ seal, watermark }) => ({ sealLine: seal, watermark }))(chalkLeePaperMarks(appearance.pageDecorations)),
        metadata: { year: current.document.metadata.year ?? null, grade: current.document.metadata.grade ?? null, region: current.document.metadata.region ?? null, subject: current.document.metadata.subject ?? null, note: documentNote(current.document.metadata.note), citation: current.document.metadata.citation ?? null },
        hidePageDecorations: appearance.hidePageDecorations === true,
        hideCitations: appearance.hideCitations === true, citationStyle: appearance.citationStyle ?? null, answerBracket: appearance.answerBracket ?? "stem", answerBracketWidth: appearance.answerBracketWidth ?? null, answersInStem: appearance.answersInStem ?? null, solutionLabels: appearance.solutionLabels ?? null, strongStyle: appearance.styles?.strong ?? null, mathFont: appearance.mathFont ?? "own", mathLine: appearance.mathLine ?? "own", answerSpaceStyle: appearance.answerSpaceStyle ?? null, answerSpaceAmount: appearance.answerSpaceAmount ?? "normal", tableStyle: appearance.tableStyle ?? null, pictureAlign: appearance.pictureAlign ?? null, tableAlign: appearance.tableAlign ?? null, showDifficulty: appearance.showDifficulty === true, difficultyStyle: appearance.difficultyStyle ?? null,
        ownStyleItems: chalkLeeOwnAppearanceItems(appearance), guide: AGENT_DESIGN_GUIDE };
    });
  }
  /** The template a document is in, in its colours, whose looks one saved from the document keeps. */
  private async templateOf(document: ChalkLeeDocument): Promise<{ parent?: ChalkLeeLayout }> {
    const name = chalkLeeLayoutName(document), template = name ? await this.options.layouts?.find(name) : undefined;
    return template ? { parent: chalkLeeTemplateInPalette(template, chalkLeePaletteOf(document.appearance.design?.css)) } : {};
  }
  /** That template, for the document at a path. */
  private async templateOn(candidate: string) {
    return (await this.templateOf((await this.run(() => this.currentDocument(candidate))).document)).parent;
  }
  async updateStyle(candidate: string, expectedRevision: string | undefined, patch: AgentDesignPatch, layout?: { name: string } | { from: string }, saveLayoutAs?: string) {
    let resolved: ChalkLeeLayout | undefined;
    if (layout && "name" in layout) {
      resolved = await this.options.layouts?.find(layout.name) ?? undefined;
      if (!resolved) throw new Error(`没有名为“${layout.name}”的模板，请用 document_style_read 查看可用的模板。`);
    } else if (layout) {
      const source = await this.run(() => this.currentDocument(layout.from));
      resolved = chalkLeeLayoutFromDocument(source.document, chalkLeeLayoutName(source.document) ?? path.basename(source.info.path).replace(/\.chalklee$/i, ""), await this.templateOf(source.document));
    }
    // The template the document is in, whose body text it leaves as 无 or another template does.
    let previous: ChalkLeeLayout | undefined;
    if ((resolved || patch.palette !== undefined) && this.options.layouts) {
      const current = await this.run(() => this.currentDocument(candidate));
      const name = chalkLeeLayoutName(current.document);
      previous = name ? await this.options.layouts.find(name) ?? undefined : undefined;
      // Another template by name takes the colours the document was given, as in the app; one taken from a file comes in that file's.
      if (resolved && layout && "name" in layout && patch.palette === undefined) resolved = chalkLeeTemplateInPalette(resolved, chalkLeePaletteOf(current.document.appearance.design?.css));
    }
    // A new layout can give boxes other styles, and a changed question style respaces its questions: the edit then
    // covers the content as well as the look. So does what is written to the questions and blocks themselves, and
    // automatic numbers, which typed ones give way to.
    const classes = Object.values(patch.classes ?? {});
    const content = Boolean(resolved || patch.questionStyles || patch.optionLayout || patch.kinds || patch.headingLook || patch.headingNumbering || patch.pictureAlign || patch.tableAlign || classes.some(change => change?.remove || change?.optionLayout));
    const template = !resolved && (patch.kinds || patch.tableOfContents || classes.some(change => change?.look !== undefined)) ? await this.templateOn(candidate) : undefined;
    let hasQuestions = false;
    const change = Object.keys(patch).length || resolved
      ? await this.updateDocument(candidate, expectedRevision, document => {
        const styled = patchAgentDesign(document, { ...patch, ...(resolved ? { layout: resolved } : {}), ...(previous ? { previousLayout: previous } : {}), ...(template ? { template } : {}) });
        hasQuestions = !isLayoutSamplePath(candidate) && styled.content.content.some(block => block.type === "question" || block.type === "questionGroup"
          || block.type === "box" && block.content.some(child => child.type === "question" || child.type === "questionGroup"));
        return styled;
      }, [], content ? "document" : "appearance")
      : null;
    const changed = change && { ...change, hasQuestions };
    if (!saveLayoutAs) {
      if (!changed) throw new Error("请提供要修改的样式，或用 saveLayoutAs 保存当前样式。");
      return changed;
    }
    // The teacher's own layout: this document's look under a name, for any later paper.
    if (!this.options.layouts) throw new Error("当前应用不能保存模板。");
    const current = await this.run(() => this.currentDocument(candidate));
    await this.options.layouts.save(chalkLeeLayoutFromDocument(current.document, saveLayoutAs, await this.templateOf(current.document)));
    return { ...(changed ?? { path: current.info.path, revision: current.revision, saved: false, changed: false, updatedQuestionIds: [] }), savedLayout: saveLayoutAs.trim() };
  }
  previewDocument(candidate: string, pages?: number[], expectedRevision?: string, signal?: AbortSignal, measure = false, version?: PaperVersion) {
    return this.run(async () => {
      if (pages && (pages.length < 1 || pages.length > 3 || pages.some(p => !Number.isInteger(p) || p < 1))) throw new Error("每次预览 1–3 页，页码从 1 开始。");
      const current = await this.currentDocument(candidate, undefined, true);
      if (expectedRevision && current.revision !== expectedRevision) throw new Error("文档版本已变化，请重新读取样式后预览。");
      if (!this.options.renderPreview) throw new Error("当前应用未启用文档渲染预览。");
      const assets = current.assets?.map(asset => ({ id: asset.id, path: asset.path, mediaType: asset.mediaType, data: new Uint8Array(Buffer.from(asset.dataBase64, "base64")) }))
        ?? current.archive.manifest.assets.map(asset => ({ ...asset, data: current.archive.assets[asset.id] }));
      const bytes = await createChalkLeeArchive(current.document, assets);
      const result = await this.options.renderPreview(bytes, pages, signal, measure, version);
      return { ...(result as object), path: current.info.path, revision: current.revision, source: current.source, previewUrl: this.options.editorUrl(current.info.path) };
    });
  }
  /** Pages of an original PDF, or native Word/Markdown text. */
  previewSource(candidate: string, pages?: number[], signal?: AbortSignal, measure = false) {
    return this.run(async () => {
      const info = await this.info(candidate);
      const data = (await readWorkspaceDocument(await this.options.workspace(), info.path)).data;
      if (isMarkdownKind(info.kind)) {
        const current = await this.currentMarkdown(candidate);
        const text = current.text;
        return { path: info.path, kind: info.kind, revision: current.revision, paragraphs: text.split(/\n\s*\n/).filter(part => part.trim()).length, text, truncated: false };
      }
      if (isLatexKind(info.kind)) {
        // The source as written: the conversion reads it the same way, and nothing here compiles it.
        const text = decodeLatexSource(new Uint8Array(data)).text;
        return { path: info.path, kind: info.kind, paragraphs: text.split(/\n\s*\n/).filter(part => part.trim()).length, text: text.slice(0, DOCX_TEXT_LIMIT), truncated: text.length > DOCX_TEXT_LIMIT };
      }
      if (info.kind === "doc" || info.kind === "wsd") {
        const document = info.kind === "wsd" ? parseWsd(new Uint8Array(data)) : await parseWord(new Uint8Array(data), { includeEquations: true });
        const paragraphs: string[] = [];
        const visit = (blocks: WordBlock[]) => {
          for (const block of blocks) {
            if (block.kind === "table") block.rows.forEach(row => row.forEach(cell => visit(cell.blocks)));
            else {
              const text = (block.marker ? block.marker + " " : "") + block.inlines.map(inline => inline.kind === "text" ? inline.text : inline.kind === "math" ? inline.latex ?? "[公式待核对]"
                : info.kind === "wsd" && inline.kind === "image" ? `[${inline.alt || "EE 插图"}]` : "").join("");
              if (text.trim()) paragraphs.push(text.trim());
            }
          }
        };
        document.sections.forEach(section => visit(section.blocks));
        const text = paragraphs.join("\n");
        return { path: info.path, kind: info.kind, paragraphs: paragraphs.length, text: text.slice(0, DOCX_TEXT_LIMIT), truncated: text.length > DOCX_TEXT_LIMIT, warnings: document.warnings };
      }
      if (info.kind === "docx") return { path: info.path, kind: info.kind, ...await docxText(new Uint8Array(data)) };
      if (info.kind !== "pdf") throw new Error("只能查看 PDF、DOC、DOCX、EE、LaTeX 或 Markdown 原稿。");
      if (pages && (pages.length < 1 || pages.length > 3 || pages.some(p => !Number.isInteger(p) || p < 1))) throw new Error("每次查看 1–3 页，页码从 1 开始。");
      if (!this.options.renderSource) throw new Error("当前应用未启用原稿预览。");
      const rendered = await (measure ? this.options.renderSource(new Uint8Array(data), pages ?? [1, 2, 3], signal, true) : this.options.renderSource(new Uint8Array(data), pages ?? [1, 2, 3], signal));
      if (pages?.some(page => page > rendered.count)) throw new Error(`原稿共 ${rendered.count} 页，请选择有效页码。`);
      return { path: info.path, kind: info.kind, pageCount: rendered.count, images: rendered.images };
    });
  }
  /** Reads pages of an original PDF with the OCR chosen in settings; the reading itself waits for no other tool. */
  async recognizeSource(candidate: string, pages?: number[], signal?: AbortSignal) {
    const recognize = this.options.recognizeSource;
    if (!recognize) throw new Error("当前应用未启用文字识别。");
    const { info, root, data } = await this.run(async () => {
      const info = await this.info(candidate);
      if (info.kind !== "pdf") throw new Error("文字识别只用于 PDF 原稿；DOC、DOCX、EE、LaTeX 和 Markdown 原稿的文字用 document_preview 读取。");
      const root = await this.options.workspace();
      return { info, root, data: new Uint8Array((await readWorkspaceDocument(root, info.path)).data) };
    });
    return { path: info.path, ...await recognize(data, pages, root, signal) };
  }
  /** Export current editor content next to the ChalkLee under a new name. */
  exportDocument(candidate: string, options: AgentExportOptions) {
    return this.run(async () => {
      const format = options.format ?? "pdf";
      const current = await this.currentDocument(candidate, undefined, true);
      const label = format === "wsd" ? "EE" : format === "docx" ? "Word" : "PDF";
      if (options.pages?.length && format !== "pdf") throw new Error(`${label} 由打开它的软件自行分页，不能按页导出。按页导出请选 PDF。`);
      const render = format === "wsd" ? this.options.renderWsd : format === "docx" ? this.options.renderDocx : this.options.renderPdf;
      if (!render) throw new Error(`当前应用未启用 ${label} 导出。`);
      const assets = current.assets?.map(asset => ({ id: asset.id, path: asset.path, mediaType: asset.mediaType, data: new Uint8Array(Buffer.from(asset.dataBase64, "base64")) }))
        ?? current.archive.manifest.assets.map(asset => ({ ...asset, data: current.archive.assets[asset.id] }));
      const studentWsd = format === "wsd" && !options.answers && !options.analysis;
      const bytes = await render(await createChalkLeeArchive(current.document, assets), { answers: options.answers, analysis: options.analysis,
        ...(studentWsd ? { version: "student" as const } : {}),
        ...(options.solutionPlacement ? { solutionPlacement: options.solutionPlacement } : {}),
        ...(options.pages?.length ? { pages: options.pages } : {}),
        answerSpace: options.answerSpace ?? outputAnswerSpaceByDefault(outputSolutionsPresent(current.document.content), options), notes: !studentWsd && options.notes === true,
        ...(options.aiMarks === false ? { aiMarks: false } : {}) });
      const base = path.basename(current.info.path, path.extname(current.info.path));
      const suffix = options.answers && options.analysis ? EXPORT_SUFFIX : !options.answers && !options.analysis ? "（学生版）" : options.answers ? "（无解析）" : "（无答案）";
      const name = workspaceEntryName((options.name ?? `${base}${suffix}`).replace(/\.(pdf|docx|wsd)$/i, ""), "directory");
      if (format === "wsd") {
        const { filePath } = await saveWsdExport(path.join(path.dirname(current.info.path), name + ".wsd"), bytes);
        this.options.changed(filePath, "added");
        return { path: filePath, source: current.info.path, bytes: bytes.byteLength };
      }
      for (let index = 1; index < 1000; index++) {
        // Never overwrite originals or earlier exports.
        const destination = path.join(path.dirname(current.info.path), `${name}${index > 1 ? `（${index}）` : ""}.${format}`);
        try { await writeFile(destination, bytes, { flag: "wx" }); }
        catch (error) { if ((error as NodeJS.ErrnoException).code === "EEXIST") continue; throw error; }
        this.options.changed(destination, "added");
        return { path: destination, source: current.info.path, bytes: bytes.byteLength };
      }
      throw new Error("同名文件过多，请指定文件名。");
    });
  }
  /** Removes a folder only while it is empty, e.g. one an organisation left behind. */
  removeEmptyFolder(candidate: string) {
    return this.run(async () => {
      const entry = await this.entry(candidate, true);
      if (entry.path === entry.root) throw new Error("不能删除工作区根目录。");
      // Finder and Explorer leave these behind in folders that look empty.
      const names = await readdir(entry.path);
      if (names.length && names.every(name => SYSTEM_LITTER.has(name))) await Promise.all(names.map(name => rm(path.join(entry.path, name), { force: true })));
      try { await rmdir(entry.path); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOTEMPTY" || (error as NodeJS.ErrnoException).code === "EEXIST") throw new Error(`“${entry.relativePath}”不是空文件夹。`); throw error; }
      this.options.changed(entry.path);
      return { path: entry.path };
    });
  }
  /** Without expectedRevision the edit applies to the current content, as an interactive edit would. */
  private updateDocument(candidate: string, expectedRevision: string | undefined, patch: (document: ChalkLeeDocument, manifest: ChalkLeeManifest) => ChalkLeeDocument, questionIds: string[], mutation?: "appearance" | "content" | "document", offered: ChalkLeeArchiveAssetInput[] = [],
    step: { notice?: string; ownStep?: boolean; onBefore?: (bytes: Uint8Array) => void } = {}) {
    return this.run(async () => {
      if (isLayoutSamplePath(candidate)) {
        if (mutation !== "appearance" && mutation !== "document") throw new Error("模板示例文档只用来预览样式，不能修改示例文字或题目；请用 document_style_update 调整样式。");
        const prepared = await this.options.editors?.prepare(candidate);
        try {
          if (!prepared?.snapshots.length) throw new Error("这个模板编辑窗口已关闭。");
          const current = await this.currentDocument(candidate, prepared.snapshots);
          if (expectedRevision !== undefined && current.revision !== expectedRevision) throw new Error("模板样式已变化，请重新读取样式后再修改。");
          const baseRevision = current.revision;
          const document = patch(current.document, current.archive.manifest);
          assertImportDocument(document, false, "这次修改");
          if (await agentDocumentRevision(document) === baseRevision) return { path: candidate, revision: baseRevision, saved: false, changed: false, updatedQuestionIds: [] };
          const issues = validateChalkLeeSemantics(normalizeChalkLeeDocument(document), current.archive.manifest);
          if (issues.length) throw new Error(`文档结构校验失败：${issues[0].message}`);
          prepared.assertLease();
          const group = step.ownStep ? undefined : this.options.editGroup;
          const syncWarnings = await prepared.commit(document, { modifiedAt: Date.now(), size: 0 }, questionIds, mutation, {
            ...(step.notice ? { notice: step.notice } : {}), ...(group ? { historyGroup: group } : {})
          });
          const revision = await agentDocumentRevision(document);
          return { path: candidate, revision, saved: false, changed: true, updatedQuestionIds: questionIds, ...(syncWarnings.length ? { syncWarnings } : {}) };
        } finally { await prepared?.release(); }
      }
      const entry = await this.entry(candidate);
      if (documentKind(entry.path) !== "chalklee") throw new Error("文档编辑仅支持 ChalkLee；PDF/DOC/DOCX/EE/LaTeX 请先转换，Markdown 用 html_update 修改。");
      const prepared = await this.options.editors?.prepare(entry.path);
      try {
        const current = await this.currentDocument(entry.path, prepared?.snapshots ?? []);
        if (expectedRevision !== undefined && current.revision !== expectedRevision) throw new Error("文档版本已变化，请重新读取题目或样式后再修改。");
        const baseRevision = current.revision;
        // A paper numbered 1, 2, 3… keeps following its order after the edit, as in the editor.
        const numbered = chalkLeeSequentialNumbersAsAuto(current.document);
        const unchangedRevision = numbered === current.document ? baseRevision : await agentDocumentRevision(numbered);
        // Questions added or removed by the edit keep a fixed-number excerpt (4, 5, 6…) continuous.
        const document = chalkLeeFixedNumberRunsAfterEdit(numbered, patch(numbered, current.archive.manifest));
        // Pictures and tables it brings in stand as the paper's settings say, as when put in by hand.
        alignNewAgentBlocks(numbered, document);
        assertImportDocument(document, false, "这次修改");
        if (await agentDocumentRevision(document) === unchangedRevision) return { path: entry.path, revision: baseRevision, saved: false, changed: false, updatedQuestionIds: [] };
        // Preserve submitted unsaved content and assets before making the agent's edit.
        const editorModifiedAt = await prepared?.save() ?? prepared?.snapshots[0]?.modifiedAt;
        const fresh = await readWorkspaceDocument(entry.root, entry.path);
        const archive = await readChalkLeeArchive(fresh.data);
        if (prepared?.snapshots.length) {
          // The editor's content is the base. A clean editor may hold a normalized form of the file,
          // so the disk only has to be the version the editor last loaded or saved.
          if (fresh.modifiedAt !== editorModifiedAt && await agentDocumentRevision(archive.document) !== baseRevision) throw new Error("保存后的文档版本已变化，请重新读取文档。");
        } else if (fresh.modifiedAt !== current.info.modifiedAt || await agentDocumentRevision(archive.document) !== baseRevision) {
          throw new Error("文件已被其他程序修改，请重新读取文档。");
        }
        document.metadata.updatedAt = new Date().toISOString();
        // Pictures the edit brings join the paper's resources; ones the paper still has are not added twice.
        const added = offered.filter(asset => !archive.manifest.assets.some(existing => existing.id === asset.id));
        const manifest = { ...archive.manifest, assets: [...archive.manifest.assets, ...added.map(asset => ({ id: asset.id, path: asset.path, mediaType: asset.mediaType, byteLength: asset.data.byteLength, sha256: "" }))] };
        // The written document, with every kind in the one vocabulary, is what must be valid.
        const assetIssues = validateChalkLeeSemantics(normalizeChalkLeeDocument(document), manifest);
        if (assetIssues.length) throw new Error(`文档结构校验失败：${assetIssues[0].message}`);
        // As when the teacher saves, pictures nothing refers to any more are left out. Undoing the edit brings its own.
        const bytes = await createChalkLeeArchive(document, chalkLeeUsedAssets(document, [...archive.manifest.assets.map(asset => ({ ...asset, data: archive.assets[asset.id] })), ...added]));
        if (await realpath(await this.options.workspace()) !== entry.root) throw new Error("工作区已切换，请重新读取文档。");
        prepared?.assertLease();
        // The paper as it was before the agent's edit stays available as a version.
        const saved = await writeWorkspaceDocument(entry.root, entry.path, Uint8Array.from(bytes).buffer, fresh.modifiedAt, this.options.version ?? { reason: "assistant", by: this.options.agentName?.() });
        const group = step.ownStep ? undefined : this.options.editGroup;
        const syncWarnings = await prepared?.commit(document, saved, questionIds, mutation, {
          ...(added.length ? { assets: added.map(asset => ({ id: asset.id, path: asset.path, mediaType: asset.mediaType, dataBase64: Buffer.from(asset.data).toString("base64") })) } : {}),
          ...(step.notice ? { notice: step.notice } : {}), ...(group ? { historyGroup: group } : {})
        }) ?? [];
        this.options.changed(entry.path, "changed");
        const revision = await agentDocumentRevision(document);
        step.onBefore?.(new Uint8Array(fresh.data));
        if (group) {
          // Something else changing the paper between this run's edits makes the run's own undo unsafe.
          this.undoneEdits.clear();
          const earlier = this.runEdits.get(entry.path);
          this.runEdits.set(entry.path, { name: path.relative(entry.root, entry.path).split(path.sep).join("/"), before: earlier?.before ?? new Uint8Array(fresh.data), revision,
            mixed: Boolean(earlier && (earlier.mixed || earlier.revision !== baseRevision)) });
        }
        return { path: entry.path, revision, saved: true, ...saved, updatedQuestionIds: questionIds,
          previewUrl: this.options.editorUrl(entry.path), ...(syncWarnings.length ? { syncWarnings } : {}) };
      } finally { await prepared?.release(); }
    });
  }
  importDocument(sourcePath: string, directory = ".", name?: string) {
    return this.run(async () => {
      const target = await this.entry(directory, true), source = await realpath(sourcePath), stats = await lstat(source), kind = documentKind(source);
      if (!stats.isFile() || !kind || stats.size > 100 * 1024 * 1024) throw new Error("请选择不超过 100 MB 的 PDF、Word、Markdown、HTML 或 ChalkLee 文件。");
      const bytes = await readFile(source);
      if (isMarkdownKind(kind)) readMarkdownSource(bytes);
      if (kind === "pdf" && bytes.subarray(0, 5).toString("ascii") !== "%PDF-") throw new Error("文件不是有效 PDF。");
      if (kind === "chalklee") await readChalkLeeArchive(bytes);
      if (kind === "docx") {
        const zip = await JSZip.loadAsync(bytes);
        if (!zip.file("[Content_Types].xml") || !zip.file("word/document.xml")) throw new Error("文件不是有效 DOCX。");
      }
      const base = workspaceEntryName((name ?? path.basename(source)).replace(/\.(pdf|docx?|wsd|tex|md|markdown|html?|chalklee)$/i, ""), "directory");
      for (let index = 0; index < 1000; index++) {
        const destination = path.join(target.path, `${base}${index ? `（导入 ${index + 1}）` : ""}.${kind}`);
        if (destination === source) return this.info(source);
        try { await writeFile(destination, bytes, { flag: "wx" }); this.options.changed(destination); return this.info(destination); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
      }
      throw new Error("同名副本过多，请调整文件名。");
    });
  }
}

/** Any number of questions patched, as many at a time as one edit takes. */
function withQuestionPatches(document: ChalkLeeDocument, patches: ReadonlyArray<{ questionId: string; patch: { attrs: object } }>): ChalkLeeDocument {
  for (let start = 0; start < patches.length; start += 30) document = patchAgentQuestions(document, patches.slice(start, start + 30) as AgentQuestionEdit[]);
  return document;
}

/** Pictures by asset id as a document holds them now: an open editor's unsaved ones first, then the saved ones. */
function picturesOf(current: { archive: { manifest: { assets: ReadonlyArray<{ id: string; path: string; mediaType: string }> }; assets: Record<string, Uint8Array> };
  assets?: ReadonlyArray<{ id: string; path: string; mediaType: string; dataBase64: string }> }, ids: ReadonlySet<string>): QuestionPicture[] {
  const live = new Map(current.assets?.map(asset => [asset.id, asset]));
  return [...ids].flatMap(id => {
    const liveAsset = live.get(id), saved = current.archive.manifest.assets.find(asset => asset.id === id);
    const data = liveAsset ? new Uint8Array(Buffer.from(liveAsset.dataBase64, "base64")) : saved ? current.archive.assets[id] : undefined;
    const described = liveAsset ?? saved;
    return data && described ? [{ id, path: described.path, mediaType: described.mediaType, data }] : [];
  });
}

/** Another document's copy of a piece of knowledge, as the library found it. */
type KnowledgeCopy = { path: string; relativePath: string; knowledgeId: string };
const relativeTo = (entry: { root: string; path: string }) => path.relative(entry.root, entry.path).split(path.sep).join("/");
const blockAssetIds = (blocks: readonly QuestionContentNode[]) => new Set(blocks.flatMap(block => [...questionAssetIds(block)]));
/** The pictures an edit took out of a piece of knowledge, for putting them back with it. */
function picturesTakenOut(before: readonly QuestionContentNode[], after: readonly QuestionContentNode[], pictures: readonly QuestionPicture[]): { pictures?: QuestionPicture[] } {
  const left = blockAssetIds(after);
  const gone = [...blockAssetIds(before)].filter(id => !left.has(id));
  const taken = pictures.filter(picture => gone.includes(picture.id));
  return taken.length ? { pictures: taken } : {};
}

/** The card and each matching copy keep their own content, source links and pictures for undo. */
function replaceCardQuestion(document: ChalkLeeDocument, node: QuestionContentNode, next: QuestionContentNode, pictures: readonly QuestionPicture[]) {
  const before = structuredClone(node), after = structuredClone(next);
  const anchors = editCardAnchors(document, [before], [after]);
  const replacement = structuredClone(after);
  node.attrs = replacement.attrs;
  node.content = replacement.content;
  return { before, after, anchors, ...picturesTakenOut([before], [after], pictures) };
}
