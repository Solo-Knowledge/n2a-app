// Runs the built CLI with plain Node and checks its output bytes as UTF-8 (catches Windows code-page mangling).
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import ffmpegStatic from "ffmpeg-static";
import ffprobeStatic from "ffprobe-static";
import { cliFile as cliFileRel } from "./paths.mjs";
import { version as buildVersion } from "./version.mjs";

const cliFile = resolve(cliFileRel);

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const HELP_LINE = "chuyển tiểu thuyết tiếng Việt thành sách nói";

function runCli(...args) {
  return execFileSync(process.execPath, [cliFile, ...args]).toString("utf8");
}

let failed = false;
function expectThat(name, ok, expected, actual) {
  if (ok) return;
  failed = true;
  console.error(`smoke FAIL ${name}\n  mong đợi: ${JSON.stringify(expected)}\n  nhận được: ${JSON.stringify(actual)}`);
}

const version = runCli("--version").trim();
const wantVersion = buildVersion;
expectThat("--version", version === wantVersion || version.startsWith(`${wantVersion} (`), wantVersion, version);

const help = runCli("--help");
expectThat("--help", help.includes(HELP_LINE), HELP_LINE, help);

const voices = runCli("voices", "--provider", "fake", "--lang", "vi");
expectThat("voices", voices === "fake-vi\t-\tFake Vietnamese\n", "fake-vi\t-\tFake Vietnamese\n", voices);

// Library round trip with the fake provider: init → story → chapter → run → status.
{
  const dir = mkdtempSync(join(tmpdir(), "n2a-smoke-"));
  const lib = join(dir, "lib");
  // The bundle may sit outside the repo (N2A_OUT_DIR), where it cannot find the npm ffmpeg: pass the paths.
  const env = { ...process.env, N2A_CONFIG_DIR: join(dir, "cfg"), N2A_FFMPEG: ffmpegStatic, N2A_FFPROBE: ffprobeStatic.path };
  const cli = (...args) => JSON.parse(execFileSync(process.execPath, [cliFile, ...args, "--json"], { env, cwd: dir }).toString("utf8").trim().split("\n").at(-1));
  try {
    cli("library", "init", lib);
    const story = cli("story", "add", "--name", "Truyện thử");
    writeFileSync(join(dir, "c1.txt"), "Chương 1: Mở đầu\n\nGió thổi rất nhẹ.\n", "utf8");
    cli("chapter", "add", story.slug, "c1.txt");
    const done = cli("run", "--provider", "fake");
    expectThat("run", done.event === "stopped" && done.done === 1, "1 chương xong", done);
    const status = cli("status");
    expectThat("status", status.stories[0].chapters[0].state === "co-video", "co-video", status);
    const thumb = join(lib, story.slug, story.thumbnail);
    expectThat("thumbnail", existsSync(thumb), "có file thumbnail", thumb);
  } catch (e) {
    failed = true;
    console.error(`smoke FAIL library: ${e.message}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (failed) process.exit(1);
console.log("smoke OK");
