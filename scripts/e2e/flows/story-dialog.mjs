// story dialog (spec 2026-12-04-sua-truyen-preview-va-nen): previews, remembered box, non-image files, when backgroundFromThumbnail is sent.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { nav, ok, run } from "../lib/harness.mjs";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
await run("d3-story-dialog", async (h) => {
  const { page } = h;
  await page.waitForFunction(() => document.querySelectorAll(".chapters .state.co-audio").length === 1 || true);
  await nav(page, "Thư viện"); await page.locator(".story-card").first().click();
  await page.waitForFunction(() => document.querySelectorAll(".chapters .state.co-audio").length === 1, null, { timeout: 90_000 });
  const bgFlag = () => h.db((d) => d.prepare("SELECT bg_from_thumbnail v FROM stories").get().v);
  const reasons = async () => (await h.tools.status(h.lib, "truyen-thu", h.env)).stories[0].chapters.flatMap((c) => c.reasons);
  const open = async () => { await page.getByRole("button", { name: "Sửa truyện" }).click(); const e = page.getByRole("dialog", { name: "Sửa truyện" }); await e.waitFor(); return e; };
  let edit = await open();
  await edit.locator('img[alt="Thumbnail"]').waitFor();
  await edit.locator('img[alt="Nền video"]').waitFor();
  const box = edit.getByLabel("Dùng thumbnail làm nền video");
  ok((await box.isChecked()) === (bgFlag() === 1), `ô nền mở lại đúng trạng thái đã lưu (DB=${bgFlag()})`);
  // saving without a change must not mark videos outdated or ask anything
  await edit.getByRole("button", { name: "Lưu", exact: true }).click();
  await edit.waitFor({ state: "detached", timeout: 8000 });
  ok(!(await reasons()).includes("nen"), "Lưu không đổi gì: không chương nào bị lệch nền");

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
  // drop: a real File with a real path (made by an <input type=file>) dropped on the Nền video field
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
  await dropOn("Nền video", txt);
  await page.getByText("Chỉ nhận ảnh JPG, PNG hoặc GIF.").waitFor();
  ok(true, "kéo thả .txt vào ô Nền video bị chặn");
  const chapters = () => h.db((d) => d.prepare("SELECT count(*) c FROM chapters").get().c);
  const before = chapters();
  await dropOn("Nền video", real);
  await edit.getByText("that.png").waitFor();
  await page.waitForTimeout(800); // negative check: a stray drop handler would add the file as a chapter within this time
  ok(chapters() === before, "kéo thả ảnh vào hộp sửa truyện không tạo thêm chương (SD-01)");
  await edit.locator('img[alt="Nền video"]').waitFor();
  ok(true, "kéo thả .png thật: tên file và preview nền hiện ngay");
  // the form holds a dropped image: Huỷ asks before throwing it away (UX-17)
  await edit.getByRole("button", { name: "Huỷ" }).click();
  const discard = page.getByRole("dialog", { name: "Xác nhận" });
  await discard.getByText("Bỏ các thay đổi chưa lưu của truyện?").waitFor();
  ok(true, "Huỷ khi hộp có thay đổi: hỏi trước khi bỏ");
  await discard.getByRole("button", { name: "Bỏ thay đổi" }).click(); await edit.waitFor({ state: "detached" });

  // ticking the box: sent once (confirm lists the chapters), then reopening shows it ticked
  edit = await open();
  if (await edit.getByLabel("Dùng thumbnail làm nền video").isChecked()) await edit.getByLabel("Dùng thumbnail làm nền video").uncheck();
  await edit.getByLabel("Dùng thumbnail làm nền video").check();
  await edit.getByRole("button", { name: "Lưu", exact: true }).click();
  const ask = page.getByRole("dialog", { name: "Xác nhận" });
  const asked = await ask.waitFor({ timeout: 4000 }).then(() => true).catch(() => false);
  if (asked) await ask.getByRole("button", { name: "Lưu" }).click();
  await edit.waitFor({ state: "detached" });
  ok(bgFlag() === 1, `tick ô nền rồi Lưu: DB bg_from_thumbnail=1 (hộp xác nhận ${asked ? "có" : "không"} hiện)`);
  edit = await open();
  ok(await edit.getByLabel("Dùng thumbnail làm nền video").isChecked(), "mở lại: ô vẫn tick");
});
