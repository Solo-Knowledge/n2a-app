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
}

export class UnknownProviderError extends Error {
  override name = "UnknownProviderError";
}

const registry = new Map<string, () => TTSProvider>();

export function registerProvider(name: string, factory: () => TTSProvider): void {
  registry.set(name, factory);
}

export function registeredNames(): string[] {
  return [...registry.keys()].sort();
}

export function createProvider(name: string): TTSProvider {
  const factory = registry.get(name);
  if (!factory) {
    throw new UnknownProviderError(
      `Không có provider '${name}'. Các provider có sẵn: ${registeredNames().join(", ")}`,
    );
  }
  return factory();
}
