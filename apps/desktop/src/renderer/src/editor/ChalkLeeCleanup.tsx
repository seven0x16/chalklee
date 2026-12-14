import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Eraser, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CHALKLEE_CLEANUP_KINDS, chalkLeeCleanupKindName, chalkLeeCleanupKindNote, chalkLeeCleanupScan, chalkLeeCleanupTotal,
  chalkLeeCleanupTransaction, type ChalkLeeCleanupItem, type ChalkLeeCleanupKind, type ChalkLeeCleanupPlan
} from "./cleanup";

/**
 * 智能清理：把转换留下的、或手打出来的空格与空行列出来，清几类、清不清由老师勾。清完一步撤销，纸上的样子不变——
 * 缩进和段距本来就由模板的样式表管，正文里的空格只是字。
 */
export function ChalkLeeCleanupDialog({ editor, onClose }: { editor: Editor; onClose(): void }) {
  const [plan, setPlan] = useState<ChalkLeeCleanupPlan>(() => chalkLeeCleanupScan(editor.state.doc));
  const [skipped, setSkipped] = useState<ReadonlySet<ChalkLeeCleanupKind>>(() => new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => { panel.current?.focus(); }, []);
  // 文档一变就重读一遍：清完的处数不会留在清单里，老师自己改过的也一样。
  useEffect(() => {
    const read = () => setPlan(chalkLeeCleanupScan(editor.state.doc));
    editor.on("update", read);
    return () => { editor.off("update", read); };
  }, [editor]);

  const chosen = CHALKLEE_CLEANUP_KINDS.filter(kind => !skipped.has(kind) && plan.counts[kind] > 0);
  const chosenTotal = chosen.reduce((sum, kind) => sum + plan.counts[kind], 0);
  const toggle = (kind: ChalkLeeCleanupKind) => setSkipped(now => {
    const next = new Set(now);
    if (!next.delete(kind)) next.add(kind);
    return next;
  });
  const clean = () => {
    const transaction = chalkLeeCleanupTransaction(editor.state, chosen);
    if (!transaction) { setNotice("没有要清理的地方。"); return; }
    editor.view.dispatch(transaction);
    // 这一步自成一段历史：撤销退回清理之前，不退回别的改动。
    editor.view.dispatch(closeHistory(editor.state.tr));
    setNotice(`已清理 ${chosenTotal} 处；可以撤销。`);
  };
  const locate = (item: ChalkLeeCleanupItem) => {
    onClose();
    editor.chain().focus().setTextSelection(item.from + 1).scrollIntoView().run();
  };
  const total = chalkLeeCleanupTotal(plan);

  return createPortal(<div className="chalklee-dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={panel} className="chalklee-cleanup" role="dialog" aria-modal="true" aria-label="智能清理" tabIndex={-1}
      onKeyDown={event => { event.stopPropagation(); if (event.key === "Escape") onClose(); }}>
      <header>
        <div>
          <h2>智能清理</h2>
          <p className="chalklee-cleanup-lead">{total
            ? `这一份里有 ${total} 处空格和空行可以清掉；勾中的那几类一次清完，可撤销`
            : "这一份里没有多余的空格和空行"}</p>
        </div>
        <button type="button" className="chalklee-cleanup-close" aria-label="关闭" title="关闭" onClick={onClose}><X size={15} /></button>
      </header>

      <ul className="chalklee-cleanup-list">
        {CHALKLEE_CLEANUP_KINDS.map(kind => {
          const count = plan.counts[kind];
          const sample = plan.items.find(item => item.kind === kind);
          return <li key={kind} data-kind={kind} data-zero={count ? undefined : "true"} data-skipped={skipped.has(kind) || undefined}>
            <label>
              <input type="checkbox" checked={!skipped.has(kind)} disabled={!count} onChange={() => toggle(kind)} />
              <span className="chalklee-cleanup-name">{chalkLeeCleanupKindName(kind)}</span>
              <b className="chalklee-cleanup-count">{count}</b>
            </label>
            <p className="chalklee-cleanup-note">{chalkLeeCleanupKindNote(kind)}</p>
            {sample ? <div className="chalklee-cleanup-sample">
              <code>{kind === "blank" ? "（空行）" : showSpaces(sample.before)}</code>
              {kind === "blank" ? null : <><span aria-hidden="true">→</span><code>{showSpaces(sample.after)}</code></>}
              {count > 1 ? <small>还有 {count - 1} 处</small> : null}
              <button type="button" title="在文档里找到这一处" onClick={() => locate(sample)}>找到</button>
            </div> : null}
          </li>;
        })}
      </ul>

      <p className="chalklee-cleanup-keep">
        英文单词之间、数量与单位之间、英文标点之后的空格，填空括号里的空格，以及公式里的字，都不动；
        题目、盒子、表格里的空行是书写位置，也不删。
      </p>

      <footer>
        {notice ? <span className="chalklee-cleanup-notice" role="status">{notice}</span> : null}
        <button type="button" onClick={onClose}>关闭</button>
        <button type="button" className="is-primary" disabled={!chosenTotal} onClick={clean}>
          <Eraser size={14} aria-hidden="true" />{chosenTotal ? `清理 ${chosenTotal} 处` : "清理"}
        </button>
      </footer>
    </div>
  </div>, document.body);
}

/** 空格在清单里画成看得见的记号，否则看不出哪一处被清掉了。 */
function showSpaces(text: string) {
  return text.replace(/\t/g, "⇥").replace(/\u3000/g, "□").replace(/ /g, "·");
}
