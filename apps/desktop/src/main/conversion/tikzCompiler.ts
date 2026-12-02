import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/** Where TeX comes from: one executable, and the resources it draws on. */
export interface TikzEngine {
  /** The tectonic executable. */
  tectonic: string;
  /** A folder of already-downloaded packages; a warm one compiles without network. */
  cacheDir?: string;
  /** A complete bundle (folder or tar), which makes even a cold cache compile without network. */
  bundle?: string;
  /** Never go to the network: a missing package fails instead of downloading. */
  offline?: boolean;
}

export type TikzFailure = "no-engine" | "network" | "missing-resource" | "compile" | "timeout" | "cancelled";

export class TikzCompileError extends Error {
  constructor(readonly failure: TikzFailure, message: string) {
    super(message);
    this.name = "TikzCompileError";
  }
}

/** How long one figure may take; the first compile downloads whole packages on a cold cache. */
export const TIKZ_COMPILE_TIMEOUT_MS = 240_000;

const MAX_LOG = 8_000;

/**
 * The command line for one figure. `--untrusted` turns off everything TeX could do outside drawing — shell escape,
 * file reads — so a model-written figure cannot reach the teacher's disk even if a command slipped through.
 */
export function tectonicArguments(engine: TikzEngine, workDir: string, input = "figure.tex"): string[] {
  return [
    "--untrusted",
    "--chatter", "minimal",
    ...(engine.bundle ? ["--bundle", engine.bundle] : []),
    ...(engine.offline ? ["--only-cached"] : []),
    "--outdir", workDir,
    path.join(workDir, input)
  ];
}

/** Which kind of failure the engine's own words describe. */
export function tectonicFailure(log: string): TikzFailure {
  const text = log.toLowerCase();
  if (/failed to (download|fetch|retrieve)|network is unreachable|dns error|connection (refused|reset)|proxy/i.test(text)) return "network";
  if (/not found|cannot find file|no such file|missing|undefined control sequence/i.test(text)) return "missing-resource";
  return "compile";
}

/** The lines worth showing a teacher: the errors, without the download chatter. */
export function tectonicSummary(log: string): string {
  const lines = log.split(/\r?\n/).map(line => line.trim())
    .filter(line => line && !/^note: downloading\b/i.test(line));
  const errors = lines.filter(line => /^error\b/i.test(line));
  return (errors.length ? errors : lines).slice(-3).join(" ").slice(0, 500);
}

function failureMessage(failure: TikzFailure, log: string, engine: TikzEngine): string {
  const detail = tectonicSummary(log);
  if (failure === "network") {
    return engine.offline
      ? `本地缺少这个图形要用到的 TeX 宏包，而当前设为不联网。${detail}`
      : `编译时需要联网下载 TeX 宏包，但没有下载成功。${detail}`;
  }
  if (failure === "missing-resource") return `这台电脑的 TeX 资源里缺少图形需要的文件。${detail}`;
  return detail || "LaTeX 编译没有通过。";
}

/**
 * Compile one figure to PDF. The drawing arrives trusted only as far as `tikzProblems` checked it; the folder is
 * this run's own, and is removed whatever happens.
 */
export async function compileTikzDocument(
  source: string,
  engine: TikzEngine,
  options: { signal: AbortSignal; timeoutMs?: number }
): Promise<Uint8Array> {
  const workDir = await mkdtemp(path.join(os.tmpdir(), "chalklee-tikz-"));
  const input = path.join(workDir, "figure.tex");
  try {
    await writeFile(input, source, "utf8");
    await runTectonic(engine, workDir, options);
    return await readFile(path.join(workDir, "figure.pdf")).then(bytes => new Uint8Array(bytes));
  } catch (error) {
    if (error instanceof TikzCompileError) throw error;
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new TikzCompileError("compile", "没有读到编译结果，请重试。");
    throw error;
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function runTectonic(engine: TikzEngine, workDir: string, options: { signal: AbortSignal; timeoutMs?: number }) {
  const timeoutMs = options.timeoutMs ?? TIKZ_COMPILE_TIMEOUT_MS;
  return new Promise<void>((resolve, reject) => {
    const child = spawn(engine.tectonic, tectonicArguments(engine, workDir), {
      cwd: workDir,
      windowsHide: true,
      // A figure has no reason to reach the network beyond fetching packages; the cache folder is the offline way.
      env: { ...process.env, ...(engine.cacheDir ? { TECTONIC_CACHE_DIR: engine.cacheDir } : {}) }
    });
    let log = "";
    let timedOut = false;
    let cancelled = false;
    const append = (chunk: Buffer) => { if (log.length < MAX_LOG) log += chunk.toString(); };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
    const stop = () => { cancelled = true; child.kill(); };
    options.signal.addEventListener("abort", stop, { once: true });
    const done = () => { clearTimeout(timer); options.signal.removeEventListener("abort", stop); };
    child.on("error", error => {
      done();
      reject((error as NodeJS.ErrnoException).code === "ENOENT"
        ? new TikzCompileError("no-engine", "找不到 LaTeX 引擎（tectonic），本地重绘暂时不可用。")
        : new TikzCompileError("compile", error.message));
    });
    child.on("close", code => {
      done();
      if (timedOut) return reject(new TikzCompileError("timeout", "编译这张图超时了，请重试或改用 AI 重绘。"));
      if (cancelled) return reject(new TikzCompileError("cancelled", "已取消重绘。"));
      if (code === 0) return resolve();
      const failure = tectonicFailure(log);
      reject(new TikzCompileError(failure, failureMessage(failure, log, engine)));
    });
  });
}
