// The story screen with more than one page of chapters: only the list scrolls, pager, "Đến chương #",
// a selection over two pages, "select all matching", live reload that stays on the page.
import { nav, ok, run } from "../lib/harness.mjs";

const flow = async (h) => {
  const { page, tools, lib, env } = h;
  await tools.setSettings(lib, { autoJob: false }, env);
  for (let n = 1; n <= 120; n++) await tools.addChapter(lib, "truyen-thu", h.chap(n), env);
  // Paused: the jobs made below stay "waiting", so what the rows say does not depend on how fast they run.
  await page.evaluate(() => window.n2a.invoke("pauseQueue", []));

  await nav(page, "Thư viện");
  await page.locator(".story-card").first().click();
  const rows = page.locator(".chapters li");
  const shown = (text) => page.locator(".pager .info").filter({ hasText: text }).waitFor({ timeout: 15_000 });
  const toPage = (n) => page.locator(".pager").getByRole("button", { name: String(n), exact: true }).click();
  await shown("Hiển thị 1–50 / 120");
  ok((await rows.count()) === 50, "trang đầu có đúng 50 chương");
  const cover = await page.locator(".story-head-thumb").boundingBox();
  const heading = await page.locator(".story-head h1").boundingBox();
  ok(cover.x + cover.width <= heading.x, "khung đầu: ảnh bìa bên trái tên truyện");
  ok((await page.getByText("Đang tải mục lục").count()) === 0, "truyện thường không báo 'Đang tải mục lục'");
  const heights = await page.evaluate(() => {
    const body = document.querySelector(".chapters-body");
    const content = document.querySelector(".content");
    return { page: content.scrollHeight - content.clientHeight, list: body.scrollHeight - body.clientHeight };
  });
  ok(heights.page <= 0 && heights.list > 0, `chỉ danh sách cuộn, trang không cuộn (${JSON.stringify(heights)})`);

  await toPage(3);
  await shown("Hiển thị 101–120 / 120");
  ok((await rows.count()) === 20, "trang 3 có 20 chương");

  const jump = page.getByLabel("Đến chương #");
  await jump.fill("75");
  await jump.press("Enter");
  await page.locator(".chapters li.flash .pos", { hasText: /^75$/ }).waitFor({ timeout: 10_000 });
  await shown("Hiển thị 51–100 / 120");
  ok(true, "'Đến chương #' 75: sang trang 2, dòng 75 nháy sáng");
  await jump.fill("500");
  await jump.press("Enter");
  ok((await jump.getAttribute("class"))?.includes("invalid"), "số ngoài khoảng: ô viền đỏ");
  await shown("Hiển thị 51–100 / 120");

  const head = page.locator(".chapters-head");
  await toPage(1);
  await shown("Hiển thị 1–50 / 120");
  await head.getByLabel("Chọn cả trang").click();
  await head.getByText("50 chương đã chọn").waitFor();
  await page.getByRole("button", { name: "Chọn tất cả 120 chương khớp bộ lọc “Tất cả”" }).click();
  await head.getByText("120 chương đã chọn").waitFor();
  ok(true, "'Chọn tất cả 120 chương khớp bộ lọc' chọn đủ 120");
  await head.getByRole("button", { name: "Bỏ chọn" }).click();

  await toPage(2);
  await page.getByLabel("Chọn chương 51", { exact: true }).click();
  await toPage(1);
  await page.getByLabel("Chọn chương 1", { exact: true }).click();
  await head.getByText("2 chương đã chọn · trên 2 trang").waitFor();
  ok(true, "lựa chọn giữ qua trang: '2 chương đã chọn · trên 2 trang'");
  await head.getByRole("button", { name: "Tạo audio", exact: true }).click();
  await page.getByText(/Đã tạo job #\d+ với 2 chương\./).waitFor({ timeout: 10_000 });
  const items = () => h.db((d) => d.prepare("SELECT count(*) n FROM job_items WHERE job_id = (SELECT max(id) FROM jobs)").get().n);
  ok(items() === 2, "job có đúng 2 chương");

  await nav(page, "Thư viện");
  await page.locator(".story-card").first().click();
  await shown("Hiển thị 1–50 / 120");
  await toPage(2);
  await shown("Hiển thị 51–100 / 120");
  const ids = h.db((d) => d.prepare("SELECT id FROM chapters ORDER BY position").all().map((r) => r.id));
  await tools.createJob(lib, { story: "truyen-thu", chapters: [ids[59]] }, env);
  const row60 = rows.filter({ has: page.locator(".pos", { hasText: /^60$/ }) });
  await row60.getByText(/Chờ ở job #\d+/).waitFor({ timeout: 15_000 });
  await shown("Hiển thị 51–100 / 120");
  ok((await row60.locator('input[type="checkbox"]').count()) === 0, "tải lại: vẫn trang 2, chương 60 chờ job và không còn ô tick");

  await toPage(3);
  await shown("Hiển thị 101–120 / 120");
  await page.getByLabel("Chọn chương 101", { exact: true }).click();
  await head.getByText("1 chương đã chọn").waitFor();
  for (const id of ids.slice(100)) await tools.deleteChapter(lib, id, env);
  await shown("Hiển thị 51–100 / 100");
  await head.getByText("đã chọn").waitFor({ state: "detached", timeout: 10_000 });
  ok(true, "xoá hết trang 3: danh sách lùi về trang 2, chương đã xoá rơi khỏi lựa chọn");
};
flow.opts = { withChapter: false };
await run("d7-phan-trang", flow);
