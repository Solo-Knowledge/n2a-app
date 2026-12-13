import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { type FfmpegTools, resolveFfmpeg } from "./media/ffmpeg";
import { partMainPath, partSrtPath } from "./output-files";
import { convert, type ConvertOptions } from "./pipeline";
import { synthesisSettings } from "./providers/base";
import { FakeProvider } from "./providers/fake";
import { chunkParagraphs } from "./text/chunker";
import { cleanText, splitParagraphs } from "./text/paragraphs";

const LONG =
  "Hắn nhìn ra ngoài cửa sổ, thấy Thần Minh trên bầu trời đêm; cả thế giới im lặng như đang chờ đợi một điều gì đó sắp xảy ra: tiếng chuông vang lên từ phía xa.";
const TITLE = "Chương 1: Tận thế trùng sinh";
const STORY = [
  TITLE,
  "Trời sáng rồi. Hắn tỉnh dậy! Ai đang gõ cửa? Không ai trả lời…",
  LONG,
  "***",
  "“Ngươi là ai?” hắn hỏi. “Ta là người đến từ tương lai,” cô đáp.",
  ...Array.from({ length: 12 }, (_, i) => `Đoạn ${i}. Gió thổi qua mái nhà cũ kỹ, mưa rơi nhè nhẹ trên con phố vắng.`),
].join("\n\n");

let tools: FfmpegTools;
let dir: string;
beforeAll(async () => {
  tools = await resolveFfmpeg();
});
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "n2a-subs-"));
  writeFileSync(join(dir, "c1.txt"), STORY, "utf8");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const mp3 = () => join(dir, "out.mp3");
const srtFile = () => join(dir, "out.srt");
const fake = (o: ConstructorParameters<typeof FakeProvider>[0] = {}) => new FakeProvider({ maxChunkChars: 200, ...o });
const run = (p: FakeProvider, o: Partial<ConvertOptions> = {}) =>
  convert("c1.txt", "out.mp3", p, synthesisSettings("fake-vi"), { tools, cwd: dir, sleep: async () => {}, ...o });
const chunks = () => chunkParagraphs(splitParagraphs(cleanText(STORY)), 200);
const workFiles = () => (existsSync(join(dir, ".n2a")) ? readdirSync(join(dir, ".n2a"), { recursive: true, encoding: "utf8" }) : []);

type Cue = { start: number; end: number; lines: string[] };
function parseSrt(text: string): Cue[] {
  expect(text.endsWith("\r\n")).toBe(true);
  expect(text.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  const ts = (s: string) => {
    const m = /^(\d\d):(\d\d):(\d\d),(\d{3})$/.exec(s)!;
    return ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + Number(m[4]);
  };
  return text
    .trimEnd()
    .split("\r\n\r\n")
    .map((block, i) => {
      const [n, time, ...lines] = block.split("\r\n");
      expect(n).toBe(String(i + 1));
      const [a, b] = time!.split(" --> ");
      return { start: ts(a!), end: ts(b!), lines };
    });
}

const strip = (s: string) => s.replace(/\s+/g, "");

describe.each<[string, { sentences?: boolean }]>([
  ["provider timing", {}],
  ["self split", { sentences: false }],
])("subtitles invariants (%s)", (_name, opts) => {
  test("hold", async () => {
    const result = await run(fake(opts));
    const cues = parseSrt(readFileSync(srtFile(), "utf8"));
    const totalMs = result.durationS * 1000;
    let prevEnd = 0;
    cues.forEach((c, i) => {
      expect(c.start).toBeGreaterThanOrEqual(prevEnd);
      expect(c.end).toBeGreaterThanOrEqual(c.start);
      prevEnd = c.end;
      expect(c.lines.length).toBeLessThanOrEqual(2);
      for (const l of c.lines) expect(Array.from(l).length).toBeLessThanOrEqual(42);
      const next = cues[i + 1];
      if (c.end - c.start < 1000 - 1) expect(next ? next.start - c.start < 1000 : c.end >= Math.round(totalMs) - 1).toBe(true);
    });
    expect(cues.at(-1)!.end).toBeLessThanOrEqual(Math.round(totalMs));
    const expected = strip(chunks().filter((c) => c.speak).map((c) => c.text).join(" "));
    expect(strip(cues.map((c) => c.lines.join(" ")).join(" "))).toBe(expected);
    // The title is its own cue; the *** break produces none.
    const title = cues.filter((c) => c.lines.join(" ").includes("Chương 1"));
    expect(title).toHaveLength(1);
    expect(title[0]!.lines.join(" ")).toBe(`${TITLE}.`);
    expect(cues.some((c) => c.lines.join("").includes("***"))).toBe(false);
    expect(result.chunksSelfSplit).toBe(opts.sentences === false ? result.chunksTotal : 0);
    expect(workFiles()).toEqual([]);
  });
});

test("a misaligned provider text falls back to self split for every chunk and keeps the invariants", async () => {
  const result = await run(fake({ misalign: true }));
  expect(result.chunksSelfSplit).toBe(result.chunksTotal);
  const cues = parseSrt(readFileSync(srtFile(), "utf8"));
  expect(strip(cues.map((c) => c.lines.join(" ")).join(" "))).toBe(strip(chunks().filter((c) => c.speak).map((c) => c.text).join(" ")));
});

test("cues start where the chunk's audio starts (sample-exact positions)", async () => {
  await run(fake());
  const cues = parseSrt(readFileSync(srtFile(), "utf8"));
  // Title chunk: first cue starts at 0; the next chunk starts after the title audio + 1.5 s pause.
  expect(cues[0]!.start).toBe(0);
  const titleMs = (Array.from(`${TITLE}.`).length / 14) * 1000;
  expect(Math.abs(cues[1]!.start - (titleMs + 1500))).toBeLessThan(2);
});

describe("resume", () => {
  test("an interrupted run then a rerun gives a byte-identical srt", async () => {
    await run(fake());
    const straight = readFileSync(srtFile());
    rmSync(srtFile());
    rmSync(mp3());
    const c = new AbortController();
    let n = 0;
    await expect(run(fake({ onCall: () => ++n === 4 && c.abort() }), { signal: c.signal })).rejects.toMatchObject({ name: "AbortError" });
    const clean = fake();
    const result = await run(clean);
    expect(result.chunksFromCache).toBeGreaterThan(0);
    expect(readFileSync(srtFile()).equals(straight)).toBe(true);
  });

  test("audio without a .json (a 1a cache) is read again, not trusted", async () => {
    const total = (await run(fake(), { keepWork: true })).chunksTotal;
    const root = join(dir, ".n2a");
    const jsons = workFiles().filter((f) => f.endsWith(".json"));
    expect(jsons).toHaveLength(total);
    const before = readFileSync(srtFile());
    rmSync(join(root, jsons[0]!));
    const p = fake();
    const result = await run(p, { keepWork: true });
    expect(p.calls).toHaveLength(1);
    expect(result.chunksFromCache).toBe(total - 1);
    expect(existsSync(join(root, jsons[0]!))).toBe(true);
    expect(readFileSync(srtFile()).equals(before)).toBe(true);
  });

  test.each([
    ["corrupt json", "{not json"],
    ["wrong version", JSON.stringify({ v: 2, sentences: null })],
    ["bad sentences", JSON.stringify({ v: 1, sentences: [{ text: 1 }] })],
  ])("%s is read again", async (_n, content) => {
    await run(fake(), { keepWork: true });
    const root = join(dir, ".n2a");
    const json = workFiles().find((f) => f.endsWith(".json"))!;
    writeFileSync(join(root, json), content);
    const p = fake();
    await run(p, { keepWork: true });
    expect(p.calls).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(root, json), "utf8")).v).toBe(1);
  });

  test("a provider without timing is cached with sentences: null and not read again", async () => {
    await run(fake({ sentences: false }), { keepWork: true });
    const json = workFiles().find((f) => f.endsWith(".json"))!;
    expect(JSON.parse(readFileSync(join(dir, ".n2a", json), "utf8"))).toEqual({ v: 1, sentences: null });
    const p = fake({ sentences: false });
    const r = await run(p);
    expect(p.calls).toHaveLength(0);
    expect(r.chunksFromCache).toBe(r.chunksTotal);
  });
});

describe("writing the mp3 + srt pair", () => {
  const OLD = "OLD";
  test.each([1, 2, 3, 4, 5])("a failure at step %i never leaves a new mp3 beside an old srt", async (step) => {
    writeFileSync(mp3(), OLD);
    writeFileSync(srtFile(), OLD);
    await expect(
      run(fake(), {
        onPublishStep: (n) => {
          if (n === step) throw new Error(`lỗi ở bước ${n}`);
        },
      }),
    ).rejects.toThrow(`lỗi ở bước ${step}`);
    const mp3Old = readFileSync(mp3(), "utf8") === OLD;
    const srtOld = existsSync(srtFile()) && readFileSync(srtFile(), "utf8") === OLD;
    expect(!mp3Old && srtOld).toBe(false);
    if (step <= 3) {
      expect([mp3Old, srtOld]).toEqual([true, true]);
    }
    expect(existsSync(partMainPath(mp3()))).toBe(false);
    expect(existsSync(partSrtPath(mp3()))).toBe(false);
    // Rerunning the same command rebuilds both from the cache.
    const again = await run(fake());
    expect(again.chunksFromCache).toBe(again.chunksTotal);
    expect(readFileSync(srtFile(), "utf8")).toContain("-->");
    expect(readFileSync(mp3()).length).toBeGreaterThan(OLD.length);
  });

  test("stale .part files are removed", async () => {
    writeFileSync(partMainPath(mp3()), "x");
    writeFileSync(partSrtPath(mp3()), "x");
    await run(fake());
    expect(existsSync(partMainPath(mp3()))).toBe(false);
    expect(existsSync(partSrtPath(mp3()))).toBe(false);
  });
});
