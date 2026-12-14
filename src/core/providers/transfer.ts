// Export / import of the settings that live in config.json (custom providers and the `ai` choice), spec
// 2026-12-04-import-export-settings. Pure I/O on config.json and one file: no library, no UI. The file never holds
// an `apiKey` (only `hadKey`), and an import only merges: what the file does not mention stays as it is.
import { readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { InputError } from "../text/loader";
import { readUserConfig, readUserConfigStrict, updateUserConfig, type UserConfig } from "../user-config";
import {
  AI_SLOTS,
  type AiChoice,
  type AiSlot,
  CUSTOM_KINDS,
  type CustomKind,
  type CustomProviderConfig,
  parseCustomEntry,
  readAiChoice,
  readCustomProviders,
  sameAddress,
  validateCustomProvider,
} from "./config";

type Env = Record<string, string | undefined>;

export const SETTINGS_FORMAT = "n2a-settings";
export const SETTINGS_VERSION = 1;
export const MAX_SETTINGS_BYTES = 1_048_576;
export const MAX_IMPORT_PROVIDERS = 200;

/** A provider as it travels in the file: the config without `id` (the key of the map) and `apiKey`, plus `hadKey`. */
export type ExportedProvider = CustomProviderConfig extends infer T
  ? T extends CustomProviderConfig
    ? Omit<T, "id" | "apiKey"> & { hadKey: boolean }
    : never
  : never;

export type SettingsDefaults = { provider: string; voice: string; rate: number; autoJob: boolean };

export type SettingsFile = {
  format: typeof SETTINGS_FORMAT;
  version: typeof SETTINGS_VERSION;
  exportedAt?: string;
  app?: string;
  providers: Record<string, ExportedProvider>;
  ai?: AiChoice;
  defaults?: SettingsDefaults;
  /** Which story sources are switched on (spec phase 6a, 4.7); a file without it leaves them as they are. */
  sources?: Record<string, { enabled: boolean }>;
};

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const DANGEROUS = ["__proto__", "constructor", "prototype"];
const ID_RE = /^c-[a-z0-9]{6}$/;

/** The provider as the file carries it. Field order is fixed, so exports are stable. */
export function toExported(cfg: CustomProviderConfig): ExportedProvider {
  const common = { kind: cfg.kind, label: cfg.label, baseUrl: cfg.baseUrl, model: cfg.model, extra: cfg.extra, hadKey: cfg.apiKey !== "" };
  if (cfg.kind === "tts") return { ...common, kind: "tts", voices: [...cfg.voices], maxChunkChars: cfg.maxChunkChars };
  return common as ExportedProvider;
}

/** The providers (known kinds only, in file order) and the `ai` choice that still points at one of them. No defaults. */
export function buildProviderExport(env: Env = process.env, now: Date = new Date()): SettingsFile {
  const all = readCustomProviders(env);
  const providers: Record<string, ExportedProvider> = {};
  for (const p of all) providers[p.id] = toExported(p);
  const ai: AiChoice = {};
  for (const [slot, id] of Object.entries(readAiChoice(env)) as [AiSlot, string][]) {
    if (all.some((p) => p.id === id && p.kind === AI_SLOTS[slot])) ai[slot] = id;
  }
  const file: SettingsFile = { format: SETTINGS_FORMAT, version: SETTINGS_VERSION, exportedAt: now.toISOString(), providers };
  if (Object.keys(ai).length > 0) file.ai = ai;
  const sources = sourcesOf(readUserConfig(env));
  if (Object.keys(sources).length > 0) file.sources = sources;
  return file;
}

const SOURCE_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** The `sources` of config.json that are `{ enabled: boolean }`, nothing else (no key can travel through here). */
function sourcesOf(cur: UserConfig): Record<string, { enabled: boolean }> {
  const out: Record<string, { enabled: boolean }> = {};
  if (!isObject(cur.sources)) return out;
  for (const [id, v] of Object.entries(cur.sources)) {
    if (SOURCE_ID_RE.test(id) && isObject(v) && typeof v.enabled === "boolean") out[id] = { enabled: v.enabled };
  }
  return out;
}

const SENSITIVE_KEY = /key|token|secret|passw|auth|sig|credential/i;

/** Base URL without its login and without query parameters named like a secret; `notes` says what went. Unchanged text comes back as is. */
function redactUrl(baseUrl: string, who: string, notes: string[]): string {
  let u: URL;
  try {
    u = new URL(baseUrl);
  } catch {
    return baseUrl;
  }
  let changed = false;
  if (u.username !== "" || u.password !== "") {
    u.username = "";
    u.password = "";
    changed = true;
    notes.push(`${who}: đã bỏ tên đăng nhập và mật khẩu trong Base URL`);
  }
  for (const name of [...new Set(u.searchParams.keys())]) {
    if (!SENSITIVE_KEY.test(name)) continue;
    u.searchParams.delete(name);
    changed = true;
    notes.push(`${who}: đã bỏ tham số '${name}' (có thể là key) trong Base URL`);
  }
  return changed ? u.toString() : baseUrl;
}

/**
 * Names that look secret but only size a request (`max_tokens`, `max_completion_tokens`): the WHOLE key is made of these words,
 * so `secret_max_tokens` and `api_max_tokens` are not harmless.
 */
const HARMLESS_KEY = /^(?:(?:max|min|total|prompt|completion|output|input)_?)+tokens$/i;

/** A harmless-named key keeps its value only when the value is a count; a string such as `sk-...` is hidden anyway. */
const harmless = (k: string, x: unknown): boolean => HARMLESS_KEY.test(k) && (typeof x === "number" || typeof x === "boolean" || x === null || (typeof x === "string" && /^\d{1,9}$/.test(x)));

/**
 * Copy of `v` where whatever sits under a key that looks like a secret (a string, a number, a whole nested object or array)
 * becomes "". `path` names the place for the note: `headers.nested[0].password`.
 */
function redactExtra(v: unknown, path: string, who: string, notes: string[]): unknown {
  if (Array.isArray(v)) return v.map((x, i) => redactExtra(x, `${path}[${i}]`, who, notes));
  if (!isObject(v)) return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    const here = path === "" ? k : `${path}.${k}`;
    if (SENSITIVE_KEY.test(k) && !harmless(k, x)) {
      if (x !== "" && x !== null && x !== undefined) notes.push(`${who}: đã xóa giá trị của '${here}' trong Tham số thêm (có thể là key)`);
      out[k] = "";
    } else out[k] = redactExtra(x, here, who, notes);
  }
  return out;
}

/**
 * A copy of the file with secrets that sit outside the key field taken out: a login or secret-looking query parameter in a
 * `baseUrl`, and string values under secret-looking keys in `extra`. `notes` lists each change for the user. The export
 * is something people send to others, so this hides first and tells after.
 */
export function redactExport(file: SettingsFile): { file: SettingsFile; notes: string[] } {
  const notes: string[] = [];
  const providers: Record<string, ExportedProvider> = {};
  for (const [id, p] of Object.entries(file.providers)) {
    const who = `Provider '${p.label}'`;
    providers[id] = {
      ...p,
      baseUrl: redactUrl(p.baseUrl, who, notes),
      extra: redactExtra(p.extra, "", who, notes) as Record<string, unknown>,
    };
  }
  return { file: { ...file, providers }, notes };
}

const TOP_KEYS = new Set(["format", "version", "exportedAt", "app", "providers", "ai", "defaults", "sources", "keys"]);
const ENTRY_KEYS: Record<CustomKind, Set<string>> = {
  tts: new Set(["kind", "label", "baseUrl", "model", "extra", "voices", "maxChunkChars", "hadKey", "apiKey"]),
  image: new Set(["kind", "label", "baseUrl", "model", "extra", "hadKey", "apiKey"]),
  text: new Set(["kind", "label", "baseUrl", "model", "extra", "hadKey", "apiKey"]),
};

/**
 * Reads and checks the text of a settings file, writing nothing. Refuses (InputError) what is not a usable file of this
 * version; what only this version does not understand (unknown top-level keys, providers of an unknown kind) is
 * dropped with a warning. A `__proto__` or any id that is not `c-xxxxxx` is refused, never read.
 */
export function parseSettingsFile(text: string): { file: SettingsFile; warnings: string[] } {
  if (Buffer.byteLength(text, "utf8") > MAX_SETTINGS_BYTES) throw new InputError("File cài đặt quá lớn (tối đa 1 MiB).");
  let j: unknown;
  try {
    j = JSON.parse(text.replace(/^﻿/, ""));
  } catch {
    throw new InputError("File không phải JSON hợp lệ, không phải file cài đặt của n2a.");
  }
  if (!isObject(j) || j.format !== SETTINGS_FORMAT) throw new InputError("File này không phải file cài đặt của n2a (thiếu format n2a-settings).");
  const v = j.version;
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1) throw new InputError("File cài đặt có phiên bản không hợp lệ.");
  if (v > SETTINGS_VERSION) throw new InputError("File từ phiên bản n2a mới hơn, hãy cập nhật n2a.");
  if (!isObject(j.providers)) throw new InputError("File cài đặt thiếu danh sách provider.");

  const warnings: string[] = [];
  for (const k of Object.keys(j)) if (!TOP_KEYS.has(k)) warnings.push(`Bỏ qua khóa '${k}' không biết trong file.`);

  const raws = Object.entries(j.providers);
  if (raws.length > MAX_IMPORT_PROVIDERS) throw new InputError(`File có quá ${MAX_IMPORT_PROVIDERS} provider.`);
  const errors: string[] = [];
  const providers: Record<string, ExportedProvider> = {};
  for (const [id, raw] of raws) {
    if (!ID_RE.test(id)) {
      errors.push(`'${id}': id phải có dạng c-xxxxxx (chữ thường và số)`);
      continue;
    }
    const kind = isObject(raw) ? raw.kind : undefined;
    if (!CUSTOM_KINDS.includes(kind as CustomKind)) {
      warnings.push(`Bỏ qua provider '${id}': loại không biết (có thể từ phiên bản n2a mới hơn).`);
      continue;
    }
    const entry = raw as Record<string, unknown>;
    for (const k of Object.keys(entry)) {
      if (!ENTRY_KEYS[kind as CustomKind].has(k)) warnings.push(`Provider '${id}': bỏ qua trường '${k}' không biết.`);
    }
    if (Object.hasOwn(entry, "apiKey")) warnings.push(`Provider '${id}': Không đọc key từ file; nhập key trong Cài đặt.`);
    if (isObject(entry.extra) && DANGEROUS.some((k) => Object.hasOwn(entry.extra as object, k))) {
      errors.push(`'${id}': tham số thêm không được chứa khóa __proto__, constructor hay prototype`);
      continue;
    }
    // Never read a key from a file: parse without `apiKey`.
    const { apiKey: _k, hadKey, ...rest } = entry;
    const parsed = parseCustomEntry(id, rest);
    if (!parsed) {
      errors.push(`'${id}': sai kiểu dữ liệu`);
      continue;
    }
    try {
      const clean = validateCustomProvider(parsed);
      providers[id] = { ...toExported(clean), hadKey: hadKey === true };
    } catch (e) {
      if (!(e instanceof InputError)) throw e;
      errors.push(`'${id}': ${e.message}`);
    }
  }
  if (errors.length > 0) throw new InputError(`File cài đặt có provider sai, không nhập gì cả: ${errors.join("; ")}`);

  const file: SettingsFile = { format: SETTINGS_FORMAT, version: SETTINGS_VERSION, providers };
  if (typeof j.exportedAt === "string") file.exportedAt = j.exportedAt;
  if (typeof j.app === "string") file.app = j.app;

  if (j.ai !== undefined) {
    if (!isObject(j.ai)) warnings.push("Bỏ qua phần 'ai' sai kiểu.");
    else {
      const ai: AiChoice = {};
      for (const [slot, id] of Object.entries(j.ai)) {
        if (!Object.hasOwn(AI_SLOTS, slot)) warnings.push(`Bỏ qua tính năng AI '${slot}' không biết.`);
        else if (typeof id !== "string") warnings.push(`Bỏ qua lựa chọn AI '${slot}' sai kiểu.`);
        else ai[slot as AiSlot] = id;
      }
      if (Object.keys(ai).length > 0) file.ai = ai;
    }
  }

  if (j.sources !== undefined) {
    if (!isObject(j.sources)) warnings.push("Bỏ qua phần 'sources' sai kiểu.");
    else {
      const sources: Record<string, { enabled: boolean }> = {};
      for (const [id, v] of Object.entries(j.sources)) {
        if (!SOURCE_ID_RE.test(id)) warnings.push(`Bỏ qua nguồn '${id.slice(0, 40)}': tên không hợp lệ.`);
        else if (!isObject(v) || typeof v.enabled !== "boolean") warnings.push(`Bỏ qua nguồn '${id}' sai kiểu.`);
        else sources[id] = { enabled: v.enabled };
      }
      if (Object.keys(sources).length > 0) file.sources = sources;
    }
  }

  if (j.defaults !== undefined) {
    const d = j.defaults;
    if (isObject(d) && typeof d.provider === "string" && typeof d.voice === "string" && typeof d.rate === "number" && typeof d.autoJob === "boolean") {
      file.defaults = { provider: d.provider, voice: d.voice, rate: d.rate, autoJob: d.autoJob };
    } else warnings.push("Bỏ qua phần giọng mặc định sai kiểu.");
  }
  return { file, warnings };
}

/** The text of a settings file. A file over the limit is refused after `stat`, before any of it is read. */
export async function readSettingsFile(path: string): Promise<string> {
  let size: number;
  try {
    size = (await stat(path)).size;
  } catch (e) {
    throw new InputError(`Không đọc được file ${path} (${(e as NodeJS.ErrnoException).code ?? (e as Error).message}).`);
  }
  if (size > MAX_SETTINGS_BYTES) throw new InputError("File cài đặt quá lớn (tối đa 1 MiB).");
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (e) {
    throw new InputError(`Không đọc được file ${path} (${(e as NodeJS.ErrnoException).code ?? (e as Error).message}).`);
  }
  if (Buffer.byteLength(text, "utf8") > MAX_SETTINGS_BYTES) throw new InputError("File cài đặt quá lớn (tối đa 1 MiB).");
  return text.replace(/^﻿/, "");
}

/** Pretty JSON + `\n`, written to a temp file and renamed over `path` (mode 0600 off Windows). */
export async function writeSettingsFile(path: string, file: SettingsFile): Promise<void> {
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(tmp, `${JSON.stringify(file, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    await rename(tmp, path);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
}

// ---- plan and apply ----

/** What an import does to one provider of the file. `same` = nothing to write. */
export type ProviderChange = {
  id: string;
  label: string;
  kind: CustomKind;
  baseUrl: string;
  action: "add" | "update" | "same";
  /** Names of the fields that differ (an update only). */
  changed: string[];
  /** The machine had a key and the address changes, so the key is removed (it must not travel to a new address). */
  keyDropped: boolean;
  /** `baseUrl`, `model` or `extra` change, so the chunks already cached for this provider are no longer used. */
  cacheLost: boolean;
  /** The source had a key and this machine has none after the import. */
  needKey: boolean;
  /** What this machine has now, for an update (the box shows the old address and the old extra); null for add and same. */
  before: { baseUrl: string; extra: Record<string, unknown> } | null;
  /** The `extra` the file brings (shown when it differs from `before.extra`). */
  extra: Record<string, unknown>;
};
export type AiChange = { slot: AiSlot; from: string | null; to: string };
export type SourceChange = { id: string; from: boolean; to: boolean };
export type ProviderPlan = { providers: ProviderChange[]; ai: AiChange[]; sources: SourceChange[]; warnings: string[] };
export type ProviderChoices = { skip: string[]; skipAi: AiSlot[] };

/** JSON with sorted keys, so two objects with the same content compare equal. */
const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (isObject(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));

const providersOf = (cur: UserConfig): Record<string, unknown> => (isObject(cur.providers) ? cur.providers : {});

/** The fields (of the file's entry vs the machine's) that differ. */
function differences(have: CustomProviderConfig, want: ExportedProvider): string[] {
  const out: string[] = [];
  if (have.label !== want.label) out.push("label");
  if (!sameAddress(have.baseUrl, want.baseUrl)) out.push("baseUrl");
  if (have.model !== want.model) out.push("model");
  if (stable(have.extra) !== stable(want.extra)) out.push("extra");
  if (have.kind === "tts" && want.kind === "tts") {
    if (stable(have.voices) !== stable(want.voices)) out.push("voices");
    if (have.maxChunkChars !== want.maxChunkChars) out.push("maxChunkChars");
  }
  return out;
}

/** The plan for `file` on top of `cur`, and the config it leads to. Pure: nothing is written. */
function planFromConfig(file: SettingsFile, cur: UserConfig, choices: ProviderChoices = { skip: [], skipAi: [] }): { plan: ProviderPlan; next: UserConfig; changed: boolean } {
  const have = providersOf(cur);
  const warnings: string[] = [];
  const changes: ProviderChange[] = [];
  const toWrite = new Map<string, Record<string, unknown>>(); // new value of each added/updated id, in file order
  const skip = new Set(choices.skip);
  for (const [id, want] of Object.entries(file.providers)) {
    if (skip.has(id)) continue;
    const raw = Object.hasOwn(have, id) ? have[id] : undefined;
    const exist = raw === undefined ? null : parseCustomEntry(id, raw);
    if (raw !== undefined && !exist) {
      warnings.push(`Bỏ qua provider '${id}': trên máy này id đó là một mục không đọc được, n2a giữ nguyên nó.`);
      continue;
    }
    if (exist && exist.kind !== want.kind) {
      warnings.push(`Bỏ qua provider '${id}': trên máy này nó thuộc loại khác (${exist.kind}), n2a không đổi loại.`);
      continue;
    }
    const base = { id, label: want.label, kind: want.kind, baseUrl: want.baseUrl, extra: want.extra, before: null };
    if (!exist) {
      const dup = readTyped(have).find((p) => p.kind === want.kind && p.label === want.label);
      if (dup) warnings.push(`Provider '${want.label}' (${want.kind}) trùng tên với '${dup.id}' đã có trên máy; vẫn là hai provider khác nhau.`);
      changes.push({ ...base, action: "add", changed: [], keyDropped: false, cacheLost: false, needKey: want.hadKey });
      toWrite.set(id, storeEntry(id, want, ""));
      continue;
    }
    const changed = differences(exist, want);
    if (changed.length === 0) {
      changes.push({ ...base, action: "same", changed, keyDropped: false, cacheLost: false, needKey: want.hadKey && exist.apiKey === "" });
      continue;
    }
    const same = sameAddress(exist.baseUrl, want.baseUrl);
    const apiKey = same ? exist.apiKey : "";
    const keyDropped = !same && exist.apiKey !== "";
    changes.push({
      ...base,
      action: "update",
      before: { baseUrl: exist.baseUrl, extra: exist.extra },
      changed,
      keyDropped,
      cacheLost: changed.some((c) => c === "baseUrl" || c === "model" || c === "extra"),
      needKey: keyDropped || (want.hadKey && apiKey === ""),
    });
    toWrite.set(id, storeEntry(id, want, apiKey));
  }

  const merged: [string, unknown][] = [];
  for (const [k, raw] of Object.entries(have)) {
    // Like every write of `providers`: an entry with no `kind` (the old azure/google/openai keys) is dropped, one with an unknown `kind` stays.
    if (isObject(raw) && raw.kind !== undefined) merged.push([k, toWrite.has(k) ? toWrite.get(k) : raw]);
  }
  for (const [id, e] of toWrite) if (!merged.some(([k]) => k === id)) merged.push([id, e]);
  const out = Object.fromEntries(merged);

  const curAi = isObject(cur.ai) ? cur.ai : {};
  const aiChanges: AiChange[] = [];
  for (const [slot, id] of Object.entries(file.ai ?? {}) as [AiSlot, string][]) {
    if (choices.skipAi.includes(slot)) continue;
    const there = Object.hasOwn(out, id) ? parseCustomEntry(id, out[id]) : null;
    if (!there) {
      warnings.push(`Bỏ qua lựa chọn AI '${slot}': provider '${id}' không có trong file lẫn trên máy này.`);
      continue;
    }
    if (there.kind !== AI_SLOTS[slot]) {
      warnings.push(`Bỏ qua lựa chọn AI '${slot}': provider '${id}' không đúng loại (${AI_SLOTS[slot]}).`);
      continue;
    }
    const from = typeof curAi[slot] === "string" ? (curAi[slot] as string) : null;
    if (from !== id) aiChanges.push({ slot, from, to: id });
  }

  const haveSources = sourcesOf(cur);
  const sourceChanges: SourceChange[] = [];
  for (const [id, v] of Object.entries(file.sources ?? {})) {
    const from = Object.hasOwn(haveSources, id) ? haveSources[id]!.enabled : true;
    if (from !== v.enabled) sourceChanges.push({ id, from, to: v.enabled });
  }

  const changed = toWrite.size > 0 || aiChanges.length > 0 || sourceChanges.length > 0;
  let next = cur;
  if (changed) {
    next = { ...cur, providers: out };
    if (aiChanges.length > 0) next.ai = { ...curAi, ...Object.fromEntries(aiChanges.map((c) => [c.slot, c.to])) };
    if (sourceChanges.length > 0) {
      const have = isObject(cur.sources) ? cur.sources : {};
      const merged: Record<string, unknown> = { ...have };
      for (const c of sourceChanges) merged[c.id] = { ...(isObject(have[c.id]) ? (have[c.id] as object) : {}), enabled: c.to };
      next.sources = merged;
    }
  }
  return { plan: { providers: changes, ai: aiChanges, sources: sourceChanges, warnings }, next, changed };
}

function readTyped(have: Record<string, unknown>): CustomProviderConfig[] {
  return Object.entries(have)
    .map(([id, raw]) => parseCustomEntry(id, raw))
    .filter((p): p is CustomProviderConfig => p !== null);
}

/** The entry as config.json stores it: validated like a provider saved from the form, with the key it keeps. */
function storeEntry(id: string, want: ExportedProvider, apiKey: string): Record<string, unknown> {
  const { hadKey: _h, ...rest } = want;
  const { id: _id, ...entry } = validateCustomProvider({ ...rest, id, apiKey } as CustomProviderConfig);
  return entry;
}

/** What importing `file` would do on this machine's config.json. Writes nothing. */
export function planProviderImport(file: SettingsFile, env: Env = process.env): ProviderPlan {
  // Strict: a config.json that cannot be read must stop the preview, not look like "nothing here, add everything".
  return planFromConfig(file, readUserConfigStrict(env)).plan;
}

/**
 * Imports the providers and the `ai` choice in one `updateUserConfig` (all or nothing). Returns the plan that was
 * really applied, worked out on the file as it was read for the write. With nothing to change it writes nothing.
 */
export async function applyProviderImport(file: SettingsFile, choices: ProviderChoices, env: Env = process.env): Promise<ProviderPlan> {
  const pre = planFromConfig(file, readUserConfig(env), choices);
  if (!pre.changed) return pre.plan;
  let plan = pre.plan;
  await updateUserConfig((cur) => {
    const r = planFromConfig(file, cur, choices);
    plan = r.plan;
    return r.next;
  }, env);
  return plan;
}
