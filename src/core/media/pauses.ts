// Finds silences in 24 kHz mono PCM and shortens the long ones, without touching speech.
// Pure: no I/O, no imports from other app folders.

export type PauseLevel = "sentence" | "paragraph" | "scene";
export type Pauses = Record<PauseLevel, number>; // ms
/** Between two sentences: the first ends at `fromMs`, the next starts at `toMs` (from the start of the segment). */
export type PauseMark = { fromMs: number; toMs: number; level: PauseLevel };
export type VoiceSegment = {
  pcm: Int16Array; // 24 kHz mono
  marks: PauseMark[] | null; // null = the provider gave no usable sentence times
  after: PauseLevel | null; // what the join after this segment is; null = cut inside a sentence
  pauseMs: number; // silence the app adds after it today
};
export type ShapedSegment = {
  startMs: number; // where the segment starts in the result
  audioMs: number; // its length in the result, without the app's pause
  at(ms: number): number; // old position in the segment -> new one, both from the segment's start
};

const RATE = 24000;
const PER_MS = RATE / 1000; // samples per millisecond
const CELL = 10 * PER_MS; // 10 ms cells
const MIN_SILENCE = 120 * PER_MS;
const FADE = 5 * PER_MS;
const MARK_SLACK_MS = 350;
const HEAD_SHARE = 0.6;
// RMS below -45 dBFS: mean square below (32768 * 10^(-45/20))^2
const QUIET_MEAN_SQUARE = (32768 * Math.pow(10, -45 / 20)) ** 2;

type Analysis = { silences: { from: number; to: number }[]; voice: boolean };

function analyze(pcm: Int16Array): Analysis {
  const silences: { from: number; to: number }[] = [];
  let voice = false;
  let runFrom = -1;
  const close = (to: number): void => {
    if (runFrom >= 0 && to - runFrom >= MIN_SILENCE) silences.push({ from: runFrom, to });
    runFrom = -1;
  };
  for (let start = 0; start < pcm.length; start += CELL) {
    const end = Math.min(start + CELL, pcm.length);
    let sum = 0;
    for (let i = start; i < end; i++) sum += pcm[i]! * pcm[i]!;
    if (sum / (end - start) < QUIET_MEAN_SQUARE) {
      if (runFrom < 0) runFrom = start;
    } else {
      voice = true;
      close(start);
    }
  }
  close(pcm.length);
  return { silences, voice };
}

/** Samples [from, to) of every silence of at least 120 ms. */
export function findSilences(pcm: Int16Array): { from: number; to: number }[] {
  return analyze(pcm).silences;
}

function fadeOut(a: Int16Array, end: number, n: number): void {
  n = Math.min(n, end);
  for (let i = 0; i < n; i++) a[end - n + i] = Math.round(a[end - n + i]! * ((n - 1 - i) / n));
}
function fadeIn(a: Int16Array, start: number, n: number): void {
  n = Math.min(n, a.length - start);
  for (let i = 0; i < n; i++) a[start + i] = Math.round(a[start + i]! * (i / n));
}

type Cut = { start: number; len: number }; // old coordinates, from the segment's start

type Prepared = {
  seg: VoiceSegment;
  voice: boolean;
  headLen: number; // silence at the start that belongs to the join before it
  tailStart: number; // start of the silence at the end that belongs to the join after it
  body: Int16Array; // [headLen, tailStart) with inner pauses shortened
  cuts: Cut[];
  remStart: number; // old samples dropped at the start (inside the head)
  startSamples: number;
};

function targetFor(s: { from: number; to: number }, marks: PauseMark[] | null, pauses: Pauses): number | null {
  if (marks === null) return pauses.sentence;
  const fs = s.from / PER_MS;
  const ts = s.to / PER_MS;
  let best: number | null = null;
  for (const m of marks) {
    const lo = m.fromMs - MARK_SLACK_MS;
    const hi = m.toMs + MARK_SLACK_MS;
    if ((fs >= lo && fs <= hi) || (ts >= lo && ts <= hi)) {
      const v = pauses[m.level];
      if (best === null || v > best) best = v;
    }
  }
  return best;
}

function prepare(seg: VoiceSegment, first: boolean, pauses: Pauses): Prepared {
  const { silences, voice } = analyze(seg.pcm);
  const len = seg.pcm.length;
  let headLen = 0;
  let tailStart = len;
  const inner = voice ? silences : [];
  if (voice) {
    if (!first && silences.length > 0 && silences[0]!.from === 0) headLen = silences[0]!.to;
    const last = silences[silences.length - 1];
    if (last && last.to === len && last.from > 0) tailStart = last.from;
  }
  const cuts: Cut[] = [];
  const keepers: [number, number][] = []; // old ranges copied to the output
  const fadeAt: { outEnd: number; kind: "out" | "in" }[] = [];
  let pos = headLen;
  let outLen = 0;
  for (const s of inner.filter((x) => x.from > 0 && x.to < len)) {
    const t = targetFor(s, seg.marks, pauses);
    if (t === null) continue;
    const target = Math.round(t * PER_MS);
    if (s.to - s.from <= target) continue;
    const keepHead = Math.round(target * HEAD_SHARE);
    const cutStart = s.from + keepHead;
    const cutEnd = s.to - (target - keepHead);
    keepers.push([pos, cutStart]);
    outLen += cutStart - pos;
    fadeAt.push({ outEnd: outLen, kind: "out" });
    fadeAt.push({ outEnd: outLen, kind: "in" });
    cuts.push({ start: cutStart, len: cutEnd - cutStart });
    pos = cutEnd;
  }
  keepers.push([pos, tailStart]);
  const body = new Int16Array(outLen + (tailStart - pos));
  let o = 0;
  for (const [a, b] of keepers) {
    body.set(seg.pcm.subarray(a, b), o);
    o += b - a;
  }
  for (const f of fadeAt) f.kind === "out" ? fadeOut(body, f.outEnd, FADE) : fadeIn(body, f.outEnd, FADE);
  return { seg, voice, headLen, tailStart, body, cuts, remStart: 0, startSamples: 0 };
}

/** Writes the segments one after the other with their pauses shortened. Holds at most two segments in memory. */
export async function shapePauses(
  segments: AsyncIterable<VoiceSegment>,
  pauses: Pauses,
  write: (pcm: Int16Array) => Promise<void>,
): Promise<{ layout: ShapedSegment[]; totalMs: number }> {
  const layout: ShapedSegment[] = [];
  let written = 0;
  const out = async (a: Int16Array): Promise<void> => {
    if (a.length === 0) return;
    written += a.length;
    await write(a);
  };

  // Writes the body of `prev` and the join after it; `cur` is the next segment (null at the end).
  const join = async (prev: Prepared, cur: Prepared | null): Promise<void> => {
    await out(prev.body);
    const tailLen = prev.seg.pcm.length - prev.tailStart;
    const pauseLen = Math.round(prev.seg.pauseMs * PER_MS);
    const headLen = cur ? cur.headLen : 0;
    const total = tailLen + pauseLen + headLen;
    const level = prev.seg.after;
    const shape = level !== null && prev.voice && (cur === null || cur.voice);
    const target = level === null ? 0 : Math.round(pauses[level] * PER_MS);
    let keptHead = total;
    let remainingHead = headLen;
    if (shape && total > target) {
      const combined = new Int16Array(total);
      combined.set(prev.seg.pcm.subarray(prev.tailStart), 0);
      if (cur) combined.set(cur.seg.pcm.subarray(0, headLen), tailLen + pauseLen);
      keptHead = Math.round(target * HEAD_SHARE);
      const keptTail = target - keptHead;
      const joined = new Int16Array(target);
      joined.set(combined.subarray(0, keptHead), 0);
      joined.set(combined.subarray(total - keptTail), keptHead);
      fadeOut(joined, keptHead, FADE);
      fadeIn(joined, keptHead, FADE);
      await out(joined);
      remainingHead = Math.min(keptTail, headLen);
    } else {
      const all = new Int16Array(total);
      all.set(prev.seg.pcm.subarray(prev.tailStart), 0);
      if (cur) all.set(cur.seg.pcm.subarray(0, headLen), tailLen + pauseLen);
      await out(all);
    }
    const keptInTail = Math.min(tailLen, keptHead);
    // Keep only small numbers here: the layout outlives the segments.
    const map: MapState = { remStart: prev.remStart, tailStart: prev.tailStart, cuts: prev.cuts, keptHead };
    const oldLen = prev.seg.pcm.length;
    const rel = (p: number): number => relative(map, Math.min(p, oldLen));
    const audioSamples = rel(prev.tailStart) + keptInTail;
    const start = prev.startSamples;
    layout.push({
      startMs: start / PER_MS,
      audioMs: audioSamples / PER_MS,
      at: (ms) => rel(Math.round(ms * PER_MS)) / PER_MS,
    });
    if (cur) {
      cur.remStart = headLen - remainingHead;
      cur.startSamples = written - remainingHead;
    }
  };

  let prev: Prepared | null = null;
  for await (const seg of segments) {
    const cur = prepare(seg, prev === null, pauses);
    if (prev) await join(prev, cur);
    prev = cur;
  }
  if (prev) await join(prev, null);
  return { layout, totalMs: written / PER_MS };
}

// New position (samples, from the segment's start in the result) of old position p.
type MapState = { remStart: number; tailStart: number; cuts: Cut[]; keptHead: number };
function relative(s: MapState, p: number): number {
  if (p < s.remStart) return 0;
  const at = Math.min(p, s.tailStart);
  let removed = 0;
  for (const c of s.cuts) removed += Math.max(0, Math.min(at - c.start, c.len));
  const base = at - s.remStart - removed;
  return p > s.tailStart ? base + Math.min(p - s.tailStart, s.keptHead) : base;
}
