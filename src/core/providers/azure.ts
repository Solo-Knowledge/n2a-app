// Azure AI Speech over REST (no SDK). The REST API gives no sentence timing, so `sentences` is null.
import { PermanentProviderError, type AudioChunk, type SynthesisSettings, type TTSProvider, type Voice } from "./base";
import { toEdgeRate } from "./edge";
import { requestBytes, requestJson, type Fetch } from "./http";

const LABEL = "Azure AI Speech";
const MULTILINGUAL = " (đa ngôn ngữ)";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
// Characters XML 1.0 cannot carry; Azure answers 400 to SSML that has them.
// eslint-disable-next-line no-control-regex
const XML_INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

function escapeXml(s: string): string {
  return s.replace(XML_INVALID, "").replace(/[&<>"']/g, (c) => ESCAPES[c]!);
}

/** The SSML document for one chunk. `rate` is clamped to 0.5..2, the range Azure accepts. */
export function azureSsml(text: string, voice: string, rate: number): string {
  const r = Math.min(2, Math.max(0.5, rate));
  return (
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="vi-VN">` +
    `<voice name="${escapeXml(voice)}"><prosody rate="${toEdgeRate(r)}">${escapeXml(text)}</prosody></voice></speak>`
  );
}

type RawVoice = { ShortName: string; DisplayName?: string; Gender?: string; Locale: string; SecondaryLocaleList?: string[] };

export class AzureProvider implements TTSProvider {
  readonly name = "azure";
  readonly maxChunkChars = 3000;
  private readonly key: string;
  private readonly host: string;
  private readonly fetchFn: Fetch;

  constructor(o: { key: string; region: string; fetch?: Fetch }) {
    const region = o.region.trim();
    // The region becomes part of the host name, so anything else could send the key to another server.
    if (!/^[A-Za-z0-9-]+$/.test(region)) throw new PermanentProviderError(`${LABEL}: vùng (region) '${region}' không hợp lệ.`);
    this.key = o.key.trim();
    this.host = `https://${region}.tts.speech.microsoft.com/cognitiveservices`;
    this.fetchFn = o.fetch ?? fetch;
  }

  async synthesize(text: string, settings: SynthesisSettings, signal?: AbortSignal): Promise<AudioChunk> {
    const data = await requestBytes(
      this.fetchFn,
      LABEL,
      `${this.host}/v1`,
      {
        method: "POST",
        headers: {
          "Ocp-Apim-Subscription-Key": this.key,
          "Content-Type": "application/ssml+xml",
          "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
          "User-Agent": "n2a",
        },
        body: azureSsml(text, settings.voice, settings.rate),
      },
      signal,
    );
    return { data, format: "mp3", sampleRate: 24000, sentences: null };
  }

  async listVoices(language?: string): Promise<Voice[]> {
    const raw = await requestJson<RawVoice[]>(
      this.fetchFn,
      LABEL,
      `${this.host}/voices/list`,
      { headers: { "Ocp-Apim-Subscription-Key": this.key } },
    );
    const native: Voice[] = [];
    const multilingual: Voice[] = [];
    for (const v of raw) {
      const base = { id: v.ShortName, gender: v.Gender ?? null };
      const name = v.DisplayName ?? v.ShortName;
      if (language === undefined || v.Locale.startsWith(language)) {
        native.push({ ...base, name, language: v.Locale });
        continue;
      }
      const secondary = v.SecondaryLocaleList?.find((l) => l.startsWith(language));
      if (secondary !== undefined) multilingual.push({ ...base, name: name + MULTILINGUAL, language: secondary });
    }
    return [...native, ...multilingual];
  }
}
