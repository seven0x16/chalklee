import { ArrowDownToLine, ArrowUpFromLine } from "lucide-react";
import { chalkLeeStyleKeyLabel } from "./paragraphStyleEdits";

/**
 * 顶部工具栏的行距增减：两个按键改的是「光标所在的那一类段落」，不是选中的那几段，也不是数值输入——
 * 改的是样式表，全文这一类一起变，一次撤销。所以旁边一直写着要改哪一类、现在是几倍；光标换到别的类型就跟着换。
 */
export function ChalkLeeLineSteps({ target, lineHeight, onStep }: {
  /** 光标所在段落的样式键，如 `h2`、`body`、`q.practice.stem`；不在段落上时 null。 */
  target: string | null;
  /** 这一类现在的行距倍数；跟随模板、文档没为它设过时 null。 */
  lineHeight: number | null;
  onStep(direction: 1 | -1): void;
}) {
  const name = target ? chalkLeeStyleKeyLabel(target) : "";
  const shown = lineHeight == null ? "" : `${lineHeight} 倍`;
  const hint = target
    ? `「${name}」${shown ? `现在是 ${shown}，` : "现在跟随模板，"}改一次全文这一类一起变`
    : "把光标放到要调行距的段落上：标题、正文或题目的某一部分";
  return <div className="chalklee-line-steps" role="group" aria-label="按类型调行距">
    <button type="button" className="chalklee-line-step" aria-label="减小这一类的行距" title={`${hint}；减小行距`}
      disabled={!target} onMouseDown={event => event.preventDefault()} onClick={() => onStep(-1)}>
      <ArrowDownToLine size={14} />
    </button>
    <button type="button" className="chalklee-line-step" aria-label="增大这一类的行距" title={`${hint}；增大行距`}
      disabled={!target} onMouseDown={event => event.preventDefault()} onClick={() => onStep(1)}>
      <ArrowUpFromLine size={14} />
    </button>
    <small className="chalklee-line-steps-target" title={hint}>
      {target ? <>{name}{shown ? <span>{shown}</span> : null}</> : "行距"}
    </small>
  </div>;
}
