// Text-to-speech through any OpenAI-compatible gateway (POST {baseUrl}/audio/speech), over REST without an SDK.
// One instance per custom provider entry of config.json; its id is the provider name stored in the library.
import { createHash } from "node:crypto";
import { PermanentProviderError, type AudioChunk, type SynthesisSettings, type TTSProvider, type Voice } from "./base";
import type { CustomTTSConfig } from "./config";
import { requestBytes, type Fetch } from "./http";

/** The voice of a provider with no voice list: the model's own, so no `voice` field is sent. */
export const DEFAULT_VOICE_ID = "*";
export const DEFAULT_VOICE_NAME = "Giọng mặc định của model";
const TEST_TEXT = "Xin chào.";

/** JSON with sorted object keys, so the same settings always hash the same. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${stable(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

/** Part of the chunk cache key: changing the gateway, the model or a body parameter must not reuse old audio. */
export function customCacheTag(c: { baseUrl: string; model: string; extra: Record<string, unknown> }): string {
  return createHash("sha256").update(stable({ baseUrl: c.baseUrl, model: c.model, extra: c.extra })).digest("hex").slice(0, 16);
}

/** "wav" for RIFF, "mp3" for an ID3 tag or an MPEG frame sync, else null. */
export function detectAudioFormat(b: Uint8Array): "mp3" | "wav" | null {
  if (b.length >= 4 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46) return "wav";
  if (b.length >= 3 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return "mp3";
  if (b.length >= 2 && b[0] === 0xff && (b[1]! & 0xe0) === 0xe0) return "mp3";
  return null;
}

/** `{baseUrl}{path}` with exactly one slash between them. */
export function endpoint(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, "")}${path}`;
}

/** Headers of a gateway call: no Authorization when the key is empty (a local gateway may need none). */
export function gatewayHeaders(apiKey: string, json: boolean): Record<string, string> {
  const h: Record<string, string> = json ? { "Content-Type": "application/json" } : {};
  if (apiKey.trim() !== "") h.Authorization = `Bearer ${apiKey.trim()}`;
  return h;
}

export class OpenAICompatibleTTS implements TTSProvider {
  readonly name: string;
  readonly maxChunkChars: number;
  readonly cacheTag: string;
  private readonly label: string;
  private readonly fetchFn: Fetch;

  constructor(
    private readonly cfg: CustomTTSConfig,
    o: { fetch?: Fetch } = {},
  ) {
    this.name = cfg.id;
    this.label = cfg.label;
    this.maxChunkChars = cfg.maxChunkChars;
    this.cacheTag = customCacheTag(cfg);
    this.fetchFn = o.fetch ?? fetch;
  }

  async synthesize(text: string, settings: SynthesisSettings, signal?: AbortSignal): Promise<AudioChunk> {
    const body: Record<string, unknown> = { response_format: "mp3", ...this.cfg.extra, model: this.cfg.model, input: text };
    if (settings.voice !== DEFAULT_VOICE_ID) body.voice = settings.voice;
    if (settings.rate !== 1) body.speed = Math.min(4, Math.max(0.25, settings.rate));
    const data = await requestBytes(
      this.fetchFn,
      this.label,
      endpoint(this.cfg.baseUrl, "/audio/speech"),
      { method: "POST", headers: gatewayHeaders(this.cfg.apiKey, true), body: JSON.stringify(body) },
      signal,
    );
    const format = detectAudioFormat(data);
    if (!format) throw new PermanentProviderError("Gateway trả về định dạng audio không hỗ trợ (chỉ nhận mp3/wav)");
    return { data, format, sampleRate: null, sentences: null };
  }

  async listVoices(_language?: string): Promise<Voice[]> {
    // Every voice counts as Vietnamese: the app's language filter must not hide any of them.
    if (this.cfg.voices.length === 0) return [{ id: DEFAULT_VOICE_ID, name: DEFAULT_VOICE_NAME, language: "vi", gender: null }];
    return this.cfg.voices.map((v) => ({ id: v, name: v, language: "vi", gender: null }));
  }

  /** A real short synthesis: a model list would prove the key, not that the model and parameters work. */
  async testConnection(signal?: AbortSignal): Promise<void> {
    await this.synthesize(TEST_TEXT, { voice: this.cfg.voices[0] ?? DEFAULT_VOICE_ID, rate: 1, volume: 1, pitch: 0 }, signal);
  }
}
