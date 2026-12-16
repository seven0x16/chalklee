import { ArrowUpRight, Award, BookOpen, ChevronDown, ChevronUp, FileText, Gauge, ListOrdered, ListTree, PenLine, Shapes, SlidersHorizontal, Tag } from "lucide-react";
import type { KnowledgeResult } from "../../../shared/questionBank/knowledge";
import { KNOWLEDGE_TITLE_MAX } from "../../../shared/questionBank/knowledgeMarks";
import { useEffect, useState } from "react";
import { CHALKLEE_DIFFICULTIES, CHALKLEE_QUESTION_CATEGORIES, chalkLeeQuestionNumberName, type ChalkLeeQuestionCategory } from "@chalklee/format";
import { isQuestionContextTag, QUESTION_DIFFICULTY_LABELS, questionContextOf, type QuestionAttributePatch, type QuestionAttributeSaveResult, type QuestionAttributeUndoResult, type QuestionBankCopy, type QuestionBankLocation, type QuestionBankResult } from "../../../shared/questionBank/search";
import { ChalkLeeDocumentNote } from "../editor/ChalkLeeDocumentProperties";
import { ChalkLeeQuestionContextRows } from "../editor/ChalkLeeQuestionContext";
import { ChalkLeeQuestionTags } from "../editor/ChalkLeeQuestionTags";
import { chalkLeeContextTags, normalizeChalkLeeTags, type ChalkLeeTagChange } from "../editor/tags";
import { AppSelect } from "../ui/AppSelect";
import { PanelEmptyNote } from "../ui/PanelEmptyNote";
import { SidebarOverlayScrollArea } from "../ui/SidebarOverlayScrollArea";
import { questionLocationOf } from "./questionPresentation";

/** The library's right pane: the chosen question's source and the properties that can change without opening the paper. */
const INITIAL_VISIBLE_SOURCES = 3;

type QuestionValues = Pick<QuestionBankResult, "tags" | "difficulty" | "score">;
interface QuestionEditing {
  /** Resolves once saved; the question then shows its new state. */
  onSave(question: QuestionBankResult, attrs: QuestionAttributePatch): Promise<QuestionAttributeSaveResult>;
  /** Puts back an edit that reached several papers; the question shows `previous` again. */
  onUndo(question: QuestionBankResult, undoId: string, previous: QuestionValues): Promise<QuestionAttributeUndoResult>;
  onOpenPaper(location: QuestionBankLocation): void;
}

/** 题类 for the questions ticked in the library, written copy by copy through the path 设题类 in the bar uses. */
export interface QuestionLibraryPicked {
  /** Ticked questions, knowledge left out. */
  count: number;
  busy?: boolean;
  onCategory(category: ChalkLeeQuestionCategory | null): void | Promise<void>;
}

export function QuestionLibraryInspector({ width, hidden, question, knowledge, picked = null, expandSourcesRequest = 0, onSave, onUndo, onOpenPaper }: QuestionEditing & {
  width: number;
  hidden: boolean;
  question: QuestionBankResult | null;
  /** While the library lists knowledge: the one chosen there, shown in place of a question. */
  knowledge?: { item: KnowledgeResult | null; onOpen(item: KnowledgeResult): void };
  /** Questions ticked in the library: one 题类 for all of them at once. */
  picked?: QuestionLibraryPicked | null;
  /** Incremented when the teacher explicitly asks to inspect all copies of the selected question. */
  expandSourcesRequest?: number;
}) {
  const questionKey = question ? `${question.path}\u0000${question.questionId}` : null;
  const [sourceList, setSourceList] = useState({
    key: questionKey,
    expandRequest: expandSourcesRequest,
    expanded: expandSourcesRequest > 0
  });
  if (sourceList.key !== questionKey || sourceList.expandRequest !== expandSourcesRequest) {
    setSourceList({
      key: questionKey,
      expandRequest: expandSourcesRequest,
      expanded: sourceList.expandRequest !== expandSourcesRequest && expandSourcesRequest > 0
    });
  }
  if (knowledge) return (
    <aside className="workspace-inspector question-library-inspector" style={{ width, flexBasis: width, display: hidden ? "none" : undefined }}>
      <section className="inspector-section question-library-properties">
        <h2 className="inspector-section-heading">
          <span className="inspector-section-toggle">
            <SlidersHorizontal className="inspector-section-icon" size={15} aria-hidden="true" />
            <span className="inspector-section-title">知识属性</span>
          </span>
        </h2>
        <div className="inspector-section-content">
          <SidebarOverlayScrollArea className="chalklee-question-settings-scroll">
            {knowledge.item ? <KnowledgeProperties item={knowledge.item} onOpen={knowledge.onOpen} />
              : <PanelEmptyNote icon={<SlidersHorizontal size={20} />} title="未选择知识"><p>在中间点选一条知识，查看和修改它的属性。</p></PanelEmptyNote>}
          </SidebarOverlayScrollArea>
        </div>
      </section>
    </aside>
  );
  return (
    <aside className="workspace-inspector question-library-inspector" style={{ width, flexBasis: width, display: hidden ? "none" : undefined }}>
      <section className="inspector-section question-library-properties">
        <h2 className="inspector-section-heading">
          <span className="inspector-section-toggle">
            <SlidersHorizontal className="inspector-section-icon" size={15} aria-hidden="true" />
            <span className="inspector-section-title">题目属性</span>
            {question?.number ? <span className="inspector-section-detail" aria-live="polite">第 {question.number} 题</span> : null}
          </span>
        </h2>
        <div className="inspector-section-content">
          <SidebarOverlayScrollArea className="chalklee-question-settings-scroll">
            {picked ? <PickedCategorySettings {...picked} /> : null}
            {question ? <QuestionProperties key={questionKey!} question={question}
              sourcesExpanded={sourceList.expanded}
              onToggleSources={() => setSourceList(current => ({ ...current, expanded: !current.expanded }))}
              onSave={onSave} onUndo={onUndo} onOpenPaper={onOpenPaper} />
              : picked ? null
              : <PanelEmptyNote icon={<SlidersHorizontal size={20} />} title="未选择题目"><p>在中间点选一道题，查看和修改它的属性。</p></PanelEmptyNote>}
          </SidebarOverlayScrollArea>
        </div>
      </section>
    </aside>
  );
}

/**
 * 题类 for every question ticked in the library, at once: chosen here as 设题类 in the bar chooses it, and written
 * through the same save, so each paper's numbering follows.
 */
function PickedCategorySettings({ count, busy = false, onCategory }: QuestionLibraryPicked) {
  const [saving, setSaving] = useState(false);
  const unavailable = saving || busy;
  const change = async (value: string) => {
    if (unavailable) return;
    setSaving(true);
    try { await onCategory(value === "none" ? null : value as ChalkLeeQuestionCategory); }
    finally { setSaving(false); }
  };
  return (
    <section className="chalklee-property-group question-library-picked" aria-label="已选题目的题类" aria-busy={saving}>
      <header>
        <span>已选 {count} 题</span>
        <small>一起设题类，编号随之重排</small>
      </header>
      <div className="chalklee-property-card">
        <div className="chalklee-property-row">
          <BookOpen size={16} strokeWidth={1.75} aria-hidden="true" /><span>题类</span>
          <AppSelect className="chalklee-property-select question-library-picked-category" label="已选题目的题类" menuWidth="fit" menuAlign="end"
            value="" placeholder="设题类" disabled={unavailable} title="给已选的题一起设题类：例题、练习或作业"
            options={[...CHALKLEE_QUESTION_CATEGORIES.map(item => ({ value: item.id, label: item.name })), { value: "none", label: "未设置" }]}
            onChange={value => void change(value)} />
        </div>
      </div>
    </section>
  );
}

/** Where a piece of knowledge is and what it is about; it changes in its document, its knowledge points with the questions after it. */
function KnowledgeProperties({ item, onOpen }: { item: KnowledgeResult; onOpen(item: KnowledgeResult): void }) {
  const [title, setTitle] = useState(item.title);
  const [tags, setTags] = useState(item.tags);
  const [grades, setGrades] = useState(item.ownGrades ?? []);
  const [saving, setSaving] = useState(false);
  // What the last edit did, with its undo; or what undoing it did.
  const [outcome, setOutcome] = useState<{ papers: number; undoId: string | null } | { undone: string } | { error: string } | null>(null);
  // Saved changes come back through the index; keep showing them until they do.
  useEffect(() => { setTitle(item.title); setTags(item.tags); setGrades(item.ownGrades ?? []); }, [item]);
  useEffect(() => { setOutcome(null); }, [item.path, item.knowledgeId]);
  const editable = Boolean(window.chalkLee.editKnowledge);
  const save = async (patch: { title?: string | null; tags?: string[]; grade?: number | null }, undo: () => void) => {
    setSaving(true);
    setOutcome(null);
    try {
      const result = await window.chalkLee.editKnowledge!(item.path, item.knowledgeId, patch);
      if (result.papers) setOutcome(result); else undo();
    } catch (reason) {
      undo();
      setOutcome({ error: `未能保存：${reason instanceof Error ? reason.message : String(reason)}` });
    } finally { setSaving(false); }
  };
  const undoEdit = async () => {
    if (!outcome || !("undoId" in outcome) || !outcome.undoId) return;
    setSaving(true);
    try {
      const result = await window.chalkLee.undoKnowledgeChange!(outcome.undoId);
      setOutcome({ undone: result.kept.length ? `${paperNames(result.kept)}之后又改过知识，保留了新的修改` : "已撤销这次修改" });
    } catch (reason) {
      setOutcome({ error: `未能撤销：${reason instanceof Error ? reason.message : String(reason)}` });
    } finally { setSaving(false); }
  };
  const commitTitle = () => {
    const next = title.replace(/\s+/g, " ").trim();
    if (next === item.title) { setTitle(item.title); return; }
    // Emptied, it is named by its own words again.
    void save({ title: next || null }, () => setTitle(item.title));
  };
  const changeTags = (change: ChalkLeeTagChange) => {
    const next = normalizeChalkLeeTags("add" in change ? [...tags, ...change.add.split(/[,，;；\n]+/)] : tags.filter(tag => tag !== change.remove));
    if (JSON.stringify(next) === JSON.stringify(tags)) return;
    const previous = tags;
    setTags(next);
    void save({ tags: next }, () => setTags(previous));
  };
  const changeGrade = (value: number | null) => {
    if (value == null ? !grades.length : grades.length === 1 && grades[0] === value) return;
    const previous = grades;
    setGrades(value == null ? [] : [value]);
    void save({ grade: value }, () => setGrades(previous));
  };
  const note = saving ? "正在保存到文档…"
    : !outcome ? null
    : "error" in outcome ? outcome.error
    : "undone" in outcome ? outcome.undone
    : outcome.papers > 1 ? `已保存到 ${outcome.papers} 份文档` : "已保存到文档";
  return (
    <div className="chalklee-question-settings chalklee-question-settings-panel question-library-settings" role="group" aria-label="知识属性" aria-busy={saving}>
      <section className="chalklee-property-group" aria-label="常用设置">
        <div className="chalklee-property-card">
          <div className="chalklee-property-row">
            <PenLine size={16} strokeWidth={1.75} aria-hidden="true" /><span>名称</span>
            <span className="chalklee-paper-number-input chalklee-property-input chalklee-citation-input">
              <input aria-label="知识名称" value={title} maxLength={KNOWLEDGE_TITLE_MAX} spellCheck={false} disabled={saving || !editable}
                onChange={event => setTitle(event.target.value)} onBlur={commitTitle}
                onKeyDown={event => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
                  else if (event.key === "Escape") { event.preventDefault(); setTitle(item.title); }
                }} />
            </span>
          </div>
          <ChalkLeeQuestionContextRows knowledge own={{ years: [], grades }} auto={{ years: [], grades: item.autoGrades ?? [] }} disabled={saving || !editable}
            onChange={(_kind, value) => changeGrade(value)} />
          {editable ? <ChalkLeeQuestionTags tags={tags} onChange={changeTags} icon={<Tag size={16} strokeWidth={1.75} aria-hidden="true" />} />
            : <div className="chalklee-property-row chalklee-property-count" title={item.tags.join("、")}>
              <Tag size={16} strokeWidth={1.75} aria-hidden="true" /><span>标签</span><small className="question-library-knowledge-value">{item.tags.length ? item.tags.join("、") : "未标"}</small>
            </div>}
          {item.trail.length ? <div className="chalklee-property-row chalklee-property-count" title={item.trail.join(" › ")}>
            <ListTree size={16} strokeWidth={1.75} aria-hidden="true" /><span>位置</span><small className="question-library-knowledge-value">{item.trail.join(" › ")}</small>
          </div> : null}
        </div>
      </section>
      {note ? <p className="question-library-note" aria-live="polite">
        {note}
        {!saving && outcome && "undoId" in outcome && outcome.undoId ? <button type="button" className="question-library-undo" onClick={() => void undoEdit()}>撤销</button> : null}
      </p> : null}
      <section className="chalklee-property-group question-library-source" aria-label="来源">
        <header>
          <span>来源</span>
          {item.copies ? <small>另有 {item.copies} 份文档</small> : null}
        </header>
        <div className="chalklee-property-card">
          <button type="button" className="chalklee-property-row chalklee-property-link question-library-source-row"
            title={`打开文档并定位到这里\n${item.relativePath}`} onClick={() => onOpen(item)}>
            <FileText size={16} strokeWidth={1.75} aria-hidden="true" /><span>{item.documentTitle}</span><ArrowUpRight size={14} aria-hidden="true" />
          </button>
        </div>
      </section>
    </div>
  );
}

const paperNames = (names: readonly string[]) => names.map(name => `《${name}》`).join("、");
// A section heading as plain words, its formulas without their delimiters, as “每小题 3 分”.
const plainSection = (section: string) => section.replace(/\$([^$]*)\$/g, "$1").trim();

function QuestionProperties({ question, sourcesExpanded, onToggleSources, onSave, onUndo, onOpenPaper }: QuestionEditing & {
  question: QuestionBankResult;
  sourcesExpanded: boolean;
  onToggleSources(): void;
}) {
  const [tags, setTags] = useState(question.tags);
  const [difficulty, setDifficulty] = useState(question.difficulty ?? "");
  const [score, setScore] = useState(question.score == null ? "" : String(question.score));
  const [saving, setSaving] = useState(false);
  // While the note is being written, the line under the rows says which document keeps it.
  const [noteFocused, setNoteFocused] = useState(false);
  // What the last edit did when it reached beyond one paper, and its undo; or what undoing it did.
  const [outcome, setOutcome] = useState<(QuestionAttributeSaveResult & { previous: QuestionValues }) | { undone: QuestionAttributeUndoResult } | null>(null);
  // Every document holding the question, the one shown first; tags and difficulty apply to all of them.
  const sources: QuestionBankCopy[] = [{ ...questionLocationOf(question), section: question.section, copied: Boolean(question.copiedFrom) }, ...question.duplicates];
  const hiddenSources = Math.max(0, sources.length - INITIAL_VISIBLE_SOURCES);
  const visibleSources = sourcesExpanded || !hiddenSources ? sources : sources.slice(0, INITIAL_VISIBLE_SOURCES);
  // Saved changes come back through the index; keep showing them until they do.
  useEffect(() => { setTags(question.tags); setDifficulty(question.difficulty ?? ""); setScore(question.score == null ? "" : String(question.score)); }, [question]);

  const save = async (attrs: QuestionAttributePatch, undo: () => void) => {
    const previous = { tags: question.tags, difficulty: question.difficulty, score: question.score };
    setSaving(true);
    setOutcome(null);
    try {
      const result = await onSave(question, attrs);
      if (result.papers > 1 || result.failed.length) setOutcome({ ...result, previous });
    } catch { undo(); }
    finally { setSaving(false); }
  };
  const undoEdit = async () => {
    if (!outcome || !("undoId" in outcome) || !outcome.undoId) return;
    setSaving(true);
    try { setOutcome({ undone: await onUndo(question, outcome.undoId, outcome.previous) }); }
    catch { /* The app has said why. */ }
    finally { setSaving(false); }
  };
  const note = saving ? "正在保存到文档…"
    : noteFocused && sources.length > 1 ? `备注只记在《${question.documentTitle}》中的这道题上`
    : !outcome ? "修改直接保存到文档；文档已打开时可在其中撤销。"
    : "undone" in outcome ? (!outcome.undone.kept.length ? "已撤销这次修改"
      : `${outcome.undone.restored ? "已撤销，" : ""}${paperNames(outcome.undone.kept)}之后又改过，保留了新的修改`)
    : [`已保存到 ${outcome.papers} 份文档`, outcome.failed.length ? `${paperNames(outcome.failed)}未能同步：${outcome.error ?? ""}` : ""].filter(Boolean).join("，");
  const changeTags = (change: ChalkLeeTagChange) => {
    const next = normalizeChalkLeeTags("add" in change ? [...tags, ...change.add.split(/[,，;；\n]+/)] : tags.filter(tag => tag !== change.remove));
    if (JSON.stringify(next) === JSON.stringify(tags)) return;
    const previous = tags;
    setTags(next);
    void save({ tags: next }, () => setTags(previous));
  };
  // A year or grade is a tag the library reads, written to every copy like the others.
  const changeContext = (kind: "year" | "grade", value: number | null) => {
    const next = chalkLeeContextTags(tags, kind, value);
    if (JSON.stringify(next) === JSON.stringify(tags)) return;
    const previous = tags;
    setTags(next);
    void save({ tags: next }, () => setTags(previous));
  };
  const context = questionContextOf(tags, null, question.autoContext ?? question);
  const commitScore = () => {
    const value = score.trim() === "" ? null : Number(score);
    if (value === question.score || (value !== null && (!Number.isFinite(value) || value < 0))) { setScore(question.score == null ? "" : String(question.score)); return; }
    const previous = question.score == null ? "" : String(question.score);
    void save({ score: value }, () => setScore(previous));
  };

  return (
    <div className="chalklee-question-settings chalklee-question-settings-panel question-library-settings" role="group" aria-label="题目属性" aria-busy={saving}>
      {/* The same rows as the question's properties in its document, the type only shown: it changes there. */}
      <section className="chalklee-property-group" aria-label="常用设置"
        onFocus={event => setNoteFocused(Boolean((event.target as HTMLElement).closest("[data-chalklee-note]")))} onBlur={() => setNoteFocused(false)}>
        <div className="chalklee-property-card">
          <div className="chalklee-property-row chalklee-property-count" title="题型在文档中修改">
            <Shapes size={16} strokeWidth={1.75} aria-hidden="true" /><span>题型</span><small>{question.type}</small>
          </div>
          {question.subQuestionCount ? <div className="chalklee-property-row chalklee-property-count">
            <ListOrdered size={16} strokeWidth={1.75} aria-hidden="true" /><span>小题</span><small>{question.subQuestionCount} 道</small>
          </div> : null}
          <div className="chalklee-property-row">
            <Gauge size={16} strokeWidth={1.75} aria-hidden="true" /><span>难度</span>
            <AppSelect className="chalklee-property-select" label="题目难度" menuWidth="fit" menuAlign="end" value={difficulty} disabled={saving}
              onChange={value => {
                if (value === difficulty) return;
                const previous = difficulty;
                setDifficulty(value);
                void save({ difficulty: (value || null) as QuestionAttributePatch["difficulty"] }, () => setDifficulty(previous));
              }}
              options={[{ value: "", label: "未设置" }, ...CHALKLEE_DIFFICULTIES.map(value => ({ value, label: QUESTION_DIFFICULTY_LABELS[value] }))]} />
          </div>
          <div className="chalklee-property-row">
            <Award size={16} strokeWidth={1.75} aria-hidden="true" /><span>分值</span>
            <span className="chalklee-paper-number-input chalklee-property-input"><input aria-label="题目分值" type="number" min="0" step="0.5" value={score} placeholder="—" disabled={saving}
              onChange={event => setScore(event.target.value)} onBlur={commitScore}
              onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }} /><small>分</small></span>
          </div>
          <ChalkLeeQuestionContextRows own={context.own} auto={context.auto} disabled={saving} onChange={changeContext} />
          <ChalkLeeQuestionTags tags={tags.filter(tag => !isQuestionContextTag(tag))} isGroup={question.group} onChange={changeTags} icon={<Tag size={16} strokeWidth={1.75} aria-hidden="true" />} />
          {/* The note belongs to the copy shown, as on its paper; the other copies keep their own. */}
          <ChalkLeeDocumentNote note={question.note ?? null} keepWhileTyping={false} onChange={value => void save({ note: value }, () => undefined)} />
        </div>
      </section>
      {note ? <p className="question-library-note" aria-live="polite">
        {note}
        {!saving && outcome && "undoId" in outcome && outcome.undoId ? <button type="button" className="question-library-undo" onClick={() => void undoEdit()}>撤销</button> : null}
      </p> : null}
      {/* Where the question is, each document a row like the document's original: opening it selects the question. */}
      <section className="chalklee-property-group question-library-source" aria-label="来源">
        <header>
          <span>来源</span>
          {sources.length > 1 ? <small>{sources.length} 份文档</small> : null}
        </header>
        <div className="chalklee-property-card">
          {visibleSources.map(source => {
            const section = source.copied ? "" : plainSection(source.section);
            const where = [source.number ? chalkLeeQuestionNumberName(source.number) : "", source.copied ? "从题库插入" : ""].filter(Boolean).join("，");
            return <button key={`${source.path}\u0000${source.questionId}`} type="button" className="chalklee-property-row chalklee-property-link question-library-source-row"
              title={[`打开文档并选中这道题`, source.relativePath, section].filter(Boolean).join("\n")} onClick={() => onOpenPaper(source)}>
              <FileText size={16} strokeWidth={1.75} aria-hidden="true" /><span>{source.documentTitle}</span>
              {where ? <small>{where}</small> : null}<ArrowUpRight size={14} aria-hidden="true" />
            </button>;
          })}
          {hiddenSources ? (
            <button type="button" className="chalklee-property-row chalklee-property-link question-library-source-more" aria-expanded={sourcesExpanded} onClick={onToggleSources}>
              <span>{sourcesExpanded ? "收起" : `展开其余 ${hiddenSources} 份`}</span>
              {sourcesExpanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
            </button>
          ) : null}
        </div>
      </section>
    </div>
  );
}
