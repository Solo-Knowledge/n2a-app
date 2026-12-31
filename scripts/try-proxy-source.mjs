// Manual try-out of a story source through proxies (plan 2026-12-31-proxy-nguon-truyen, Task 16; used by the real-run
// plan 2026-12-31-proxy-nguon-truyen-chay-that.md on the user's own machine, never on a CI runner):
//
//   node scripts/try-proxy-source.mjs check --proxies <proxies.txt>
//   node scripts/try-proxy-source.mjs load  --proxies <proxies.txt> --story <url> [--max 60] [--per-minute 15] [--mode perRequest] --yes
//
// `check` asks only the IP check page through each line. `load` checks the lines, then reads the story's toc and its
// first `--max` chapters through the pool (never from this machine's own address), one request at a time, and stops at
// the very first 429 or 401/403: no retry. It prints numbers only: never a password, a title or chapter text.
// The core code is bundled with esbuild into a temp folder, removed at the end; the call history stays in memory, so
// nothing is written anywhere else. Exit codes: 0 done, 1 usage / no --yes / --max over 60 / --per-minute over 30 / any
// other stop, 2 blocked. Printed error messages go through `redactSecrets` with the list's passwords.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { defines, version } from "./version.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const MAX_CHAPTERS = 60;
/** A gentle pace per exit IP: the script only tries a source out. */
const MAX_PER_MINUTE = 30;
/** Calls beyond the chapters: robots.txt, the story page, up to three more toc pages. */
const EXTRA_CALLS = 5;
const MODES = ["perRequest", "sequential", "fixed"];
const USAGE = `Cách dùng:
  node scripts/try-proxy-source.mjs check --proxies <proxies.txt>
  node scripts/try-proxy-source.mjs load  --proxies <proxies.txt> --story <url> [--max 60] [--per-minute 15] [--mode perRequest] --yes`;

class Usage extends Error {}

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  if (cmd !== "check" && cmd !== "load") throw new Usage("Lệnh phải là check hoặc load.");
  const o = { cmd, proxies: null, story: null, max: MAX_CHAPTERS, perMinute: 15, mode: "perRequest", yes: false };
  const int = (flag, v) => {
    if (!/^\d+$/.test(v ?? "")) throw new Usage(`${flag} cần một số nguyên dương.`);
    const n = Number(v);
    if (n < 1) throw new Usage(`${flag} cần một số nguyên dương.`);
    return n;
  };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    const value = () => {
      const v = rest[++i];
      if (v === undefined) throw new Usage(`Thiếu giá trị sau ${a}.`);
      return v;
    };
    if (a === "--proxies") o.proxies = value();
    else if (a === "--story" && cmd === "load") o.story = value();
    else if (a === "--max" && cmd === "load") o.max = int(a, value());
    else if (a === "--per-minute" && cmd === "load") o.perMinute = int(a, value());
    else if (a === "--mode" && cmd === "load") o.mode = value();
    else if (a === "--yes" && cmd === "load") o.yes = true;
    else throw new Usage(`Không hiểu tham số ${a}.`);
  }
  if (!o.proxies) throw new Usage("Thiếu --proxies.");
  if (cmd === "load") {
    if (!o.story) throw new Usage("Thiếu --story.");
    if (o.max > MAX_CHAPTERS) throw new Usage(`--max tối đa ${MAX_CHAPTERS}.`);
    if (o.perMinute > MAX_PER_MINUTE) throw new Usage(`--per-minute tối đa ${MAX_PER_MINUTE}.`);
    if (!MODES.includes(o.mode)) throw new Usage(`--mode phải là ${MODES.join(", ")}.`);
  }
  return o;
}

/** Bundles the core modules the script needs into a temp folder and imports them; `dispose` removes the folder. */
async function loadCore() {
  const dir = mkdtempSync(join(tmpdir(), "n2a-try-proxy-core-"));
  try {
    const outfile = join(dir, "core.mjs");
    await build({
      stdin: {
        contents: [
          'export { PoliteClient } from "./src/core/sources/http";',
          'export { FaultRules } from "./src/core/sources/gate";',
          'export { SourceHistory } from "./src/core/sources/history";',
          'export { DEFAULT_LIMIT } from "./src/core/sources/limits";',
          'export { assertHostAllowed } from "./src/core/sources/net-guard";',
          'export { builtinSources } from "./src/core/sources/index";',
          'export { parseProxies } from "./src/core/proxy/parse";',
          'export { ProxyPool } from "./src/core/proxy/pool";',
          'export { CHECK_URL, checkProxies, homeIp } from "./src/core/proxy/check";',
          'export { redactSecrets } from "./src/core/providers/http";',
        ].join("\n"),
        resolveDir: ROOT,
        loader: "ts",
      },
      outfile,
      bundle: true,
      platform: "node",
      format: "esm",
      target: "node24",
      banner: { js: 'import { createRequire as __n2aCreateRequire } from "node:module";\nconst require = __n2aCreateRequire(import.meta.url);' },
      define: defines,
      logLevel: "error",
    });
    const core = await import(pathToFileURL(outfile).href);
    return { core, dispose: () => rmSync(dir, { recursive: true, force: true }) };
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}

/** The IP check page: a test server only in an e2e run (as in the app's controller). */
const checkUrlOf = (core) => (process.env.N2A_E2E === "1" && process.env.N2A_PROXY_CHECK_URL ? process.env.N2A_PROXY_CHECK_URL : core.CHECK_URL);

/** The passwords of the list read, hidden in every printed error message. */
let secrets = [];
const safe = (core, text) => core.redactSecrets(String(text), secrets);

function readLines(core, file) {
  const { lines, bad, duplicate } = core.parseProxies(readFileSync(file, "utf8"));
  secrets = lines.map((l) => l.pass).filter(Boolean);
  // Line numbers and reasons only: a refused line may hold a password in a shape the parser did not understand.
  for (const b of bad) console.log(`Dòng ${b.lineNo} bị bỏ qua: ${b.why}`);
  if (duplicate > 0) console.log(`Bỏ ${duplicate} dòng trùng.`);
  if (lines.length === 0) throw new Usage("Không có proxy nào đọc được trong danh sách.");
  return lines;
}

async function runCheck(core, o) {
  const lines = readLines(core, o.proxies);
  const url = checkUrlOf(core);
  core.assertHostAllowed(new URL(url).hostname);
  for (const l of lines) core.assertHostAllowed(l.host);
  const results = new Map();
  const r = await core.checkProxies(lines, { url, onResult: (id, res) => results.set(id, res) });
  if (r.offline) {
    console.log("Máy này không ra được mạng (trang kiểm IP không trả lời), không kiểm được proxy nào.");
    return 1;
  }
  const ips = new Set();
  let passed = 0;
  for (const l of lines) {
    const res = results.get(l.id);
    if (!res) console.log(`${l.id} không có kết quả`);
    else if (res.ok) {
      passed++;
      ips.add(res.ip);
      console.log(`${l.id} ${res.ip} ${res.country} ${res.ms} ms`);
    } else console.log(`${l.id} ${res.kind}`);
  }
  console.log(`Đạt ${passed}/${lines.length}, ${ips.size} IP ra khác nhau.`);
  return 0;
}

class Blocked extends Error {
  constructor(status, ip, calls) {
    super(`Bị chặn: HTTP ${status} qua IP ${ip} sau ${calls} lượt gọi trang.`);
    this.name = "Blocked";
  }
}
class BudgetSpent extends Error {
  constructor(n) {
    super(`Đã dùng hết ${n} lượt gọi cho phép, dừng.`);
    this.name = "BudgetSpent";
  }
}

/**
 * The pool, seen through a gate that counts every call that reached the site, stops at once after the first 429 or
 * 401/403 (so the client never tries again) and once `budget` calls are spent.
 */
function watchGate(pool, budget) {
  const w = { calls: 0, perIp: new Map(), last: null, stop: null };
  w.gate = {
    next: (q) => {
      if (w.stop) return { kind: "stop", error: w.stop };
      if (w.calls >= budget) return { kind: "stop", error: (w.stop = new BudgetSpent(budget)) };
      return pool.next(q);
    },
    report: async (q, exit, startedAt, r) => {
      await pool.report(q, exit, startedAt, r);
      if (!("status" in r)) return;
      w.calls++;
      w.perIp.set(exit.ip, (w.perIp.get(exit.ip) ?? 0) + 1);
      w.last = { ip: exit.ip, status: r.status, ms: Date.now() - startedAt };
      if (r.status === 429 || r.status === 401 || r.status === 403) w.stop ??= new Blocked(r.status, exit.ip, w.calls);
    },
    resumeEarly: (s) => pool.resumeEarly(s),
    changed: () => pool.changed(),
    touch: () => pool.touch(),
  };
  return w;
}

async function runLoad(core, o) {
  const lines = readLines(core, o.proxies);
  const story = new URL(o.story);
  const url = checkUrlOf(core);
  // Before anything goes out: on GitHub Actions (or N2A_LOOPBACK_ONLY=1) only this machine may be reached.
  core.assertHostAllowed(story.hostname);
  core.assertHostAllowed(new URL(url).hostname);
  for (const l of lines) core.assertHostAllowed(l.host);
  const source = core.builtinSources(process.env).find((s) => s.owns(story.href));
  if (!source) throw new Usage("Không nguồn truyện nào nhận địa chỉ này.");
  const budget = o.max + EXTRA_CALLS;
  if (!o.yes) {
    console.log(`Sẽ gọi ${source.name} tối đa ${budget} lượt (${o.max} chương), ${o.perMinute} lượt/phút mỗi IP, chế độ ${o.mode}, qua ${lines.length} proxy.`);
    console.log("Thêm --yes để chạy.");
    return 1;
  }

  const limit = { ...core.DEFAULT_LIMIT, perMinute: o.perMinute };
  const history = core.SourceHistory.load(null);
  const limitOf = () => limit;
  const nameOf = () => source.name;
  const onEvent = () => {};
  const rules = new core.FaultRules({ history, limitOf, now: Date.now, onEvent });
  const settings = { mode: o.mode, fixed: o.mode === "fixed" ? lines[0].id : null };
  const pool = new core.ProxyPool({
    history, rules, limitOf, nameOf, settings: () => settings, onEvent,
    checkProxies: (ls, c) => core.checkProxies(ls, { ...c, url }),
    homeIp: (c) => core.homeIp({ ...c, url }),
  });
  const abort = new AbortController();
  const onSigint = () => abort.abort();
  process.once("SIGINT", onSigint);
  const t0 = Date.now();
  const w = watchGate(pool, budget);
  try {
    pool.setLines(lines);
    const checked = await pool.check();
    if (checked.offline) throw new Error("Máy này không ra được mạng (trang kiểm IP không trả lời).");
    const rows = pool.rows();
    const good = rows.filter((r) => typeof r.check === "object" && r.check.ok);
    console.log(`Kiểm proxy: đạt ${good.length}/${rows.length}, ${new Set(good.map((r) => r.check.ip)).size} IP ra khác nhau.`);
    if (good.length === 0) throw new Error("Không proxy nào dùng được.");

    const client = new core.PoliteClient({ userAgent: `n2a/${version}`, gate: w.gate, nameOf });
    const ctx = { http: client.forSource(source.id), signal: abort.signal, priority: "background" };
    const toc = await source.openToc(story.href, ctx);
    const entries = [...(await toc.read(1, ctx)).entries];
    for (let k = 2; k <= toc.pages && entries.length < o.max; k++) entries.push(...(await toc.read(k, ctx)).entries);
    entries.sort((a, b) => a.index - b.index);
    const pick = entries.slice(0, o.max);
    console.log(`Mục lục: ${entries.length} chương đã đọc, tải ${pick.length}.`);
    let done = 0;
    for (const e of pick) {
      const r = await source.chapter(e.url, ctx);
      const last = w.last;
      const size = r.kind === "ok" ? `${[...r.text].length} ký tự` : "bị khoá";
      console.log(`#${e.index} ${last.ip} ${last.status} ${last.ms} ms ${size}`);
      done++;
    }
    console.log(`Xong ${done} chương.`);
    return 0;
  } catch (e) {
    const err = w.stop ?? e;
    if (abort.signal.aborted) console.log("Đã dừng theo yêu cầu.");
    else console.log(err instanceof Blocked ? safe(core, err.message) : `Dừng: ${err.name}: ${safe(core, err.message)}`);
    return err instanceof Blocked ? 2 : 1;
  } finally {
    process.off("SIGINT", onSigint);
    console.log(`Lượt gọi trang: ${w.calls}`);
    for (const [ip, n] of w.perIp) console.log(`  ${ip}: ${n} lượt`);
    console.log(`Tổng thời gian: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    await pool.close();
  }
}

let opts;
try {
  opts = parseArgs(process.argv.slice(2));
} catch (e) {
  console.error(`${e.message}\n${USAGE}`);
  process.exit(1);
}
const { core, dispose } = await loadCore();
let code;
try {
  code = opts.cmd === "check" ? await runCheck(core, opts) : await runLoad(core, opts);
} catch (e) {
  console.error(e instanceof Usage ? `${e.message}\n${USAGE}` : `${e.name}: ${safe(core, e.message)}`);
  code = 1;
} finally {
  dispose();
}
process.exit(code);
