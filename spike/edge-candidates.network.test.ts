import { EdgeTTS } from "@andresaya/edge-tts";
import { expect, test } from "vitest";

test("@andresaya/edge-tts synthesizes Vietnamese with sentence boundaries", async () => {
  const r = await new EdgeTTS().generate("Xin chào các bạn. Hôm nay trời đẹp.", "vi-VN-HoaiMyNeural", { rate: "+0%" });
  console.log(process.platform, r.audio.length, r.format, JSON.stringify(r.sentenceBoundaries));
  expect(r.audio.length).toBeGreaterThan(0);
  expect(r.sentenceBoundaries.length).toBeGreaterThan(0);
  for (const b of r.sentenceBoundaries) {
    expect(Number.isFinite(b.offset)).toBe(true);
    expect(Number.isFinite(b.duration)).toBe(true);
  }
});
