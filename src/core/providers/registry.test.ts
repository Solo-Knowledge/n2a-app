import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { builtinProviders, synthesisSettings, UnknownProviderError } from "./base";
import { type CustomImageConfig, type CustomTTSConfig, saveCustomProvider } from "./config";
import { FakeProvider } from "./fake";
import { FakeImageGenerator } from "./fake-image";
import { getImageGenerator, getProvider, testProvider } from "./index";
import { OpenAICompatibleTTS } from "./openai-compatible";
import { OpenAICompatibleImage } from "./openai-compatible-image";

const cfgEnv = (extra: Record<string, string> = {}) => ({ N2A_CONFIG_DIR: mkdtempSync(join(tmpdir(), "n2a-reg-")), ...extra });
const tts: CustomTTSConfig = {
  id: "c-aaaaaa",
  kind: "tts",
  label: "Gateway local",
  baseUrl: "http://localhost:1/v1",
  apiKey: "",
  model: "m1",
  extra: {},
  voices: ["alloy", "nova"],
  maxChunkChars: 3000,
};
const img: CustomImageConfig = { id: "c-bbbbbb", kind: "image", label: "Ảnh", baseUrl: "http://localhost:1/v1", apiKey: "", model: "i", extra: {} };

test("built-in providers: edge is listed, fake is hidden", () => {
  expect(builtinProviders()).toEqual([{ name: "edge", label: "Edge" }]);
  expect(getProvider("fake").name).toBe("fake");
  expect(getProvider("edge", cfgEnv()).name).toBe("edge");
});

test("getProvider of a missing id says it no longer exists", () => {
  const env = cfgEnv();
  expect(() => getProvider("c-zzzzzz", env)).toThrow(UnknownProviderError);
  expect(() => getProvider("google", env)).toThrow("Provider 'google' không còn tồn tại. Hãy chọn giọng khác cho truyện.");
});

test("a saved tts entry builds OpenAICompatibleTTS named by its id, read again at each call", async () => {
  const env = cfgEnv();
  await saveCustomProvider(tts, env);
  const a = getProvider("c-aaaaaa", env);
  expect(a).toBeInstanceOf(OpenAICompatibleTTS);
  expect(a.name).toBe("c-aaaaaa");
  expect(a.maxChunkChars).toBe(3000);
  await saveCustomProvider({ ...tts, model: "m2" }, env);
  expect(getProvider("c-aaaaaa", env).cacheTag).not.toBe(a.cacheTag);
});

test("an image provider id is not a TTS provider, even under N2A_PROVIDER=fake", async () => {
  for (const extra of [{}, { N2A_PROVIDER: "fake" }] as Record<string, string>[]) {
    const env = cfgEnv(extra);
    await saveCustomProvider(img, env);
    expect(() => getProvider("c-bbbbbb", env)).toThrow(UnknownProviderError);
  }
});

test("under N2A_PROVIDER=fake a custom provider keeps its real cacheTag and maxChunkChars, the name stays fake", async () => {
  const env = cfgEnv({ N2A_PROVIDER: "fake" });
  await saveCustomProvider(tts, env);
  const real = getProvider("c-aaaaaa", { ...env, N2A_PROVIDER: "" });
  const p = getProvider("c-aaaaaa", env);
  expect(p.name).toBe("fake");
  expect(p.maxChunkChars).toBe(3000);
  expect(p.cacheTag).toBe(real.cacheTag);
  expect(p.cacheTag).toBeTruthy();
});

test("N2A_PROVIDER=fake reads the audio but keeps the configured voices of a custom provider", async () => {
  const env = cfgEnv({ N2A_PROVIDER: "fake" });
  await saveCustomProvider(tts, env);
  const p = getProvider("c-aaaaaa", env);
  expect((await p.listVoices("vi")).map((v) => v.id)).toEqual(["alloy", "nova"]);
  expect((await p.synthesize("Xin chào.", synthesisSettings("alloy"))).format).toBe("wav");
  await testProvider(p);
  expect(getProvider("edge", env).name).toBe("fake");
  expect(getProvider("c-never1", env).name).toBe("fake");
});

test("getImageGenerator: image entries only; fake under N2A_PROVIDER=fake", async () => {
  const env = cfgEnv();
  await saveCustomProvider(tts, env);
  await saveCustomProvider(img, env);
  expect(getImageGenerator("c-bbbbbb", env)).toBeInstanceOf(OpenAICompatibleImage);
  expect(getImageGenerator("c-bbbbbb", env).id).toBe("c-bbbbbb");
  expect(() => getImageGenerator("c-aaaaaa", env)).toThrow(UnknownProviderError);
  expect(() => getImageGenerator("edge", env)).toThrow(UnknownProviderError);
  expect(() => getImageGenerator("c-zzzzzz", env)).toThrow(/không còn tồn tại/);
  expect(getImageGenerator("c-bbbbbb", { ...env, N2A_PROVIDER: "fake" })).toBeInstanceOf(FakeImageGenerator);
  expect(() => getImageGenerator("c-aaaaaa", { ...env, N2A_PROVIDER: "fake" })).toThrow(UnknownProviderError);
});

test("N2A_FAKE_DELAY_MS slows the registered fake provider", async () => {
  process.env.N2A_FAKE_DELAY_MS = "60";
  try {
    const t0 = Date.now();
    await getProvider("fake").synthesize("a", synthesisSettings("fake-vi"));
    expect(Date.now() - t0).toBeGreaterThanOrEqual(50);
  } finally {
    delete process.env.N2A_FAKE_DELAY_MS;
  }
});

test("testProvider calls testConnection when there is one, else listVoices('vi')", async () => {
  const calls: string[] = [];
  const base = new FakeProvider();
  await testProvider({
    name: "a",
    maxChunkChars: 1,
    synthesize: base.synthesize.bind(base),
    listVoices: async () => (calls.push("list"), []),
    testConnection: async () => void calls.push("test"),
  });
  await testProvider({ name: "b", maxChunkChars: 1, synthesize: base.synthesize.bind(base), listVoices: async (l) => (calls.push(`list:${l}`), []) });
  expect(calls).toEqual(["test", "list:vi"]);
});
