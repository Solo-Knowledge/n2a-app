// Google Cloud Text-to-Speech over REST (no SDK). The API gives no sentence timing, so `sentences` is null.
import {
  PermanentProviderError,
  TransientProviderError,
  type AudioChunk,
  type SynthesisSettings,
  type TTSProvider,
  type Voice,
} from "./base";
import { requestJson, type Fetch } from "./http";

const LABEL = "Google Cloud TTS";
const BASE = "https://texttospeech.googleapis.com/v1";
/** Google wants a full BCP-47 tag in `languageCode`; the app only asks for these short ones. */
const FULL_TAG: Record<string, string> = { vi: "vi-VN" };

type RawVoice = { languageCodes?: string[]; name: string; ssmlGender?: string };

const GENDERS: Record<string, string> = { FEMALE: "Female", MALE: "Male" };

export class GoogleProvider implements TTSProvider {
  readonly name = "google";
  // The limit is 5000 bytes, and Vietnamese takes up to 3 bytes a character in UTF-8.
  readonly maxChunkChars = 1500;
  private readonly keyParam: string;
  private readonly fetchFn: Fetch;

  constructor(o: { apiKey: string; fetch?: Fetch }) {
    this.keyParam = `key=${encodeURIComponent(o.apiKey.trim())}`;
    this.fetchFn = o.fetch ?? fetch;
  }

  async synthesize(text: string, settings: SynthesisSettings, signal?: AbortSignal): Promise<AudioChunk> {
    // "vi-VN-Neural2-A" → "vi-VN"
    const languageCode = /^([a-z]{2,3}-[A-Za-z0-9]+)-./.exec(settings.voice)?.[1];
    if (!languageCode) throw new PermanentProviderError(`${LABEL}: giọng không hợp lệ: ${settings.voice}`);
    const res = await requestJson<{ audioContent?: string }>(
      this.fetchFn,
      LABEL,
      `${BASE}/text:synthesize?${this.keyParam}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: { text },
          voice: { languageCode, name: settings.voice },
          audioConfig: { audioEncoding: "MP3", speakingRate: Math.min(4, Math.max(0.25, settings.rate)) },
        }),
      },
      signal,
    );
    if (!res.audioContent) throw new TransientProviderError(`${LABEL}: không nhận được audio`);
    return { data: new Uint8Array(Buffer.from(res.audioContent, "base64")), format: "mp3", sampleRate: null, sentences: null };
  }

  async listVoices(language?: string): Promise<Voice[]> {
    const query = language === undefined ? this.keyParam : `languageCode=${encodeURIComponent(FULL_TAG[language] ?? language)}&${this.keyParam}`;
    const res = await requestJson<{ voices?: RawVoice[] }>(this.fetchFn, LABEL, `${BASE}/voices?${query}`, {});
    return (res.voices ?? [])
      .map((v) => ({ id: v.name, name: v.name, language: v.languageCodes?.[0] ?? "", gender: GENDERS[v.ssmlGender ?? ""] ?? null }))
      .filter((v) => language === undefined || v.language.startsWith(language));
  }
}
