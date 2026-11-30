// Draws the generated thumbnail (white, story name in black, centred, wrapped) as a grayscale PNG.
// ffmpeg-static has no drawtext, so the text is rasterised here from the bundled font with opentype.js:
// the CLI and the app get the same picture on every platform.
import { readFile } from "node:fs/promises";
import { crc32, deflateSync } from "node:zlib";
import opentype from "opentype.js";
import { ProcessingError } from "./errors";

export const THUMB_WIDTH = 1280;
export const THUMB_HEIGHT = 720;
const SS = 4; // vertical sub-scanlines per pixel row

type Pt = [number, number];
type Font = ReturnType<typeof opentype.parse>;

function flatten(commands: { type: string; x?: number; y?: number; x1?: number; y1?: number; x2?: number; y2?: number }[]): Pt[][] {
  const polys: Pt[][] = [];
  let cur: Pt[] = [];
  let last: Pt = [0, 0];
  const close = () => {
    if (cur.length > 2) polys.push(cur);
    cur = [];
  };
  for (const c of commands) {
    if (c.type === "M") {
      close();
      last = [c.x!, c.y!];
      cur = [last];
    } else if (c.type === "L") {
      last = [c.x!, c.y!];
      cur.push(last);
    } else if (c.type === "Q") {
      const [x0, y0] = last;
      for (let i = 1; i <= 8; i++) {
        const t = i / 8;
        const u = 1 - t;
        cur.push([u * u * x0 + 2 * u * t * c.x1! + t * t * c.x!, u * u * y0 + 2 * u * t * c.y1! + t * t * c.y!]);
      }
      last = [c.x!, c.y!];
    } else if (c.type === "C") {
      const [x0, y0] = last;
      for (let i = 1; i <= 12; i++) {
        const t = i / 12;
        const u = 1 - t;
        cur.push([
          u ** 3 * x0 + 3 * u * u * t * c.x1! + 3 * u * t * t * c.x2! + t ** 3 * c.x!,
          u ** 3 * y0 + 3 * u * u * t * c.y1! + 3 * u * t * t * c.y2! + t ** 3 * c.y!,
        ]);
      }
      last = [c.x!, c.y!];
    } else if (c.type === "Z") {
      close();
    }
  }
  close();
  return polys;
}

/** Adds coverage (0..1 per sub-scanline) of the polygons into `cov` (non-zero winding). */
function fill(polys: Pt[][], cov: Float32Array, w: number, h: number): void {
  for (let row = 0; row < h; row++) {
    for (let s = 0; s < SS; s++) {
      const y = row + (s + 0.5) / SS;
      const xs: { x: number; dir: number }[] = [];
      for (const poly of polys) {
        for (let i = 0; i < poly.length; i++) {
          const [ax, ay] = poly[i]!;
          const [bx, by] = poly[(i + 1) % poly.length]!;
          if ((ay <= y && by > y) || (by <= y && ay > y)) {
            xs.push({ x: ax + ((y - ay) / (by - ay)) * (bx - ax), dir: by > ay ? 1 : -1 });
          }
        }
      }
      if (xs.length === 0) continue;
      xs.sort((p, q) => p.x - q.x);
      let wind = 0;
      for (let i = 0; i < xs.length - 1; i++) {
        wind += xs[i]!.dir;
        if (wind === 0) continue;
        const x0 = Math.max(0, xs[i]!.x);
        const x1 = Math.min(w, xs[i + 1]!.x);
        if (x1 <= x0) continue;
        for (let px = Math.floor(x0); px < Math.ceil(x1); px++) {
          cov[row * w + px]! += (Math.min(px + 1, x1) - Math.max(px, x0)) / SS;
        }
      }
    }
  }
}

function png(gray: Uint8Array, w: number, h: number): Buffer {
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w + 1)] = 0;
    raw.set(gray.subarray(y * w, (y + 1) * w), y * (w + 1) + 1);
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // grayscale
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function layout(font: Font, text: string, size: number, maxWidth: number): string[] {
  const scale = size / font.unitsPerEm;
  const width = (s: string) => Array.from(s).reduce((n, ch) => n + font.charToGlyph(ch).advanceWidth! * scale, 0);
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && width(next) > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [" "];
}

/** PNG bytes of the thumbnail for `name`, drawn with the font file at `fontPath`. */
export async function renderThumbnail(name: string, fontPath: string): Promise<Buffer> {
  let font: Font;
  try {
    const b = await readFile(fontPath);
    font = opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  } catch (e) {
    throw new ProcessingError(`Không đọc được font cho thumbnail (${fontPath}): ${(e as Error).message}`);
  }
  const maxW = THUMB_WIDTH * 0.85;
  const maxH = THUMB_HEIGHT * 0.8;
  let size = 110;
  let lines = layout(font, name, size, maxW);
  while (size > 20 && (lines.length * size * 1.25 > maxH || lines.some((l) => Array.from(l).reduce((n, ch) => n + font.charToGlyph(ch).advanceWidth! * (size / font.unitsPerEm), 0) > maxW))) {
    size -= 4;
    lines = layout(font, name, size, maxW);
  }
  const scale = size / font.unitsPerEm;
  const lineH = size * 1.25;
  const top = (THUMB_HEIGHT - lines.length * lineH) / 2;
  const polys: Pt[][] = [];
  lines.forEach((l, i) => {
    const glyphs = Array.from(l).map((ch) => font.charToGlyph(ch));
    const total = glyphs.reduce((n, g) => n + g.advanceWidth! * scale, 0);
    let x = (THUMB_WIDTH - total) / 2;
    const baseline = top + i * lineH + size * 0.95;
    for (const g of glyphs) {
      polys.push(...flatten(g.getPath(x, baseline, size).commands as never));
      x += g.advanceWidth! * scale;
    }
  });
  const cov = new Float32Array(THUMB_WIDTH * THUMB_HEIGHT);
  fill(polys, cov, THUMB_WIDTH, THUMB_HEIGHT);
  const gray = new Uint8Array(cov.length);
  for (let i = 0; i < cov.length; i++) gray[i] = 255 - Math.round(Math.min(1, cov[i]!) * 255);
  return png(gray, THUMB_WIDTH, THUMB_HEIGHT);
}
