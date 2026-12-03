import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { resolveFfmpeg } from "../media/ffmpeg";
import { convert } from "../pipeline";
import { PermanentProviderError, synthesisSettings, TransientProviderError } from "./base";
import {
  EdgeProtocolError,
  type EdgeEvent,
  type EdgeParams,
  EdgeProvider,
  type EdgeTransport,
  toEdgePitch,
  toEdgeRate,
  toEdgeVolume,
} from "./edge";
import { silentWav } from "./fake";
import { getProvider } from "./index";

const S = synthesisSettings("vi-VN-HoaiMyNeural");
const bytes = (s: string) => new TextEncoder().encode(s);

function stub(events: EdgeEvent[] = [], error?: unknown) {
  const seen: { text?: string; params?: EdgeParams; signals: AbortSignal[]; calls: number } = { signals: [], calls: 0 };
  const transport: EdgeTransport = {
    async *stream(text, params, signal) {
      seen.calls++;
      seen.text = text;
      seen.params = params;
      seen.signals.push(signal);
      yield* events;
      if (error !== undefined) throw error;
    },
    listVoices: async () => [],
  };
  return { transport, seen };
}

function hanging(): EdgeTransport & { signals: AbortSignal[] } {
  const signals: AbortSignal[] = [];
  return {
    signals,
    // Never yields and ignores its signal: the provider's deadline must still fire.
    stream: (_t, _p, signal) => {
      signals.push(signal);
      return { [Symbol.asyncIterator]: () => ({ next: () => new Promise<IteratorResult<EdgeEvent>>(() => {}) }) };
    },
    listVoices: async () => [],
  };
}

test("rate, volume and pitch mapping", () => {
  expect(toEdgeRate(1)).toBe("+0%");
  expect(toEdgeRate(1.2)).toBe("+20%");
  expect(toEdgeRate(0.75)).toBe("-25%");
  expect(toEdgeRate(1.125)).toBe("+12%");
  expect(toEdgeVolume(1)).toBe("+0%");
  expect(toEdgePitch(0)).toBe("+0Hz");
});

const edgeTtsError = (code: string) => Object.assign(new Error("x"), { name: "EdgeTTSError", code });

test.each([
  ["plain Error", new Error("x"), TransientProviderError],
  ["ECONNRESET", Object.assign(new Error("x"), { code: "ECONNRESET" }), TransientProviderError],
  ["TimeoutError", new DOMException("t", "TimeoutError"), TransientProviderError],
  ["library TIMEOUT", edgeTtsError("TIMEOUT"), TransientProviderError],
  ["library NO_AUDIO", edgeTtsError("NO_AUDIO"), TransientProviderError],
  ["library HANDSHAKE", edgeTtsError("HANDSHAKE"), TransientProviderError],
  ["library REFUSED", edgeTtsError("REFUSED"), PermanentProviderError],
  ["library INVALID_OPTION", edgeTtsError("INVALID_OPTION"), PermanentProviderError],
  ["EdgeProtocolError", new EdgeProtocolError("x"), PermanentProviderError],
  ["RangeError", new RangeError("x"), PermanentProviderError],
])("error mapping: %s", async (_label, error, expected) => {
  const { transport } = stub([], error);
  await expect(new EdgeProvider({ transport }).synthesize("Xin chào.", S)).rejects.toBeInstanceOf(expected);
});

test("returns the sentence boundaries as sentences", async () => {
  const { transport } = stub([
    { type: "audio", data: bytes("ab") },
    { type: "sentence", offsetMs: 50, durationMs: 1800, text: "Xin chào." },
    { type: "sentence", offsetMs: 1900, durationMs: 700, text: "Tạm biệt." },
  ]);
  const chunk = await new EdgeProvider({ transport }).synthesize("Xin chào. Tạm biệt.", S);
  expect(chunk.sentences).toEqual([
    { text: "Xin chào.", offsetMs: 50, durationMs: 1800 },
    { text: "Tạm biệt.", offsetMs: 1900, durationMs: 700 },
  ]);
});

test("no sentence events gives sentences: null", async () => {
  const { transport } = stub([{ type: "audio", data: bytes("ab") }]);
  expect((await new EdgeProvider({ transport }).synthesize("Xin chào.", S)).sentences).toBeNull();
});

test("collects audio events only", async () => {
  const { transport, seen } = stub([
    { type: "sentence", offsetMs: 50, durationMs: 1800, text: "Xin chào." },
    { type: "audio", data: bytes("ab") },
    { type: "audio", data: bytes("cd") },
  ]);
  const chunk = await new EdgeProvider({ transport }).synthesize("Xin chào.", synthesisSettings("vi-VN-NamMinhNeural", { rate: 1.2 }));
  expect(new TextDecoder().decode(chunk.data)).toBe("abcd");
  expect(chunk.format).toBe("mp3");
  expect(seen.params).toEqual({ voice: "vi-VN-NamMinhNeural", rate: "+20%", volume: "+0%", pitch: "+0Hz" });
});

test("no audio is transient", async () => {
  const { transport } = stub([{ type: "sentence", offsetMs: 0, durationMs: 1, text: "x" }]);
  await expect(new EdgeProvider({ transport }).synthesize("Xin chào.", S)).rejects.toThrow(TransientProviderError);
});

test("a malformed voice is permanent and never reaches the service", async () => {
  const { transport, seen } = stub();
  await expect(new EdgeProvider({ transport }).synthesize("Xin chào.", synthesisSettings("not a voice!"))).rejects.toThrow(
    PermanentProviderError,
  );
  expect(seen.calls).toBe(0);
});

test("registered as 'edge'", () => {
  expect(getProvider("edge").name).toBe("edge");
  expect(new EdgeProvider().maxChunkChars).toBe(1000);
  expect(() => getProvider("nope", { N2A_CONFIG_DIR: "/nonexistent-n2a" })).toThrow(/không còn tồn tại/);
});

test("the deadline turns a silent connection into a transient error and aborts it", async () => {
  const t = hanging();
  const started = Date.now();
  await expect(new EdgeProvider({ transport: t, timeoutMs: 50 }).synthesize("Xin chào.", S)).rejects.toThrow(
    TransientProviderError,
  );
  expect(Date.now() - started).toBeLessThan(1000);
  expect(t.signals[0]!.aborted).toBe(true);
});

test("a user abort is an AbortError, not a transient error", async () => {
  const c = new AbortController();
  const p = new EdgeProvider({ transport: hanging(), timeoutMs: 10_000 }).synthesize("Xin chào.", S, c.signal);
  setTimeout(() => c.abort(), 10);
  await expect(p).rejects.toMatchObject({ name: "AbortError" });
});

test("listVoices maps and filters by language", async () => {
  const transport: EdgeTransport = {
    stream: stub().transport.stream,
    listVoices: async () => [
      { ShortName: "vi-VN-HoaiMyNeural", FriendlyName: "HoaiMy", Locale: "vi-VN", Gender: "Female" },
      { ShortName: "en-US-AriaNeural", Locale: "en-US" },
    ],
  };
  expect(await new EdgeProvider({ transport }).listVoices("vi")).toEqual([
    { id: "vi-VN-HoaiMyNeural", name: "HoaiMy", language: "vi-VN", gender: "Female" },
  ]);
  expect((await new EdgeProvider({ transport }).listVoices())[1]).toEqual({
    id: "en-US-AriaNeural",
    name: "en-US-AriaNeural",
    language: "en-US",
    gender: null,
  });
});

test("listVoices failure is transient", async () => {
  const transport: EdgeTransport = { stream: stub().transport.stream, listVoices: async () => Promise.reject(new Error("offline")) };
  await expect(new EdgeProvider({ transport }).listVoices("vi")).rejects.toThrow(TransientProviderError);
});

test("a timed-out call is retried by the pipeline", async () => {
  const dir = mkdtempSync(join(tmpdir(), "n2a-edge-"));
  try {
    writeFileSync(join(dir, "in.txt"), "Xin chào.", "utf8");
    const wav = silentWav(16000, 16000);
    const hang = hanging();
    let calls = 0;
    const transport: EdgeTransport = {
      stream(text, params, signal) {
        calls++;
        if (calls === 1) return hang.stream(text, params, signal);
        return (async function* () {
          yield { type: "audio", data: wav } as EdgeEvent;
        })();
      },
      listVoices: async () => [],
    };
    const sleeps: number[] = [];
    await convert("in.txt", "out.mp3", new EdgeProvider({ transport, timeoutMs: 50 }), S, {
      tools: await resolveFfmpeg(),
      cwd: dir,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    expect(sleeps).toEqual([1000]);
    expect(calls).toBe(2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
