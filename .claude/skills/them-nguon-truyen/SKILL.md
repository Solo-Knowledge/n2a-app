---
name: them-nguon-truyen
description: Use when the user wants n2a to support a new story source or site (thêm nguồn truyện, thêm trang truyện, lấy truyện từ một trang web khác), with or without a story or site address, or asks how a source is added.
---

# Adding a story source

A source is one module in `src/core/sources/` that implements `Source` (`types.ts`): `suggestions`, `search`, `story`, `openToc` (a `TocReader`: `pages` and `read(page)`; page 1 is read by `openToc`, any page may be read in any order), `chapter`. The UI, the download queue and the sync with the source work through that interface, so a new source normally needs no change in `src/main`, `src/renderer` or `src/core/library`.

This process is general on purpose. **Problems peculiar to one site go on the list for step 7, and the work goes on**; they do not grow the first version of the source.

The model to follow is truyenhh.com: its spec `docs/superpowers/specs/2026-12-28-nguon-truyenhh-design.md` and the files named below. Read those instead of expecting code here. `<id>` is the host with dashes (`truyenhh-com`), `<site>` its short name (`truyenhh`).

No address given? Ask for one, then start.

## Steps

1. **Short survey.** Open `robots.txt`, the home page, search, one short and one long story, a later toc page and a few chapters, with user-agent `n2a/<version>` and 2 s between requests. Check a path against `robots.txt` before opening it, and leave a disallowed one closed.
   Done when you know the page and the element each of the five functions reads, or that the site has none. Questions from the table below are asked now, before the design.
2. **Short design.** `docs/superpowers/specs/YYYY-MM-DD-nguon-<site>-design.md`: goals, the table "function, page, read from", and the site's peculiarities with what is left for later. A function the site cannot serve gets its behaviour written here: `suggestions` returns no rows; `search` throws an `InputError` saying in Vietnamese that this source has no search (returning `[]` would show "Không có kết quả", as if the site had been searched).
   Done when the user approves it. Then use `superpowers:writing-plans`; steps 3–7 are the content of the plan, and the user picks how it is executed.
3. **Fixtures.** `scripts/capture-fixtures-<site>.mjs` saves pages into `src/core/sources/fixtures/<id>/` with chapter bodies and descriptions replaced by dummy text.
   Done when a search of the fixtures for sentences of the real chapters and descriptions finds nothing.
4. **Module.** `src/core/sources/<id>.test.ts` first, then `src/core/sources/<id>.ts`, with the helpers of `html.ts`.
   Done when the tests pass, including the ones for a missing required element, an empty chapter and a truncated toc.
5. **Registration.** Every item:
   - `src/core/sources/index.ts` (`SOURCES`, with its own `N2A_SOURCE_BASE_<ID>`) and `index.test.ts`
   - `src/core/sources/<id>.network.test.ts`
   - `scripts/e2e/lib/<site>-server.mjs`, `scripts/e2e/flows/discover-<site>.mjs`, and the flow's name in `scripts/e2e/flows/run-all.mjs`
   - the id in `SOURCE_IDS` of `scripts/e2e/lib/harness.mjs`, so `fastSources` lifts its limit in the flows (the default is 5 calls a second)
   - `AGENTS.md` ("Story sources"), `README.md`, `docs/ROADMAP.md`, `docs/thiet-ke-he-thong.md`: `grep -n truyenhh` in these four shows every place that names a source

   Done when the new flow passes.
6. **Check and PR.** `npm run check` (it also builds what the flows need), then `npm run test:e2e:flows` (needs a display: `xvfb-run -a` on Linux without one), then `npm run test:network`. Do step 7, then open the PR once the user agrees to the push, and ask them to save one story in the app, make the audio of one chapter and listen to it.
   Done when the commands pass, the PR is open and the user has been asked to listen.
7. **Left for later.** Write each peculiarity found on the way into `docs/ROADMAP.md` §5, with an example of where it shows (address or chapter number, not story text). It is part of the PR; what the user hears afterwards is added when they report it.
   Done when none of them exists only in the chat or the PR.

## Ask, or note it and go on?

| What you meet | Do |
|---|---|
| The design is ready | Stop for approval |
| The site refuses n2a (401/403, a challenge page) | Stop and report it |
| `robots.txt` disallows a page a function needs | Stop and ask. The exception for truyenhh.com's search was the user's choice for that site only; a new one the user grants is also written into `AGENTS.md` and `docs/ROADMAP.md` §3 |
| Watermark sentences inside the text | Note for step 7. The built-in cuts run only for the sources in `CUT_SOURCES` (`src/core/library/text-rules.ts`); the user can already add a cut rule for the source in the app |
| Masked words, misspellings | Note for step 7; keep the text as the site has it |
| No locked chapter seen | Note for step 7; a page without the chapter's text throws `SourceLayoutChanged` |
| Anything else peculiar to the site that leaves the five functions working | Note for step 7 |

## Limits that always hold

- No real story text in the repo: fixtures, tests, docs, commits, PR.
- An honest user-agent. No way around a login or a locked chapter. A technical barrier on text the site shows every visitor without an account (encoded text, a page that needs JavaScript, a DevTools check) may be worked around; the design names the barrier and the way.
- A missing required element throws `SourceLayoutChanged`; it never becomes an empty list or an empty chapter.
- E2e runs against the local server, never the real site.
