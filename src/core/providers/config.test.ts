import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { InputError } from "../text/loader";
import { configFile, readUserConfig, UserConfigError } from "../user-config";
import {
  type CustomImageConfig,
  type CustomTTSConfig,
  listCustomProviders,
  newCustomId,
  sameAddress,
  newProviderId,
  parseCustomEntry,
  readCustomProvider,
  readCustomProviders,
  removeCustomProvider,
  saveCustomProvider,
  validateCustomProvider,
} from "./config";

const cfgEnv = () => ({ N2A_CONFIG_DIR: mkdtempSync(join(tmpdir(), "n2a-cc-")) });

const tts = (o: Partial<CustomTTSConfig> = {}): CustomTTSConfig => ({
  id: "c-aaaaaa",
  kind: "tts",
  label: "Gateway local",
  baseUrl: "http://localhost:20128/v1",
  apiKey: "sk-1",
  model: "",
  extra: { response_format: "mp3" },
  voices: ["alloy", "nova"],
  maxChunkChars: 4000,
  ...o,
});
const img = (o: Partial<CustomImageConfig> = {}): CustomImageConfig => ({
  id: "c-bbbbbb",
  kind: "image",
  label: "Gemini ảnh",
  baseUrl: "http://localhost:20128/v1",
  apiKey: "",
  model: "ag/gemini-3.1-flash-image",
  extra: { size: "auto" },
  ...o,
});

test("ignores entries without a known kind, including the old azure/google/openai ones", () => {
  const env = cfgEnv();
  const { id: _id, ...entry } = tts();
  writeFileSync(
    configFile(env),
    JSON.stringify({ providers: { google: { apiKey: "k" }, x: { kind: "lạ", baseUrl: "http://a" }, "c-aaaaaa": entry } }),
  );
  expect(readCustomProviders(env)).toEqual([tts()]);
  expect(readCustomProvider("google", env)).toBeNull();
  expect(readCustomProvider("c-aaaaaa", env)).toEqual(tts());
});

test("the next write drops the old entries and keeps the library", async () => {
  const env = cfgEnv();
  writeFileSync(configFile(env), JSON.stringify({ library: "/x", providers: { google: { apiKey: "k" }, azure: { key: "a" } } }));
  await saveCustomProvider(img(), env);
  const file = readUserConfig(env) as { library: string; providers: Record<string, unknown> };
  expect(file.library).toBe("/x");
  expect(Object.keys(file.providers)).toEqual(["c-bbbbbb"]);
  expect(readCustomProviders(env, "image")).toEqual([img()]);
  expect(readCustomProviders(env, "tts")).toEqual([]);
});

test("typed fields are checked; missing optional ones take their defaults", () => {
  const env = cfgEnv();
  writeFileSync(
    configFile(env),
    JSON.stringify({
      providers: {
        "c-111111": { kind: "tts", label: "A", baseUrl: "http://a", voices: "alloy" },
        "c-222222": { kind: "tts", label: "B", baseUrl: "http://b" },
        "c-333333": { kind: "image", label: "C", baseUrl: "http://c", extra: [1] },
      },
    }),
  );
  expect(readCustomProviders(env)).toEqual([
    { id: "c-222222", kind: "tts", label: "B", baseUrl: "http://b", apiKey: "", model: "", extra: {}, voices: [], maxChunkChars: 4000 },
  ]);
});

test("reserved extra keys are refused with their name", () => {
  const e = (() => {
    try {
      validateCustomProvider(tts({ extra: { voice: "x" } }));
    } catch (err) {
      return err;
    }
  })();
  expect(e).toBeInstanceOf(InputError);
  expect((e as Error).message).toMatch(/'voice'/);
  for (const k of ["model", "input", "speed"]) expect(() => validateCustomProvider(tts({ extra: { [k]: 1 } }))).toThrow(InputError);
  expect(() => validateCustomProvider(img({ extra: { prompt: "x" } }))).toThrow(/'prompt'/);
  expect(() => validateCustomProvider(img({ extra: { model: "x" } }))).toThrow(InputError);
  expect(() => validateCustomProvider(img({ extra: { n: 2 } }))).toThrow(/'n'/);
  expect(validateCustomProvider(img({ extra: { voice: "x" } })).extra).toEqual({ voice: "x" });
});

test("validate trims, drops a trailing slash and tidies the voice list", () => {
  const v = validateCustomProvider(tts({ label: " G ", baseUrl: " http://h/v1/ ", apiKey: " k ", model: " m ", voices: [" alloy", "", "alloy", "nova "] }));
  expect(v).toMatchObject({ label: "G", baseUrl: "http://h/v1", apiKey: "k", model: "m", voices: ["alloy", "nova"] });
});

test("validate refuses a blank name, a non-http url, a non-object extra and a chunk size out of range", () => {
  expect(() => validateCustomProvider(tts({ label: " " }))).toThrow(InputError);
  expect(() => validateCustomProvider(tts({ baseUrl: "localhost:1/v1" }))).toThrow(InputError);
  expect(() => validateCustomProvider(tts({ extra: [] as unknown as Record<string, unknown> }))).toThrow(InputError);
  expect(() => validateCustomProvider(tts({ maxChunkChars: 100 }))).toThrow(/200/);
  expect(() => validateCustomProvider(tts({ maxChunkChars: 10001 }))).toThrow(InputError);
  expect(() => validateCustomProvider(tts({ maxChunkChars: 300.5 }))).toThrow(InputError);
  expect(validateCustomProvider(tts({ maxChunkChars: 200 })).maxChunkChars).toBe(200);
});

test("newCustomId matches c-xxxxxx and avoids ids already taken", () => {
  const seq = [0, 0, 0, 0, 0, 0, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99];
  let i = 0;
  const id = newCustomId(["c-aaaaaa"], () => seq[i++ % seq.length]!);
  expect(id).toBe("c-999999");
  expect(newCustomId([])).toMatch(/^c-[a-z0-9]{6}$/);
});

test("an entry with a kind this version does not know is ignored when read but kept by writes", async () => {
  const env = cfgEnv();
  // a kind a later version may add
  const text = { kind: "video", label: "Video", baseUrl: "http://g/v1", apiKey: "sk-t", model: "m", extra: {} };
  writeFileSync(configFile(env), JSON.stringify({ providers: { google: { apiKey: "old" }, "c-tttttt": text } }));
  expect(readCustomProviders(env)).toEqual([]);
  await saveCustomProvider(tts(), env);
  await saveCustomProvider(img(), env);
  await removeCustomProvider("c-bbbbbb", env);
  const providers = (readUserConfig(env) as { providers: Record<string, unknown> }).providers;
  expect(providers["c-tttttt"]).toEqual(text);
  expect(providers.google).toBeUndefined();
  expect(Object.keys(providers)).toEqual(["c-tttttt", "c-aaaaaa"]);
});

test("newProviderId avoids every key under providers, the ignored ones too", () => {
  const env = cfgEnv();
  writeFileSync(configFile(env), JSON.stringify({ providers: { "c-aaaaaa": { kind: "text" }, "c-bbbbbb": { x: 1 } } }));
  const seq = [...Array(6).fill(0), ...Array(6).fill(1 / 36), ...Array(6).fill(2 / 36)];
  let i = 0;
  expect(newProviderId(env, () => seq[i++]!)).toBe("c-cccccc");
});

test("removeCustomProvider removes only that entry", async () => {
  const env = cfgEnv();
  await saveCustomProvider(tts(), env);
  await saveCustomProvider(img(), env);
  await removeCustomProvider("c-aaaaaa", env);
  expect(readCustomProviders(env).map((p) => p.id)).toEqual(["c-bbbbbb"]);
});

test("saving keeps the file order and replaces an entry in place", async () => {
  const env = cfgEnv();
  await saveCustomProvider(tts(), env);
  await saveCustomProvider(img(), env);
  await saveCustomProvider(tts({ label: "Mới" }), env);
  expect(readCustomProviders(env).map((p) => [p.id, p.label])).toEqual([
    ["c-aaaaaa", "Mới"],
    ["c-bbbbbb", "Gemini ảnh"],
  ]);
});

test("saving into a config.json that cannot be parsed is refused and the file is unchanged", async () => {
  const env = cfgEnv();
  const broken = '{"providers":{"c-aaaaaa":{"kind":"tts"}},}';
  writeFileSync(configFile(env), broken);
  await expect(saveCustomProvider(tts(), env)).rejects.toBeInstanceOf(UserConfigError);
  expect(readFileSync(configFile(env), "utf8")).toBe(broken);
});

test("listCustomProviders never returns a key, only hasKey", async () => {
  const env = cfgEnv();
  await saveCustomProvider(tts(), env);
  await saveCustomProvider(img(), env);
  const all = listCustomProviders(undefined, env);
  expect(all.map((p) => [p.id, p.hasKey])).toEqual([
    ["c-aaaaaa", true],
    ["c-bbbbbb", false],
  ]);
  expect(JSON.stringify(all)).not.toContain("sk-1");
  expect(listCustomProviders("image", env).map((p) => p.id)).toEqual(["c-bbbbbb"]);
});

test("a write touches only providers: other top-level keys (library, ai, unknown ones) stay", async () => {
  const env = cfgEnv();
  writeFileSync(configFile(env), JSON.stringify({ library: "/x", ai: { coverImage: "c-bbbbbb", summaryText: "c-tttttt" }, other: [1] }));
  await saveCustomProvider(img(), env);
  expect(readUserConfig(env)).toMatchObject({ library: "/x", ai: { coverImage: "c-bbbbbb", summaryText: "c-tttttt" }, other: [1] });
  // removing a provider also drops the AI choice that pointed at it (spec 2026-12-03-noi-anh-bia-provider-custom)
  await removeCustomProvider("c-bbbbbb", env);
  expect(readUserConfig(env)).toEqual({ library: "/x", ai: { summaryText: "c-tttttt" }, other: [1], providers: {} });
});

test("parseCustomEntry: maxChunkChars must be an integer from 1 to the cap, else the entry is not there", () => {
  const entry = (maxChunkChars?: unknown) => parseCustomEntry("c-aaaaaa", { kind: "tts", label: "a", baseUrl: "http://h", ...(maxChunkChars === undefined ? {} : { maxChunkChars }) });
  for (const bad of [0, -1, 1.5, 10001, Number.NaN]) expect(entry(bad)).toBeNull();
  expect(entry(100)).toMatchObject({ maxChunkChars: 100 }); // below the form's minimum: an old hand edit stays usable
  expect(entry(4000)).toMatchObject({ maxChunkChars: 4000 });
  expect(entry()).toMatchObject({ maxChunkChars: 4000 });
});

test("validateCustomProvider refuses a Base URL with a user name or password, and never prints it", () => {
  const cfg = (baseUrl: string): CustomTTSConfig => ({ id: "c-aaaaaa", kind: "tts", label: "a", baseUrl, apiKey: "", model: "", extra: {}, voices: [], maxChunkChars: 4000 });
  for (const url of ["http://user:SECRETPASS@host/v1", "http://user@host/v1"]) {
    const err = (() => {
      try {
        validateCustomProvider(cfg(url));
      } catch (e) {
        return e as Error;
      }
    })();
    expect(err).toBeInstanceOf(InputError);
    expect(err!.message).toMatch(/ô Key/);
    expect(err!.message).not.toContain("SECRETPASS");
  }
  expect(() => validateCustomProvider(cfg("http://host:8080/v1?x=1"))).not.toThrow();
});

test("sameAddress ignores spaces and a trailing slash only", () => {
  expect(sameAddress("http://x/v1/", "http://x/v1 ")).toBe(true);
  expect(sameAddress("http://x/v1", "http://y/v1")).toBe(false);
});
