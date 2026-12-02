import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { LoaderCircle, Sparkles } from "lucide-react";
import { ImportDialog } from "./SingleImport";
import {
  previewScheme, ruleExample, ruleSummary, RULE_GROUPS, RULE_GROUP_LABELS,
  type RulePreviewKind, type RuleScheme
} from "../../../shared/conversion/splitSchemes";
import { schemeRegexText, type SchemeDraft } from "../../../shared/conversion/schemeDraft";

const HIT_LABELS: Record<RulePreviewKind, string> = {
  question: "题目", answer: "答案", analysis: "解析", option: "选项", ignore: "不算题", body: "正文"
};

/**
 * One sentence and a few lines from the paper go to the model; what comes back is a scheme the teacher can read,
 * see cutting the real sample, and save under a name — nothing is written until they say so.
 */
export function RuleDraftDialog({ sampleSeed = "", sourcePath, currentScheme, onClose, onConfirmed }: {
  /** Lines from the original to start from, when the window already has them (Markdown). */
  sampleSeed?: string;
  /** Where to fetch a sample from when the window has none: a Markdown original's first lines. */
  sourcePath?: string;
  /** The scheme a conversion would use now; the model adjusts it instead of starting from nothing. */
  currentScheme?: RuleScheme;
  onClose(): void;
  /** Saves the scheme, makes it current, and starts the conversion with it. */
  onConfirmed(scheme: RuleScheme): Promise<void>;
}) {
  const [description, setDescription] = useState("");
  const [sample, setSample] = useState(sampleSeed);
  const [draft, setDraft] = useState<SchemeDraft>();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [fetching, setFetching] = useState(false);

  // A Markdown original already has text, so the sample fills itself in; a scan has none and stays empty.
  useEffect(() => {
    if (sampleSeed.trim() || !sourcePath) return;
    let live = true;
    setFetching(true);
    window.chalkLee.readSplitSample(sourcePath)
      .then(text => { if (live && text.trim()) setSample(text); })
      .catch(() => undefined)
      .finally(() => { if (live) setFetching(false); });
    return () => { live = false; };
  }, [sourcePath, sampleSeed]);

  const ask = async () => {
    setBusy(true); setError("");
    try {
      const result = await window.chalkLee.draftSplitScheme({
        description, sample, ...(currentScheme ? { ruleSchemeId: currentScheme.id } : {})
      });
      setDraft(result); setName(result.scheme.name);
    } catch (cause) { setError(messageOf(cause)); }
    finally { setBusy(false); }
  };
  const confirm = async () => {
    if (!draft) return;
    setSaving(true); setError("");
    try { await onConfirmed({ ...draft.scheme, name: name.trim().slice(0, 60) || draft.scheme.name }); }
    catch (cause) { setError(messageOf(cause)); setSaving(false); }
  };

  const groups = useMemo(() => draft ? RULE_GROUPS
    .map(group => ({ group, label: RULE_GROUP_LABELS[group], rules: draft.scheme.rules.filter(rule => rule.group === group) }))
    .filter(item => item.rules.length) : [], [draft]);
  const hits = useMemo(() => draft && sample.trim() ? previewScheme(draft.scheme, sample) : [], [draft, sample]);
  const count = (kind: RulePreviewKind) => hits.filter(line => line.kind === kind).length;

  const form = <>
    <p>用一两句话说明这份原稿怎么切题，再贴几行原稿。AI 会整理成规则，你可以先看它切得对不对，再决定保存。</p>
    <label>切题要求
      <textarea className="rule-draft-textarea" rows={3} value={description} spellCheck={false} maxLength={1000}
        placeholder="例：每道题以「1.」「2.」开头；【答案】之后是答案；【解析】之后是解析；「注意事项」「答题前」这些说明不算题。"
        onChange={event => setDescription(event.target.value)} />
    </label>
    <label>样例（原稿里的几行，用来验证规则）
      <textarea className="rule-draft-textarea is-sample" rows={7} value={sample} spellCheck={false}
        placeholder={"1. 已知 a+b=3，求 a-b 的值。\n2．下列各式中，正确的是（  ）\n【答案】1. 0   2．B"}
        onChange={event => setSample(event.target.value)} />
      <small>{fetching ? "正在从这份原稿取开头几行…" : "Markdown 原稿会自动带入开头几行；PDF 和扫描件请粘贴几行，也可以贴另一份同类试卷。"}</small>
    </label>
    {error ? <p className="rule-draft-error" role="alert">{error}</p> : null}
    <footer>
      <button type="button" onClick={onClose}>取消</button>
      <button type="button" className="primary" disabled={busy || (!description.trim() && !sample.trim())} onClick={() => void ask()}>
        {busy ? <><LoaderCircle size={14} className="ai-import-spinner" aria-hidden="true" />正在整理</> : <><Sparkles size={14} aria-hidden="true" />让 AI 整理规则</>}
      </button>
    </footer>
  </>;

  const review = draft && <>
    <p>下面是把你的描述变成的规则，以及在样例上的实际切分。确认后保存为方案，下次在「切题方案」里直接选它。</p>
    <div className="rule-draft-rules">
      {groups.map(item => <section key={item.group}>
        <h4>{item.label}</h4>
        <ul>
          {item.rules.map(rule => <li key={rule.id} className={rule.enabled ? undefined : "is-off"}>
            <code>{ruleExample(rule) || "（空）"}</code>
            <span>{ruleSummary(rule) || "没有附加设置"}</span>
            {rule.enabled ? null : <em>未启用</em>}
          </li>)}
        </ul>
      </section>)}
    </div>
    {hits.length ? <>
      <h4 className="rule-draft-hits-title">样例会切成这样</h4>
      <ol className="rule-draft-hits">
        {hits.map((line, index) => <li key={index} className={`is-${line.kind}`}>
          <span className="rule-draft-hit-kind">{HIT_LABELS[line.kind]}</span>
          <span className="rule-draft-hit-text">{line.text}</span>
        </li>)}
      </ol>
      <p className="rule-draft-count">{count("question") ? `识别到 ${count("question")} 道题` : "没有识别到题目，规则可能不对"}
        {count("answer") ? ` · 答案 ${count("answer")} 处` : ""}{count("analysis") ? ` · 解析 ${count("analysis")} 处` : ""}{count("ignore") ? ` · 不算题 ${count("ignore")} 处` : ""}</p>
    </> : null}
    {draft.unsupported.length ? <div className="rule-draft-unsupported">
      <strong>这些要求没法写成规则</strong>
      <ul>{draft.unsupported.map((item, index) => <li key={index}>{item}</li>)}</ul>
      <small>它们会作为补充要求交给 ChalkLee AI，只在 AI 转换时生效；本地转换不认。</small>
    </div> : null}
    {draft.rejected.length ? <p className="rule-draft-error" role="alert">{draft.rejected.join(" ")}（共 {draft.dropped} 条未采用）</p> : null}
    <details className="rule-draft-regex">
      <summary>看看编译出的正则</summary>
      <pre>{schemeRegexText(draft.scheme)}</pre>
    </details>
    <label>方案名
      <input value={name} maxLength={60} spellCheck={false} onChange={event => setName(event.target.value)} />
    </label>
    {error ? <p className="rule-draft-error" role="alert">{error}</p> : null}
    <footer>
      <button type="button" disabled={saving} onClick={() => { setDraft(undefined); setError(""); }}>返回修改</button>
      <button type="button" className="primary" disabled={saving} onClick={() => void confirm()}>
        {saving ? "正在保存" : "保存方案并转换"}
      </button>
    </footer>
  </>;

  return createPortal(<ImportDialog title="按描述建立切题规则" className="rule-draft-dialog" onClose={busy || saving ? () => undefined : onClose}>
    {draft ? review : form}
  </ImportDialog>, document.body);
}

const messageOf = (cause: unknown) => (cause instanceof Error ? cause.message : "没能整理规则，请重试。")
  .replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "");
