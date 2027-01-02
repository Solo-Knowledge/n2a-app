// Shared text config (spec docs/superpowers/specs/2026-12-29-cau-hinh-chung-normalize-design.md): a rule set once in
// Settings reaches two stories, one story overrides it, the audio of each follows its own reading, a shared switch makes
// only the touched chapters "lệch" (and back), a story switch reaches only that story, and the text files never change.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { nav, ok, run } from "../lib/harness.mjs";

const TEXT = ["Chương 1: Tên", "Trời hôm nay rất đẹp.", "Đạt 50% rồi.", "...", "Hết chương."].join("\n\n") + "\n";
const DOTS = 'Bỏ dòng chỉ có "..."';

const flow = async (h) => {
  const { page } = h;
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  // Story A is the harness's "Truyện thử"; B is added here. No auto job: audio is made only once the rules are set.
  await h.tools.setSettings(h.lib, { autoJob: false }, h.env);
  await h.tools.addStory(h.lib, { name: "Truyện B" }, h.env);
  const A = "truyen-thu", B = "truyen-b";
  const add = async (slug) => {
    const f = join(h.dir, `${slug}.txt`);
    writeFileSync(f, TEXT, "utf8");
    return (await h.tools.addChapter(h.lib, slug, f, h.env)).id;
  };
  const ids = { [A]: await add(A), [B]: await add(B) };
  const txt = (slug) => join(h.lib, slug, "text", `${ids[slug]}.txt`);
  const before = { [A]: readFileSync(txt(A)), [B]: readFileSync(txt(B)) };

  const state = async (slug) => (await h.tools.status(h.lib, slug, h.env)).stories[0].chapters.find((c) => c.id === ids[slug]).state;
  const waitState = async (slug, want, what) => {
    const t0 = Date.now();
    let s;
    while ((s = await state(slug)) !== want) {
      if (Date.now() - t0 > 60_000) throw new Error(`${what}: ${slug} là '${s}', cần '${want}'`);
      await new Promise((r) => setTimeout(r, 250));
    }
  };
  const srt = (slug) => {
    const out = join(h.lib, slug, "out");
    try {
      const f = readdirSync(out).filter((n) => n.endsWith(".srt") && !n.includes(".part")).sort()[0];
      return f ? readFileSync(join(out, f), "utf8") : "";
    } catch (e) { if (e.code === "ENOENT") return ""; throw e; }
  };
  // The settings list reloads a moment after the save; the chapter state may be read first.
  const waitChecked = async (box, want) => {
    const t0 = Date.now();
    while ((await box.isChecked()) !== want) {
      if (Date.now() - t0 > 10_000) throw new Error(`ô '${DOTS}' không thành ${want ? "bật" : "tắt"}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  const confirmImpact = async (n) => {
    const c = page.getByRole("dialog").filter({ hasText: `Áp dụng cho ${n} truyện` });
    await c.waitFor();
    await c.getByRole("button", { name: "Tiếp tục" }).click();
    await c.waitFor({ state: "detached" });
  };

  // 1. Settings > Chuẩn hoá văn bản, level Chung: "%" -> " phần trăm", asked for 2 stories.
  await nav(page, "Cài đặt");
  const set = page.locator("#set-text");
  await set.getByLabel("Cấp quy tắc").waitFor();
  ok((await set.getByLabel("Cấp quy tắc").inputValue()) === "chung:", "Cài đặt > Chuẩn hoá văn bản mở ở cấp Chung");

  // 1a. The list on the left: everything first, then one section at a time; what is typed stays, the page starts at its top.
  const toc = page.getByRole("navigation", { name: "Mục cài đặt" });
  const pick = (name) => toc.getByRole("button", { name, exact: true }).click();
  const shown = () => page.locator(".settings-section").evaluateAll((els) => els.filter((e) => e.checkVisibility()).map((e) => e.id).join(","));
  const current = () => toc.locator("[aria-current]").innerText();
  const scrolled = () => page.locator(".content").evaluate((el) => el.scrollTop);
  const every = "set-general,set-read,set-providers,set-sources,set-proxy,set-text,set-library,set-backup,set-support";
  ok((await shown()) === every && (await current()) === "Tất cả cài đặt", "mở Cài đặt: 'Tất cả cài đặt' hiện đủ chín mục");
  await set.getByLabel("Loại").selectOption({ label: "Thay từ" });
  await set.getByLabel("Từ cần thay").fill("gõ dở");
  await page.locator(".content").evaluate((el) => el.scrollTo(0, el.scrollHeight));
  ok((await scrolled()) > 0 && (await current()) === "Tất cả cài đặt", "cuộn xuống cuối: vẫn đánh dấu 'Tất cả cài đặt'");
  await pick("Nguồn truyện");
  ok((await shown()) === "set-sources" && (await current()) === "Nguồn truyện" && (await scrolled()) === 0, "chọn 'Nguồn truyện': chỉ hiện mục đó, từ đầu trang");
  await pick("Chuẩn hoá văn bản");
  ok((await shown()) === "set-text" && (await set.getByLabel("Từ cần thay").inputValue()) === "gõ dở", "chuyển mục rồi quay lại: chữ gõ dở vẫn còn");
  await pick("Tất cả cài đặt");
  ok((await shown()) === every, "về 'Tất cả cài đặt': lại đủ chín mục");

  await set.getByLabel("Loại").selectOption({ label: "Thay từ" });
  await set.getByLabel("Từ cần thay").fill("%");
  await set.getByLabel("Thay bằng").fill(" phần trăm");
  await set.getByRole("button", { name: "Thêm", exact: true }).click();
  await confirmImpact(2);
  await set.locator(".clean-rule-list li", { hasText: "phần trăm" }).waitFor();
  if (process.env.N2A_SHOT) await set.screenshot({ path: join(process.env.N2A_SHOT, "text-config-settings.png") });
  ok(true, "thêm quy tắc Chung '%' -> ' phần trăm', hộp xác nhận ghi 'Áp dụng cho 2 truyện'");

  // 2. Story B > Làm sạch > Quy tắc: inherited from Chung, overridden with " phân".
  const openClean = async (name) => {
    await nav(page, "Thư viện");
    await page.locator(".story-card", { hasText: name }).first().click();
    await page.getByRole("button", { name: /^Làm sạch/ }).click();
    const d = page.getByRole("dialog", { name: /Làm sạch văn bản/ });
    await d.getByRole("tab", { name: /Quy tắc/ }).click();
    return d;
  };
  let d = await openClean("Truyện B");
  const inh = d.locator(".clean-rule-list li", { hasText: "phần trăm" }).first();
  await inh.waitFor();
  ok((await inh.textContent()).includes("Chung"), "truyện B: quy tắc ở 'Kế thừa' với cấp 'Chung'");
  await inh.getByRole("button", { name: "Ghi đè" }).click();
  await inh.getByLabel("Thay bằng").fill(" phân");
  await inh.getByRole("button", { name: "Lưu" }).click();
  await d.locator(".clean-rule-list li", { hasText: "“ phân”" }).first().waitFor();
  if (process.env.N2A_SHOT) await d.screenshot({ path: join(process.env.N2A_SHOT, "text-config-story.png") });
  ok((await d.locator(".clean-rule-list li", { hasText: "phần trăm" }).count()) === 0, "ghi đè: quy tắc riêng ' phân', quy tắc Chung không còn ở 'Kế thừa'");
  await d.getByRole("button", { name: "Đóng" }).click();
  await d.waitFor({ state: "detached" });

  // 3. Audio for both: A reads "50 phần trăm", B reads "50 phân".
  await h.tools.createJob(h.lib, { story: A }, h.env);
  await h.tools.createJob(h.lib, { story: B }, h.env);
  await waitState(A, "co-audio", "tạo audio");
  await waitState(B, "co-audio", "tạo audio");
  const t0 = Date.now();
  while (!srt(A) || !srt(B)) {
    if (Date.now() - t0 > 30_000) throw new Error("thiếu .srt");
    await new Promise((r) => setTimeout(r, 250));
  }
  ok(srt(A).includes("50 phần trăm") && !srt(A).includes("%"), ".srt của A có '50 phần trăm'");
  ok(srt(B).includes("50 phân ") && !srt(B).includes("phần trăm"), ".srt của B có '50 phân'");

  // 4. The shared "..." switch off: both chapters "lệch"; back on: both have audio again.
  await nav(page, "Cài đặt");
  const dots = set.getByRole("checkbox", { name: DOTS });
  await dots.click(); // controlled: it flips only once the change is confirmed and saved
  await confirmImpact(2);
  await waitState(A, "lech", "tắt dots ở Cài đặt");
  await waitState(B, "lech", "tắt dots ở Cài đặt");
  await waitChecked(dots, false);
  ok(true, "tắt 'Bỏ dòng chỉ có ...' ở Cài đặt: cả hai chương lệch");
  await dots.click();
  await confirmImpact(2);
  await waitState(A, "co-audio", "bật lại dots");
  await waitState(B, "co-audio", "bật lại dots");
  await waitChecked(dots, true);
  ok(true, "bật lại: cả hai chương về 'có audio'");

  // 5. Story B turns "..." off for itself: only B is "lệch".
  d = await openClean("Truyện B");
  await d.getByLabel(DOTS).selectOption("off");
  await waitState(B, "lech", "B tắt dots");
  await new Promise((r) => setTimeout(r, 1500));
  ok((await state(A)) === "co-audio", "B đặt 'Tắt': chỉ B lệch, A vẫn có audio");
  await d.getByRole("button", { name: "Đóng" }).click();

  // 6. "Mở Cài đặt" shows only that section.
  d = await openClean("Truyện B");
  await d.getByRole("button", { name: "Mở Cài đặt" }).click();
  await set.getByLabel("Cấp quy tắc").waitFor();
  ok((await shown()) === "set-text" && (await current()) === "Chuẩn hoá văn bản", "'Mở Cài đặt' chỉ hiện mục Chuẩn hoá văn bản");
  if (process.env.N2A_SHOT) await page.screenshot({ path: join(process.env.N2A_SHOT, "text-config-open-settings.png") });

  // 7. The text files are byte for byte the same, and no console error.
  ok(readFileSync(txt(A)).equals(before[A]) && readFileSync(txt(B)).equals(before[B]), "file trong text/ của hai chương không đổi byte nào");
  ok(errors.length === 0, `không có lỗi console (${errors.slice(0, 2).join("; ")})`);
};
flow.opts = { withChapter: false };
await run("text-config", flow);
