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
