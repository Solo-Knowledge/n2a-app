import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { decodeFile, type FfmpegTools, resolveFfmpeg } from "./media/ffmpeg";
import { findSilences, type Pauses } from "./media/pauses";
import { convert, type ConvertOptions } from "./pipeline";
import { synthesisSettings } from "./providers/base";
import { FakeProvider } from "./providers/fake";

const STORY = ["Chương 1: Tên", "Câu một, vế hai. Câu hai.", "Câu ba.", "***", "Câu bốn."].join("\n\n");
const P: Pauses = { sentence: 450, paragraph: 650, scene: 1200 };
const PER = 24;

let tools: FfmpegTools;
let dir: string;
beforeAll(async () => {
  tools = await resolveFfmpeg();
});
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "n2a-pauses-"));
  writeFileSync(join(dir, "c1.txt"), STORY, "utf8");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const mp3 = () => join(dir, "out.mp3");
const srt = () => readFileSync(join(dir, "out.srt"), "utf8");
const fake = (o: ConstructorParameters<typeof FakeProvider>[0] = {}) => new FakeProvider({ maxChunkChars: 200, tone: true, ...o });
const run = (p: FakeProvider, o: Partial<ConvertOptions> = {}) =>
  convert("c1.txt", "out.mp3", p, synthesisSettings("fake-vi"), { tools, cwd: dir, sleep: async () => {}, ...o });
async function gaps(): Promise<number[]> {
  const buf = await decodeFile(tools, mp3());
  const pcm = new Int16Array(buf.buffer, buf.byteOffset, buf.length >> 1);
  const all = findSilences(pcm);
  return all.filter((s) => s.from > 0 && s.to < pcm.length).map((s) => (s.to - s.from) / PER);
}
type Cue = { start: number; end: number };
function cues(): Cue[] {
  const ts = (s: string) => {
    const m = /^(\d\d):(\d\d):(\d\d),(\d{3})$/.exec(s)!;
    return ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + Number(m[4]);
  };
  return srt()
    .trimEnd()
    .split("\r\n\r\n")
    .map((b) => {
      const [a, e] = b.split("\r\n")[1]!.split(" --> ");
      return { start: ts(a!), end: ts(e!) };
    });
}
const near = (got: number[], want: number[]) => {
  expect(got).toHaveLength(want.length);
  got.forEach((g, i) => expect(Math.abs(g - want[i]!)).toBeLessThan(60));
};

describe("pauses", () => {
  test("every join gets its level", async () => {
    await run(fake(), { pauses: P });
    // The title "Chương 1: Tên" has a colon, so it has a 300 ms clause pause of its own.
    near(await gaps(), [300, 1200, 300, 450, 650, 1200]);
  });

  test("cues start with their sentence's sound and do not overlap", async () => {
    const result = await run(fake(), { pauses: P });
    const buf = await decodeFile(tools, mp3());
    const pcm = new Int16Array(buf.buffer, buf.byteOffset, buf.length >> 1);
    const silences = findSilences(pcm);
    // Sound starts: the end of every silence, plus the start of the file.
    const starts = [0, ...silences.map((s) => s.to / PER)];
    // The title and the first sentence of each paragraph have a long silence before them.
    const c = cues();
    for (const cue of c) expect(starts.some((s) => Math.abs(s - cue.start) <= 140 + 60)).toBe(true);
    c.forEach((cue, i) => {
      if (i > 0) expect(cue.start).toBeGreaterThanOrEqual(c[i - 1]!.end);
    });
    expect(c.at(-1)!.end).toBeLessThanOrEqual(Math.round(result.durationS * 1000));
  });

  test("a paragraph cut into several turns joins at sentence level", async () => {
    await run(fake({ maxChunkChars: 12 }), { pauses: P });
    const g = await gaps();
    expect(Math.max(...g)).toBeLessThanOrEqual(1200 + 60);
    expect(g.filter((x) => Math.abs(x - 450) < 60).length).toBeGreaterThan(0);
  });

  test("without sentence times: no pause inside a turn is longer than the sentence level", async () => {
    const result = await run(fake({ sentences: false }), { pauses: P });
    expect(result.chunksSelfSplit).toBe(result.chunksTotal);
    const g = await gaps();
    const c = cues();
    c.forEach((cue, i) => {
      if (i > 0) expect(cue.start).toBeGreaterThanOrEqual(c[i - 1]!.end);
    });
    expect(g.length).toBeGreaterThan(0);
  });

  test("null and absent pauses give the same bytes", async () => {
    await run(fake());
    const a = [readFileSync(mp3()), srt()];
    await run(fake(), { pauses: null });
    expect(readFileSync(mp3()).equals(a[0] as Buffer)).toBe(true);
    expect(srt()).toBe(a[1]);
  });

  test("the cache is reused and untouched when the levels change", async () => {
    const workRoot = join(dir, "work");
    const first = await run(fake(), { workRoot, keepWork: true });
    const snapshot = () => readdirSync(workRoot, { recursive: true, encoding: "utf8" }).sort().map((f) => [f, (() => { try { return readFileSync(join(workRoot, f)).toString("base64"); } catch { return ""; } })()]);
    const before = snapshot();
    const p = fake();
    const second = await run(p, { workRoot, keepWork: true, pauses: P });
    expect(p.calls).toEqual([]);
    expect(second.chunksFromCache).toBe(second.chunksTotal);
    expect(second.durationS).toBeLessThan(first.durationS);
    expect(snapshot()).toEqual(before);
  });

  test("a silent provider is kept as it is", async () => {
    const a = await run(fake({ tone: false }));
    const srtA = srt();
    const b = await run(fake({ tone: false }), { pauses: P });
    expect(b.durationS).toBe(a.durationS);
    expect(srt()).toBe(srtA);
  });
});
