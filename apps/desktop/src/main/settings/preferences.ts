import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { app } from "electron";
import type { McpLaunchConfig } from "../../shared/settings/app";
export { defaultBridgeDataDirectory } from "../agent/mcpConnectionFile";

export interface AppPreferences {
  mcpEnabled: boolean;
  /** Closing the main window hides it in the notification area instead of ending the session. */
  closeToTray: boolean;
  dismissedUpdateVersion?: string;
}
const DEFAULT_PREFERENCES: AppPreferences = { mcpEnabled: true, closeToTray: true };
const preferencesPath = () => path.join(app.getPath("userData"), "app-preferences.json");

export async function readAppPreferences(): Promise<AppPreferences> {
  try {
    const value = JSON.parse(await readFile(preferencesPath(), "utf8")) as Partial<AppPreferences>;
    const dismissed = typeof value.dismissedUpdateVersion === "string" && value.dismissedUpdateVersion.trim() ? value.dismissedUpdateVersion.trim() : undefined;
    return {
      mcpEnabled: typeof value.mcpEnabled === "boolean" ? value.mcpEnabled : DEFAULT_PREFERENCES.mcpEnabled,
      closeToTray: typeof value.closeToTray === "boolean" ? value.closeToTray : DEFAULT_PREFERENCES.closeToTray,
      ...(dismissed ? { dismissedUpdateVersion: dismissed } : {})
    };
  } catch { return { ...DEFAULT_PREFERENCES }; }
}

export async function updateAppPreferences(patch: Partial<AppPreferences>): Promise<AppPreferences> {
  const merged = { ...await readAppPreferences(), ...patch };
  const next: AppPreferences = {
    mcpEnabled: merged.mcpEnabled,
    closeToTray: merged.closeToTray,
    ...(merged.dismissedUpdateVersion ? { dismissedUpdateVersion: merged.dismissedUpdateVersion } : {})
  };
  await mkdir(app.getPath("userData"), { recursive: true });
  const temporary = `${preferencesPath()}.${randomUUID()}.next`;
  await writeFile(temporary, JSON.stringify(next), { mode: 0o600 });
  await rename(temporary, preferencesPath());
  return next;
}

/** The app's own runtime starts the bridge as plain Node, so agent apps need no separate Node install. */
export function mcpLaunchConfig(options: { execPath: string; bridgePath: string; dataDirectory: string; defaultDataDirectory: string }, platform = process.platform): McpLaunchConfig {
  const args = [options.bridgePath];
  const paths = platform === "win32" ? path.win32 : path.posix;
  const key = (value: string) => platform === "win32" ? paths.resolve(value).toLowerCase() : paths.resolve(value);
  // The default folder needs no argument: the bridge finds it without APPDATA, and a user folder with a space in its
  // name would break the command line of agent apps that do not quote arguments.
  if (key(options.dataDirectory) !== key(options.defaultDataDirectory)) args.push("--connection", paths.join(options.dataDirectory, "agent-connection.json"));
  return { command: options.execPath, args, env: { ELECTRON_RUN_AS_NODE: "1" } };
}
