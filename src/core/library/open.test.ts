import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { readConfiguredLibrary, writeConfiguredLibrary } from "./config";
import { InputError, LibraryTooNew, LibraryTooOld } from "./errors";
import { initLibrary, openLibrary } from "./library";
import { BASE_VERSION, migrate, openDb, SCHEMA_VERSION } from "./store";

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

test("a new library is created at schema 9 without listen_positions or settings.notice", async () => {
  const { library } = await initLibrary(join(dir, "l"));
  try {
    expect(BASE_VERSION).toBe(9);
    expect(SCHEMA_VERSION).toBe(9);
    expect(Number(library.db.get("PRAGMA user_version")!.user_version)).toBe(9);
    expect(library.db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'listen_positions'")).toBeUndefined();
    expect(library.db.all("PRAGMA table_info(settings)").map((c) => c.name)).not.toContain("notice");
  } finally {
    library.close();
  }
});

test.each([1, 5, 8])("a pre-phase-5 library (user_version %i) is refused before anything is written", async (v) => {
  const root = join(dir, "old");
  await mkdir(root);
  const path = join(root, "library.db");
  // node:sqlite may only be imported in store.ts: build the file through openDb, back to a rollback journal (no -wal),
  // with an old user_version. The same connection then holds the write lock (BEGIN IMMEDIATE): the refusal must not
  // need it nor wait for it.
  const other = openDb(path, true);
  other.exec("PRAGMA journal_mode = DELETE");
  other.exec(`PRAGMA user_version = ${v}`);
  other.exec("BEGIN IMMEDIATE");
  try {
    const before = await readFile(path);
    expect(() => openLibrary(root)).toThrow(LibraryTooOld);
    await expect(initLibrary(root)).rejects.toBeInstanceOf(LibraryTooOld);
    expect((await readFile(path)).equals(before)).toBe(true);
    expect(existsSync(`${path}-wal`)).toBe(false);
  } finally {
    other.exec("ROLLBACK");
    other.close();
  }
});

test("LibraryTooOld says the library is from an old n2a and asks for a new folder", () => {
  const e = new LibraryTooOld();
  expect(e.code).toBe("LibraryTooOld");
  expect(e.message).toBe("Thư viện này được tạo bởi bản n2a cũ và không mở được bằng bản này. Hãy chọn hoặc tạo một thư mục thư viện mới.");
});

test("migrate skips steps another process already applied (CB-04)", async () => {
  const path = join(dir, "m.db");
  const first = openDb(path, true);
  first.run("UPDATE settings SET voice = 'v-test' WHERE id = 1");
  first.close();
  const db = openDb(path, false);
  // this process read version 0 before the other one finished
  expect(() => migrate(db, 0)).not.toThrow();
  expect(Number(db.get("PRAGMA user_version")?.user_version)).toBe(SCHEMA_VERSION);
  expect(db.get("SELECT voice FROM settings WHERE id = 1")?.voice).toBe("v-test");
  expect(() => migrate(db, SCHEMA_VERSION)).not.toThrow();
  expect(Number(db.get("PRAGMA user_version")?.user_version)).toBe(SCHEMA_VERSION);
  db.close();
});

test.each([0, 8])(
  "migrate refuses a library an old n2a migrated to 1..8 after we read it (known %i), instead of a raw SQLite error",
  async (known) => {
    const path = join(dir, "race.db");
    const db = openDb(path, true);
    // an older build won the race: it created the tables and left user_version at 8 before we took the lock
    db.run("PRAGMA user_version = 8");
    expect(() => migrate(db, known)).toThrow(LibraryTooOld);
    expect(Number(db.get("PRAGMA user_version")?.user_version)).toBe(8);
    db.close();
  },
);
