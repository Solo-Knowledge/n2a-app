import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { readUserConfig, updateUserConfig } from "../user-config";
import { readSourceSettings, setSourceEnabled, sourceEnabled } from "./config";

const cfgEnv = () => ({ N2A_CONFIG_DIR: mkdtempSync(join(tmpdir(), "n2a-src-")) });

test("a missing sources key means enabled; setSourceEnabled keeps other keys", async () => {
  const env = cfgEnv();
  expect(sourceEnabled("webnovel-vn", env)).toBe(true);
  expect(readSourceSettings(env)).toEqual({});
  await updateUserConfig((cur) => ({ ...cur, library: "/x", providers: { a: 1 } }), env);
  await setSourceEnabled("webnovel-vn", false, env);
  expect(sourceEnabled("webnovel-vn", env)).toBe(false);
  expect(sourceEnabled("other", env)).toBe(true);
  await setSourceEnabled("other", false, env);
  await setSourceEnabled("webnovel-vn", true, env);
  const cfg = readUserConfig(env);
  expect(cfg.library).toBe("/x");
  expect(cfg.providers).toEqual({ a: 1 });
  expect(readSourceSettings(env)).toEqual({ "webnovel-vn": { enabled: true }, other: { enabled: false } });
});

test("a malformed sources value is read as nothing set", async () => {
  const env = cfgEnv();
  await updateUserConfig((cur) => ({ ...cur, sources: { a: "no", b: { enabled: "yes" }, c: { enabled: false } } }), env);
  expect(readSourceSettings(env)).toEqual({ c: { enabled: false } });
  expect(sourceEnabled("a", env)).toBe(true);
});
