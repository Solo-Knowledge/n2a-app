// Contract shared by every TTS service. The core imports only this module, never a provider's library.

export type Voice = { id: string; name: string; language: string; gender: string | null };

export type SynthesisSettings = { voice: string; rate: number; volume: number; pitch: number };

export function synthesisSettings(
  voice: string,
  o: Partial<Omit<SynthesisSettings, "voice">> = {},
): SynthesisSettings {
  return { voice, rate: o.rate ?? 1, volume: o.volume ?? 1, pitch: o.pitch ?? 0 };
}

/** Part of the chunk cache key. Changes whenever any setting changes (BR-06). */
export function cacheKeyPart(s: SynthesisSettings): string {
  return JSON.stringify([s.voice, s.rate, s.volume, s.pitch]);
}

/** Timing of one sentence, relative to the start of the chunk's audio. `text` is only for alignment. */
export type ProviderSentence = { text: string; offsetMs: number; durationMs: number };

export type AudioChunk = {
  data: Uint8Array;
  format: "mp3" | "wav";
  sampleRate: number | null;
  /** Absent, null or empty: the provider gave no timing; the pipeline splits the chunk itself. */
  sentences?: ProviderSentence[] | null;
};

/** Base error of every provider. */
export class ProviderError extends Error {
  override name = "ProviderError";
}

/** Temporary failure (network, rate limit, timeout): worth retrying. */
export class TransientProviderError extends ProviderError {
  override name = "TransientProviderError";
  /** Surely not billed (HTTP 429, or the connection never opened): safe to resend even for a paid AI call. */
  readonly retrySafe: boolean;
  constructor(message: string, opts: ErrorOptions & { retrySafe?: boolean } = {}) {
    const { retrySafe, ...errorOptions } = opts;
    super(message, errorOptions);
    this.retrySafe = retrySafe ?? false;
  }
}

/** Permanent failure (unknown voice, rejected text): never retried. */
export class PermanentProviderError extends ProviderError {
  override name = "PermanentProviderError";
}

export interface TTSProvider {
  readonly name: string;
  readonly maxChunkChars: number;
  synthesize(text: string, settings: SynthesisSettings, signal?: AbortSignal): Promise<AudioChunk>;
  listVoices(language?: string): Promise<Voice[]>;
  /** Cheap authenticated call that proves the settings work. Absent: the framework falls back to `listVoices`. */
  testConnection?(signal?: AbortSignal): Promise<void>;
}

/** The provider needs settings (a key...) that the user has not entered. Permanent: retrying cannot help. */
export class ProviderNotConfigured extends PermanentProviderError {
  override name = "ProviderNotConfigured";
}

export class UnknownProviderError extends Error {
  override name = "UnknownProviderError";
}

/** One setting the user fills in for a provider. `secret` fields are never sent back to the screen. */
export type ProviderField = { id: string; label: string; secret: boolean };

export type ProviderMeta = {
  name: string;
  label: string;
  free: boolean;
  removable: boolean;
  /** Settings the provider needs. Empty: it works without configuration. */
  fields: ProviderField[];
  /** Registered but not listed to the user (the fake provider of the tests). */
  hidden?: boolean;
};

/** Saved settings of one provider: field id → value. */
export type ProviderSettings = Record<string, string>;

type Registered = { meta: ProviderMeta; factory: (cfg: ProviderSettings) => TTSProvider };
const registry = new Map<string, Registered>();

/** Display order of the providers the user can see. Other visible ones follow by name. */
const DISPLAY_ORDER = ["edge", "azure", "google", "openai"];

export function registerProvider(meta: ProviderMeta, factory: (cfg: ProviderSettings) => TTSProvider): void {
  registry.set(meta.name, { meta, factory });
}

export function registeredNames(): string[] {
  return [...registry.keys()].sort();
}

function unknown(name: string): UnknownProviderError {
  return new UnknownProviderError(`Không có provider '${name}'. Các provider có sẵn: ${registeredNames().join(", ")}`);
}

export function providerMeta(name: string): ProviderMeta {
  const r = registry.get(name);
  if (!r) throw unknown(name);
  return r.meta;
}

/** The providers to show, in display order. */
export function providerMetas(): ProviderMeta[] {
  const visible = [...registry.values()].map((r) => r.meta).filter((m) => !m.hidden);
  const rank = (m: ProviderMeta) => {
    const i = DISPLAY_ORDER.indexOf(m.name);
    return i < 0 ? DISPLAY_ORDER.length : i;
  };
  return visible.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

export const notConfiguredMessage = (label: string) =>
  `Chưa cấu hình provider ${label}. Vào Cài đặt › Provider để nhập key.`;

/** Builds the provider from `cfg`. A missing or blank field throws `ProviderNotConfigured`. */
export function createProvider(name: string, cfg: ProviderSettings = {}): TTSProvider {
  const r = registry.get(name);
  if (!r) throw unknown(name);
  if (r.meta.fields.some((f) => (cfg[f.id] ?? "").trim() === "")) {
    throw new ProviderNotConfigured(notConfiguredMessage(r.meta.label));
  }
  return r.factory(cfg);
}
