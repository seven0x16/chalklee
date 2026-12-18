import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { AI_CLI_DEFAULT_MODEL, AI_THINKING_ORDER, aiProviderPreset, type AiCliProviderId } from "../../../shared/settings/aiProviders";
import { cliSearchPath, resolveCliProgram, runCliProcess, type CliProcessOptions } from "./process";
import { cliErrorMessage } from "./agents";
import { addCodeBuddyModel, addModel, parseModelList, type CliCatalog, type CliModelThinking } from "./modelList";

export type { CliModelThinking } from "./modelList";

const request = (id: number | undefined, method: string, params: object) => JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n";
type Probe = Pick<CliProcessOptions, "args" | "stdin" | "keepStdinOpen" | "onLine">;

function json(line: string) {
  try { return JSON.parse(line); } catch { return undefined; }
}

/** An SDK initialization request, with no user message. "default" describes the CLI's own choice. */
function claude(catalog: CliCatalog): Probe {
  return {
    args: ["--print", "--output-format", "stream-json", "--verbose", "--input-format", "stream-json",
      "--no-session-persistence", "--permission-mode", "dontAsk", "--strict-mcp-config", "--setting-sources", "user", "--tools", ""],
    stdin: JSON.stringify({ type: "control_request", request_id: "models", request: { subtype: "initialize" } }) + "\n",
    onLine(line) {
      const reply = json(line);
      if (reply?.type !== "control_response" || reply.response?.request_id !== "models") return;
      const models = reply.response.response?.models;
      if (!Array.isArray(models)) return;
      for (const model of models) addModel(catalog, model?.value, model?.supportsEffort === false ? [] : model?.supportedEffortLevels);
    }
  };
}

/** Read the effective model and all visible pages of the app-server catalog without starting a thread. */
function codex(catalog: CliCatalog, stop: AbortController): Probe {
  let configured: string | undefined, configRead = false, listed = false;
  let page = 3;
  const seen = new Set<string>();
  return {
    args: ["app-server"], keepStdinOpen: true,
    stdin: request(1, "initialize", { clientInfo: { name: "chalklee", title: "ChalkLee", version: "1" }, capabilities: {} }),
    onLine(line, stdin) {
      const reply = json(line);
      if (!reply || reply.method || stop.signal.aborted) return;
      if (reply.id === 1) {
        if (!reply.result) return stop.abort();
        stdin.write(request(undefined, "initialized", {}) + request(2, "config/read", { includeLayers: false }) + request(page, "model/list", {}));
      } else if (reply.id === 2) {
        configured = reply.result?.config?.model;
        configRead = true;
      } else if (reply.id === page) {
        const models = reply.result?.data;
        if (!Array.isArray(models)) return stop.abort();
        for (const model of models) {
          if (!model || model.hidden) continue;
          const id = model.model ?? model.id;
          addModel(catalog, id, model.supportedReasoningEfforts, AI_THINKING_ORDER);
          if (model.isDefault) catalog.current = id;
        }
        const cursor = reply.result.nextCursor;
        if (typeof cursor === "string" && cursor && !seen.has(cursor)) {
          seen.add(cursor);
          stdin.write(request(++page, "model/list", { cursor }));
        } else listed = true;
      }
      if (listed && configRead) {
        if (configured) catalog.current = configured;
        stop.abort();
      }
    }
  };
}

/** CodeBuddy reports model IDs on a new, non-persistent ACP session. */
function codeBuddy(catalog: CliCatalog, cwd: string, stop: AbortController): Probe {
  let pending = 1;
  return {
    args: ["--acp", "--no-session-persistence", "--strict-mcp-config", "--tools", "", "--permission-mode", "dontAsk"],
    stdin: request(1, "initialize", { protocolVersion: 1, clientCapabilities: {} }), keepStdinOpen: true,
    onLine(line, stdin) {
      const reply = json(line);
      if (stop.signal.aborted || reply?.id !== pending || reply.method) return;
      if (pending === 1 && reply.result?.protocolVersion === 1) {
        pending = 2;
        stdin.write(request(2, "session/new", { cwd, mcpServers: [] }));
        return;
      }
      const models = reply.result?.models?.availableModels;
      if (pending === 2 && Array.isArray(models)) {
        catalog.current = reply.result.models.currentModelId;
        const options = reply.result.configOptions;
        const current = Array.isArray(options) ? options.find(item => item?.id === "thought_level")?.options : undefined;
        for (const model of models) addCodeBuddyModel(catalog, model, current);
      }
      stop.abort();
    }
  };
}

const CATALOG_TIMEOUT_MS = 15_000;

/** A wall-clock deadline, independent of whether the child process ever reports its exit. */
function withDeadline<T>(work: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`读取 ${label} 模型列表超时。`)), CATALOG_TIMEOUT_MS);
    timer.unref();
  });
  return Promise.race([work, deadline]).finally(() => { if (timer) clearTimeout(timer); });
}

/** Always run in an empty folder. Discard all output except validated model IDs and supported levels. */
async function readCatalog(provider: AiCliProviderId, command?: string): Promise<CliCatalog> {
  const preset = aiProviderPreset(provider);
  console.info(`[ai:cli] 开始读取 ${preset.label} 模型列表`);
  const searchPath = await cliSearchPath();
  const program = await resolveCliProgram(preset.cli!.programs, command, searchPath);
  if (!program) throw new Error(`找不到 ${preset.label}，请检查程序位置。`);
  const cwd = await mkdtemp(path.join(os.tmpdir(), "chalklee-models-"));
  const catalog: CliCatalog = { models: new Map() };
  const stop = new AbortController();
  const timeout = AbortSignal.timeout(12_000);
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: searchPath, NO_COLOR: "1" };
  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE_ENTRYPOINT;
  const run = (probe: Probe) => runCliProcess({ ...probe, program, cwd, env, signal: AbortSignal.any([stop.signal, timeout]) });
  try {
    if (provider === "codex") await run(codex(catalog, stop));
    else if (provider === "codebuddy") await run(codeBuddy(catalog, cwd, stop));
    else if (provider === "claude-code") await run(claude(catalog));
    else {
      if (provider === "opencode") {
        env.OPENCODE_DISABLE_PROJECT_CONFIG = "1";
        env.OPENCODE_DISABLE_AUTOUPDATE = "1";
      }
      const lines: string[] = [];
      let size = 0;
      const list = (args: string[]) => run({ args, stdin: "", onLine(line) {
        size += line.length + 1;
        if (size > 16 * 1024 * 1024) stop.abort();
        else lines.push(line);
      } });
      let result = await list(provider === "opencode" ? ["models", "--verbose", "--pure"]
        : provider === "doubao-cli" ? ["model", "list", "--json"] : ["--list-models"]);
      if (provider === "doubao-cli" && !result.aborted && result.code !== 0) {
        const error = json(lines.at(-1) ?? "")?.error;
        throw new Error(cliErrorMessage(provider, error?.message ?? (typeof error === "string" ? error : result.stderr)));
      }
      if (provider === "opencode" && result.code !== 0 && !result.aborted) {
        // Older tools can list IDs even when they cannot print variants.
        lines.length = 0;
        result = await list(["models"]);
      }
      if (result.code === 0 && !result.aborted) parseModelList(catalog, provider, lines);
    }
  } finally {
    await rm(cwd, { recursive: true, force: true }).catch(() => undefined);
  }
  const fail = (message: string): never => { console.warn(`[ai:cli] ${message}`); throw new Error(message); };
  if (timeout.aborted) fail(`读取 ${preset.label} 模型列表超时。`);
  if (!catalog.models.size) fail(`未能读取 ${preset.label} 的模型列表。`);
  console.info(`[ai:cli] 已读取 ${preset.label} 模型列表（${catalog.models.size} 个）`);
  return catalog;
}

// Share a lookup between the model picker, chat and conversion. Reopening the settings list refreshes it.
const catalogs = new Map<string, { value: Promise<CliCatalog>; expires: number }>();
function catalogFor(provider: AiCliProviderId, command = "", refresh = false): Promise<CliCatalog> {
  const now = Date.now();
  for (const [key, entry] of catalogs) if (entry.expires <= now) catalogs.delete(key);
  const key = provider + "\n" + command;
  const cached = catalogs.get(key);
  if (cached && (!refresh || cached.expires === Infinity)) return cached.value;
  const label = aiProviderPreset(provider).label;
  const entry = { value: withDeadline(readCatalog(provider, command), label), expires: Infinity };
  catalogs.set(key, entry);
  entry.value.then(() => { entry.expires = Date.now() + 300_000; }, error => {
    entry.expires = Date.now() + 15_000;
    const detail = error instanceof Error ? error.message : String(error);
    console.warn(`[ai:cli] 读取 ${label} 模型目录未完成：${detail}`);
  });
  return entry.value;
}

export async function listCliModels(provider: AiCliProviderId, command?: string): Promise<string[]> {
  const catalog = await catalogFor(provider, command, true);
  return [...catalog.models.keys()].filter(id => id !== AI_CLI_DEFAULT_MODEL);
}

export async function cliModelThinking(provider: AiCliProviderId, model: string, command?: string): Promise<CliModelThinking> {
  // Missing tools and custom models still work with their own defaults.
  const catalog = await catalogFor(provider, command).catch(() => undefined);
  const id = model === AI_CLI_DEFAULT_MODEL ? catalog?.current ?? model : model;
  return catalog?.models.get(id) ?? { levels: [] };
}
