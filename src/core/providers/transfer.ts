// Export / import of the settings that live in config.json (custom providers and the `ai` choice), spec
// 2026-12-04-import-export-settings. Pure I/O on config.json and one file: no library, no UI. The file never holds
// an `apiKey` (only `hadKey`), and an import only merges: what the file does not mention stays as it is.
import { readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { InputError } from "../text/loader";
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
};

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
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
  return file;
}

const TOP_KEYS = new Set(["format", "version", "exportedAt", "app", "providers", "ai", "defaults", "keys"]);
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
