// Serves a chapter's video, subtitle and thumbnail to the player: n2a-media://chapter/<id>/(video|subtitle|thumbnail).
// The address holds the chapter id, never a path: each request looks the file up in the library, so renames and
// reorders do not break it and the renderer never learns a real path. Electron-free: takes a Request, returns a Response.
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { extname, relative, resolve, isAbsolute } from "node:path";
import { Readable } from "node:stream";
import type { Library } from "../core/library/index";
import { srtToVtt } from "../core/subtitles/vtt";

export const MEDIA_SCHEME = "n2a-media";
const KINDS = ["video", "subtitle", "thumbnail"] as const;
const TYPES: Record<string, string> = { ".mp4": "video/mp4", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif" };

const reply = (status: number, headers: Record<string, string> = {}) => new Response(null, { status, headers });

/** `bytes=a-b`, `bytes=a-`, `bytes=-n`. null = no usable range (serve it all); "bad" = unsatisfiable. */
function parseRange(header: string | null, size: number): { start: number; end: number } | "bad" | null {
  const m = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null;
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start: number;
  let end: number;
  if (m[1] === "") {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  return start >= size || start > end ? "bad" : { start, end };
}

/** The page and the media are different origins, so <video crossorigin> and <track> need CORS to read them. */
export async function serveMedia(lib: Library | null, req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    // CORS preflight (a Range header makes the request non-simple)
    return new Response(null, { status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, HEAD, OPTIONS", "access-control-allow-headers": "range" } });
  }
  const r = await respond(lib, req);
  const headers = new Headers(r.headers);
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-expose-headers", "content-range, accept-ranges, content-length");
  return new Response(r.body, { status: r.status, headers });
}

async function respond(lib: Library | null, req: Request): Promise<Response> {
  if (!lib) return reply(404);
  let url: URL;
  try {
    url = new URL(req.url);
  } catch {
    return reply(400);
  }
  const parts = url.pathname.split("/").filter(Boolean);
  // host = "chapter", path = /<id>/<kind>
  const id = parts.length === 2 && url.hostname === "chapter" && /^\d+$/.test(parts[0]!) ? Number(parts[0]) : NaN;
  const kind = KINDS.find((k) => k === parts[1]);
  if (!Number.isSafeInteger(id) || !kind) return reply(404);

  const file = lib.mediaPath(id, kind);
  if (!file) return reply(404);
  // Only files inside the open library are ever served.
  const rel = relative(resolve(lib.root), resolve(file));
  if (rel.startsWith("..") || isAbsolute(rel)) return reply(403);

  try {
    if (kind === "subtitle") {
      const body = srtToVtt(await readFile(file, "utf8"));
      return new Response(body, { headers: { "content-type": "text/vtt; charset=utf-8", "cache-control": "no-store" } });
    }
    const size = (await stat(file)).size;
    const type = TYPES[extname(file).toLowerCase()] ?? "application/octet-stream";
    const common = { "content-type": type, "accept-ranges": "bytes", "cache-control": "no-store" };
    const range = parseRange(req.headers.get("range"), size);
    if (range === "bad") return reply(416, { "content-range": `bytes */${size}` });
    if (req.method === "HEAD") return reply(200, { ...common, "content-length": String(size) });
    const [start, end] = range ? [range.start, range.end] : [0, size - 1];
    if (size === 0) return new Response(null, { status: 200, headers: { ...common, "content-length": "0" } });
    const stream = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream;
    return new Response(stream, {
      status: range ? 206 : 200,
      headers: { ...common, "content-length": String(end - start + 1), ...(range ? { "content-range": `bytes ${start}-${end}/${size}` } : {}) },
    });
  } catch {
    // the file vanished between lookup and read
    return reply(404);
  }
}
