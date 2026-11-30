// Version shown by `n2a --version` and the About box (spec 3c, 3.1): package.json keeps major.minor, CI adds the run number.
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const [major, minor] = pkg.version.split(".");

/** Full version for this build: `N2A_VERSION` if set, else `major.minor.<N2A_BUILD_NUMBER>`, else package.json's. */
export const version = process.env.N2A_VERSION || (process.env.N2A_BUILD_NUMBER ? `${major}.${minor}.${process.env.N2A_BUILD_NUMBER}` : pkg.version);
export const commit = (process.env.N2A_COMMIT || "").slice(0, 7);

/** esbuild/vite `define` entries. */
export const defines = {
  __N2A_VERSION__: JSON.stringify(process.env.N2A_VERSION || process.env.N2A_BUILD_NUMBER ? version : ""),
  __N2A_COMMIT__: JSON.stringify(commit),
};
