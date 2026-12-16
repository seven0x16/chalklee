import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Plus, Wand2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CHALKLEE_QUESTION_CATEGORIES, type ChalkLeeQuestionCategory } from "@chalklee/format";
import { markerExample, markerRuleFromExample, type MarkerRule, type MarkerRuleSet } from "../../../shared/conversion/markerRules";
import { AppSelect } from "../ui/AppSelect";
import {
  chalkLeeBasisCandidates, chalkLeeBasisMatches, chalkLeeBasisSummary, chalkLeeFormatBasesTransaction, type ChalkLeeBasisMatch
} from "./formatBases";

/**
 * 整理文档：照原稿的写法给题定类。老师写下原稿印的样子（「例1．」「练习2．」），说它是一类什么题，标记文字可以
 * 随手删掉，纸上的编号就由题类自己数（例1、练习1）。写的这些同时是工作区的标记，转换原稿时也照着读。
 */
type BasisRow = {
  id: string;
  /** 原稿上印的写法，如 例1．。 */
  example: string;
  /** 是哪一类题；说了才算一条依据。 */
  category: ChalkLeeQuestionCategory | null;
  /** 整理时把标记文字删掉，题号交给题类自己画。 */
  removeText: boolean;
};

const CATEGORY_OPTIONS = CHALKLEE_QUESTION_CATEGORIES.map(category => ({ value: category.id, label: category.name }));
let added = 0;
const freshId = () => `basis_${Date.now().toString(36)}${++added}`;

const rowsOf = (set: MarkerRuleSet): BasisRow[] => set.rules
  .filter(rule => rule.kind === "question")
  .map(rule => ({
    id: rule.id, example: markerExample(rule),
    category: CHALKLEE_QUESTION_CATEGORIES.find(category => category.id === rule.category)?.id ?? null,
    removeText: rule.removeText !== false
  }));

/** 写下的行变成规则：说了题类的才是一条依据。 */
function rulesOf(rows: readonly BasisRow[]): MarkerRule[] {
  return rows.flatMap(row => {
    const rule = markerRuleFromExample("question", row.example, row.id);
    if (!rule || !row.category) return [];
    return [{ ...rule, category: row.category, ...(row.removeText ? {} : { removeText: false }) }];
  });
}

/**
 * 这些行写回工作区的标记里：转换原稿用的其他标记一条不动；题目这类的依据以这里为准，删掉一行就是不再拿它当依据。
 */
function mergedRules(saved: readonly MarkerRule[], ours: readonly MarkerRule[]): MarkerRule[] {
  const examples = new Set(ours.map(rule => markerExample(rule)));
  const kept = saved.filter(rule => rule.kind !== "question" || (!rule.category && !examples.has(markerExample(rule))));
  return [...kept, ...ours];
}

export function ChalkLeeFormatBasesDialog({ editor, onClose }: { editor: Editor; onClose(): void }) {
  const [rows, setRows] = useState<BasisRow[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => { panel.current?.focus(); }, []);
  useEffect(() => {
    let live = true;
    window.chalkLee.getConversionRules().then(value => { if (live) setRows(rowsOf(value)); },
      () => { if (live) { setRows([]); setNotice("没能读取工作区的标记，这次写的只在本题生效。"); } });
    const read = () => setRevision(value => value + 1);
    editor.on("update", read);
    return () => { live = false; editor.off("update", read); };
  }, [editor]);

  const doc = editor.state.doc;
  // 每改一个字都重新找一遍：预览就是按下按钮会发生的事。
  const matches = useMemo(() => chalkLeeBasisMatches(doc, rulesOf(rows ?? [])), [doc, revision, rows]);
  const summary = useMemo(() => chalkLeeBasisSummary(matches), [matches]);
  const candidates = useMemo(() => chalkLeeBasisCandidates(doc, (rows ?? []).map(row => row.example)), [doc, revision, rows]);

  const update = (id: string, change: Partial<BasisRow>) => setRows(value => value?.map(row => row.id === id ? { ...row, ...change } : row) ?? value);
  const apply = async () => {
    const rules = rulesOf(rows ?? []);
    const transaction = chalkLeeFormatBasesTransaction(editor.state, rules);
    if (!transaction) { setNotice("这些写法在文档里没有对上题：看看题号前的字是不是写全了。"); return; }
    editor.view.dispatch(transaction);
    // 改成一步自己的历史，撤销只退回这次整理。
    editor.view.dispatch(closeHistory(editor.state.tr));
    const done = `已整理 ${summary.total} 道题：例题 ${summary.byCategory.example} · 练习 ${summary.byCategory.practice} · 作业 ${summary.byCategory.homework}。`;
    try {
      const kept = await window.chalkLee.getConversionRules();
      await window.chalkLee.saveConversionRules({ version: 1, rules: mergedRules(kept.rules, rules) });
      setNotice(done);
    } catch {
      // 文档已经整理好；标记没存进工作区，下次转换原稿时要再写一遍。
      setNotice(`${done}标记没能存进工作区。`);
    }
  };
  const read = (match: ChalkLeeBasisMatch) => `${match.marker}${match.words ? ` ${match.words}` : ""}`;

  return createPortal(<div className="chalklee-dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={panel} className="chalklee-format-bases" role="dialog" aria-modal="true" aria-label="整理文档" tabIndex={-1}
      onKeyDown={event => { event.stopPropagation(); if (event.key === "Escape") onClose(); }}>
      <header>
        <div>
          <h2>整理文档</h2>
          <p className="chalklee-format-bases-lead">照原稿的写法给题定类，标记文字随手删掉，编号交给题类自己数：例1、练习2。写的这些也是工作区的标记，转换原稿时照样用。</p>
        </div>
        <button type="button" className="chalklee-format-bases-close" aria-label="关闭" title="关闭" onClick={onClose}><X size={15} /></button>
      </header>

      <div className="chalklee-format-bases-rows" role="list" aria-label="按写法定类">
        {(rows ?? []).map(row => <div key={row.id} className="chalklee-format-bases-row" role="listitem">
          <input className="chalklee-format-bases-example" value={row.example} maxLength={20} placeholder="如 例1．" aria-label="原稿上的写法" title="原稿上这道题前面印的字，数字代表任意题号"
            onChange={event => update(row.id, { example: event.target.value })} />
          <AppSelect className="chalklee-format-bases-category" label="是哪一类题" value={row.category ?? ""} placeholder="不说题类"
            options={CATEGORY_OPTIONS} menuWidth="fit"
            onChange={value => update(row.id, { category: (value || null) as ChalkLeeQuestionCategory | null })} />
          <label className="chalklee-format-bases-remove" title="整理时把这几个字删掉，题号由题类自己画">
            <input type="checkbox" checked={row.removeText} onChange={event => update(row.id, { removeText: event.target.checked })} />删掉这几个字
          </label>
          <button type="button" className="chalklee-format-bases-drop" title="删掉这条依据" aria-label="删掉这条依据"
            onClick={() => setRows(value => value?.filter(item => item.id !== row.id) ?? value)}><X size={14} /></button>
        </div>)}
        {rows && !rows.length ? <p className="chalklee-format-bases-empty">还没有写法。原稿里题号前印着字的，照它写一条，比如「例1．」是例题。</p> : null}
      </div>

      <div className="chalklee-format-bases-add">
        <button type="button" disabled={!rows || rows.length >= 32} onClick={() => setRows(value => [...(value ?? []), { id: freshId(), example: "", category: null, removeText: true }])}>
          <Plus size={14} aria-hidden="true" />添加写法
        </button>
        {candidates.length ? <span>原稿里常见：{candidates.slice(0, 6).map(candidate => <button key={candidate.marker} type="button" title={`原稿里有 ${candidate.count} 道题以“${candidate.marker}”开头`}
          onClick={() => setRows(value => [...(value ?? []), { id: freshId(), example: candidate.marker, category: null, removeText: true }])}>{candidate.marker}</button>)}</span> : null}
      </div>

      <div className="chalklee-format-bases-preview" role="status">
        <Wand2 size={14} aria-hidden="true" />
        {summary.total
          ? <span>按这些写法能找到 <strong>{summary.total}</strong> 道题：例题 {summary.byCategory.example} · 练习 {summary.byCategory.practice} · 作业 {summary.byCategory.homework}{summary.removed ? `；删掉 ${summary.removed} 个字` : ""}</span>
          : <span>还没有对上题：写下原稿上题号前的字，再说它是哪一类题。</span>}
      </div>
      {matches.length ? <ul className="chalklee-format-bases-matches" aria-label="会整理到的题">
        {matches.slice(0, 8).map(match => <li key={`${match.id}-${match.position}`}>
          <span className="chalklee-format-bases-marker">{read(match)}</span>
          <span className="chalklee-format-bases-kind">{CHALKLEE_QUESTION_CATEGORIES.find(category => category.id === match.category)?.name}</span>
          <button type="button" title="在文档里找到这道题" onClick={() => { onClose(); editor.chain().focus().setTextSelection(match.position + 1).scrollIntoView().run(); }}>找到</button>
        </li>)}
      </ul> : null}

      <footer>
        {notice ? <span className="chalklee-format-bases-notice" role="status">{notice}</span> : null}
        <button type="button" onClick={onClose}>关闭</button>
        <button type="button" className="is-primary" disabled={!summary.total} onClick={() => void apply()}>{summary.total ? `整理 ${summary.total} 道题` : "整理"}</button>
      </footer>
    </div>
  </div>, document.body);
}
