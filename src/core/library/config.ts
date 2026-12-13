// Which library is "current": --library, then N2A_LIBRARY, then the user config file (spec 3.1).
import { configDir, configFile, readUserConfig, updateUserConfig, UserConfigError } from "../user-config";
import { ProcessingError } from "./errors";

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
    // The lower layer has no coded errors; here the app needs one to show a message.
    if (e instanceof UserConfigError) throw new ProcessingError(e.message);
    throw e;
  }
}
