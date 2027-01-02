/** One `file '...'` line of a concat-demuxer list, path escaped. */
export const concatFileLine = (path: string): string => `file '${path.replace(/'/g, "'\\''")}'\n`;

export const PART_MS = 600_000;
export const PART_PRE_MS = 1024;
export const PART_POST_MS = 128;

/** [startMs, endMs) is what the part contributes; [fromMs, toMs) is what it mixes and encodes. */
export type AudioPart = { startMs: number; endMs: number; fromMs: number; toMs: number; dropFrames: number; keepFrames: number | null };

/** AAC frame = 1024 samples at 48 kHz = 64/3 ms, so frames = ms * 3 / 64. */
const frames = (ms: number) => (ms * 3) / 64;

export function planParts(totalMs: number, partMs: number = PART_MS): AudioPart[] {
  if (partMs <= 0 || partMs % 64 !== 0) throw new Error("Độ dài đoạn phải là bội số của 64 ms.");
  let n = Math.floor(totalMs / partMs);
  const rest = totalMs - n * partMs;
  if (n === 0 || rest >= 1000) n += 1;
  const parts: AudioPart[] = [];
  for (let i = 0; i < n; i++) {
    const last = i === n - 1;
    const startMs = i * partMs;
    const endMs = last ? totalMs : startMs + partMs;
    const fromMs = Math.max(0, startMs - PART_PRE_MS);
    parts.push({
      startMs,
      endMs,
      fromMs,
      toMs: last ? totalMs : Math.min(totalMs, endMs + PART_POST_MS),
      dropFrames: frames(startMs - fromMs),
      keepFrames: last ? null : frames(endMs - startMs),
    });
  }
  return parts;
}

/** Chapters overlapping [fromMs, toMs); `offsetMs` = fromMs minus the start of chapter `first`. `lengthsMs` include the gaps. */
export function partChapters(lengthsMs: number[], fromMs: number, toMs: number): { first: number; count: number; offsetMs: number } {
  let start = 0;
  let first = -1;
  let firstStart = 0;
  let count = 0;
  for (let i = 0; i < lengthsMs.length; i++) {
    const end = start + lengthsMs[i]!;
    if (start < toMs && end > fromMs) {
      if (first < 0) {
        first = i;
        firstStart = start;
      }
      count++;
    }
    start = end;
  }
  if (first < 0) return { first: 0, count: 0, offsetMs: fromMs };
  return { first, count, offsetMs: fromMs - firstStart };
}

/** Concat list that starts with the looped item playing at `fromMs`, and how far into it to seek. */
export function loopWindow(items: { path: string; durationS: number }[], fromMs: number, toMs: number): { list: string; seekS: number } {
  let list = "ffconcat version 1.0\n";
  const cycle = items.reduce((a, i) => a + Math.max(0, i.durationS), 0);
  if (items.length === 0 || cycle <= 0) return { list, seekS: 0 };
  const pos = (fromMs / 1000) % cycle;
  let idx = 0;
  let acc = 0;
  while (idx < items.length - 1 && acc + items[idx]!.durationS <= pos) acc += items[idx++]!.durationS;
  const seekS = pos - acc;
  const needS = seekS + (toMs - fromMs) / 1000;
  let sum = 0;
  for (let i = idx; sum < needS; i = (i + 1) % items.length) {
    const it = items[i]!;
    list += concatFileLine(it.path);
    sum += it.durationS;
  }
  return { list, seekS };
}
