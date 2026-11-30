#!/usr/bin/env bash
# The repo's checks. Exit 0 only when the branch is fit to review.
#
# The gate runs this script from the main checkout with the job's worktree as
# the working directory. Keep it fast, deterministic and non-interactive: no
# watch modes, no prompts, nothing that rewrites files.
set -euo pipefail

# Build output goes into a throwaway dir so nothing in the tree changes.
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT

# Install exactly what package-lock.json pins (node_modules/ is gitignored),
# then the same checks as CI: typecheck → test → build CLI → build app → smoke.
npm ci --no-audit --no-fund
N2A_OUT_DIR="$out" npm run check
