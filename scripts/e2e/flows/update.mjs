// self-update strip and Settings row (spec 2026-12-28-tu-cap-nhat). The dev build is "unsupported", so the flow records the
// update commands by wrapping the n2a:invoke handler and pushes `update` events itself.
import { nav, ok, run } from "../lib/harness.mjs";
const COMMANDS = ["checkUpdate", "downloadUpdate", "cancelUpdate", "installUpdate", "dismissUpdate", "openUpdatePage"];
await run("update", async (h) => {
  const { page, app } = h;
  await app.evaluate(({ ipcMain }, commands) => {
    const original = ipcMain._invokeHandlers.get("n2a:invoke");
    globalThis.__calls = [];
    ipcMain.removeHandler("n2a:invoke");
    ipcMain.handle("n2a:invoke", async (e, name, args) => {
      if (commands.includes(name)) { globalThis.__calls.push(name); return { ok: true, value: undefined }; }
      return original(e, name, args);
    });
  }, COMMANDS);
  const calls = (name) => app.evaluate((_a, n) => globalThis.__calls.filter((c) => c === n).length, name);
  const push = (state) => app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].webContents.send("n2a:event", { type: "update", status: { current: "0.1.0", state: s } }), state);
  const v = "0.2.0";
  await page.getByRole("navigation", { name: "Điều hướng" }).waitFor();

  await push({ kind: "available", version: v, canInstall: true, dismissed: false });
  const strip = page.getByRole("status").filter({ hasText: "Có bản mới" });
  await strip.getByText("Có bản mới 0.2.0 (đang dùng 0.1.0)").waitFor();
  await strip.getByRole("button", { name: "Cập nhật" }).click();
  for (let i = 0; i < 50 && (await calls("downloadUpdate")) < 1; i++) await page.waitForTimeout(100);
  ok((await calls("downloadUpdate")) === 1, "bấm Cập nhật gọi downloadUpdate");

  await push({ kind: "ready", version: v });
  await page.waitForTimeout(1000);
  ok((await calls("installUpdate")) === 1, "ready khi không mở gì: installUpdate được gọi đúng một lần");

  // a chapter with unsaved text: neither the automatic nor the manual restart goes through
  await push({ kind: "idle" });
  await nav(page, "Thư viện"); await page.locator(".story-card").first().click();
  await page.waitForFunction(() => document.querySelectorAll(".chapters .state.co-audio").length === 1, null, { timeout: 90_000 });
  await page.locator(".chapters .title").first().click();
  const dlg = page.getByRole("dialog");
  await dlg.getByRole("tab", { name: "Sửa" }).click();
  const box = dlg.getByLabel("Nội dung");
  await box.fill("Chữ đã sửa chưa lưu.");
  await push({ kind: "downloading", version: v, percent: 50 });
  await push({ kind: "ready", version: v });
  await page.waitForTimeout(1000);
  ok((await calls("installUpdate")) === 1, "đang sửa chương: ready không tự cài");
  ok((await box.inputValue()) === "Chữ đã sửa chưa lưu.", "chữ đang sửa còn nguyên");
  await page.getByRole("status").getByRole("button", { name: "Khởi động lại để cập nhật" }).click();
  const ask = page.getByRole("dialog", { name: "Xác nhận" });
  await ask.getByText("Bỏ các thay đổi chưa lưu của chương?").waitFor();
  await ask.getByRole("button", { name: "Huỷ" }).click();
  await page.waitForTimeout(500);
  ok((await calls("installUpdate")) === 1, "chọn ở lại: vẫn không gọi installUpdate");
  ok((await box.inputValue()) === "Chữ đã sửa chưa lưu.", "chữ còn nguyên sau khi ở lại");

  await page.keyboard.press("Escape");
  const discard = page.getByRole("dialog", { name: "Xác nhận" });
  await discard.getByRole("button", { name: /^Bỏ/ }).click();

  // the compare page holds unsaved text too: no automatic restart, and the manual one asks first
  await page.locator(".chapters .title").first().click();
  await page.getByRole("button", { name: "So sánh và sửa bản đọc" }).click();
  const cmp = page.getByRole("main", { name: "So sánh và sửa bản đọc" });
  await cmp.getByRole("status").waitFor();
  await page.getByLabel("Văn bản gốc", { exact: true }).locator(".cm-line").first().click();
  await page.keyboard.type("x");
  await cmp.getByRole("button", { name: "Lưu", exact: true }).isEnabled();
  await push({ kind: "downloading", version: v, percent: 50 });
  await push({ kind: "ready", version: v });
  await page.waitForTimeout(1000);
  ok((await calls("installUpdate")) === 1, "đang so sánh có chữ chưa lưu: ready không tự cài");
  await page.getByRole("status").getByRole("button", { name: "Khởi động lại để cập nhật" }).click();
  const ask2 = page.getByRole("dialog", { name: "Xác nhận" });
  await ask2.getByText("Bỏ các thay đổi chưa lưu của chương?").waitFor();
  await ask2.getByRole("button", { name: "Huỷ" }).click();
  await page.waitForTimeout(300);
  ok((await calls("installUpdate")) === 1 && (await cmp.isVisible()) && (await cmp.getByRole("button", { name: "Lưu", exact: true }).isEnabled()), "chọn ở lại: không cài, chữ còn");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "Xác nhận" }).getByRole("button", { name: /^Bỏ/ }).click();
  await cmp.waitFor({ state: "detached" });
  await nav(page, "Cài đặt");
  await push({ kind: "unsupported" });
  await page.getByText("Phiên bản 0.1.0").waitFor();
  ok(await page.getByRole("button", { name: "Kiểm tra cập nhật" }).isDisabled(), "Cài đặt: có Phiên bản và nút Kiểm tra cập nhật bị tắt");

  // the strip sits above the scrolling area at the smallest window: it covers nothing, and its buttons line up with its text
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(960, 600));
  await push({ kind: "available", version: v, canInstall: true, dismissed: false });
  await strip.waitFor();
  const middle = async (l) => { const b = await l.boundingBox(); return b.y + b.height / 2; };
  const off = Math.abs((await middle(strip.locator(".text"))) - (await middle(strip.getByRole("button", { name: "Cập nhật" }))));
  ok(off <= 1, `nút thẳng hàng với chữ của dải (lệch ${off}px)`);
  const toc = page.getByRole("navigation", { name: "Mục cài đặt" });
  const bottom = async () => { const b = await strip.boundingBox(); return b.y + b.height; };
  await toc.getByRole("button", { name: "Tất cả cài đặt" }).click();
  await page.locator(".content").evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await page.waitForTimeout(300);
  ok((await toc.boundingBox()).y >= (await bottom()), "cuộn xuống cuối Cài đặt: dải không che mục lục");
  await toc.getByRole("button", { name: "Provider" }).click();
  await page.waitForTimeout(300);
  ok((await page.locator("#set-providers").boundingBox()).y >= (await bottom()), "chọn một mục: dải không che đầu mục");
});
