// Cài đặt > Cài đặt chung (spec 2027-01-02-cai-dat-chung): what closing the window does, and the hidden start at login.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nav, ok, run } from "../lib/harness.mjs";

run("general", async (h) => {
  const visible = () => h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible());
  const until = async (fn, what) => {
    for (let i = 0; i < 50 && !(await fn()); i++) await new Promise((r) => setTimeout(r, 100));
    ok(await fn(), what);
  };
  const closeWindow = () => h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());

  await nav(h.page, "Cài đặt");
  const card = h.page.locator("#set-general");
  const tray = card.getByRole("switch", { name: "Thu nhỏ xuống khay khi đóng cửa sổ" });
  const login = card.getByRole("switch", { name: "Khởi động n2a khi mở máy" });
  await card.getByText("Chỉ dùng được trên bản n2a đóng gói cho Windows.").waitFor();
  ok(await login.isDisabled(), "a build that is not packaged for Windows cannot start with the system");
  await until(() => tray.isChecked(), "closing to the tray is on by default");
  if (process.env.N2A_SHOT) await h.page.screenshot({ path: join(process.env.N2A_SHOT, "general.png") });

  await closeWindow();
  await until(async () => (await visible()) === false, "on: closing the window hides it and the app keeps running");

  await h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].show());
  await tray.click();
  await until(() => JSON.parse(readFileSync(join(h.cfg, "config.json"), "utf8")).closeToTray === false, "the choice is saved");
  const proc = h.app.process();
  const exited = new Promise((r) => proc.once("exit", () => r(true)));
  await closeWindow().catch(() => {}); // the app may be gone before it answers
  ok(await Promise.race([exited, new Promise((r) => setTimeout(() => r(false), 15_000))]), "off: closing the window quits the app");
  ok(/ app-quit /.test(readFileSync(join(h.cfg, "logs", "n2a.log"), "utf8").trimEnd().split("\n").at(-1)), "and it is a clean quit");

  await h.relaunch(["--hidden"]);
  await h.page.getByRole("navigation", { name: "Điều hướng" }).waitFor({ state: "attached" });
  ok((await visible()) === false, "--hidden starts without showing the window");
  await h.app.evaluate(({ app }) => app.emit("second-instance", {}, ["n2a", "--hidden"]));
  ok((await visible()) === false, "a second start by Windows leaves it hidden");
  await h.app.evaluate(({ app }) => app.emit("second-instance", {}, ["n2a"]));
  await until(visible, "opening n2a again shows the window");
});
