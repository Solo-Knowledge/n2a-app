import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test } from "vitest";
import { readConfiguredLibrary, resolveLibraryPath, writeConfiguredLibrary } from "./config";
import { InputError, LibraryTooNew } from "./errors";
import { initLibrary, openLibrary } from "./library";
import { SCHEMA_VERSION } from "./store";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "n2a-open-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

test("a database from a newer n2a is refused and left untouched", async () => {
  const { library } = await initLibrary(join(dir, "l"));
  library.close();
  const db = new DatabaseSync(join(dir, "l", "library.db"));
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  db.close();
  const before = await readFile(join(dir, "l", "library.db"));
  expect(() => openLibrary(join(dir, "l"))).toThrow(LibraryTooNew);
  await expect(initLibrary(join(dir, "l"))).rejects.toBeInstanceOf(LibraryTooNew);
  expect((await readFile(join(dir, "l", "library.db"))).equals(before)).toBe(true);
});

test("init on a folder that already has library.db just opens it; a non-empty folder gets a new one", async () => {
  const a = await initLibrary(join(dir, "l"));
  expect(a.created).toBe(true);
  a.library.setSettings({ autoJob: false });
  a.library.close();
  const b = await initLibrary(join(dir, "l"));
  expect(b.created).toBe(false);
  expect(b.library.getDefaults().autoJob).toBe(false);
  b.library.close();
  expect(() => openLibrary(join(dir, "nothing"))).toThrow(InputError);
});

test("library choice: flag, then N2A_LIBRARY, then the config file; a missing folder is an error", async () => {
  const env = { N2A_CONFIG_DIR: join(dir, "cfg") };
  expect(() => resolveLibraryPath(undefined, dir, env)).toThrow(InputError);
  await writeConfiguredLibrary(join(dir, "fromcfg"), env);
  expect(readConfiguredLibrary(env)).toBe(join(dir, "fromcfg"));
  expect(() => resolveLibraryPath(undefined, dir, env)).toThrow(InputError); // folder gone
  const { library } = await initLibrary(join(dir, "fromcfg"));
  library.close();
  expect(resolveLibraryPath(undefined, dir, env)).toBe(join(dir, "fromcfg"));
  await initLibrary(join(dir, "fromenv")).then((r) => r.library.close());
  expect(resolveLibraryPath(undefined, dir, { ...env, N2A_LIBRARY: join(dir, "fromenv") })).toBe(join(dir, "fromenv"));
  expect(resolveLibraryPath(join(dir, "fromcfg"), dir, { ...env, N2A_LIBRARY: join(dir, "fromenv") })).toBe(join(dir, "fromcfg"));
});
