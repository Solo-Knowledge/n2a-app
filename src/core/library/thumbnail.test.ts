import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { expect, test } from "vitest";
import { probeImage, resolveFfmpeg } from "../media/ffmpeg";
import { FONT } from "./test-helpers";
import { renderThumbnail, THUMB_HEIGHT, THUMB_WIDTH } from "./thumbnail";

function pixels(png: Buffer): Uint8Array {
  let off = 8;
  const idat: Buffer[] = [];
  while (off < png.length) {
    const len = png.readUInt32BE(off);
    if (png.toString("latin1", off + 4, off + 8) === "IDAT") idat.push(png.subarray(off + 8, off + 8 + len));
    off += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const out = new Uint8Array(THUMB_WIDTH * THUMB_HEIGHT);
  for (let y = 0; y < THUMB_HEIGHT; y++) out.set(raw.subarray(y * (THUMB_WIDTH + 1) + 1, (y + 1) * (THUMB_WIDTH + 1)), y * THUMB_WIDTH);
  return out;
}

test("the thumbnail is a valid PNG with black text on white, centred, wrapped when long", async () => {
  const dir = await mkdtemp(join(tmpdir(), "n2a-th-"));
  try {
    const short = await renderThumbnail("Đấu Phá", FONT);
    const long = await renderThumbnail("Một cái tên truyện rất dài phải tự xuống dòng nhiều lần khi vẽ lên ảnh bìa", FONT);
    for (const png of [short, long]) {
      const p = join(dir, `${png.length}.png`);
      await writeFile(p, png);
      expect((await probeImage(await resolveFfmpeg(), p))?.codec).toBe("png");
    }
    const px = pixels(short);
    expect(px[0]).toBe(255);
    const dark = px.filter((v) => v < 64).length;
    expect(dark).toBeGreaterThan(2000);
    // all the ink is near the middle, none at the edges
    const rows = new Set<number>();
    px.forEach((v, i) => v < 128 && rows.add(Math.floor(i / THUMB_WIDTH)));
    expect(Math.min(...rows)).toBeGreaterThan(THUMB_HEIGHT * 0.25);
    expect(Math.max(...rows)).toBeLessThan(THUMB_HEIGHT * 0.75);
    const longRows = new Set<number>();
    pixels(long).forEach((v, i) => v < 128 && longRows.add(Math.floor(i / THUMB_WIDTH)));
    expect(longRows.size).toBeGreaterThan(rows.size * 1.5);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a missing font is a processing error", async () => {
  await expect(renderThumbnail("x", "/không/có/font.ttf")).rejects.toThrow(/font/);
});
