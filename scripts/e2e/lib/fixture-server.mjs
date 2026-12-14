// A local stand-in for webnovel.vn for the e2e: serves the real-structure fixtures of src/core/sources/fixtures/webnovel-vn
// with every absolute address of the site rewritten to this server. Middle toc pages answer story.html, chapters 1-20 are open,
// the rest locked, the cover is a tiny webp. `setDelay(ms)` slows every chapter answer (to close the app mid-download).
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

const WEBP = Buffer.from("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==", "base64");
const SLUG = "/huyen-giam-tien-toc/";
const LAST_PAGE = 182;
const OPEN_UPTO = 20;

/** @returns {Promise<{ base: string; requests: string[]; setDelay(ms: number): void; close(): Promise<void> }>} */
export async function startFixtureServer(dir) {
  const requests = [];
  let delay = 0;
  let base = "";
  const file = (n) => readFileSync(join(dir, n), "utf8");
  const rewrite = (t) => t.replaceAll("https://cdn.webnovel.vn/", `${base}cdn/`).replaceAll("https://webnovel.vn/", base);
  const server = createServer((req, res) => {
    const u = new URL(req.url ?? "/", "http://x");
    requests.push(u.pathname + u.search);
    const send = (status, type, body) => { res.writeHead(status, { "content-type": type }); res.end(body); };
    const html = (n) => send(200, "text/html; charset=utf-8", rewrite(file(n)));
    const p = u.pathname;
    if (p === "/robots.txt") return send(200, "text/plain; charset=utf-8", file("robots.txt"));
    if (p.startsWith("/cdn/")) return send(200, "image/webp", WEBP);
    if (p === "/") return html("home.html");
    if (p === "/tim-kiem/") return html((u.searchParams.get("tukhoa") ?? "").normalize("NFC").toLowerCase().includes("huyền giám") ? "search.html" : "search-empty.html");
    if (p === SLUG) return html("story.html");
    const page = new RegExp(`^${SLUG}(\\d+)/$`).exec(p);
    if (page) return html(Number(page[1]) >= LAST_PAGE ? "toc-last.html" : "story.html");
    const chap = new RegExp(`^${SLUG}chuong-(\\d+)/$`).exec(p);
    if (chap) return void setTimeout(() => html(Number(chap[1]) <= OPEN_UPTO ? "chapter-open.html" : "chapter-locked.html"), delay);
    send(404, "text/plain", "not found");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}/`;
  return {
    base,
    requests,
    setDelay: (ms) => { delay = ms; },
    close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }),
  };
}
