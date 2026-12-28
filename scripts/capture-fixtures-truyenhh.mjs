// Captures the truyenhh.com pages used as parser fixtures (spec 2026-12-28-nguon-truyenhh-design.md). Run by hand, never on CI:
//   node scripts/capture-fixtures-truyenhh.mjs
// Polite: User-Agent n2a/<version>, 2 s between requests, robots.txt honoured (a disallowed path is skipped),
// except the search page /?s= (the documented exception in the spec, section "Ngoại lệ robots.txt").
// Story text is NEVER kept: the open chapter's body and every description become dummy text; scripts/styles are removed.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { parse } from "node-html-parser";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "src/core/sources/fixtures/truyenhh-com");
const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
const UA = `n2a/${version}`;
const BASE = "https://truyenhh.com";

const PAGES = [
  ["home", "/"],
  ["search", "/?s=" + encodeURIComponent("ngôn triều mộ")],
  ["search-empty", "/?s=zzqqxxyy"],
  ["story", "/truyen/tien-nhiem-deu-la-alpha/"],
  ["story-long", "/truyen/muc-than-ky/"],
  ["toc-last", "/truyen/muc-than-ky/?tc=40"],
  ["chapter-open", "/truyen/tien-nhiem-deu-la-alpha/chuong-1/"],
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
  return (path) =>
    rules.some((r) => {
      const end = r.endsWith("$");
      const body = end ? r.slice(0, -1) : r;
      const re = "^" + body.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + (end ? "$" : "");
      return new RegExp(re).test(path);
    });
}

const FAKE_DESC = "Mô tả giả.";

function clean(name, html) {
  const doc = parse(html);
  const main = doc.querySelector("#th-main");
  if (!main) throw new Error(`${name} has no #th-main`);
  // keep only #th-main in the body; the home page keeps just its two shelves
  let kept = main.outerHTML;
  if (name === "home") {
    const parts = [".home-decu", ".home-hot"].map((s) => {
      const e = main.querySelector(s);
      if (!e) throw new Error(`home has no ${s}`);
      return e.outerHTML;
    });
    kept = `<div id="th-main">${parts.join("")}</div>`;
  }
  const head = doc.querySelector("head");
  const out = parse(`<!doctype html><html><head>${head ? head.innerHTML : ""}</head><body>${kept}</body></html>`);
  out.querySelectorAll("script,style,svg,noscript,link,iframe,form,.cmt-wrap,.th-aff-slot").forEach((e) => e.remove());
  for (const m of out.querySelectorAll('meta[name="description"],meta[property="og:description"],meta[name="twitter:description"]')) {
    m.setAttribute("content", FAKE_DESC);
  }
  out.querySelectorAll(".truyen-intro-body,.sr-intro").forEach((e) => e.set_content(FAKE_DESC));
  if (name === "chapter-open") {
    const body = out.querySelector(".chuong-content");
    if (!body) throw new Error("chapter-open has no .chuong-content");
    const paras = Array.from({ length: 12 }, (_, i) => `<p>Đoạn giả số ${i + 1}. Đây là văn bản giả dùng cho thử nghiệm.</p>`);
    body.set_content(paras.join(""));
  }
  return out.toString();
}

mkdirSync(outDir, { recursive: true });
const robots = await get("/robots.txt");
writeFileSync(join(outDir, "robots.txt"), robots);
const blocked = disallowed(robots);
for (const [name, path] of PAGES) {
  // /?s= is exempt from robots.txt on purpose (see the spec); every other path is honoured
  if (!path.startsWith("/?s=") && blocked(path)) {
    console.warn(`skip ${name}: robots.txt disallows ${path}`);
    continue;
  }
  await sleep(2000);
  writeFileSync(join(outDir, `${name}.html`), clean(name, await get(path)));
  console.log(`saved ${name}.html`);
}
