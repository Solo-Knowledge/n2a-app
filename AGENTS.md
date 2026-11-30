# AGENTS.md — n2a

`n2a` is a Python (≥ 3.11) CLI that turns a Vietnamese `.txt` novel (UTF-8)
into one `.mp3` via pluggable TTS providers (default: edge-tts) and ffmpeg.
User-facing text (CLI messages, README, docs) is in Vietnamese.

Read before changing an area:

- `docs/thiet-ke-he-thong.md`: architecture, module boundaries, data flow.
- `docs/nghiep-vu.md`: business rules (chunking, retries, coverage check).
- `README.md` → "Thêm provider mới" when adding a provider.

Boundary rule: core code imports only `providers/base.py`; a provider's library
(e.g. `edge_tts`) is imported only inside its own module.

## Setup (fresh checkout)

Needs [uv](https://docs.astral.sh/uv/) and `ffmpeg`/`ffprobe` on `PATH`.
No env files.

```bash
uv sync
```

There is no dev server. Run the tool with `uv run n2a --help`.

## Validation

Same commands as `factory/checks.sh`:

```bash
uv sync --frozen
uv run --frozen pytest -q     # offline tests, fake provider
uv build --out-dir <tmpdir>
npm ci
N2A_OUT_DIR=<tmpdir>/ts npm run check
```

`uv run pytest -m network` runs real edge-tts tests; it needs the network and
is not part of the checks.

## Setup TypeScript

Phase 0 of the TypeScript rewrite lives beside the Python code (Python stays
until the end of phase 1a). Needs Node 24 (`.nvmrc`; same major as the Node
inside Electron 45).

```bash
npm ci
npm run check   # typecheck → vitest → build CLI → build app → smoke
```

- Layout: `src/core` (pure TS), `src/cli` (Node only), `src/main`,
  `src/preload`, `src/renderer` (Electron). `src/boundaries/repo.test.ts`
  enforces who may import what, including that an edge-tts library is imported
  only in `src/core/providers/edge.ts`.
- Build output goes to `dist/` (`dist/cli/n2a.js`, `dist/app/`), or to
  `$N2A_OUT_DIR` when set. Never `out/`: it holds the Python `.mp3` files.
- Run the CLI with `node dist/cli/n2a.js --help`. There is no `bin` entry until
  the Python `n2a` command is removed (phase 1a).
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
- CI (`.github/workflows/ci.yml`) runs `npm ci && npm run check` on
  `ubuntu-latest` and `windows-latest`.

## Software factory

`/factory run` builds every open GitHub issue labeled `factory` through
intake → spec → build → gate → review → approve, one PR per issue. State is in
`factory/jobs/` (gitignored); `factory/bin/job` is its only writer. Checks:
`factory/checks.sh`. Dashboard: `cd factory && python3 -m http.server`, then
open http://localhost:8000/dashboard.html.

Each job works in its own git worktree, a full checkout of the repo at
`.worktrees/<job-id>` (gitignored). A tool run from the repo root that doesn't
read `.gitignore` sees those copies too; exclude `.worktrees/` in its config.
