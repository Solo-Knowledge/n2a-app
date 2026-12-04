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
  /** Extra part of the chunk cache key: a hash of the provider's own settings (custom providers). Absent: none. */
  readonly cacheTag?: string;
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

/** A provider with its own code (Edge, the fake one of the tests). The user's own providers live in config.json instead. */
export type ProviderMeta = {
  name: string;
  label: string;
  /** Registered but not listed to the user (the fake provider of the tests). */
  hidden?: boolean;
};

type Registered = { meta: ProviderMeta; factory: () => TTSProvider };
const registry = new Map<string, Registered>();

export function registerProvider(meta: ProviderMeta, factory: () => TTSProvider): void {
  registry.set(meta.name, { meta, factory });
}

export function registeredNames(): string[] {
  return [...registry.keys()].sort();
}

export function isBuiltinProvider(name: string): boolean {
  return registry.has(name);
}

/** The built-in providers to show (Edge). */
export function builtinProviders(): ProviderMeta[] {
  return [...registry.values()].map((r) => r.meta).filter((m) => !m.hidden);
}

/** A new instance of a built-in provider, or undefined when `name` is not one. */
export function createBuiltin(name: string): TTSProvider | undefined {
  return registry.get(name)?.factory();
}
