// The library choice and the provider keys share config.json; neither may drop the other (review focus 1).
// These tests live here, not in core/user-config.test.ts: the lower layer must not import core/library.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { readCustomProvider, saveCustomProvider } from "../providers/config";
import { configFile, readUserConfig, updateUserConfig } from "../user-config";
import { readConfiguredLibrary, writeConfiguredLibrary } from "./config";
import { ProcessingError } from "./errors";

const tmpEnv = () => ({ N2A_CONFIG_DIR: mkdtempSync(join(tmpdir(), "n2a-lc-")) });

test("writeConfiguredLibrary keeps providers", async () => {
  const env = tmpEnv();
  writeFileSync(configFile(env), JSON.stringify({ providers: { google: { apiKey: "k" } } }));
  await writeConfiguredLibrary("/x", env);
  expect(readUserConfig(env)).toEqual({ providers: { google: { apiKey: "k" } }, library: "/x" });
});

test("updateUserConfig keeps library", async () => {
  const env = tmpEnv();
  await writeConfiguredLibrary("/x", env);
  await updateUserConfig((c) => ({ ...c, providers: { google: { apiKey: "k" } } }), env);
  expect(readUserConfig(env)).toEqual({ library: "/x", providers: { google: { apiKey: "k" } } });
});

test("saving a provider keeps the library, and choosing a library keeps the provider", async () => {
  const env = tmpEnv();
  await writeConfiguredLibrary("/one", env);
  const gw = { id: "c-aaaaaa", kind: "image" as const, label: "G", baseUrl: "http://g/v1", apiKey: "k", model: "m", extra: {} };
  await saveCustomProvider(gw, env);
  expect(readConfiguredLibrary(env)).toBe("/one");
  await writeConfiguredLibrary("/two", env);
  expect(readCustomProvider("c-aaaaaa", env)).toEqual(gw);
  expect(readConfiguredLibrary(env)).toBe("/two");
});

test("choosing a library with a config.json that cannot be parsed is refused and keeps the keys on disk", async () => {
  const env = tmpEnv();
  const broken = '{"library":"/a","providers":{"google":{"apiKey":"SECRET"}},}';
  writeFileSync(configFile(env), broken);
  const err = await writeConfiguredLibrary("/b", env).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ProcessingError);
  expect((err as Error).message).toContain("không ghi đè");
  expect(readFileSync(configFile(env), "utf8")).toBe(broken);
});
