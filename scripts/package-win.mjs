// Builds the Windows test package: <outRoot>/n2a-cli-windows/{n2a.js, ffmpeg.exe, ffprobe.exe, n2a.cmd}.
// Run after `npm run build:cli`. On Windows it copies the Windows binaries of ffmpeg-static/ffprobe-static.
// Elsewhere (e.g. WSL), pass `--ffmpeg <path to a Windows ffmpeg.exe>`; ffprobe.exe comes from ffprobe-static,
// which ships every platform's binary.
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import ffmpegStatic from "ffmpeg-static";
import ffprobe from "ffprobe-static";
import { cliFile, outRoot } from "./paths.mjs";

const { values } = parseArgs({ options: { ffmpeg: { type: "string" } } });
if (process.platform !== "win32" && !values.ffmpeg) {
  console.error("package-win: ngoài Windows phải truyền --ffmpeg <đường dẫn ffmpeg.exe của Windows>.");
  process.exit(1);
}
const ffmpegPath = values.ffmpeg ?? ffmpegStatic;
const ffprobePath =
  process.platform === "win32" ? ffprobe.path : join(dirname(ffprobe.path), "..", "..", "win32", "x64", "ffprobe.exe");
for (const p of [ffmpegPath, ffprobePath]) {
  if (!p || !p.toLowerCase().endsWith(".exe")) {
    console.error(`package-win: không tìm thấy binary Windows: ${p}`);
    process.exit(1);
  }
}

const dir = join(outRoot, "n2a-cli-windows");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
copyFileSync(cliFile, join(dir, "n2a.js"));
copyFileSync(ffmpegPath, join(dir, "ffmpeg.exe"));
copyFileSync(ffprobePath, join(dir, "ffprobe.exe"));
const cmd = [
  "@echo off",
  "setlocal",
  'if not defined N2A_FFMPEG set "N2A_FFMPEG=%~dp0ffmpeg.exe"',
  'if not defined N2A_FFPROBE set "N2A_FFPROBE=%~dp0ffprobe.exe"',
  'node "%~dp0n2a.js" %*',
  "exit /b %ERRORLEVEL%",
  "",
].join("\r\n");
writeFileSync(join(dir, "n2a.cmd"), cmd);
console.log(`Windows package: ${dir}`);
