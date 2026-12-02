import path from "node:path";
import { describe, expect, it } from "vitest";
import { TIKZ_COMPILE_TIMEOUT_MS, tectonicArguments, tectonicFailure, tectonicSummary } from "./tikzCompiler";

describe("the tectonic command line", () => {
  it("compiles the one file in this run's own folder, with nothing TeX could run outside it", () => {
    const args = tectonicArguments({ tectonic: "tectonic" }, "/work");
    expect(args).toContain("--untrusted");
    expect(args).toContain("--outdir");
    expect(args).toContain(path.join("/work", "figure.tex"));
    expect(args).not.toContain("--only-cached");
  });

  it("passes the bundle and the offline switch only when they are set", () => {
    expect(tectonicArguments({ tectonic: "tectonic", bundle: "/b/tar" }, "/work")).toEqual(expect.arrayContaining(["--bundle", "/b/tar"]));
    expect(tectonicArguments({ tectonic: "tectonic", offline: true }, "/work")).toContain("--only-cached");
    expect(tectonicArguments({ tectonic: "tectonic" }, "/work")).not.toContain("--bundle");
  });

  it("gives the first compile room for whole packages to arrive", () => {
    expect(TIKZ_COMPILE_TIMEOUT_MS).toBeGreaterThanOrEqual(120_000);
  });
});

describe("reading what tectonic said", () => {
  it("tells a missing download apart from a real error", () => {
    expect(tectonicFailure("error: failed to download https://data.tectonic.io/x")).toBe("network");
    expect(tectonicFailure("error: could not download: connection refused")).toBe("network");
    expect(tectonicFailure("error: file `ctex.sty' not found")).toBe("missing-resource");
    expect(tectonicFailure("! Undefined control sequence.")).toBe("missing-resource");
    expect(tectonicFailure("! Package tikz Error: No such shape.")).toBe("compile");
  });

  it("shows the errors and leaves out the download chatter", () => {
    const log = ["note: downloading tikz.sty", "note: downloading pgf.sty", "error: file `ctex.sty' not found"].join("\n");
    expect(tectonicSummary(log)).toBe("error: file `ctex.sty' not found");
  });

  it("keeps a summary short enough to read in a notice", () => {
    const summary = tectonicSummary(`error: ${"x".repeat(2000)}`);
    expect(summary.length).toBeLessThanOrEqual(500);
  });
});
