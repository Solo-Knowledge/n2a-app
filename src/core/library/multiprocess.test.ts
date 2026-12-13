// Two real processes on one library (review 2026-12-04, 5.3.4). The child is bundled with esbuild because Node cannot
// resolve the extensionless imports of src/ by itself.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { initLibrary } from "./library";
import { openDb, SCHEMA_VERSION } from "./store";
import { FONT } from "./test-helpers";

const exec = promisify(execFile);
// Inside the repo so bundled packages resolve; one folder per process, because two vitest runs at once (two terminals,
// two sessions) would otherwise delete each other's child.mjs in afterAll.
const cacheDir = resolve("node_modules", ".cache", `n2a-multiprocess-${process.pid}`);
const childFile = join(cacheDir, "child.mjs");
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "n2a-mp-"));
  mkdirSync(cacheDir, { recursive: true });
  await build({
    entryPoints: [resolve(__dirname, "multiprocess-child.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
    outfile: childFile,
    logLevel: "silent",
  });
}, 60_000);
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(cacheDir, { recursive: true, force: true });
});

type Out = { removed?: number; freedBytes?: number; ok?: boolean; error?: string };
async function child(mode: "sweep" | "open", lib: string): Promise<Out> {
  try {
    const { stdout } = await exec(process.execPath, [childFile, mode, lib], { timeout: 50_000 });
    return JSON.parse(stdout.trim().split("\n").at(-1)!) as Out;
  } catch (e) {
    const out = (e as { stdout?: string }).stdout?.trim().split("\n").at(-1);
    return out ? (JSON.parse(out) as Out) : { error: (e as Error).message };
  }
}

describe("two processes, one library", { timeout: 60_000 }, () => {
  test("two sweeps at once remove each expired cache exactly once", async () => {
    const path = join(root, "sweep");
    const { library } = await initLibrary(path, { fontPath: FONT });
    library.setSettings({ autoJob: false });
    const s = await library.addStory({ name: "Truyện" });
    for (let n = 1; n <= 6; n++) {
      const file = join(root, `c${n}.txt`);
      writeFileSync(file, `Chương ${n}: Mở đầu\n\nNội dung số ${n}. Gió thổi.\n`);
      const { id } = await library.addChapter(s.slug, { input: file });
      mkdirSync(join(library.workDir(id), "abc"), { recursive: true });
      writeFileSync(join(library.workDir(id), "abc", "0.mp3"), "x".repeat(100));
      library.db.run("UPDATE chapters SET work_used_at = 1 WHERE id = ?", id);
    }
    library.close();
    const [a, b] = await Promise.all([child("sweep", path), child("sweep", path)]);
    expect(a.error).toBeUndefined();
    expect(b.error).toBeUndefined();
    expect(a.removed! + b.removed!).toBe(6);
    expect(a.freedBytes! + b.freedBytes!).toBe(600);
    expect(existsSync(join(path, ".work", "1"))).toBe(false);
  });

  // CB-04: `migrate` reads user_version again inside the write transaction, so a second process skips what the first applied.
  // A library from before phase 5 is refused, so the race is two processes building the schema of an empty library.db.
  test("two processes migrating the same empty library at once both succeed (CB-04)", async () => {
    for (let i = 0; i < 40; i++) {
      const path = join(root, `mig${i}`);
      const { library } = await initLibrary(path, { fontPath: FONT });
      library.close();
      const dbPath = join(path, "library.db");
      for (const f of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) rmSync(f, { force: true });
      writeFileSync(dbPath, "");
      const [a, b] = await Promise.all([child("open", path), child("open", path)]);
      expect([a.error, b.error]).toEqual([undefined, undefined]);
      const db = openDb(dbPath, false);
      expect(Number(db.get("PRAGMA user_version")?.user_version)).toBe(SCHEMA_VERSION);
      db.close();
    }
  });
});
