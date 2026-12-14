// Thin calls into core/library for the smoke test and the e2e scripts (replaces the old CLI).
// Every function opens the library, does one thing and closes it.
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type LibraryOptions, openLibrary, registerLibrary, runQueue, type RunSummary } from "../../../src/core/library/index";
import { createDbAtStep } from "../../../src/core/library/store";
import { resolveFfmpeg } from "../../../src/core/media/ffmpeg";
import { makeMedia as makeMediaWith } from "../../../src/core/media/test-media";
import { getProvider } from "../../../src/core/providers/index";

export type Env = Record<string, string | undefined>;

const fontPath = join(dirname(fileURLToPath(import.meta.url)), "fonts", "DejaVuSans.ttf");

function libOptions(env: Env): LibraryOptions {
  return { tools: () => resolveFfmpeg({ env }), fontPath, voiceProvider: (n) => getProvider(n, env) };
}

async function withLibrary<T>(path: string, env: Env, fn: (lib: ReturnType<typeof openLibrary>) => Promise<T> | T): Promise<T> {
  const lib = openLibrary(path, libOptions(env));
  try {
    return await fn(lib);
  } finally {
    lib.close();
  }
}

export function initLibrary(path: string, env: Env): Promise<{ path: string; created: boolean }> {
  return registerLibrary(path, libOptions(env), env);
}

export function addStory(lib: string, p: { name: string; thumbnail?: string }, env: Env) {
  return withLibrary(lib, env, (l) => l.addStory(p));
}

export function addChapter(lib: string, slug: string, file: string, env: Env) {
  return withLibrary(lib, env, (l) => l.addChapter(slug, { input: file }));
}

export function status(lib: string, slug: string | undefined, env: Env) {
  return withLibrary(lib, env, (l) => l.getStatus(slug));
}

export function showStory(lib: string, slug: string, env: Env) {
  return withLibrary(lib, env, (l) => l.showStory(slug));
}

export function runFakeQueue(lib: string, env: Env): Promise<RunSummary> {
  return withLibrary(lib, env, async (l) => runQueue(l, { provider: getProvider("fake", env), tools: await resolveFfmpeg({ env }) }));
}

export function setSettings(lib: string, p: { autoJob?: boolean; workKeepHours?: number }, env: Env) {
  return withLibrary(lib, env, (l) => l.setSettings(p));
}

export function deleteStory(lib: string, slug: string, env: Env) {
  return withLibrary(lib, env, (l) => l.deleteStory(slug));
}

export function deleteChapter(lib: string, id: number, env: Env) {
  return withLibrary(lib, env, (l) => l.deleteChapter(id));
}

export function createJob(lib: string, p: { story?: string; chapters?: number[]; missing?: boolean; range?: { from: number; to: number } }, env: Env) {
  return withLibrary(lib, env, (l) => l.createJob(p));
}

/** A small media file made by ffmpeg's lavfi sources (`video: false` = audio only), for the video e2e flow. */
export async function makeMedia(path: string, o: Parameters<typeof makeMediaWith>[2], env: Env): Promise<void> {
  await makeMediaWith(await resolveFfmpeg({ env }), path, o);
}

/** A library folder as the phase-5 n2a left it (schema 9) with one story and one chapter that has audio; closed. */
export function makeV9Library(root: string): void {
  mkdirSync(root, { recursive: true });
  const db = createDbAtStep(join(root, "library.db"), 1, false);
  try {
    db.run("INSERT INTO stories (slug, name, source_url, thumbnail_file, thumbnail_auto, sort_order, created_at) VALUES ('t', 'Truyện', 'https://example.test/t/', 'thumbnail.png', 1, 1, 1)");
    db.run("INSERT INTO chapters (story_id, position, title, text_hash, created_at, updated_at, audio_file) VALUES (1, 1, 'Một', 'abc', 1, 1, '00001 - Một')");
  } finally {
    db.close();
  }
}

/** Opens the library (this migrates an older one) and reads back what the v9 -> v10 check needs. */
export function v10Facts(lib: string, env: Env) {
  return withLibrary(lib, env, (l) => ({
    userVersion: Number(l.db.get("PRAGMA user_version")!.user_version),
    story: l.db.get("SELECT slug, name, source_url, source, toc_done, auto_check FROM stories"),
    chapter: l.db.get("SELECT title, text_hash, audio_file, fetch_state FROM chapters"),
  }));
}
