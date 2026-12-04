import { homedir, tmpdir } from "node:os";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { configDir } from "./user-config";

const inTmp = (p: string) => resolve(p).startsWith(resolve(tmpdir()));

test("vitest does not see the real user config (setup file)", () => {
  expect(inTmp(homedir())).toBe(true);
  // A test that passes an empty env falls back to the home folder: it must land in the temp home.
  expect(inTmp(configDir({}))).toBe(true);
  for (const k of ["N2A_CONFIG_DIR", "XDG_CONFIG_HOME", "APPDATA", "HOME", "USERPROFILE"]) {
    expect(inTmp(process.env[k] ?? ""), k).toBe(true);
  }
  expect(process.env.N2A_LIBRARY).toBeUndefined();
  expect(process.env.N2A_PROVIDER).toBeUndefined();
});
