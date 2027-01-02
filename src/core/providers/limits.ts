// Per-provider TTS rate limits: types and constants only (pure, so the renderer may import it).
import type { SourceLimit } from "../sources/limits";

/** `parallel` = chunks in flight at once; the other three cap calls per second, minute and hour (null = no cap). */
export type TtsLimit = SourceLimit & { parallel: number };
export type TtsLimitPatch = Partial<TtsLimit>;

export const DEFAULT_TTS_LIMIT: TtsLimit = { parallel: 2, perSecond: null, perMinute: null, perHour: null };

/** Largest `parallel` for a provider; the smallest is 1. */
export const maxParallel = (providerId: string): number => (providerId === "edge" ? 8 : 32);
