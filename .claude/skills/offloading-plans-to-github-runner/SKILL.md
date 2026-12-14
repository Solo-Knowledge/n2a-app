---
name: offloading-plans-to-github-runner
description: Offload a superpowers plan to a GitHub-hosted runner (.github/workflows/execute-plan.yml, Solo-Knowledge/plan-runner) so the user does not wait for this session to execute it; the runner opens a PR when it stops. Use at every plan execution handoff, offered as option 3 beside Subagent-Driven and Inline Execution. Also use when the user asks to offload, resume or check a plan run on GitHub.
---

# Offloading plans to a GitHub runner

Executing a plan in this session ties the user to it for hours. **Offloading** hands the execution to a GitHub-hosted runner instead: `.github/workflows/execute-plan.yml` calls the reusable workflow `Solo-Knowledge/plan-runner/.github/workflows/execute-plan.yml@v1`, which starts Claude (default `claude-sonnet-5-5`) on the runner and has it execute the plan with `superpowers:subagent-driven-development`, the same way option 1 would here. The user is free the moment the run is dispatched and comes back to a PR.

The runner is just a remote machine doing the implementation work; the run is not a test/check job. The repo's real CI (`ci.yml`) still runs on the PR afterwards like on any other PR.

How the runner works, in brief (source: `~/projects/plan-runner`, its README is the reference):

- Up to 4 chained iterations, each about 5.5 hours. After `stop_after_minutes` (default 270) an iteration takes no new task, checkpoints, and pushes.
- Progress lives in a ledger committed on the work branch (`.superpowers/ledger/<slug>/`), so the next iteration, or a new dispatch on the same `branch`, resumes where it stopped.
- When it stops it opens or updates a PR from `branch` to `base`.

## The handoff

When `superpowers:writing-plans` (or anyone) asks how to execute a plan, list three options:

1. **Subagent-Driven**: in this session, per `superpowers:subagent-driven-development`. The user waits.
2. **Inline Execution**: in this session, per `superpowers:executing-plans`. The user waits.
3. **Offload to GitHub runner (plan-runner)**: the same subagent-driven execution on a GitHub runner; the user leaves and reviews the PR it opens. Fits any plan the user does not want to sit through, especially long ones.

Options 1 and 2 follow their own skills. Option 3 follows the steps below.

Inside a plan-runner run (`GITHUB_ACTIONS=true`) you are the executor on the runner: follow the runner's prompt and skip this skill.

## Steps for option 3

1. **Check the plan format.** Each task is a `### Task N: ...` heading (the runner counts them to know when the plan is done), and the first `# ` heading, minus ` Implementation Plan`, becomes the PR title. Done when `grep -c '^### Task [0-9]' <plan>` equals the number of tasks in the plan and the title reads well as a PR title.
2. **Pick the inputs.** `branch`: a new kebab-case branch in Vietnamese without diacritics, like the repo's others (`giai-doan-6b-dong-bo-nguon`), or an existing branch to resume. `base`: default `main`. `max_iterations`: `1`–`4`, default `4`. Done when the user has confirmed all three.
3. **Publish the plan.** The runner checks out `branch` if it exists on `origin`, otherwise creates it from `base`, and reads the plan from there. Commit the plan (and the spec it cites) and push to that ref, with the user's go-ahead. Done when `git show origin/<branch-or-base>:<plan>` prints the plan you committed.
4. **Carry over local progress.** Only if tasks of this plan were already done in a local subagent-driven run: the working ledger `.superpowers/sdd/<slug>/` is untracked. Standing in this repo on `branch`, run `bash <plan-runner>/scripts/sdd-ledger.sh export <plan>` (use `~/projects/plan-runner` if present, else clone `Solo-Knowledge/plan-runner` into the scratchpad). It stages a copy in `.superpowers/ledger/<slug>/`; commit and push it. Done when `git ls-tree -r origin/<branch> .superpowers/ledger` lists `progress.md`.
5. **Dispatch.** A run spends the user's Claude quota or API budget for hours, so get an explicit yes for this exact command first:

   ```bash
   gh workflow run execute-plan.yml --ref main -f plan=<plan> -f branch=<branch> -f base=<base> -f max_iterations=<n>
   ```

   `--ref main` because the workflow file and `.github/actions/plan-runner-setup` (Node from `.nvmrc`, `npm ci`) are taken from the dispatching ref, not from `branch`. Done when `gh run list --workflow=execute-plan.yml --limit 1 --json databaseId,url,status,createdAt` shows a run created just now.
6. **Hand back.** Give the user the run URL and the outcome table below, then end the turn. The point of offloading is that nobody waits: leave the run alone unless the user asks you to check it.

## Outcomes

The finished run leaves one of these statuses on the PR:

| Status | Meaning | Next |
| --- | --- | --- |
| `done` | Every task done | Review the PR |
| `continue` | Progress made, tasks left | The run chains the next iteration itself |
| `stopped:blocked` | Claude reported a blocker | Read the draft PR, fix the cause, dispatch again on the same `branch` |
| `stopped:no-progress` | An iteration finished no task | Same as blocked |
| `stopped:cap` | `max_iterations` used up | Dispatch again on the same `branch` |
| `stopped:error` | Setup or push failed | Read the run log |

To check a run when asked: `gh run view <id>` (or `gh run list --workflow=execute-plan.yml`), and `gh pr list --head <branch>` for its PR.

To take the work back to this machine: pull `branch`, run `bash <plan-runner>/scripts/sdd-ledger.sh import <plan>`, then follow option 1.

## Limits

- One executor per branch at a time: a local session and a runner on the same `branch` overwrite each other's ledger and commits. The workflow's `concurrency` group already queues two dispatches on the same branch.
- The runner's bot edits nothing under `.github/workflows/`. A plan that needs a workflow change writes it up for a human in `docs/ci-workflow-changes.md`, guarded by `src/boundaries/workflows.test.ts` (see `AGENTS.md`).
- The repo secrets `CLAUDE_CODE_OAUTH_TOKEN` and `PLAN_RUNNER_TOKEN` are set. When a run fails on auth, point the user to the plan-runner README; secrets are theirs to change.
