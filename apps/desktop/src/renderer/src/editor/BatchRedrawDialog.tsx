import { useMemo, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { ImportDialog } from "../conversion/SingleImport";
import { SMALL_FIGURE_DPI, figureLooksSoft } from "./figureList";

export type BatchRedrawMode = "vector" | "local";

/** One picture as the panel needs it: what it is, where it stands, and how sharp it prints. */
export interface BatchFigureRow {
  id: string;
  question: string | null;
  widthPt: number;
  pixelWidth: number | null;
  pixelHeight: number | null;
  /** Dots per inch where it is printed; null when the picture's pixels could not be read. */
  dpi: number | null;
  thumb: string | null;
}

export interface BatchRedrawFailure { id: string; question: string | null; reason: string }

const where = (question: string | null) => question ? `题 ${question}` : "正文";

/**
 * The batch panel: which pictures, drawn how, and how far along. It owns the list and the progress, and asks the
 * editor to draw one at a time, so a failure in the middle leaves the rest of the paper untouched.
 */
export function BatchRedrawDialog({ rows, mode, onModeChange, initialSelected, fromSelection = false, onClose, run }: {
  rows: BatchFigureRow[];
  mode: BatchRedrawMode;
  onModeChange(mode: BatchRedrawMode): void;
  /** The pictures already in the current selection, so a range in the page can be drawn again without hunting. */
  initialSelected: string[];
  /** Whether those came from a range picked in the page, which the panel then says out loud. */
  fromSelection?: boolean;
  onClose(): void;
  run(ids: string[], mode: BatchRedrawMode, step: (done: number, total: number) => void, cancelled: () => boolean): Promise<BatchRedrawFailure[]>;
}) {
  // The filter is on when there is something to filter out: a paper whose pictures are all sharp opens showing them.
  const [onlySoft, setOnlySoft] = useState(() => rows.some(row => figureLooksSoft(row.dpi)));
  const [selected, setSelected] = useState(() => new Set(initialSelected.filter(id => rows.some(row => row.id === id))));
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [total, setTotal] = useState(0);
  const [failures, setFailures] = useState<BatchRedrawFailure[]>([]);
  const cancelled = useRef(false);

  const soft = rows.filter(row => figureLooksSoft(row.dpi)).length;
  // The filter narrows what can be picked, so a picture hidden by it is not carried into the run by surprise.
  const visible = useMemo(() => rows.filter(row => !onlySoft || figureLooksSoft(row.dpi)), [rows, onlySoft]);
  const picked = visible.filter(row => selected.has(row.id));
  const known = rows.some(row => row.dpi !== null);

  const toggle = (id: string) => setSelected(current => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const pickAll = (value: boolean) => setSelected(current => {
    const next = new Set(current);
    for (const row of visible) { if (value) next.add(row.id); else next.delete(row.id); }
    return next;
  });

  const showSoftOnly = (value: boolean) => {
    setOnlySoft(value);
    if (!value) return;
    setSelected(current => new Set([...current].filter(id => rows.some(row => row.id === id && figureLooksSoft(row.dpi)))));
  };

  const start = async (ids: string[]) => {
    if (!ids.length || running) return;
    cancelled.current = false;
    setRunning(true);
    setDone(0);
    setTotal(ids.length);
    setFailures([]);
    try {
      const failed = await run(ids, mode, (index, count) => setDone(count && index < count ? index : 0), () => cancelled.current);
      setFailures(failed);
      // Stopping halfway leaves the rest of the list as it was, so the run can be picked up where it left off.
      if (!cancelled.current) setSelected(new Set(failed.map(failure => failure.id)));
    } finally {
      setRunning(false);
    }
  };

  const retry = () => { void start(failures.map(failure => failure.id).filter(id => rows.some(row => row.id === id))); };

  return <ImportDialog title="批量重绘" className="batch-redraw-dialog" initialFocus="button[data-primary]" onClose={() => {
    // A run of twenty figures can take a quarter of an hour: a stray click outside must not throw that away.
    if (!running) onClose();
  }}>
    <div className="batch-redraw-mode" role="radiogroup" aria-label="重绘方式">
      <button type="button" role="radio" aria-checked={mode === "vector"} className={mode === "vector" ? "active" : ""} disabled={running}
        onClick={() => onModeChange("vector")}>AI 矢量</button>
      <button type="button" role="radio" aria-checked={mode === "local"} className={mode === "local" ? "active" : ""} disabled={running}
        onClick={() => onModeChange("local")}>本地 LaTeX</button>
      <small>{mode === "vector" ? "模型直接画成矢量图，放大不失真。" : "模型写 TikZ，用本机 LaTeX 编成高清图；需要引擎与模型服务。"}</small>
    </div>

    {rows.length === 0 ? <p className="batch-redraw-empty">这份文档里没有图片。</p> : <>
      <div className="batch-redraw-bar">
        <label className="batch-redraw-check">
          <input type="checkbox" disabled={running} checked={picked.length === visible.length && visible.length > 0}
            onChange={event => pickAll(event.target.checked)} aria-label="全选" />
          <span>全选</span>
        </label>
        {known ? <label className="batch-redraw-check">
          <input type="checkbox" disabled={running} checked={onlySoft} onChange={event => showSoftOnly(event.target.checked)} />
          <span>只看偏小的图（低于 {SMALL_FIGURE_DPI} dpi）</span>
        </label> : null}
        <span className="batch-redraw-count">已选 {picked.length} 张{fromSelection ? "（来自页面里选的这一段）" : onlySoft && soft < rows.length ? `，全文共 ${rows.length} 张` : ""}</span>
      </div>

      <ul className="batch-redraw-list">
        {visible.map(row => <li key={row.id} className={selected.has(row.id) ? "picked" : ""}>
          <label className="batch-redraw-check">
            <input type="checkbox" disabled={running} checked={selected.has(row.id)} onChange={() => toggle(row.id)}
              aria-label={`重绘${where(row.question)}的图片`} />
          </label>
          {row.thumb ? <img src={row.thumb} alt="" className="batch-redraw-thumb" /> : <span className="batch-redraw-thumb empty" aria-hidden="true" />}
          <span className="batch-redraw-where">{where(row.question)}</span>
          <span className="batch-redraw-size">
            {row.pixelWidth && row.pixelHeight ? `${row.pixelWidth}×${row.pixelHeight}` : "尺寸未知"}
            {row.dpi === null ? "" : ` · ${Math.round(row.dpi)} dpi`}
          </span>
        </li>)}
        {visible.length === 0 ? <li className="batch-redraw-empty">没有符合条件的图片。</li> : null}
      </ul>
    </>}

    {failures.length ? <div className="batch-redraw-failures">
      <strong>{failures.length} 张没有重绘</strong>
      <ul>{failures.map(failure => <li key={failure.id}>{where(failure.question)}：{failure.reason}</li>)}</ul>
    </div> : null}

    <footer>
      {running
        ? <><span className="batch-redraw-progress"><LoaderCircle size={14} className="ai-import-spinner" />正在重绘 {Math.min(done + 1, total)} / {total}…</span>
          <button type="button" onClick={() => { cancelled.current = true; }}>停止</button></>
        : <>
          {failures.length ? <button type="button" onClick={retry}>重试这 {failures.length} 张</button> : null}
          <button type="button" onClick={onClose}>关闭</button>
          <button type="button" data-primary className="primary" disabled={!picked.length} onClick={() => void start(picked.map(row => row.id))}>
            重绘 {picked.length} 张
          </button>
        </>}
    </footer>
  </ImportDialog>;
}
