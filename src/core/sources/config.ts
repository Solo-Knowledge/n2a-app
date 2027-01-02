// Which sources are switched on: `sources.<id>.enabled` in the user's config.json (spec phase 6a, 4.7). A missing key
// means enabled. Writes merge (read, change, rename) through `updateUserConfig`, so every other key stays.
import { InputError } from "../text/loader";
import { readUserConfig, updateUserConfig } from "../user-config";
import { DEFAULT_LIMIT, LIMIT_MAX, type LimitField, type SourceLimit } from "./limits";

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

const FIELDS: LimitField[] = ["perSecond", "perMinute", "perHour"];
const validLimit = (f: LimitField, v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= LIMIT_MAX[f];

/** The user's `limit` fields as stored; a bad value is dropped (that field then uses the default). */
function storedLimit(id: string, env: Env): Partial<SourceLimit> {
  const raw = readUserConfig(env).sources;
  const entry = isObject(raw) && isObject(raw[id]) ? raw[id] : undefined;
  const lim = entry && isObject(entry.limit) ? entry.limit : undefined;
  const out: Partial<SourceLimit> = {};
  if (!lim) return out;
  for (const f of FIELDS) {
    if (lim[f] === null) out[f] = null;
    else if (validLimit(f, lim[f])) out[f] = lim[f] as number;
  }
  return out;
}

export function sourceLimit(id: string, env: Env = process.env): SourceLimit {
  return { ...DEFAULT_LIMIT, ...storedLimit(id, env) };
}

export function sourceLimitIsDefault(id: string, env: Env = process.env): boolean {
  const s = sourceLimit(id, env);
  return FIELDS.every((f) => s[f] === DEFAULT_LIMIT[f]);
}

/** `null` removes `limit`; a patch sets only the fields it names (a field set to `null` means no limit). */
export async function setSourceLimit(id: string, patch: Partial<SourceLimit> | null, env: Env = process.env): Promise<void> {
  if (patch) {
    for (const f of FIELDS) {
      const v = patch[f];
      if (v !== undefined && v !== null && !validLimit(f, v)) throw new InputError(`Giới hạn '${f}' phải là số nguyên từ 1 đến ${LIMIT_MAX[f]}.`);
    }
  }
  await updateUserConfig((cur) => {
    const sources = isObject(cur.sources) ? { ...cur.sources } : {};
    const { limit: _old, ...entry } = isObject(sources[id]) ? (sources[id] as Record<string, unknown>) : ({} as Record<string, unknown>);
    if (patch === null) sources[id] = entry;
    else {
      const merged: Record<string, unknown> = { ...storedLimit(id, env) };
      for (const f of FIELDS) if (patch[f] !== undefined) merged[f] = patch[f];
      sources[id] = { ...entry, limit: merged };
    }
    return { ...cur, sources };
  }, env);
}

export function sourceUsesProxy(id: string, env: Env = process.env): boolean {
  const raw = readUserConfig(env).sources;
  return isObject(raw) && isObject(raw[id]) && raw[id].proxy === true;
}

export async function setSourceUsesProxy(id: string, on: boolean, env: Env = process.env): Promise<void> {
  await updateUserConfig((cur) => {
    const sources = isObject(cur.sources) ? { ...cur.sources } : {};
    const entry = isObject(sources[id]) ? (sources[id] as Record<string, unknown>) : {};
    sources[id] = { ...entry, proxy: on };
    return { ...cur, sources };
  }, env);
}

export type ProxyMode = "fixed" | "sequential" | "perRequest";
const MODES: ProxyMode[] = ["fixed", "sequential", "perRequest"];
const isMode = (v: unknown): v is ProxyMode => typeof v === "string" && (MODES as string[]).includes(v);
// `fixed` is a line id (`scheme://user@host:port`, no password); anything that looks like it carries a password
// (a ":" in the part before "@") is never stored or returned.
const safeId = (v: unknown): v is string => typeof v === "string" && v !== "" && !/:[^@]*@/.test(v.replace(/^[a-z][a-z0-9+.-]*:\/\//i, ""));

/** What a source is called for: its Discover pages and covers, the table of contents, the text of chapters. */
export type ProxyUse = "discover" | "toc" | "chapters";
export const PROXY_USES: readonly ProxyUse[] = ["discover", "toc", "chapters"];
export type ProxyUses = Record<ProxyUse, boolean>;
/** Only the downloads of chapters make enough calls to need proxies; the rest is quicker from home. */
const DEFAULT_USES: ProxyUses = { discover: false, toc: false, chapters: true };
export type ProxySettings = { mode: ProxyMode; fixed: string | null; use: ProxyUses };

/**
 * The proxy group of config.json: `proxy.mode` (default `perRequest`), `proxy.fixed` (the line chosen for `fixed`) and
 * `proxy.use` (which calls of a source with its proxy on go through the list; the others leave from home).
 */
export function proxySettings(env: Env = process.env): ProxySettings {
  const raw = readUserConfig(env).proxy;
  const o = isObject(raw) ? raw : {};
  const u = isObject(o.use) ? o.use : {};
  const use = { ...DEFAULT_USES };
  for (const k of PROXY_USES) if (typeof u[k] === "boolean") use[k] = u[k];
  return { mode: isMode(o.mode) ? o.mode : "perRequest", fixed: safeId(o.fixed) ? o.fixed : null, use };
}

export async function setProxySettings(patch: { mode?: ProxyMode; fixed?: string | null; use?: Partial<ProxyUses> }, env: Env = process.env): Promise<void> {
  if (patch.mode !== undefined && !isMode(patch.mode)) throw new InputError("Chế độ proxy không hợp lệ.");
  if (patch.fixed !== undefined && patch.fixed !== null && !safeId(patch.fixed)) throw new InputError("Dòng proxy cố định không hợp lệ.");
  await updateUserConfig((cur) => {
    const now = proxySettings(env);
    const next = { mode: patch.mode ?? now.mode, fixed: patch.fixed === undefined ? now.fixed : patch.fixed, use: { ...now.use, ...patch.use } };
    return { ...cur, proxy: next };
  }, env);
}
