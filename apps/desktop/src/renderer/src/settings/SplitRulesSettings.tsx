import { useEffect, useState } from "react";
import { normalizeSplitRules, type SplitRules } from "../../../shared/conversion/splitRules";
import { SettingsDisclosure, SettingsRow } from "./settingsControls";

const describe = (rules: SplitRules) => JSON.stringify(rules, null, 2);

/**
 * The raw rule arrays, kept as the escape hatch under the scheme editor: anything the fields above
 * cannot express still reaches every conversion through this file.
 */
export function SplitRulesSettings() {
  const [text, setText] = useState("");
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    let current = true;
    const api = window.chalkLee;
    if (typeof api.getSplitRules !== "function") { setText(describe(normalizeSplitRules(undefined))); return () => { current = false; }; }
    api.getSplitRules().then(rules => { if (current) { setText(describe(rules)); setDirty(false); } })
      .catch(error => { if (current) setMessage(error instanceof Error ? error.message : "读取规则失败"); });
    return () => { current = false; };
  }, []);

  const save = async () => {
    try {
      const rules = normalizeSplitRules(JSON.parse(text));
      if (typeof window.chalkLee.saveSplitRules !== "function") throw new Error("当前环境不支持保存规则");
      await window.chalkLee.saveSplitRules(rules);
      setText(describe(rules)); setDirty(false);
      setMessage("已保存为方案「旧规则」并设为当前；也可以在上面另选一个方案。");
    } catch (error) {
      setMessage(error instanceof Error ? `规则未保存：${error.message}` : "规则未保存");
    }
  };

  return <SettingsDisclosure id="general-split-rules-json" title="高级：直接编辑正则">
    <SettingsRow id="general-split-rules" stacked label="识别规则（JSON）"
      description="上面的方案面板能表达绝大多数标记，这里是最后的后门：一份完整配置，保存后作为一个名为「旧规则」的方案生效。正则中的 # 表示 1–3 位题号；留空数组表示禁用该类识别。">
      <div className="settings-split-rules">
        <textarea className="settings-input settings-textarea" aria-label="试题切割规则" value={text} spellCheck={false}
          onChange={event => { setText(event.target.value); setDirty(true); setMessage(""); }} />
        <div className="settings-split-rules-actions">
          <button type="button" disabled={!dirty} onClick={() => void save()}>保存为「旧规则」</button>
          <span role="status">{message}</span>
        </div>
      </div>
    </SettingsRow>
  </SettingsDisclosure>;
}
