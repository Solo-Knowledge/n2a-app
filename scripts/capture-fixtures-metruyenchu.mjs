// Captures the metruyenchu.com.vn pages used as parser fixtures (spec 2026-12-30-nguon-metruyenchu-design.md). Run by hand, never on CI:
//   node scripts/capture-fixtures-metruyenchu.mjs
// Polite: User-Agent n2a/<version>, 2 s between requests. The site's robots.txt disallows nothing; if that changes, the script stops.
// Story text is NEVER kept: the body of an open chapter and every description become dummy text; scripts/styles are removed.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { parse } from "node-html-parser";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "src/core/sources/fixtures/metruyenchu-com-vn");
const UA = `n2a/${JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version}`;
const BASE = "https://metruyenchu.com.vn";
const SHORT = "/tuyet-dau-mua"; // 10 chapters, <br> text, finished
const LONG = "/hoa-son-tai-khoi"; // 19 toc pages, <p> text, starts at chapter 80
const ODD = "/pham-vo-thanh-noi"; // 74 toc entries (one without a number), the page says 73

const FAKE_DESC = "Mô tả giả.";
const FAKE = Array.from({ length: 12 }, (_, i) => `Đoạn giả số ${i + 1}. Đây là văn bản giả dùng cho thử nghiệm.`);

let first = true;
async function get(path) {
  if (!first) await sleep(2000);
  first = false;
  const res = await fetch(BASE + path, { headers: { "user-agent": UA }, redirect: "error" });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.text();
}
const save = (name, text) => {
  writeFileSync(join(outDir, name), text);
  console.log(`saved ${name}`);
};
const need = (el, what) => {
  if (!el) throw new Error(`missing ${what}`);
  return el;
};

/** Head metas plus the kept blocks, without scripts, styles or real descriptions. */
function page(html, blocks) {
  const doc = parse(html);
  const kept = blocks(doc).map((e) => e.outerHTML).join("\n");
  const metas = doc.querySelectorAll('head title, head meta[property^="og:"], head link[rel="canonical"]').map((e) => e.outerHTML).join("\n");
  const out = parse(`<!doctype html><html><head>${metas}</head><body><main>${kept}</main></body></html>`);
  out.querySelectorAll('script,style,svg,noscript,iframe,input[name="__RequestVerificationToken"],.fb-like,.fb-save,.sidebar').forEach((e) => e.remove());
  out.querySelectorAll('meta[property="og:description"]').forEach((m) => m.setAttribute("content", FAKE_DESC));
  out.querySelectorAll('[itemprop="description"]').forEach((e) => e.set_content(FAKE_DESC));
  return out.toString();
}
const story = (html) => page(html, (d) => [need(d.querySelector(".book-info"), ".book-info"), need(d.querySelector("#chapter"), "#chapter")]);
/** `body` replaces the text of an open chapter; without it the chapter must hold no text at all. */
function chapter(html, body) {
  return page(html, (d) => {
    const box = need(d.querySelector("#vungdoc"), "#vungdoc");
    const text = need(box.querySelector(".truyen"), ".truyen");
    if (body) text.set_content(body);
    else if (text.text.trim()) throw new Error("a locked or empty chapter holds text: not saved");
    return [box];
  });
}
const links = (html) => parse(html).querySelectorAll("li a").map((a) => a.getAttribute("href")).filter((h) => /^\/[^/]+\/chuong-/.test(h ?? ""));

mkdirSync(outDir, { recursive: true });
const robots = await get("/robots.txt");
if (/^\s*disallow:\s*\S/im.test(robots)) throw new Error("robots.txt now disallows something: read it before going on");
save("robots.txt", robots);

save("home.html", page(await get("/"), (d) => [
  need(d.querySelector("#slide"), "#slide"),
  need(d.querySelectorAll(".full-wrapper").find((e) => /Truyện Đã Hoàn Thành/i.test(e.querySelector("h2")?.text ?? "")), "Truyện Đã Hoàn Thành"),
]));
const results = (d) => [need(d.querySelector(".title-list"), ".title-list"), ...d.querySelectorAll(".truyen-list")];
save("search.html", page(await get(`/search?q=${encodeURIComponent("tuyết đầu mùa")}`), results));
save("search-empty.html", page(await get("/search?q=zzqqxxyy"), results));

const short = await get(SHORT);
save("story.html", story(short));
save("story-odd.html", story(await get(ODD)));
const long = await get(LONG);
save("story-long.html", story(long));

const bid = need(parse(long).querySelector('input[name="bid"]'), "bid").getAttribute("value");
const last = Math.max(...[...long.matchAll(/page\(\d+,(\d+)\)/g)].map((m) => Number(m[1])));
const toc = (k) => get(`/get/listchap/${bid}?page=${k}`);
save("toc-2.json", await toc(2));
const lastToc = await toc(last);
save("toc-last.json", lastToc);
save("toc-over.json", await toc(last + 1)); // past the end the site answers page 1 again

const shortChapters = links(short);
save("chapter-p.html", chapter(await get(links(long)[0]), FAKE.map((t) => `<p>${t}</p>`).join("\n")));
save("chapter-br.html", chapter(await get(shortChapters[0]), FAKE.join("<br><br>")));
save("chapter-locked.html", chapter(await get(shortChapters.at(-1))));
save("chapter-empty.html", chapter(await get(links(JSON.parse(lastToc).data)[0])));
