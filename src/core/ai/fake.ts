// Fake text and image providers: tests, and the app/e2e under N2A_PROVIDER=fake. No network, no key.
import { crc32, deflateSync } from "node:zlib";
import { PROPOSAL_MARK } from "./proposals";
import type { ImageProvider, TextProvider } from "./types";

export const FAKE_DESCRIPTION = "Mô tả giả của truyện.";

export type FakeTextOptions = {
  /** Reply per prompt. Default: FAKE_DESCRIPTION. */
  reply?: (prompt: string) => string;
  /** Each call takes (shifts) the next error, if any is left. */
  fail?: Error[];
};

export class FakeTextProvider implements TextProvider {
  readonly prompts: string[] = [];
  constructor(private readonly o: FakeTextOptions = {}) {}

  async complete(prompt: string, opts: { signal?: AbortSignal } = {}): Promise<string> {
    opts.signal?.throwIfAborted();
    this.prompts.push(prompt);
    const err = this.o.fail?.shift();
    if (err) throw err;
    if (this.o.reply) return this.o.reply(prompt);
    return prompt.startsWith(PROPOSAL_MARK) ? fakeProposals(prompt) : FAKE_DESCRIPTION;
  }
}

/** Deterministic answer to a proposal prompt, by the kind of each phrase (item lines are JSON starting with `{"n":`). */
function fakeProposals(prompt: string): string {
  const items: unknown[] = [];
  for (const line of prompt.split("\n")) {
    if (!line.startsWith('{"n":')) continue;
    let it: { n: number; loai: string };
    try {
      it = JSON.parse(line) as { n: number; loai: string };
    } catch {
      continue;
    }
    if (it.loai === "la") items.push({ n: it.n, y: "doc", v: "đọc giả", chac: true });
    else if (it.loai === "viet-tat") items.push({ n: it.n, y: "doc", v: "tắt giả", chac: false });
    else if (it.loai === "lap") items.push({ n: it.n, y: "cat", v: "", chac: true });
    else items.push({ n: it.n, y: "giu", v: "", chac: false });
  }
  return JSON.stringify({ items });
}

export type FakeImageOptions = {
  /** Images per call. Default: `count` gray 160×90 PNGs. May be async (tests hold a call open). */
  images?: (count: number) => Uint8Array[] | Promise<Uint8Array[]>;
  /** Thrown by every call. */
  fail?: Error;
};

export class FakeImageProvider implements ImageProvider {
  readonly prompts: string[] = [];
  constructor(private readonly o: FakeImageOptions = {}) {}

  async generate(prompt: string, opts: { count: number; signal?: AbortSignal }): Promise<Uint8Array[]> {
    opts.signal?.throwIfAborted();
    this.prompts.push(prompt);
    if (this.o.fail) throw this.o.fail;
    if (this.o.images) return this.o.images(opts.count);
    return Array.from({ length: opts.count }, (_, i) => solidPng(160, 90, 96 + 32 * (i % 4)));
  }
}

/** A valid grayscale PNG of one shade. Own copy of the writer in core/library/thumbnail.ts (core/ai may not import it). */
export function solidPng(w: number, h: number, gray = 128): Uint8Array {
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) raw.fill(gray, y * (w + 1) + 1, (y + 1) * (w + 1));
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // grayscale
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", ihdr),
      chunk("IDAT", deflateSync(raw)),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );
}
