import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Sparkles, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CHALKLEE_QUESTION_CATEGORIES, type ChalkLeeQuestionCategory } from "@chalklee/format";
import {
  CHALKLEE_BLOCK_TYPES, chalkLeeBlockTypeName, chalkLeeBlockTypesTransaction, chalkLeeCategoryBulkTransaction,
  chalkLeeTypeCoverage, chalkLeeTypeGaps, type ChalkLeeBlockType, type ChalkLeeTypeCoverage
} from "./typeCoverage";
import {
  CHALKLEE_TYPE_SURE, chalkLeeTypeAskFrom, chalkLeeTypeReviewed, type ChalkLeeTypeReviewed
} from "./typeClassifier";

/**
 * 段落类型清单：这一份里每一类段落各多少、哪些段看起来是标题却还是正文、几道题没写题类。建议一条条列出来，
 * 老师去掉不对的，剩下的按下按钮一次设好——标记好类型，模板就负责它们长什么样。拿不准的还可以让 AI 看一遍：
 * 它只改建议的类型，改不改、设哪一类仍由老师按下按钮。
 */
export function ChalkLeeTypeCoverageDialog({ editor, onClose }: { editor: Editor; onClose(): void }) {
  const [coverage, setCoverage] = useState<ChalkLeeTypeCoverage>(() => chalkLeeTypeCoverage(editor.state.doc));
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(() => new Set());
  const [notice, setNotice] = useState<string | null>(null);
  // AI 看过的清单；没有时显示规则自己的建议。
  const [review, setReview] = useState<ChalkLeeTypeReviewed[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [askNote, setAskNote] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => { panel.current?.focus(); }, []);
  // 文档一变就重读一遍，清单里不会留下已经改过的段，也不会漏掉刚改出来的；AI 的判断是对上一版说的，一并作废。
  useEffect(() => {
    const read = () => {
      setCoverage(chalkLeeTypeCoverage(editor.state.doc));
      setReview(null);
      setSkipped(new Set());
    };
    editor.on("update", read);
    return () => { editor.off("update", read); };
  }, [editor]);

  /** 一次改动自成一步历史，撤销退回这一步，不回退到设置之前。 */
  const commit = (transaction: NonNullable<ReturnType<typeof chalkLeeBlockTypesTransaction>>, said: string) => {
    editor.view.dispatch(transaction);
    editor.view.dispatch(closeHistory(editor.state.tr));
    setSkipped(new Set());
    setReview(null);
    setNotice(said);
  };
  /** 清单上的一行：有 AI 的判断就用它，否则照规则自己的建议。 */
  const rows: ChalkLeeTypeReviewed[] = review ?? coverage.suggestions.map(item => ({ ...item, note: item.reason, skip: false }));
  const chosen = rows.filter(item => !skipped.has(item.id));
  const toggle = (id: string) => setSkipped(now => {
    const next = new Set(now);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const applyHeadings = () => {
    const transaction = chosen.length ? chalkLeeBlockTypesTransaction(editor.state, chosen.map(({ position, value }) => ({ position, value }))) : null;
    if (!transaction) { setNotice("没有要改的段落。"); return; }
    commit(transaction, `已把 ${chosen.length} 段设为标题，模板随即按标题的样子排。`);
  };
  const assignAll = (category: ChalkLeeQuestionCategory) => {
    const transaction = chalkLeeCategoryBulkTransaction(editor.state, category);
    const name = CHALKLEE_QUESTION_CATEGORIES.find(item => item.id === category)?.name ?? category;
    if (!transaction) { setNotice("每道题都已写了题类。"); return; }
    commit(transaction, `没写题类的 ${coverage.questions.unset} 道题都设为${name}，编号也随之变成${name}1、${name}2。`);
  };
  const locate = (position: number) => {
    onClose();
    editor.chain().focus().setTextSelection(position + 1).scrollIntoView().run();
  };
  /**
   * 让 AI 把清单看一遍：只问清单上的段落，回来的只是类型与把握。它说正文的、自己拿不准的先不勾，老师看一眼
   * 再决定；问不出来就照旧用规则的建议，不为一次失败把清单弄空。
   */
  const ask = async () => {
    if (asking || !rows.length) return;
    setAsking(true);
    setAskNote(null);
    const suggestions = coverage.suggestions;
    const request = chalkLeeTypeAskFrom(editor.state.doc, suggestions);
    try {
      const answer = await window.chalkLee.classifyBlocks({ title: request.title, blocks: request.blocks });
      const reviewed = chalkLeeTypeReviewed(suggestions, answer);
      setReview(reviewed);
      setSkipped(new Set(reviewed.filter(row => row.skip).map(row => row.id)));
      const unsure = reviewed.filter(row => row.skip).length;
      setAskNote([
        `AI 看过 ${request.blocks.length} 段`,
        answer.unanswered ? `${answer.unanswered} 段没认出来` : "",
        unsure ? `${unsure} 段拿不准或说是正文，先没勾` : "",
        request.rest ? `还有 ${request.rest} 段下一轮再看` : ""
      ].filter(Boolean).join("；") + "。");
    } catch (cause) {
      setAskNote(`AI 没能看：${cause instanceof Error ? cause.message : String(cause)}`);
    } finally { setAsking(false); }
  };
  const objects = coverage.objects;
  const hasObjects = objects.box + objects.table + objects.image + objects.other > 0;
  const gaps = chalkLeeTypeGaps(coverage);
  const textBlocks = CHALKLEE_BLOCK_TYPES.reduce((sum, type) => sum + coverage.counts[type], 0);
  const valueName = (type: ChalkLeeBlockType) => chalkLeeBlockTypeName(type);

  return createPortal(<div className="chalklee-dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={panel} className="chalklee-type-coverage" role="dialog" aria-modal="true" aria-label="段落类型清单" tabIndex={-1}
      onKeyDown={event => { event.stopPropagation(); if (event.key === "Escape") onClose(); }}>
      <header>
        <div>
          <h2>段落类型</h2>
          <p className="chalklee-type-coverage-lead">先标好每一段是什么，模板负责它长什么样{gaps ? `；还有 ${gaps} 处待确认` : "；都标好了"}</p>
        </div>
        <button type="button" className="chalklee-type-coverage-close" aria-label="关闭" title="关闭" onClick={onClose}><X size={15} /></button>
      </header>

      <section className="chalklee-type-coverage-counts" aria-label="各类段落的段数">
        {CHALKLEE_BLOCK_TYPES.map(type => <div key={type} data-type={type} data-zero={coverage.counts[type] ? undefined : "true"}>
          <span>{chalkLeeBlockTypeName(type)}</span><strong>{coverage.counts[type]}</strong>
        </div>)}
      </section>

      <p className="chalklee-type-coverage-questions">
        {coverage.questions.total
          ? `共 ${coverage.questions.total} 道题：例题 ${coverage.questions.byCategory.example} · 练习 ${coverage.questions.byCategory.practice} · 作业 ${coverage.questions.byCategory.homework}${coverage.questions.unset ? `；${coverage.questions.unset} 道没写题类` : ""}`
          : "这一份里还没有题目。"}
        {hasObjects ? `　另有盒子 ${objects.box}、表格 ${objects.table}、图片 ${objects.image}${objects.other ? `、其他 ${objects.other}` : ""}` : ""}
      </p>

      {coverage.questions.unset ? <div className="chalklee-type-coverage-assign">
        <span>{coverage.questions.unset} 道没写题类的题，可以全设为</span>
        {CHALKLEE_QUESTION_CATEGORIES.map(category => <button key={category.id} type="button" onClick={() => assignAll(category.id)}>{category.name}</button>)}
      </div> : null}

      {rows.length ? <>
        <div className="chalklee-type-coverage-ai-row">
          <button type="button" className="chalklee-type-coverage-ai" disabled={asking} onClick={() => void ask()}>
            <Sparkles size={13} aria-hidden="true" />{asking ? "AI 正在看…" : `用 AI 再看一遍（${coverage.suggestions.length} 段）`}
          </button>
          <small role="status">{askNote ?? (review ? "AI 的判断只改了建议类型，勾选与设哪一类仍由你决定。" : "规则只看编号和句末标点；AI 会连上下文一起看，再告诉你它的把握。")}</small>
        </div>
        <ul className="chalklee-type-coverage-list">
          {rows.map(item => <li key={`${item.id}-${item.position}`} data-skipped={skipped.has(item.id) || undefined} data-ai={item.ai ? "true" : undefined}>
            <label>
              <input type="checkbox" checked={!skipped.has(item.id)} aria-label={`把「${item.words}」设为${valueName(item.value)}`} onChange={() => toggle(item.id)} />
              <span className="chalklee-type-coverage-words">{item.words}</span>
            </label>
            <span className="chalklee-type-coverage-reason">{item.note}
              {item.confidence == null ? null : <b className="chalklee-type-coverage-confidence"
                data-low={item.confidence < CHALKLEE_TYPE_SURE ? "true" : undefined} title={item.confidence < CHALKLEE_TYPE_SURE ? "AI 自己也不确定" : "AI 的把握"}>
                {Math.round(item.confidence * 100)}%
              </b>}
            </span>
            <span className="chalklee-type-coverage-value">{valueName(item.value)}</span>
            <button type="button" title="在文档里找到这一段" onClick={() => locate(item.position)}>找到</button>
          </li>)}
        </ul>
      </> : <p className="chalklee-type-coverage-empty">{textBlocks
        ? "没有看起来像标题却还是正文的段落：段落类型都标好了。"
        : "这一份里还没有文字段落。"}</p>}

      <footer>
        {notice ? <span className="chalklee-type-coverage-notice" role="status">{notice}</span> : null}
        <button type="button" onClick={onClose}>关闭</button>
        <button type="button" className="is-primary" disabled={!chosen.length} onClick={applyHeadings}>
          {chosen.length ? `设为标题（${chosen.length} 段）` : "设为标题"}
        </button>
      </footer>
    </div>
  </div>, document.body);
}
