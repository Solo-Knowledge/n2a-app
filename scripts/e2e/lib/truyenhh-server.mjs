// A small server that plays truyenhh.com from src/core/sources/fixtures/truyenhh-com on 127.0.0.1 (shared by the e2e flows).
// `chapterHtml(n, html)` may change the HTML of an open chapter page (n = chapter number, 1..chapters) before it is sent.
// `chapters` (default 10, the fixture's own count) makes the story page list that many chapters, all open, on one toc page.
// `answer(path)` may return an HTTP status to send instead of the page (a block: 429, 403). `from[i]` is the address of
// request i.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL("../../../src/core/sources/fixtures/truyenhh-com", import.meta.url));
export const SLUG = "/truyen/tien-nhiem-deu-la-alpha/";
const WEBP = Buffer.from("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==", "base64");

export async function startTruyenhhServer({ chapterHtml, chapters = 10, answer } = {}) {
  const requests = [];
  const from = [];
  let base = "";
  const server = createServer((req, res) => {
    const u = new URL(req.url ?? "/", "http://x");
    requests.push(u.pathname + u.search);
    from.push(req.socket.remoteAddress);
    const send = (status, type, body) => { res.writeHead(status, { "content-type": type }); res.end(body); };
    const html = (n, edit) => {
      const text = readFileSync(join(DIR, n), "utf8").replaceAll("https://truyenhh.com/", base);
      send(200, "text/html; charset=utf-8", edit ? edit(text) : text);
    };
    const p = u.pathname;
    const status = answer?.(p);
    if (status) return send(status, "text/plain", "blocked");
    if (p === "/robots.txt") return send(200, "text/plain; charset=utf-8", readFileSync(join(DIR, "robots.txt"), "utf8"));
    if (p.startsWith("/wp-content/")) return send(200, "image/webp", WEBP);
    if (p === "/" && u.searchParams.has("s")) {
      const q = (u.searchParams.get("s") ?? "").normalize("NFC").toLowerCase();
      return html(q.includes("ngôn triều mộ") || q.includes("tiền nhiệm") ? "search.html" : "search-empty.html");
    }
    if (p === "/") return html("home.html");
    if (p === SLUG) return html("story.html", chapters === 10 ? undefined : (t) => withChapters(t, chapters));
    const chap = new RegExp(`^${SLUG}chuong-(\\d+)/$`).exec(p);
    if (chap && Number(chap[1]) >= 1 && Number(chap[1]) <= chapters) return html("chapter-open.html", chapterHtml ? (t) => chapterHtml(Number(chap[1]), t) : undefined);
    send(404, "text/plain", "not found");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}/`;
  const close = () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); });
  return { base, requests, from, close };
}

/** The story page with `n` open chapters in its one toc page. */
function withChapters(html, n) {
  const rows = Array.from({ length: n }, (_, i) => `<div class="chuong-row" data-o="${i + 1}"><a href="${SLUG}chuong-${i + 1}/">Chương ${i + 1}</a></div>`).join("\n");
  return html
    .replace('data-total="10"', `data-total="${n}"`)
    .replace(/(<div class="chuong-list js-chap-list"[^>]*>)[\s\S]*?(<div class="cboth"><\/div>)/, (_m, a, b) => `${a}\n${rows}\n${b}`);
}

/** Env the app needs to see only this fake truyenhh.com (the harness copies process.env). */
export function useTruyenhhEnv(base) {
  process.env.N2A_E2E = "1";
  process.env.N2A_SOURCE_BASE_TRUYENHH_COM = base;
  delete process.env.N2A_SOURCE_BASE_WEBNOVEL_VN;
}
