// Per-provider pause levels in config.json under `pauses.<providerId>`: { sentence, paragraph, scene } in ms, or null
// (keep the pauses as the provider reads them). Reading never throws: a bad entry falls back to the default.
import type { Pauses } from "../media/pauses";
import { InputError } from "../text/loader";
import { readUserConfig, updateUserConfig } from "../user-config";

type Env = Record<string, string | undefined>;

export const PAUSE_MIN_MS = 100;
export const PAUSE_MAX_MS = 3000;
export const SHORT_PAUSES: Pauses = { sentence: 450, paragraph: 650, scene: 1200 };

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** edge reads with long gaps, so it starts shortened; a provider the user added starts as it reads (null). */
export function defaultPauses(id: string): Pauses | null {
  return id === "edge" ? { ...SHORT_PAUSES } : null;
}

function parse(v: unknown): Pauses | null {
  if (!isObject(v)) return null;
  const out: Record<string, number> = {};
  for (const k of ["sentence", "paragraph", "scene"]) {
    const n = v[k];
    if (typeof n !== "number" || !Number.isInteger(n) || n < PAUSE_MIN_MS || n > PAUSE_MAX_MS) return null;
    out[k] = n;
  }
  return out as Pauses;
}

const same = (a: Pauses | null, b: Pauses | null) =>
  a === null || b === null ? a === b : a.sentence === b.sentence && a.paragraph === b.paragraph && a.scene === b.scene;

/** The saved levels (null = keep as read) when the entry is valid, else the default. */
export function readPauses(id: string, env: Env = process.env): Pauses | null {
  const all = readUserConfig(env).pauses;
  if (!isObject(all) || !Object.hasOwn(all, id)) return defaultPauses(id);
  const raw = all[id];
  if (raw === null) return null;
  return parse(raw) ?? defaultPauses(id);
}

/** Saves the levels for `id`; a value equal to the default removes the entry. Out of range: InputError, nothing written. */
export async function savePauses(id: string, value: Pauses | null, env: Env = process.env): Promise<void> {
  let clean: Pauses | null = null;
  if (value !== null) {
    clean = parse(value);
    if (!clean) throw new InputError("Mỗi mức nghỉ phải từ 0,1 đến 3 giây.");
    clean = { sentence: clean.sentence, paragraph: clean.paragraph, scene: clean.scene };
  }
  const isDefault = same(clean, defaultPauses(id));
  await updateUserConfig((cur) => {
    const pauses: Record<string, unknown> = isObject(cur.pauses) ? { ...cur.pauses } : {};
    if (isDefault) delete pauses[id];
    else pauses[id] = clean;
    const { pauses: _old, ...rest } = cur;
    return Object.keys(pauses).length > 0 ? { ...rest, pauses } : rest;
  }, env);
}
