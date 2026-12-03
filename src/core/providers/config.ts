// The user's own providers inside config.json, under `providers.<id>`: OpenAI-compatible gateways for speech ("tts")
// and image generation ("image"). Pure: no library, no UI, so src/core/ai can read the image ones too.
// Entries without a known `kind` (the old azure/google/openai keys) are ignored when read and dropped on the next write.
import { InputError } from "../text/loader";
import { readUserConfig, updateUserConfig, type UserConfig } from "../user-config";

type Env = Record<string, string | undefined>;

/** The only list of kinds: adding one ("text") is a change here. */
export const CUSTOM_KINDS = ["tts", "image"] as const;
export type CustomKind = (typeof CUSTOM_KINDS)[number];

type Common = {
  /** `c-` + 6 characters of [a-z0-9]; never changes. Stored in the library and part of the chunk cache key. */
  id: string;
  label: string;
  /** Without a trailing slash, e.g. `http://localhost:20128/v1`. */
  baseUrl: string;
  /** "" = send no Authorization header. */
  apiKey: string;
  /** Sent as is, "" included. */
  model: string;
  /** Merged into the request body before the fields the app sets. */
  extra: Record<string, unknown>;
};
export type CustomTTSConfig = Common & { kind: "tts"; voices: string[]; maxChunkChars: number };
export type CustomImageConfig = Common & { kind: "image" };
export type CustomProviderConfig = CustomTTSConfig | CustomImageConfig;

/** Body keys the app sets itself; `extra` may not hold them. */
export const RESERVED_EXTRA: Record<CustomKind, readonly string[]> = {
  tts: ["model", "input", "voice", "speed"],
  // `n` too: the app asks for exactly one image per call, so a stray `n` cannot bill for more.
  image: ["model", "prompt", "n"],
};
export const DEFAULT_MAX_CHUNK_CHARS = 4000;
export const MIN_CHUNK_CHARS = 200;
export const MAX_CHUNK_CHARS = 10000;

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

function providersOf(cfg: UserConfig): Record<string, unknown> {
  return isObject(cfg.providers) ? cfg.providers : {};
}

/** One entry of the file as a typed config, or null when it is not a usable custom provider. */
export function parseCustomEntry(id: string, raw: unknown): CustomProviderConfig | null {
  if (!isObject(raw)) return null;
  const { kind } = raw;
  if (!CUSTOM_KINDS.includes(kind as CustomKind)) return null;
  const k = kind as CustomKind;
  const str = (k: string, required: boolean): string | null => {
    const v = raw[k];
    if (v === undefined && !required) return "";
    return typeof v === "string" ? v : null;
  };
  const label = str("label", true);
  const baseUrl = str("baseUrl", true);
  const apiKey = str("apiKey", false);
  const model = str("model", false);
  const extra = raw.extra === undefined ? {} : raw.extra;
  if (label === null || baseUrl === null || apiKey === null || model === null || !isObject(extra)) return null;
  const common = { id, label, baseUrl, apiKey, model, extra };
  if (k === "image") return { ...common, kind: k };
  const voices = raw.voices === undefined ? [] : raw.voices;
  const max = raw.maxChunkChars === undefined ? DEFAULT_MAX_CHUNK_CHARS : raw.maxChunkChars;
  if (!Array.isArray(voices) || !voices.every((v) => typeof v === "string")) return null;
  if (typeof max !== "number" || !Number.isFinite(max)) return null;
  return { ...common, kind: "tts", voices: [...voices], maxChunkChars: max };
}

function entriesOf(cfg: UserConfig): CustomProviderConfig[] {
  return Object.entries(providersOf(cfg))
    .map(([id, raw]) => parseCustomEntry(id, raw))
    .filter((p): p is CustomProviderConfig => p !== null);
}

/** Every custom provider (of one kind, when given), in file order. */
export function readCustomProviders(env: Env | undefined, kind: "tts"): CustomTTSConfig[];
export function readCustomProviders(env: Env | undefined, kind: "image"): CustomImageConfig[];
export function readCustomProviders(env?: Env, kind?: CustomKind): CustomProviderConfig[];
export function readCustomProviders(env: Env = process.env, kind?: CustomKind): CustomProviderConfig[] {
  const all = entriesOf(readUserConfig(env));
  return kind ? all.filter((p) => p.kind === kind) : all;
}

/** What may leave core without the key: every field but `apiKey`, plus `hasKey`. */
export type CustomProviderEntry =
  | (Omit<CustomTTSConfig, "apiKey"> & { hasKey: boolean })
  | (Omit<CustomImageConfig, "apiKey"> & { hasKey: boolean });

export function withoutKey({ apiKey, ...rest }: CustomProviderConfig): CustomProviderEntry {
  return { ...rest, hasKey: apiKey !== "" };
}

/** The valid custom providers in file order (of one kind, when given), without their keys. */
export function listCustomProviders(kind?: CustomKind, env: Env = process.env): CustomProviderEntry[] {
  return readCustomProviders(env, kind).map(withoutKey);
}

export function readCustomProvider(id: string, env: Env = process.env): CustomProviderConfig | null {
  return parseCustomEntry(id, providersOf(readUserConfig(env))[id]);
}

/** Tidies a config (trims, drops the trailing slash, dedupes voices) and refuses what cannot work, with an InputError. */
export function validateCustomProvider<T extends CustomProviderConfig>(cfg: T): T {
  const label = cfg.label.trim();
  if (label === "") throw new InputError("Chưa nhập tên provider.");
  const baseUrl = cfg.baseUrl.trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^/\s]+/i.test(baseUrl)) throw new InputError("Base URL phải bắt đầu bằng http:// hoặc https://.");
  if (!isObject(cfg.extra)) throw new InputError("Tham số thêm phải là một JSON object.");
  const bad = RESERVED_EXTRA[cfg.kind].find((k) => Object.hasOwn(cfg.extra, k));
  if (bad) throw new InputError(`Tham số thêm không được chứa khóa '${bad}' (app tự đặt).`);
  const out: CustomProviderConfig = { ...cfg, label, baseUrl, apiKey: cfg.apiKey.trim(), model: cfg.model.trim(), extra: { ...cfg.extra } };
  if (out.kind === "tts") {
    const m = out.maxChunkChars;
    if (!Number.isInteger(m) || m < MIN_CHUNK_CHARS || m > MAX_CHUNK_CHARS) {
      throw new InputError(`Độ dài chunk tối đa phải là số nguyên từ ${MIN_CHUNK_CHARS} đến ${MAX_CHUNK_CHARS}.`);
    }
    out.voices = [...new Set(out.voices.map((v) => v.trim()).filter((v) => v !== ""))];
  }
  return out as T;
}

const toEntry = ({ id: _id, ...rest }: CustomProviderConfig) => rest;

/**
 * Rewrites `providers` only (other top-level keys stay). `entry` = the new value of `id` (undefined removes it).
 * Entries with no `kind` (the old azure/google/openai keys) are dropped so old keys do not linger; an entry with a `kind`
 * this version does not know (a later "text") is kept as it is, in place.
 */
function writeEntry(id: string, entry: Record<string, unknown> | undefined, env: Env): Promise<void> {
  return updateUserConfig((cur) => {
    const providers: Record<string, unknown> = {};
    let placed = false;
    for (const [k, raw] of Object.entries(providersOf(cur))) {
      if (k === id) {
        placed = true;
        if (entry) providers[k] = entry;
      } else if (isObject(raw) && raw.kind !== undefined) providers[k] = raw;
    }
    if (!placed && entry) providers[id] = entry;
    return { ...cur, providers };
  }, env);
}

/** Validates and saves one provider (replacing the entry with the same id, in place). */
export async function saveCustomProvider(cfg: CustomProviderConfig, env: Env = process.env): Promise<void> {
  const clean = validateCustomProvider(cfg);
  await writeEntry(clean.id, toEntry(clean), env);
}

export async function removeCustomProvider(id: string, env: Env = process.env): Promise<void> {
  await writeEntry(id, undefined, env);
}

/** A fresh id for a new provider: unlike every key under `providers`, the ignored ones included, and every built-in name. */
export function newProviderId(env: Env = process.env, rand?: () => number): string {
  return newCustomId([...Object.keys(providersOf(readUserConfig(env))), "edge", "fake"], rand);
}

const ID_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";

/** A fresh id: `c-` + 6 random [a-z0-9], not in `taken`. */
export function newCustomId(taken: Iterable<string>, rand: () => number = Math.random): string {
  const used = new Set(taken);
  for (;;) {
    let id = "c-";
    for (let i = 0; i < 6; i++) id += ID_CHARS[Math.floor(rand() * ID_CHARS.length)];
    if (!used.has(id)) return id;
  }
}
