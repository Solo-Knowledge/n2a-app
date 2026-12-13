# AGENTS.md — n2a

`n2a` turns a Vietnamese `.txt` novel (UTF-8) into audio. It is being rebuilt
in TypeScript as a Node CLI plus an Electron desktop app, phase by phase (see
`docs/superpowers/specs/2026-11-30-n2a-roadmap-design.md`). Phases 0, 1a, 1b, 2, 3a and 3b are
done, 3c (installer, tray, `PATH`) is implemented but not yet verified on a real Windows machine: `n2a convert` / `n2a voices` match the earlier Python MVP (now only on
the `backup` branch), and the library / job / `n2a run` commands manage many
stories and chapters from the terminal, the app (3a) manages the same library, and 3b's in-app player was later removed (`docs/superpowers/specs/2026-12-01-bo-trinh-phat-design.md`): videos are watched in an external player, and the story screen's "Mở thư mục video" opens the story's `out/` folder (`openStoryFolder` → `Library.ensureOutDir` + `shell.openPath`).
**New direction (2026-12-13, `docs/superpowers/specs/2026-12-13-dinh-huong-moi-design.md`):** the CLI and the crawler plan are dropped (phase 4 removes `src/cli`, the launcher, `PATH`, the zip package); chapters will produce `.mp3` + `.srt` instead of `.mp4`; a Discover tab (story sources in `src/core/sources/`, first webnovel.vn, free chapters only) and a separate multi-chapter video composer come next. Do not add features to the CLI. The notes below describe the code as it is today.
User-facing text (CLI messages, UI, README, docs) is in Vietnamese.

Read before changing an area:

- `docs/superpowers/specs/`: roadmap and one spec per phase.
- `docs/nghiep-vu.md`: business rules (chunking, retries, coverage check).
- `docs/thiet-ke-he-thong.md`: architecture, module map, intentional
  differences from the Python version.

## Setup (fresh checkout)

Needs Node 24 (`.nvmrc`; same major as the Node inside Electron 45). No env
files.

```bash
npm ci
```

- Library (phase 2): `src/core/library` holds every operation (SQLite via `node:sqlite`, only in `store.ts`); `src/cli/library-cli.ts` is a thin shell. Lower core modules never import `core/library`. `--json` contract: `docs/cli-json.md`. The thumbnail font lives in `assets/fonts/` and is copied beside the CLI bundle by `build:cli` / `package:win`.
- Kept voice (spec `docs/superpowers/specs/2026-12-04-file-tam-giu-lai-design.md`): after a render `.work/<chapterId>/` stays (chunk cache) for `settings.work_keep_hours` (default 48, 0 = do not keep) from the chapter's last use (`chapters.work_used_at`). `Library.sweepWork()` (on opening a library, in the controller, and when the queue empties) and `cleanCache()` both go through `removeWorkEntry`: skip chapters in an unfinished job, re-check, rename into `.work/.trash/`, then delete (failed deletes go to `pending_deletes`). A pending path is only deleted while nothing alive uses it (`Library.pendingState`): a story with that slug, or a chapter whose file name matches, drops the row instead; a slug waiting in `pending_deletes` or still on disk is never given to a new story. Only `.work/` is ever touched, never `out/`, `stories/` or `library.db`. `ChapterStatus.audio/audioExpiresAt` come from the `chapters.work_*` snapshot plus one `existsSync`. The snapshot also holds `work_cache_key` = `cacheIdentity(provider)` (`pipeline.ts`: `maxChunkChars` + `cacheTag` + `CHUNKER_VERSION`); `audioOf` compares it with the effective provider (built once per listing), so a changed chunk size, cache tag or chunker lowers the label to "can-tao". `NULL` (rendered before the column existed) or a provider that cannot be built never lowers the label. **Raise `CHUNKER_VERSION` (`text/chunker.ts`) whenever `chunkParagraphs` changes its output**; the fingerprint test in `chunker.test.ts` fails to remind you. `sweepWork({ signal })` runs in the background in the app (`Controller.scheduleSweep`/`stopSweep`, aborted and awaited before the library closes) and at the end of `n2a run` in the CLI (nothing printed under `--json`). After a published render `pruneStaleHashDirs` deletes the older 16-hex folders of `.work/<id>`; a chapter whose publish failed loses `video.mp4/.srt` (and, with keep hours 0, its whole cache folder).
- Providers (spec `docs/superpowers/specs/2026-12-03-provider-custom-design.md`, which replaced the Azure/Google/OpenAI part of `2026-12-01-nhieu-provider-tts-design.md`): Edge (always there, not removable, no key) plus any number of the user's own **custom providers**, OpenAI-compatible gateways of three kinds: `tts` (`POST {baseUrl}/audio/speech`, `src/core/providers/openai-compatible.ts`), `image` (`POST {baseUrl}/images/generations`, `openai-compatible-image.ts`, an `ImageGenerator`) and `text` (`POST {baseUrl}/chat/completions`, `openai-compatible-text.ts`, a `TextGenerator`). The top-level `ai` key of `config.json` (`ai.coverImage`, `ai.summaryText`, written by `setAiChoice`) says which image/text provider the AI features use; `pickAiProvider` falls back to the only provider of the kind (spec `docs/superpowers/specs/2026-12-03-noi-anh-bia-provider-custom-design.md`). Each one is an entry `providers.<id>` of the user's **`config.json`** (`N2A_CONFIG_DIR` in tests), never in the library folder; the id (`c-` + 6 `[a-z0-9]`) is what the library stores. Read and written only through `src/core/user-config.ts` (every write merges: read → change → temp file → rename, mode `0600` off Windows; a file that exists but cannot be read or parsed is refused, never replaced, so keys are not wiped) and `src/core/providers/config.ts` (typed entries; a write touches only `providers`, drops entries with no `kind` such as the old Azure/Google/OpenAI keys, and keeps entries whose `kind` it does not know). Like all of `core/providers`, both never import `core/library` (nor `core/ai`). Providers **call REST with `fetch`, no SDK**: `src/core/providers/http.ts` sorts failures into transient/permanent; add no dependency. A voice is a **(provider, voice) pair** (`settings.provider/voice`, `stories.provider/voice`, both null or both set); the worker builds each chapter's provider with `getProvider(id)`, which re-reads `config.json`, so a provider saved a moment ago applies at once, and an id that is gone (or an image provider) fails only its own chapters. A custom provider's chunk cache key includes a hash of its `baseUrl`/`model`/`extra` (`cacheTag`). **`N2A_PROVIDER=fake` plays every TTS provider** (`getProvider`, app and worker; a custom one keeps its configured voice list) and makes image providers `FakeImageGenerator`: chapters still record the provider they were meant for. Voice samples in Settings play through Web Audio (`src/renderer/src/sample.ts`): the renderer CSP has no `media-src`, so an `<audio>` on a `data:` URL would be blocked.
- Export / import of settings (spec `docs/superpowers/specs/2026-12-04-import-export-settings-design.md`, phase 1 = core + app; the CLI is phase 2): `src/core/providers/transfer.ts` (file format `n2a-settings` v1, `buildProviderExport`, `parseSettingsFile`, `planProviderImport`, `applyProviderImport`) and `src/core/library/settings-transfer.ts` (adds the default voice, rate and auto job). The file **never holds a key** (only `hadKey`). An import only merges: `library`, unknown top-level keys, machine-only providers and unknown-kind entries stay, ids are kept, and the providers and the `ai` choice are written with exactly one `updateUserConfig`; the defaults are written after (a failure there is a partial report, never a rollback). Updating a provider keeps its `apiKey` only while `baseUrl` is the same (trailing `/` ignored), otherwise the key is removed so it never goes to an address a file chose. An entry of a known kind that is wrong refuses the whole file; an unknown kind is skipped with a warning. The app asks `exportSettings` / `previewImportSettings` / `applyImportSettings(token, choices)` (`src/main/api.ts`): the renderer never passes a path (the dialogs run in main, `Dialogs.pickSettingsFile/saveSettingsFile`), the token ties apply to the previewed file (a hash of its text is checked again).
- AI covers (spec `docs/superpowers/specs/2026-12-03-anh-bia-ai-design.md`): `src/core/ai/` holds the contract (`TextProvider.complete(prompt)`, `ImageProvider.generate(prompt, { count })`, `AiNotConfigured` = an `InputError`), the prompts and `withSafeRetry`. It never imports `core/library`. `getTextProvider(env)` / `getImageProvider(env)` give the fakes under `N2A_PROVIDER=fake` (checked first); otherwise `resolveText` / `resolveImage` in `core/ai/index.ts` are the only place that picks a configured provider (`pickAiProvider`), wrapping it in `GatewayTextProvider` / `GatewayImageProvider` (`core/ai/gateway.ts`: `count` sequential calls with `n: 1`) and turning "none", "several, none chosen" and `UnknownProviderError` into `AiNotConfigured`. `core/ai` may import `core/providers`, never the reverse (`src/boundaries/scan.ts`). A WebP answer is converted to PNG (`webpToPng`) in `Library.storeCoverImage`; the real HTTP path is tested against a fake gateway on 127.0.0.1 in `src/core/library/gateway.test.ts`. `Library` gets them through `LibraryOptions.textProvider` / `imageProvider` (CLI and app pass their `env`). A summary retries only `TransientProviderError.retrySafe` (HTTP 429, connection never opened, set by `http.ts`); **an image call is never retried** (it may be billed). Covers wait in `<library>/.cover-tmp/` (removed by `discardCovers`, files older than a day when the library opens) and are picked through `setStory({ thumbnail })`, so the background and outdated rules stay the same. No AI call writes to the database.
- App (phase 3a): `src/main/controller.ts` (Electron-free: opens the library, runs the worker, watches for CLI changes) + `src/main/api.ts` (calls the renderer may make, tested with the fake provider in `controller.test.ts`); `src/main/worker-process.ts` is the `utilityProcess` that runs `runQueue`; `src/shared/ipc.ts` is the main/preload/renderer contract. No business rules in `main`: add them to `core/library`. End-to-end with real Electron: `npm run build:cli && npm run build:app && npm run test:e2e:app` (needs the Electron binary and a display, `xvfb-run -a` on Linux; `N2A_PROVIDER=fake` is set by the script). More flows (cache, settings export/import, story dialog) run with `npm run test:e2e:flows` (`scripts/e2e/flows/`, shared `scripts/e2e/lib/harness.mjs`). CI does not run them yet; the job to paste is in `docs/ci-e2e-app.md`, and the other manual workflow changes are in `docs/ci-workflow-changes.md` (workflow files are not editable by the bot; `src/boundaries/workflows.test.ts` guards them once that note says "đã áp dụng").
- After-review round 2 (spec `docs/superpowers/specs/2026-12-04-dot2-popup-worker-bi-mat-design.md`): `setStory({ backgroundFromThumbnail: false })` stops the background following the thumbnail (`true` = copy it, `undefined` = unchanged). A worker run that fails (`worker-error` event) counts in `Controller`; `WORKER_FAIL_LIMIT` = 3 in a row pause the queue with `pause_reason = "loi-worker"` (`Library.pauseQueue(reason)`), and the e2e for it is `scripts/e2e/worker-fail.mjs`. Settings exports go through `redactExport` (a login or secret-looking parameter in `baseUrl`/`extra` is removed and reported); `http.ts` `redactSecrets` hides keys and URL logins in provider errors, and a `baseUrl` with a login is refused when saved or imported.
- App UI (spec `docs/superpowers/specs/2026-12-01-giao-dien-phong-cach-a-design.md`): dark only; tokens and shared classes in `src/renderer/src/styles.css`, pure display logic (labels, tones, ratios) in `src/renderer/src/view.ts` (unit-tested), icons from `lucide-react`, font `@fontsource/be-vietnam-pro` (bundled, no external URLs; `style-guard.test.ts` enforces it, no emoji in `*.tsx`).
- After-review round 4 (spec `docs/superpowers/specs/2026-12-04-dot4-hoan-thien-app-design.md`): the menu and the window rules live in pure, tested modules `src/main/app-menu.ts`, `window-policy.ts`, `queue-notify.ts` (`index.ts` only wires them: Vietnamese menu, no Reload/DevTools and `devTools: false` when packaged, `will-navigate` and `window.open` refused, system notification only while the window is hidden or minimized). A dialog that holds changes closes through `useCloseGuard` (`ui.tsx`; Esc, backdrop and Huỷ all ask first). `AppState` has `failed` (library would not open, with the reason). `imageData` keeps its 25 MB cap in `api.ts`. A provider's saved key is kept only while its `baseUrl` stays the same address (`sameAddress` in `core/providers/config.ts`, also for the connection test). `requestBytes/requestJson` take `maxBytes` (image answers: 20 MB, JSON 4/3 of that). `generateCovers` returns `warnings` ("Chỉ tạo được k/n ảnh"; the CLI prints them on stderr, `--json` unchanged). `migrate()` in `store.ts` re-reads `user_version` inside the write transaction (two first launches at once). A slug that is a Windows device name gets `-truyen`. `retryPending` puts `.tmp-<id>.*` back before renaming again.
- Installer (phase 3c): `npm run package:installer` (Windows + Go) → electron-builder NSIS per-user (`electron-builder.yml`, `installer/`). `tools/launcher/` is the Go console launcher `bin\n2a.exe` (runs `n2a.exe resources\cli.js` with `ELECTRON_RUN_AS_NODE=1`; the `runAsNode` fuse must stay on); test with `npm run test:launcher`. Tray/single instance live in `src/main/index.ts`, pure parts in `src/main/tray-model.ts`. Version = package.json `major.minor` + `N2A_BUILD_NUMBER`. The CI job is in `docs/ci-installer.md` (bots cannot edit workflows).
- Layout: `src/core` (pure TS), `src/cli` (Node only), `src/main`,
  `src/preload`, `src/renderer` (Electron). `src/boundaries/repo.test.ts`
  enforces who may import what: `core` never imports `electron` or the other
  folders, `cli` never imports `electron` or the app folders, and an edge-tts
  library is imported only in `src/core/providers/edge.ts`.
- Build output goes to `dist/` (`dist/cli/n2a.js`, `dist/app/`), or to
  `$N2A_OUT_DIR` when set. Never `out/`: it may hold the user's `.mp3` files.
- Run the CLI with `node dist/cli/n2a.js --help` after `npm run build:cli`
  (`package.json` has `bin: n2a`, so `npm link` works too).
- ffmpeg/ffprobe come from `ffmpeg-static`/`ffprobe-static` (downloaded by
  `npm ci`, so it needs network). Lookup order: `N2A_FFMPEG`/`N2A_FFPROBE` →
  bundled → `PATH`.
- Tests that call a real TTS service (edge-tts, an OpenAI-compatible gateway) end in
  `.network.test.ts` and run only with `npm run test:network` (manual workflow
  `Network tests` on CI). The gateway one reads `N2A_OAI_BASE_URL` (e.g.
  `http://localhost:20128/v1`), optional `N2A_OAI_KEY`, `N2A_OAI_MODEL`,
  `N2A_OAI_VOICE`, and skips itself without the URL.
- Chunker parity with Python: `src/core/text/golden.test.ts` compares against
  JSON in `src/core/text/fixtures/golden/`, generated by
  `scripts/golden_from_python.py`, which runs only on a worktree of `backup`.
  Never edit the JSON by hand. Chunker code counts code points, not UTF-16
  units; the "line starts lowercase" test is `\p{Lowercase}` to match Python's `islower()`.
- Standalone Windows package (`n2a.exe` = Node SEA + `ffmpeg.exe` +
  `ffprobe.exe`, no Node needed): `npm run package:win` (on Windows; from WSL
  add `-- --node <Windows node.exe, same version> --ffmpeg <Windows ffmpeg.exe>`).
  `src/cli/index.ts` must stay free of top-level await (SEA bundle is CJS).
- Run the app with `npm run build:app && npx electron .`, or `npm run dev:app`.
  Electron downloads its binary on first launch.
- Test files sit beside the source as `*.test.ts`.
- **Byte-exact fixtures:** put sample files in a directory named `fixtures/`.
  `.gitattributes` marks `**/fixtures/** -text`, so git never rewrites their
  BOM or line endings on any OS. Everything else is checked out with LF.
- The preload script is built as CJS (`index.cjs`): an ESM preload must run
  with the sandbox off; CJS keeps it on.
- npm ≥ 12 blocks dependency install scripts unless `allowScripts` in
  `package.json` lists them; approve new ones with
  `npm install-scripts approve <pkg>`.

## Validation

Same commands as CI (`.github/workflows/ci.yml`, on
`ubuntu-latest` and `windows-latest`):

```bash
npm ci
N2A_OUT_DIR=<tmpdir> npm run check   # typecheck → vitest → build CLI → build app → smoke
```

`vitest.setup.ts` points `HOME`, `USERPROFILE`, `APPDATA`, `XDG_CONFIG_HOME` and `N2A_CONFIG_DIR` at a temp folder and clears `N2A_LIBRARY` / `N2A_PROVIDER` for every test file, so tests never see the developer's real `config.json`; a test that needs one of those sets it itself. `N2A_OUT_DIR` must stay inside the repo tree when you run the app e2e (the built app resolves `node_modules` from there).
