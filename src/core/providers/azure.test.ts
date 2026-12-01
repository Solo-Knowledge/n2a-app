import { expect, test } from "vitest";
import { PermanentProviderError, synthesisSettings } from "./base";
import { AzureProvider, azureSsml } from "./azure";
import type { Fetch } from "./http";

type Call = { url: string; init: RequestInit };

function fakeFetch(respond: () => Response): { fetch: Fetch; calls: Call[] } {
  const calls: Call[] = [];
  const f: Fetch = async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    return respond();
  };
  return { fetch: f, calls };
}

test("azureSsml escapes the text and converts the rate to a percentage", () => {
  const ssml = azureSsml("a<b", "vi-VN-HoaiMyNeural", 1.25);
  expect(ssml).toContain('<prosody rate="+25%">a&lt;b</prosody>');
  expect(ssml).toBe(
    '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="vi-VN"><voice name="vi-VN-HoaiMyNeural"><prosody rate="+25%">a&lt;b</prosody></voice></speak>',
  );
});

test("azureSsml escapes & > quotes, and drops characters XML cannot hold", () => {
  expect(azureSsml(`a&b>c"d'e\u0001f`, "v", 1)).toContain("a&amp;b&gt;c&quot;d&apos;ef");
});

test("azureSsml clamps the rate to 0.5..2", () => {
  expect(azureSsml("x", "v", 5)).toContain('rate="+100%"');
  expect(azureSsml("x", "v", 0.1)).toContain('rate="-50%"');
});

test("synthesize posts SSML to the region endpoint with the documented headers", async () => {
  const { fetch, calls } = fakeFetch(() => new Response(new Uint8Array([9, 8, 7]), { status: 200 }));
  const p = new AzureProvider({ key: "KEY", region: "southeastasia", fetch });
  const chunk = await p.synthesize("Xin chào", synthesisSettings("vi-VN-HoaiMyNeural", { rate: 1.25 }));
  expect(calls).toHaveLength(1);
  expect(calls[0]!.url).toBe("https://southeastasia.tts.speech.microsoft.com/cognitiveservices/v1");
  expect(calls[0]!.init.method).toBe("POST");
  expect(calls[0]!.init.headers).toEqual({
    "Ocp-Apim-Subscription-Key": "KEY",
    "Content-Type": "application/ssml+xml",
    "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
    "User-Agent": "n2a",
  });
  expect(calls[0]!.init.body).toBe(azureSsml("Xin chào", "vi-VN-HoaiMyNeural", 1.25));
  expect(chunk).toEqual({ data: new Uint8Array([9, 8, 7]), format: "mp3", sampleRate: 24000, sentences: null });
  expect(p.name).toBe("azure");
  expect(p.maxChunkChars).toBe(3000);
});

const VOICES = [
  { ShortName: "en-US-AvaMultilingualNeural", DisplayName: "Ava Multilingual", Gender: "Female", Locale: "en-US", SecondaryLocaleList: ["vi-VN", "fr-FR"] },
  { ShortName: "vi-VN-HoaiMyNeural", DisplayName: "HoaiMy", Gender: "Female", Locale: "vi-VN" },
  { ShortName: "en-US-JennyNeural", DisplayName: "Jenny", Gender: "Female", Locale: "en-US" },
];

test("listVoices keeps vi-VN voices first, then multilingual ones, and drops the rest", async () => {
  const { fetch, calls } = fakeFetch(() => new Response(JSON.stringify(VOICES), { status: 200 }));
  const voices = await new AzureProvider({ key: "KEY", region: "eastus", fetch }).listVoices("vi");
  expect(calls[0]!.url).toBe("https://eastus.tts.speech.microsoft.com/cognitiveservices/voices/list");
  expect(calls[0]!.init.headers).toEqual({ "Ocp-Apim-Subscription-Key": "KEY" });
  expect(voices.map((v) => v.id)).toEqual(["vi-VN-HoaiMyNeural", "en-US-AvaMultilingualNeural"]);
  expect(voices[0]).toEqual({ id: "vi-VN-HoaiMyNeural", name: "HoaiMy", language: "vi-VN", gender: "Female" });
  expect(voices[1]!.name.endsWith("(đa ngôn ngữ)")).toBe(true);
  expect(voices.every((v) => v.language.startsWith("vi"))).toBe(true);
});

test("listVoices without a language returns every voice with its own locale", async () => {
  const { fetch } = fakeFetch(() => new Response(JSON.stringify(VOICES), { status: 200 }));
  const voices = await new AzureProvider({ key: "k", region: "eastus", fetch }).listVoices();
  expect(voices).toHaveLength(3);
  expect(voices.find((v) => v.id === "en-US-AvaMultilingualNeural")).toMatchObject({ language: "en-US", name: "Ava Multilingual" });
});

test("HTTP 401 is a permanent error", async () => {
  const { fetch } = fakeFetch(() => new Response("no", { status: 401 }));
  const p = new AzureProvider({ key: "bad", region: "eastus", fetch });
  await expect(p.synthesize("x", synthesisSettings("v"))).rejects.toBeInstanceOf(PermanentProviderError);
  await expect(p.listVoices("vi")).rejects.toBeInstanceOf(PermanentProviderError);
});

test("a region that could redirect the key to another host is refused", () => {
  for (const region of ["evil.com/", "a@b", "a b", "", "x.y"]) {
    expect(() => new AzureProvider({ key: "k", region })).toThrow(PermanentProviderError);
  }
  expect(() => new AzureProvider({ key: "k", region: " southeastasia " })).not.toThrow();
});
