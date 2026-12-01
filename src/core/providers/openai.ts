// OpenAI text-to-speech over REST (no SDK). The model is part of the voice id ("tts-1-hd/nova"), so changing the
// model is changing the voice: the chunk cache and the "outdated" marks follow without any extra setting.
import { PermanentProviderError, type AudioChunk, type SynthesisSettings, type TTSProvider, type Voice } from "./base";
import { requestBytes, type Fetch } from "./http";

const LABEL = "OpenAI TTS";
const BASE = "https://api.openai.com/v1";

// OpenAI has no endpoint that lists voices, so they are fixed here.
const MODEL_VOICES: Record<string, string[]> = {
  "gpt-4o-mini-tts": ["alloy", "ash", "ballad", "coral", "echo", "fable", "onyx", "nova", "sage", "shimmer", "verse", "marin", "cedar"],
  "tts-1-hd": ["alloy", "ash", "coral", "echo", "fable", "onyx", "nova", "sage", "shimmer"],
};

const VOICES: Voice[] = Object.entries(MODEL_VOICES).flatMap(([model, voices]) =>
  voices.map((voice) => ({ id: `${model}/${voice}`, name: `${voice} · ${model} (đa ngôn ngữ)`, language: "vi", gender: null })),
);

export class OpenAIProvider implements TTSProvider {
  readonly name = "openai";
  // The limit is 4096 characters.
  readonly maxChunkChars = 4000;
  private readonly auth: string;
  private readonly fetchFn: Fetch;

  constructor(o: { apiKey: string; fetch?: Fetch }) {
    this.auth = `Bearer ${o.apiKey.trim()}`;
    this.fetchFn = o.fetch ?? fetch;
  }

  async synthesize(text: string, settings: SynthesisSettings, signal?: AbortSignal): Promise<AudioChunk> {
    const parts = settings.voice.split("/");
    const [model, voice] = parts;
    if (parts.length !== 2 || !model || !voice || !MODEL_VOICES[model]?.includes(voice)) {
      throw new PermanentProviderError(`Không có giọng '${settings.voice}'.`);
    }
    const data = await requestBytes(
      this.fetchFn,
      LABEL,
      `${BASE}/audio/speech`,
      {
        method: "POST",
        headers: { Authorization: this.auth, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          voice,
          input: text,
          speed: Math.min(4, Math.max(0.25, settings.rate)),
          response_format: "mp3",
        }),
      },
      signal,
    );
    return { data, format: "mp3", sampleRate: null, sentences: null };
  }

  async listVoices(language?: string): Promise<Voice[]> {
    return VOICES.filter((v) => language === undefined || v.language.startsWith(language)).map((v) => ({ ...v }));
  }

  /** The voice list is local, so check the key with a light authenticated call instead. */
  async testConnection(signal?: AbortSignal): Promise<void> {
    await requestBytes(this.fetchFn, LABEL, `${BASE}/models`, { headers: { Authorization: this.auth } }, signal);
  }
}
