// Shared test suite every provider must pass (port of tests/providers/contract.py).
import { describe, expect, test } from "vitest";
import { synthesisSettings, type TTSProvider } from "./base";

export function providerContract(label: string, make: () => TTSProvider, voice: string): void {
  describe(`provider contract: ${label}`, () => {
    test("synthesize returns audio", async () => {
      const chunk = await make().synthesize("Xin chào các bạn.", synthesisSettings(voice));
      expect(chunk.data.length).toBeGreaterThan(0);
      expect(["mp3", "wav"]).toContain(chunk.format);
    });

    test("sentence timings, when given, are consistent", async () => {
      const chunk = await make().synthesize("Xin chào các bạn. Hôm nay trời đẹp lắm. Chúng ta đi chơi nhé!", synthesisSettings(voice));
      const s = chunk.sentences;
      if (!s || s.length === 0) return;
      let prevEnd = 0;
      for (const x of s) {
        expect(x.offsetMs).toBeGreaterThanOrEqual(0);
        expect(x.durationMs).toBeGreaterThanOrEqual(0);
        expect(x.offsetMs).toBeGreaterThanOrEqual(prevEnd - 50);
        prevEnd = x.offsetMs + x.durationMs;
      }
      if (chunk.format === "wav") {
        const view = new DataView(chunk.data.buffer, chunk.data.byteOffset, chunk.data.byteLength);
        const audioMs = (view.getUint32(40, true) / 2 / view.getUint32(24, true)) * 1000;
        expect(prevEnd).toBeLessThanOrEqual(audioMs + 250);
      }
    });

    test("listVoices filters by language", async () => {
      const voices = await make().listVoices("vi");
      expect(voices.length).toBeGreaterThan(0);
      expect(voices.every((v) => v.language.startsWith("vi"))).toBe(true);
    });

    test("maxChunkChars is positive", () => {
      expect(make().maxChunkChars).toBeGreaterThan(0);
    });
  });
}
