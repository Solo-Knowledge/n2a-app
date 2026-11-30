// Draws the app icon (blue disc with a white play triangle) into assets/icon.png and assets/icon.ico.
// Run by hand when the design changes; the results are committed.
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const N = 256;
const px = Buffer.alloc(N * N * 4);
const c = N / 2;
const tri = [[96, 72], [96, 184], [188, 128]];
const sign = (p, a, b) => (p[0] - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (p[1] - b[1]);
const inTri = (p) => {
  const [d1, d2, d3] = [sign(p, tri[0], tri[1]), sign(p, tri[1], tri[2]), sign(p, tri[2], tri[0])];
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
};
for (let y = 0; y < N; y++) {
  for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4;
    const r = Math.hypot(x + 0.5 - c, y + 0.5 - c);
    const alpha = Math.max(0, Math.min(1, c - 4 - r + 0.5));
    const [R, G, B] = inTri([x + 0.5, y + 0.5]) ? [255, 255, 255] : [37, 99, 235];
    px.set([R, G, B, Math.round(alpha * 255)], i);
  }
}
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let k = n;
  for (let j = 0; j < 8; j++) k = k & 1 ? 0xedb88320 ^ (k >>> 1) : k >>> 1;
  return k >>> 0;
});
const crc = (b) => {
  let k = 0xffffffff;
  for (const x of b) k = crcTable[(k ^ x) & 0xff] ^ (k >>> 8);
  return (k ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const t = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, sum]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(N, 0);
ihdr.writeUInt32BE(N, 4);
ihdr.set([8, 6, 0, 0, 0], 8);
const raw = Buffer.alloc((N * 4 + 1) * N);
for (let y = 0; y < N; y++) px.copy(raw, y * (N * 4 + 1) + 1, y * N * 4, (y + 1) * N * 4);
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw)),
  chunk("IEND", Buffer.alloc(0)),
]);
writeFileSync("assets/icon.png", png);
// ICO with one PNG entry (256 px is stored as 0).
const ico = Buffer.alloc(22);
ico.writeUInt16LE(1, 2);
ico.writeUInt16LE(1, 4);
ico.set([0, 0, 0, 0], 6);
ico.writeUInt16LE(1, 10);
ico.writeUInt16LE(32, 12);
ico.writeUInt32LE(png.length, 14);
ico.writeUInt32LE(22, 18);
writeFileSync("assets/icon.ico", Buffer.concat([ico, png]));
