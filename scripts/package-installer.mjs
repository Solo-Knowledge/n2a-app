// Builds the Windows installer: dist/installer/n2a-setup-<version>-<commit>.exe (spec 3c),
// and the same app as a zip to run without installing: dist/installer/n2a-portable-<version>-<commit>.zip.
//   On Windows:  npm run package:installer
// Version = package.json major.minor + N2A_BUILD_NUMBER (CI run number); N2A_COMMIT = commit sha.
// Output must stay under dist/: electron-builder.yml reads dist/app and dist/installer-stage.
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, rmSync } from "node:fs";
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

run("npx", ["electron-vite", "build"], { env });

const stage = join("dist", "installer-stage");
rmSync(stage, { recursive: true, force: true });
const res = join(stage, "resources");
mkdirSync(join(res, "tools"), { recursive: true });
cpSync("assets/fonts", join(res, "fonts"), { recursive: true });
copyFileSync(ffmpegExe, join(res, "tools", "ffmpeg.exe"));
copyFileSync(ffprobeExe, join(res, "tools", "ffprobe.exe"));
copyFileSync("assets/icon.png", join(res, "icon.png"));

// The commit goes into the file names here: electron-builder's macros allow no digit in a name, so ${env.N2A_COMMIT} cannot.
const build = `${version}-${commit || "local"}`;
run("npx", ["electron-builder", "--win", "nsis", "zip", "--x64", "--publish", "never", `-c.extraMetadata.version=${version}`, `-c.nsis.artifactName=n2a-setup-${build}.exe`, `-c.win.artifactName=n2a-portable-${build}.zip`], { env });
console.log(`Installer ${version} (${commit || "local"}): dist/installer`);
