// Per-provider TTS limits in config.json under `ttsLimits.<providerId>`. Only fields that differ from the default are
// stored. Reading never throws: a bad field falls back to its default alone.
import { InputError } from "../text/loader";
import { LIMIT_MAX, type LimitField } from "../sources/limits";
import { readUserConfig, updateUserConfig } from "../user-config";
import { DEFAULT_TTS_LIMIT, maxParallel, type TtsLimit, type TtsLimitPatch } from "./limits";

type Env = Record<string, string | undefined>;

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const FIELDS = ["parallel", "perSecond", "perMinute", "perHour"] as const;
const LABEL: Record<LimitField, string> = { perSecond: "giây", perMinute: "phút", perHour: "giờ" };

const validInt = (v: unknown, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= max;
const maxOf = (f: (typeof FIELDS)[number], id: string) => (f === "parallel" ? maxParallel(id) : LIMIT_MAX[f]);
const vn = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ".");

function entryOf(id: string, env: Env): Record<string, unknown> {
  const all = readUserConfig(env).ttsLimits;
  return isObject(all) && Object.hasOwn(all, id) && isObject(all[id]) ? (all[id] as Record<string, unknown>) : {};
}

/** The saved limits of `id`, each field valid or its default. */
export function readTtsLimit(id: string, env: Env = process.env): TtsLimit {
  const raw = entryOf(id, env);
  const out: TtsLimit = { ...DEFAULT_TTS_LIMIT };
  for (const f of FIELDS) if (validInt(raw[f], maxOf(f, id))) out[f] = raw[f] as number;
  return out;
}

export function ttsLimitIsDefault(id: string, env: Env = process.env): boolean {
  const l = readTtsLimit(id, env);
  return FIELDS.every((f) => l[f] === DEFAULT_TTS_LIMIT[f]);
}

function check(id: string, patch: TtsLimitPatch): void {
  for (const f of FIELDS) {
    const v = patch[f];
    if (v === undefined) continue;
    if (f === "parallel") {
      if (!validInt(v, maxParallel(id))) throw new InputError(`Số đoạn cùng lúc phải là số nguyên từ 1 đến ${maxParallel(id)}.`);
    } else if (v !== null && !validInt(v, LIMIT_MAX[f])) {
      throw new InputError(`Giới hạn lượt/${LABEL[f]} phải là số nguyên từ 1 đến ${vn(LIMIT_MAX[f])}.`);
    }
  }
}

/** Merges `patch` into the saved limits (null patch = back to the default). Out of range: InputError, nothing written. */
export async function saveTtsLimit(id: string, patch: TtsLimitPatch | null, env: Env = process.env): Promise<void> {
  if (patch) check(id, patch);
  await updateUserConfig((cur) => {
    const all: Record<string, unknown> = isObject(cur.ttsLimits) ? { ...cur.ttsLimits } : {};
    const next = { ...readTtsLimit(id, env), ...(patch ?? {}) } as TtsLimit;
    const stored: Record<string, number> = {};
    if (patch) for (const f of FIELDS) if (next[f] !== DEFAULT_TTS_LIMIT[f]) stored[f] = next[f] as number;
    if (Object.keys(stored).length > 0) all[id] = stored;
    else delete all[id];
    const { ttsLimits: _old, ...rest } = cur;
    return Object.keys(all).length > 0 ? { ...rest, ttsLimits: all } : rest;
  }, env);
}
