import pkg from "../../package.json" with { type: "json" };

// CI builds set N2A_VERSION (major.minor from package.json + CI run number) and N2A_COMMIT; the build
// scripts inject them as these globals. Without them (dev, tests) the package.json version is used.
declare const __N2A_VERSION__: string | undefined;
declare const __N2A_COMMIT__: string | undefined;

export const VERSION: string = typeof __N2A_VERSION__ === "string" && __N2A_VERSION__ ? __N2A_VERSION__ : pkg.version;
export const COMMIT: string | undefined = typeof __N2A_COMMIT__ === "string" && __N2A_COMMIT__ ? __N2A_COMMIT__ : undefined;
/** `0.3.57 (abc1234)` when the commit is known, else just the version. */
export const VERSION_LABEL: string = COMMIT ? `${VERSION} (${COMMIT})` : VERSION;
