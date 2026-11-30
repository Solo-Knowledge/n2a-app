import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";
import { defines } from "./scripts/version.mjs";

// Never the default `out/`: it holds the Python version's .mp3 files. checks.sh points N2A_OUT_DIR at a temp dir.
const outRoot = join(process.env.N2A_OUT_DIR ?? "dist", "app");

export default defineConfig({
  main: {
    // Version and commit of this build (scripts/version.mjs), shown by the About box.
    define: defines,
    build: {
      outDir: join(outRoot, "main"),
      // index = Electron main; worker = the utilityProcess entry that works the queue.
      rollupOptions: { input: { index: join(import.meta.dirname, "src/main/index.ts"), worker: join(import.meta.dirname, "src/main/worker-process.ts") } },
    },
  },
  preload: {
    build: {
      outDir: join(outRoot, "preload"),
      // CJS on purpose: an ESM preload must run unsandboxed; CJS keeps the renderer sandbox on.
      rollupOptions: { output: { format: "cjs", entryFileNames: "[name].cjs" } },
    },
  },
  renderer: {
    build: { outDir: join(outRoot, "renderer") },
    plugins: [react()],
  },
});
