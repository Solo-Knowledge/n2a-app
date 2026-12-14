// Captures the webnovel.vn pages used as parser fixtures (spec phase 6a, 4.3). Run by hand, never on CI:
//   node scripts/capture-fixtures-webnovel.mjs
// Polite: User-Agent n2a/<version>, 2 s between requests, robots.txt honoured (a disallowed path is skipped).
// Story text is NEVER kept: the open chapter's body and every description become dummy text; scripts/styles are removed.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { parse } from "node-html-parser";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "src/core/sources/fixtures/webnovel-vn");
const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
const UA = `n2a/${version}`;
const BASE = "https://webnovel.vn";

const PAGES = [
  ["home", "/"],
  ["search", "/tim-kiem/?tukhoa=" + encodeURIComponent("huyền giám")],
  ["search-empty", "/tim-kiem/?tukhoa=zzqxw"],
  ["story", "/huyen-giam-tien-toc/"],
  ["toc-last", "/huyen-giam-tien-toc/182/"],
  ["chapter-open", "/huyen-giam-tien-toc/chuong-1/"],
  ["chapter-locked", "/huyen-giam-tien-toc/chuong-3000/"],
];

async function get(path) {
  const res = await fetch(BASE + path, { headers: { "user-agent": UA }, redirect: "error" });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.text();
}

function disallowed(robots) {
  const rules = [];
  let star = false;
  let inAgents = false;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const i = line.indexOf(":");
    if (i < 0) continue;
    const k = line.slice(0, i).trim().toLowerCase();
    const v = line.slice(i + 1).trim();
    if (k === "user-agent") {
      if (!inAgents) star = false;
      if (v === "*") star = true;
      inAgents = true;
    } else {
      inAgents = false;
      if (star && k === "disallow" && v) rules.push(v);
    }
  }
  return (path) => rules.some((r) => (r.includes("*") ? new RegExp("^" + r.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")).test(path) : path.startsWith(r)));
}

const FAKE_DESC = "Mô tả giả.";

function clean(name, html) {
  const root = parse(html);
  root.querySelectorAll("script,style,svg,noscript,link,iframe").forEach((e) => e.remove());
  for (const m of root.querySelectorAll('meta[name="description"],meta[property="og:description"],meta[name="twitter:description"]')) {
    m.setAttribute("content", FAKE_DESC);
  }
  // site promo/blog blurbs are editorial text about other books: not needed, not kept
  root.querySelectorAll(".storypush,.blog-content p").forEach((e) => e.remove());
  root.querySelectorAll(".catx-card__desc,.book-detail__summary").forEach((e) => e.set_content(FAKE_DESC));
  if (name === "chapter-open") {
    const body = root.querySelector("#chapter-c");
    if (!body) throw new Error("chapter-open has no #chapter-c");
    const paras = Array.from({ length: 12 }, (_, i) => `Đoạn giả số ${i + 1}. Đây là văn bản giả dùng cho thử nghiệm.`);
    body.set_content(paras.join("<br><br>"));
  }
  return root.toString();
}

mkdirSync(outDir, { recursive: true });
const robots = await get("/robots.txt");
writeFileSync(join(outDir, "robots.txt"), robots);
const blocked = disallowed(robots);
for (const [name, path] of PAGES) {
  if (blocked(path)) {
    console.warn(`skip ${name}: robots.txt disallows ${path}`);
    continue;
  }
  await sleep(2000);
  writeFileSync(join(outDir, `${name}.html`), clean(name, await get(path)));
  console.log(`saved ${name}.html`);
}
