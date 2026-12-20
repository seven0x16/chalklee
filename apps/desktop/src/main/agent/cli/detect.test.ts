import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { detectCliInstallations } from "./detect";

const windows = process.platform === "win32";
let directory: string | undefined;

/** Installs stand-ins for the given programs in the folder people would have them on. */
async function install(names: readonly string[]) {
  directory = await mkdtemp(path.join(tmpdir(), "chalklee-detect-"));
  for (const name of names) {
    const file = path.join(directory, windows ? `${name}.cmd` : name);
    await writeFile(file, "#!/bin/sh\n");
    if (!windows) await chmod(file, 0o755);
  }
  return directory;
}

const program = (name: string) => path.join(directory!, windows ? `${name}.cmd` : name);

afterEach(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = undefined;
});

describe("detectCliInstallations", () => {
  it("finds the common tools installed on the computer and names where each sits", async () => {
    const bin = await install(["claude", "codex", "qoderclicn", "unrelated-tool"]);
    expect(await detectCliInstallations(bin)).toEqual([
      { provider: "codex", program: program("codex") },
      { provider: "claude-code", program: program("claude") },
      { provider: "qoder", program: program("qoderclicn") }
    ]);
  });

  it("picks the first program name a tool answers to", async () => {
    // Qoder CLI and Qoder CN CLI share a provider: the standard command wins when both are installed.
    const bin = await install(["qoder", "qoderclicn", "codebuddy", "cbc"]);
    expect(await detectCliInstallations(bin)).toEqual([
      { provider: "codebuddy", program: program("codebuddy") },
      { provider: "qoder", program: program("qoderclicn") }
    ]);
  });

  it("returns nothing when none of the tools is installed", async () => {
    const bin = await install(["unrelated-tool"]);
    expect(await detectCliInstallations(bin)).toEqual([]);
  });
});
