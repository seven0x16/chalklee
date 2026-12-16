import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { CHALKLEE_SCHEMA_VERSION, chalkLeePageDecorationIssues, chalkLeeSchemaErrors, validateChalkLeeBoxStyleCss, validateChalkLeeDesign } from "@chalklee/format";
import { CHALKLEE_BOX_KEYWORD_LIMIT, CHALKLEE_BOX_KEYWORD_MAX_LENGTH, CHALKLEE_BUILTIN_LAYOUTS, CHALKLEE_RESERVED_LAYOUT_NAMES, chalkLeeLayoutFramesAsBoxes, type ChalkLeeLayout } from "../../shared/document/layouts";

export const MAX_SAVED_LAYOUTS = 40;
const NAME_LIMIT = 40;

/** Layouts the teacher saved from a document, shared by every workspace. Built-in ones come first. */
export class LayoutLibrary {
  private items: ChalkLeeLayout[] | null = null;
  private writes: Promise<unknown> = Promise.resolve();
  constructor(private readonly file: string) {}

  async saved(): Promise<ChalkLeeLayout[]> {
    if (!this.items) {
      try {
        const value = JSON.parse(await readFile(this.file, "utf8"));
        // Layouts saved before frames became boxes read with their 例题 and 变式训练 as box styles. A file from before
        // 2026-12-05 may name a layout for new documents; there is no such layout now and the name is dropped.
        this.items = Array.isArray(value?.layouts) ? value.layouts.map((item: unknown) => item && typeof item === "object" ? chalkLeeLayoutFramesAsBoxes(item as ChalkLeeLayout) : item)
          .filter(isLayout).slice(0, MAX_SAVED_LAYOUTS) : [];
      } catch { this.items = []; }
    }
    return structuredClone(this.items!);
  }

  async list(): Promise<Array<ChalkLeeLayout & { builtIn: boolean }>> {
    return [...CHALKLEE_BUILTIN_LAYOUTS.map(layout => ({ ...structuredClone(layout), builtIn: true })), ...(await this.saved()).map(layout => ({ ...layout, builtIn: false }))];
  }

  async find(name: string): Promise<ChalkLeeLayout | null> {
    const wanted = name.trim();
    const layouts = await this.list();
    const found = layouts.find(layout => !layout.builtIn && layout.name === wanted) ?? layouts.find(layout => layout.name === wanted);
    if (!found) return null;
    const { builtIn: _builtIn, ...layout } = found;
    return layout;
  }

  /** Saving under an existing name of the teacher's replaces it; built-in names stay the app's. */
  async save(layout: ChalkLeeLayout): Promise<ChalkLeeLayout[]> {
    const name = layout.name.replace(/\s+/g, " ").trim();
    if (!name) throw new Error("请给模板起一个名字。");
    if (name.length > NAME_LIMIT) throw new Error(`模板名称不超过 ${NAME_LIMIT} 个字。`);
    if (reserved(name)) throw new Error(`“${name}”是内置模板的名称，请换一个名字。`);
    const entry = { ...structuredClone(layout), name };
    if (!isLayout(entry)) throw new Error("这份文档的模板无法保存，请检查样式后重试。");
    const items = await this.saved();
    // A layout saved again, as from its sample paper, keeps its place among the teacher's.
    const index = items.findIndex(item => item.name === name);
    if (index >= 0) return this.write(items.map((item, at) => at === index ? entry : item));
    if (items.length >= MAX_SAVED_LAYOUTS) throw new Error(`最多保存 ${MAX_SAVED_LAYOUTS} 个模板，请先删除不再使用的。`);
    return this.write([...items, entry]);
  }

  /** A new name for one of the teacher's layouts; documents that used it keep their look. */
  async rename(name: string, next: string): Promise<ChalkLeeLayout[]> {
    const wanted = next.replace(/\s+/g, " ").trim();
    if (!wanted) throw new Error("请给模板起一个名字。");
    if (wanted.length > NAME_LIMIT) throw new Error(`模板名称不超过 ${NAME_LIMIT} 个字。`);
    if (reserved(wanted)) throw new Error(`“${wanted}”是内置模板的名称，请换一个名字。`);
    const items = await this.saved();
    if (wanted !== name && items.some(item => item.name === wanted)) throw new Error(`已有名为“${wanted}”的模板。`);
    const index = items.findIndex(item => item.name === name);
    if (index < 0) throw new Error("找不到这个模板，可能已被删除。");
    items[index] = { ...items[index], name: wanted, ...(items[index].design ? { design: { ...items[index].design!, name: wanted } } : {}) };
    return this.write(items);
  }

  /** Forget one of the teacher's layouts; documents that used it keep their look. */
  async delete(name: string): Promise<ChalkLeeLayout[]> {
    const items = await this.saved();
    return this.write(items.filter(item => item.name !== name));
  }

  private write(items: ChalkLeeLayout[]): Promise<ChalkLeeLayout[]> {
    this.items = items;
    const write = this.writes.then(async () => {
      await mkdir(path.dirname(this.file), { recursive: true });
      const temporary = `${this.file}.${randomUUID()}.next`;
      await writeFile(temporary, JSON.stringify({ version: 1, layouts: items }), { mode: 0o600 });
      await rename(temporary, this.file);
    });
    this.writes = write.catch(() => undefined);
    return write.then(() => structuredClone(items));
  }
}

/** Built-in names stay the app's, and so does 标准, what documents that took the plain look before still call it. */
const reserved = (name: string) => CHALKLEE_BUILTIN_LAYOUTS.some(item => item.name === name) || CHALKLEE_RESERVED_LAYOUT_NAMES.includes(name);

/** A saved layout is checked as the appearance of a minimal document would be. */
function isLayout(value: unknown): value is ChalkLeeLayout {
  if (!value || typeof value !== "object") return false;
  const layout = value as ChalkLeeLayout;
  if (typeof layout.name !== "string" || !layout.name.trim()) return false;
  try {
    if (layout.design?.css) validateChalkLeeDesign(layout.design.css);
    for (const style of Object.values(layout.boxStyles ?? {})) if (style.css) validateChalkLeeBoxStyleCss(style.css);
  } catch { return false; }
  const now = new Date(0).toISOString();
  const probe = {
    schemaVersion: CHALKLEE_SCHEMA_VERSION, id: "layout", metadata: { title: "模板", createdAt: now, updatedAt: now }, content: { type: "doc", content: [] },
    appearance: {
      ...(layout.design ? { design: layout.design } : {}),
      page: { size: "A4", orientation: "portrait", background: { type: "solid", color: "#ffffff" }, printBackground: false, ...layout.page, marginsPt: { top: 45, right: 54, bottom: 72, left: 54, ...layout.page?.marginsPt } },
      body: { fontFamilies: ["serif"], fontSizePt: 10.5, lineHeight: 1.5, color: "#000000", ...layout.body },
      defaults: { questionStyleRef: "q", optionStyleRef: "o", answerStyleRef: "a", analysisStyleRef: "n", ...(layout.boxStyleRef ? { boxStyleRef: layout.boxStyleRef } : {}) },
      questionStyles: { q: {} }, optionStyles: { o: { marker: "label", layout: "auto" } }, answerStyles: { a: { label: "答案" } }, analysisStyles: { n: { label: "解析" } },
      ...(layout.boxStyles ? { boxStyles: layout.boxStyles } : {}),
      ...(layout.headerFooter ? { headerFooter: layout.headerFooter } : {}),
      ...(layout.headingNumbering ? { headingNumbering: layout.headingNumbering } : {}),
      ...(layout.questionNumbering ? { questionNumbering: layout.questionNumbering } : {}),
      ...(layout.pageDecorations ? { pageDecorations: layout.pageDecorations } : {}),
      ...(layout.styles ? { styles: layout.styles } : {})
    }
  };
  if (chalkLeeSchemaErrors(probe).length > 0) return false;
  // The skeleton a template starts a document with has to be a body the editor can open. Empty 题目 regions are
  // allowed there: a template may hold a 例题 box with nothing in it yet.
  if (layout.content !== undefined && chalkLeeSchemaErrors({ ...probe, content: layout.content }, { fragment: true }).length > 0) return false;
  if (layout.boxKeywords !== undefined) {
    if (!layout.boxKeywords || typeof layout.boxKeywords !== "object" || Array.isArray(layout.boxKeywords)) return false;
    for (const [ref, words] of Object.entries(layout.boxKeywords)) {
      if (!layout.boxStyles?.[ref] || !Array.isArray(words) || words.length > CHALKLEE_BOX_KEYWORD_LIMIT) return false;
      if (words.some(word => typeof word !== "string" || !word.trim() || Array.from(word.trim()).length > CHALKLEE_BOX_KEYWORD_MAX_LENGTH)) return false;
    }
  }
  return chalkLeePageDecorationIssues(layout.pageDecorations).length === 0
    && (!layout.boxStyleRef || Boolean(layout.boxStyles?.[layout.boxStyleRef]));
}
