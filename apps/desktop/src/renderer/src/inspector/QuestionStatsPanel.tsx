import type { ChalkLeeQuestionStats } from "../../../shared/document/questionStats";

/** A right-pane card that makes what the local/AI conversion recognized visible at a glance. */
export function QuestionStatsPanel({ stats }: { stats?: ChalkLeeQuestionStats }) {
  if (!stats) return null;
  return <section className="chalklee-property-group question-stats-group" data-setting-id="question-stats" aria-label="试题识别情况">
    <header>试题识别</header>
    <div className="chalklee-property-card question-stats-card">
      <div className="question-stats-total">
        <strong>{stats.total}</strong>
        <span>{stats.total ? "道已识别试题" : "道试题；请检查切题方案"}</span>
      </div>
      <div className="question-stats-grid">
        <div><span>有答案</span><strong className="is-ok">{stats.withAnswer}</strong></div>
        <div><span>有解析</span><strong className="is-ok">{stats.withAnalysis}</strong></div>
        <div><span>无答案</span><strong className={stats.withoutAnswer ? "is-warn" : undefined}>{stats.withoutAnswer}</strong></div>
        <div><span>无解析</span><strong className={stats.withoutAnalysis ? "is-warn" : undefined}>{stats.withoutAnalysis}</strong></div>
      </div>
    </div>
  </section>;
}
