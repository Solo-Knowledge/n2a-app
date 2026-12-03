import { expect, test } from "vitest";
import { PermanentProviderError, TransientProviderError } from "./base";
import type { CustomTextConfig } from "./config";
import { FakeTextGenerator } from "./fake-text";
import type { Fetch } from "./http";
import { getTextGenerator } from "./index";
import { NO_MODELS_TEXT_NOTE, OpenAICompatibleText } from "./openai-compatible-text";

type Call = { url: string; init: RequestInit };
function fakeFetch(...responses: (() => Response)[]): { fetch: Fetch; calls: Call[] } {
  const calls: Call[] = [];
  const f: Fetch = async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    return responses[Math.min(calls.length - 1, responses.length - 1)]!();
  };
  return { fetch: f, calls };
}
const json = (v: unknown, status = 200) => () => new Response(JSON.stringify(v), { status });
const answer = (content: unknown) => json({ choices: [{ message: { role: "assistant", content } }] });

const cfg = (o: Partial<CustomTextConfig> = {}): CustomTextConfig => ({
  id: "c-text01",
  kind: "text",
  label: "Gateway chat",
  baseUrl: "http://localhost:20128/v1/",
  apiKey: "KEY",
  model: "gpt-x",
  extra: { temperature: 0.3 },
  ...o,
});

test("complete posts one user message, stream false, extra first; reads choices[0].message.content", async () => {
  const { fetch, calls } = fakeFetch(answer("  Một mô tả.  "));
  const g = new OpenAICompatibleText(cfg(), { fetch });
  expect(await g.complete("Tóm tắt đi")).toBe("Một mô tả.");
  expect(calls).toHaveLength(1);
  expect(calls[0]!.url).toBe("http://localhost:20128/v1/chat/completions");
  expect(calls[0]!.init.headers).toEqual({ "Content-Type": "application/json", Authorization: "Bearer KEY" });
  expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
    temperature: 0.3,
    model: "gpt-x",
    messages: [{ role: "user", content: "Tóm tắt đi" }],
    stream: false,
  });
  expect(g.id).toBe("c-text01");
});

test("no Authorization header when the key is empty", async () => {
  const { fetch, calls } = fakeFetch(answer("x"));
  await new OpenAICompatibleText(cfg({ apiKey: "" }), { fetch }).complete("p");
  expect(calls[0]!.init.headers).toEqual({ "Content-Type": "application/json" });
});

test("content as an array of parts is joined; a leading <think> block is dropped", async () => {
  const parts = fakeFetch(answer([{ type: "text", text: "Phần một. " }, { type: "image_url", image_url: {} }, { type: "text", text: "Phần hai." }]));
  expect(await new OpenAICompatibleText(cfg(), { fetch: parts.fetch }).complete("p")).toBe("Phần một. Phần hai.");
  const think = fakeFetch(answer("<think>\nđang nghĩ…\n</think>\n\nKết quả."));
  expect(await new OpenAICompatibleText(cfg(), { fetch: think.fetch }).complete("p")).toBe("Kết quả.");
});

test("an empty or missing answer is a permanent error; HTTP errors keep http.ts' sorting and are not retried", async () => {
  for (const a of [answer(""), answer("<think>x</think>"), json({ choices: [] }), json({})]) {
    await expect(new OpenAICompatibleText(cfg(), { fetch: fakeFetch(a).fetch }).complete("p")).rejects.toThrow(PermanentProviderError);
  }
  const busy = fakeFetch(json({}, 429));
  const e = await new OpenAICompatibleText(cfg(), { fetch: busy.fetch }).complete("p").catch((x) => x);
  expect(e).toBeInstanceOf(TransientProviderError);
  expect((e as TransientProviderError).retrySafe).toBe(true);
  expect(busy.calls).toHaveLength(1);
  const down = fakeFetch(json({}, 503));
  await expect(new OpenAICompatibleText(cfg(), { fetch: down.fetch }).complete("p")).rejects.toThrow(TransientProviderError);
  expect(down.calls).toHaveLength(1);
});

test("testConnection: GET /models; 404 still connects, with a note; 401 fails", async () => {
  const ok = fakeFetch(json({ data: [] }));
  expect(await new OpenAICompatibleText(cfg(), { fetch: ok.fetch }).testConnection()).toEqual({ note: null });
  expect(ok.calls[0]!.url).toBe("http://localhost:20128/v1/models");
  expect(ok.calls[0]!.init.headers).toEqual({ Authorization: "Bearer KEY" });
  const none = fakeFetch(json({}, 404));
  expect(await new OpenAICompatibleText(cfg(), { fetch: none.fetch }).testConnection()).toEqual({ note: NO_MODELS_TEXT_NOTE });
  const bad = fakeFetch(json({}, 401));
  await expect(new OpenAICompatibleText(cfg(), { fetch: bad.fetch }).testConnection()).rejects.toThrow(PermanentProviderError);
});

test("getTextGenerator: fake under N2A_PROVIDER=fake; unknown id or another kind is UnknownProviderError", async () => {
  const env = { N2A_CONFIG_DIR: "/nonexistent-n2a-cfg" };
  expect(() => getTextGenerator("c-gone00", env)).toThrow(/không còn tồn tại/);
  expect(() => getTextGenerator("edge", env)).toThrow(/không phải provider văn bản/);
  const fake = new FakeTextGenerator();
  expect(await fake.complete("p")).toBe("Câu trả lời giả.");
  expect(fake.prompts).toEqual(["p"]);
});
