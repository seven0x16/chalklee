/**
 * 「另存为模板」不在文件树里点：那里只点得到文件，点不到文档现在的样子。文件树右键说一声是哪一份，正在编辑它的
 * 编辑器听见了再把样子交出来。文档的样子（标题、盒子、题号、页面）只有编辑器知道，菜单不必去猜，也不该为它读一遍
 * 整份文件。
 */
export const CHALKLEE_SAVE_AS_TEMPLATE_EVENT = "chalklee:save-as-template";

/** 从文件树叫的那一份还没打开：等它打开、编辑器起来后自己来取，不然这一声就丢了。 */
let wanted: string | null = null;

/** 请 `path` 那份文档把现在的样子存成模板；不带路径时问眼下正在编辑的那份。 */
export function askChalkLeeSaveAsTemplate(path?: string) {
  wanted = path ?? null;
  const event = new window.Event(CHALKLEE_SAVE_AS_TEMPLATE_EVENT);
  Object.defineProperty(event, "detail", { value: { path: path ?? null }, enumerable: true });
  window.dispatchEvent(event);
}

/** 打开中的文档问一句「是不是要存我」；问到的就记下来，免得以后又开一份同样的文档时再弹一次。 */
export function takeChalkLeeSaveAsTemplateRequest(path: string): boolean {
  if (wanted !== path) return false;
  wanted = null;
  return true;
}
