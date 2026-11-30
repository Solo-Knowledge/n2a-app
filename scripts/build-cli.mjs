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
  logLevel: "warning",
});
console.log(`CLI: ${cliFile}`);
