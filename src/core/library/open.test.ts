import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { readConfiguredLibrary, resolveLibraryPath, writeConfiguredLibrary } from "./config";
import { InputError, LibraryTooNew } from "./errors";
import { initLibrary, openLibrary } from "./library";
import { openDb, SCHEMA_VERSION } from "./store";
import { FONT } from "./test-helpers";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "n2a-open-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

test("a database from a newer n2a is refused and left untouched", async () => {
  const { library } = await initLibrary(join(dir, "l"));
  library.close();
  const db = openDb(join(dir, "l", "library.db"), false);
  db.run(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
  db.run("PRAGMA wal_checkpoint(TRUNCATE)");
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

test("a library from before the player was removed loses listen_positions and keeps its other data", async () => {
  const { library } = await initLibrary(join(dir, "l"));
  library.setSettings({ autoJob: false });
  library.close();
  // rebuild the state of the previous schema version: the table exists and holds a spot
  const db = openDb(join(dir, "l", "library.db"), false);
  db.run("DROP TABLE IF EXISTS listen_positions");
  db.run("CREATE TABLE listen_positions (story_id INTEGER PRIMARY KEY, chapter_id INTEGER NOT NULL, seconds REAL NOT NULL, updated_at INTEGER NOT NULL)");
  db.run("INSERT INTO listen_positions VALUES (1, 1, 12.5, 0)");
  // schema version 2: before the provider columns (migration 4) existed
  db.run("ALTER TABLE settings DROP COLUMN provider");
  db.run("ALTER TABLE stories DROP COLUMN provider");
  db.run("ALTER TABLE stories DROP COLUMN description");
  db.run("PRAGMA user_version = 2");
  db.close();
  const lib = openLibrary(join(dir, "l"));
  expect(lib.db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'listen_positions'")).toBeUndefined();
  expect(lib.getDefaults().autoJob).toBe(false);
  lib.close();
});

test("a library from before story descriptions opens with every description null", async () => {
  const { library } = await initLibrary(join(dir, "l"), { fontPath: FONT });
  const s = await library.addStory({ name: "Truyện cũ" });
  library.close();
  const db = openDb(join(dir, "l", "library.db"), false);
  db.run("ALTER TABLE stories DROP COLUMN description");
  db.run("PRAGMA user_version = 4");
  db.close();
  const lib = openLibrary(join(dir, "l"));
  try {
    expect(await lib.showStory(s.slug)).toMatchObject({ name: "Truyện cũ", description: null });
    expect(Number(lib.db.get("PRAGMA user_version")!.user_version)).toBe(SCHEMA_VERSION);
  } finally {
    lib.close();
  }
});

test("a new library has no listen_positions table", async () => {
  const { library } = await initLibrary(join(dir, "l"));
  expect(library.db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'listen_positions'")).toBeUndefined();
  library.close();
});
