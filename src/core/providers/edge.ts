// Provider for edge-tts (Microsoft Edge's online voices, unofficial).
// The only module allowed to import the edge-tts library (src/boundaries enforces it).
import { EdgeTTS } from "@andresaya/edge-tts";
import { roundHalfEven } from "../num";
import {
  type AudioChunk,
  PermanentProviderError,
  type ProviderError,
  type ProviderSentence,
  type SynthesisSettings,
  TransientProviderError,
  type TTSProvider,
  type Voice,
} from "./base";

export type EdgeEvent =
  | { type: "audio"; data: Uint8Array }
  | { type: "sentence"; offsetMs: number; durationMs: number; text: string };
export type EdgeParams = { voice: string; rate: string; volume: string; pitch: string };
export type RawVoice = { ShortName: string; FriendlyName?: string; Locale: string; Gender?: string };

/** Talks to the service. `stream` must close its connection when `signal` aborts. */
export interface EdgeTransport {
  stream(text: string, params: EdgeParams, signal: AbortSignal): AsyncIterable<EdgeEvent>;
  listVoices(): Promise<RawVoice[]>;
}

/** The service answered with something unexpected: retrying will not help. */
export class EdgeProtocolError extends Error {
  override name = "EdgeProtocolError";
}

const TICKS_PER_MS = 10_000; // the library reports offsets in 100 ns ticks

export const defaultEdgeTransport: EdgeTransport = {
  async *stream(text, params, signal) {
    const r = await new EdgeTTS().generate(text, params.voice, {
      rate: params.rate,
      volume: params.volume,
      pitch: params.pitch,
      signal,
    });
    yield { type: "audio", data: r.audio };
    for (const b of r.sentenceBoundaries) {
      yield { type: "sentence", offsetMs: b.offset / TICKS_PER_MS, durationMs: b.duration / TICKS_PER_MS, text: b.text };
    }
  },
  async listVoices() {
    return (await new EdgeTTS().getVoices()) as RawVoice[];
  },
};

function percent(factor: number): string {
  const n = roundHalfEven((factor - 1) * 100);
  return `${n >= 0 ? "+" : ""}${n}%`;
}

export const toEdgeRate = (rate: number) => percent(rate);
export const toEdgeVolume = (volume: number) => percent(volume);
export function toEdgePitch(pitch: number): string {
  const n = roundHalfEven(pitch);
  return `${n >= 0 ? "+" : ""}${n}Hz`;
}

const SHORT_VOICE = /^[a-z]{2,}-[A-Z]{2,}-\S+Neural$/;
const LONG_VOICE = /^Microsoft Server Speech Text to Speech Voice \([a-z]{2,}-[A-Z]{2,}, \S+Neural\)$/;
const PERMANENT_LIBRARY_CODES = new Set(["REFUSED", "INVALID_OPTION"]);

function describe(e: unknown): string {
  if (!(e instanceof Error)) return `edge-tts: ${String(e)}`;
  const code = (e as { code?: unknown }).code;
  return `edge-tts: ${e.name}${typeof code === "string" ? ` (${code})` : ""}: ${e.message}`;
}

/** Permanent: bad parameters, refused request, malformed response. Everything else is transient. */
function classify(e: unknown): ProviderError {
  const code = (e as { code?: unknown } | null)?.code;
  const permanent =
    e instanceof EdgeProtocolError ||
    e instanceof RangeError ||
    (e instanceof Error && e.name === "EdgeTTSError" && typeof code === "string" && PERMANENT_LIBRARY_CODES.has(code));
  return permanent ? new PermanentProviderError(describe(e), { cause: e }) : new TransientProviderError(describe(e), { cause: e });
}

export class EdgeProvider implements TTSProvider {
  readonly name = "edge";
  readonly maxChunkChars = 1000;
  private readonly transport: EdgeTransport;
  private readonly timeoutMs: number;

  constructor(o: { transport?: EdgeTransport; timeoutMs?: number } = {}) {
    this.transport = o.transport ?? defaultEdgeTransport;
    this.timeoutMs = o.timeoutMs ?? 60_000;
  }

  async synthesize(text: string, settings: SynthesisSettings, signal?: AbortSignal): Promise<AudioChunk> {
    signal?.throwIfAborted();
    if (!SHORT_VOICE.test(settings.voice) && !LONG_VOICE.test(settings.voice)) {
      throw new PermanentProviderError(`edge-tts: giọng không hợp lệ: ${settings.voice}`);
    }
    const params: EdgeParams = {
      voice: settings.voice,
      rate: toEdgeRate(settings.rate),
      volume: toEdgeVolume(settings.volume),
      pitch: toEdgePitch(settings.pitch),
    };
    // One total deadline per call: the library alone would wait on a silent socket for too long.
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(new DOMException("deadline", "TimeoutError")), this.timeoutMs);
    const inner = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;
    const collect = (async () => {
      const parts: Uint8Array[] = [];
      const sentences: ProviderSentence[] = [];
      for await (const ev of this.transport.stream(text, params, inner)) {
        if (ev.type === "audio") parts.push(ev.data);
        else sentences.push({ text: ev.text, offsetMs: ev.offsetMs, durationMs: ev.durationMs });
      }
      return { parts, sentences };
    })();
    collect.catch(() => {}); // may lose the race below
    // Race the iteration too, so a transport that ignores its signal cannot hang the run.
    const stopped = new Promise<never>((_, reject) => {
      if (inner.aborted) reject(inner.reason);
      inner.addEventListener("abort", () => reject(inner.reason), { once: true });
    });
    let collected: { parts: Uint8Array[]; sentences: ProviderSentence[] };
    try {
      collected = await Promise.race([collect, stopped]);
    } catch (e) {
      if (signal?.aborted) throw signal.reason;
      if (deadline.signal.aborted) {
        throw new TransientProviderError(`edge-tts: hết thời gian chờ (${this.timeoutMs / 1000} s)`);
      }
      throw classify(e);
    } finally {
      clearTimeout(timer);
    }
    const { parts, sentences } = collected;
    const size = parts.reduce((n, p) => n + p.length, 0);
    if (size === 0) throw new TransientProviderError("edge-tts: không nhận được audio");
    const data = new Uint8Array(size);
    let offset = 0;
    for (const p of parts) {
      data.set(p, offset);
      offset += p.length;
    }
    return { data, format: "mp3", sampleRate: 24000, sentences: sentences.length > 0 ? sentences : null };
  }

  async listVoices(language?: string): Promise<Voice[]> {
    let raw: RawVoice[];
    try {
      raw = await this.transport.listVoices();
    } catch (e) {
      throw new TransientProviderError(describe(e), { cause: e });
    }
    return raw
      .map((v) => ({ id: v.ShortName, name: v.FriendlyName ?? v.ShortName, language: v.Locale, gender: v.Gender ?? null }))
      .filter((v) => language === undefined || v.language.startsWith(language));
  }
}
