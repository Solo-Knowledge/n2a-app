// Builds the Windows test package: <outRoot>/n2a-cli-windows/{n2a.js, ffmpeg.exe, ffprobe.exe, n2a.cmd}.
// Run after `npm run build:cli`, on Windows (it copies the Windows binaries of ffmpeg-static/ffprobe-static).
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ffmpegPath from "ffmpeg-static";
import ffprobe from "ffprobe-static";
import { cliFile, outRoot } from "./paths.mjs";

if (process.platform !== "win32") {
  console.error("package-win: chỉ chạy trên Windows (cần ffmpeg.exe/ffprobe.exe của Windows).");
  process.exit(1);
}
for (const p of [ffmpegPath, ffprobe.path]) {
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
copyFileSync(ffprobe.path, join(dir, "ffprobe.exe"));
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
