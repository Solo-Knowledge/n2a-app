// Provider settings (keys) inside the user's config.json, under `providers.<name>`.
import { readUserConfig, updateUserConfig } from "../user-config";
import type { ProviderSettings } from "./base";

type Env = Record<string, string | undefined>;

function providersOf(cfg: Record<string, unknown>): Record<string, unknown> {
  const p = cfg.providers;
  return p !== null && typeof p === "object" && !Array.isArray(p) ? (p as Record<string, unknown>) : {};
}

/** Saved settings of one provider, or null when it has none. Values that are not strings are dropped. */
export function readProviderSettings(name: string, env: Env = process.env): ProviderSettings | null {
  const entry = providersOf(readUserConfig(env))[name];
  if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return null;
  const out: ProviderSettings = {};
  for (const [k, v] of Object.entries(entry)) if (typeof v === "string") out[k] = v;
  return out;
}

/** Saves one provider's settings, keeping everything else in the file. `null` removes the entry. */
export async function writeProviderSettings(name: string, cfg: ProviderSettings | null, env: Env = process.env): Promise<void> {
  await updateUserConfig((cur) => {
    const providers = { ...providersOf(cur) };
    if (cfg === null) delete providers[name];
    else providers[name] = cfg;
    return { ...cur, providers };
  }, env);
}
