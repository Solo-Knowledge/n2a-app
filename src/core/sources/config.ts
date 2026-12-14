// Which sources are switched on: `sources.<id>.enabled` in the user's config.json (spec phase 6a, 4.7). A missing key
// means enabled. Writes merge (read, change, rename) through `updateUserConfig`, so every other key stays.
import { readUserConfig, updateUserConfig } from "../user-config";

type Env = Record<string, string | undefined>;

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** The sources the config has an explicit choice for. Anything that is not `{ enabled: boolean }` is ignored. */
export function readSourceSettings(env: Env = process.env): Record<string, { enabled: boolean }> {
  const raw = readUserConfig(env).sources;
  const out: Record<string, { enabled: boolean }> = {};
  if (!isObject(raw)) return out;
  for (const [id, v] of Object.entries(raw)) if (isObject(v) && typeof v.enabled === "boolean") out[id] = { enabled: v.enabled };
  return out;
}

export function sourceEnabled(id: string, env: Env = process.env): boolean {
  const s = readSourceSettings(env);
  return Object.hasOwn(s, id) ? s[id]!.enabled : true;
}

export async function setSourceEnabled(id: string, on: boolean, env: Env = process.env): Promise<void> {
  await updateUserConfig((cur) => {
    const sources = isObject(cur.sources) ? { ...cur.sources } : {};
    const entry = isObject(sources[id]) ? (sources[id] as Record<string, unknown>) : {};
    sources[id] = { ...entry, enabled: on };
    return { ...cur, sources };
  }, env);
}
