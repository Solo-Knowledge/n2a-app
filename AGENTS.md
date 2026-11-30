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
```

`uv run pytest -m network` runs real edge-tts tests; it needs the network and
is not part of the checks.

## Software factory

`/factory run` builds every open GitHub issue labeled `factory` through
intake → spec → build → gate → review → approve, one PR per issue. State is in
`factory/jobs/` (gitignored); `factory/bin/job` is its only writer. Checks:
`factory/checks.sh`. Dashboard: `cd factory && python3 -m http.server`, then
open http://localhost:8000/dashboard.html.

Each job works in its own git worktree, a full checkout of the repo at
`.worktrees/<job-id>` (gitignored). A tool run from the repo root that doesn't
read `.gitignore` sees those copies too; exclude `.worktrees/` in its config.
