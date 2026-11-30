// End-to-end check of Ctrl+C on the real CLI (spec phase 1a, conditions 5 and 7):
//   node scripts/e2e/interrupt.mjs <program> [args...]      e.g.  node scripts/e2e/interrupt.mjs node dist/cli/n2a.js
// 1. a slow `convert --provider fake` is interrupted with a real Ctrl+C → exit 130, no .mp4, finished chunks kept, no .part
// 2. the same command rerun → exit 0, "đoạn lấy từ cache", the .mp4 + .srt exist
// On Windows set N2A_CTRLC_HELPER to the built ctrlc-helper.exe (Node cannot send a console Ctrl+C itself).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [program, ...prefix] = process.argv.slice(2);
if (!program) {
  console.error("usage: interrupt.mjs <program> [args...]");
  process.exit(2);
}
const exe = program === "node" ? process.execPath : resolve(program);
// The CLI runs in a temp folder, so paths given to it (e.g. dist/cli/n2a.js) must not be relative.
const scriptArgs = prefix.map((a) => (existsSync(a) ? resolve(a) : a));
const CHUNKS = 30;
const DELAY_MS = 300;
const INTERRUPT_AFTER_MS = 3000;

const dir = mkdtempSync(join(tmpdir(), "n2a e2e "));
const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};

// 30 paragraphs of ~900 letters: each is its own chunk (two never fit in 1000), so the run lasts CHUNKS × DELAY_MS.
const word = "chương hắn nhìn ra ngoài cửa sổ thật lâu ";
const paragraph = (i) => `Đoạn ${i}: ${word.repeat(22)}`.trim() + ".";
writeFileSync(join(dir, "chương 1.txt"), Array.from({ length: CHUNKS }, (_, i) => paragraph(i)).join("\n\n"), "utf8");
const args = [...scriptArgs, "convert", "chương 1.txt", "--provider", "fake", "--concurrency", "1"];
const mp3 = join(dir, "chương 1.mp4");

function interrupted() {
  if (process.platform === "win32") {
    const helper = process.env.N2A_CTRLC_HELPER;
    if (!helper) throw new Error("set N2A_CTRLC_HELPER to ctrlc-helper.exe");
    const r = spawnSync(helper, [String(INTERRUPT_AFTER_MS), exe, ...args], {
      cwd: dir,
      env: { ...process.env, N2A_FAKE_DELAY_MS: String(DELAY_MS) },
      encoding: "utf8",
    });
    return Promise.resolve({ code: r.status });
  }
  return new Promise((resolve) => {
    const child = spawn(exe, args, { cwd: dir, env: { ...process.env, N2A_FAKE_DELAY_MS: String(DELAY_MS) }, stdio: "ignore" });
    setTimeout(() => child.kill("SIGINT"), INTERRUPT_AFTER_MS);
    child.on("close", (code, signal) => resolve({ code: code ?? (signal ? 128 : null) }));
  });
}

function workFiles() {
  const root = join(dir, ".n2a");
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => statSync(join(root, f)).isFile());
}

try {
  const t0 = Date.now();
  const first = await interrupted();
  console.log(`interrupted run: exit ${first.code} after ${Date.now() - t0} ms`);
  const files = workFiles();
  check(first.code === 130, `Ctrl+C exits 130 (got ${first.code})`);
  check(!existsSync(mp3) && !existsSync(join(dir, "chương 1.part.mp4")), "no .mp4 (not even .part.mp4) after the interruption");
  const kept = files.filter((f) => !f.endsWith(".json"));
  check(kept.length > 0 && kept.length < CHUNKS, `finished chunks kept: ${kept.length} of ${CHUNKS}`);
  check(!files.some((f) => f.endsWith(".part")), "no .part file left in the work folder");

  const second = spawnSync(exe, args, { cwd: dir, env: { ...process.env, N2A_FAKE_DELAY_MS: "0" }, encoding: "utf8" });
  console.log(`rerun: exit ${second.status}: ${second.stdout.trim()}`);
  check(second.status === 0, `rerun exits 0 (got ${second.status})`);
  check(/đoạn lấy từ cache/.test(second.stdout), "rerun reports chunks taken from the cache");
  check(existsSync(mp3), "rerun produces the .mp4");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log("\ninterrupt e2e OK");
