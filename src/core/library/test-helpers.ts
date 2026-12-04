// Shared by the library tests: a temp library, the fake provider, real ffmpeg.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type FfmpegTools, resolveFfmpeg } from "../media/ffmpeg";
import { FakeProvider, type FakeOptions } from "../providers/fake";
import { initLibrary, Library, type LibraryOptions } from "./library";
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

/** Undoes the work-cache migration (spec 2026-12-04-file-tam-giu-lai) on a raw db, for tests that rebuild an older schema. */
export function dropWorkColumns(db: { run(sql: string): unknown }): void {
  for (const c of ["work_text_hash", "work_provider", "work_voice", "work_rate", "work_complete", "work_used_at", "work_cache_key"]) db.run(`ALTER TABLE chapters DROP COLUMN ${c}`);
  db.run("ALTER TABLE settings DROP COLUMN work_keep_hours");
}
