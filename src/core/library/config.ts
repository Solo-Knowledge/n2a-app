// Which library is "current": --library, then N2A_LIBRARY, then the user config file (spec 3.1).
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { InputError } from "./errors";

/** Folder of the user config. `N2A_CONFIG_DIR` overrides it (tests); else %APPDATA%\n2a, or XDG on Linux/macOS. */
export function configDir(env: Record<string, string | undefined> = process.env): string {
  if (env.N2A_CONFIG_DIR) return env.N2A_CONFIG_DIR;
  if (process.platform === "win32") return join(env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "n2a");
  return join(env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "n2a");
}

export const configFile = (env?: Record<string, string | undefined>) => join(configDir(env), "config.json");

export function readConfiguredLibrary(env: Record<string, string | undefined> = process.env): string | undefined {
  try {
    const j = JSON.parse(readFileSync(configFile(env), "utf8")) as { library?: unknown };
    return typeof j.library === "string" && j.library !== "" ? j.library : undefined;
  } catch {
    return undefined;
  }
}

export async function writeConfiguredLibrary(path: string, env: Record<string, string | undefined> = process.env): Promise<void> {
  await mkdir(configDir(env), { recursive: true });
  await writeFile(configFile(env), JSON.stringify({ library: path }, null, 2), "utf8");
}

/** Flag → N2A_LIBRARY → config. Exits with 2 (InputError) when none is set or the folder is gone. */
export function resolveLibraryPath(
  flag: string | undefined,
  cwd: string = process.cwd(),
  env: Record<string, string | undefined> = process.env,
): string {
  const chosen = flag ?? (env.N2A_LIBRARY || undefined) ?? readConfiguredLibrary(env);
  if (!chosen) throw new InputError('Chưa chọn thư viện. Chạy "n2a library init <thư mục>" hoặc dùng --library.');
  const path = resolve(cwd, chosen);
  if (!existsSync(path)) throw new InputError(`Thư mục thư viện không còn tồn tại: ${path}`);
  return path;
}
