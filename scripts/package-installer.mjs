// Builds the Windows installer: dist/installer/n2a-setup-<version>-<commit>.exe (spec 3c).
//   On Windows:  npm run package:installer
// Version = package.json major.minor + N2A_BUILD_NUMBER (CI run number); N2A_COMMIT = commit sha.
// Output must stay under dist/: electron-builder.yml reads dist/app and dist/installer-stage.
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import ffmpegStatic from "ffmpeg-static";
import ffprobe from "ffprobe-static";
import { commit, version } from "./version.mjs";

if (process.env.N2A_OUT_DIR) {
  console.error("package-installer: bỏ biến N2A_OUT_DIR (electron-builder.yml đọc dist/).");
  process.exit(1);
}
const { values } = parseArgs({ options: { ffmpeg: { type: "string" }, ffprobe: { type: "string" } } });
const onWindows = process.platform === "win32";
const ffmpegExe = values.ffmpeg ?? ffmpegStatic;
const ffprobeExe = values.ffprobe ?? (onWindows ? ffprobe.path : join(dirname(ffprobe.path), "..", "..", "win32", "x64", "ffprobe.exe"));
for (const p of [ffmpegExe, ffprobeExe]) {
  if (!p || !p.toLowerCase().endsWith(".exe")) {
    console.error(`package-installer: không phải file .exe của Windows: ${p} (ngoài Windows, truyền --ffmpeg/--ffprobe)`);
    process.exit(1);
  }
}
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", shell: onWindows && cmd === "npx", ...opts });
const env = { ...process.env, N2A_VERSION: version, N2A_COMMIT: commit || "local" };

run(process.execPath, ["scripts/build-cli.mjs"], { env });
run("npx", ["electron-vite", "build"], { env });

const stage = join("dist", "installer-stage");
rmSync(stage, { recursive: true, force: true });
const res = join(stage, "resources");
mkdirSync(join(res, "tools"), { recursive: true });
mkdirSync(join(stage, "bin"), { recursive: true });
// cli.js is ESM; this package.json makes Node read it as such.
copyFileSync(join("dist", "cli", "n2a.js"), join(res, "cli.js"));
writeFileSync(join(res, "package.json"), JSON.stringify({ type: "module" }));
cpSync("assets/fonts", join(res, "fonts"), { recursive: true });
copyFileSync(ffmpegExe, join(res, "tools", "ffmpeg.exe"));
copyFileSync(ffprobeExe, join(res, "tools", "ffprobe.exe"));
copyFileSync("assets/icon.png", join(res, "icon.png"));
copyFileSync("installer/path.ps1", join(res, "path.ps1"));
run("go", ["build", "-trimpath", "-ldflags", "-s -w", "-o", join("..", "..", stage, "bin", "n2a.exe"), "."], {
  cwd: "tools/launcher",
  env: { ...process.env, GOOS: "windows", GOARCH: "amd64", CGO_ENABLED: "0" },
});

run("npx", ["electron-builder", "--win", "nsis", "--x64", "--publish", "never", `-c.extraMetadata.version=${version}`], { env });
console.log(`Installer ${version} (${commit || "local"}): dist/installer`);
