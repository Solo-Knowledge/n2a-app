// Builds the standalone Windows package: <outRoot>/n2a-windows/{n2a.exe, ffmpeg.exe, ffprobe.exe, fonts/}.
// n2a.exe is a Node "single executable application": the Windows node.exe with the CLI bundle injected, so the
// user needs no Node install. Run after `npm install`.
//   On Windows:  npm run package:win
//   From WSL:    npm run package:win -- --node <Windows node.exe, same version as the local node> --ffmpeg <Windows ffmpeg.exe>
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { build } from "esbuild";
import ffmpegStatic from "ffmpeg-static";
import ffprobe from "ffprobe-static";
import { outRoot } from "./paths.mjs";

const { values } = parseArgs({ options: { node: { type: "string" }, ffmpeg: { type: "string" } } });
const onWindows = process.platform === "win32";
if (!onWindows && !(values.node && values.ffmpeg)) {
  console.error("package-win: ngoài Windows phải truyền --node <node.exe> và --ffmpeg <ffmpeg.exe> của Windows.");
  process.exit(1);
}
const nodeExe = values.node ?? process.execPath;
const ffmpegExe = values.ffmpeg ?? ffmpegStatic;
// ffprobe-static ships the binaries of every platform.
const ffprobeExe = onWindows ? ffprobe.path : join(dirname(ffprobe.path), "..", "..", "win32", "x64", "ffprobe.exe");
for (const p of [nodeExe, ffmpegExe, ffprobeExe]) {
  if (!p || !p.toLowerCase().endsWith(".exe")) {
    console.error(`package-win: không phải file .exe của Windows: ${p}`);
    process.exit(1);
  }
}

const work = join(outRoot, "sea");
const dir = join(outRoot, "n2a-windows");
rmSync(work, { recursive: true, force: true });
rmSync(dir, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
mkdirSync(dir, { recursive: true });

// SEA runs a CommonJS script. ffmpeg-static/ffprobe-static stay external: n2a.exe finds the .exe files beside it.
const bundle = join(work, "n2a.cjs");
await build({
  entryPoints: ["src/cli/index.ts"],
  outfile: bundle,
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node24",
  external: ["ffmpeg-static", "ffprobe-static"],
  logLevel: "warning",
});

const blob = join(work, "n2a.blob");
const config = join(work, "sea-config.json");
writeFileSync(config, JSON.stringify({ main: bundle, output: blob, disableExperimentalSEAWarning: true }));
execFileSync(process.execPath, ["--experimental-sea-config", config], { stdio: "inherit" });

const exe = join(dir, "n2a.exe");
copyFileSync(nodeExe, exe);
const postject = join("node_modules", "postject", "dist", "cli.js");
execFileSync(
  process.execPath,
  [postject, exe, "NODE_SEA_BLOB", blob, "--sentinel-fuse", "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2"],
  { stdio: "inherit" },
);
copyFileSync(ffmpegExe, join(dir, "ffmpeg.exe"));
copyFileSync(ffprobeExe, join(dir, "ffprobe.exe"));
// Font for the generated thumbnails, found next to n2a.exe (src/cli/font.ts).
cpSync("assets/fonts", join(dir, "fonts"), { recursive: true });
rmSync(work, { recursive: true, force: true });
console.log(`Windows package: ${dir}`);
