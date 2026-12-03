import { expect, test } from "vitest";
import { PermanentProviderError, synthesisSettings } from "./base";
import type { CustomTTSConfig } from "./config";
import { providerContract } from "./contract";
import { silentWav } from "./fake";
import type { Fetch } from "./http";
import { customCacheTag, detectAudioFormat, OpenAICompatibleTTS } from "./openai-compatible";

type Call = { url: string; init: RequestInit };
const MP3 = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0]);

function fakeFetch(body: Uint8Array | string = MP3, status = 200): { fetch: Fetch; calls: Call[] } {
  const calls: Call[] = [];
  const f: Fetch = async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(body as BodyInit, { status });
  };
  return { fetch: f, calls };
}

const cfg = (o: Partial<CustomTTSConfig> = {}): CustomTTSConfig => ({
  id: "c-aaaaaa",
  kind: "tts",
  label: "Gateway local",
  baseUrl: "http://localhost:20128/v1",
  apiKey: "KEY",
  model: "",
  extra: {},
  voices: ["alloy", "nova"],
  maxChunkChars: 4000,
  ...o,
});
const body = (c: Call) => JSON.parse(String(c.init.body));

test("synthesize posts extra + model + input, voice, and mp3 by default", async () => {
  const { fetch, calls } = fakeFetch();
  const p = new OpenAICompatibleTTS(cfg({ extra: { instructions: "đọc chậm" }, model: "tts-x" }), { fetch });
  const chunk = await p.synthesize("Xin chào", synthesisSettings("nova"));
  expect(calls[0]!.url).toBe("http://localhost:20128/v1/audio/speech");
  expect(calls[0]!.init.method).toBe("POST");
  expect(body(calls[0]!)).toEqual({ instructions: "đọc chậm", response_format: "mp3", model: "tts-x", input: "Xin chào", voice: "nova" });
  expect(chunk).toEqual({ data: MP3, format: "mp3", sampleRate: null, sentences: null });
  expect(p.name).toBe("c-aaaaaa");
  expect(p.maxChunkChars).toBe(4000);
});

test("an empty model is still sent, and extra may set response_format", async () => {
  const { fetch, calls } = fakeFetch(silentWav(10, 16000));
  const chunk = await new OpenAICompatibleTTS(cfg({ extra: { response_format: "wav" } }), { fetch }).synthesize("x", synthesisSettings("alloy"));
  expect(body(calls[0]!)).toMatchObject({ model: "", response_format: "wav" });
  expect(chunk.format).toBe("wav");
});

test("the special voice * sends no voice field", async () => {
  const { fetch, calls } = fakeFetch();
  await new OpenAICompatibleTTS(cfg({ voices: [] }), { fetch }).synthesize("x", synthesisSettings("*"));
  expect(body(calls[0]!)).not.toHaveProperty("voice");
});

test("speed is sent only when rate is not 1, clamped to 0.25–4", async () => {
  const { fetch, calls } = fakeFetch();
  const p = new OpenAICompatibleTTS(cfg(), { fetch });
  await p.synthesize("x", synthesisSettings("alloy", { rate: 1 }));
  await p.synthesize("x", synthesisSettings("alloy", { rate: 9 }));
  await p.synthesize("x", synthesisSettings("alloy", { rate: 0.1 }));
  await p.synthesize("x", synthesisSettings("alloy", { rate: 1.2 }));
  expect(calls.map((c) => body(c).speed)).toEqual([undefined, 4, 0.25, 1.2]);
});

test("no Authorization header when the key is empty", async () => {
  const { fetch, calls } = fakeFetch();
  await new OpenAICompatibleTTS(cfg({ apiKey: "" }), { fetch }).synthesize("x", synthesisSettings("alloy"));
  await new OpenAICompatibleTTS(cfg(), { fetch }).synthesize("x", synthesisSettings("alloy"));
  expect(calls[0]!.init.headers).toEqual({ "Content-Type": "application/json" });
  expect(calls[1]!.init.headers).toEqual({ "Content-Type": "application/json", Authorization: "Bearer KEY" });
});

test("a base URL with a trailing slash gives no double slash", async () => {
  const { fetch, calls } = fakeFetch();
  await new OpenAICompatibleTTS(cfg({ baseUrl: "http://h/v1/" }), { fetch }).synthesize("x", synthesisSettings("alloy"));
  expect(calls[0]!.url).toBe("http://h/v1/audio/speech");
});

test("the audio format comes from the bytes", () => {
  expect(detectAudioFormat(silentWav(1, 16000))).toBe("wav");
  expect(detectAudioFormat(MP3)).toBe("mp3");
  expect(detectAudioFormat(new Uint8Array([0xff, 0xfb, 0x90, 0]))).toBe("mp3");
  expect(detectAudioFormat(new TextEncoder().encode('{"x":1}'))).toBeNull();
  expect(detectAudioFormat(new Uint8Array([]))).toBeNull();
});

test("audio that is neither mp3 nor wav is a permanent error", async () => {
  const { fetch } = fakeFetch('{"error":"ok?"}');
  const err = await new OpenAICompatibleTTS(cfg(), { fetch }).synthesize("x", synthesisSettings("alloy")).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(PermanentProviderError);
  expect((err as Error).message).toBe("Gateway trả về định dạng audio không hỗ trợ (chỉ nhận mp3/wav)");
});

test("listVoices: the typed list, or the one default voice when it is empty; all 'vi'", async () => {
  expect(await new OpenAICompatibleTTS(cfg({ voices: [] })).listVoices("vi")).toEqual([
    { id: "*", name: "Giọng mặc định của model", language: "vi", gender: null },
  ]);
  expect(await new OpenAICompatibleTTS(cfg()).listVoices("vi")).toEqual([
    { id: "alloy", name: "alloy", language: "vi", gender: null },
    { id: "nova", name: "nova", language: "vi", gender: null },
  ]);
  expect(await new OpenAICompatibleTTS(cfg()).listVoices()).toHaveLength(2);
});

test("testConnection reads one short sentence with the first voice", async () => {
  const { fetch, calls } = fakeFetch();
  await new OpenAICompatibleTTS(cfg(), { fetch }).testConnection();
  expect(body(calls[0]!)).toMatchObject({ input: "Xin chào.", voice: "alloy" });
  await new OpenAICompatibleTTS(cfg({ voices: [] }), { fetch }).testConnection();
  expect(body(calls[1]!)).not.toHaveProperty("voice");
});

test("HTTP 401 is permanent", async () => {
  const { fetch } = fakeFetch("no", 401);
  await expect(new OpenAICompatibleTTS(cfg(), { fetch }).synthesize("x", synthesisSettings("alloy"))).rejects.toBeInstanceOf(PermanentProviderError);
});

test("cacheTag follows baseUrl, model and extra, not the key or the name", () => {
  const tag = (o: Partial<CustomTTSConfig>) => new OpenAICompatibleTTS(cfg(o)).cacheTag;
  const base = tag({});
  expect(base).toMatch(/^[0-9a-f]{16}$/);
  expect(tag({ apiKey: "other", label: "Khác", voices: [] })).toBe(base);
  expect(tag({ model: "m2" })).not.toBe(base);
  expect(tag({ extra: { response_format: "wav" } })).not.toBe(base);
  expect(tag({ baseUrl: "http://other/v1" })).not.toBe(base);
  expect(customCacheTag({ baseUrl: "u", model: "m", extra: { a: 1, b: 2 } })).toBe(customCacheTag({ baseUrl: "u", model: "m", extra: { b: 2, a: 1 } }));
});

providerContract(
  "openai-compatible (fetch giả)",
  () => new OpenAICompatibleTTS(cfg(), { fetch: fakeFetch(silentWav(16000, 16000)).fetch }),
  "alloy",
);
