// Which library is "current": --library, then N2A_LIBRARY, then the user config file (spec 3.1).
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { configDir, configFile, readUserConfig, updateUserConfig, UserConfigError } from "../user-config";
import { InputError, ProcessingError } from "./errors";

// configDir and configFile moved to core/user-config.ts; re-exported so callers keep their imports.
export { configDir, configFile };

export function readConfiguredLibrary(env: Record<string, string | undefined> = process.env): string | undefined {
  const library = readUserConfig(env).library;
  return typeof library === "string" && library !== "" ? library : undefined;
}

export async function writeConfiguredLibrary(path: string, env: Record<string, string | undefined> = process.env): Promise<void> {
  try {
    await updateUserConfig((c) => ({ ...c, library: path }), env);
  } catch (e) {
    // The lower layer has no coded errors; here the CLI and the app need one to print and to map to an exit code.
    if (e instanceof UserConfigError) throw new ProcessingError(e.message);
    throw e;
  }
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
