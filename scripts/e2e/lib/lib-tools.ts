// Thin calls into core/library for the smoke test and the e2e scripts (replaces the old CLI).
// Every function opens the library, does one thing and closes it.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type LibraryOptions, openLibrary, registerLibrary, runQueue, type RunSummary } from "../../../src/core/library/index";
import { resolveFfmpeg } from "../../../src/core/media/ffmpeg";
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

export function createJob(lib: string, p: { story?: string; chapters?: number[]; missing?: boolean; range?: { from: number; to: number } }, env: Env) {
  return withLibrary(lib, env, (l) => l.createJob(p));
}
