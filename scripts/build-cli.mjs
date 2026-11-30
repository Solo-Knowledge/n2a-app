// Bundles the CLI into one ESM file runnable with plain Node.
import { cpSync } from "node:fs";
import { dirname, join } from "node:path";
import { build } from "esbuild";
import { cliFile } from "./paths.mjs";
import { defines } from "./version.mjs";

await build({
  entryPoints: ["src/cli/index.ts"],
  outfile: cliFile,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  // Shebang for the npm `bin`; `require` for CommonJS deps (ws) bundled into this ESM file.
  banner: {
    js: '#!/usr/bin/env node\nimport { createRequire as __n2aCreateRequire } from "node:module";\nconst require = __n2aCreateRequire(import.meta.url);',
  },
  // Resolved at runtime from node_modules; absent in the Windows zip, which passes N2A_FFMPEG/N2A_FFPROBE.
  external: ["ffmpeg-static", "ffprobe-static"],
  define: defines,
  logLevel: "warning",
});
// Font for the generated thumbnails, found next to the bundle (src/cli/font.ts).
cpSync("assets/fonts", join(dirname(cliFile), "fonts"), { recursive: true });
console.log(`CLI: ${cliFile}`);
