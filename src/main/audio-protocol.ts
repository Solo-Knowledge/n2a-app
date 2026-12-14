// `n2a-audio://chapter/<id>`: the only way the renderer reads a chapter's mp3 (no `file:` access).
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";

export const AUDIO_SCHEME = "n2a-audio";

export function parseAudioUrl(url: string): number | null {
  const m = /^n2a-audio:\/\/chapter\/([1-9]\d*)(\?.*)?$/.exec(url);
  return m ? Number(m[1]) : null;
}

/**
 * The reply for an mp3 file. `range` is the request's Range header: a media element can only seek when
 * the scheme answers it with 206, which `net.fetch` of a file: URL does not do.
 */
export async function audioResponse(path: string, range: string | null): Promise<Response> {
  const st = await stat(path).catch(() => null);
  if (!st?.isFile()) return new Response("", { status: 404 });
  const size = st.size;
  const headers: Record<string, string> = { "content-type": "audio/mpeg", "accept-ranges": "bytes" };
  const m = /^bytes=(\d*)-(\d*)$/.exec(range ?? "");
  let start = 0;
  let end = size - 1;
  if (m && (m[1] || m[2])) {
    if (m[1]) {
      start = Number(m[1]);
      if (m[2]) end = Math.min(end, Number(m[2]));
    } else start = Math.max(0, size - Number(m[2]));
    if (start > end) return new Response("", { status: 416, headers: { "content-range": `bytes */${size}` } });
    headers["content-range"] = `bytes ${start}-${end}/${size}`;
  }
  headers["content-length"] = String(end - start + 1);
  const body = size === 0 ? "" : (Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream<Uint8Array>);
  return new Response(body, { status: headers["content-range"] ? 206 : 200, headers });
}
