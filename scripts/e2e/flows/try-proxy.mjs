// The manual try-out script scripts/try-proxy-source.mjs (plan 2026-12-31-proxy-nguon-truyen, Task 16), run only against
// fakes on loopback: proxies from scripts/e2e/lib/proxy-server.mjs (each leaves from its own 127.0.0.(10+i)) and
// truyenhh.com from scripts/e2e/lib/truyenhh-server.mjs. `check` calls only the check page; `load` fetches 20 chapters
// through the proxies and prints one line per chapter, never a password, a title or chapter text; a 429 or a 403 stops it
// at once (exit 2); no --yes, --max 61 or --per-minute 31 exits 1 before any call; on GitHub Actions a real truyenhh.com address is
// refused (OutsideBlocked) before any call. No Electron needed.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startProxies } from "../lib/proxy-server.mjs";
import { SLUG, startTruyenhhServer } from "../lib/truyenhh-server.mjs";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts", "try-proxy-source.mjs");
const PASS = "mat-khau-gia-9f3";
const SECRETS = [PASS, "Tiền Nhiệm", "Alpha", "Đoạn giả", "văn bản giả"];

let failed = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "ok  " : "FAIL"} ${what}`);
  if (!cond) failed++;
};

const work = mkdtempSync(join(tmpdir(), "n2a-try-proxy-e2e-"));
const cfg = join(work, "config");
const gitStatus = () => spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: ROOT, encoding: "utf8" }).stdout;
const bundles = () => readdirSync(tmpdir()).filter((n) => n.startsWith("n2a-try-proxy-core-")).sort().join(",");
const before = { git: gitStatus(), bundles: bundles() };

/** Runs the script (async: the fake servers live in this process); `env` is added to a clean copy (no GITHUB_ACTIONS unless given). */
function tryScript(args, env = {}) {
  const base = { ...process.env };
  delete base.GITHUB_ACTIONS;
  delete base.N2A_LOOPBACK_ONLY;
  delete base.N2A_E2E;
  delete base.N2A_PROXY_CHECK_URL;
  for (const k of Object.keys(base)) if (k.startsWith("N2A_SOURCE_BASE_")) delete base[k];
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { cwd: ROOT, env: { ...base, N2A_CONFIG_DIR: cfg, ...env } });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    const timer = setTimeout(() => child.kill(), 120_000);
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, out });
    });
  });
}
const clean = (out, what) => {
  const leak = SECRETS.filter((s) => out.includes(s));
  ok(leak.length === 0, `${what}: đầu ra không có mật khẩu, tiêu đề hay nội dung${leak.length ? ` (lọt: ${leak.join(", ")})` : ""}`);
};

const proxies = await startProxies(3, { user: "khach", pass: PASS });
const list = join(work, "proxies.txt");
writeFileSync(list, `# danh sách thử\n${proxies.lines.join("\n")}\n`);
const site = await startTruyenhhServer({ chapters: 20 });
const story = `${site.base}${SLUG.slice(1)}`;
const fakeEnv = { N2A_E2E: "1", N2A_SOURCE_BASE_TRUYENHH_COM: site.base, N2A_PROXY_CHECK_URL: proxies.checkUrl };

try {
  // 1. check: one line per proxy, then how many passed and how many distinct exit IPs; the story site gets nothing.
  {
    const deadList = join(work, "proxies-dead.txt");
    const dead = await startProxies(1, { user: "khach", pass: PASS });
    dead.kill(0);
    writeFileSync(deadList, `${proxies.lines.join("\n")}\n${dead.lines[0]}\n`);
    const r = await tryScript(["check", "--proxies", deadList], fakeEnv);
    console.log(r.out.trim().replace(/^/gm, "    | "));
    ok(r.code === 0, `check: mã thoát ${r.code}`);
    const rows = r.out.split("\n").filter((l) => /^http:\/\/khach@127\.0\.0\.1:\d+ /.test(l));
    ok(rows.length === 4, `check: một dòng cho mỗi proxy (${rows.length}/4)`);
    for (const exit of proxies.exits) ok(rows.some((l) => l.includes(` ${exit} `) && / VN /.test(l) && /\d+ ms/.test(l)), `check: có dòng ra ${exit}, nước, ms`);
    ok(rows.some((l) => /\bconnect\b/.test(l)), "check: proxy chết ghi tên lỗi");
    ok(/Đạt 3\/4\b/.test(r.out) && /3 IP ra khác nhau/.test(r.out), "check: dòng cuối có số đạt 3/4 và 3 IP ra khác nhau");
    ok(site.requests.length === 0, `check: trang truyện giả nhận 0 lượt (${site.requests.length})`);
    clean(r.out, "check");
    await dead.close();
  }

  // 2. No --yes: exit 1, says the most calls it would make, nothing is called. --max 61, --per-minute 31: exit 1.
  const tunnels = () => proxies.connects.join(",");
  const tunnels0 = tunnels(); // the check of step 1 opened one tunnel per proxy
  {
    const r = await tryScript(["load", "--proxies", list, "--story", story, "--max", "20"], fakeEnv);
    ok(r.code === 1, `thiếu --yes: mã thoát ${r.code}`);
    ok(/tối đa 25 lượt/.test(r.out), `thiếu --yes: in số lượt tối đa (${r.out.trim().split("\n").pop()})`);
    const r2 = await tryScript(["load", "--proxies", list, "--story", story, "--max", "61", "--yes"], fakeEnv);
    ok(r2.code === 1, `--max 61: mã thoát ${r2.code}`);
    const r3 = await tryScript(["load", "--proxies", list, "--story", story, "--max", "20", "--per-minute", "31", "--yes"], fakeEnv);
    ok(r3.code === 1 && /--per-minute tối đa 30/.test(r3.out), `--per-minute 31: mã thoát ${r3.code}`);
    ok(site.requests.length === 0 && tunnels() === tunnels0, `thiếu --yes, --max 61, --per-minute 31: trang và proxy nhận 0 lượt (${site.requests.length}, ${tunnels()})`);
  }

  // 3. On GitHub Actions a real truyenhh.com address is refused before any call.
  {
    const r = await tryScript(["load", "--proxies", list, "--story", "https://truyenhh.com/truyen/thu/", "--max", "5", "--yes"], { GITHUB_ACTIONS: "true" });
    ok(r.code === 1 && /OutsideBlocked/.test(r.out), `GITHUB_ACTIONS=true, truyenhh.com thật: OutsideBlocked, mã thoát ${r.code}`);
    ok(tunnels() === tunnels0, "GITHUB_ACTIONS=true: không proxy nào được nối");
  }

  // 4. load: 20 chapters through the proxies, one line each; the site never sees this machine's own address.
  {
    const r = await tryScript(["load", "--proxies", list, "--story", story, "--max", "20", "--yes"], fakeEnv);
    console.log(r.out.trim().replace(/^/gm, "    | "));
    ok(r.code === 0, `load: mã thoát ${r.code}`);
    const rows = r.out.split("\n").filter((l) => /^#\d+ /.test(l));
    ok(rows.length === 20, `load: 20 dòng chương (${rows.length})`);
    ok(rows.every((l) => /^#\d+ 127\.0\.0\.1\d \d{3} \d+ ms \d+ ký tự$/.test(l)), "load: mỗi dòng có số, IP ra, mã HTTP, ms, số ký tự");
    ok(rows.every((l) => / 200 /.test(l) && !/ 0 ký tự$/.test(l)), "load: mọi chương HTTP 200 và có chữ");
    ok(/Xong 20 chương/.test(r.out), "load: dòng cuối có số chương");
    ok(proxies.exits.every((e) => new RegExp(`${e.replaceAll(".", "\\.")}: \\d+ lượt`).test(r.out)), "load: số lượt theo từng IP");
    ok(/Tổng thời gian: [\d.]+ s/.test(r.out), "load: tổng thời gian");
    ok(site.from.length > 20 && site.from.every((a) => proxies.exits.includes(a.replace(/^::ffff:/, ""))), `load: mọi lượt tới trang đi qua proxy (${site.from.length} lượt)`);
    clean(r.out, "load");
  }

  // 5. The site answers 429 once, another time 403: exactly one blocked call, exit 2, the IP and the call count printed.
  for (const status of [429, 403]) {
    let hits = 0;
    const blocked = await startTruyenhhServer({ chapters: 20, answer: (p) => (p === `${SLUG}chuong-5/` && ++hits === 1 ? status : 0) });
    const r = await tryScript(["load", "--proxies", list, "--story", `${blocked.base}${SLUG.slice(1)}`, "--max", "20", "--yes"], { ...fakeEnv, N2A_SOURCE_BASE_TRUYENHH_COM: blocked.base });
    console.log(r.out.trim().replace(/^/gm, "    | "));
    ok(r.code === 2, `${status}: mã thoát ${r.code}`);
    ok(hits === 1, `${status}: đúng một lượt bị chặn, không thử lại (${hits} lượt tới chương 5)`);
    ok(blocked.requests.at(-1) === `${SLUG}chuong-5/`, `${status}: không có lượt nào sau lần bị chặn`);
    const calls = blocked.requests.length;
    ok(new RegExp(`HTTP ${status} qua IP 127\\.0\\.0\\.1\\d sau ${calls} lượt`).test(r.out), `${status}: in IP và số lượt đã gọi (${calls})`);
    clean(r.out, String(status));
    await blocked.close();
  }

  // 6. Nothing was written outside the temp folders.
  ok(gitStatus() === before.git, "không có file mới trong repo");
  ok(readdirSync(work).sort().join(",") === "proxies-dead.txt,proxies.txt", `không có file mới trong thư mục làm việc (${readdirSync(work)})`);
  ok(bundles() === before.bundles, "bản đóng gói core trong thư mục tạm đã được xoá");
} finally {
  await site.close();
  await proxies.close();
  rmSync(work, { recursive: true, force: true });
}

console.log(failed === 0 ? "try-proxy: PASS" : `try-proxy: FAIL (${failed})`);
process.exit(failed === 0 ? 0 : 1);
