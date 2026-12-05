import { expect, test } from "vitest";
import { PermanentProviderError, TransientProviderError } from "./base";
import type { CustomImageConfig } from "./config";
import { FAKE_PNG, FakeImageGenerator } from "./fake-image";
import type { Fetch } from "./http";
import { detectImageFormat } from "./image-base";
import { OpenAICompatibleImage } from "./openai-compatible-image";

type Call = { url: string; init: RequestInit };
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1]);
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

/** Answers each call with the next response (the last one repeats). */
function fakeFetch(...responses: (() => Response)[]): { fetch: Fetch; calls: Call[] } {
  const calls: Call[] = [];
  const f: Fetch = async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    return responses[Math.min(calls.length - 1, responses.length - 1)]!();
  };
  return { fetch: f, calls };
}
const json = (v: unknown, status = 200) => () => new Response(JSON.stringify(v), { status });
const bytes = (b: Uint8Array, status = 200) => () => new Response(b as BodyInit, { status });

const cfg = (o: Partial<CustomImageConfig> = {}): CustomImageConfig => ({
  id: "c-bbbbbb",
  kind: "image",
  label: "Gemini ảnh",
  baseUrl: "http://localhost:20128/v1/",
  apiKey: "KEY",
  model: "ag/gemini-3.1-flash-image",
  extra: { size: "auto", output_format: "png" },
  ...o,
});

test("generate posts extra + model + prompt + n: 1 and decodes b64_json", async () => {
  const { fetch, calls } = fakeFetch(json({ data: [{ b64_json: b64(FAKE_PNG) }] }));
  const g = new OpenAICompatibleImage(cfg(), { fetch });
  const img = await g.generate("A cute cat");
  expect(calls).toHaveLength(1);
  expect(calls[0]!.url).toBe("http://localhost:20128/v1/images/generations");
  expect(calls[0]!.init.method).toBe("POST");
  expect(calls[0]!.init.headers).toEqual({ "Content-Type": "application/json", Authorization: "Bearer KEY" });
  expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ size: "auto", output_format: "png", model: "ag/gemini-3.1-flash-image", prompt: "A cute cat", n: 1 });
  expect(img).toEqual({ data: FAKE_PNG, format: "png" });
  expect(g.id).toBe("c-bbbbbb");
});

test("a url answer is downloaded in the same call, without the key", async () => {
  const { fetch, calls } = fakeFetch(json({ data: [{ url: "http://cdn.example/x.jpg" }] }), bytes(JPEG));
  const img = await new OpenAICompatibleImage(cfg(), { fetch }).generate("p");
  expect(calls[1]!.url).toBe("http://cdn.example/x.jpg");
  expect(calls[1]!.init.method ?? "GET").toBe("GET");
  expect(calls[1]!.init.headers ?? {}).not.toHaveProperty("Authorization");
  expect(img.format).toBe("jpeg");
});

test("a failed download is retried once; the generation itself never is", async () => {
  const one = fakeFetch(json({ data: [{ url: "http://cdn/x" }] }), bytes(new Uint8Array(), 503), bytes(WEBP));
  expect((await new OpenAICompatibleImage(cfg(), { fetch: one.fetch }).generate("p")).format).toBe("webp");
  expect(one.calls.map((c) => c.url)).toEqual(["http://localhost:20128/v1/images/generations", "http://cdn/x", "http://cdn/x"]);

  const two = fakeFetch(json({}, 503));
  await expect(new OpenAICompatibleImage(cfg(), { fetch: two.fetch }).generate("p")).rejects.toBeInstanceOf(TransientProviderError);
  expect(two.calls).toHaveLength(1);
});

test("the format comes from the bytes", () => {
  expect(detectImageFormat(FAKE_PNG)).toBe("png");
  expect(detectImageFormat(JPEG)).toBe("jpeg");
  expect(detectImageFormat(WEBP)).toBe("webp");
  expect(detectImageFormat(new Uint8Array([1, 2, 3]))).toBeNull();
});

test("bytes that are not an image, or no image at all, are permanent errors", async () => {
  const odd = fakeFetch(json({ data: [{ b64_json: b64(new Uint8Array([1, 2, 3, 4])) }] }));
  await expect(new OpenAICompatibleImage(cfg(), { fetch: odd.fetch }).generate("p")).rejects.toThrow(
    "Gateway trả về định dạng ảnh không hỗ trợ (chỉ nhận png/jpeg/webp)",
  );
  for (const body of [{ data: [] }, {}, { data: [{}] }]) {
    const none = fakeFetch(json(body));
    const err = await new OpenAICompatibleImage(cfg(), { fetch: none.fetch }).generate("p").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PermanentProviderError);
    expect((err as Error).message).toBe("Gateway không trả về ảnh.");
  }
});

test("an image download over 20 MB is refused", async () => {
  const big = new Uint8Array(20 * 1024 * 1024 + 1);
  big.set(FAKE_PNG);
  const { fetch } = fakeFetch(json({ data: [{ url: "http://cdn/x" }] }), bytes(big));
  await expect(new OpenAICompatibleImage(cfg(), { fetch }).generate("p")).rejects.toThrow(/20 MB/);
});

test("a request that hangs past the timeout is a transient error", async () => {
  const hang: Fetch = (_url, init) =>
    new Promise((_res, rej) => init?.signal?.addEventListener("abort", () => rej(init.signal!.reason), { once: true }));
  const err = await new OpenAICompatibleImage(cfg(), { fetch: hang, timeoutMs: 20 }).generate("p").catch((e: unknown) => e);
  expect(err).toBeInstanceOf(TransientProviderError);
});

test("aborting by the caller rejects with the abort, not a provider error", async () => {
  const hang: Fetch = (_url, init) =>
    new Promise((_res, rej) => init?.signal?.addEventListener("abort", () => rej(init.signal!.reason), { once: true }));
  const c = new AbortController();
  const p = new OpenAICompatibleImage(cfg(), { fetch: hang }).generate("p", c.signal);
  c.abort();
  await expect(p).rejects.toMatchObject({ name: "AbortError" });
});

test("testConnection: GET /models with the key; 404/405 still connect, with a note; 401 fails", async () => {
  const ok = fakeFetch(json({ data: [] }));
  expect(await new OpenAICompatibleImage(cfg(), { fetch: ok.fetch }).testConnection()).toEqual({ note: null });
  expect(ok.calls[0]!.url).toBe("http://localhost:20128/v1/models");
  expect(ok.calls[0]!.init.headers).toEqual({ Authorization: "Bearer KEY" });
  for (const s of [404, 405]) {
    const r = await new OpenAICompatibleImage(cfg(), { fetch: fakeFetch(json({}, s)).fetch }).testConnection();
    expect(r.note).toBe("Gateway không có /models nên chưa kiểm tra được key và model. Hãy bấm Tạo ảnh thử.");
  }
  await expect(new OpenAICompatibleImage(cfg(), { fetch: fakeFetch(json({}, 401)).fetch }).testConnection()).rejects.toBeInstanceOf(
    PermanentProviderError,
  );
});

test("no Authorization header when the key is empty", async () => {
  const { fetch, calls } = fakeFetch(json({ data: [{ b64_json: b64(FAKE_PNG) }] }));
  await new OpenAICompatibleImage(cfg({ apiKey: "" }), { fetch }).generate("p");
  expect(calls[0]!.init.headers).toEqual({ "Content-Type": "application/json" });
});

test("FakeImageGenerator returns its fixed PNG", async () => {
  const g = new FakeImageGenerator();
  expect(await g.generate("x")).toEqual({ data: FAKE_PNG, format: "png" });
  expect(await g.testConnection()).toEqual({ note: null });
});

test("an image url that declares 150 MB is refused with the 20 MB limit and is not downloaded", async () => {
  let pulled = 0;
  const body = () =>
    new Response(
      new ReadableStream<Uint8Array>({
        pull(c) {
          pulled++;
          c.enqueue(new Uint8Array(1024));
        },
      }, { highWaterMark: 0 }),
      { status: 200, headers: { "content-length": String(150 * 1024 * 1024) } },
    );
  const { fetch } = fakeFetch(json({ data: [{ url: "http://cdn/x" }] }), body);
  await expect(new OpenAICompatibleImage(cfg(), { fetch }).generate("p")).rejects.toThrow(/20 MB/);
  expect(pulled).toBe(0);
});

test("a b64_json answer larger than a 20 MB image in base64 is refused", async () => {
  const huge = "A".repeat(Math.ceil((20 * 1024 * 1024 * 4) / 3) + 2048);
  const { fetch } = fakeFetch(json({ data: [{ b64_json: huge }] }));
  await expect(new OpenAICompatibleImage(cfg(), { fetch }).generate("p")).rejects.toThrow(/phản hồi lớn hơn/);
});
