import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Copy, Plus, Save, Trash2 } from "lucide-react";
import { AppSelect } from "../ui/AppSelect";
import { SettingsGroup, SettingsSwitch } from "./settingsControls";
import {
  copySchemeName, createRuleEntry, createScheme, guessRuleFromLine, previewScheme, ruleExample, ruleFromGuess,
  ruleSummary, schemeSummary, uniqueSchemeName, SPLIT_SCHEMES_CHANGED_EVENT,
  RULE_GROUPS, RULE_GROUP_HINTS, RULE_GROUP_LABELS, RULE_NUMBER_LABELS, RULE_NUMBER_MODE_LABELS,
  RULE_QUESTION_LEVEL_LABELS, RULE_UNTIL_OPTIONS, RULE_WHEN_LABELS, RULE_WHEN_OPTIONS, UNTIL_LABELS,
  type RuleEntry, type RuleGroup, type RuleNumberKind, type RulePreviewKind, type RulePreviewLine,
  type RuleScheme, type SplitSchemeSet
} from "../../../shared/conversion/splitSchemes";

/** The numbers a teacher is likely to pick come first; "no number" is the exception. */
const NUMBER_ORDER: readonly RuleNumberKind[] = ["arabic", "chinese", "letter", "multi-dash", "multi-dot", "none"];
const NUMBER_OPTIONS = NUMBER_ORDER.map(value => ({ value, label: RULE_NUMBER_LABELS[value] }));
const GROUP_OPTIONS = RULE_GROUPS.map(value => ({ value, label: RULE_GROUP_LABELS[value] }));
const MODE_OPTIONS = (Object.keys(RULE_NUMBER_MODE_LABELS) as Array<keyof typeof RULE_NUMBER_MODE_LABELS>)
  .map(value => ({ value, label: RULE_NUMBER_MODE_LABELS[value] }));
const LEVEL_OPTIONS = (Object.keys(RULE_QUESTION_LEVEL_LABELS) as Array<keyof typeof RULE_QUESTION_LEVEL_LABELS>)
  .map(value => ({ value, label: RULE_QUESTION_LEVEL_LABELS[value] }));

const PREVIEW_LABELS: Record<RulePreviewKind, string> = {
  question: "题目", answer: "答案", analysis: "解析", option: "选项", ignore: "不算题", body: "正文"
};

const PREVIEW_SAMPLE = [
  "例1. 计算：(-3)+5",
  "1. 下列各数中最小的是（  ）",
  "A. -3　　B. -1　　C. 0　　D. 2",
  "【答案】A",
  "解析：先比较绝对值，再判断符号。",
  "注意事项：答题前请填写姓名"
].join("\n");

const errorText = (error: unknown) => {
  const text = error instanceof Error ? error.message : "操作失败，请重试。";
  return text.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "");
};

/**
 * The teacher's own question-marking standards: named schemes of readable rules, shown and edited
 * here instead of as one raw configuration. Conversions take whichever scheme the menu names.
 */
export function SplitSchemesSettings() {
  const [schemeSet, setSchemeSet] = useState<SplitSchemeSet>();
  const [selectedId, setSelectedId] = useState<string>();
  const [expanded, setExpanded] = useState<string>();
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(PREVIEW_SAMPLE);
  /** A rule being started from a line the teacher pasted. */
  const [guessing, setGuessing] = useState<{ line: string; rule: RuleEntry }>();

  useEffect(() => {
    let current = true;
    const api = window.chalkLee;
    if (typeof api.getSplitSchemes !== "function") { setError("当前环境不支持切题方案。"); return; }
    api.getSplitSchemes()
      .then(value => { if (current) { setSchemeSet(value); setSelectedId(value.activeSchemeId); } })
      .catch(reason => { if (current) setError(errorText(reason)); });
    return () => { current = false; };
  }, []);

  const scheme = useMemo(
    () => schemeSet?.schemes.find(item => item.id === selectedId) ?? schemeSet?.schemes[0],
    [schemeSet, selectedId]);

  /** Edits stay in the draft; the save button is the one place that reaches the disk. */
  function update(next: SplitSchemeSet) {
    setSchemeSet(next);
    setDirty(true);
    setStatus("");
    setError("");
  }

  function edit(change: (target: RuleScheme) => RuleScheme) {
    if (!schemeSet || !scheme) return;
    update({ ...schemeSet, schemes: schemeSet.schemes.map(item => item.id === scheme.id ? change(item) : item) });
  }

  function patchRule(id: string, change: Partial<RuleEntry>) {
    edit(item => ({ ...item, rules: item.rules.map(rule => rule.id === id ? { ...rule, ...change } : rule) }));
  }

  function addRule(group: RuleGroup) {
    const rule = createRuleEntry(group);
    edit(item => ({ ...item, rules: [...item.rules, rule] }));
    setExpanded(rule.id);
  }

  function removeRule(id: string) {
    edit(item => ({ ...item, rules: item.rules.filter(rule => rule.id !== id) }));
    if (expanded === id) setExpanded(undefined);
  }

  /** Reordering stays inside a group: swapping a rule with another group's would look like a jump. */
  function moveRule(id: string, delta: number) {
    edit(item => {
      const rule = item.rules.find(entry => entry.id === id);
      if (!rule) return item;
      const sameGroup = item.rules.filter(entry => entry.group === rule.group);
      const neighbour = sameGroup[sameGroup.findIndex(entry => entry.id === id) + delta];
      if (!neighbour) return item;
      const rules = [...item.rules];
      const from = rules.indexOf(rule);
      const to = rules.indexOf(neighbour);
      [rules[from], rules[to]] = [rules[to], rules[from]];
      return { ...item, rules };
    });
  }

  function addScheme() {
    if (!schemeSet) return;
    const created = createScheme(uniqueSchemeName("新方案", schemeSet.schemes.map(item => item.name)));
    update({ ...schemeSet, schemes: [...schemeSet.schemes, created] });
    setSelectedId(created.id);
    setExpanded(created.rules[0]?.id);
  }

  function duplicateScheme() {
    if (!schemeSet || !scheme) return;
    const copy = createScheme(copySchemeName(scheme.name, schemeSet.schemes.map(item => item.name)), scheme);
    update({ ...schemeSet, schemes: [...schemeSet.schemes, copy] });
    setSelectedId(copy.id);
  }

  function removeScheme() {
    if (!schemeSet || !scheme) return;
    if (scheme.builtin) { setError("内置方案不能删除；可以先复制一份，再改副本。"); return; }
    const remaining = schemeSet.schemes.filter(item => item.id !== scheme.id);
    if (!remaining.length) { setError("至少要保留一个方案。"); return; }
    update({
      ...schemeSet,
      schemes: remaining,
      activeSchemeId: schemeSet.activeSchemeId === scheme.id ? remaining[0].id : schemeSet.activeSchemeId
    });
    setSelectedId(remaining[0].id);
    setExpanded(undefined);
  }

  function activate() {
    if (!schemeSet || !scheme) return;
    update({ ...schemeSet, activeSchemeId: scheme.id });
  }

  /** A shared file should match what is on screen, so unsaved edits come first. */
  async function exportScheme() {
    const api = window.chalkLee;
    if (!scheme || typeof api.exportSplitScheme !== "function") return;
    if (dirty) { setError("请先保存改动，再导出。"); return; }
    try {
      const result = await api.exportSplitScheme(scheme.id);
      setError("");
      setStatus(result.canceled ? "" : `已导出到 ${result.filePath}`);
    } catch (reason) {
      setError(errorText(reason));
    }
  }

  async function importSchemes() {
    const api = window.chalkLee;
    if (typeof api.importSplitSchemes !== "function") return;
    if (dirty) { setError("请先保存或撤销当前改动，再导入。"); return; }
    try {
      const result = await api.importSplitSchemes();
      if (result.canceled || !result.set) return;
      const imported = result.names ?? [];
      setSchemeSet(result.set);
      setDirty(false);
      setError("");
      setSelectedId(imported.length
        ? result.set.schemes.find(item => item.name === imported[0])?.id ?? result.set.activeSchemeId
        : result.set.activeSchemeId);
      setStatus(`已导入${imported.length ? `「${imported.join("」「")}」` : ""}${result.skipped ? `，跳过 ${result.skipped} 条无效规则` : ""}`);
      window.dispatchEvent(new Event(SPLIT_SCHEMES_CHANGED_EVENT));
    } catch (reason) {
      setError(errorText(reason));
    }
  }

  /** Starts a rule from a pasted line, guessing the marker so the teacher only has to confirm it. */
  function startGuess(line: RulePreviewLine) {
    const guess = guessRuleFromLine(line.text);
    if (!guess) { setError("这一行看不出固定的前缀或题号，可以用分组里的「添加」手动建一条。"); return; }
    const group: RuleGroup = line.kind === "answer" ? "answer"
      : line.kind === "analysis" ? "analysis"
        : line.kind === "ignore" ? "ignore" : "question";
    setError("");
    setGuessing({ line: line.text, rule: ruleFromGuess(group, guess) });
  }

  function patchGuess(change: Partial<RuleEntry>) {
    setGuessing(current => current && { ...current, rule: { ...current.rule, ...change } });
  }

  /** A different group wants different marker settings; the marker itself is kept. */
  function regroupGuess(group: RuleGroup) {
    setGuessing(current => current && {
      ...current,
      rule: {
        ...ruleFromGuess(group, { prefix: current.rule.prefix, number: current.rule.number, suffix: current.rule.suffix }),
        id: current.rule.id
      }
    });
  }

  function addGuessedRule() {
    const rule = guessing?.rule;
    if (!rule) return;
    edit(item => ({ ...item, rules: [...item.rules, rule] }));
    setExpanded(rule.id);
    setGuessing(undefined);
    setStatus("");
  }

  async function save() {
    const api = window.chalkLee;
    if (!schemeSet || typeof api.saveSplitSchemes !== "function") return;
    setSaving(true);
    try {
      const before = schemeSet.schemes.reduce((total, item) => total + item.rules.length, 0);
      const saved = await api.saveSplitSchemes(schemeSet);
      const after = saved.schemes.reduce((total, item) => total + item.rules.length, 0);
      setSchemeSet(saved);
      setDirty(false);
      setStatus(after < before ? `已保存；${before - after} 条没有内容的规则被忽略。` : "已保存，下次转换即按此方案。");
      // The workspace menu keeps its own copy of the list, so it has to hear about this.
      window.dispatchEvent(new Event(SPLIT_SCHEMES_CHANGED_EVENT));
      if (!saved.schemes.some(item => item.id === selectedId)) setSelectedId(saved.activeSchemeId);
    } catch (reason) {
      setError(`未保存：${errorText(reason)}`);
    } finally {
      setSaving(false);
    }
  }

  const lines = useMemo(() => scheme ? previewScheme(scheme, preview) : [], [scheme, preview]);

  return <SettingsGroup id="general-split-schemes" title="切题方案"
    action={<button type="button" className="settings-scheme-new" onClick={addScheme} disabled={!schemeSet}>
      <Plus size={14} aria-hidden="true" />新建方案
    </button>}
    footnote="方案同时管两件事：右键「本地转换（自定义规则）」按它切题，AI 转换也把它当作卷面标准。">
    <div className="settings-schemes">
      {error ? <p className="settings-scheme-error" role="alert">{error}</p> : null}

      {!schemeSet ? <p className="settings-scheme-loading">正在读取切题方案…</p> : <>
        <div className="settings-scheme-list" role="group" aria-label="切题方案列表">
          {schemeSet.schemes.map(item => <button key={item.id} type="button"
            aria-pressed={item.id === scheme?.id}
            className={`settings-scheme${item.id === scheme?.id ? " active" : ""}`}
            onClick={() => { setSelectedId(item.id); setExpanded(undefined); }}>
            <span className="settings-scheme-name">{item.name}
              {item.id === schemeSet.activeSchemeId ? <em className="settings-scheme-badge">当前</em> : null}
            </span>
            <span className="settings-scheme-meta">{schemeSummary(item)}</span>
          </button>)}
        </div>

        {scheme ? <>
          <div className="settings-scheme-bar">
            <input className="settings-input settings-scheme-name-input" aria-label="方案名称" value={scheme.name}
              maxLength={60}
              onChange={event => edit(item => ({ ...item, name: event.target.value }))} />
            <button type="button" className="settings-scheme-action" onClick={activate}
              disabled={schemeSet.activeSchemeId === scheme.id}>
              {schemeSet.activeSchemeId === scheme.id ? "正在使用" : "设为当前"}
            </button>
            <button type="button" className="settings-scheme-action" onClick={duplicateScheme}>
              <Copy size={13} aria-hidden="true" />复制
            </button>
            <button type="button" className="settings-scheme-action" onClick={removeScheme}
              disabled={scheme.builtin || schemeSet.schemes.length <= 1}
              title={scheme.builtin ? "内置方案不能删除" : undefined}>
              <Trash2 size={13} aria-hidden="true" />删除
            </button>
            <button type="button" className="settings-scheme-action" onClick={() => void exportScheme()}
              title="把这个方案存成一个文件，可以发给同事">导出</button>
            <button type="button" className="settings-scheme-action" onClick={() => void importSchemes()}
              title="从文件里读入别人分享的切题方案">导入</button>
            <span className="settings-scheme-status" role="status">{dirty ? "有未保存的改动" : status}</span>
            <button type="button" className="settings-scheme-save" onClick={() => void save()} disabled={!dirty || saving}>
              <Save size={13} aria-hidden="true" />{saving ? "保存中…" : "保存"}
            </button>
          </div>

          <div className="settings-rule-groups">
            {RULE_GROUPS.map(group => {
              const rules = scheme.rules.filter(rule => rule.group === group);
              return <section key={group} className="settings-rule-group">
                <header className="settings-rule-group-header">
                  <h3>{RULE_GROUP_LABELS[group]}</h3>
                  <span>{RULE_GROUP_HINTS[group]}</span>
                  <button type="button" onClick={() => addRule(group)}><Plus size={12} aria-hidden="true" />添加</button>
                </header>
                {rules.length ? rules.map(rule => <RuleRow key={rule.id} rule={rule}
                  open={expanded === rule.id}
                  onToggle={() => setExpanded(expanded === rule.id ? undefined : rule.id)}
                  onPatch={change => patchRule(rule.id, change)}
                  onRemove={() => removeRule(rule.id)}
                  onMove={delta => moveRule(rule.id, delta)} />)
                  : <p className="settings-rule-empty">还没有这类规则</p>}
              </section>;
            })}
          </div>

          <section className="settings-rule-preview">
            <header className="settings-rule-preview-header">
              <h3>试切几行</h3>
              <span>把原稿里的几行粘进来，看看按这个方案会读成什么；读错的行可以直接变成一条规则</span>
            </header>
            <textarea className="settings-input settings-textarea" aria-label="试切内容" value={preview}
              spellCheck={false} onChange={event => setPreview(event.target.value)} />
            <ol className="settings-rule-hits">
              {lines.map((line, index) => <li key={index} className={`is-${line.kind}`}>
                <span className="settings-rule-hit-kind">{PREVIEW_LABELS[line.kind]}</span>
                <span className="settings-rule-hit-text">{line.text}</span>
                <button type="button" className="settings-rule-hit-add" title="用这一行开头的样子建一条规则"
                  onClick={() => startGuess(line)}>建为规则</button>
              </li>)}
            </ol>
            {lines.length ? null : <p className="settings-rule-empty">上面还没有能读的行</p>}

            {guessing ? <div className="settings-rule-draft">
              <header><span>照这一行建规则</span><code>{guessing.line}</code></header>
              <div className="settings-rule-fields">
                <Field label="用作">
                  <AppSelect className="settings-select" label="用作" value={guessing.rule.group} options={GROUP_OPTIONS}
                    onChange={value => regroupGuess(value as RuleGroup)} />
                </Field>
                <Field label="前缀" hint="行开头的字样">
                  <input className="settings-input" value={guessing.rule.prefix} spellCheck={false} maxLength={120}
                    placeholder="例" onChange={event => patchGuess({ prefix: event.target.value })} />
                </Field>
                <Field label="题号">
                  <AppSelect className="settings-select" label="题号" value={guessing.rule.number} options={NUMBER_OPTIONS}
                    onChange={value => patchGuess({ number: value as RuleNumberKind })} />
                </Field>
                <Field label="后缀" hint="题号后面的标点">
                  <input className="settings-input" value={guessing.rule.suffix} spellCheck={false} maxLength={120}
                    placeholder="。或 re:[.．、]?" onChange={event => patchGuess({ suffix: event.target.value })} />
                </Field>
              </div>
              <div className="settings-rule-draft-foot">
                <span>会匹配 <code>{ruleExample(guessing.rule) || "（空）"}</code></span>
                <button type="button" className="settings-rule-draft-add" onClick={addGuessedRule}>加入这个方案</button>
                <button type="button" className="settings-rule-draft-cancel" onClick={() => setGuessing(undefined)}>取消</button>
              </div>
            </div> : null}
          </section>
        </> : null}
      </>}
    </div>
  </SettingsGroup>;
}

/** One rule: a switch, what it matches, and — once opened — the fields that change it. */
function RuleRow({ rule, open, onToggle, onPatch, onRemove, onMove }: {
  rule: RuleEntry;
  open: boolean;
  onToggle(): void;
  onPatch(change: Partial<RuleEntry>): void;
  onRemove(): void;
  onMove(delta: number): void;
}) {
  const summary = ruleSummary(rule);
  return <div className={`settings-rule${rule.enabled ? "" : " is-off"}${open ? " is-open" : ""}`}>
    <div className="settings-rule-head">
      <SettingsSwitch checked={rule.enabled} label={`${ruleExample(rule) || "这条规则"}：${rule.enabled ? "停用" : "启用"}`}
        onChange={checked => onPatch({ enabled: checked })} />
      <button type="button" className="settings-rule-open" aria-expanded={open} onClick={onToggle}>
        <code>{ruleExample(rule) || "（空）"}</code>
        <span>{summary || "没有附加设置"}</span>
        <ChevronDown size={14} className="settings-rule-caret" aria-hidden="true" />
      </button>
      <div className="settings-rule-tools">
        <button type="button" aria-label="上移" title="上移" onClick={() => onMove(-1)}><ArrowUp size={13} aria-hidden="true" /></button>
        <button type="button" aria-label="下移" title="下移" onClick={() => onMove(1)}><ArrowDown size={13} aria-hidden="true" /></button>
        <button type="button" aria-label="删除" title="删除" onClick={onRemove}><Trash2 size={13} aria-hidden="true" /></button>
      </div>
    </div>

    {open ? <div className="settings-rule-form">
      <div className="settings-rule-fields">
        <Field label="分组">
          <AppSelect className="settings-select" label="分组" value={rule.group} options={GROUP_OPTIONS}
            onChange={value => onPatch({ group: value as RuleGroup })} />
        </Field>
        <Field label="前缀" hint="行开头的字样，如「例」「第」">
          <input className="settings-input" value={rule.prefix} spellCheck={false} maxLength={120}
            placeholder="例" onChange={event => onPatch({ prefix: event.target.value })} />
        </Field>
        <Field label="题号">
          <AppSelect className="settings-select" label="题号" value={rule.number} options={NUMBER_OPTIONS}
            onChange={value => onPatch({ number: value as RuleNumberKind })} />
        </Field>
        <Field label="后缀" hint="题号后面的标点，如「】」「.」「、」">
          <input className="settings-input" value={rule.suffix} spellCheck={false} maxLength={120}
            placeholder="。或 re:[.．、]?" onChange={event => onPatch({ suffix: event.target.value })} />
        </Field>
        <Field label="题号怎么显示">
          <AppSelect className="settings-select" label="题号怎么显示" value={rule.numberMode ?? "auto"} options={MODE_OPTIONS}
            onChange={value => onPatch({ numberMode: value as RuleEntry["numberMode"] })} />
        </Field>
        {rule.numberMode === "fixed" ? <Field label="印出来的样子" hint="{n} 是题号">
          <input className="settings-input" value={rule.label ?? ""} spellCheck={false} maxLength={40}
            placeholder="例{n}" onChange={event => onPatch({ label: event.target.value })} />
        </Field> : null}
        {rule.group === "question" ? <Field label="这是什么级别的题">
          <AppSelect className="settings-select" label="题目级别" value={rule.questionLevel ?? "question"} options={LEVEL_OPTIONS}
            onChange={value => onPatch({ questionLevel: value as RuleEntry["questionLevel"] })} />
        </Field> : null}
      </div>

      <div className="settings-rule-toggles">
        <Toggle checked={rule.strip === true} onChange={checked => onPatch({ strip: checked || undefined })}>标记从正文里去掉</Toggle>
        <Toggle checked={rule.ignorePrefixNoise === true} onChange={checked => onPatch({ ignorePrefixNoise: checked || undefined })}>前面多一个「1.」也算</Toggle>
        <Toggle checked={rule.ignoreSpace === true} onChange={checked => onPatch({ ignoreSpace: checked || undefined })}>中间有没有空格都算</Toggle>
        {rule.number === "letter" ? <Toggle checked={rule.caseSensitive === true}
          onChange={checked => onPatch({ caseSensitive: checked || undefined })}>区分大小写</Toggle> : null}
      </div>

      {rule.group === "question" ? <div className="settings-rule-chips-row">
        <span className="settings-rule-chips-label">遇见什么就结束</span>
        <div className="settings-rule-chips" role="group" aria-label="结束于">
          {RULE_UNTIL_OPTIONS.map(value => {
            const on = rule.until?.includes(value) ?? false;
            return <button key={value} type="button" aria-pressed={on} className={on ? "active" : ""}
              onClick={() => {
                const next = toggle(rule.until, value);
                onPatch({ until: next.length ? next : undefined });
              }}>{UNTIL_LABELS[value]}</button>;
          })}
        </div>
      </div> : null}

      <div className="settings-rule-chips-row">
        <span className="settings-rule-chips-label">什么时候才生效</span>
        <div className="settings-rule-chips" role="group" aria-label="生效条件">
          {RULE_WHEN_OPTIONS.map(value => {
            const on = rule.when?.[value] === true;
            return <button key={value} type="button" aria-pressed={on} className={on ? "active" : ""}
              onClick={() => {
                const next: NonNullable<RuleEntry["when"]> = { ...rule.when, [value]: !on };
                for (const key of RULE_WHEN_OPTIONS) if (!next[key]) delete next[key];
                onPatch({ when: Object.keys(next).length ? next : undefined });
              }}>{RULE_WHEN_LABELS[value]}</button>;
          })}
        </div>
      </div>

      <Field label="进阶：直接写正则" hint="留空即可；以 re: 开头表示后面是正则，# 代表题号">
        <input className="settings-input settings-rule-pattern" value={rule.pattern ?? ""} spellCheck={false} maxLength={300}
          placeholder="^[ \t]*(?:例|练习)#" onChange={event => onPatch({ pattern: event.target.value || undefined })} />
      </Field>
    </div> : null}
  </div>;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <div className="settings-rule-field">
    <span className="settings-rule-field-label">{label}</span>
    {children}
    {hint ? <span className="settings-rule-field-hint">{hint}</span> : null}
  </div>;
}

function Toggle({ checked, onChange, children }: { checked: boolean; onChange(checked: boolean): void; children: ReactNode }) {
  return <label className="settings-rule-toggle">
    <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />
    {children}
  </label>;
}

function toggle<T>(list: readonly T[] | undefined, value: T): T[] {
  const items = list ? [...list] : [];
  return items.includes(value) ? items.filter(item => item !== value) : [...items, value];
}
