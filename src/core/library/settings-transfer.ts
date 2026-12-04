// Export / import of the settings, with the default voice (spec 2026-12-04-import-export-settings). The part that lives in
// config.json is `core/providers/transfer`; this module adds what lives in the library (default voice, rate, auto job).
// The two writes are separate: config.json first (the default may point at a provider just imported), then the library.
import { builtinProviders } from "../providers/base";
import { readCustomProvider } from "../providers/config";
import {
  applyProviderImport,
  buildProviderExport,
  planProviderImport,
  type ProviderChoices,
  type ProviderPlan,
  type SettingsDefaults,
  type SettingsFile,
} from "../providers/transfer";
import { InputError } from "./errors";
import { type Library, normalizeRate } from "./library";

type Env = Record<string, string | undefined>;

/** The file for this machine: providers, `ai`, and the library's defaults when a library is open. */
export function exportSettings(lib: Library | null, env: Env = process.env, now: Date = new Date()): SettingsFile {
  const file = buildProviderExport(env, now);
  if (lib) {
    // Only the voice, speed and auto job travel; `workKeepHours` belongs to this library (spec 2026-12-04-file-tam-giu-lai).
    const { provider, voice, rate, autoJob } = lib.getDefaults();
    file.defaults = { provider, voice, rate, autoJob };
  }
  return file;
}

export type DefaultsChange = SettingsDefaults & {
  /** Differs from what the library has now. */
  changed: boolean;
  /** Chapters with a video that would go out of date (the same numbers as `previewDefaults`). */
  affectedChapters: number;
  affectedStories: number;
  /** What the library has for "auto job" now (the box says when the file turns it on or off). */
  currentAutoJob: boolean;
};
export type SettingsPlan = ProviderPlan & { defaults: DefaultsChange | null };
export type ImportChoices = ProviderChoices & { defaults: boolean };
export type ImportReport = {
  added: number;
  updated: number;
  unchanged: number;
  defaultsApplied: boolean;
  warnings: string[];
  /** Labels of the providers whose key must be typed again on this machine. */
  needKey: string[];
};

const NO_LIBRARY = "Chưa mở thư viện nên chưa nhập giọng mặc định; mở thư viện rồi nhập lại.";

/** The defaults of the file as a change to `lib`, or null plus the reason they are dropped. `usable`: a TTS provider of this id will exist. */
function resolveDefaults(want: SettingsDefaults, lib: Library, usable: (id: string) => boolean): { change: DefaultsChange | null; warning?: string } {
  let rate: number;
  try {
    rate = normalizeRate(want.rate);
  } catch (e) {
    if (!(e instanceof InputError)) throw e;
    return { change: null, warning: `Bỏ qua giọng mặc định: ${e.message}` };
  }
  if (!usable(want.provider)) {
    return { change: null, warning: `Bỏ qua giọng mặc định: provider '${want.provider}' không có trong file lẫn trên máy này (hoặc không phải provider đọc).` };
  }
  const cur = lib.getDefaults();
  const pairChanged = cur.provider !== want.provider || cur.voice !== want.voice;
  const changed = pairChanged || cur.rate !== rate || cur.autoJob !== want.autoJob;
  const { affectedChapters, affectedStories } = changed ? lib.previewDefaults({ provider: want.provider, voice: want.voice, rate }) : { affectedChapters: 0, affectedStories: 0 };
  return { change: { provider: want.provider, voice: want.voice, rate, autoJob: want.autoJob, changed, affectedChapters, affectedStories, currentAutoJob: cur.autoJob } };
}

// Only the providers the app shows: the hidden `fake` (tests) is not a default a file may ask for.
const isBuiltin = (id: string) => builtinProviders().some((m) => m.name === id);
const isMachineTts = (id: string, env: Env) => readCustomProvider(id, env)?.kind === "tts";

/** What importing `file` would do. Writes nothing. Without a library the defaults part is dropped with a warning. */
export function planSettingsImport(file: SettingsFile, lib: Library | null, env: Env = process.env): SettingsPlan {
  const plan = planProviderImport(file, env);
  if (!file.defaults) return { ...plan, defaults: null };
  if (!lib) return { ...plan, warnings: [...plan.warnings, NO_LIBRARY], defaults: null };
  const inFile = new Set(plan.providers.filter((p) => p.kind === "tts").map((p) => p.id));
  const { change, warning } = resolveDefaults(file.defaults, lib, (id) => isBuiltin(id) || isMachineTts(id, env) || inFile.has(id));
  return { ...plan, warnings: warning ? [...plan.warnings, warning] : plan.warnings, defaults: change };
}

/**
 * Imports `file`: config.json (one write), then the defaults. A failure of the second step does not undo the first
 * (an import is idempotent, so running it again is the fix); it is reported as a warning, not thrown.
 */
export async function applySettingsImport(file: SettingsFile, choices: ImportChoices, lib: Library | null, env: Env = process.env): Promise<ImportReport> {
  const plan = await applyProviderImport(file, choices, env);
  const warnings = [...plan.warnings];
  let defaultsApplied = false;
  if (file.defaults && choices.defaults) {
    if (!lib) warnings.push(NO_LIBRARY);
    else {
      // Read after the write: the providers just imported count.
      const { change, warning } = resolveDefaults(file.defaults, lib, (id) => isBuiltin(id) || isMachineTts(id, env));
      if (warning) warnings.push(warning);
      if (change?.changed) {
        try {
          const cur = lib.getDefaults();
          const set: { provider?: string; voice?: string; rate?: number } = {};
          if (cur.provider !== change.provider || cur.voice !== change.voice) Object.assign(set, { provider: change.provider, voice: change.voice });
          if (cur.rate !== change.rate) set.rate = change.rate;
          if (Object.keys(set).length > 0) warnings.push(...(await lib.setDefaults(set)).warnings);
          if (cur.autoJob !== change.autoJob) lib.setSettings({ autoJob: change.autoJob });
          defaultsApplied = true;
        } catch (e) {
          warnings.push(`Đã nhập provider, chưa đổi giọng mặc định: ${(e as Error).message}`);
        }
      }
    }
  }
  const count = (a: "add" | "update" | "same") => plan.providers.filter((p) => p.action === a).length;
  return {
    added: count("add"),
    updated: count("update"),
    unchanged: count("same"),
    defaultsApplied,
    warnings,
    needKey: plan.providers.filter((p) => p.needKey).map((p) => p.label),
  };
}
