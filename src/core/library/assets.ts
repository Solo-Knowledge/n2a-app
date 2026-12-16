// The asset store (spec phase 7a, 4.1): source videos and background sounds, normalized once so the video job can join them.
// Files live in <library>/_assets/<kind>/<id>.<ext>; every write goes to <id>.part.<ext> first and is renamed when done.
import { existsSync, readdirSync, rmSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { FfmpegError, type FfmpegTools } from "../media/ffmpeg";
import { AssetInvalid, normalizeSound, normalizeVideo } from "../media/video";
import { InputError } from "./errors";
import type { Library } from "./library";

export type AssetKind = "video" | "sound";
export type AssetState = "cho" | "dang-xu-ly" | "san-sang" | "loi";
export type Asset = { id: number; kind: AssetKind; name: string; state: AssetState; durationS: number | null; error: string | null; progress: number | null };
export type AssetEvent =
  | { event: "asset-progress"; id: number; progress: number }
  | { event: "asset-done"; id: number }
  | { event: "asset-failed"; id: number; error: string };

export const ASSET_NAME_MAX = 120;
const EXT: Record<AssetKind, string> = { video: "mp4", sound: "m4a" };
const KINDS: AssetKind[] = ["video", "sound"];
const UNFINISHED_JOB = ["cho", "dang-chay", "tam-dung"];

/** Progress of the rows being prepared; memory only, per library object. */
const progressOf = new WeakMap<Library, Map<number, number>>();
const preparing = new WeakSet<Library>();

export const assetDir = (lib: Library, kind: AssetKind) => join(lib.root, "_assets", kind);
/** Path relative to the library, as stored in pending_deletes. */
export const assetRel = (kind: AssetKind, file: string) => join("_assets", kind, file);

function toAsset(lib: Library, r: Record<string, any>): Asset {
  const progress = r.state === "dang-xu-ly" ? (progressOf.get(lib)?.get(r.id) ?? 0) : null;
  return { id: r.id, kind: r.kind, name: r.name, state: r.state, durationS: r.duration ?? null, error: r.error ?? null, progress };
}

export function addAssets(lib: Library, kind: AssetKind, paths: string[]): Asset[] {
  const abs = paths.map((p) => resolve(p));
  for (const p of abs) if (!existsSync(p)) throw new InputError(`Không tìm thấy file: ${p}`);
  return lib.db.tx(() =>
    abs.map((p) => {
      const name = [...basename(p, extname(p)).normalize("NFC").trim()].slice(0, ASSET_NAME_MAX).join("") || "tài nguyên";
      const id = lib.db.run("INSERT INTO assets (kind, name, state, src_path, added_at) VALUES (?, ?, 'cho', ?, ?)", kind, name, p, lib.now()).id;
      return toAsset(lib, lib.db.get("SELECT * FROM assets WHERE id = ?", id)!);
    }),
  );
}

export function listAssets(lib: Library, kind?: AssetKind): Asset[] {
  const rows = kind ? lib.db.all("SELECT * FROM assets WHERE kind = ? ORDER BY added_at, id", kind) : lib.db.all("SELECT * FROM assets ORDER BY added_at, id");
  return rows.map((r) => toAsset(lib, r));
}

function assetRow(lib: Library, id: number) {
  const r = lib.db.get("SELECT * FROM assets WHERE id = ?", id);
  if (!r) throw new InputError("Không tìm thấy tài nguyên.");
  return r;
}

export function renameAsset(lib: Library, id: number, name: string): void {
  const n = name.normalize("NFC").trim();
  if (n === "") throw new InputError("Tên không được để trống.");
  if ([...n].length > ASSET_NAME_MAX) throw new InputError(`Tên dài tối đa ${ASSET_NAME_MAX} ký tự.`);
  assetRow(lib, id);
  lib.db.run("UPDATE assets SET name = ? WHERE id = ?", n, id);
}

/** Asset id → id of the unfinished video job that mixes it. */
export function assetsInUse(lib: Library): Map<number, number> {
  const out = new Map<number, number>();
  const marks = UNFINISHED_JOB.map(() => "?").join(",");
  const rows = lib.db.all(`SELECT v.job_id, v.mix FROM video_jobs v JOIN jobs j ON j.id = v.job_id WHERE j.status IN (${marks}) ORDER BY v.job_id`, ...UNFINISHED_JOB);
  for (const r of rows) {
    let mix: { videos?: unknown; sounds?: unknown };
    try {
      mix = JSON.parse(r.mix as string);
    } catch {
      continue;
    }
    for (const list of [mix.videos, mix.sounds]) {
      if (Array.isArray(list)) for (const id of list) if (typeof id === "number" && !out.has(id)) out.set(id, r.job_id as number);
    }
  }
  return out;
}

export async function removeAsset(lib: Library, id: number): Promise<void> {
  const r = assetRow(lib, id);
  const job = assetsInUse(lib).get(id);
  if (job !== undefined) throw new InputError(`Đang được dùng bởi job video #${job}. Huỷ job đó trước.`);
  lib.db.run("DELETE FROM assets WHERE id = ?", id);
  progressOf.get(lib)?.delete(id);
  const kind = r.kind as AssetKind;
  if (!r.file) return;
  const rel = assetRel(kind, r.file as string);
  try {
    await lib.doRm(join(lib.root, rel));
  } catch {
    lib.db.run("INSERT OR IGNORE INTO pending_deletes (path) VALUES (?)", rel);
  }
}

/** `loi` → `cho`; a no-op in any other state. */
export function retryAsset(lib: Library, id: number): void {
  const r = assetRow(lib, id);
  if (r.state !== "loi") return;
  if (!r.src_path) throw new InputError("Không còn file gốc, hãy thêm lại.");
  lib.db.run("UPDATE assets SET state = 'cho', error = NULL WHERE id = ? AND state = 'loi'", id);
}

/** After a crash: rows left `dang-xu-ly` go back to `cho` and every `.part.*` in the store is removed. Synchronous (the library is opening). */
export function resetInterruptedAssets(lib: Library): void {
  lib.db.run("UPDATE assets SET state = 'cho' WHERE state = 'dang-xu-ly'");
  sweepAssetParts(lib);
}

/** Removes every `_assets/<kind>/*.part.*`, except those of a row that is `dang-xu-ly` right now (another process may be preparing it). */
export function sweepAssetParts(lib: Library): void {
  if (preparing.has(lib)) return; // a running prep owns its `.part.*`
  const busy = new Set(lib.db.all("SELECT id FROM assets WHERE state = 'dang-xu-ly'").map((r) => `${r.id}`));
  for (const kind of KINDS) {
    let names: string[];
    try {
      names = readdirSync(assetDir(lib, kind));
    } catch {
      continue;
    }
    for (const n of names) if (/\.part\./.test(n) && !busy.has(n.split(".")[0]!)) rmSync(join(assetDir(lib, kind), n), { force: true });
  }
}

/** Prepares the `cho` rows one by one (by id) until none is left or `signal` aborts. An abort leaves the row `dang-xu-ly`. Callers must serialize calls (one run at a time per library). */
export async function runAssetPrep(lib: Library, o: { tools: FfmpegTools; signal?: AbortSignal; onEvent?: (e: AssetEvent) => void }): Promise<void> {
  const progress = progressOf.get(lib) ?? new Map<number, number>();
  progressOf.set(lib, progress);
  preparing.add(lib);
  try {
    await prepLoop(lib, o, progress);
  } finally {
    preparing.delete(lib);
  }
}

/** A short Vietnamese reason for an error that is neither a bad file nor ffmpeg (no raw path or English text). */
function saveError(e: unknown): string {
  const code = (e as { code?: unknown } | null)?.code;
  if (code === "ENOSPC") return "Không lưu được file đã chuẩn hoá: ổ đĩa đầy.";
  if (code === "EPERM" || code === "EACCES") return "Không lưu được file đã chuẩn hoá: không có quyền ghi.";
  if (code === "EBUSY") return "Không lưu được file đã chuẩn hoá: file đang bị chương trình khác giữ.";
  return "Không lưu được file đã chuẩn hoá.";
}

async function prepLoop(lib: Library, o: { tools: FfmpegTools; signal?: AbortSignal; onEvent?: (e: AssetEvent) => void }, progress: Map<number, number>): Promise<void> {
  for (;;) {
    if (o.signal?.aborted) return;
    const r = lib.db.get("SELECT * FROM assets WHERE state = 'cho' ORDER BY id LIMIT 1");
    if (!r) return;
    const id = r.id as number;
    const kind = r.kind as AssetKind;
    if (lib.db.run("UPDATE assets SET state = 'dang-xu-ly', error = NULL WHERE id = ? AND state = 'cho'", id).changes === 0) continue;
    progress.set(id, 0);
    const fail = (error: string) => {
      lib.db.run("UPDATE assets SET state = 'loi', error = ? WHERE id = ?", error, id);
      o.onEvent?.({ event: "asset-failed", id, error });
    };
    const src = r.src_path as string | null;
    if (!src || !existsSync(src)) {
      fail("Không tìm thấy file gốc");
      progress.delete(id);
      continue;
    }
    const dir = assetDir(lib, kind);
    const ext = EXT[kind];
    const part = join(dir, `${id}.part.${ext}`);
    const file = `${id}.${ext}`;
    let renamed = false;
    let saved = false;
    try {
      await mkdir(dir, { recursive: true });
      const onProgress = (done: number, total: number) => {
        const p = total > 0 ? Math.min(1, done / total) : 0;
        progress.set(id, p);
        o.onEvent?.({ event: "asset-progress", id, progress: p });
      };
      const run = kind === "video" ? normalizeVideo : normalizeSound;
      const { durationS } = await run(o.tools, { input: src, output: part, onProgress }, o.signal);
      await lib.doRename(part, join(dir, file));
      renamed = true;
      const marked = lib.db.run("UPDATE assets SET state = 'san-sang', file = ?, duration = ?, src_path = NULL, error = NULL WHERE id = ?", file, durationS, id);
      progress.delete(id);
      saved = marked.changes > 0;
      if (marked.changes === 0) {
        // The row was removed while ffmpeg ran: the final file would be an orphan.
        await rm(join(dir, file), { force: true }).catch(() => {});
        continue;
      }
      o.onEvent?.({ event: "asset-done", id });
    } catch (e) {
      if (saved) continue; // only the asset-done listener threw: the asset is ready and keeps its file
      await rm(part, { force: true }).catch(() => {});
      // A failure after the rename (the DB write): the final file has no row pointing at it.
      if (renamed) await rm(join(dir, file), { force: true }).catch(() => {});
      if (o.signal?.aborted) return; // the row stays `dang-xu-ly`; the next opening resets it
      progress.delete(id);
      if (e instanceof AssetInvalid) fail(e.message);
      else if (e instanceof FfmpegError) fail("Không đọc được file.");
      // A disk error (full, locked, no permission) must not leave the row dang-xu-ly with no retry, nor stop the others.
      else fail(saveError(e));
    }
  }
}
