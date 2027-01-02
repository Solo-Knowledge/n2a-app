// Runs every e2e flow of this folder one after the other, each in its own process, and exits non-zero if any failed.
// Needs `npm run build:e2e-tools && npm run build:app` and a display (`xvfb-run -a npm run test:e2e:flows` on Linux).
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const flows = ["cache", "import-export", "story-dialog", "range-job", "discover", "discover-truyenhh", "discover-metruyenchu", "source-check", "source-stop", "source-limit", "paging", "layout", "video", "log", "general", "update", "speech", "clean", "pauses", "text-config", "proposals", "try-proxy", "tts-limit"];
let code = 0;
for (const f of flows) {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL(`./${f}.mjs`, import.meta.url))], { stdio: "inherit", env: { ...process.env, N2A_PROVIDER: "fake" } });
  if (r.status !== 0) code = r.status ?? 1;
}
process.exit(code);
