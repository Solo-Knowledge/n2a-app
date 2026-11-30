#!/usr/bin/env bash
# The repo's checks. Exit 0 only when the branch is fit to review.
#
# The gate runs this script from the main checkout with the job's worktree as
# the working directory. Keep it fast, deterministic and non-interactive: no
# watch modes, no prompts, nothing that rewrites files.
set -euo pipefail

# Fresh worktrees have no .venv; install exactly what uv.lock pins.
uv sync --frozen --quiet

# Offline test suite (pyproject's addopts excludes the `network` marker).
uv run --frozen pytest -q

# Build the wheel and sdist into a throwaway dir so nothing in the tree changes.
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
uv build --quiet --out-dir "$out"
