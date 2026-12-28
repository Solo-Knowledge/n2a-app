// The operation log tells a clean quit from a crash: `app-quit` ends a normal run, and the next start reports a run that
// did not end with it (here: killed) as `previous-run-unclean`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ok, run } from "../lib/harness.mjs";

run("d9-log", async (h) => {
  const lines = () => readFileSync(join(h.cfg, "logs", "n2a.log"), "utf8").trimEnd().split("\n");
  const unclean = () => lines().filter((l) => / previous-run-unclean /.test(l)).length;

  await h.app.close();
  ok(/ app-quit /.test(lines().at(-1)), "a normal close ends the log with app-quit");

  await h.relaunch();
  ok(unclean() === 0, "no previous-run-unclean after a clean quit");

  const proc = h.app.process();
  const exited = new Promise((r) => proc.once("exit", r));
  proc.kill("SIGKILL");
  await exited;
  await h.relaunch();
  ok(unclean() === 1, "exactly one previous-run-unclean after a killed run");
});
