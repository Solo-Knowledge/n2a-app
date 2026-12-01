import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { configFile, readUserConfig, updateUserConfig, UserConfigError } from "./user-config";

function tmpEnv(): Record<string, string> {
  return { N2A_CONFIG_DIR: mkdtempSync(join(tmpdir(), "n2a-uc-")) };
}

test("updateUserConfig keeps the keys it does not touch", async () => {
  const env = tmpEnv();
  writeFileSync(configFile(env), JSON.stringify({ library: "/x" }));
  await updateUserConfig((c) => ({ ...c, providers: { google: { apiKey: "k" } } }), env);
  expect(readUserConfig(env)).toEqual({ library: "/x", providers: { google: { apiKey: "k" } } });
});

test("two updates at once both land", async () => {
  const env = tmpEnv();
  await Promise.all([
    updateUserConfig((c) => ({ ...c, a: 1 }), env),
    updateUserConfig((c) => ({ ...c, b: 2 }), env),
  ]);
  expect(readUserConfig(env)).toEqual({ a: 1, b: 2 });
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

// ---- review: a file that cannot be read must never be replaced (the keys in it would be lost) ----
const BROKEN = '{"library":"/a","providers":{"google":{"apiKey":"SECRET"}},}'; // one trailing comma

test("a config.json that is not valid JSON is refused and left byte for byte as it was", async () => {
  const env = tmpEnv();
  writeFileSync(configFile(env), BROKEN);
  const err = await updateUserConfig((c) => ({ ...c, library: "/b" }), env).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(UserConfigError);
  expect((err as Error).message).toContain(configFile(env));
  expect(readFileSync(configFile(env), "utf8")).toBe(BROKEN);
  expect(readdirSync(env.N2A_CONFIG_DIR!)).toEqual(["config.json"]); // no temp file left behind
});

test("readers still see a broken file as empty", () => {
  const env = tmpEnv();
  writeFileSync(configFile(env), BROKEN);
  expect(readUserConfig(env)).toEqual({});
});

test("JSON that is not an object is refused too", async () => {
  for (const text of ["[1,2]", "null", '"x"', "12"]) {
    const env = tmpEnv();
    writeFileSync(configFile(env), text);
    await expect(updateUserConfig((c) => ({ ...c, a: 1 }), env)).rejects.toBeInstanceOf(UserConfigError);
    expect(readFileSync(configFile(env), "utf8")).toBe(text);
  }
});

test.skipIf(process.platform === "win32" || process.getuid?.() === 0)("a config.json that cannot be read is refused, not replaced", async () => {
  const env = tmpEnv();
  writeFileSync(configFile(env), '{"providers":{"google":{"apiKey":"SECRET"}}}');
  chmodSync(configFile(env), 0o000);
  try {
    await expect(updateUserConfig((c) => ({ ...c, library: "/b" }), env)).rejects.toBeInstanceOf(UserConfigError);
  } finally {
    chmodSync(configFile(env), 0o600);
  }
  expect(readFileSync(configFile(env), "utf8")).toContain("SECRET");
});

test("a folder where config.json should be is refused", async () => {
  const env = tmpEnv();
  mkdirSync(configFile(env));
  await expect(updateUserConfig((c) => ({ ...c, a: 1 }), env)).rejects.toBeInstanceOf(UserConfigError);
});

test("a blank file, and a file that starts with a UTF-8 BOM, are fine", async () => {
  const blank = tmpEnv();
  writeFileSync(configFile(blank), "  \n");
  await updateUserConfig(() => ({ a: 1 }), blank);
  expect(readUserConfig(blank)).toEqual({ a: 1 });

  const bom = tmpEnv();
  writeFileSync(configFile(bom), '\uFEFF{"library":"/x"}');
  expect(readUserConfig(bom)).toEqual({ library: "/x" });
  await updateUserConfig((c) => ({ ...c, a: 1 }), bom);
  expect(readUserConfig(bom)).toEqual({ library: "/x", a: 1 });
});

test("after a refusal the next update works once the file is fixed", async () => {
  const env = tmpEnv();
  writeFileSync(configFile(env), BROKEN);
  await expect(updateUserConfig((c) => c, env)).rejects.toBeInstanceOf(UserConfigError);
  writeFileSync(configFile(env), '{"library":"/x"}');
  await updateUserConfig((c) => ({ ...c, a: 1 }), env);
  expect(readUserConfig(env)).toEqual({ library: "/x", a: 1 });
});
