// The user's config file (config.json): the current library and provider keys. Pure I/O, no Electron.
// Writes always merge (read → change → write temp file → rename) so one writer never drops another's keys.
import { readFileSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

type Env = Record<string, string | undefined>;
export type UserConfig = Record<string, unknown>;

/** Folder of the user config. `N2A_CONFIG_DIR` overrides it (tests); else %APPDATA%\n2a, or XDG on Linux/macOS. */
export function configDir(env: Env = process.env): string {
  if (env.N2A_CONFIG_DIR) return env.N2A_CONFIG_DIR;
  if (process.platform === "win32") return join(env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "n2a");
  return join(env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "n2a");
}

export const configFile = (env?: Env) => join(configDir(env), "config.json");

/** The whole file as an object. A missing, broken or non-object file reads as `{}`. */
export function readUserConfig(env: Env = process.env): UserConfig {
  try {
    const j: unknown = JSON.parse(readFileSync(configFile(env), "utf8"));
    return j !== null && typeof j === "object" && !Array.isArray(j) ? (j as UserConfig) : {};
  } catch {
    return {};
  }
}

// Serializes writers inside one process, so two updates cannot read the same old file.
let queue: Promise<unknown> = Promise.resolve();

/** Read-modify-write. `fn` gets the current content and returns the new one. */
export function updateUserConfig(fn: (cur: UserConfig) => UserConfig, env: Env = process.env): Promise<void> {
  const run = async (): Promise<void> => {
    const file = configFile(env);
    await mkdir(configDir(env), { recursive: true });
    const next = fn(readUserConfig(env));
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      // `mode` only applies to a new file, which is what the temp file always is. Windows ignores it.
      await writeFile(tmp, JSON.stringify(next, null, 2), { encoding: "utf8", mode: 0o600 });
      await rename(tmp, file);
    } catch (e) {
      await rm(tmp, { force: true });
      throw e;
    }
  };
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}
