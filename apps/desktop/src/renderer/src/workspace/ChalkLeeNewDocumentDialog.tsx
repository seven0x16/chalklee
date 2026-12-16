import { CHALKLEE_STANDARD_APPEARANCE } from "@chalklee/format";
import { Check, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CHALKLEE_NO_LAYOUT, type ChalkLeeLayout } from "../../../shared/document/layouts";
import { ChalkLeeLookSheet } from "../editor/ChalkLeeLayoutGallery";

/** 不用模板时开场的样子：标准外观。 */
const STANDARD: ChalkLeeLayout = { name: CHALKLEE_NO_LAYOUT };

/**
 * 新建 ChalkLee 时先挑一套模板：挑到的整套样子（标题、盒子、题号、页眉页脚）就是新文档的开场，带内容的模板还会
 * 把它的骨架摆好，老师只改字。没有可挑的模板时这一步不来，新建照旧是标准外观。
 */
export function ChalkLeeNewDocumentDialog({ name, layouts, onPick, onClose }: {
  /** The name just typed in the tree, so the teacher sees what is being made. */
  name: string;
  /** The teacher's own templates; the built-in looks are only a starting point and are applied later. */
  layouts: ChalkLeeLayout[];
  onPick(layout: ChalkLeeLayout): void;
  onClose(): void;
}) {
  // A new document opens in the plain look unless the teacher picks one of their own.
  const [picked, setPicked] = useState<string>(CHALKLEE_NO_LAYOUT);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.focus();
    panel.current?.querySelector<HTMLElement>("[aria-checked='true']")?.focus();
  }, []);
  const choices = [STANDARD, ...layouts.filter(layout => layout.name !== CHALKLEE_NO_LAYOUT)];
  const chosen = choices.find(layout => layout.name === picked) ?? STANDARD;
  const confirm = () => onPick(chosen);
  return createPortal(<div className="chalklee-dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={panel} className="chalklee-new-document" role="dialog" aria-modal="true" aria-label="用哪套模板新建" tabIndex={-1}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key === "Escape") onClose();
        else if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); confirm(); }
      }}>
      <header>
        <div>
          <h2>用哪套模板新建</h2>
          <p className="chalklee-new-document-lead">《{name.replace(/\.chalklee$/i, "")}》从这套模板开始：标题、正文、题的样式、盒子、题号、页眉页脚都照它。带内容的模板还会把它常有的段落摆好。</p>
        </div>
        <button type="button" className="chalklee-new-document-close" aria-label="关闭" title="关闭" onClick={onClose}><X size={15} /></button>
      </header>
      <div className="chalklee-new-document-choices" role="radiogroup" aria-label="模板">
        {choices.map(layout => {
          const active = layout.name === chosen.name;
          return <button key={layout.name} type="button" role="radio" aria-checked={active}
            className="chalklee-box-style-thumb chalklee-layout-thumb chalklee-new-document-choice"
            title={layout.name === CHALKLEE_NO_LAYOUT ? "标准外观：跟随应用现在的样子" : layout.content ? `${layout.name}（带内容）` : layout.name}
            onClick={() => setPicked(layout.name)} onDoubleClick={() => onPick(layout)}>
            <ChalkLeeLookSheet layout={layout} body={CHALKLEE_STANDARD_APPEARANCE.body} />
            <small>{layout.name === CHALKLEE_NO_LAYOUT ? "标准外观" : layout.name}{layout.content ? <span className="chalklee-layout-default-badge">带内容</span> : null}</small>
            {active ? <span className="chalklee-new-document-check" aria-hidden="true"><Check size={12} strokeWidth={3} /></span> : null}
          </button>;
        })}
      </div>
      <footer>
        <p className="chalklee-new-document-hint" role="status">{chosen.name === CHALKLEE_NO_LAYOUT ? "新建后也能随时在模板里换。" : `《${name.replace(/\.chalklee$/i, "")}》会照“${chosen.name}”排好，之后改动不影响这套模板。`}</p>
        <button type="button" onClick={onClose}>取消</button>
        <button type="button" className="is-primary" onClick={confirm}>新建</button>
      </footer>
    </div>
  </div>, document.body);
}
