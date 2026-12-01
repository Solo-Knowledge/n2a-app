import { expect, test } from "vitest";
import { PermanentProviderError, synthesisSettings } from "./base";
import type { Fetch } from "./http";
import { OpenAIProvider } from "./openai";

type Call = { url: string; init: RequestInit };

function fakeFetch(body: BodyInit | null = "{}", status = 200): { fetch: Fetch; calls: Call[] } {
  const calls: Call[] = [];
  const f: Fetch = async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(body, { status });
  };
  return { fetch: f, calls };
}

test("synthesize splits the voice id into model and voice, and clamps the speed", async () => {
  const { fetch, calls } = fakeFetch(new Uint8Array([5, 6]));
  const p = new OpenAIProvider({ apiKey: "KEY", fetch });
  const chunk = await p.synthesize("x", synthesisSettings("tts-1-hd/nova", { rate: 0.1 }));
  expect(calls[0]!.url).toBe("https://api.openai.com/v1/audio/speech");
  expect(calls[0]!.init.method).toBe("POST");
  expect(calls[0]!.init.headers).toEqual({ Authorization: "Bearer KEY", "Content-Type": "application/json" });
  expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
    model: "tts-1-hd",
    voice: "nova",
    input: "x",
    speed: 0.25,
    response_format: "mp3",
  });
  expect(chunk).toEqual({ data: new Uint8Array([5, 6]), format: "mp3", sampleRate: null, sentences: null });
  expect(p.name).toBe("openai");
  expect(p.maxChunkChars).toBe(4000);
});

test("a fast rate is clamped down to 4", async () => {
  const { fetch, calls } = fakeFetch(new Uint8Array([1]));
  await new OpenAIProvider({ apiKey: "k", fetch }).synthesize("x", synthesisSettings("gpt-4o-mini-tts/nova", { rate: 9 }));
  expect(JSON.parse(String(calls[0]!.init.body)).speed).toBe(4);
});

test("a voice id that is malformed or not in the list is a permanent error, before any request", async () => {
  const { fetch, calls } = fakeFetch(new Uint8Array([1]));
  const p = new OpenAIProvider({ apiKey: "k", fetch });
  for (const id of ["nova", "tts-1-hd/marin", "tts-1/nova", "gpt-4o-mini-tts/nope", "/nova", "a/b/c"]) {
    const err = await p.synthesize("x", synthesisSettings(id)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PermanentProviderError);
    expect((err as Error).message).toBe(`Không có giọng '${id}'.`);
  }
  expect(calls).toHaveLength(0);
});

test("listVoices returns the 22 fixed voices, all marked multilingual", async () => {
  const voices = await new OpenAIProvider({ apiKey: "k", fetch: fakeFetch().fetch }).listVoices("vi");
  expect(voices).toHaveLength(22);
  expect(voices.filter((v) => v.id.startsWith("gpt-4o-mini-tts/"))).toHaveLength(13);
  expect(voices.filter((v) => v.id.startsWith("tts-1-hd/"))).toHaveLength(9);
  expect(voices.find((v) => v.id === "gpt-4o-mini-tts/nova")).toEqual({
    id: "gpt-4o-mini-tts/nova",
    name: "nova · gpt-4o-mini-tts (đa ngôn ngữ)",
    language: "vi",
    gender: null,
  });
  expect(voices.every((v) => v.language.startsWith("vi"))).toBe(true);
});

test("listVoices for another language is empty, and with none it lists all", async () => {
  const p = new OpenAIProvider({ apiKey: "k", fetch: fakeFetch().fetch });
  expect(await p.listVoices("en")).toEqual([]);
  expect(await p.listVoices()).toHaveLength(22);
});

test("every id offered by listVoices is accepted by synthesize", async () => {
  const { fetch } = fakeFetch(new Uint8Array([1]));
  const p = new OpenAIProvider({ apiKey: "k", fetch });
  for (const v of await p.listVoices("vi")) await p.synthesize("x", synthesisSettings(v.id));
});

test("testConnection calls GET /v1/models with the key", async () => {
  const { fetch, calls } = fakeFetch('{"data":[]}');
  await new OpenAIProvider({ apiKey: "KEY", fetch }).testConnection();
  expect(calls[0]!.url).toBe("https://api.openai.com/v1/models");
  expect(calls[0]!.init.headers).toEqual({ Authorization: "Bearer KEY" });
  expect(calls[0]!.init.method ?? "GET").toBe("GET");
});

test("HTTP 401 is a permanent error on both calls", async () => {
  const { fetch } = fakeFetch("no", 401);
  const p = new OpenAIProvider({ apiKey: "bad", fetch });
  await expect(p.synthesize("x", synthesisSettings("gpt-4o-mini-tts/nova"))).rejects.toBeInstanceOf(PermanentProviderError);
  await expect(p.testConnection()).rejects.toBeInstanceOf(PermanentProviderError);
});
