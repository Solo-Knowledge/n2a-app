# AGENTS.md — n2a

`n2a` turns a Vietnamese `.txt` novel (UTF-8) into audio. It is being rebuilt
in TypeScript as a Node CLI plus an Electron desktop app, phase by phase (see
`docs/superpowers/specs/2026-11-30-n2a-roadmap-design.md`). Phase 0 (skeleton
and CI) is done; the CLI and the app are still empty. The earlier Python
version is on the `backup` branch only.
User-facing text (CLI messages, UI, README, docs) is in Vietnamese.

Read before changing an area:

- `docs/superpowers/specs/`: roadmap and one spec per phase.
- `docs/nghiep-vu.md`: business rules (chunking, retries, coverage check),
  written for the Python version but still the reference for the port.
- `docs/thiet-ke-he-thong.md`: the Python version's architecture.

## Setup (fresh checkout)

Needs Node 24 (`.nvmrc`; same major as the Node inside Electron 45). No env
files.

```bash
npm ci
```

- Layout: `src/core` (pure TS), `src/cli` (Node only), `src/main`,
  `src/preload`, `src/renderer` (Electron). `src/boundaries/repo.test.ts`
  enforces who may import what: `core` never imports `electron` or the other
  folders, `cli` never imports `electron` or the app folders, and an edge-tts
  library is imported only in `src/core/providers/edge.ts`.
- Build output goes to `dist/` (`dist/cli/n2a.js`, `dist/app/`), or to
  `$N2A_OUT_DIR` when set. Never `out/`: it may hold the user's `.mp3` files.
- Run the CLI with `node dist/cli/n2a.js --help` after `npm run build:cli`.
  There is no `bin` entry yet (phase 1a adds it).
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

Same commands as `factory/checks.sh` and CI (`.github/workflows/ci.yml`, on
`ubuntu-latest` and `windows-latest`):

```bash
npm ci
N2A_OUT_DIR=<tmpdir> npm run check   # typecheck → vitest → build CLI → build app → smoke
```

## Software factory

`/factory run` builds every open GitHub issue labeled `factory` through
intake → spec → build → gate → review → approve, one PR per issue. State is in
`factory/jobs/` (gitignored); `factory/bin/job` is its only writer. Checks:
`factory/checks.sh`. Dashboard: `cd factory && python3 -m http.server`, then
open http://localhost:8000/dashboard.html.

Each job works in its own git worktree, a full checkout of the repo at
`.worktrees/<job-id>` (gitignored). A tool run from the repo root that doesn't
read `.gitignore` sees those copies too; exclude `.worktrees/` in its config.
