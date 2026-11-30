// Fake provider for tests: silent WAV, optional injected failures and truncated audio.
import { setTimeout as delay } from "node:timers/promises";
import { roundHalfEven } from "../num";
import type { AudioChunk, SynthesisSettings, TTSProvider, Voice } from "./base";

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

  constructor(o: FakeOptions = {}) {
    this.maxChunkChars = o.maxChunkChars ?? 1000;
    this.failures = new Map(Object.entries(o.failures ?? {}).map(([k, v]) => [k, [...v]]));
    this.truncate = [...(o.truncate ?? [])];
    this.onCall = o.onCall;
    this.delayMs = o.delayMs ?? 0;
  }

  async synthesize(text: string, settings: SynthesisSettings, signal?: AbortSignal): Promise<AudioChunk> {
    this.calls.push(text);
    this.onCall?.(text);
    signal?.throwIfAborted();
    if (this.delayMs > 0) await delay(this.delayMs, undefined, { signal });
    for (const [key, errors] of this.failures) {
      if (text.includes(key) && errors.length > 0) throw errors.shift()!;
    }
    let seconds = Array.from(text).length / FAKE_CHARS_PER_SECOND / settings.rate;
    if (this.truncate.some((t) => text.includes(t))) seconds *= 0.1;
    const frames = roundHalfEven(seconds * FAKE_SAMPLE_RATE);
    return { data: silentWav(frames, FAKE_SAMPLE_RATE), format: "wav", sampleRate: FAKE_SAMPLE_RATE };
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
