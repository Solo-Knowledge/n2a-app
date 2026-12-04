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

/** The file exists but cannot be used, so writing over it could lose what is in it (the keys, the chosen library). */
export class UserConfigError extends Error {
  override name = "UserConfigError";
}

/** The file as an object. Missing or blank = `{}`; anything else that cannot be read or parsed throws `UserConfigError`. */
function readStrict(file: string): UserConfig {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return {};
    throw new UserConfigError(
      `Không đọc được file cấu hình ${file} (${code ?? (e as Error).message}). n2a không ghi đè nó để khỏi mất key đã lưu; hãy kiểm tra quyền truy cập rồi thử lại.`,
    );
  }
  text = text.replace(/^\uFEFF/, ""); // Windows editors may save a BOM
  if (text.trim() === "") return {};
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    j = undefined;
  }
  if (j === null || typeof j !== "object" || Array.isArray(j)) {
    throw new UserConfigError(
      `File cấu hình không đọc được dưới dạng JSON: ${file}. n2a không ghi đè nó để khỏi mất key và thư viện đã chọn; hãy sửa lại cho đúng (hoặc xoá file) rồi thử lại.`,
    );
  }
  return j as UserConfig;
}

/** Like `readUserConfig` but a file that exists and cannot be read or parsed throws `UserConfigError` (a missing file is `{}`). */
export function readUserConfigStrict(env: Env = process.env): UserConfig {
  return readStrict(configFile(env));
}

/** The whole file as an object, for reading. A missing, broken or non-object file reads as `{}`. */
export function readUserConfig(env: Env = process.env): UserConfig {
  try {
    return readStrict(configFile(env));
  } catch {
    return {};
  }
}

// Serializes writers inside one process, so two updates cannot read the same old file.
let queue: Promise<unknown> = Promise.resolve();

/**
 * Read-modify-write. `fn` gets the current content and returns the new one. A file that exists but cannot be read
 * or parsed is refused (`UserConfigError`), never replaced: the keys inside it would be lost without a word.
 */
export function updateUserConfig(fn: (cur: UserConfig) => UserConfig, env: Env = process.env): Promise<void> {
  const run = async (): Promise<void> => {
    const file = configFile(env);
    await mkdir(configDir(env), { recursive: true });
    const next = fn(readStrict(file));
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
