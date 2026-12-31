# Task 16 report: script chạy thử tải qua proxy

Status: DONE. Commit `cc34ae0` (`chore(proxy): script chạy thử tải qua proxy`).

## Files
- `scripts/try-proxy-source.mjs` (new): `check --proxies <file>` and `load --proxies <file> --story <url> [--max 60] [--per-minute 15] [--mode perRequest] --yes`.
  - Core bundled by esbuild (stdin entry re-exporting PoliteClient, FaultRules, SourceHistory, DEFAULT_LIMIT, assertHostAllowed, builtinSources, parseProxies, ProxyPool, checkProxies/homeIp/CHECK_URL) into `mkdtemp(tmpdir, "n2a-try-proxy-core-")`, removed in `finally`.
  - History `SourceHistory.load(null)` (memory only). Never writes config.json or any file.
  - Before any network: `assertHostAllowed` on story host, check-page host and every proxy host (GITHUB_ACTIONS=true + real truyenhh.com → `OutsideBlocked`, exit 1).
  - Usage errors, `--max > 60`, missing `--yes` → exit 1 before bundling/any call; without `--yes` it prints "tối đa <max+5> lượt" (max chapters + robots.txt + story page + up to 3 toc pages).
  - load: `ProxyPool` (mode from `--mode`; `fixed` = first line), limit `{ ...DEFAULT_LIMIT, perMinute }`, explicit `pool.check()` first, then toc + first `--max` chapters through `PoliteClient` whose gate is a wrapper over the pool: counts site calls (reports with a status) per exit IP, returns `stop` right after the first 429/401/403 (so no retry) and once the budget (max+5) is spent. Blocked → exit 2, prints `Bị chặn: HTTP <s> qua IP <ip> sau <n> lượt gọi trang.` Per chapter: `#<index> <ip> <status> <ms> ms <n> ký tự`; end: `Xong N chương.`, calls per IP, total time. SIGINT aborts cleanly.
  - `N2A_PROXY_CHECK_URL` honoured only with `N2A_E2E=1` (same as controller); a test site base via `N2A_E2E=1` + `N2A_SOURCE_BASE_*` (builtinSources).
  - Output: only proxy ids (no password, `ProxyLine.id`), IPs, numbers, source name; bad proxy lines shown as line number + reason only.
- `scripts/e2e/flows/try-proxy.mjs` (new), registered in `run-all.mjs`. No Electron. Covers every Step 1 point: check (4 lines, one dead → `connect`, "Đạt 3/4, 3 IP ra khác nhau", site 0 requests), no `--yes` (exit 1, max printed, 0 site requests, no new tunnels), `--max 61` (exit 1), GITHUB_ACTIONS OutsideBlocked (exit 1, no tunnels), load 20 chapters (every site request from a proxy exit 127.0.0.1x), 429 and 403 runs (exactly one blocked call, last request is the blocked one, exit 2, IP + call count printed), no password/title/content in any output, git status unchanged, work dir unchanged, bundle dir removed.
- `scripts/e2e/lib/truyenhh-server.mjs`: options `chapters` (default 10: story page byte-identical to before) and `answer(path)` (status to send instead), plus `from[]` (client address per request).
- `AGENTS.md`, `docs/ROADMAP.md`: one line each (ROADMAP item ticked, noting nothing tried for real).

## Verification
- TDD: flow written first, failed (script missing), then passed.
- `node scripts/e2e/flows/try-proxy.mjs`: PASS (37 checks).
- `N2A_OUT_DIR=dist/chk.* npm run check`: PASS (typecheck, vitest 105 files / 1794 passed, 1 skipped, build app, build e2e tools, smoke OK).
- Under `xvfb-run -a`: `discover-truyenhh`, `clean`, `text-config`, `try-proxy` flows PASS (the first two use the changed truyenhh server). Full `run-all` not run.
- Nothing real was contacted: only loopback fakes.

## Decisions / deviations
- `ProxyStore` not used: it always reads `<dir>/proxies.txt`, while `--proxies` takes any path; the script uses `parseProxies(readFileSync(file))` (what `ProxyStore.read` does).
- Max-call figure = `--max + 5` (for 60: 65, matching the real-run plan's "khoảng 65 lượt gọi"), also enforced as a hard budget.
- Connect failures through a proxy do not count as site calls (only answers with an HTTP status do).
- `check` exits 0 even when no line passes (the result lines say so); offline home → exit 1.

## For the PR, "Cần người kiểm tra" (Step 6)
- None of the tasks of `docs/superpowers/plans/2026-12-31-proxy-nguon-truyen-chay-that.md` (L2–L7) are done; nothing has been tried with a real proxy or a real site. The script has only run against fakes on loopback.
