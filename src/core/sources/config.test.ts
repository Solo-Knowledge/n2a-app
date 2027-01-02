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

test("limit: default, partial writes, null field, removal keeps other keys", async () => {
  const { DEFAULT_LIMIT } = await import("./limits");
  const { sourceLimit, sourceLimitIsDefault, setSourceLimit, sourceUsesProxy, setSourceUsesProxy } = await import("./config");
  const env = cfgEnv();
  expect(sourceLimit("a", env)).toEqual(DEFAULT_LIMIT);
  expect(sourceLimitIsDefault("a", env)).toBe(true);
  expect(sourceUsesProxy("a", env)).toBe(false);
  expect(readUserConfig(env).sources).toBeUndefined();
  await setSourceEnabled("a", false, env);
  await setSourceUsesProxy("a", true, env);
  expect(sourceUsesProxy("a", env)).toBe(true);
  await setSourceLimit("a", { perMinute: 16 }, env);
  expect((readUserConfig(env).sources as any).a.limit).toEqual({ perMinute: 16 });
  expect(sourceLimit("a", env)).toEqual({ perSecond: 5, perMinute: 16, perHour: null });
  expect(sourceLimitIsDefault("a", env)).toBe(false);
  await setSourceLimit("a", { perSecond: null }, env);
  expect(sourceLimit("a", env)).toEqual({ perSecond: null, perMinute: 16, perHour: null });
  await setSourceLimit("a", null, env);
  const a = (readUserConfig(env).sources as any).a;
  expect(a.limit).toBeUndefined();
  expect(a.enabled).toBe(false);
  expect(a.proxy).toBe(true);
  expect(sourceLimit("a", env)).toEqual(DEFAULT_LIMIT);
});

test("limit: bad values in the file fall back per field; bad writes are refused", async () => {
  const { sourceLimit, setSourceLimit } = await import("./config");
  const { InputError } = await import("../text/loader");
  const env = cfgEnv();
  await updateUserConfig((cur) => ({ ...cur, sources: { a: { limit: { perSecond: 0, perMinute: "16", perHour: 1.5 } }, b: { limit: { perSecond: 101, perMinute: 6001, perHour: 360001 } } } }), env);
  expect(sourceLimit("a", env)).toEqual({ perSecond: 5, perMinute: null, perHour: null });
  expect(sourceLimit("b", env)).toEqual({ perSecond: 5, perMinute: null, perHour: null });
  const before = JSON.stringify(readUserConfig(env));
  for (const bad of [0, 1.5, "16", 101, Number.NaN] as unknown[]) {
    await expect(setSourceLimit("a", { perSecond: bad as number }, env)).rejects.toBeInstanceOf(InputError);
  }
  expect(JSON.stringify(readUserConfig(env))).toBe(before);
});

test("proxy settings: default perRequest, bad mode falls back, fixed never holds a password", async () => {
  const { proxySettings, setProxySettings } = await import("./config");
  const env = cfgEnv();
  expect(proxySettings(env)).toMatchObject({ mode: "perRequest", fixed: null });
  await updateUserConfig((cur) => ({ ...cur, proxy: { mode: "bogus", fixed: 5 } }), env);
  expect(proxySettings(env)).toMatchObject({ mode: "perRequest", fixed: null });
  await updateUserConfig((cur) => ({ ...cur, library: "/x" }), env);
  await setProxySettings({ mode: "fixed", fixed: "1.2.3.4:80" }, env);
  expect(proxySettings(env)).toMatchObject({ mode: "fixed", fixed: "1.2.3.4:80" });
  await setProxySettings({ mode: "sequential" }, env);
  expect(proxySettings(env)).toMatchObject({ mode: "sequential", fixed: "1.2.3.4:80" });
  await setProxySettings({ fixed: null }, env);
  expect(proxySettings(env).fixed).toBeNull();
  expect(readUserConfig(env).library).toBe("/x");
  await expect(setProxySettings({ fixed: "user:secret@1.2.3.4:80" }, env)).rejects.toThrow();
  await expect(setProxySettings({ mode: "x" as never }, env)).rejects.toThrow();
  await updateUserConfig((cur) => ({ ...cur, proxy: { mode: "fixed", fixed: "u:p@h:1" } }), env);
  expect(proxySettings(env).fixed).toBeNull();
  // a line id with a login and no password (`scheme://user@host:port`) is a valid choice
  await setProxySettings({ fixed: "http://user@1.2.3.4:80" }, env);
  expect(proxySettings(env).fixed).toBe("http://user@1.2.3.4:80");
  await expect(setProxySettings({ fixed: "http://user:secret@1.2.3.4:80" }, env)).rejects.toThrow();
});

test("proxy.use: only the chapters by default, a bad value is the default, a patch keeps the rest", async () => {
  const { proxySettings, setProxySettings } = await import("./config");
  const env = cfgEnv();
  const use = { discover: false, toc: false, chapters: true };
  expect(proxySettings(env).use).toEqual(use);
  await updateUserConfig((cur) => ({ ...cur, proxy: { mode: "sequential", use: { discover: "yes", toc: true, chapters: null } } }), env);
  expect(proxySettings(env).use).toEqual({ ...use, toc: true });
  await setProxySettings({ use: { chapters: false } }, env);
  await setProxySettings({ mode: "fixed" }, env);
  await setProxySettings({ fixed: "1.2.3.4:80" }, env);
  expect(proxySettings(env)).toEqual({ mode: "fixed", fixed: "1.2.3.4:80", use: { discover: false, toc: true, chapters: false } });
});
