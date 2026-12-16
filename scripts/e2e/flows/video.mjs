// Video ghép (phase 7a, spec 2026-12-14-giai-doan-7-video-ghep 5): a story with 3 chapters rendered by the fake provider,
// one source video and one background sound added in "Tài nguyên" (files made by ffmpeg at run time), then "Tạo video"
// on the story screen makes one .mp4 that shows up under "Video đã tạo" and on disk.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { nav, ok, run } from "../lib/harness.mjs";
const flow = async (h) => {
  const { page, tools, lib, env, dir, stubOpen } = h;
  for (const n of [1, 2, 3]) await tools.addChapter(lib, "truyen-thu", h.chap(n), env);
  const srcVideo = join(dir, "nen.mp4"), srcSound = join(dir, "mua.mp3");
  await tools.makeMedia(srcVideo, { seconds: 3 }, env);
  await tools.makeMedia(srcSound, { seconds: 3, video: false }, env);

  // Tài nguyên: add one video and one sound through the (stubbed) native picker, wait until both are normalized.
  await nav(page, "Tài nguyên");
  const videos = page.getByRole("region", { name: "Video nguồn" });
  const sounds = page.getByRole("region", { name: "Âm thanh nền" });
  await stubOpen([srcVideo]);
  await videos.getByRole("button", { name: "Thêm video…" }).click();
  await stubOpen([srcSound]);
  await sounds.getByRole("button", { name: "Thêm âm thanh…" }).click();
  await videos.getByText("Sẵn sàng", { exact: true }).waitFor({ timeout: 60_000 });
  await sounds.getByText("Sẵn sàng", { exact: true }).waitFor({ timeout: 60_000 });
  ok(readdirSync(join(lib, "_assets", "video")).some((n) => n.endsWith(".mp4")) && readdirSync(join(lib, "_assets", "sound")).some((n) => n.endsWith(".m4a")), "kho có 1 video .mp4 và 1 âm thanh .m4a đã chuẩn hoá trong _assets/");

  // The auto job renders the 3 chapters.
  await nav(page, "Thư viện");
  await page.locator(".story-card").first().click();
  await page.getByText("Chương 3: Tên").waitFor({ timeout: 15_000 });
  await page.waitForFunction(() => document.querySelectorAll(".chapters .state.co-audio").length === 3, null, { timeout: 120_000 });
  ok(true, "cả 3 chương 'Có audio'");

  // "Tạo video": range 1–3 by default, pick the video and the sound from the store.
  await page.getByRole("button", { name: "Tạo video", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: /^Tạo video/ });
  await dlg.waitFor();
  ok((await dlg.getByLabel("Từ chương", { exact: true }).inputValue()) === "1" && (await dlg.getByLabel("Đến chương", { exact: true }).inputValue()) === "3", "khoảng mặc định là 1–3");
  await dlg.getByText("Giọng đọc · 100%").waitFor({ timeout: 10_000 }); // the mix is loaded with the first preview
  for (const [title, name] of [["Hình (video nguồn)", "nen"], ["Nền (âm thanh nền)", "mua"]]) {
    const field = dlg.locator(".field").filter({ hasText: title });
    await field.getByRole("button", { name: "Từ kho" }).click();
    await field.locator(".menu-panel").getByRole("button", { name, exact: true }).click();
    await field.getByText(`1. ${name}`).waitFor({ timeout: 5000 });
  }
  // "Nghe thử 30 giây": plays the mix, and moving a slider stops it.
  const listen = dlg.getByRole("button", { name: "Nghe thử 30 giây" });
  await listen.click();
  await dlg.getByRole("button", { name: "Dừng", exact: true }).waitFor({ timeout: 15_000 });
  ok(true, "nghe thử phát được");
  const voice = dlg.locator(".field").filter({ hasText: "Giọng đọc" }).locator('input[type="range"]');
  await voice.focus();
  await page.keyboard.press("ArrowRight");
  await dlg.getByRole("button", { name: "Nghe thử 30 giây" }).waitFor({ timeout: 10_000 });
  ok(true, "đổi âm lượng thì dừng nghe thử");
  ok((await dlg.locator(".error").count()) === 0, "không có thông báo lỗi sau khi nghe thử");
  ok(!readdirSync(join(lib, ".work")).some((n) => n.startsWith("preview-")), "không còn preview-* trong .work");
  const create = dlg.getByRole("button", { name: "Tạo video", exact: true });
  await page.waitForFunction(() => { const b = [...document.querySelectorAll('[role="dialog"] .actions button.primary')].at(-1); return b && !b.disabled; }, null, { timeout: 15_000 });
  await create.click();
  await page.getByText(/Đã tạo job video #\d+\./).waitFor({ timeout: 10_000 });

  // The job finishes: one row in "Video đã tạo" and the files on disk.
  const job = () => h.db((d) => d.prepare("SELECT j.status s, v.error e FROM jobs j JOIN video_jobs v ON v.job_id = j.id WHERE j.kind = 'video'").get());
  const t0 = Date.now();
  while (!["xong", "xong-co-loi", "da-huy"].includes(job()?.s) && Date.now() - t0 < 180_000) await new Promise((r) => setTimeout(r, 500));
  const j = job();
  ok(j?.s === "xong", `job video xong: ${JSON.stringify(j)}`);
  const name = "Chương 00001–00003";
  await nav(page, "Thư viện");
  await page.locator(".story-card").first().click();
  const list = page.getByRole("region", { name: "Video đã tạo" });
  await list.getByText(`${name}`, { exact: true }).waitFor({ timeout: 15_000 });
  await list.getByText(/chương 1–3 · 3 chương/).waitFor();
  ok(true, `"Video đã tạo" có dòng ${name}`);
  const vdir = join(lib, "truyen-thu", "video");
  ok(existsSync(join(vdir, `${name}.mp4`)) && existsSync(join(vdir, `${name}.srt`)), `video/ có ${name}.mp4 và .srt: ${readdirSync(vdir).join(", ")}`);
  ok(!readdirSync(vdir).some((n) => n.includes(".part.")), "không còn file .part trong video/");
  ok(!readdirSync(join(lib, ".work")).some((n) => n.startsWith("video-")), "đã dọn .work/video-*");
};
flow.opts = { withChapter: false };
await run("d8-video", flow);
