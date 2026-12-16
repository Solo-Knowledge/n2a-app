// Library round trip with the fake provider, calling core/library through the bundled lib-tools.
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ffmpegStatic from "ffmpeg-static";
import ffprobeStatic from "ffprobe-static";
import { libToolsFile, outRoot } from "./paths.mjs";

process.env.N2A_FFMPEG = ffmpegStatic;
process.env.N2A_FFPROBE = ffprobeStatic.path;

let failed = false;
function expectThat(name, ok, expected, actual) {
  if (ok) return;
  failed = true;
  console.error(`smoke FAIL ${name}\n  mong đợi: ${JSON.stringify(expected)}\n  nhận được: ${JSON.stringify(actual)}`);
}

const dir = mkdtempSync(join(tmpdir(), "n2a-smoke-"));
const lib = join(dir, "lib");
const env = { ...process.env, N2A_CONFIG_DIR: join(dir, "cfg") };
try {
  const t = await import(pathToFileURL(resolve(libToolsFile)).href);
  await t.initLibrary(lib, env);
  const story = await t.addStory(lib, { name: "Truyện thử" }, env);
  writeFileSync(join(dir, "c1.txt"), "Chương 1: Mở đầu\n\nGió thổi rất nhẹ.\n", "utf8");
  await t.addChapter(lib, story.slug, join(dir, "c1.txt"), env);
  const done = await t.runFakeQueue(lib, env);
  expectThat("run", done.done === 1, "1 chương xong", done);
  const st = await t.status(lib, undefined, env);
  expectThat("status", st.stories[0].chapters[0].state === "co-audio", "co-audio", st);
  const out = existsSync(join(lib, story.slug, "out")) ? readdirSync(join(lib, story.slug, "out")) : [];
  expectThat("out", out.some((n) => n.endsWith(".mp3")) && out.some((n) => n.endsWith(".srt")), ".mp3 + .srt trong out/", out);
  expectThat("thumbnail", existsSync(join(lib, story.slug, story.thumbnail)), "có file thumbnail", story.thumbnail);
  // A phase-5 library (schema 9) is lifted to 12 with its data intact.
  const old = join(dir, "v9");
  t.makeV9Library(old);
  const f = await t.v10Facts(old, env);
  expectThat("nâng 9 → 12", f.userVersion === 12, 12, f.userVersion);
  expectThat("nâng 9 → 12: truyện", f.story?.name === "Truyện" && f.story.source === null && f.story.toc_done === 0 && f.story.auto_check === 1, "truyện còn nguyên", f.story);
  expectThat("nâng 9 → 12: chương", f.chapter?.text_hash === "abc" && f.chapter.audio_file === "00001 - Một" && f.chapter.fetch_state === null, "chương còn nguyên", f.chapter);
} catch (e) {
  failed = true;
  console.error(`smoke FAIL library: ${e.message}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
for (const f of ["app/main/index.js", "app/preload/index.cjs", "app/renderer/index.html"])
  expectThat(`bundle ${f}`, existsSync(join(outRoot, f)), "có file", f);

if (failed) process.exit(1);
console.log("smoke OK");
