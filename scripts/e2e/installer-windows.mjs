// Real Windows installer check (phase 3c', run by .github/workflows/installer.yml on windows-latest).
//   node scripts/e2e/installer-windows.mjs <old-setup.exe> <old-version> <new-setup.exe> <new-version> <portable.zip>
// Needs `npm run build:e2e-tools` first (the library is set up through lib-tools, like a user would through the app).
// Steps: silent per-user install of the old build → layout, shortcuts, PATH, version → the installed app runs one chapter
// by itself into out\ as .mp3 + .srt (fake voice, ffmpeg from resources\tools, runAsNode off) → a second copy exits → install the new build over it
// (data kept, version goes up) → real self-update: the old build is installed again, its app-update.yml points at a local server
// that serves latest.yml + the new setup, the "Cập nhật" button is clicked over CDP and the app must come back as the new version
// → silent uninstall (app gone, library and %APPDATA%\n2a kept, PATH untouched)
// → the portable zip, unpacked in a folder of its own, runs a second chapter with nothing installed.
// Not covered here (no desktop session to drive): the tray, the "delete settings?" box (silent uninstall skips it), a reboot mid-run.
import { execFileSync, spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { libToolsFile } from "../paths.mjs";

if (process.platform !== "win32") {
  console.error("installer-windows: chỉ chạy trên Windows.");
  process.exit(1);
}
const [oldSetup, oldVersion, newSetup, newVersion, portableZip] = process.argv.slice(2);
if (!portableZip) {
  console.error("Dùng: node scripts/e2e/installer-windows.mjs <old-setup.exe> <old-version> <new-setup.exe> <new-version> <portable.zip>");
  process.exit(1);
}

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "ok  " : "FAIL"} ${m}`);
  if (!c) failed++;
  return c;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (cmd) => execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", cmd], { encoding: "utf8" }).trim();
const userPath = () => ps("[Environment]::GetEnvironmentVariable('Path', 'User')");
const displayVersion = () =>
  ps("Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'n2a*' } | ForEach-Object { $_.DisplayVersion }");
const RUN_KEY = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const APPROVED_KEY = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run";
/** The command Windows runs at login for n2a, "" when there is none. */
const startupCommand = () => ps(`(Get-ItemProperty '${RUN_KEY}' -ErrorAction SilentlyContinue).n2a`);
const running = () => ps("@(Get-Process -Name n2a -ErrorAction SilentlyContinue).Count") !== "0";
const killApp = async () => {
  try {
    execFileSync("taskkill", ["/IM", "n2a.exe", "/F", "/T"], { stdio: "ignore" });
  } catch {
    // not running
  }
  for (let i = 0; i < 40 && running(); i++) await sleep(250);
};
const install = (setup) => execFileSync(resolve(setup), ["/S"], { stdio: "inherit" });

const installDir = join(process.env.LOCALAPPDATA, "Programs", "n2a");
const exe = join(installDir, "n2a.exe");
const startMenu = join(process.env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs", "n2a.lnk");
const configJson = join(process.env.APPDATA, "n2a", "config.json");
const lib = join(process.env.USERPROFILE, "n2a-ci-thu-vien");
// The installed app reads the same env: the fake voice keeps the run offline. No N2A_FFMPEG: it must use resources\tools.
const env = { ...process.env, N2A_PROVIDER: "fake" };
delete env.N2A_LIBRARY;
delete env.N2A_CONFIG_DIR;
delete env.N2A_FFMPEG;
delete env.N2A_FFPROBE;

const t = await import(pathToFileURL(resolve(libToolsFile)).href);
const chapterState = async (i = 0) => (await t.status(lib, undefined, env)).stories[0]?.chapters[i]?.state;
/** Waits (3 min) for the running app to finish chapter `i`; returns its last state. */
const waitForAudio = async (i) => {
  let state;
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    state = await chapterState(i).catch(() => undefined);
    if (state === "co-audio") break;
    await sleep(1000);
  }
  return state;
};

try {
  const pathBefore = userPath();

  // 1. Install the old build, per user, silently.
  install(oldSetup);
  ok(existsSync(exe), `cài vào thư mục người dùng (không cần admin): ${exe}`);
  for (const p of ["resources\\tools\\ffmpeg.exe", "resources\\tools\\ffprobe.exe", "resources\\fonts\\DejaVuSans.ttf"]) {
    ok(existsSync(join(installDir, p)), `bộ cài có ${p}`);
  }
  ok(!existsSync(join(installDir, "bin")), "không có thư mục bin\\ (launcher đã bỏ)");
  ok(existsSync(startMenu), "có shortcut trong Start menu");
  ok(userPath() === pathBefore, "PATH của người dùng không đổi sau khi cài");
  ok(displayVersion() === oldVersion, `số phiên bản đã cài: ${displayVersion()} (mong ${oldVersion})`);

  // 2. A library with one chapter, chosen in the user config; the app converts it by itself (auto job).
  mkdirSync(lib, { recursive: true });
  await t.initLibrary(lib, env);
  const story = await t.addStory(lib, { name: "Truyện bộ cài" }, env);
  const chapterFile = join(process.env.RUNNER_TEMP ?? process.env.TEMP, "chuong 1.txt");
  writeFileSync(chapterFile, "Chương 1: Mở đầu\n\nĐây là chương thử của bộ cài. Trời hôm nay rất đẹp.\n", "utf8");
  await t.addChapter(lib, story.slug, chapterFile, env);
  ok(existsSync(configJson), `cấu hình người dùng có thư viện: ${configJson}`);

  const app = spawn(exe, [], { env, detached: true, stdio: "ignore" });
  app.unref();
  const state = await waitForAudio(0);
  ok(state === "co-audio", `app đã cài tự chuyển xong một chương (ffmpeg trong resources\\tools, runAsNode tắt): ${state}`);
  const outFiles = existsSync(join(lib, story.slug, "out")) ? readdirSync(join(lib, story.slug, "out")) : [];
  ok(outFiles.some((n) => n.endsWith(".mp3")) && outFiles.some((n) => n.endsWith(".srt")), `chương ra .mp3 + .srt trong out\\: ${outFiles.join(", ")}`);
  ok(running(), "app vẫn chạy sau khi chuyển xong");

  // 3. Only one copy runs: a second launch quits at once.
  const second = spawn(exe, [], { env, stdio: "ignore" });
  const exited = await Promise.race([new Promise((r) => second.once("exit", () => r(true))), sleep(30_000).then(() => false)]);
  ok(exited, "mở bản thứ hai thì nó tự thoát (chỉ chạy được một bản)");
  if (!exited) second.kill();
  await killApp();

  // 4. Install the new build over it.
  install(newSetup);
  ok(displayVersion() === newVersion, `cài đè: số phiên bản tăng lên ${displayVersion()} (mong ${newVersion})`);
  ok(existsSync(configJson) && existsSync(join(lib, "library.db")), "cài đè giữ nguyên cấu hình và thư viện");
  ok((await chapterState()) === "co-audio", "cài đè giữ nguyên chương đã chuyển");
  const again = spawn(exe, [], { env, detached: true, stdio: "ignore" });
  again.unref();
  await sleep(10_000);
  ok(running(), "bản mới mở được sau khi cài đè");
  await killApp();

  // 4b. Real self-update (spec 2026-12-28-tu-cap-nhat): old build again, a local feed, click "Cập nhật".
  install(oldSetup);
  ok(displayVersion() === oldVersion, `cài lại bản cũ để thử cập nhật: ${displayVersion()} (mong ${oldVersion})`);
  const feedDir = dirname(resolve(newSetup));
  ok(existsSync(join(feedDir, "latest.yml")), `có latest.yml cạnh bộ cài mới: ${feedDir}`);
  const server = createServer((req, res) => {
    // Only files in the setup's folder, by plain name.
    const name = basename(decodeURIComponent((req.url ?? "").split("?")[0]));
    const file = join(feedDir, name);
    if (!name || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Content-Length": statSync(file).size, "Content-Type": "application/octet-stream" });
    createReadStream(file).pipe(res);
  });
  let browser;
  try {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const port = server.address().port;
    writeFileSync(join(installDir, "resources", "app-update.yml"), `provider: generic\nurl: http://127.0.0.1:${port}\nupdaterCacheDirName: n2a-updater\n`, "utf8");
    const logFile = join(process.env.APPDATA, "n2a", "logs", "n2a.log");
    // Log lines look like `<ISO time> INFO app-start {"version":"x",...}`; the new build also started in step 4, so compare the time.
    const startedAfter = (l, since, version) => {
      const m = /^(\S+)\s+\S+\s+app-start\b/.exec(l);
      return !!m && Date.parse(m[1]) >= since - 2000 && l.includes(`"version":"${version}"`);
    };
    const logLines = () => (existsSync(logFile) ? readFileSync(logFile, "utf8").split(/\r?\n/).filter(Boolean) : []);
    const updating = spawn(exe, ["--remote-debugging-port=9333"], { env, detached: true, stdio: "ignore" });
    updating.unref();
    // From here only async waits: this process serves the download, a long execFileSync would block it.
    let page;
    for (let i = 0; i < 60 && !browser; i++) {
      browser = await chromium.connectOverCDP("http://127.0.0.1:9333").catch(() => undefined);
      page = browser?.contexts().flatMap((c) => c.pages())[0];
      if (!page) {
        // Attached before the window had a page: drop the connection and try again.
        await browser?.close().catch(() => undefined);
        browser = undefined;
        await sleep(1000);
      }
    }
    ok(!!page, "nối được vào app cũ qua CDP và có trang");
    let clickedAt = Date.now();
    if (browser && page) {
      // "Khởi động n2a khi mở máy" (spec 2027-01-02-cai-dat-chung): the real registry entry, and Task Manager turning it off.
      const invoke = (name, ...args) => page.evaluate(([n, a]) => window.n2a.invoke(n, a), [name, args]);
      const atLogin = async () => (await invoke("generalSettings")).value?.openAtLogin;
      ok((await atLogin()) === false && startupCommand() === "", "mặc định không khởi động cùng Windows");
      ok((await invoke("setOpenAtLogin", true)).ok && (await atLogin()) === true, "bật khởi động khi mở máy");
      ok(startupCommand().replaceAll('"', "").toLowerCase() === `${exe} --hidden`.toLowerCase(), `mục khởi động: ${startupCommand()}`);
      ps(`if (-not (Test-Path '${APPROVED_KEY}')) { New-Item -Force '${APPROVED_KEY}' | Out-Null }; Set-ItemProperty '${APPROVED_KEY}' -Name n2a -Type Binary -Value ([byte[]](3,0,0,0,0,0,0,0,0,0,0,0))`);
      ok((await atLogin()) === false, "tắt trong Task Manager thì app cũng thấy là tắt");
      ok((await invoke("setOpenAtLogin", true)).ok && (await atLogin()) === true, "bật lại từ app");
      const button = page.getByRole("button", { name: "Cập nhật", exact: true });
      await button.waitFor({ timeout: 120_000 }).catch(() => undefined);
      ok((await button.count()) > 0, "app cũ báo có bản mới và có nút \"Cập nhật\"");
      clickedAt = Date.now();
      await button.click().catch(() => undefined);
      // The app restarts by itself when the download ends; if a dialog held that back, press the restart button.
      const restart = page.getByRole("button", { name: "Khởi động lại để cập nhật" });
      await restart.click({ timeout: 5_000 }).catch(() => undefined);
    }
    const untilNew = Date.now() + 180_000;
    let started = false;
    while (Date.now() < untilNew) {
      started = logLines().some((l) => startedAfter(l, clickedAt, newVersion));
      if (started && displayVersion() === newVersion && running()) break;
      await sleep(2000);
    }
    ok(displayVersion() === newVersion, `cập nhật trong app: số phiên bản đã cài ${displayVersion()} (mong ${newVersion})`);
    ok(started, `log có app-start của bản ${newVersion} sau khi bấm nút`);
    ok(running(), "app chạy lại sau khi cập nhật");
    ok(startupCommand() !== "", "cập nhật giữ mục khởi động cùng Windows");
    ok(existsSync(configJson) && existsSync(join(lib, "library.db")), "cập nhật giữ nguyên cấu hình và thư viện");
    ok((await chapterState()) === "co-audio", "cập nhật giữ nguyên chương đã chuyển");
  } finally {
    await browser?.close().catch(() => undefined);
    server.close();
    await killApp();
  }

  // 5. Silent uninstall. The NSIS uninstaller copies itself to %TEMP% and returns at once, so wait for the files to go.
  execFileSync(join(installDir, "Uninstall n2a.exe"), ["/S"], { stdio: "inherit" });
  // The app files go before the shortcuts: wait for both (60 s), else a slow runner reads the shortcut as kept.
  for (let i = 0; i < 120 && (existsSync(exe) || existsSync(startMenu)); i++) await sleep(500);
  ok(!existsSync(exe), "gỡ cài đặt xoá app");
  ok(!existsSync(startMenu), "gỡ cài đặt xoá shortcut Start menu");
  ok(startupCommand() === "", "gỡ cài đặt xoá mục khởi động cùng Windows");
  ok(existsSync(join(lib, "library.db")) && (await chapterState()) === "co-audio", "gỡ cài đặt giữ thư viện");
  ok(existsSync(configJson), "gỡ cài đặt im lặng giữ %APPDATA%\\n2a");
  ok(userPath() === pathBefore, "PATH của người dùng không đổi sau khi gỡ");

  // 6. The portable zip, now that nothing is installed: unpack (a folder name with a space and accents) and run.
  const portableDir = join(process.env.RUNNER_TEMP ?? process.env.TEMP, "n2a bản portable");
  mkdirSync(portableDir, { recursive: true });
  // cwd, not -C: tar.exe reads its arguments in the ANSI code page and loses the accents.
  execFileSync(join(process.env.SystemRoot, "System32", "tar.exe"), ["-xf", resolve(portableZip)], { cwd: portableDir, stdio: "inherit" });
  const chapter2File = join(process.env.RUNNER_TEMP ?? process.env.TEMP, "chuong 2.txt");
  writeFileSync(chapter2File, "Chương 2: Tiếp theo\n\nĐây là chương thử của bản portable. Trời hôm nay rất đẹp.\n", "utf8");
  await t.addChapter(lib, story.slug, chapter2File, env);
  const portable = spawn(join(portableDir, "n2a.exe"), [], { env, detached: true, stdio: "ignore" });
  portable.unref();
  const portableState = await waitForAudio(1);
  ok(portableState === "co-audio", `bản portable tự chuyển xong một chương khi chưa cài gì: ${portableState}`);
  ok(displayVersion() === "" && !existsSync(startMenu), "bản portable không tạo mục gỡ cài đặt hay shortcut");
} finally {
  await killApp();
}
if (failed) {
  console.error(`installer e2e: ${failed} bước hỏng`);
  process.exit(1);
}
console.log("installer e2e OK");
