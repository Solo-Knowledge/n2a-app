// Fake provider for tests: silent WAV, optional injected failures and truncated audio.
import { setTimeout as delay } from "node:timers/promises";
import { roundHalfEven } from "../num";
import { splitSentenceSegments } from "../text/sentences";
import type { AudioChunk, ProviderSentence, SynthesisSettings, TTSProvider, Voice } from "./base";

export const FAKE_CHARS_PER_SECOND = 14;
export const FAKE_SAMPLE_RATE = 16000;

export type FakeOptions = {
  maxChunkChars?: number;
  /** Errors thrown (in order, once each) when the text contains the key. */
  failures?: Record<string, Error[]>;
  /** Texts containing one of these get only 10% of the normal duration. */
  truncate?: string[];
  /** Called with the text at the start of every synthesize call. */
  onCall?: (text: string) => void;
  /** Wait this long (abortable) in every call. Lets end-to-end tests interrupt a run with a real Ctrl+C. */
  delayMs?: number;
  /** Return per-sentence timing (default true). false tests the pipeline's own split. */
  sentences?: boolean;
  /** Return sentence `text` that differs from the input, to test a failed alignment. */
  misalign?: boolean;
  /** Audible output: a tone per clause with edge-like pauses (default false: silence). */
  tone?: boolean;
};

const VOICES: Voice[] = [
  { id: "fake-vi", name: "Fake Vietnamese", language: "vi-VN", gender: null },
  { id: "fake-en", name: "Fake English", language: "en-US", gender: null },
];

export class FakeProvider implements TTSProvider {
  readonly name = "fake";
  readonly maxChunkChars: number;
  readonly calls: string[] = [];
  private readonly failures: Map<string, Error[]>;
  private readonly truncate: string[];
  private readonly onCall?: (text: string) => void;
  private readonly delayMs: number;
  private readonly withSentences: boolean;
  private readonly misalign: boolean;
  private readonly tone: boolean;

  constructor(o: FakeOptions = {}) {
    this.maxChunkChars = o.maxChunkChars ?? 1000;
    this.failures = new Map(Object.entries(o.failures ?? {}).map(([k, v]) => [k, [...v]]));
    this.truncate = [...(o.truncate ?? [])];
    this.onCall = o.onCall;
    this.delayMs = o.delayMs ?? 0;
    this.withSentences = o.sentences ?? true;
    this.misalign = o.misalign ?? false;
    this.tone = o.tone ?? false;
  }

  async synthesize(text: string, settings: SynthesisSettings, signal?: AbortSignal): Promise<AudioChunk> {
    this.calls.push(text);
    this.onCall?.(text);
    signal?.throwIfAborted();
    if (this.delayMs > 0) await delay(this.delayMs, undefined, { signal });
    for (const [key, errors] of this.failures) {
      if (text.includes(key) && errors.length > 0) throw errors.shift()!;
    }
    if (this.tone) return this.toneAudio(text, settings.rate);
    let seconds = Array.from(text).length / FAKE_CHARS_PER_SECOND / settings.rate;
    if (this.truncate.some((t) => text.includes(t))) seconds *= 0.1;
    const frames = roundHalfEven(seconds * FAKE_SAMPLE_RATE);
    return {
      data: silentWav(frames, FAKE_SAMPLE_RATE),
      format: "wav",
      sampleRate: FAKE_SAMPLE_RATE,
      sentences: this.withSentences ? this.sentenceTimings(text, frames) : null,
    };
  }

  /** A 440 Hz tone per clause (60 ms per letter or digit), with the pauses edge leaves between clauses and sentences. */
  private toneAudio(text: string, rate: number): AudioChunk {
    const frames = (ms: number) => roundHalfEven((ms * FAKE_SAMPLE_RATE) / 1000);
    const pcm: number[] = [];
    const quiet = (ms: number) => void pcm.push(...new Array<number>(frames(ms)).fill(0));
    const sounds = (ms: number) => {
      const n = frames(ms);
      for (let i = 0; i < n; i++) pcm.push(Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / FAKE_SAMPLE_RATE)));
    };
    const ms = () => (pcm.length * 1000) / FAKE_SAMPLE_RATE;
    const sentences: ProviderSentence[] = [];
    const parts = splitSentenceSegments(text).map((t) => t.trim()).filter((t) => t !== "");
    quiet(140);
    parts.forEach((part, si) => {
      const clauses = part.match(/[^,;:]+[,;:]?/g) ?? [part];
      const from = ms();
      let end = from;
      clauses.forEach((c, ci) => {
        const letters = Array.from(c).filter((ch) => /[\p{L}\p{N}]/u.test(ch)).length;
        sounds((letters * 60) / rate);
        end = ms();
        if (ci < clauses.length - 1) quiet(300);
      });
      sentences.push({ text: part, offsetMs: from, durationMs: end - from });
      quiet(si === parts.length - 1 ? 840 : 900);
    });
    const data = silentWav(0, FAKE_SAMPLE_RATE);
    const wav = new Uint8Array(44 + pcm.length * 2);
    wav.set(data.subarray(0, 44));
    const view = new DataView(wav.buffer);
    view.setUint32(4, 36 + pcm.length * 2, true);
    view.setUint32(40, pcm.length * 2, true);
    pcm.forEach((v, i) => view.setInt16(44 + i * 2, v, true));
    return { data: wav, format: "wav", sampleRate: FAKE_SAMPLE_RATE, sentences: this.withSentences ? sentences : null };
  }

  /** Splits the WAV length over the sentences by code point count; the durations sum to the WAV length. */
  private sentenceTimings(text: string, frames: number): ProviderSentence[] {
    const parts = splitSentenceSegments(text).map((t) => t.trim()).filter((t) => t !== "");
    const total = parts.reduce((n, t) => n + Array.from(t).length, 0);
    const ms = (f: number) => (f * 1000) / FAKE_SAMPLE_RATE;
    let done = 0;
    let prev = 0;
    return parts.map((t) => {
      done += Array.from(t).length;
      const end = roundHalfEven((frames * done) / total);
      const s = { text: this.misalign ? `${t} thêm` : t, offsetMs: ms(prev), durationMs: ms(end - prev) };
      prev = end;
      return s;
    });
  }

  async listVoices(language?: string): Promise<Voice[]> {
    return VOICES.filter((v) => language === undefined || v.language.startsWith(language));
  }
}

/** Mono 16-bit PCM WAV of `frames` zero samples. */
export function silentWav(frames: number, sampleRate: number): Uint8Array {
  const dataBytes = frames * 2;
  const buf = new Uint8Array(44 + dataBytes);
  const view = new DataView(buf.buffer);
  const ascii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) buf[offset + i] = s.charCodeAt(i);
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  ascii(36, "data");
  view.setUint32(40, dataBytes, true);
  return buf;
}
