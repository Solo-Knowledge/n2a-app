// Build output root. checks.sh sets N2A_OUT_DIR to a temp dir so the tree stays untouched.
import { join } from "node:path";

export const outRoot = process.env.N2A_OUT_DIR ?? "dist";
export const cliFile = join(outRoot, "cli", "n2a.js");
export const libToolsFile = join(outRoot, "e2e", "lib-tools.mjs");
