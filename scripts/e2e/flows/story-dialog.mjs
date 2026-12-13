// story dialog (spec 2026-12-04-sua-truyen-preview-va-nen; the background part was dropped in phase 5): previews, non-image files, a new thumbnail marks nothing out of date.
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { nav, ok, run } from "../lib/harness.mjs";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
await run("d3-story-dialog", async (h) => {
  const { page } = h;
  await page.waitForFunction(() => document.querySelectorAll(".chapters .state.co-audio").length === 1 || true);
  await nav(page, "Thư viện"); await page.locator(".story-card").first().click();
  await page.waitForFunction(() => document.querySelectorAll(".chapters .state.co-audio").length === 1, null, { timeout: 90_000 });
  const reasons = async () => (await h.tools.status(h.lib, "truyen-thu", h.env)).stories[0].chapters.flatMap((c) => c.reasons);
  const open = async () => { await page.getByRole("button", { name: "Sửa truyện" }).click(); const e = page.getByRole("dialog", { name: "Sửa truyện" }); await e.waitFor(); return e; };
  let edit = await open();
  await edit.locator('img[alt="Thumbnail"]').waitFor();
  ok((await edit.getByText("Nền video").count()) === 0 && (await edit.getByLabel("Dùng thumbnail làm nền video").count()) === 0, "hộp sửa truyện không còn ô nền video");
  // saving without a change must not mark chapters outdated or ask anything
  await edit.getByRole("button", { name: "Lưu", exact: true }).click();
  await edit.waitFor({ state: "detached", timeout: 8000 });
  ok((await reasons()).length === 0, "Lưu không đổi gì: không chương nào bị lệch");

  // non-image files: dialog filter ignored (stub returns .txt), and a text renamed .png
  const txt = join(h.dir, "van-ban.txt"); writeFileSync(txt, "không phải ảnh");
  const fakePng = join(h.dir, "gia.png"); writeFileSync(fakePng, "không phải ảnh");
  const real = join(h.dir, "that.png"); writeFileSync(real, PNG);
  edit = await open();
  const pick = edit.getByRole("button", { name: "Chọn ảnh…" });
  await h.stubOpen([txt]); await pick.first().click();
  await page.getByText("Chỉ nhận ảnh JPG, PNG hoặc GIF.").waitFor();
  ok(await edit.getByText("chưa chọn", { exact: false }).count() >= 1, ".txt qua hộp thoại bị chặn, ô giữ giá trị cũ");
  await h.stubOpen([fakePng]); await pick.first().click();
  await edit.getByText("gia.png").waitFor();
  await page.waitForTimeout(800);
  ok((await edit.locator('img[alt="Thumbnail"]').count()) === 0, "văn bản đổi đuôi .png: preview để trống (không rơi về ảnh đã lưu)");
  // drop: a real File with a real path (made by an <input type=file>) dropped on the Thumbnail field
  await page.evaluate(() => { const i = document.createElement("input"); i.type = "file"; i.id = "__f"; document.body.append(i); });
  const dropOn = async (label, file) => {
    await page.locator("#__f").setInputFiles(file);
    await page.evaluate((l) => {
      const f = document.getElementById("__f").files[0]; const dt = new DataTransfer(); dt.items.add(f);
      const field = [...document.querySelectorAll('[role="dialog"] .field')].find((x) => x.textContent.startsWith(l));
      field.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, label);
  };
  await page.locator(".toast.error").first().waitFor({ state: "detached", timeout: 20_000 }).catch(() => {});
  await dropOn("Thumbnail", txt);
  await page.getByText("Chỉ nhận ảnh JPG, PNG hoặc GIF.").waitFor();
  ok(true, "kéo thả .txt vào ô Thumbnail bị chặn");
  const chapters = () => h.db((d) => d.prepare("SELECT count(*) c FROM chapters").get().c);
  const before = chapters();
  await dropOn("Thumbnail", real);
  await edit.getByText("that.png").waitFor();
  await page.waitForTimeout(800); // negative check: a stray drop handler would add the file as a chapter within this time
  ok(chapters() === before, "kéo thả ảnh vào hộp sửa truyện không tạo thêm chương (SD-01)");
  await edit.locator('img[alt="Thumbnail"]').waitFor();
  ok(true, "kéo thả .png thật: tên file và preview thumbnail hiện ngay");
  // the form holds a dropped image: Huỷ asks before throwing it away (UX-17)
  await edit.getByRole("button", { name: "Huỷ" }).click();
  const discard = page.getByRole("dialog", { name: "Xác nhận" });
  await discard.getByText("Bỏ các thay đổi chưa lưu của truyện?").waitFor();
  ok(true, "Huỷ khi hộp có thay đổi: hỏi trước khi bỏ");
  await discard.getByRole("button", { name: "Bỏ thay đổi" }).click(); await edit.waitFor({ state: "detached" });

  // a new thumbnail: saved without asking, nothing goes out of date, and no background file appears
  edit = await open();
  await h.stubOpen([real]); await edit.getByRole("button", { name: "Chọn ảnh…" }).first().click();
  await edit.getByText("that.png").waitFor();
  await edit.getByRole("button", { name: "Lưu", exact: true }).click();
  const ask = page.getByRole("dialog", { name: "Xác nhận" });
  const asked = await ask.waitFor({ timeout: 4000 }).then(() => true).catch(() => false);
  if (asked) await ask.getByRole("button", { name: "Lưu" }).click();
  await edit.waitFor({ state: "detached" });
  ok(!asked && (await reasons()).length === 0, "đổi thumbnail rồi Lưu: không hỏi, không chương nào bị lệch");
  ok(!readdirSync(join(h.lib, "truyen-thu")).some((n) => n.startsWith("background")), "thư mục truyện không có file background.*");
});
