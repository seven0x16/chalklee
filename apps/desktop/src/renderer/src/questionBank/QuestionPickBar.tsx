import { ArchiveRestore, ArchiveX, BookOpen, BookX, ChevronDown, CornerDownLeft, FilePlus2, ShoppingBasket, Sparkles, SquareCheck, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { CHALKLEE_QUESTION_CATEGORIES, type ChalkLeeQuestionCategory } from "@chalklee/format";
import { AppSelect } from "../ui/AppSelect";

export interface QuestionPickBarProps {
  count: number;
  /** How many of the ticked items are knowledge rather than questions. */
  knowledgeCount?: number;
  /** How many documents the ticked items come from; named when more than one. */
  documents: number;
  /** “全选”: what else is listed or on the paper, absent when everything shown is ticked. */
  pickAll: { count: number; title: string } | null;
  /** “反选”: the questions listed or on the paper, absent when there are none to invert. */
  invertible: number;
  /** Where those questions come from, which is how 反选 names them. */
  pickScope: "library" | "paper";
  /** The open paper they can go into, absent when there is none or every one comes from it. */
  insertInto: string | null;
  /** “移出题库” / “放回题库” for questions, “不是知识” for knowledge; absent when mixed or outside a workspace. */
  removal: "remove" | "restore" | "dismiss-knowledge" | null;
  busy: boolean;
  onPickAll(): void;
  onInvert(): void;
  /** 题类 for every ticked question at once, as 组卷 needs; absent where the questions cannot be written. */
  onCategory: ((category: ChalkLeeQuestionCategory | null) => void) | null;
  onAsk(): void;
  onBasket(): void;
  onInsert(): void;
  onRemoval(): void;
  onCompose(): void;
  onClear(): void;
}

/** Room the bar keeps from the edges of the middle. */
const MARGIN = 32;

/** What to do with the ticked questions or knowledge, floating over the middle wherever they are being picked. */
export function QuestionPickBar({ count, knowledgeCount = 0, documents, pickAll, invertible, pickScope, insertInto, removal, busy, onPickAll, onInvert, onCategory, onAsk, onBasket, onInsert, onRemoval, onCompose, onClear }: QuestionPickBarProps) {
  const ref = useRef<HTMLDivElement>(null);
  // Where the middle is too narrow for every label, the other actions keep only their icons, named in their
  // tooltips; the main one keeps its words. The width with every label is measured, not guessed.
  const [compact, setCompact] = useState(false);
  const [, setRoom] = useState(0);
  const fullWidth = useRef(0);
  const questionCount = Math.max(0, count - knowledgeCount);
  const onlyKnowledge = knowledgeCount > 0 && questionCount === 0;
  const hasKnowledge = knowledgeCount > 0;
  const countText = onlyKnowledge ? `已选 ${knowledgeCount} 条知识`
    : hasKnowledge ? `已选 ${knowledgeCount} 条知识和 ${questionCount} 题`
    : `已选 ${questionCount} 题`;
  const content = `${questionCount}\u0000${knowledgeCount}\u0000${documents}\u0000${pickAll ? 1 : 0}\u0000${invertible > 0 ? 1 : 0}\u0000${onCategory ? 1 : 0}\u0000${insertInto ?? ""}\u0000${removal ?? ""}`;
  useLayoutEffect(() => { setCompact(false); }, [content]);
  useLayoutEffect(() => {
    const bar = ref.current, host = bar?.parentElement;
    if (!bar || !host) return;
    if (!bar.classList.contains("compact")) fullWidth.current = bar.scrollWidth;
    const next = host.clientWidth - MARGIN < fullWidth.current;
    if (next !== compact) setCompact(next);
  });
  useLayoutEffect(() => {
    const host = ref.current?.parentElement;
    if (!host) return;
    const observer = new ResizeObserver(() => setRoom(host.clientWidth));
    observer.observe(host);
    return () => observer.disconnect();
  }, []);
  const composeTitle = onlyKnowledge ? "新建一份文档，按选择的先后放入这些知识"
    : hasKnowledge ? "新建一份文档，按选择的先后放入这些内容"
    : "新建一份文档，按选择的先后放入这些题";
  const askTitle = onlyKnowledge ? "把这些知识附在 ChalkLee AI 的消息上"
    : hasKnowledge ? "把这些内容附在 ChalkLee AI 的消息上"
    : "把这些题附在 ChalkLee AI 的消息上";
  const compose = (primary: boolean) => (
    <button type="button" className={primary ? "question-pick-primary" : undefined} disabled={busy} title={composeTitle} aria-label="组成新文档" onClick={onCompose}>
      <FilePlus2 size={15} aria-hidden="true" /><span>组成新文档</span>
    </button>
  );
  return (
    <div ref={ref} className={`question-pick-bar${compact ? " compact" : ""}`} role="toolbar" aria-label={onlyKnowledge ? "已选知识" : hasKnowledge ? "已选内容" : "已选题目"}
      onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); onClear(); } }}>
      <span className="question-pick-count" aria-live="polite">
        <SquareCheck size={15} aria-hidden="true" />{countText}{documents > 1 ? <small>来自 {documents} 份文档</small> : null}
      </span>
      {pickAll ? <button type="button" className="question-pick-text" title={pickAll.title} onClick={onPickAll}>全选</button> : null}
      {invertible > 0 ? <button type="button" className="question-pick-text" title={`反选：把${pickScope === "library" ? "列出的" : "本文档的"} ${invertible} 题里已选的取消，没选的选上`} onClick={onInvert}>反选</button> : null}
      <span className="question-pick-divider" aria-hidden="true" />
      {onCategory ? <AppSelect className="question-pick-category" label="题类" value="" placeholder="设题类" title="给已选的题一起设题类：例题、练习或作业"
        menuWidth="fit" menuAlign="end" disabled={busy}
        triggerIcon={<><BookOpen size={15} aria-hidden="true" /><span>设题类</span><ChevronDown size={12} aria-hidden="true" /></>}
        options={[...CHALKLEE_QUESTION_CATEGORIES.map(item => ({ value: item.id, label: item.name })), { value: "none", label: "未设置" }]}
        onChange={value => onCategory(value === "none" ? null : value as ChalkLeeQuestionCategory)} /> : null}
      <button type="button" title={askTitle} aria-label="问 ChalkLee AI" onClick={onAsk}>
        <Sparkles size={15} aria-hidden="true" /><span>问 ChalkLee AI</span>
      </button>
      <button type="button" disabled={busy} title="加入选题篮，之后可插入其他文档" aria-label="加入选题篮" onClick={onBasket}>
        <ShoppingBasket size={15} aria-hidden="true" /><span>加入选题篮</span>
      </button>
      {removal === "remove" ? <button type="button" disabled={busy} title="移出题库，文档里的题不变，可以在“已移出题库”中放回" aria-label="移出题库" onClick={onRemoval}>
        <ArchiveX size={15} aria-hidden="true" /><span>移出题库</span>
      </button> : removal === "restore" ? <button type="button" disabled={busy} title="放回题库，搜题时又能找到" aria-label="放回题库" onClick={onRemoval}>
        <ArchiveRestore size={15} aria-hidden="true" /><span>放回题库</span>
      </button> : removal === "dismiss-knowledge" ? <button type="button" disabled={busy} title="不是知识：从知识中去掉，文档内容不变，可撤销" aria-label="不是知识" onClick={onRemoval}>
        <BookX size={15} aria-hidden="true" /><span>不是知识</span>
      </button> : null}
      {insertInto ? <>
        {compose(false)}
        <button type="button" className="question-pick-primary" disabled={busy} title={hasKnowledge ? `按选择的先后插在《${insertInto}》的光标处，可撤销` : `插在《${insertInto}》光标所在题之后，可撤销`} aria-label={`插入到《${insertInto}》`} onClick={onInsert}>
          <CornerDownLeft size={15} aria-hidden="true" /><span>插入到《<em>{insertInto}</em>》</span>
        </button>
      </> : compose(true)}
      <button type="button" className="question-pick-close" title="取消选择（Esc）" aria-label="取消选择" onClick={onClear}><X size={15} aria-hidden="true" /></button>
    </div>
  );
}
