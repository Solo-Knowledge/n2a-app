// A small server that plays metruyenchu.com.vn from src/core/sources/fixtures/metruyenchu-com-vn on 127.0.0.1 (e2e flows).
// `setState({ chapters })` (10 at first) sets how many entries the story page /tuyet-dau-mua lists. Like the real site,
// the last chapter asks for a code (chapter-locked.html); chapter 3 is a blank page (chapter-empty.html); the others
// alternate between the <p> and the <br> layouts.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL("../../../src/core/sources/fixtures/metruyenchu-com-vn", import.meta.url));
export const SLUG = "/tuyet-dau-mua";
const WEBP = Buffer.from("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==", "base64");

/** The toc of the story page, built like the fixture's: `ul` blocks of 5 `li`, each with one link. */
function chapterList(n) {
  const uls = [];
  for (let i = 1; i <= n; i += 5) {
    const lis = [];
    for (let k = i; k <= Math.min(n, i + 4); k++) lis.push(`<li><a href='${SLUG}/chuong-${k}-e2eCode${k}'>Chương ${k}</a></li>`);
    uls.push(`<ul>${lis.join("")}</ul>`);
  }
  return `<div id="chapter-list">\n                        <div class='clearfix'>${uls.join("")}</div>`;
}

export async function startMetruyenchuServer() {
  const requests = [];
  let base = "";
  let state = { chapters: 10 };
  const server = createServer((req, res) => {
    const u = new URL(req.url ?? "/", "http://x");
    requests.push(u.pathname + u.search);
    const send = (status, type, body) => { res.writeHead(status, { "content-type": type }); res.end(body); };
    const html = (n, edit) => {
      const text = readFileSync(join(DIR, n), "utf8").replaceAll("https://metruyenchu.com.vn/", base);
      send(200, "text/html; charset=utf-8", edit ? edit(text) : text);
    };
    const p = u.pathname;
    if (p === "/robots.txt") return send(200, "text/plain; charset=utf-8", readFileSync(join(DIR, "robots.txt"), "utf8"));
    if (p.startsWith("/media/")) return send(200, "image/webp", WEBP);
    if (p === "/search") {
      const q = (u.searchParams.get("q") ?? "").normalize("NFC").toLowerCase();
      return html(q.includes("tuyết đầu mùa") ? "search.html" : "search-empty.html");
    }
    if (p === "/") return html("home.html");
    if (p === SLUG) {
      return html("story.html", (t) => t
        .replace(/<b>Số chương :<\/b> \d+/, `<b>Số chương :</b> ${state.chapters}`)
        .replace(/<div id="chapter-list">\s*<div class='clearfix'>.*?<\/div>/s, chapterList(state.chapters)));
    }
    const chap = new RegExp(`^${SLUG}/chuong-(\\d+)-e2eCode(\\d+)$`).exec(p);
    const n = chap && chap[1] === chap[2] ? Number(chap[1]) : 0;
    if (n >= 1 && n <= state.chapters) {
      if (n === state.chapters) return html("chapter-locked.html");
      if (n === 3) return html("chapter-empty.html");
      return html(n % 2 ? "chapter-p.html" : "chapter-br.html");
    }
    send(404, "text/plain", "not found");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}/`;
  const setState = (s) => { state = { ...state, ...s }; };
  const close = () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); });
  return { base, requests, setState, close };
}

/** Env the app needs to see only this fake metruyenchu.com.vn (the harness copies process.env). */
export function useMetruyenchuEnv(base) {
  process.env.N2A_E2E = "1";
  process.env.N2A_SOURCE_BASE_METRUYENCHU_COM_VN = base;
  process.env.N2A_SOURCE_MIN_GAP_MS = "20";
  delete process.env.N2A_SOURCE_BASE_WEBNOVEL_VN;
  delete process.env.N2A_SOURCE_BASE_TRUYENHH_COM;
}
