import { spawn } from "node:child_process";
import { access, mkdir, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { app, shell } from "electron";
import type { RedrawEngineStatus } from "../../shared/contracts";
import { getAiSettings } from "../settings/ai";

/**
 * What the teacher may write in `redraw-engine.json` in the app's data folder, when the usual places do not hold
 * the LaTeX engine. Everything here is optional: with no file at all, the engine is looked for where it is expected.
 */
export interface RedrawEngineConfig {
  /** The tectonic executable. */
  tectonic?: string;
  /** A folder of already-downloaded packages, so compiling needs no network. */
  cache?: string;
  /** A complete bundle (folder or tar), for a machine that never goes online. */
  bundle?: string;
  /** Never download: a package that is not local fails with a message instead. */
  offline?: boolean;
}

/** Readiness is what the editor asks before it spends anything; its shape lives with the IPC contract. */
export type { RedrawEngineStatus };

const CONFIG_FILE = "redraw-engine.json";
const EXE = process.platform === "win32" ? "tectonic.exe" : "tectonic";
/** A version probe is cheap, but not on every click — and short, because a teacher may be copying files into place. */
const STATUS_TTL_MS = 10_000;

/** Where this app version keeps the optional skill folder it may ship or a teacher may unpack. */
export function redrawEngineRoot(packaged = app.isPackaged) {
  return packaged
    ? path.join(process.resourcesPath, "skills", "image-redraw")
    : path.resolve(app.getAppPath(), "resources", "skills", "image-redraw");
}

/** One folder teachers can fill by hand: a copied TeX cache in `cache/`, a bundle in `bundle/`. */
export function redrawTexFolder() {
  return path.join(app.getPath("userData"), "tex");
}

/**
 * Where the engine may be, most specific first. `TECTONIC` is honoured because it is what the image-redraw skill
 * itself uses, so a machine set up for that skill needs no further configuration here.
 */
export function engineCandidates(config: RedrawEngineConfig, root: string, folder: string, env: NodeJS.ProcessEnv = process.env): string[] {
  const configured = config.tectonic?.trim();
  return [
    ...(configured ? [configured] : []),
    path.join(root, "bin", EXE),
    // The folder the notice offers, so a teacher who follows the message is understood on the next click.
    path.join(folder, "bin", EXE),
    ...(env.CHALKLEE_TECTONIC?.trim() ? [env.CHALKLEE_TECTONIC.trim()] : []),
    ...(env.TECTONIC?.trim() ? [env.TECTONIC.trim()] : []),
    EXE
  ];
}

/** Where downloaded packages may already be, most specific first. */
export function cacheCandidates(config: RedrawEngineConfig, root: string, folder: string, env: NodeJS.ProcessEnv = process.env): string[] {
  const configured = config.cache?.trim();
  const localAppData = env.LOCALAPPDATA?.trim();
  const home = env.HOME?.trim();
  const xdg = env.XDG_CACHE_HOME?.trim();
  return [
    ...(configured ? [configured] : []),
    path.join(folder, "cache"),
    ...(env.CHALKLEE_TECTONIC_CACHE?.trim() ? [env.CHALKLEE_TECTONIC_CACHE.trim()] : []),
    ...(env.TECTONIC_CACHE_DIR?.trim() ? [env.TECTONIC_CACHE_DIR.trim()] : []),
    path.join(root, "cache"),
    // What tectonic itself uses when nothing is configured: the same folder, so a machine that has ever compiled
    // already works offline. Since 0.15 that is `TectonicProject/Tectonic/cache` on Windows, and the platform cache
    // folder elsewhere — the older `Tectonic` names stay because an earlier version may still have left one behind.
    ...(localAppData ? [
      path.join(localAppData, "TectonicProject", "Tectonic", "cache"),
      path.join(localAppData, "Tectonic"), path.join(localAppData, "Tectonic", "Cache")
    ] : []),
    ...(xdg ? [path.join(xdg, "Tectonic")] : []),
    ...(home ? [path.join(home, "Library", "Caches", "Tectonic"), path.join(home, ".cache", "Tectonic")] : [])
  ];
}

/** A bundle the teacher dropped in the folder, in either shape tectonic accepts. */
export function bundleCandidate(config: RedrawEngineConfig, folder: string): string | null {
  return config.bundle?.trim() || path.join(folder, "bundle");
}

/**
 * What to tell a teacher whose machine cannot redraw locally. It says where the engine was looked for and what to
 * do — never that the feature silently uses the model instead, because that would cost them money unasked.
 */
export function missingEngineNotice(status: { folder: string }): string {
  return [
    "本机没有找到 LaTeX 引擎（tectonic），所以没有开始重绘。",
    `把 tectonic 放进 ${path.join(status.folder, "bin")}，`,
    `把下载好的 TeX 宏包（ctex 等）放进 ${path.join(status.folder, "cache")}，`,
    "之后就不必联网；也可以先用「AI 重绘」，那一条不需要本地引擎。"
  ].join("");
}

/**
 * Local redrawing is not model-free: the model reads the figure and writes TikZ, and this machine only compiles it.
 * Said whenever the model is the missing half, because someone expecting a wholly local feature deserves to know.
 */
export const LOCAL_REDRAW_MODEL_NOTICE =
  "本地重绘要先用模型把这张图读成 TikZ 代码，再由这台电脑编译，所以模型服务是必需的一步。"
  + "如果只想让图片清楚一些、不牵涉模型，用工具栏的「清晰化」。";

type EngineFacts = Omit<RedrawEngineStatus, "modelReady" | "modelNotice">;

let cached: { at: number; value: EngineFacts } | null = null;

/** Forget what was found, after the folder or the configuration changed. */
export function forgetRedrawEngine() {
  cached = null;
}

/**
 * Whether this machine can redraw locally, and what it still needs. The engine is remembered for a moment; the
 * model is read every time, so a teacher who has just added one does not have to wait for a stale answer.
 */
export async function redrawEngineStatus(): Promise<RedrawEngineStatus> {
  const engine = await engineFacts();
  const { ready } = await getAiSettings("conversion");
  return { ...engine, modelReady: ready, modelNotice: ready ? "" : LOCAL_REDRAW_MODEL_NOTICE };
}

async function engineFacts(): Promise<EngineFacts> {
  if (cached && Date.now() - cached.at < STATUS_TTL_MS) return cached.value;
  const folder = redrawTexFolder();
  const root = redrawEngineRoot();
  const config = await readConfig();
  const searched = engineCandidates(config, root, folder);
  let tectonic: string | null = null, version: string | null = null;
  for (const candidate of searched) {
    version = await engineVersion(candidate);
    if (version) { tectonic = candidate; break; }
  }
  let cacheDir: string | null = null, cacheWarm = false;
  for (const candidate of cacheCandidates(config, root, folder)) {
    if (!await exists(candidate)) continue;
    cacheDir = candidate;
    cacheWarm = await warmCache(candidate);
    if (cacheWarm) break;
  }
  const bundle = bundleCandidate(config, folder);
  const value: EngineFacts = {
    installed: Boolean(tectonic), tectonic, version, cacheDir, cacheWarm,
    bundle: bundle && await exists(bundle) ? bundle : null,
    offline: config.offline === true, folder, searched, notice: ""
  };
  value.notice = tectonic ? "" : missingEngineNotice(value);
  cached = { at: Date.now(), value };
  return value;
}

/** Opens the folder named in the notice, creating it so there is somewhere to drop the files. */
export async function openRedrawTexFolder(): Promise<void> {
  const folder = redrawTexFolder();
  await mkdir(path.join(folder, "bin"), { recursive: true });
  await mkdir(path.join(folder, "cache"), { recursive: true });
  // The teacher is about to put files here, so the next click must look again rather than trust the last answer.
  forgetRedrawEngine();
  const problem = await shell.openPath(folder);
  if (problem) throw new Error(problem);
}

async function readConfig(): Promise<RedrawEngineConfig> {
  try {
    const parsed = JSON.parse(await readFile(path.join(app.getPath("userData"), CONFIG_FILE), "utf8"));
    if (!parsed || typeof parsed !== "object") return {};
    const value = parsed as Record<string, unknown>;
    const text = (name: string) => typeof value[name] === "string" && (value[name] as string).trim() ? (value[name] as string).trim() : undefined;
    return { tectonic: text("tectonic"), cache: text("cache"), bundle: text("bundle"), offline: value.offline === true };
  } catch {
    return {};
  }
}

const exists = (target: string) => access(target).then(() => true, () => false);

/** `bundles/data` holding at least one bundle means this cache has been used before and can compile offline. */
async function warmCache(directory: string): Promise<boolean> {
  const entries = await readdir(path.join(directory, "bundles", "data")).catch(() => []);
  return entries.length > 0;
}

function engineVersion(program: string): Promise<string | null> {
  return new Promise(resolve => {
    let settled = false;
    const finish = (value: string | null) => { if (!settled) { settled = true; resolve(value); } };
    let child;
    try {
      child = spawn(program, ["--version"], { windowsHide: true });
    } catch {
      return finish(null);
    }
    const timer = setTimeout(() => { child.kill(); finish(null); }, 5_000);
    let output = "";
    child.stdout.on("data", chunk => { output += chunk.toString().slice(0, 200); });
    child.stderr.on("data", chunk => { output += chunk.toString().slice(0, 200); });
    child.on("error", () => { clearTimeout(timer); finish(null); });
    child.on("close", () => {
      clearTimeout(timer);
      finish(/tectonic\s+(\d+\.\d+\.\d+)/i.exec(output)?.[1] ?? (output.trim() ? output.trim().slice(0, 40) : null));
    });
  });
}
