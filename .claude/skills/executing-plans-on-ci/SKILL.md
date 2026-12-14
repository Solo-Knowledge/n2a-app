---
name: executing-plans-on-ci
description: Run a superpowers plan unattended on GitHub Actions (.github/workflows/execute-plan.yml, plan-runner), which opens a PR when it stops. Use at every plan execution handoff: offer it as option 3 beside Subagent-Driven and Inline Execution. Also use when the user asks to run, resume or check a plan on CI.
---

# Executing plans on CI

`.github/workflows/execute-plan.yml` calls `Solo-Knowledge/plan-runner`. On a runner, Claude (default model `claude-sonnet-5-5`) works through the plan with `superpowers:subagent-driven-development` for up to 4 iterations of about 5.5 hours each. When it stops it opens or updates a PR against `base`. Progress lives in a ledger on the work branch, so a second dispatch on the same branch resumes the run.

## The handoff

When `superpowers:writing-plans` (or anyone) asks how to execute a plan, list three options:

1. **Subagent-Driven**: in this session, per `superpowers:subagent-driven-development`.
2. **Inline Execution**: in this session, per `superpowers:executing-plans`.
3. **CI (plan-runner)**: unattended on GitHub Actions; the user reviews the PR it opens. Fits long plans and plans the user wants off this machine.

Options 1 and 2 follow their own skills. Option 3 follows the steps below.

Inside a plan-runner run (`GITHUB_ACTIONS=true`) you are already the executor: follow the runner's prompt and skip this skill.

## Steps for option 3

1. **Check the plan format.** Each task is a `### Task N: ...` heading (the runner counts them), and the first `# ` heading, minus ` Implementation Plan`, becomes the PR title. Done when `grep -c '^### Task [0-9]' <plan>` equals the number of tasks in the plan and the title reads well as a PR title.
2. **Pick the inputs.** `branch`: a new kebab-case branch in Vietnamese without diacritics, like the repo's others (`giai-doan-6b-dong-bo-nguon`), or an existing branch to resume. `base`: default `main`. `max_iterations`: `1`–`4`, default `4`. Done when the user has confirmed all three.
3. **Publish the plan.** The runner reads the plan from `branch` if that branch exists on `origin`, otherwise from `base`. Commit the plan (and the spec it cites) and push to that branch, with the user's go-ahead. Done when `git ls-remote origin <branch-or-base>` shows the commit you pushed and `git show origin/<ref>:<plan>` prints the plan.
4. **Carry over local progress.** Only if tasks of this plan were already done in a local subagent-driven run: the working ledger `.superpowers/sdd/<slug>/` is untracked, so run `scripts/sdd-ledger.sh export <plan>` from a clone of `Solo-Knowledge/plan-runner` (clone it into the scratchpad) while standing in this repo on `branch`. It stages a copy in `.superpowers/ledger/<slug>/`; commit and push it. Done when `git ls-tree -r origin/<branch> .superpowers/ledger` lists `progress.md`.
5. **Dispatch.** Dispatching spends the user's Claude quota or API budget for hours, so get an explicit yes for this exact command first:

   ```bash
   gh workflow run execute-plan.yml --ref main -f plan=<plan> -f branch=<branch> -f base=<base> -f max_iterations=<n>
   ```

   `--ref main` because the workflow and `.github/actions/plan-runner-setup` (Node 24, `npm ci`) are taken from the dispatching ref. Done when `gh run list --workflow=execute-plan.yml --limit 1 --json databaseId,url,status,createdAt` shows a run created just now, and you have given the user its URL.
6. **Hand back.** The run takes hours; report the URL and stop rather than watch it. Done when the user knows the run URL and the outcome table below.

## Outcomes

The finished run leaves one of these on the PR:

| Status | Meaning | Next |
| --- | --- | --- |
| `done` | Every task done | Review the PR |
| `continue` | Progress made, tasks left | The run chains the next iteration itself |
| `stopped:blocked` | Claude reported a blocker | Read the draft PR, fix the cause, dispatch again on the same `branch` |
| `stopped:no-progress` | An iteration finished no task | Same as blocked |
| `stopped:cap` | `max_iterations` used up | Dispatch again on the same `branch` |
| `stopped:error` | Setup or push failed | Check the run log |

To check a run: `gh run view <id>`, and `gh pr list --head <branch>` for its PR.

To continue on this machine after a CI run: pull `branch`, run `scripts/sdd-ledger.sh import <plan>` from the plan-runner clone, then follow option 1.

## Limits

- One executor per branch at a time: a local session and a CI run on the same `branch` overwrite each other's ledger and commits.
- The bot edits nothing under `.github/workflows/`. A plan that needs a workflow change writes it up for a human in `docs/ci-workflow-changes.md`, guarded by `src/boundaries/workflows.test.ts` (see `AGENTS.md`).
- The repo secrets `CLAUDE_CODE_OAUTH_TOKEN` and `PLAN_RUNNER_TOKEN` are set. When a run fails on auth, send the user to the plan-runner README; secrets are theirs to change.
