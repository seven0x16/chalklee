import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { SplitRules } from "../../shared/conversion/splitRules";
import {
  compileScheme, defaultSchemeSet, findScheme, normalizeSchemeSet, schemeFromSplitRules, schemeRef,
  type RuleScheme, type SplitSchemeRef, type SplitSchemeSet
} from "../../shared/conversion/splitSchemes";
import { readSavedSplitRules } from "./splitRules";

/** Schemes live beside the other workspace settings, so a folder carries its own standard. */
export const splitSchemesPath = (root: string) => path.join(root, ".chalklee", "切题方案.json");

async function readJson(file: string): Promise<unknown> {
  return JSON.parse(await readFile(file, "utf8"));
}

/**
 * The workspace's schemes. A workspace that never saved one gets the built-ins; one that saved the
 * old single configuration gets it back as a scheme named 旧规则, active, so conversion is unchanged.
 */
export async function readSchemeSet(root: string): Promise<SplitSchemeSet> {
  try {
    return normalizeSchemeSet(await readJson(splitSchemesPath(root)));
  } catch {
    const legacy = await readSavedSplitRules(root);
    const set = defaultSchemeSet();
    if (!legacy) return set;
    const migrated = schemeFromSplitRules(legacy);
    return { version: 2, activeSchemeId: migrated.id, schemes: [...set.schemes, migrated] };
  }
}

async function writeFileAtomically(destination: string, data: Uint8Array): Promise<void> {
  const temporary = path.join(path.dirname(destination), `.${path.basename(destination)}.${process.pid}.${randomUUID()}.next`);
  await mkdir(path.dirname(destination), { recursive: true });
  try {
    await writeFile(temporary, data);
    await rename(temporary, destination);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

/** Saves the whole set; the caller passes what the settings or the menu changed. */
export async function writeSchemeSet(root: string, raw: unknown): Promise<SplitSchemeSet> {
  const set = normalizeSchemeSet(raw);
  await writeFileAtomically(splitSchemesPath(root), Buffer.from(JSON.stringify(set, null, 2) + "\n"));
  return set;
}

/** Makes one scheme the one conversions use when none is named. */
export async function activateScheme(root: string, id: string): Promise<SplitSchemeSet> {
  const set = await readSchemeSet(root);
  if (!set.schemes.some(scheme => scheme.id === id)) throw new Error("没有这个切题方案。");
  return writeSchemeSet(root, { ...set, activeSchemeId: id });
}

export interface ResolvedScheme {
  scheme: RuleScheme;
  rules: SplitRules;
  ref: SplitSchemeRef;
}

/** The scheme a conversion runs with: the one it names, otherwise the workspace's active one. */
export async function resolveScheme(root: string, schemeId?: string): Promise<ResolvedScheme> {
  const set = await readSchemeSet(root);
  const scheme = findScheme(set, schemeId) ?? set.schemes[0];
  return { scheme, rules: compileScheme(scheme), ref: schemeRef(scheme) };
}
