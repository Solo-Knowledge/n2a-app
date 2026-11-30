// Parity with the Python chunker: JSON written by scripts/golden_from_python.py on the backup branch.
// Set N2A_GOLDEN_DIR to compare another folder (e.g. a real chapter that is not committed).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { chunkParagraphs, NothingToSpeak } from "./chunker";
import { loadText } from "./loader";
import { cleanText, splitParagraphs } from "./paragraphs";

type GoldenChunk = { text: string; speak: boolean; pause_after_ms: number };
type Golden = {
  paragraphs: { kind: string; text: string }[];
  chunks: Record<string, GoldenChunk[] | { error: string }>;
};

const dir = process.env.N2A_GOLDEN_DIR ?? fileURLToPath(new URL("./fixtures/golden", import.meta.url));
const samples = readdirSync(dir).filter((f) => f.endsWith(".txt"));

test("golden samples exist", () => {
  expect(samples.length).toBeGreaterThan(0);
  for (const f of samples) expect(existsSync(join(dir, f.replace(/\.txt$/, ".golden.json")))).toBe(true);
});

describe.each(samples)("%s", (file) => {
  const jsonPath = join(dir, file.replace(/\.txt$/, ".golden.json"));
  const golden: Golden | undefined = existsSync(jsonPath) ? JSON.parse(readFileSync(jsonPath, "utf8")) : undefined;

  test("paragraphs and chunks match Python", async () => {
    expect(golden).toBeDefined();
    const paragraphs = splitParagraphs(cleanText(await loadText(join(dir, file))));
    expect(paragraphs.map((p) => ({ kind: p.kind, text: p.text }))).toEqual(golden!.paragraphs);
    for (const [max, want] of Object.entries(golden!.chunks)) {
      if (!Array.isArray(want)) {
        expect(() => chunkParagraphs(paragraphs, Number(max))).toThrow(NothingToSpeak);
        continue;
      }
      const got = chunkParagraphs(paragraphs, Number(max)).map((c) => ({
        text: c.text,
        speak: c.speak,
        pause_after_ms: c.pauseAfterMs,
      }));
      expect(got, `max ${max}`).toEqual(want);
    }
  });
});
