// Where every provider comes from. Built-in ones (Edge, fake) are registered here; the user's own ones are read from
// config.json at each call, so a provider saved a moment ago applies at once. Import providers through this module.
import { createBuiltin, isBuiltinProvider, registeredNames, registerProvider, type TTSProvider, UnknownProviderError } from "./base";
import { type CustomImageConfig, type CustomTextConfig, type CustomTTSConfig, readCustomProvider, readCustomProviders } from "./config";
import { EdgeProvider } from "./edge";
import { FakeProvider } from "./fake";
import { FakeImageGenerator } from "./fake-image";
import { FakeTextGenerator } from "./fake-text";
import type { ImageGenerator } from "./image-base";
import { OpenAICompatibleTTS } from "./openai-compatible";
import { OpenAICompatibleImage } from "./openai-compatible-image";
import { OpenAICompatibleText } from "./openai-compatible-text";
import type { TextGenerator } from "./text-base";

type Env = Record<string, string | undefined>;

registerProvider({ name: "edge", label: "Edge" }, () => new EdgeProvider());
// N2A_FAKE_DELAY_MS lets a test slow down the fake provider (see registry.test.ts).
registerProvider({ name: "fake", label: "Fake", hidden: true }, () => new FakeProvider({ delayMs: Number(process.env.N2A_FAKE_DELAY_MS) || 0, tone: process.env.N2A_FAKE_TONE === "1" }));

/** The built-in provider names (edge, fake, and any a test registers). */
export function providerNames(): string[] {
  return registeredNames();
}

const gone = (id: string) => new UnknownProviderError(`Provider '${id}' không còn tồn tại. Hãy chọn giọng khác cho truyện.`);
const notTts = (id: string) => new UnknownProviderError(`Provider '${id}' không phải provider đọc (TTS).`);
const notImage = (id: string) => new UnknownProviderError(`Provider '${id}' không phải provider tạo ảnh.`);
const notText = (id: string) => new UnknownProviderError(`Provider '${id}' không phải provider văn bản.`);

/** `N2A_PROVIDER` (tests): a built-in provider that stands in for every other one. */
function standIn(name: string, env: Env): TTSProvider | undefined {
  const o = env.N2A_PROVIDER;
  return o && o !== name ? createBuiltin(o) : undefined;
}

/**
 * The TTS provider of a custom entry. Under `N2A_PROVIDER` the stand-in reads the audio, but the voice list stays the
 * configured one, so voice checks and the end-to-end test work with real voice ids such as "alloy".
 */
export function ttsFromConfig(cfg: CustomTTSConfig, env: Env = process.env): TTSProvider {
  const real = new OpenAICompatibleTTS(cfg);
  const fake = standIn(cfg.id, env);
  if (!fake) return real;
  return {
    name: fake.name,
    maxChunkChars: real.maxChunkChars,
    cacheTag: real.cacheTag,
    synthesize: (text, settings, signal) => fake.synthesize(text, settings, signal),
    listVoices: (language) => real.listVoices(language),
    testConnection: async () => {},
  };
}

/**
 * The TTS provider `id`: a built-in one, or a custom `kind: "tts"` entry of config.json (read again at each call).
 * A missing id, or an id of another kind, throws `UnknownProviderError`.
 */
export function getProvider(id: string, env: Env = process.env): TTSProvider {
  if (isBuiltinProvider(id)) return standIn(id, env) ?? createBuiltin(id)!;
  const cfg = readCustomProvider(id, env);
  if (cfg?.kind === "tts") return ttsFromConfig(cfg, env);
  if (cfg) throw notTts(id);
  // A stand-in plays every provider, even one that is gone (tests use names that were never saved).
  const fake = standIn(id, env);
  if (fake) return fake;
  throw gone(id);
}

/** The image generator of a custom entry; `N2A_PROVIDER=fake` gives `FakeImageGenerator`. */
export function imageGeneratorFromConfig(cfg: CustomImageConfig, env: Env = process.env): ImageGenerator {
  return env.N2A_PROVIDER === "fake" ? new FakeImageGenerator() : new OpenAICompatibleImage(cfg);
}

/** The image generator `id` (a custom `kind: "image"` entry). Missing, or of another kind: `UnknownProviderError`. */
export function getImageGenerator(id: string, env: Env = process.env): ImageGenerator {
  const cfg = readCustomProvider(id, env);
  if (cfg?.kind === "image") return imageGeneratorFromConfig(cfg, env);
  if (cfg || isBuiltinProvider(id)) throw notImage(id);
  throw gone(id);
}

/** The text generator of a custom entry; `N2A_PROVIDER=fake` gives `FakeTextGenerator`. */
export function textGeneratorFromConfig(cfg: CustomTextConfig, env: Env = process.env): TextGenerator {
  return env.N2A_PROVIDER === "fake" ? new FakeTextGenerator() : new OpenAICompatibleText(cfg);
}

/** The text generator `id` (a custom `kind: "text"` entry). Missing, or of another kind: `UnknownProviderError`. */
export function getTextGenerator(id: string, env: Env = process.env): TextGenerator {
  const cfg = readCustomProvider(id, env);
  if (cfg?.kind === "text") return textGeneratorFromConfig(cfg, env);
  if (cfg || isBuiltinProvider(id)) throw notText(id);
  throw gone(id);
}

/** The custom TTS providers, in file order (with keys: core use only). */
export function customTtsProviders(env: Env = process.env): CustomTTSConfig[] {
  return readCustomProviders(env, "tts");
}

/** Proves the provider's settings work: its own `testConnection`, else a voice list. */
export async function testProvider(p: TTSProvider, signal?: AbortSignal): Promise<void> {
  if (p.testConnection) await p.testConnection(signal);
  else await p.listVoices("vi");
}
