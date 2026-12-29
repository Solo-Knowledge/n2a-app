import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { InputError } from "../text/loader";
import { configFile } from "../user-config";
import { removeCustomProvider } from "./config";
import { defaultPauses, readPauses, savePauses, SHORT_PAUSES } from "./pauses";

const cfgEnv = () => ({ N2A_CONFIG_DIR: mkdtempSync(join(tmpdir(), "n2a-pz-")) });
const write = (env: { N2A_CONFIG_DIR: string }, v: unknown) => writeFileSync(configFile(env), JSON.stringify(v), "utf8");
const fileOf = (env: { N2A_CONFIG_DIR: string }) => JSON.parse(readFileSync(configFile(env), "utf8"));
const P = { sentence: 450, paragraph: 650, scene: 1200 };

test("defaults: edge is shortened, a custom provider is left as read", () => {
  const env = cfgEnv();
  expect(readPauses("edge", env)).toEqual(SHORT_PAUSES);
  expect(readPauses("c-ab12cd", env)).toBeNull();
  expect(defaultPauses("edge")).toEqual(P);
});

test("a saved null for edge is kept, not replaced by the default", async () => {
  const env = cfgEnv();
  await savePauses("edge", null, env);
  expect(readPauses("edge", env)).toBeNull();
});

test.each([
  ["x"],
  [[]],
  [{ sentence: 450 }],
  [{ sentence: -1, paragraph: 650, scene: 1200 }],
  [{ sentence: 450.5, paragraph: 650, scene: 1200 }],
  [{ sentence: 3001, paragraph: 650, scene: 1200 }],
])("a broken entry %j gives the default", (bad) => {
  const env = cfgEnv();
  write(env, { pauses: { edge: bad, "c-ab12cd": bad } });
  expect(readPauses("edge", env)).toEqual(SHORT_PAUSES);
  expect(readPauses("c-ab12cd", env)).toBeNull();
});

test("pauses as an array gives the default", () => {
  const env = cfgEnv();
  write(env, { pauses: [1, 2] });
  expect(readPauses("edge", env)).toEqual(SHORT_PAUSES);
});

test("savePauses keeps every other key; a default value removes the entry and the empty key", async () => {
  const env = cfgEnv();
  const other = { sentence: 200, paragraph: 300, scene: 400 };
  write(env, { library: "/x", providers: { "c-aaaaaa": { kind: "tts", label: "a", baseUrl: "http://h" } }, ai: { coverImage: "c-bbbbbb" }, odd: 1, pauses: { "c-zzzzzz": other } });
  await savePauses("edge", { sentence: 500, paragraph: 700, scene: 1300 }, env);
  const f = fileOf(env);
  expect(f).toMatchObject({ library: "/x", ai: { coverImage: "c-bbbbbb" }, odd: 1 });
  expect(f.providers["c-aaaaaa"].label).toBe("a");
  expect(f.pauses).toEqual({ "c-zzzzzz": other, edge: { sentence: 500, paragraph: 700, scene: 1300 } });
  await savePauses("edge", P, env);
  await savePauses("c-zzzzzz", null, env);
  expect(fileOf(env).pauses).toBeUndefined();
});

test("a value out of range throws InputError and writes nothing", async () => {
  const env = cfgEnv();
  write(env, { odd: 1 });
  const before = readFileSync(configFile(env), "utf8");
  await expect(savePauses("edge", { sentence: 50, paragraph: 650, scene: 1200 }, env)).rejects.toThrow(InputError);
  await expect(savePauses("edge", { sentence: 50, paragraph: 650, scene: 1200 }, env)).rejects.toThrow("Mỗi mức nghỉ phải từ 0,1 đến 3 giây.");
  expect(readFileSync(configFile(env), "utf8")).toBe(before);
});

test("removing a custom provider removes its pauses in the same write", async () => {
  const env = cfgEnv();
  write(env, { providers: { "c-aaaaaa": { kind: "tts", label: "a", baseUrl: "http://h" } }, pauses: { "c-aaaaaa": P, edge: null } });
  await removeCustomProvider("c-aaaaaa", env);
  expect(fileOf(env).pauses).toEqual({ edge: null });
  await removeCustomProvider("c-nothere", env);
});
