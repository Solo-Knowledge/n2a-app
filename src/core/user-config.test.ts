import { mkdirSync, mkdtempSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { writeConfiguredLibrary } from "./library/config";
import { configFile, readUserConfig, updateUserConfig } from "./user-config";

function tmpEnv(): Record<string, string> {
  return { N2A_CONFIG_DIR: mkdtempSync(join(tmpdir(), "n2a-uc-")) };
}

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

test("updateUserConfig creates the folder and leaves no temp file behind", async () => {
  const env = { N2A_CONFIG_DIR: join(tmpEnv().N2A_CONFIG_DIR!, "nested", "cfg") };
  await updateUserConfig(() => ({ a: 1 }), env);
  expect(readUserConfig(env)).toEqual({ a: 1 });
  expect(readdirSync(env.N2A_CONFIG_DIR)).toEqual(["config.json"]);
});

test("broken json reads as empty", () => {
  const env = tmpEnv();
  writeFileSync(configFile(env), "{not json");
  expect(readUserConfig(env)).toEqual({});
});

test("missing file reads as empty", () => {
  const env = { N2A_CONFIG_DIR: join(tmpEnv().N2A_CONFIG_DIR!, "none") };
  expect(readUserConfig(env)).toEqual({});
});

test("non-object json reads as empty", () => {
  const env = tmpEnv();
  mkdirSync(env.N2A_CONFIG_DIR!, { recursive: true });
  writeFileSync(configFile(env), "[1,2]");
  expect(readUserConfig(env)).toEqual({});
});

test.skipIf(process.platform === "win32")("file mode is 0600", async () => {
  const env = tmpEnv();
  writeFileSync(configFile(env), "{}", { mode: 0o644 });
  await updateUserConfig((c) => ({ ...c, a: 1 }), env);
  expect(statSync(configFile(env)).mode & 0o777).toBe(0o600);
});
