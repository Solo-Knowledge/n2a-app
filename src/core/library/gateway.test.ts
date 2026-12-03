// End to end through a fake OpenAI-compatible gateway on 127.0.0.1 (spec 2026-12-03-noi-anh-bia-provider-custom):
// config.json → core/ai's getters → the custom providers → real HTTP → Library.generateCovers / summarizeStory.
// Local only, so not a .network test.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { AiNotConfigured, getImageProvider, getTextProvider, solidPng } from "../ai/index";
import { removeCustomProvider, saveCustomProvider, setAiChoice } from "../providers/config";
import { ProcessingError } from "./errors";
import { chapterText, type Ctx, getTools, makeLibrary, textFile } from "./test-helpers";

type Seen = { method: string; url: string; headers: IncomingMessage["headers"]; body: any; closedEarly: boolean };

let server: Server;
let base: string;
let seen: Seen[];
let PNG: Uint8Array;
let WEBP: Uint8Array;
/** What /chat/completions answers, call after call (the last one repeats). */
let chatPlan: (number | string)[];

const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
const send = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

function handle(req: IncomingMessage, res: ServerResponse, body: any, s: Seen) {
  if (req.method === "GET" && req.url === "/img/1.png") {
    res.writeHead(200, { "Content-Type": "image/png" });
    return res.end(PNG);
  }
  if (req.method === "GET" && req.url === "/v1/models") return send(res, 404, { error: "no models" });
  if (req.method === "POST" && req.url === "/v1/images/generations") {
    // the prompt says how to answer
    switch (body?.prompt) {
      case "url":
        return send(res, 200, { data: [{ url: `${base}/img/1.png` }] });
      case "webp":
        return send(res, 200, { data: [{ b64_json: b64(WEBP) }] });
      case "500":
        return send(res, 500, { error: "boom" });
      case "401":
        return send(res, 401, { error: "bad key" });
      case "hang":
        req.on("close", () => (s.closedEarly = !res.writableEnded));
        return; // never answers
      default:
        return send(res, 200, { created: 1, data: [{ b64_json: b64(PNG) }] });
    }
  }
  if (req.method === "POST" && req.url === "/v1/chat/completions") {
    const n = seen.filter((x) => x.url === "/v1/chat/completions").length;
    const step = chatPlan[Math.min(n - 1, chatPlan.length - 1)]!;
    if (typeof step === "number") return send(res, step, { error: `HTTP ${step}` });
    return send(res, 200, { choices: [{ index: 0, message: { role: "assistant", content: step } }] });
  }
  send(res, 404, { error: "unknown route" });
}

beforeAll(async () => {
  PNG = solidPng(32, 18);
  WEBP = new Uint8Array(
    execFileSync((await getTools()).ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=32x18", "-frames:v", "1", "-c:v", "libwebp", "-f", "webp", "pipe:1"]),
  );
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      const s: Seen = { method: req.method!, url: req.url!, headers: req.headers, body: text ? JSON.parse(text) : null, closedEarly: false };
      seen.push(s);
      handle(req, res, s.body, s);
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

let cfgDir: string;
let env: { N2A_CONFIG_DIR: string };
let c: Ctx | undefined;
beforeEach(async () => {
  seen = [];
  chatPlan = ["Một mô tả từ gateway."];
  cfgDir = await mkdtemp(join(tmpdir(), "n2a-gwcfg-"));
  env = { N2A_CONFIG_DIR: cfgDir };
  // exactly what the CLI and the app pass
  c = await makeLibrary({ aiBackoffMs: 0, imageProvider: () => getImageProvider(env), textProvider: () => getTextProvider(env) });
});
afterEach(async () => {
  await c?.cleanup();
  c = undefined;
  await rm(cfgDir, { recursive: true, force: true });
});

const imageProvider = (o: { apiKey?: string; id?: string } = {}) =>
  saveCustomProvider({ id: o.id ?? "c-img001", kind: "image", label: "Ảnh giả", baseUrl: `${base}/v1`, apiKey: o.apiKey ?? "sk-img", model: "ag/gemini-3.1-flash-image", extra: { size: "auto", output_format: "png" } }, env);
const textProvider = () =>
  saveCustomProvider({ id: "c-text01", kind: "text", label: "Chat giả", baseUrl: `${base}/v1`, apiKey: "sk-chat", model: "gpt-x", extra: { temperature: 0.2 } }, env);
const imageCalls = () => seen.filter((s) => s.url === "/v1/images/generations");
const tmpFiles = async () => (existsSync(c!.lib.coverTmpDir()) ? await readdir(c!.lib.coverTmpDir()) : []);

test("count 2: two requests with n: 1, extra, model, prompt and the key; two PNG covers usable as a thumbnail", async () => {
  await imageProvider();
  const r = await c!.lib.generateCovers({ prompt: "Ảnh bìa “Kiếm Lai”", count: 2 });
  expect(r.files).toHaveLength(2);
  expect(imageCalls()).toHaveLength(2);
  for (const call of imageCalls()) {
    expect(call.body).toEqual({ size: "auto", output_format: "png", model: "ag/gemini-3.1-flash-image", prompt: "Ảnh bìa “Kiếm Lai”", n: 1 });
    expect(call.headers.authorization).toBe("Bearer sk-img");
  }
  const s = await c!.lib.addStory({ name: "Kiếm Lai" });
  await c!.lib.setStory(s.slug, { thumbnail: r.files[0]! });
  expect((await c!.lib.showStory(s.slug)).thumbnailGenerated).toBe(false);
});

test("no key: no Authorization header", async () => {
  await imageProvider({ apiKey: "" });
  await c!.lib.generateCovers({ prompt: "p", count: 1 });
  expect(imageCalls()[0]!.headers.authorization).toBeUndefined();
});

test("a url answer is downloaded (without the key); a WebP answer becomes a PNG cover", async () => {
  await imageProvider();
  const u = await c!.lib.generateCovers({ prompt: "url", count: 1 });
  expect(u.files).toHaveLength(1);
  const dl = seen.find((s) => s.url === "/img/1.png")!;
  expect(dl.headers.authorization).toBeUndefined();
  const w = await c!.lib.generateCovers({ prompt: "webp", count: 1 });
  expect(w.files[0]!.endsWith(".png")).toBe(true);
});

test("HTTP 500: exactly one request, ProcessingError, nothing left in .cover-tmp", async () => {
  await imageProvider();
  await expect(c!.lib.generateCovers({ prompt: "500", count: 3 })).rejects.toBeInstanceOf(ProcessingError);
  expect(imageCalls()).toHaveLength(1);
  expect(await tmpFiles()).toEqual([]);
});

test("HTTP 401: the message says the key is wrong", async () => {
  await imageProvider();
  await expect(c!.lib.generateCovers({ prompt: "401", count: 1 })).rejects.toThrow(/key không hợp lệ/);
});

test("cancel while the gateway works: the request is closed, 'Đã huỷ.', no temp file", async () => {
  await imageProvider();
  const ac = new AbortController();
  const p = c!.lib.generateCovers({ prompt: "hang", count: 2, signal: ac.signal });
  for (let i = 0; i < 100 && imageCalls().length === 0; i++) await new Promise((r) => setTimeout(r, 10));
  ac.abort();
  await expect(p).rejects.toThrow(new ProcessingError("Đã huỷ."));
  for (let i = 0; i < 100 && !imageCalls()[0]!.closedEarly; i++) await new Promise((r) => setTimeout(r, 10));
  expect(imageCalls()).toHaveLength(1);
  expect(imageCalls()[0]!.closedEarly).toBe(true);
  expect(await tmpFiles()).toEqual([]);
});

test("the chosen provider among two is the one called; a removed choice with two left is AiNotConfigured", async () => {
  await imageProvider({ id: "c-img001" });
  await saveCustomProvider({ id: "c-img002", kind: "image", label: "Khác", baseUrl: "http://127.0.0.1:1/v1", apiKey: "", model: "m", extra: {} }, env);
  await expect(c!.lib.generateCovers({ prompt: "p", count: 1 })).rejects.toBeInstanceOf(AiNotConfigured);
  expect(imageCalls()).toHaveLength(0);
  await setAiChoice("coverImage", "c-img001", env);
  expect((await c!.lib.generateCovers({ prompt: "p", count: 1 })).files).toHaveLength(1);
  await removeCustomProvider("c-img001", env);
  await saveCustomProvider({ id: "c-img003", kind: "image", label: "Ba", baseUrl: "http://127.0.0.1:1/v1", apiKey: "", model: "m", extra: {} }, env);
  await expect(c!.lib.generateCovers({ prompt: "p", count: 1 })).rejects.toThrow(/Có nhiều provider tạo ảnh/);
});

async function storyWithChapters() {
  const s = await c!.lib.addStory({ name: "Kiếm Lai" });
  await c!.lib.addChapter(s.slug, { input: await textFile(c!.dir, "c1.txt", chapterText(1)) });
  return s;
}
const chatCalls = () => seen.filter((s) => s.url === "/v1/chat/completions");

test("summary: one user message holding the story name, stream false, extra first; the answer is the description", async () => {
  await textProvider();
  const s = await storyWithChapters();
  const r = await c!.lib.summarizeStory(s.slug);
  expect(r.description).toBe("Một mô tả từ gateway.");
  expect(chatCalls()).toHaveLength(1);
  const body = chatCalls()[0]!.body;
  expect(Object.keys(body)).toEqual(["temperature", "model", "messages", "stream"]);
  expect(body.stream).toBe(false);
  expect(body.messages).toHaveLength(1);
  expect(body.messages[0].role).toBe("user");
  expect(body.messages[0].content).toContain("Kiếm Lai");
  expect(chatCalls()[0]!.headers.authorization).toBe("Bearer sk-chat");
});

test("summary: a 429 is retried (not billed), a 500 is not", async () => {
  await textProvider();
  const s = await storyWithChapters();
  chatPlan = [429, "<think>…</think>Sau khi chờ."];
  expect((await c!.lib.summarizeStory(s.slug)).description).toBe("Sau khi chờ.");
  expect(chatCalls()).toHaveLength(2);
  seen = [];
  chatPlan = [500, "không tới"];
  await expect(c!.lib.summarizeStory(s.slug)).rejects.toBeInstanceOf(ProcessingError);
  expect(chatCalls()).toHaveLength(1);
});

test("an image provider is never used to summarise", async () => {
  await imageProvider();
  const s = await storyWithChapters();
  await expect(c!.lib.summarizeStory(s.slug)).rejects.toBeInstanceOf(AiNotConfigured);
  expect(seen).toEqual([]);
});
