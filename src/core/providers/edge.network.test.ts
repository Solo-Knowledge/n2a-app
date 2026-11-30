// Calls the real edge-tts service. Run with `npm run test:network`.
import { expect, test } from "vitest";
import { PermanentProviderError, synthesisSettings } from "./base";
import { providerContract } from "./contract";
import { defaultEdgeTransport, type EdgeEvent, EdgeProvider } from "./edge";

providerContract("edge", () => new EdgeProvider(), "vi-VN-HoaiMyNeural");

test("the transport reports sentence boundaries", async () => {
  const events: EdgeEvent[] = [];
  const params = { voice: "vi-VN-HoaiMyNeural", rate: "+0%", volume: "+0%", pitch: "+0Hz" };
  for await (const ev of defaultEdgeTransport.stream("Xin chào các bạn. Hôm nay trời đẹp.", params, new AbortController().signal)) {
    events.push(ev);
  }
  const sentences = events.filter((e) => e.type === "sentence");
  console.log(process.platform, JSON.stringify(sentences));
  expect(sentences.length).toBeGreaterThan(0);
  for (const s of sentences) {
    expect(Number.isFinite(s.offsetMs)).toBe(true);
    expect(Number.isFinite(s.durationMs)).toBe(true);
  }
});

test("an unknown voice is a permanent error", async () => {
  await expect(new EdgeProvider().synthesize("Xin chào.", synthesisSettings("vi-VN-KhongCoAiNeural"))).rejects.toBeInstanceOf(
    PermanentProviderError,
  );
});
