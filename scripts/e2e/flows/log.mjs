// The operation log tells a clean quit from a crash: `app-quit` ends a normal run, and the next start reports a run that
// did not end with it (here: killed) as `previous-run-unclean`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nav, ok, run } from "../lib/harness.mjs";

run("d9-log", async (h) => {
  const lines = () => readFileSync(join(h.cfg, "logs", "n2a.log"), "utf8").trimEnd().split("\n");
  const has = (re) => lines().some((l) => re.test(l));
  const until = async (re, what) => {
    for (let i = 0; i < 50 && !has(re); i++) await new Promise((r) => setTimeout(r, 100));
    ok(has(re), what);
  };
  const unclean = () => lines().filter((l) => / previous-run-unclean /.test(l)).length;

  // UI errors: the failure is injected from outside, so the packaged build keeps no way to trigger one.
  await h.page.getByRole("navigation", { name: "Điều hướng" }).waitFor();
  await until(/ INFO screen \{"name":"library"\}/, "the library screen is logged");

  await h.page.evaluate(() => setTimeout(() => { throw new Error("loi-thu-nghiem"); }));
  await until(/ ERROR ui-error .*"screen":"library".*"kind":"error".*loi-thu-nghiem.*"stack"/, "an uncaught error is logged with the screen and a stack");
  await h.page.evaluate(() => void Promise.reject(new Error("reject-thu-nghiem")));
  await until(/ ERROR ui-error .*"kind":"rejection".*reject-thu-nghiem/, "an unhandled rejection is logged");

  await h.app.evaluate(({ ipcMain }) => {
    const real = ipcMain._invokeHandlers.get("n2a:invoke");
    ipcMain.removeHandler("n2a:invoke");
    ipcMain.handle("n2a:invoke", (e, name, args) => (name === "listAssets" && !globalThis.__healed ? { ok: true, value: 42 } : real(e, name, args)));
  });
  await nav(h.page, "Tài nguyên");
  await h.page.getByRole("heading", { name: "Giao diện gặp lỗi" }).waitFor();
  await until(/ ERROR ui-error .*"screen":"assets","kind":"render".*"componentStack"/, "a render error is logged with the screen and the component stack");

  await h.app.evaluate(({ shell }) => { globalThis.__opened = []; shell.openPath = async (p) => (globalThis.__opened.push(p), ""); });
  await h.page.getByRole("button", { name: "Mở thư mục log" }).click();
  for (let i = 0; i < 50 && !(await h.app.evaluate(() => globalThis.__opened.length)); i++) await new Promise((r) => setTimeout(r, 100));
  ok((await h.app.evaluate(() => globalThis.__opened[0])) === join(h.cfg, "logs"), "the error screen opens the log folder");

  await h.app.evaluate(() => { globalThis.__healed = true; });
  await h.page.getByRole("button", { name: "Tải lại" }).click();
  await h.page.getByRole("navigation", { name: "Điều hướng" }).waitFor();
  await nav(h.page, "Tài nguyên");
  await h.page.getByRole("heading", { name: "Tài nguyên" }).first().waitFor();
  ok(true, "after Tải lại the app works again");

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
