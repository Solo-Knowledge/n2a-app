// A local stand-in for webnovel.vn for the e2e: serves the real-structure fixtures of src/core/sources/fixtures/webnovel-vn
// with every absolute address of the site rewritten to this server. Middle toc pages answer story.html, chapters 1-20 are open,
// the rest locked, the cover is a tiny webp. `setDelay(ms)` slows every chapter answer (to close the app mid-download), `setTocDelay(ms)` every toc page answer (to close it mid-check).
// `setState({ lastChapter, openUpTo, gone, changed })` changes the "site" between checks (phase 6b): the toc pages are generated
// (20 chapters per page, titles "Chương giả N", `gone` chapters left out, the last page holds the chapters after 3620 up to
// `lastChapter`), chapters up to `openUpTo` are open, a `changed` chapter answers another dummy text.
// `setLimit({ after, retryAfter })` plays a site that limits the requests: after `after` more requests every page but
// robots.txt answers 429 with `Retry-After: retryAfter` (seconds), until `setLimit(null)`; those answers are listed in `limited`.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

const WEBP = Buffer.from("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==", "base64");
const SLUG = "/huyen-giam-tien-toc/";
const LAST_PAGE = 182;
const PER_PAGE = 20;

/** @returns {Promise<{ base: string; requests: string[]; limited: string[]; setDelay(ms: number): void; setTocDelay(ms: number): void; setState(s: { lastChapter?: number; openUpTo?: number; gone?: number[]; changed?: number[] }): void; setLimit(o: { after: number; retryAfter: number } | null): void; close(): Promise<void> }>} */
export async function startFixtureServer(dir) {
  const requests = [];
  const limited = [];
  /** @type {{ left: number; retryAfter: number } | null} */
  let limit = null;
  let delay = 0;
  let tocDelay = 0;
  const state = { lastChapter: 3635, openUpTo: 20, gone: new Set(), changed: new Set() };
  let base = "";
  const file = (n) => readFileSync(join(dir, n), "utf8");
  // A toc page: the fixture's own page with its chapter list replaced by the generated entries of that page.
  const tocPage = (k) => {
    const from = (k - 1) * PER_PAGE + 1;
    const to = k >= LAST_PAGE ? state.lastChapter : Math.min(k * PER_PAGE, state.lastChapter);
    let items = "";
    for (let n = from; n <= to; n++) {
      if (state.gone.has(n)) continue;
      items += `<a href="https://webnovel.vn${SLUG}chuong-${n}/" title="Chương ${n}: Chương giả ${n}" class="chapter-item__link"><span class="chapter-item__index" aria-hidden="true">${n}</span><span class="chapter-item__title">Chương giả ${n}</span></a>\n`;
    }
    return file(k >= LAST_PAGE ? "toc-last.html" : "story.html").replace(/(<ol class="chapter-list"[^>]*>)[\s\S]*?(<\/ol>)/, (_m, a, b) => `${a}\n${items}${b}`);
  };
  const rewrite = (t) => t.replaceAll("https://cdn.webnovel.vn/", `${base}cdn/`).replaceAll("https://webnovel.vn/", base);
  const server = createServer((req, res) => {
    const u = new URL(req.url ?? "/", "http://x");
    requests.push(u.pathname + u.search);
    const send = (status, type, body) => { res.writeHead(status, { "content-type": type }); res.end(body); };
    const html = (n) => send(200, "text/html; charset=utf-8", rewrite(file(n)));
    const p = u.pathname;
    if (p === "/robots.txt") return send(200, "text/plain; charset=utf-8", file("robots.txt"));
    if (limit && limit.left-- <= 0) {
      limited.push(u.pathname + u.search);
      res.writeHead(429, { "content-type": "text/plain", "retry-after": String(limit.retryAfter) });
      return void res.end("too many requests");
    }
    if (p.startsWith("/cdn/")) return send(200, "image/webp", WEBP);
    if (p === "/") return html("home.html");
    if (p === "/tim-kiem/") return html((u.searchParams.get("tukhoa") ?? "").normalize("NFC").toLowerCase().includes("huyền giám") ? "search.html" : "search-empty.html");
    const tocSend = (k) => void setTimeout(() => send(200, "text/html; charset=utf-8", rewrite(tocPage(k))), tocDelay);
    if (p === SLUG) return tocSend(1);
    const page = new RegExp(`^${SLUG}(\\d+)/$`).exec(p);
    if (page) return tocSend(Math.min(Number(page[1]), LAST_PAGE));
    const chap = new RegExp(`^${SLUG}chuong-(\\d+)/$`).exec(p);
    if (chap) {
      const n = Number(chap[1]);
      return void setTimeout(() => {
        if (n > state.openUpTo) return html("chapter-locked.html");
        send(200, "text/html; charset=utf-8", rewrite(state.changed.has(n) ? file("chapter-open.html").replaceAll("Đoạn giả số", "Đoạn giả mới số") : file("chapter-open.html")));
      }, delay);
    }
    send(404, "text/plain", "not found");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}/`;
  return {
    base,
    requests,
    limited,
    setDelay: (ms) => { delay = ms; },
    setTocDelay: (ms) => { tocDelay = ms; },
    setState: (s) => {
      if (s.lastChapter !== undefined) state.lastChapter = s.lastChapter;
      if (s.openUpTo !== undefined) state.openUpTo = s.openUpTo;
      if (s.gone) state.gone = new Set(s.gone);
      if (s.changed) state.changed = new Set(s.changed);
    },
    setLimit: (o) => { limit = o ? { left: o.after, retryAfter: o.retryAfter } : null; },
    close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }),
  };
}
