import { AI_PROVIDER_PRESETS, type AiCliInstallation, type AiCliProviderId } from "../../../shared/settings/aiProviders";
import { cliSearchPath, resolveCliProgram } from "./process";

/** The command-line tools ChalkLee AI can talk through, in the order the provider menu lists them. */
const CLI_TOOLS = AI_PROVIDER_PRESETS.flatMap(preset => preset.cli
  ? [{ provider: preset.id as AiCliProviderId, programs: preset.cli.programs }]
  : []);

/** Common command-line tools installed on this computer, looked up on the same search path runs use. */
export async function detectCliInstallations(searchPath?: string): Promise<AiCliInstallation[]> {
  const pathValue = searchPath ?? await cliSearchPath();
  const found = await Promise.all(CLI_TOOLS.map(async tool => {
    const program = await resolveCliProgram(tool.programs, undefined, pathValue);
    return program ? { provider: tool.provider, program } : undefined;
  }));
  return found.filter((item): item is AiCliInstallation => Boolean(item));
}
