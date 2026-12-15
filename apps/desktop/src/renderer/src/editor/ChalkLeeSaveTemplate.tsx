import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ChalkLeeLayout } from "../../../shared/document/layouts";
import { SettingsSwitch } from "../settings/settingsControls";

const NAME_LIMIT = 40;

/**
 * 另存为模板：这份文档现在的样子存成一套模板，标题、正文、题的样式、盒子、题号、页眉页脚都一起存下来，以后新建
 * 或换模板时就能选它。名字由老师起；同名就是替换那一套，模板库里其它文档在模板里再点一下才会换上新样子。
 */
export function ChalkLeeSaveTemplateDialog({ layout, contentLayout, onSaved, onClose }: {
  /** The document's look as it is now; its name, if it has one, is suggested as “某某 副本”. */
  layout: ChalkLeeLayout;
  /** The same look with the document's words in it, for a template new documents are laid out with. */
  contentLayout?: ChalkLeeLayout;
  onSaved(name: string): void;
  onClose(): void;
}) {
  const base = layout.name ? `${layout.name} 副本` : "我的模板";
  const [name, setName] = useState(() => base.slice(0, NAME_LIMIT));
  const [withContent, setWithContent] = useState(false);
  const [names, setNames] = useState<ReadonlySet<string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const panel = useRef<HTMLFormElement>(null);

  useEffect(() => {
    panel.current?.focus();
    const input = panel.current?.querySelector("input");
    input?.focus();
    // 名字整段选中，一打字就换掉；测试环境里的输入框没有这个动作。
    input?.select?.();
  }, []);
  useEffect(() => {
    let live = true;
    window.chalkLee.listLayouts().then(items => { if (live) setNames(new Set(items.map(item => item.name))); })
      .catch(() => { if (live) setNames(new Set()); });
    return () => { live = false; };
  }, []);

  const cleaned = name.replace(/\s+/g, " ").trim();
  const taken = Boolean(cleaned && names?.has(cleaned));
  const problem = !cleaned ? "给模板起一个名字。" : cleaned.length > NAME_LIMIT ? `名字不超过 ${NAME_LIMIT} 个字。` : "";

  const save = async () => {
    if (busy || problem) return;
    setBusy(true);
    setError("");
    try {
      // 连内容存下时，新建的文档照这份的段落摆好；不带内容时只留下样子。
      const kept = withContent && contentLayout ? contentLayout : layout;
      await window.chalkLee.saveLayout({ ...kept, name: cleaned, ...(kept.design ? { design: { ...kept.design, name: cleaned } } : {}) });
      setBusy(false);
      onSaved(cleaned);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "没能保存模板，请重试。");
      setBusy(false);
    }
  };

  return createPortal(<div className="chalklee-dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <form ref={panel} className="chalklee-save-template" role="dialog" aria-modal="true" aria-label="另存为模板" tabIndex={-1}
      onSubmit={event => { event.preventDefault(); void save(); }}
      onKeyDown={event => { event.stopPropagation(); if (event.key === "Escape") onClose(); }}>
      <header>
        <div>
          <h2>另存为模板</h2>
          <p className="chalklee-save-template-lead">把这份文档现在的样子存成一套模板：标题、正文、题的样式、盒子、题号、页眉页脚都一起存。以后新建文档或换模板时就能选它。</p>
        </div>
        <button type="button" className="chalklee-save-template-close" aria-label="关闭" title="关闭" onClick={onClose}><X size={15} /></button>
      </header>
      <label className="chalklee-save-template-name">
        <span>模板名称</span>
        <input value={name} maxLength={NAME_LIMIT} aria-label="模板名称" aria-invalid={Boolean(problem) || undefined} onChange={event => setName(event.target.value)} />
      </label>
      <p className="chalklee-save-template-hint" role="status">
        {problem || (taken ? `已有同名模板“${cleaned}”，保存会替换它；用过它的文档在模板里再点一下才换上新样子。` : "名字可以随时在模板里改。")}
      </p>
      {contentLayout ? <div className="chalklee-save-template-content">
        <div className="chalklee-save-template-content-row">
          <span>连里面的段落一起存</span>
          <SettingsSwitch label="连里面的段落一起存" checked={withContent} onChange={setWithContent} />
        </div>
        <small>以后新建文档时照这份摆好（标题、盒子、题目都在），只改字；不打开就只存样子，新建的是空白讲义。</small>
      </div> : null}
      {error ? <p className="chalklee-save-template-error" role="alert">{error}</p> : null}
      <footer>
        <button type="button" onClick={onClose}>取消</button>
        <button type="submit" className="is-primary" disabled={Boolean(problem) || busy}>{busy ? "正在保存" : taken ? "替换模板" : "存为模板"}</button>
      </footer>
    </form>
  </div>, document.body);
}
