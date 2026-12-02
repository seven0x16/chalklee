/**
 * ChalkLee document → Markdown serializer.
 *
 * Images are written next to the .md file by the main process; the serializer
 * only emits relative paths. Question, answer and analysis markers come from the
 * user's split rules when configured, so a round trip through Markdown keeps the
 * same markers the conversion recognized.
 */
import { chalkLeeQuestionPlaces } from "./numbering";
import { outputSolutionEntries, type DocumentOutputOptions } from "./output";
import type { SplitRules } from "../conversion/splitRules";
import type { ChalkLeeArchive, ChalkLeeBlockNode, ChalkLeeInlineNode, ChalkLeeQuestionNode, ChalkLeeQuestionGroupNode } from "@chalklee/format";

export interface MdExportOptions extends DocumentOutputOptions {
  splitRules?: SplitRules;
  /** Base name used for the local image folder, without extension. */
  assetFolder?: string;
}

export interface MdExportResult {
  markdown: string;
  /** Relative path from the .md file → bytes to write. */
  assets: Array<{ path: string; data: Uint8Array }>;
}

const mediaExtension: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg",
};

function markerFrom(rules: SplitRules | undefined, kind: "answer" | "analysis", fallback: string): string {
  const source = rules?.[kind === "answer" ? "answerMarkers" : "analysisMarkers"]?.[0];
  if (!source) return fallback;
  // Prefer a Chinese bracketed label such as 【答案】; otherwise take the first
  // readable literal alternative and strip regex syntax.
  const bracketed = source.match(/【[^\]】|\\]+】/);
  if (bracketed) return bracketed[0].replace(/[\\\[\] ]/g, "");
  const first = source.split("|")[0].replace(/^\^/, "").replace(/\[ \\t\]\*|\(\?:|\\/g, "");
  const literal = first.match(/[\u4e00-\u9fa5A-Za-z]{2,}/)?.[0];
  return literal || fallback;
}

function inlineText(node: ChalkLeeInlineNode): string {
  switch (node.type) {
    case "text": return escapeText(node.text);
    case "hardBreak": return "  \n";
    case "mathInline": return `$${node.attrs.latex}$`;
    case "imageInline": {
      const alt = node.attrs.alt || "图片";
      return node.attrs.assetId ? `![${escapeText(alt)}](images/${node.attrs.assetId})` : `![${escapeText(alt)}]()`;
    }
    case "blank": return node.attrs.label ? `____${node.attrs.label}____` : "____";
    default: return "";
  }
}

function escapeText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/([*_`\[\]])/g, "\\$1");
}

export function createChalkLeeMarkdown(archive: ChalkLeeArchive, options: MdExportOptions = {}): MdExportResult {
  const document = archive.document;
  const assets: MdExportResult["assets"] = [];
  const written = new Set<string>();
  const lines: string[] = [];
  const places = chalkLeeQuestionPlaces(document.content.content);
  const answerMarker = markerFrom(options.splitRules, "answer", "【答案】");
  const analysisMarker = markerFrom(options.splitRules, "analysis", "【解析】");

  const localImage = (assetId: string): string | undefined => {
    const asset = archive.manifest.assets.find(item => item.id === assetId), data = archive.assets[assetId];
    if (!asset || !data) return undefined;
    const extension = asset.mediaType ? mediaExtension[asset.mediaType] ?? asset.path.split(".").pop() : "png";
    const name = `${assetId.replace(/[^a-zA-Z0-9_-]/g, "_")}.${extension ?? "png"}`;
    const path = `images/${name}`;
    if (!written.has(path)) { written.add(path); assets.push({ path, data }); }
    return path;
  };

  const inline = (nodes: readonly ChalkLeeInlineNode[] | undefined) => (nodes ?? []).map(inlineText).join("");
  const blocks = (nodes: readonly ChalkLeeBlockNode[] | undefined, depth = 0): string[] => {
    const output: string[] = [];
    for (const node of nodes ?? []) {
      switch (node.type) {
        case "paragraph": {
          const text = inline(node.content);
          if (text.trim()) output.push(text);
          break;
        }
        case "heading": {
          const level = Math.min(6, Math.max(1, (node.attrs.level ?? 2) + depth));
          output.push(`${"#".repeat(level)} ${inline(node.content)}`);
          break;
        }
        case "blockMath": output.push(`$$\n${node.attrs.latex}\n$$`); break;
        case "image": {
          const path = localImage(node.attrs.assetId);
          output.push(path ? `![${escapeText(node.attrs.alt || node.attrs.caption || "图片")}](${path})` : `![${escapeText(node.attrs.alt || "图片")}]()`);
          break;
        }
        case "graphic": output.push(`![${escapeText(node.attrs.alt ?? "图形")}](images/${node.attrs.id}.svg)`, ""); assets.push({ path: `images/${node.attrs.id}.svg`, data: new TextEncoder().encode(node.attrs.svg) }); break;
        case "divider": output.push("---"); break;
        case "pageBreak": output.push(""); break;
        case "answerLines": output.push((node.content ?? []).map(() => "____").join("\n")); break;
        case "table": {
          const rows = node.content.map(row => row.content.map(cell => cell.content.map(part => part.type === "paragraph" ? inline(part.content) : part.type === "blockMath" ? `$${part.attrs.latex}$` : `![图片]()`).join(" ").replace(/\|/g, "\\|")).join(" | "));
          if (rows.length) { output.push(rows[0]); output.push(rows[0].replace(/[^|]/g, "-")); output.push(...rows.slice(1)); }
          break;
        }
        case "box": output.push(...blocks(node.content, depth)); break;
        default: {
          // Region nodes (stem/material/answer/analysis/options) hold the same block shapes.
          const region = node as unknown as { content?: ChalkLeeBlockNode[] };
          if (region.content) output.push(...blocks(region.content, depth));
          break;
        }
        case "question": case "questionGroup": output.push(...question(node, depth)); break;
      }
    }
    return output;
  };

  const question = (node: ChalkLeeQuestionNode | ChalkLeeQuestionGroupNode, depth: number): string[] => {
    const number = node.attrs.number;
    const label = number.mode === "fixed" ? number.label : number.mode === "none" || number.mode === "continue" ? "" : String(places.get(node.attrs.id) ?? "");
    const stem = node.content.find(part => part.type === "questionStem" || part.type === "questionMaterial");
    const output: string[] = [];
    output.push(`${label ? `${escapeText(label)}. ` : ""}${stem ? blocks([stem as unknown as ChalkLeeBlockNode], depth).join(" ") : ""}`.trim());
    for (const part of node.content) {
      if (part.type === "optionGroup") {
        for (const option of part.content) {
          const text = blocks(option.content as unknown as ChalkLeeBlockNode[], depth).join(" ").trim();
          output.push(`- ${escapeText(option.attrs.label)}. ${text}`);
        }
      } else if (part.type === "subQuestionList") {
        for (const child of part.content as unknown as ChalkLeeQuestionNode[]) output.push(...question(child, depth + 1));
      } else if (part.type === "questionAnswer") {
        if (options.answers === false) continue;
        output.push(`**${answerMarker}** ${blocks(part.content as unknown as ChalkLeeBlockNode[], depth).join(" ").trim()}`);
      } else if (part.type === "questionAnalysis") {
        if (options.analysis === false) continue;
        output.push(`**${analysisMarker}** ${blocks(part.content as unknown as ChalkLeeBlockNode[], depth).join(" ").trim()}`);
      }
    }
    return output;
  };

  const body = blocks(document.content.content);
  // The document's own content carries its heading; do not synthesize a second title.
  lines.push(...body);
  // A solution appendix mirrors the Word/PDF export when placement is "end".
  if (options.solutionPlacement === "end") {
    const entries = outputSolutionEntries(document, options);
    if (entries.length) {
      lines.push("", "## 参考答案与解析", "");
      for (const entry of entries) {
        lines.push(`**${entry.label}**`);
        for (const part of entry.question.content) {
          if (part.type === "questionAnswer" && options.answers !== false) lines.push(`- ${answerMarker} ${blocks(part.content as unknown as ChalkLeeBlockNode[]).join(" ").trim()}`);
          if (part.type === "questionAnalysis" && options.analysis !== false) lines.push(`- ${analysisMarker} ${blocks(part.content as unknown as ChalkLeeBlockNode[]).join(" ").trim()}`);
        }
      }
    }
  }
  const markdown = lines.join("\n").replace(/\n{3,}/g, "\n\n") + "\n";
  return { markdown, assets };
}
