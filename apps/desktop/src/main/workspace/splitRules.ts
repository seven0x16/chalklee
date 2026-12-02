import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DEFAULT_SPLIT_RULES, normalizeSplitRules, type SplitRules } from "../../shared/conversion/splitRules";

/** Rules live beside the app data in the workspace, editable by the teacher. */
export const splitRulesPath = (root: string) => path.join(root, ".chalklee", "切题规则.json");

/** The saved rules, or undefined when this workspace never saved any: the caller then picks the built-ins. */
export async function readSavedSplitRules(root: string): Promise<SplitRules | undefined> {
  try {
    const data = await readFile(splitRulesPath(root), "utf8");
    return normalizeSplitRules(JSON.parse(data));
  } catch {
    return undefined;
  }
}

export async function readSplitRules(root: string): Promise<SplitRules> {
  return await readSavedSplitRules(root) ?? {
    ...DEFAULT_SPLIT_RULES,
    questionPrefixes: [...DEFAULT_SPLIT_RULES.questionPrefixes],
    answerMarkers: [...DEFAULT_SPLIT_RULES.answerMarkers],
    analysisMarkers: [...DEFAULT_SPLIT_RULES.analysisMarkers],
    nonQuestionPatterns: [...DEFAULT_SPLIT_RULES.nonQuestionPatterns],
  };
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

export async function writeSplitRules(root: string, rules: SplitRules): Promise<void> {
  const file = splitRulesPath(root);
  await writeFileAtomically(file, Buffer.from(JSON.stringify(normalizeSplitRules(rules), null, 2) + "\n"));
}
