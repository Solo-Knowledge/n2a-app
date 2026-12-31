// Shared by the library tests: a temp library, the fake provider, real ffmpeg.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type FfmpegTools, resolveFfmpeg } from "../media/ffmpeg";
import { FakeProvider, type FakeOptions } from "../providers/fake";
import { initLibrary, Library, type LibraryOptions } from "./library";
import { createDbAtStep, type Db } from "./store";
import { runQueue, type QueueEvent, type RunOptions, type RunSummary } from "./worker";

export const FONT = resolve(__dirname, "../../../assets/fonts/DejaVuSans.ttf");

let tools: Promise<FfmpegTools> | undefined;
export const getTools = () => (tools ??= resolveFfmpeg());

export type Ctx = { dir: string; lib: Library; cleanup: () => Promise<void> };

export async function makeLibrary(o: LibraryOptions = {}): Promise<Ctx> {
  const dir = await mkdtemp(join(tmpdir(), "n2a-lib-"));
  const root = join(dir, "lib");
  const { library } = await initLibrary(root, {
    tools: getTools,
    fontPath: FONT,
    voiceProvider: () => new FakeProvider(),
    ...o,
  });
  return {
    dir,
    lib: library,
    cleanup: async () => {
      library.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

export async function textFile(dir: string, name: string, body: string): Promise<string> {
  const p = join(dir, name);
  await writeFile(p, body, "utf8");
  return p;
}

export const chapterText = (n: number, extra = "") => `Chương ${n}: Khởi đầu\n\nĐây là nội dung của chương số ${n}. ${extra}Trời hôm nay rất đẹp.\n`;

export async function run(
  lib: Library,
  fake: FakeOptions | FakeProvider = {},
  o: Partial<RunOptions> = {},
): Promise<{ summary: RunSummary; events: QueueEvent[]; provider: FakeProvider }> {
  const provider = fake instanceof FakeProvider ? fake : new FakeProvider(fake);
  const events: QueueEvent[] = [];
  const summary = await runQueue(lib, {
    // `providerFor` in `o` picks the provider per chapter instead of one provider for all of them
    ...(o.providerFor ? {} : { provider }),
    tools: await getTools(),
    onEvent: (e) => events.push(e),
    convert: { backoffMs: 0, sleep: async () => {} },
    pollMs: 50,
    ...o,
  });
  return { summary, events, provider };
}

/** A library folder as the phase-5 n2a left it: schema 9 (the first migration only), closed. `seed` fills it through the Db wrapper. */
export async function makeV9Library(root: string, seed?: (db: Db) => void, o: { wal?: boolean } = {}): Promise<void> {
  await mkdir(root, { recursive: true });
  const db = createDbAtStep(join(root, "library.db"), 1, o.wal ?? false);
  try {
    seed?.(db);
    if (o.wal) db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
}

/** A library folder as phase 6a left it: schema 10 (steps 1 and 2 of the migrations), closed. */
export async function makeV10Library(root: string, seed?: (db: Db) => void, o: { wal?: boolean } = {}): Promise<void> {
  await mkdir(root, { recursive: true });
  const db = createDbAtStep(join(root, "library.db"), 2, o.wal ?? false);
  try {
    seed?.(db);
    if (o.wal) db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
}

/** A library folder as phase 6b left it: schema 11 (steps 1 to 3 of the migrations), closed. */
export async function makeV11Library(root: string, seed?: (db: Db) => void, o: { wal?: boolean } = {}): Promise<void> {
  await mkdir(root, { recursive: true });
  const db = createDbAtStep(join(root, "library.db"), 3, o.wal ?? false);
  try {
    seed?.(db);
    if (o.wal) db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
}

/** A library folder as the reading-editor release left it: schema 13 (steps 1 to 5 of the migrations), closed. */
export async function makeV13Library(root: string, seed?: (db: Db) => void, o: { wal?: boolean } = {}): Promise<void> {
  await mkdir(root, { recursive: true });
  const db = createDbAtStep(join(root, "library.db"), 5, o.wal ?? false);
  try {
    seed?.(db);
    if (o.wal) db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
}

/** A library folder as the first text-rules release left it: schema 14 (steps 1 to 6 of the migrations), closed. */
export async function makeV14Library(root: string, seed?: (db: Db) => void, o: { wal?: boolean } = {}): Promise<void> {
  await mkdir(root, { recursive: true });
  const db = createDbAtStep(join(root, "library.db"), 6, o.wal ?? false);
  try {
    seed?.(db);
    if (o.wal) db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
}

/** A library folder as the shared-rules release left it: schema 15 (steps 1 to 7 of the migrations), closed. */
export async function makeV15Library(root: string, seed?: (db: Db) => void, o: { wal?: boolean } = {}): Promise<void> {
  await mkdir(root, { recursive: true });
  const db = createDbAtStep(join(root, "library.db"), 7, o.wal ?? false);
  try {
    seed?.(db);
    if (o.wal) db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
}

/** A library folder as the AI-proposals release left it: schema 16 (steps 1 to 8 of the migrations), closed. */
export async function makeV16Library(root: string, seed?: (db: Db) => void, o: { wal?: boolean } = {}): Promise<void> {
  await mkdir(root, { recursive: true });
  const db = createDbAtStep(join(root, "library.db"), 8, o.wal ?? false);
  try {
    seed?.(db);
    if (o.wal) db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
}
