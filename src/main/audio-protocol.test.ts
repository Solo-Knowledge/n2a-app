import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { audioUrl } from "../shared/ipc";
import { audioResponse, parseAudioUrl } from "./audio-protocol";

test("parseAudioUrl takes only a positive chapter id of our scheme", () => {
  expect(parseAudioUrl("n2a-audio://chapter/12?v=a")).toBe(12);
  expect(parseAudioUrl(audioUrl(7, "0001 - a?b"))).toBe(7);
  for (const bad of ["n2a-audio://chapter/0", "n2a-audio://chapter/../x", "n2a-audio://chapter/1/2", "n2a-audio://other/1", "file:///etc/passwd", ""]) {
    expect(parseAudioUrl(bad), bad).toBeNull();
  }
});

describe("audioResponse", () => {
  let dir: string;
  let file: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "n2a-audio-"));
    file = join(dir, "a.mp3");
    await writeFile(file, "0123456789");
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  test("without a range sends the whole file", async () => {
    const r = await audioResponse(file, null);
    expect(r.status).toBe(200);
    expect(Object.fromEntries(r.headers)).toMatchObject({ "content-type": "audio/mpeg", "content-length": "10", "accept-ranges": "bytes" });
    expect(await r.text()).toBe("0123456789");
  });

  test("answers a byte range with 206, so the player can seek", async () => {
    for (const [range, body, contentRange] of [
      ["bytes=2-5", "2345", "bytes 2-5/10"],
      ["bytes=7-", "789", "bytes 7-9/10"],
      ["bytes=-3", "789", "bytes 7-9/10"],
      ["bytes=8-99", "89", "bytes 8-9/10"],
    ] as const) {
      const r = await audioResponse(file, range);
      expect(r.status, range).toBe(206);
      expect(r.headers.get("content-range"), range).toBe(contentRange);
      expect(await r.text(), range).toBe(body);
    }
  });

  test("a range past the end is 416; a missing file is 404", async () => {
    expect((await audioResponse(file, "bytes=10-")).status).toBe(416);
    expect((await audioResponse(join(dir, "none.mp3"), null)).status).toBe(404);
  });
});
