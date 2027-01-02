import { describe, expect, it, vi } from "vitest";
import { CHALKLEE_TOOLS, chalkLeeTools, toolArguments, toolJsonSchema } from "./catalog";
import { toolDescription, type ToolHost, type ToolSurface } from "./toolKit";
import * as guides from "../guides";
import { ASSISTANT_SYSTEM_PROMPT } from "../assistant/prompt";

vi.mock("electron", () => ({ nativeImage: {} }));

const names = (surface: "assistant" | "mcp") => chalkLeeTools(surface).map(tool => tool.name).sort();
const SHARED = [
  "content_delete", "content_insert", "content_move", "content_update", "conversion_requirements", "conversion_tasks", "document_create", "document_export", "document_outline", "document_preview", "document_questions",
  "document_show", "document_style_read", "document_style_update", "document_versions", "figure_redraw", "file_copy", "file_merge", "file_move", "file_organize", "file_split", "file_trash", "html_update", "plugins",
  "question_basket", "question_insert", "question_search", "question_tags", "question_update", "workspace_create_folder", "workspace_list", "workspace_search"
];

describe("ChalkLee tool catalog", () => {
  it("offers only available formats for document export", () => {
    for (const surface of ["assistant", "mcp"] as const) {
      const tool = chalkLeeTools(surface).find(t => t.name === "document_export")!;
      const request = { path: "试卷.chalklee" };
      expect(toolDescription(tool, surface)).toContain("format:wsd");
      expect(toolArguments(tool, request).format).toBe("pdf");
      expect(toolArguments(tool, { ...request, format: "docx" }).format).toBe("docx");
      expect(toolArguments(tool, { ...request, format: "wsd" }).format).toBe("wsd");
      expect(() => toolArguments(tool, { ...request, format: "unknown" })).toThrow("参数无效");
    }
  });

  it("gives external agents the same everyday tools as ChalkLee AI, plus their own conversion sessions and file import", () => {
    expect(names("mcp")).toEqual([...SHARED,
      "conversion_deliver", "conversion_guide", "conversion_open", "document_import", "document_ocr"
    ].sort());
  });

  it("keeps to ChalkLee AI only what spends the app's model or belongs to the teacher's own assistant", () => {
    expect(names("assistant")).toEqual([...SHARED, "conversion_start", "figure_redraw_start", "memory", "question_fill_answers", "similar_questions", "web_search"].sort());
  });

  it("gives both surfaces one definition of the shared tools", () => {
    const assistant = names("assistant"), mcp = names("mcp");
    expect(assistant.filter(name => mcp.includes(name))).toEqual(SHARED);
    // Confirmation cards are the assistant's; over MCP a confirming tool is announced as destructive for the client to approve.
    for (const tool of CHALKLEE_TOOLS.filter(tool => tool.confirm && tool.surfaces.includes("mcp"))) expect(tool.kind, tool.name).toBe("destructive");
  });

  it("does not point either side to a tool only the other has", () => {
    for (const [surface, other] of [["mcp", "assistant"], ["assistant", "mcp"]] as Array<[ToolSurface, ToolSurface]>) {
      const missing = CHALKLEE_TOOLS.filter(tool => tool.surfaces.includes(other) && !tool.surfaces.includes(surface)).map(tool => tool.name);
      for (const tool of chalkLeeTools(surface)) {
        const text = JSON.stringify([toolDescription(tool, surface), toolJsonSchema(tool)]);
        for (const name of missing) expect(new RegExp(`(?<![a-z_])${name}(?![a-z_])`).test(text), `${surface} ${tool.name} → ${name}`).toBe(false);
      }
    }
  });

  it("tells external agents what ChalkLee AI's prompt says about everyday jobs, where they do those jobs", async () => {
    const described = chalkLeeTools("mcp").map(tool => toolDescription(tool, "mcp")).join("\n");
    const styles = CHALKLEE_TOOLS.find(tool => tool.name === "document_style_read")!;
    const read = async (surface: ToolSurface) => (await styles.execute({ path: "a.chalklee" }, { surface, root: "/w", documents: { readStyle: async () => ({ path: "/w/a.chalklee" }) } } as unknown as ToolHost)).value as { howTo?: string[] };
    const howTo = (await read("mcp")).howTo!.join("\n");
    for (const [name, text] of Object.entries(guides)) {
      expect(ASSISTANT_SYSTEM_PROMPT, name).toContain(text);
      expect(described.includes(text) || howTo.includes(text), name).toBe(true);
    }
    // ChalkLee AI has them in its prompt already.
    expect(await read("assistant")).not.toHaveProperty("howTo");
  });

  it("keeps each description within what an external agent's client passes on", () => {
    // Claude Code keeps the first 4096 characters of a tool description it lists up front.
    for (const tool of chalkLeeTools("mcp")) expect(toolDescription(tool, "mcp").length, tool.name).toBeLessThanOrEqual(4096);
  });

  it("publishes plain JSON Schema objects that reject unknown fields", () => {
    for (const tool of CHALKLEE_TOOLS) {
      const schema = toolJsonSchema(tool);
      expect(schema.type, tool.name).toBe("object");
      expect(schema.additionalProperties, tool.name).toBe(false);
      expect(tool.label, tool.name).toBeTruthy();
    }
  });

  it("fills declared defaults and explains invalid arguments the same way on both surfaces", () => {
    const deliver = CHALKLEE_TOOLS.find(tool => tool.name === "conversion_deliver")!;
    expect(toolArguments(deliver, { sessionId: "12345678-1234-4234-8234-123456789abc", document: "/tmp/a.chalklee", preview: true }))
      .toMatchObject({ sessionId: "12345678-1234-4234-8234-123456789abc", document: "/tmp/a.chalklee", preview: true, html: false });
    expect(() => toolArguments(deliver, { sessionId: "12345678-1234-4234-8234-123456789abc", document: "/tmp/a.chalklee", preview: true, pages: [0] })).toThrow("conversion_deliver 的参数无效");
    const update = CHALKLEE_TOOLS.find(tool => tool.name === "question_update")!;
    expect(() => toolArguments(update, { path: "a.chalklee", edits: [{ questionId: "q1", patch: { attrs: { id: "x" } } }] })).toThrow("question_update 的参数无效");
    expect(toolArguments(update, { path: "a.chalklee", edits: [{ questionId: "q1", patch: { attrs: { score: null } } }] })).toMatchObject({ path: "a.chalklee" });
  });
});

describe("long parameters", () => {
  const style = CHALKLEE_TOOLS.find(tool => tool.name === "document_style_update")!;
  const read = CHALKLEE_TOOLS.find(tool => tool.name === "document_style_read")!;
  const parts = (toolJsonSchema(read).properties as Record<string, { items: { anyOf: { const: string }[] } }>).parts.items.anyOf.map(item => item.const);

  it("tells models only what the long style fields are for, and how to write each when asked", async () => {
    const brief = toolJsonSchema(style), full = JSON.stringify(style.parameters);
    expect(Object.keys(brief.properties as object)).toEqual(Object.keys((style.parameters as unknown as { properties: object }).properties));
    expect(JSON.stringify(brief).length).toBeLessThan(full.length * .4);
    const host = { surface: "assistant", root: "/w", documents: { readStyle: async () => ({ path: "/w/a.chalklee", revision: "r1", watermark: { text: "一中" }, guide: { cover: "封面做法" } }) } } as unknown as ToolHost;
    const value = (await read.execute({ path: "a.chalklee", parts }, host)).value as { revision: string; parts: Record<string, { now: unknown; write: string; guide?: string }> };
    expect(value.revision).toBe("r1");
    expect(Object.keys(value.parts)).toEqual(parts);
    for (const part of parts) expect(value.parts[part].write.length, part).toBeGreaterThan(20);
    expect(value.parts.watermark).toMatchObject({ now: { text: "一中" }, write: expect.stringContaining("angle?: number(-90–90)") });
    expect(value.parts.cover.guide).toBe("封面做法");
    expect(value.parts.classes.write).toContain("color?: #RRGGBB");
  });

  it("still accepts only what the full parameters allow, and shows how to write a field that was wrong", () => {
    const base = { path: "a.chalklee" };
    expect(toolArguments(style, { ...base, watermark: { text: "一中", angle: 0 } })).toMatchObject({ watermark: { text: "一中", angle: 0 } });
    expect(() => toolArguments(style, { ...base, watermark: { text: "一中", rotate: 30 } })).toThrow(/参数无效[\s\S]*watermark 的写法：[\s\S]*angle\?: number/);
  });

  it("reads a field sent as JSON in a string, but leaves words that look like JSON alone", () => {
    expect(toolArguments(style, { path: "a.chalklee", cover: '{"title":"期中复习"}' })).toMatchObject({ cover: { title: "期中复习" } });
    expect(toolArguments(style, { path: "a.chalklee", watermark: "[2026]" })).toMatchObject({ watermark: "[2026]" });
  });
});
