import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { resolveFfmpeg } from "./ffmpeg";
import { chapterSpans, ffmetadata } from "./timeline";

const p = (...d: number[]) => d.map((durationMs, i) => ({ title: `C${i}`, durationMs }));

test("spans add the gap after every chapter but the last", () => {
  const r = chapterSpans(p(1000, 2000, 500));
  expect(r.spans.map((s) => [s.startMs, s.endMs])).toEqual([[0, 2500], [2500, 6000], [6000, 6500]]);
  expect(r.totalMs).toBe(6500);
});

test("a single chapter has no gap", () => {
  expect(chapterSpans(p(1000))).toEqual({ spans: [{ title: "C0", startMs: 0, endMs: 1000 }], totalMs: 1000 });
});

test("20 odd-length chapters do not drift", () => {
  const ds = Array.from({ length: 20 }, (_, i) => Math.round((1234.567 + i * 0.3711) * 1000));
  const r = chapterSpans(p(...ds));
  const sum = ds.slice(0, 19).reduce((a, b) => a + b, 0);
  expect(r.spans[19].startMs).toBe(sum + 19 * 1500);
  expect(Number.isInteger(r.totalMs)).toBe(true);
});

test("ffmetadata escapes special characters", () => {
  const out = ffmetadata([{ title: "Chương 3: A=B; #1 \\ x\ny", startMs: 0, endMs: 10 }]);
  expect(out.startsWith(";FFMETADATA1\n")).toBe(true);
  expect(out).toContain("title=Chương 3: A\\=B\\; \\#1 \\\\ x\\\ny\n");
  expect(out).toContain("TIMEBASE=1/1000\nSTART=0\nEND=10\n");
});

test("ffmpeg reads the chapter titles back", async () => {
  const tools = await resolveFfmpeg();
  const dir = mkdtempSync(join(tmpdir(), "n2a-meta-"));
  try {
    const titles = ["Chương 3: A=B; #1 \\ x\ny", "Chương 4"];
    const meta = join(dir, "m.txt");
    writeFileSync(meta, ffmetadata([
      { title: titles[0], startMs: 0, endMs: 3500 },
      { title: titles[1], startMs: 3500, endMs: 7000 },
    ]));
    const out = join(dir, "o.mka");
    execFileSync(tools.ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "sine=d=7", "-i", meta, "-map", "0", "-map_chapters", "1", "-c:a", "aac", "-y", out]);
    const j = JSON.parse(execFileSync(tools.ffprobe, ["-v", "error", "-show_chapters", "-of", "json", out]).toString()) as { chapters: { tags: { title: string } }[] };
    expect(j.chapters.map((c) => c.tags.title)).toEqual(titles);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
