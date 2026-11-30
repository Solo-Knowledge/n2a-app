// Bundles the CLI into one ESM file runnable with plain Node.
import { build } from "esbuild";
import { cliFile } from "./paths.mjs";

await build({
  entryPoints: ["src/cli/index.ts"],
  outfile: cliFile,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  // Resolved at runtime from node_modules; absent in the Windows zip, which passes N2A_FFMPEG/N2A_FFPROBE.
  external: ["ffmpeg-static", "ffprobe-static"],
  logLevel: "warning",
});
console.log(`CLI: ${cliFile}`);
