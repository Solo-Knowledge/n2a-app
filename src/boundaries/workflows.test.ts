// Guards the CI workflow files (review 2026-12-04, CB-06/CB-07). The bot cannot edit .github/workflows, so the changes are
// done by hand (docs/ci-workflow-changes.md); these tests wake up when that file says "Trạng thái: đã áp dụng".
// They read the YAML as text (no dependency on a YAML parser), so they check shape, not meaning.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { builtinSources } from "../core/sources";

const root = fileURLToPath(new URL("../..", import.meta.url));
const read = (p: string) => readFileSync(`${root}${p}`, "utf8");
const applied = /^Trạng thái:\s*đã áp dụng\s*$/mu.test(read("docs/ci-workflow-changes.md"));

describe.skipIf(!applied)("workflows after the manual changes", () => {
  test("ci.yml runs on push to main, has workflow-level permissions and a timeout on every job", () => {
    const ci = read(".github/workflows/ci.yml");
    expect(ci).toMatch(/^ {2}push:\s*\n\s+branches: \[main\]/m);
    expect(ci).toMatch(/^permissions:/m);
    const jobs = ci.slice(ci.indexOf("\njobs:")).match(/^ {2}[a-z0-9-]+:\s*$/gm) ?? [];
    expect(jobs.length).toBeGreaterThan(0);
    expect((ci.match(/^ {4}timeout-minutes:/gm) ?? []).length).toBeGreaterThanOrEqual(jobs.length);
  });

  test("the installer has a workflow, or the README says it is not on", () => {
    const has = existsSync(`${root}.github/workflows/installer.yml`);
    const readme = read("README.md");
    expect(has || /Installer[^\n]*chưa bật/u.test(readme)).toBe(true);
  });

  test("a release is published only for a version tag, after the installer job, and only that job may write", () => {
    const yml = read(".github/workflows/installer.yml");
    const release = yml.slice(yml.indexOf("\n  release:"));
    expect(yml).toContain('tags: ["v[0-9]+.[0-9]+.[0-9]+"]');
    expect(release).toMatch(/^ {4}if: .*github\.ref_type == 'tag'$/m);
    expect(release).toMatch(/^ {4}needs: installer$/m);
    expect(yml.match(/contents: write/g)).toHaveLength(1);
    expect(release).toContain("contents: write");
  });

  test("the release carries latest.yml, which installed apps read to find a new version", () => {
    const yml = read(".github/workflows/installer.yml");
    expect(yml).toMatch(/^ {12}dist\/installer\/latest\.yml$/m);
    expect(yml).toMatch(/gh release create .* latest\.yml /);
  });
});

test("the installer is built with the update feed of this repo", () => {
  const yml = read("electron-builder.yml");
  expect(yml).toMatch(/^publish:\s*\n\s+provider: github\s*\n\s+owner: Solo-Knowledge\s*\n\s+repo: n2a-app\s*$/m);
});

test("the manual-change note exists and names its status", () => {
  expect(read("docs/ci-workflow-changes.md")).toMatch(/^Trạng thái: (chưa áp dụng|đã áp dụng)\s*$/mu);
});

test("a plan run blocks every built-in source, the last step before Claude starts", () => {
  const dir = ".github/actions/plan-runner-setup";
  const script = read(`${dir}/block-real-sites.sh`);
  const blocked = new Set(/sites=\(([^)]*)\)/.exec(script)![1]!.split(/\s+/).filter(Boolean));
  const hosts = builtinSources({}).map((s) => new URL(s.home).hostname);
  expect(hosts.length).toBeGreaterThan(0);
  for (const h of hosts) expect(blocked, h).toContain(h);
  expect(read(`${dir}/action.yml`).trimEnd()).toMatch(/run: sudo bash "\$GITHUB_ACTION_PATH\/block-real-sites\.sh"$/);
});
