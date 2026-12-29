import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { expect, test } from "vitest";
import { findSilences, shapePauses, type PauseLevel, type PauseMark, type Pauses, type VoiceSegment } from "./pauses";

const PER = 24;
const tone = (ms: number, amp = 8000): Int16Array =>
  Int16Array.from({ length: ms * PER }, (_, i) => Math.round(amp * Math.sin((2 * Math.PI * 440 * i) / 24000)));
const hush = (ms: number): Int16Array => new Int16Array(ms * PER);
const join = (...parts: Int16Array[]): Int16Array => {
  const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};
const P: Pauses = { sentence: 450, paragraph: 650, scene: 1200 };
const seg = (pcm: Int16Array, o: Partial<VoiceSegment> = {}): VoiceSegment => ({ pcm, marks: [], after: "paragraph", pauseMs: 600, ...o });
async function* gen(segs: VoiceSegment[]): AsyncIterable<VoiceSegment> {
  for (const s of segs) yield s;
}
async function shape(segs: VoiceSegment[], pauses: Pauses) {
  const chunks: Int16Array[] = [];
  const r = await shapePauses(gen(segs), pauses, async (a) => {
    chunks.push(a.slice());
  });
  return { ...r, pcm: join(...chunks) };
}
const silencesMs = (pcm: Int16Array): number[] => findSilences(pcm).map((s) => (s.to - s.from) / PER);

test("inside a segment: sentence and paragraph pauses are cut to their level, commas stay", async () => {
  const pcm = join(tone(1000), hush(300), tone(1000), hush(900), tone(1000), hush(900), tone(1000));
  const marks: PauseMark[] = [{ fromMs: 2300, toMs: 3200, level: "sentence" }, { fromMs: 4200, toMs: 5100, level: "paragraph" }];
  const r = await shape([seg(pcm, { marks, pauseMs: 0 })], P);
  expect(silencesMs(r.pcm)).toEqual([300, 450, 650]);
  expect(r.layout[0]!.at(1300)).toBe(1300);
  expect(r.layout[0]!.at(3200)).toBeCloseTo(2750, 0);
  expect(r.layout[0]!.at(5100)).toBeCloseTo(4400, 0);
  expect(r.layout[0]!.audioMs).toBeCloseTo(5400, 0);
});
test.each<[PauseLevel | null, number, number]>([
  ["paragraph", 600, 650], ["scene", 1500, 1200], ["scene", 3600, 1200], ["sentence", 0, 450], [null, 0, 980],
])("a join (%s, app pause %i) counts tail, app pause and next head as one: %i ms", async (after, pauseMs, want) => {
  const r = await shape([seg(join(tone(1000), hush(840)), { after, pauseMs }), seg(join(hush(140), tone(1000)), { pauseMs: 0 })], P);
  expect(silencesMs(r.pcm)).toEqual([want]);
  expect(r.layout[1]!.startMs + r.layout[1]!.at(140)).toBeCloseTo(1000 + want, 0);
});
test("never longer than today", async () => {
  const r = await shape([seg(join(tone(1000), hush(100)), { pauseMs: 200 }), seg(tone(1000), { pauseMs: 0 })], P);
  expect(silencesMs(r.pcm)).toEqual([300]);
});
test("marks null: 900 becomes 450, 300 stays", async () => {
  const r = await shape([seg(join(tone(500), hush(900), tone(500), hush(300), tone(500)), { marks: null, pauseMs: 0 })], P);
  expect(silencesMs(r.pcm)).toEqual([450, 300]);
});
test("first head is kept, last tail plus app pause is cut to its level", async () => {
  const r = await shape([seg(join(hush(800), tone(500), hush(900)), { pauseMs: 500, after: "sentence" })], P);
  expect(silencesMs(r.pcm)).toEqual([800, 450]);
});
test("an all-zero segment keeps samples, audioMs and pauseMs, alone and between others", async () => {
  const z = hush(2000);
  const alone = await shape([seg(z, { pauseMs: 700 })], P);
  expect(alone.pcm.length).toBe(2700 * PER);
  expect(alone.layout[0]!.audioMs).toBe(2000);
  const mid = await shape([seg(tone(500)), seg(z, { pauseMs: 700 }), seg(tone(500), { pauseMs: 0 })], P);
  expect(mid.layout[1]!.audioMs).toBe(2000);
  expect(mid.pcm.length).toBe((500 + 600 + 2000 + 700 + 500) * PER);
});
test("steady background under speech: output equals input, the app pause still shortens", async () => {
  const bg = (ms: number): Int16Array => tone(ms, 400);
  const a = join(tone(1000), bg(900));
  const r = await shape([seg(a, { pauseMs: 1500, after: "scene", marks: null }), seg(bg(100), { pauseMs: 0 })], P);
  expect(Array.from(r.pcm.subarray(0, a.length))).toEqual(Array.from(a));
  expect(silencesMs(r.pcm)).toEqual([1200]);
});
test("a fade-out before silence keeps its samples", async () => {
  const fade = Int16Array.from({ length: 300 * PER }, (_, i) => Math.round(8000 * (1 - i / (300 * PER)) * Math.sin(i / 5)));
  const pcm = join(tone(500), fade, hush(900), tone(500));
  const first = findSilences(pcm)[0]!.from;
  const r = await shape([seg(pcm, { marks: null, pauseMs: 0 })], P);
  expect(Array.from(r.pcm.subarray(0, first))).toEqual(Array.from(pcm.subarray(0, first)));
});
test("outside 5 ms of a junction samples are original and there is no new jump", async () => {
  const pcm = join(tone(1000), hush(900), tone(1000));
  const r = await shape([seg(pcm, { marks: null, pauseMs: 0 })], P);
  const target = 450 * PER, head = Math.round(target * 0.6);
  const cutLen = 450 * PER;
  const from = 1000 * PER;
  for (let i = 0; i < r.pcm.length; i++) {
    const near = (i >= from + head - 120 && i < from + head + 120);
    if (near) continue;
    const old = i < from + head ? i : i + cutLen;
    expect(r.pcm[i]).toBe(pcm[old]);
  }
  const jump = (a: Int16Array): number => Math.max(...Array.from(a.subarray(1), (v, i) => Math.abs(v - a[i]!)));
  expect(jump(r.pcm)).toBeLessThanOrEqual(jump(pcm));
});
test("at never decreases on a 10 ms grid; a position in the cut maps to the cut", async () => {
  const pcm = join(tone(1000), hush(900), tone(1000));
  const r = await shape([seg(pcm, { marks: null, pauseMs: 0 })], P);
  let last = -1;
  for (let ms = 0; ms <= 2900; ms += 10) {
    const v = r.layout[0]!.at(ms);
    expect(v).toBeGreaterThanOrEqual(last);
    last = v;
  }
  expect(r.layout[0]!.at(1400)).toBeCloseTo(1270, 0);
  expect(r.layout[0]!.at(1600)).toBeCloseTo(1270, 0);
});
test("no segments: empty layout", async () => {
  const r = await shape([], P);
  expect(r.layout).toEqual([]);
  expect(r.totalMs).toBe(0);
});
test("the layout does not keep the segments alive", async () => {
  const before = process.memoryUsage().arrayBuffers;
  const r = await shapePauses(
    (async function* () {
      for (let i = 0; i < 150; i++) yield seg(join(tone(5000), hush(900)), { pauseMs: 0 });
    })(),
    P,
    async () => {},
  );
  setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc") as () => void;
  gc();
  const grown = process.memoryUsage().arrayBuffers - before;
  expect(r.layout).toHaveLength(150);
  // 150 segments are about 70 MB; two at a time are under 1 MB
  expect(grown).toBeLessThan(20 * 1024 * 1024);
});
