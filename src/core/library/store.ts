// The only module that imports the SQLite package (node:sqlite, stable in the Node 24 used by the CLI and Electron 45).
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { existsSync } from "node:fs";
import { InputError, LibraryTooNew } from "./errors";

export type Param = SQLInputValue;
export type Row = Record<string, any>;

/** Each entry upgrades the schema by one version (`PRAGMA user_version` = index + 1). Never edit an old entry. */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    voice TEXT NOT NULL,
    rate REAL NOT NULL,
    auto_job INTEGER NOT NULL DEFAULT 1,
    queue_paused INTEGER NOT NULL DEFAULT 0,
    pause_reason TEXT
  );
  INSERT INTO settings (id, voice, rate) VALUES (1, 'vi-VN-HoaiMyNeural', 1);
  CREATE TABLE stories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    source_url TEXT,
    thumbnail_file TEXT NOT NULL,
    thumbnail_auto INTEGER NOT NULL,
    bg_file TEXT NOT NULL,
    bg_hash TEXT NOT NULL,
    bg_from_thumbnail INTEGER NOT NULL,
    voice TEXT,
    rate REAL,
    sort_order INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE chapters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    title TEXT NOT NULL,
    source_url TEXT,
    text_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    video_file TEXT,
    video_text_hash TEXT,
    video_provider TEXT,
    video_voice TEXT,
    video_rate REAL,
    video_bg_hash TEXT,
    video_duration REAL,
    video_at INTEGER,
    wanted_file TEXT,
    rename_pending INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX chapters_story ON chapters(story_id, position);
  CREATE UNIQUE INDEX chapters_url ON chapters(story_id, source_url) WHERE source_url IS NOT NULL;
  CREATE TABLE jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    status TEXT NOT NULL,
    queue_order INTEGER NOT NULL,
    closed INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    started_at INTEGER,
    finished_at INTEGER
  );
  CREATE TABLE job_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    chapter_id INTEGER REFERENCES chapters(id) ON DELETE SET NULL,
    status TEXT NOT NULL,
    progress_done INTEGER NOT NULL DEFAULT 0,
    progress_total INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    note TEXT
  );
  CREATE INDEX job_items_job ON job_items(job_id);
  CREATE INDEX job_items_chapter ON job_items(chapter_id);
  CREATE TABLE worker (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    token TEXT NOT NULL,
    pid INTEGER NOT NULL,
    start_id TEXT,
    name TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    heartbeat_at INTEGER NOT NULL
  );
  CREATE TABLE pending_deletes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    path TEXT NOT NULL UNIQUE
  );
  `,
  // Phase 3b: where each story was last listened to. No foreign key on chapter_id: deleting a chapter moves it (Library.deleteChapter).
  `
  CREATE TABLE listen_positions (
    story_id INTEGER PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE,
    chapter_id INTEGER NOT NULL,
    seconds REAL NOT NULL,
    updated_at INTEGER NOT NULL
  );
  `,
  // The in-app player was removed (spec 2026-12-01-bo-trinh-phat): its listening spots go too.
  `
  DROP TABLE IF EXISTS listen_positions;
  `,
  // A voice is a (provider, voice) pair. Old pinned voices were all Edge's. Both story columns are null or neither is.
  `
  ALTER TABLE settings ADD COLUMN provider TEXT NOT NULL DEFAULT 'edge';
  ALTER TABLE stories ADD COLUMN provider TEXT;
  UPDATE stories SET provider = 'edge' WHERE voice IS NOT NULL;
  `,
  // A story's description (spec 2026-12-03-anh-bia-ai): written by the user or summarised by AI. Null = none.
  `
  ALTER TABLE stories ADD COLUMN description TEXT;
  `,
  // Azure, Google and OpenAI were removed (spec 2026-12-03-provider-custom): their stories follow the default again
  // (own rate kept), a default on them becomes Edge's first voice. settings.notice tells the user once (Library.takeNotice).
  `
  ALTER TABLE settings ADD COLUMN notice TEXT;
  UPDATE settings SET notice = NULLIF(TRIM(
    CASE WHEN (SELECT COUNT(*) FROM stories WHERE provider IN ('azure', 'google', 'openai')) > 0
      THEN (SELECT COUNT(*) FROM stories WHERE provider IN ('azure', 'google', 'openai')) || ' truyện dùng Azure/Google/OpenAI đã chuyển về giọng mặc định.'
      ELSE '' END
    || ' ' ||
    CASE WHEN provider IN ('azure', 'google', 'openai')
      THEN 'Giọng mặc định (Azure/Google/OpenAI) đã đổi về Edge · vi-VN-HoaiMyNeural; '
        || (SELECT COUNT(*) FROM stories WHERE provider IS NULL OR provider IN ('azure', 'google', 'openai'))
        || ' truyện theo mặc định sẽ đọc bằng giọng này.'
      ELSE '' END
  ), '') WHERE id = 1;
  UPDATE stories SET provider = NULL, voice = NULL WHERE provider IN ('azure', 'google', 'openai');
  UPDATE settings SET provider = 'edge', voice = 'vi-VN-HoaiMyNeural' WHERE provider IN ('azure', 'google', 'openai');
  `,
  // Keep a chapter's voice (chunk cache) after rendering so it can be re-rendered (spec 2026-12-04-file-tam-giu-lai).
  // work_keep_hours: 0 = do not keep. chapters.work_*: snapshot of what the cache holds; NULL on old data.
  `
  ALTER TABLE settings ADD COLUMN work_keep_hours INTEGER NOT NULL DEFAULT 48;
  ALTER TABLE chapters ADD COLUMN work_text_hash TEXT;
  ALTER TABLE chapters ADD COLUMN work_provider TEXT;
  ALTER TABLE chapters ADD COLUMN work_voice TEXT;
  ALTER TABLE chapters ADD COLUMN work_rate REAL;
  ALTER TABLE chapters ADD COLUMN work_complete INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE chapters ADD COLUMN work_used_at INTEGER;
  `,
  // Hash of what else decides whether cached chunks are reused (maxChunkChars, cacheTag, chunker version). NULL = old data, unknown: the label is not lowered.
  `
  ALTER TABLE chapters ADD COLUMN work_cache_key TEXT;
  `,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export class Db {
  constructor(private readonly db: DatabaseSync) {}

  get(sql: string, ...params: Param[]): Row | undefined {
    return this.db.prepare(sql).get(...params) as Row | undefined;
  }

  all(sql: string, ...params: Param[]): Row[] {
    return this.db.prepare(sql).all(...params) as Row[];
  }

  /** Returns the id of the inserted row and the number of changed rows. */
  run(sql: string, ...params: Param[]): { id: number; changes: number } {
    const r = this.db.prepare(sql).run(...params);
    return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
  }

  /** Runs SQL that may hold several statements (migrations, PRAGMAs). */
  exec(sql: string): void {
    this.db.exec(sql);
  }

  /** A short write transaction that takes the write lock at once (BEGIN IMMEDIATE). Never await inside `fn`. */
  tx<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const r = fn();
      this.db.exec("COMMIT");
      return r;
    } catch (e) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // already rolled back
      }
      throw e;
    }
  }

  close(): void {
    this.db.close();
  }
}

function readVersion(path: string): number {
  const probe = new DatabaseSync(path, { readOnly: true });
  try {
    // another process may hold the write lock while it migrates: wait instead of failing at once (CB-04)
    probe.exec("PRAGMA busy_timeout = 5000");
    return Number((probe.prepare("PRAGMA user_version").get() as Row).user_version);
  } finally {
    probe.close();
  }
}

/**
 * Opens `<path>`; `create` makes it when missing. A database written by a newer n2a is refused before
 * anything is written to it.
 */
export function openDb(path: string, create: boolean): Db {
  const exists = existsSync(path);
  if (!exists && !create) throw new InputError(`Không tìm thấy library.db: ${path}`);
  if (exists && readVersion(path) > SCHEMA_VERSION) throw new LibraryTooNew();
  const raw = new DatabaseSync(path);
  const db = new Db(raw);
  raw.exec("PRAGMA busy_timeout = 5000");
  raw.exec("PRAGMA journal_mode = WAL");
  raw.exec("PRAGMA foreign_keys = ON");
  migrate(db, Number((db.get("PRAGMA user_version") as Row).user_version));
  return db;
}

/**
 * Applies the migrations after `knownVersion`. Each step reads `user_version` again inside its write transaction:
 * another process may have applied it between our read and our lock (two first launches at once), and a second
 * `CREATE TABLE` would fail with a raw SQLite error.
 */
export function migrate(db: Db, knownVersion: number): void {
  for (let v = knownVersion; v < MIGRATIONS.length; v++) {
    db.tx(() => {
      const now = Number((db.get("PRAGMA user_version") as Row).user_version);
      if (now >= v + 1) return; // already applied by someone else
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}
