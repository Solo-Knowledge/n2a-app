import { expect, test } from "vitest";
import { PermanentProviderError, synthesisSettings, TransientProviderError } from "./base";
import { GoogleProvider } from "./google";
import type { Fetch } from "./http";

type Call = { url: string; init: RequestInit };

function fakeFetch(body: unknown, status = 200): { fetch: Fetch; calls: Call[] } {
  const calls: Call[] = [];
  const f: Fetch = async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify(body), { status });
  };
  return { fetch: f, calls };
}

test("synthesize posts the documented body, with the language taken from the voice and the rate clamped", async () => {
  const { fetch, calls } = fakeFetch({ audioContent: "AAEC" });
  const p = new GoogleProvider({ apiKey: "KEY", fetch });
  await p.synthesize("Xin chào", synthesisSettings("vi-VN-Neural2-A", { rate: 9 }));
  expect(calls[0]!.url).toBe("https://texttospeech.googleapis.com/v1/text:synthesize?key=KEY");
  expect(calls[0]!.init.method).toBe("POST");
  expect(calls[0]!.init.headers).toEqual({ "Content-Type": "application/json" });
  expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
    input: { text: "Xin chào" },
    voice: { languageCode: "vi-VN", name: "vi-VN-Neural2-A" },
    audioConfig: { audioEncoding: "MP3", speakingRate: 4 },
  });
  expect(p.name).toBe("google");
  expect(p.maxChunkChars).toBe(1500);
});

test("a slow rate is clamped up to 0.25", async () => {
  const { fetch, calls } = fakeFetch({ audioContent: "AAEC" });
  await new GoogleProvider({ apiKey: "k", fetch }).synthesize("x", synthesisSettings("vi-VN-Standard-A", { rate: 0.1 }));
  expect(JSON.parse(String(calls[0]!.init.body)).audioConfig.speakingRate).toBe(0.25);
});

test("audioContent is decoded from base64", async () => {
  const { fetch } = fakeFetch({ audioContent: "AAEC" });
  const chunk = await new GoogleProvider({ apiKey: "k", fetch }).synthesize("x", synthesisSettings("vi-VN-Standard-A"));
  expect(chunk).toEqual({ data: new Uint8Array([0, 1, 2]), format: "mp3", sampleRate: null, sentences: null });
});

test("a response without audio is transient", async () => {
  const { fetch } = fakeFetch({});
  await expect(new GoogleProvider({ apiKey: "k", fetch }).synthesize("x", synthesisSettings("vi-VN-Standard-A"))).rejects.toBeInstanceOf(
    TransientProviderError,
  );
});

test("a voice that is not a Google voice id is refused before any request", async () => {
  const { fetch, calls } = fakeFetch({ audioContent: "AAEC" });
  await expect(new GoogleProvider({ apiKey: "k", fetch }).synthesize("x", synthesisSettings("nova"))).rejects.toBeInstanceOf(
    PermanentProviderError,
  );
  expect(calls).toHaveLength(0);
});

test("the key is URL-encoded", async () => {
  const { fetch, calls } = fakeFetch({ audioContent: "AAEC" });
  await new GoogleProvider({ apiKey: "a&b", fetch }).synthesize("x", synthesisSettings("vi-VN-Standard-A"));
  expect(calls[0]!.url).toBe("https://texttospeech.googleapis.com/v1/text:synthesize?key=a%26b");
});

const VOICES = {
  voices: [
    { languageCodes: ["vi-VN"], name: "vi-VN-Neural2-A", ssmlGender: "FEMALE" },
    { languageCodes: ["vi-VN"], name: "vi-VN-Neural2-D", ssmlGender: "MALE" },
    { languageCodes: ["vi-VN"], name: "vi-VN-Chirp3-HD-Aoede", ssmlGender: "SSML_VOICE_GENDER_UNSPECIFIED" },
    { languageCodes: ["en-US"], name: "en-US-Neural2-A", ssmlGender: "FEMALE" },
  ],
};

test("listVoices asks for vi-VN, maps the fields and filters by language", async () => {
  const { fetch, calls } = fakeFetch(VOICES);
  const voices = await new GoogleProvider({ apiKey: "KEY", fetch }).listVoices("vi");
  expect(calls[0]!.url).toBe("https://texttospeech.googleapis.com/v1/voices?languageCode=vi-VN&key=KEY");
  expect(voices).toEqual([
    { id: "vi-VN-Neural2-A", name: "vi-VN-Neural2-A", language: "vi-VN", gender: "Female" },
    { id: "vi-VN-Neural2-D", name: "vi-VN-Neural2-D", language: "vi-VN", gender: "Male" },
    { id: "vi-VN-Chirp3-HD-Aoede", name: "vi-VN-Chirp3-HD-Aoede", language: "vi-VN", gender: null },
  ]);
});

test("listVoices with no language lists everything, and an empty answer is an empty list", async () => {
  const all = fakeFetch(VOICES);
  expect(await new GoogleProvider({ apiKey: "k", fetch: all.fetch }).listVoices()).toHaveLength(4);
  expect(all.calls[0]!.url).toBe("https://texttospeech.googleapis.com/v1/voices?key=k");
  expect(await new GoogleProvider({ apiKey: "k", fetch: fakeFetch({}).fetch }).listVoices("vi")).toEqual([]);
});

test("HTTP 403 is a permanent error", async () => {
  const { fetch } = fakeFetch({ error: { message: "denied" } }, 403);
  const p = new GoogleProvider({ apiKey: "bad", fetch });
  await expect(p.synthesize("x", synthesisSettings("vi-VN-Standard-A"))).rejects.toBeInstanceOf(PermanentProviderError);
  await expect(p.listVoices("vi")).rejects.toBeInstanceOf(PermanentProviderError);
});
