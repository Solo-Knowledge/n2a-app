// The bridge between core/ai's contract and the custom providers (spec 2026-12-03-noi-anh-bia-provider-custom).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { PermanentProviderError, TransientProviderError } from "../providers/base";
import { saveCustomProvider, setAiChoice } from "../providers/config";
import { FAKE_PNG } from "../providers/fake-image";
import type { GeneratedImage, ImageGenerator } from "../providers/image-base";
import { OpenAICompatibleImage } from "../providers/openai-compatible-image";
import { OpenAICompatibleText } from "../providers/openai-compatible-text";
import type { TextGenerator } from "../providers/text-base";
import { GatewayImageProvider, GatewayTextProvider } from "./gateway";
import { AiNotConfigured, FakeImageProvider, FakeTextProvider, getImageProvider, getTextProvider, IMAGE_NOT_CONFIGURED, TEXT_NOT_CONFIGURED } from "./index";

/** An image generator whose i-th call (0-based) does `plan[i]`. */
function scripted(plan: ("ok" | Error)[], o: { onCall?: (i: number) => void } = {}): ImageGenerator & { calls: string[] } {
  const calls: string[] = [];
  return {
    id: "c-test00",
    calls,
    async generate(prompt: string, signal?: AbortSignal): Promise<GeneratedImage> {
      signal?.throwIfAborted();
      const i = calls.length;
      calls.push(prompt);
      o.onCall?.(i);
      const step = plan[Math.min(i, plan.length - 1)]!;
      if (step instanceof Error) throw step;
      return { data: Uint8Array.from([...FAKE_PNG, i]), format: "png" };
    },
    testConnection: async () => ({ note: null }),
  };
}

test("count images = count calls, one after another, each with the same prompt", async () => {
  const gen = scripted(["ok"]);
  const out = await new GatewayImageProvider(gen).generate("p", { count: 3 });
  expect(gen.calls).toEqual(["p", "p", "p"]);
  expect(out).toHaveLength(3);
  expect(out.map((b) => b.at(-1))).toEqual([0, 1, 2]);
});

test("a failure after the first image keeps what came back and makes no more calls", async () => {
  const gen = scripted(["ok", new TransientProviderError("503"), "ok"]);
  const out = await new GatewayImageProvider(gen).generate("p", { count: 3 });
  expect(out).toHaveLength(1);
  expect(gen.calls).toHaveLength(2);
});

test("a later failure calls onPartial once with its message and still returns image 1", async () => {
  const gen = scripted(["ok", new TransientProviderError("503 quá tải"), "ok"]);
  const reasons: string[] = [];
  const out = await new GatewayImageProvider(gen).generate("p", { count: 3, onPartial: (r) => reasons.push(r) });
  expect(out).toHaveLength(1);
  expect(reasons).toHaveLength(1);
  expect(reasons[0]).toContain("503 quá tải");
  const failFirst = scripted([new TransientProviderError("503")]);
  await expect(new GatewayImageProvider(failFirst).generate("p", { count: 2, onPartial: (r) => reasons.push(r) })).rejects.toThrow("503");
  expect(reasons).toHaveLength(1); // a failed first call is thrown, not a partial result
});

test("a failure on the first call is thrown as is, and never retried", async () => {
  const gen = scripted([new TransientProviderError("503", { retrySafe: true })]);
  await expect(new GatewayImageProvider(gen).generate("p", { count: 2 })).rejects.toThrow("503");
  expect(gen.calls).toHaveLength(1);
});

test("a cancel after the first image stops the next calls", async () => {
  const ac = new AbortController();
  const gen = scripted(["ok"], { onCall: (i) => i === 0 && ac.abort() });
  await expect(new GatewayImageProvider(gen).generate("p", { count: 3, signal: ac.signal })).rejects.toThrow();
  expect(gen.calls).toHaveLength(1);
});

test("GatewayTextProvider passes the prompt and the signal through", async () => {
  const seen: { prompt: string; signal?: AbortSignal }[] = [];
  const gen: TextGenerator = { id: "c-t", complete: async (prompt, signal) => (seen.push({ prompt, signal }), "ok"), testConnection: async () => ({ note: null }) };
  const ac = new AbortController();
  expect(await new GatewayTextProvider(gen).complete("hỏi", { signal: ac.signal })).toBe("ok");
  expect(seen).toEqual([{ prompt: "hỏi", signal: ac.signal }]);
});

// ---- choosing the provider from config.json ----

const cfgEnv = () => ({ N2A_CONFIG_DIR: mkdtempSync(join(tmpdir(), "n2a-gw-")) });
const image = (id: string) => ({ id, kind: "image" as const, label: id, baseUrl: "http://127.0.0.1:1/v1", apiKey: "", model: "m", extra: {} });
const text = (id: string) => ({ id, kind: "text" as const, label: id, baseUrl: "http://127.0.0.1:1/v1", apiKey: "", model: "m", extra: {} });

test("N2A_PROVIDER=fake gives the fakes without reading config.json", () => {
  expect(getImageProvider({ N2A_PROVIDER: "fake", N2A_CONFIG_DIR: "/nonexistent" })).toBeInstanceOf(FakeImageProvider);
  expect(getTextProvider({ N2A_PROVIDER: "fake", N2A_CONFIG_DIR: "/nonexistent" })).toBeInstanceOf(FakeTextProvider);
});

test("nothing configured: AiNotConfigured with the 'not configured' messages", () => {
  const env = cfgEnv();
  expect(() => getImageProvider(env)).toThrow(AiNotConfigured);
  expect(() => getImageProvider(env)).toThrow(IMAGE_NOT_CONFIGURED);
  expect(() => getTextProvider(env)).toThrow(TEXT_NOT_CONFIGURED);
});

test("one provider of the kind is used; two without a choice ask the user to choose; the choice wins", async () => {
  const env = cfgEnv();
  await saveCustomProvider(image("c-img001"), env);
  await saveCustomProvider(text("c-text01"), env);
  const one = getImageProvider(env);
  expect(one).toBeInstanceOf(GatewayImageProvider);
  expect((one as GatewayImageProvider).generator).toBeInstanceOf(OpenAICompatibleImage);
  expect((one as GatewayImageProvider).generator.id).toBe("c-img001");
  expect(((getTextProvider(env) as GatewayTextProvider).generator as OpenAICompatibleText).id).toBe("c-text01");
  await saveCustomProvider(image("c-img002"), env);
  expect(() => getImageProvider(env)).toThrow(AiNotConfigured);
  expect(() => getImageProvider(env)).toThrow(/Có nhiều provider tạo ảnh/);
  await setAiChoice("coverImage", "c-img002", env);
  expect((getImageProvider(env) as GatewayImageProvider).generator.id).toBe("c-img002");
});

test("an image provider never stands in for text, nor a text one for images", async () => {
  const env = cfgEnv();
  await saveCustomProvider(image("c-img001"), env);
  expect(() => getTextProvider(env)).toThrow(TEXT_NOT_CONFIGURED);
  const env2 = cfgEnv();
  await saveCustomProvider(text("c-text01"), env2);
  expect(() => getImageProvider(env2)).toThrow(IMAGE_NOT_CONFIGURED);
});

test("errors keep their class through the wrapper (aiCall turns ProviderError into ProcessingError)", async () => {
  const gen = scripted([new PermanentProviderError("key sai")]);
  await expect(new GatewayImageProvider(gen).generate("p", { count: 1 })).rejects.toBeInstanceOf(PermanentProviderError);
});
