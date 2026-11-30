// Runs the built CLI with plain Node and checks its output bytes as UTF-8 (catches Windows code-page mangling).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { cliFile } from "./paths.mjs";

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
expectThat("--version", version === pkg.version, pkg.version, version);

const help = runCli("--help");
expectThat("--help", help.includes(HELP_LINE), HELP_LINE, help);

const voices = runCli("voices", "--provider", "fake", "--lang", "vi");
expectThat("voices", voices === "fake-vi\t-\tFake Vietnamese\n", "fake-vi\t-\tFake Vietnamese\n", voices);

if (failed) process.exit(1);
console.log("smoke OK");
