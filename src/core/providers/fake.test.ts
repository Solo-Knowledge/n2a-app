import { expect, test } from "vitest";
import { cacheKeyPart, synthesisSettings, TransientProviderError } from "./base";
import { providerContract } from "./contract";
import { FakeProvider } from "./fake";

function wavSeconds(data: Uint8Array): number {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const sampleRate = view.getUint32(24, true);
  const dataBytes = view.getUint32(40, true);
  return dataBytes / 2 / sampleRate;
}

providerContract("fake", () => new FakeProvider(), "fake-vi");

test("duration is proportional to text length and rate", async () => {
  const p = new FakeProvider();
  const text = "a".repeat(140);
  const normal = await p.synthesize(text, synthesisSettings("fake-vi", { rate: 1 }));
  const fast = await p.synthesize(text, synthesisSettings("fake-vi", { rate: 2 }));
  expect(normal.format).toBe("wav");
  expect(normal.sampleRate).toBe(16000);
  expect(wavSeconds(normal.data)).toBeCloseTo(10, 2);
  expect(wavSeconds(fast.data)).toBeCloseTo(5, 2);
});

test("failures raise then succeed", async () => {
  const p = new FakeProvider({ failures: { "lỗi": [new TransientProviderError("x")] } });
  await expect(p.synthesize("có lỗi", synthesisSettings("fake-vi"))).rejects.toBeInstanceOf(TransientProviderError);
  const chunk = await p.synthesize("có lỗi", synthesisSettings("fake-vi"));
  expect(chunk.data.length).toBeGreaterThan(0);
  expect(p.calls).toEqual(["có lỗi", "có lỗi"]);
});

test("truncate keeps 10% of the duration", async () => {
  const p = new FakeProvider({ truncate: ["cụt"] });
  const chunk = await p.synthesize("cụt" + "a".repeat(137), synthesisSettings("fake-vi"));
  expect(wavSeconds(chunk.data)).toBeCloseTo(1, 2);
});

test("wav length counts code points, not UTF-16 units", async () => {
  const chunk = await new FakeProvider().synthesize("😀".repeat(14), synthesisSettings("fake-vi"));
  expect(wavSeconds(chunk.data)).toBeCloseTo(1, 2);
});

test("aborted signal rejects with its reason", async () => {
  const c = new AbortController();
  c.abort();
  await expect(new FakeProvider().synthesize("x", synthesisSettings("fake-vi"), c.signal)).rejects.toMatchObject({
    name: "AbortError",
  });
});

test("cacheKeyPart is stable and distinct", () => {
  const a = cacheKeyPart(synthesisSettings("v", { rate: 1 }));
  expect(a).toBe(cacheKeyPart(synthesisSettings("v", { rate: 1 })));
  for (const other of [
    synthesisSettings("w"),
    synthesisSettings("v", { rate: 1.2 }),
    synthesisSettings("v", { volume: 0.9 }),
    synthesisSettings("v", { pitch: 5 }),
  ]) {
    expect(cacheKeyPart(other)).not.toBe(a);
  }
});

test("delayMs slows each call and an abort cuts the wait short", async () => {
  const p = new FakeProvider({ delayMs: 80 });
  const t0 = Date.now();
  await p.synthesize("a", synthesisSettings("fake-vi"));
  expect(Date.now() - t0).toBeGreaterThanOrEqual(70);

  const c = new AbortController();
  setTimeout(() => c.abort(), 10);
  const t1 = Date.now();
  await expect(new FakeProvider({ delayMs: 5000 }).synthesize("a", synthesisSettings("fake-vi"), c.signal)).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(Date.now() - t1).toBeLessThan(1000);
});

test("sentences follow the boundary rule and add up to the wav length", async () => {
  const p = new FakeProvider();
  const text = "Xin chào các bạn. Hôm nay trời đẹp lắm! Đi chơi nhé?";
  const chunk = await p.synthesize(text, synthesisSettings("fake-vi"));
  expect(chunk.sentences!.map((s) => s.text)).toEqual(["Xin chào các bạn.", "Hôm nay trời đẹp lắm!", "Đi chơi nhé?"]);
  const last = chunk.sentences!.at(-1)!;
  expect((last.offsetMs + last.durationMs) / 1000).toBeCloseTo(wavSeconds(chunk.data), 3);
  expect(chunk.sentences![0]!.offsetMs).toBe(0);
});

test("sentences: false returns none; misalign changes the text", async () => {
  const text = "Một câu. Hai câu.";
  expect((await new FakeProvider({ sentences: false }).synthesize(text, synthesisSettings("fake-vi"))).sentences).toBeNull();
  const mis = await new FakeProvider({ misalign: true }).synthesize(text, synthesisSettings("fake-vi"));
  expect(mis.sentences!.map((s) => s.text).join(" ")).not.toBe(text);
});
