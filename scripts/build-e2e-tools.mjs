// Bundles scripts/e2e/lib/lib-tools.ts (direct calls into core/library) for the smoke test and e2e scripts.
import { cpSync } from "node:fs";
import { dirname, join } from "node:path";
import { build } from "esbuild";
import { libToolsFile } from "./paths.mjs";
import { defines } from "./version.mjs";

await build({
  entryPoints: ["scripts/e2e/lib/lib-tools.ts"],
  outfile: libToolsFile,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  banner: {
    js: 'import { createRequire as __n2aCreateRequire } from "node:module";\nconst require = __n2aCreateRequire(import.meta.url);',
  },
  external: ["ffmpeg-static", "ffprobe-static"],
  define: defines,
  logLevel: "warning",
});
cpSync("assets/fonts", join(dirname(libToolsFile), "fonts"), { recursive: true });
console.log(`e2e tools: ${libToolsFile}`);
