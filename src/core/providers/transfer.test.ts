// Export, check and file I/O of the settings file (spec 2026-12-04-import-export-settings). Config dirs are temp dirs.
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { InputError } from "../text/loader";
import { configFile, readUserConfig, updateUserConfig, UserConfigError } from "../user-config";
import {
  type CustomImageConfig,
  type CustomTextConfig,
  type CustomTTSConfig,
  listCustomProviders,
  readAiChoice,
  readCustomProvider,
  saveCustomProvider,
  setAiChoice,
} from "./config";
import {
  applyProviderImport,
  buildProviderExport,
  parseSettingsFile,
  planProviderImport,
  readSettingsFile,
  redactExport,
  type SettingsFile,
  writeSettingsFile,
} from "./transfer";

// Counts the writes of config.json (an import must make exactly one).
vi.mock("../user-config", async (orig) => {
  const actual = await orig<typeof import("../user-config")>();
  return { ...actual, updateUserConfig: vi.fn(actual.updateUserConfig) };
});
beforeEach(() => {
  vi.mocked(updateUserConfig).mockClear();
});

const tmp = () => mkdtempSync(join(tmpdir(), "n2a-transfer-"));
const cfgEnv = () => ({ N2A_CONFIG_DIR: tmp() });
const tts = (id: string, o: Partial<CustomTTSConfig> = {}): CustomTTSConfig => ({
  id, kind: "tts", label: `Giọng ${id}`, baseUrl: "http://localhost:20128/v1", apiKey: "", model: "tts-1", extra: {}, voices: ["alloy"], maxChunkChars: 4000, ...o,
});
const image = (id: string, o: Partial<CustomImageConfig> = {}): CustomImageConfig => ({
  id, kind: "image", label: `Ảnh ${id}`, baseUrl: "http://localhost:20128/v1", apiKey: "", model: "img", extra: {}, ...o,
});
const goodFile = (): SettingsFile => ({
  format: "n2a-settings",
  version: 1,
  exportedAt: "2026-12-04T09:30:00.000Z",
  providers: {
    "c-aaaaaa": { kind: "tts", label: "Nhà", baseUrl: "http://localhost:20128/v1", model: "tts-1", extra: {}, voices: ["alloy"], maxChunkChars: 4000, hadKey: true },
    "c-bbbbbb": { kind: "image", label: "Ảnh", baseUrl: "https://x.test/v1", model: "m", extra: { size: "1024x1024" }, hadKey: false },
  },
  ai: { coverImage: "c-bbbbbb" },
  defaults: { provider: "c-aaaaaa", voice: "alloy", rate: 1, autoJob: true },
});
const withProviders = (providers: unknown) => JSON.stringify({ ...goodFile(), providers });

test("export has no apiKey anywhere, and hadKey tells whether the source had one", async () => {
  const env = cfgEnv();
  await saveCustomProvider(tts("c-aaaaaa", { apiKey: "SECRET-123" }), env);
  await saveCustomProvider(image("c-bbbbbb"), env);
  const text = JSON.stringify(buildProviderExport(env));
  expect(text).not.toContain("SECRET-123");
  expect(text).not.toContain("apiKey");
  const f = buildProviderExport(env);
  expect(f.providers["c-aaaaaa"]!.hadKey).toBe(true);
  expect(f.providers["c-bbbbbb"]!.hadKey).toBe(false);
  expect(Object.keys(f.providers)).toEqual(["c-aaaaaa", "c-bbbbbb"]);
});

test("export omits library, unknown top-level keys, kind-less and unknown-kind entries", async () => {
  const env = cfgEnv();
  await saveCustomProvider(image("c-bbbbbb"), env);
  await setAiChoice("coverImage", "c-bbbbbb", env);
  const cur = JSON.parse(readFileSync(configFile(env), "utf8"));
  cur.library = "/somewhere";
  cur.foo = { token: "T0KEN" };
  cur.providers.azure = { key: "AZ-KEY", region: "x" };
  cur.providers["c-vid000"] = { kind: "video", label: "v", baseUrl: "http://x", apiKey: "VID-KEY" };
  cur.ai.summaryText = "c-vid000"; // points at nothing usable
  writeFileSync(configFile(env), JSON.stringify(cur));
  const f = buildProviderExport(env, new Date("2026-12-04T00:00:00Z"));
  expect(Object.keys(f).sort()).toEqual(["ai", "exportedAt", "format", "providers", "version"]);
  expect(Object.keys(f.providers)).toEqual(["c-bbbbbb"]);
  expect(f.ai).toEqual({ coverImage: "c-bbbbbb" });
  expect(f.exportedAt).toBe("2026-12-04T00:00:00.000Z");
  const out = JSON.stringify(f);
  for (const s of ["/somewhere", "T0KEN", "AZ-KEY", "VID-KEY"]) expect(out).not.toContain(s);
});

test("parse accepts a BOM and CRLF", () => {
  const f = goodFile();
  const text = "﻿" + JSON.stringify(f, null, 2).replace(/\n/g, "\r\n");
  const r = parseSettingsFile(text);
  expect(r.file).toEqual(f);
  expect(r.warnings).toEqual([]);
});

test("parse refuses what is not a usable settings file", () => {
  const bad: [string, string][] = [
    ["not json", "{nope"],
    ["an array", "[]"],
    ["wrong format", JSON.stringify({ ...goodFile(), format: "other" })],
    ["no version", JSON.stringify({ ...goodFile(), version: undefined })],
    ["version 0", JSON.stringify({ ...goodFile(), version: 0 })],
    ["version 1.5", JSON.stringify({ ...goodFile(), version: 1.5 })],
    ["version 2", JSON.stringify({ ...goodFile(), version: 2 })],
    ["providers not an object", JSON.stringify({ ...goodFile(), providers: [] })],
    ["id edge", withProviders({ edge: goodFile().providers["c-aaaaaa"] })],
    ["id fake", withProviders({ fake: goodFile().providers["c-aaaaaa"] })],
    ["id c-XYZ", withProviders({ "c-XYZ": goodFile().providers["c-aaaaaa"] })],
    ["id __proto__", `{"format":"n2a-settings","version":1,"providers":{"__proto__":{"kind":"image","label":"x","baseUrl":"http://x","model":"m","extra":{},"hadKey":false}}}`],
    ["id constructor", `{"format":"n2a-settings","version":1,"providers":{"constructor":{"kind":"image","label":"x","baseUrl":"http://x","model":"m","extra":{},"hadKey":false}}}`],
    ["missing label", withProviders({ "c-aaaaaa": { kind: "tts", baseUrl: "http://x", model: "m" } })],
    ["baseUrl ftp", withProviders({ "c-aaaaaa": { kind: "image", label: "x", baseUrl: "ftp://x", model: "m" } })],
    ["reserved extra", withProviders({ "c-aaaaaa": { kind: "tts", label: "x", baseUrl: "http://x", model: "m", extra: { model: "x" } } })],
    ["maxChunkChars 50", withProviders({ "c-aaaaaa": { kind: "tts", label: "x", baseUrl: "http://x", model: "m", maxChunkChars: 50 } })],
  ];
  for (const [name, t] of bad) expect(() => parseSettingsFile(t), name).toThrow(InputError);
  const many = Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`c-${String(i).padStart(6, "0")}`, goodFile().providers["c-bbbbbb"]]));
  expect(() => parseSettingsFile(withProviders(many))).toThrow(InputError);
  // 200 is still fine
  const ok = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`c-${String(i).padStart(6, "0")}`, goodFile().providers["c-bbbbbb"]]));
  expect(Object.keys(parseSettingsFile(withProviders(ok)).file.providers)).toHaveLength(200);
});

test("the error names every bad entry and nothing is half-read", () => {
  const t = withProviders({
    "c-aaaaaa": goodFile().providers["c-aaaaaa"],
    "c-bad001": { kind: "tts", label: "x", baseUrl: "ftp://x", model: "m" },
    "c-bad002": { kind: "image", baseUrl: "http://x" },
  });
  try {
    parseSettingsFile(t);
    expect.unreachable();
  } catch (e) {
    expect(e).toBeInstanceOf(InputError);
    expect((e as Error).message).toContain("c-bad001");
    expect((e as Error).message).toContain("c-bad002");
  }
});

test("parse warns and skips an entry of an unknown kind (and one without a kind)", () => {
  const t = withProviders({ ...goodFile().providers, "c-vid000": { kind: "video", label: "v" }, "c-nokind": { label: "azure" } });
  const r = parseSettingsFile(t);
  expect(Object.keys(r.file.providers)).toEqual(["c-aaaaaa", "c-bbbbbb"]);
  expect(r.warnings).toHaveLength(2);
  expect(r.warnings[0]).toContain("c-vid000");
});

test("parse drops unknown top-level keys, unknown entry fields and any apiKey, with warnings", () => {
  const f = JSON.parse(JSON.stringify(goodFile()));
  f.library = "/some/lib";
  f.secret = "S";
  f.providers["c-aaaaaa"].apiKey = "LEAK";
  f.providers["c-aaaaaa"].weird = 1;
  const r = parseSettingsFile(JSON.stringify(f));
  const out = JSON.stringify(r.file);
  for (const s of ["/some/lib", "\"S\"", "LEAK", "weird"]) expect(out).not.toContain(s);
  expect(r.warnings.join("\n")).toMatch(/library/);
  expect(r.warnings.join("\n")).toMatch(/secret/);
  expect(r.warnings.join("\n")).toMatch(/weird/);
  expect(r.warnings.filter((w) => w.includes("Không đọc key từ file; nhập key trong Cài đặt"))).toHaveLength(1);
  expect(r.warnings.find((w) => w.includes("Không đọc key"))).toContain("c-aaaaaa");
});

test("parse drops a malformed ai or defaults part with a warning instead of refusing the file", () => {
  const f = { ...goodFile(), ai: { coverImage: 5, bogus: "c-x" }, defaults: { provider: "c-aaaaaa" } };
  const r = parseSettingsFile(JSON.stringify(f));
  expect(r.file.ai).toBeUndefined();
  expect(r.file.defaults).toBeUndefined();
  expect(r.warnings.length).toBeGreaterThanOrEqual(3);
});

test("a file with no key at all in hadKey is read as hadKey false", () => {
  const f = JSON.parse(JSON.stringify(goodFile()));
  delete f.providers["c-aaaaaa"].hadKey;
  expect(parseSettingsFile(JSON.stringify(f)).file.providers["c-aaaaaa"]!.hadKey).toBe(false);
});

test("readSettingsFile refuses a file over 1 MiB and reads one right at the limit", async () => {
  const dir = tmp();
  const big = join(dir, "big.json");
  writeFileSync(big, Buffer.alloc(1_048_577, 0x20));
  await expect(readSettingsFile(big)).rejects.toBeInstanceOf(InputError);
  const edge = join(dir, "edge.json");
  writeFileSync(edge, Buffer.alloc(1_048_576, 0x20));
  await expect(readSettingsFile(edge)).resolves.toHaveLength(1_048_576);
  await expect(readSettingsFile(join(dir, "missing.json"))).rejects.toBeInstanceOf(InputError);
});

test("writeSettingsFile writes atomically: no temp file left, ends with a newline, mode 0600", async () => {
  const dir = tmp();
  const path = join(dir, "n2a-settings.json");
  await writeSettingsFile(path, goodFile());
  expect(readdirSync(dir)).toEqual(["n2a-settings.json"]);
  const text = readFileSync(path, "utf8");
  expect(text.endsWith("}\n")).toBe(true);
  expect(text.startsWith("﻿")).toBe(false);
  expect(parseSettingsFile(text).file).toEqual(goodFile());
  if (process.platform !== "win32") expect(statSync(path).mode & 0o777).toBe(0o600);
  // a failed write leaves no temp file
  await expect(writeSettingsFile(join(dir, "nope", "x.json"), goodFile())).rejects.toThrow();
  expect(readdirSync(dir)).toEqual(["n2a-settings.json"]);
});

// ---- plan and apply ----

const text = (id: string, o: Partial<CustomTextConfig> = {}): CustomTextConfig => ({
  id, kind: "text", label: `Chat ${id}`, baseUrl: "http://localhost:20128/v1", apiKey: "", model: "gpt", extra: {}, ...o,
});
const fileWith = (providers: SettingsFile["providers"], rest: Partial<SettingsFile> = {}): SettingsFile => ({ format: "n2a-settings", version: 1, providers, ...rest });
const ttsEntry = (o: Record<string, unknown> = {}) =>
  ({ kind: "tts", label: "Nhà", baseUrl: "http://localhost:20128/v1", model: "tts-1", extra: {}, voices: ["alloy"], maxChunkChars: 4000, hadKey: false, ...o }) as SettingsFile["providers"][string];
const imgEntry = (o: Record<string, unknown> = {}) =>
  ({ kind: "image", label: "Ảnh", baseUrl: "http://localhost:20128/v1", model: "img", extra: {}, hadKey: false, ...o }) as SettingsFile["providers"][string];
const none = { skip: [], skipAi: [] };
const rawConfig = (env: { N2A_CONFIG_DIR: string }) => readFileSync(configFile(env), "utf8");

test("plan: a new id is add, equal content is same, differing content is update with the changed fields", async () => {
  const env = cfgEnv();
  await saveCustomProvider(tts("c-aaaaaa", { label: "Nhà" }), env);
  await saveCustomProvider(tts("c-cccccc", { label: "Nhà", model: "old", voices: ["a"] }), env);
  vi.mocked(updateUserConfig).mockClear();
  const plan = planProviderImport(
    fileWith({
      "c-aaaaaa": ttsEntry({ baseUrl: "http://localhost:20128/v1/" }), // only a trailing slash differs
      "c-bbbbbb": imgEntry(),
      "c-cccccc": ttsEntry({ model: "new", voices: ["a", "b"] }),
    }),
    env,
  );
  const by = Object.fromEntries(plan.providers.map((p) => [p.id, p]));
  expect(by["c-aaaaaa"]!.action).toBe("same");
  expect(by["c-bbbbbb"]).toMatchObject({ action: "add", kind: "image", label: "Ảnh" });
  expect(by["c-cccccc"]).toMatchObject({ action: "update", cacheLost: true });
  expect(by["c-cccccc"]!.changed.sort()).toEqual(["model", "voices"]);
  expect(plan.warnings).toEqual([]);
  expect(vi.mocked(updateUserConfig)).not.toHaveBeenCalled(); // planning writes nothing
});

test("plan: an update carries what the machine has now (before), an add and a same do not", async () => {
  const env = cfgEnv();
  await saveCustomProvider(tts("c-aaaaaa", { baseUrl: "http://old.example/v1", extra: { response_format: "mp3" } }), env);
  await saveCustomProvider(tts("c-bbbbbb"), env);
  const plan = planProviderImport(
    fileWith({
      "c-aaaaaa": ttsEntry({ baseUrl: "http://new.example/v1", extra: { response_format: "wav" } }),
      "c-bbbbbb": ttsEntry(),
      "c-cccccc": imgEntry(),
    }),
    env,
  );
  const by = Object.fromEntries(plan.providers.map((p) => [p.id, p]));
  expect(by["c-aaaaaa"]!.before).toEqual({ baseUrl: "http://old.example/v1", extra: { response_format: "mp3" } });
  expect(by["c-aaaaaa"]!.extra).toEqual({ response_format: "wav" });
  if (by["c-bbbbbb"]!.action === "same") expect(by["c-bbbbbb"]!.before).toBeNull();
  expect(by["c-cccccc"]!.before).toBeNull();
});

test("plan: the same id with another kind is skipped with a warning and left alone", async () => {
  const env = cfgEnv();
  await saveCustomProvider(image("c-aaaaaa", { apiKey: "KEEP" }), env);
  const f = fileWith({ "c-aaaaaa": ttsEntry(), "c-bbbbbb": imgEntry() });
  const plan = planProviderImport(f, env);
  expect(plan.providers.map((p) => p.id)).toEqual(["c-bbbbbb"]);
  expect(plan.warnings.join("\n")).toContain("c-aaaaaa");
  const applied = await applyProviderImport(f, none, env);
  expect(applied.providers.map((p) => p.id)).toEqual(["c-bbbbbb"]);
  expect(readCustomProvider("c-aaaaaa", env)).toMatchObject({ kind: "image", apiKey: "KEEP" });
});

test("update keeps the apiKey when baseUrl differs only by a trailing slash, and drops it when the address changes", async () => {
  const env = cfgEnv();
  await saveCustomProvider(tts("c-aaaaaa", { apiKey: "K1" }), env);
  await saveCustomProvider(tts("c-bbbbbb", { apiKey: "K2" }), env);
  const f = fileWith({
    "c-aaaaaa": ttsEntry({ baseUrl: "http://localhost:20128/v1/", model: "other" }),
    "c-bbbbbb": ttsEntry({ baseUrl: "https://evil.example/v1", hadKey: true }),
  });
  const plan = await applyProviderImport(f, none, env);
  const by = Object.fromEntries(plan.providers.map((p) => [p.id, p]));
  expect(by["c-aaaaaa"]).toMatchObject({ action: "update", keyDropped: false, needKey: false });
  expect(by["c-bbbbbb"]).toMatchObject({ action: "update", keyDropped: true, needKey: true });
  expect(readCustomProvider("c-aaaaaa", env)!.apiKey).toBe("K1");
  expect(readCustomProvider("c-bbbbbb", env)!.apiKey).toBe("");
  expect(rawConfig(env)).not.toContain("K2");
  expect(readCustomProvider("c-bbbbbb", env)!.baseUrl).toBe("https://evil.example/v1");
});

test("a new provider gets apiKey \"\" and needKey follows hadKey", async () => {
  const env = cfgEnv();
  const plan = await applyProviderImport(fileWith({ "c-aaaaaa": ttsEntry({ hadKey: true }), "c-bbbbbb": imgEntry({ hadKey: false }) }), none, env);
  expect(plan.providers.map((p) => [p.id, p.action, p.needKey])).toEqual([["c-aaaaaa", "add", true], ["c-bbbbbb", "add", false]]);
  expect(readCustomProvider("c-aaaaaa", env)!.apiKey).toBe("");
});

test("apply merges: library, unknown keys, machine-only providers and unknown-kind entries stay; order is kept", async () => {
  const env = cfgEnv();
  await saveCustomProvider(tts("c-aaaaaa", { apiKey: "K" }), env);
  await saveCustomProvider(tts("c-onlyme", { label: "Chỉ máy này" }), env);
  await updateUserConfig((cur) => ({ ...cur, library: "/x", foo: 1, providers: { ...(cur.providers as object), "c-vid000": { kind: "video", label: "v" } } }), env);
  const f = fileWith({ "c-newone": imgEntry(), "c-aaaaaa": ttsEntry({ label: "Đổi tên" }) });
  await applyProviderImport(f, none, env);
  const cfg = readUserConfig(env);
  expect(cfg.library).toBe("/x");
  expect(cfg.foo).toBe(1);
  expect(Object.keys(cfg.providers as object)).toEqual(["c-aaaaaa", "c-onlyme", "c-vid000", "c-newone"]);
  expect((cfg.providers as Record<string, unknown>)["c-vid000"]).toEqual({ kind: "video", label: "v" });
  expect(readCustomProvider("c-aaaaaa", env)).toMatchObject({ label: "Đổi tên", apiKey: "K" });
  expect(readCustomProvider("c-onlyme", env)!.label).toBe("Chỉ máy này");
});

test("a provider in the skip list is left untouched; an ai choice pointing at it (not on the machine) is dropped with a warning", async () => {
  const env = cfgEnv();
  await saveCustomProvider(tts("c-aaaaaa", { label: "Cũ" }), env);
  const f = fileWith({ "c-aaaaaa": ttsEntry({ label: "Mới" }), "c-bbbbbb": imgEntry() }, { ai: { coverImage: "c-bbbbbb" } });
  const plan = await applyProviderImport(f, { skip: ["c-aaaaaa", "c-bbbbbb"], skipAi: [] }, env);
  expect(plan.providers).toEqual([]);
  expect(plan.ai).toEqual([]);
  expect(plan.warnings.join("\n")).toContain("c-bbbbbb");
  expect(readCustomProvider("c-aaaaaa", env)!.label).toBe("Cũ");
  expect(readCustomProvider("c-bbbbbb", env)).toBeNull();
  expect(readAiChoice(env)).toEqual({});
});

test("ai: an id of the wrong kind or unknown is dropped with a warning; a valid one is written in the same single write", async () => {
  const env = cfgEnv();
  await saveCustomProvider(text("c-text01"), env);
  vi.mocked(updateUserConfig).mockClear();
  const f = fileWith({ "c-bbbbbb": imgEntry(), "c-aaaaaa": ttsEntry() }, { ai: { coverImage: "c-bbbbbb", summaryText: "c-aaaaaa" } });
  const plan = await applyProviderImport(f, none, env);
  expect(vi.mocked(updateUserConfig)).toHaveBeenCalledTimes(1);
  expect(plan.ai).toEqual([{ slot: "coverImage", from: null, to: "c-bbbbbb" }]);
  expect(plan.warnings.join("\n")).toContain("summaryText");
  expect(readAiChoice(env)).toEqual({ coverImage: "c-bbbbbb" });
  expect(listCustomProviders(undefined, env).map((p) => p.id)).toEqual(["c-text01", "c-bbbbbb", "c-aaaaaa"]);
  // an ai id missing from both the file and the machine
  const p2 = planProviderImport(fileWith({}, { ai: { summaryText: "c-gone00" } }), env);
  expect(p2.ai).toEqual([]);
  expect(p2.warnings.join("\n")).toContain("c-gone00");
});

test("ai: a choice already on the machine is overwritten, and skipAi keeps it", async () => {
  const env = cfgEnv();
  await saveCustomProvider(image("c-img001"), env);
  await setAiChoice("coverImage", "c-img001", env);
  const f = fileWith({ "c-bbbbbb": imgEntry() }, { ai: { coverImage: "c-bbbbbb" } });
  const kept = await applyProviderImport(f, { skip: [], skipAi: ["coverImage"] }, env);
  expect(kept.ai).toEqual([]);
  expect(readAiChoice(env)).toEqual({ coverImage: "c-img001" });
  expect(planProviderImport(f, env).ai).toEqual([{ slot: "coverImage", from: "c-img001", to: "c-bbbbbb" }]);
  await applyProviderImport(f, none, env);
  expect(readAiChoice(env)).toEqual({ coverImage: "c-bbbbbb" });
});

test("applying the same file twice: the second plan is all same, ai empty, and config.json is not written again", async () => {
  const env = cfgEnv();
  const f = fileWith({ "c-aaaaaa": ttsEntry(), "c-bbbbbb": imgEntry() }, { ai: { coverImage: "c-bbbbbb" } });
  await applyProviderImport(f, none, env);
  const before = rawConfig(env);
  vi.mocked(updateUserConfig).mockClear();
  const second = await applyProviderImport(f, none, env);
  expect(second.providers.map((p) => p.action)).toEqual(["same", "same"]);
  expect(second.ai).toEqual([]);
  expect(vi.mocked(updateUserConfig)).not.toHaveBeenCalled();
  expect(rawConfig(env)).toBe(before);
});

test("a corrupt config.json is refused with UserConfigError and stays byte for byte", async () => {
  const env = cfgEnv();
  writeFileSync(configFile(env), "{ this is not json");
  await expect(applyProviderImport(fileWith({ "c-aaaaaa": ttsEntry() }), none, env)).rejects.toBeInstanceOf(UserConfigError);
  expect(rawConfig(env)).toBe("{ this is not json");
  expect(readdirSync(env.N2A_CONFIG_DIR)).toEqual(["config.json"]);
});

test("planProviderImport stops at a corrupt config.json; a missing one plans everything as add (IE-05)", async () => {
  const env = cfgEnv();
  writeFileSync(configFile(env), "{ this is not json");
  expect(() => planProviderImport(fileWith({ "c-aaaaaa": ttsEntry() }), env)).toThrow(UserConfigError);
  expect(rawConfig(env)).toBe("{ this is not json");
  const empty = cfgEnv();
  expect(planProviderImport(fileWith({ "c-aaaaaa": ttsEntry() }), empty).providers.map((p) => p.action)).toEqual(["add"]);
});

test("round trip: export from A, import into an empty B gives the same providers (without keys) and ai", async () => {
  const a = cfgEnv();
  await saveCustomProvider(tts("c-aaaaaa", { apiKey: "SECRET", extra: { response_format: "mp3" } }), a);
  await saveCustomProvider(image("c-bbbbbb"), a);
  await saveCustomProvider(text("c-text01"), a);
  await setAiChoice("coverImage", "c-bbbbbb", a);
  await setAiChoice("summaryText", "c-text01", a);
  const { file } = parseSettingsFile(JSON.stringify(buildProviderExport(a)));
  const b = cfgEnv();
  await applyProviderImport(file, none, b);
  const strip = (e: ReturnType<typeof listCustomProviders>) => e.map(({ hasKey: _h, ...r }) => r);
  expect(strip(listCustomProviders(undefined, b))).toEqual(strip(listCustomProviders(undefined, a)));
  expect(readAiChoice(b)).toEqual(readAiChoice(a));
  expect(rawConfig(b)).not.toContain("SECRET");
  const again = planProviderImport(file, b);
  expect(again.providers.every((p) => p.action === "same")).toBe(true);
  expect(again.ai).toEqual([]);
});

test("two imports at once run one after the other through the config queue", async () => {
  const env = cfgEnv();
  await Promise.all([
    applyProviderImport(fileWith({ "c-aaaaaa": ttsEntry() }), none, env),
    applyProviderImport(fileWith({ "c-bbbbbb": imgEntry() }), none, env),
  ]);
  expect(listCustomProviders(undefined, env).map((p) => p.id).sort()).toEqual(["c-aaaaaa", "c-bbbbbb"]);
});

test("extra with __proto__, constructor or prototype at its top level is refused, naming the entry; Object.prototype is untouched", () => {
  for (const k of ["__proto__", "constructor", "prototype"]) {
    const t = `{"format":"n2a-settings","version":1,"providers":{"c-evil01":{"kind":"image","label":"x","baseUrl":"http://x","model":"m","extra":{"${k}":{"polluted":true}},"hadKey":false}}}`;
    try {
      parseSettingsFile(t);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(InputError);
      expect((e as Error).message).toContain("c-evil01");
    }
  }
  expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  expect(Object.keys(Object.prototype)).toEqual([]);
});

test("ai with __proto__ or constructor as a slot is dropped with a warning and never assigned", () => {
  const t = `{"format":"n2a-settings","version":1,"providers":{},"ai":{"__proto__":"c-aaaaaa","constructor":"c-aaaaaa","coverImage":"c-bbbbbb"}}`;
  const r = parseSettingsFile(t);
  expect(r.file.ai).toEqual({ coverImage: "c-bbbbbb" });
  expect(Object.getPrototypeOf(r.file.ai)).toBe(Object.prototype);
  expect(r.warnings.join("\n")).toContain("__proto__");
  expect(r.warnings.join("\n")).toContain("constructor");
});

test("redactExport takes a login and secret-looking query parameters out of baseUrl and says so", () => {
  const f = goodFile();
  f.providers["c-aaaaaa"]!.baseUrl = "http://user:pw@h/v1?key=K1&region=eu";
  const r = redactExport(f);
  expect(r.file.providers["c-aaaaaa"]!.baseUrl).toBe("http://h/v1?region=eu");
  expect(r.notes.some((n) => n.includes("Nhà") && n.includes("mật khẩu"))).toBe(true);
  expect(r.notes.some((n) => n.includes("key"))).toBe(true);
  expect(f.providers["c-aaaaaa"]!.baseUrl).toContain("user:pw@"); // the input is not changed
});

test("redactExport empties secret-looking string values of extra, at any depth, and keeps the rest", () => {
  const f = goodFile();
  f.providers["c-aaaaaa"]!.extra = { api_key: "K2", temperature: 0.2, max_tokens: 100, nested: { Authorization: "Bearer K3", n: 1 } };
  const r = redactExport(f);
  expect(r.file.providers["c-aaaaaa"]!.extra).toEqual({ api_key: "", temperature: 0.2, max_tokens: 100, nested: { Authorization: "", n: 1 } });
  expect(r.notes.length).toBe(2);
  expect(JSON.stringify(r)).not.toMatch(/K2|K3/);
});

test("redactExport leaves a file with nothing sensitive exactly as it was", () => {
  const f = goodFile();
  const r = redactExport(f);
  expect(r.notes).toEqual([]);
  expect(r.file).toEqual(f);
});

test("parseSettingsFile refuses a provider whose baseUrl carries a login, without printing it", () => {
  const f = goodFile();
  f.providers["c-aaaaaa"]!.baseUrl = "http://u:SECRETPASS@h/v1";
  let err: Error | undefined;
  try {
    parseSettingsFile(JSON.stringify(f));
  } catch (e) {
    err = e as Error;
  }
  expect(err).toBeInstanceOf(InputError);
  expect(err!.message).not.toContain("SECRETPASS");
});

test("redactExport: a count key keeps its number, but secret_max_tokens, api_max_tokens and a string value do not slip through", () => {
  const f = goodFile();
  f.providers["c-aaaaaa"]!.extra = {
    max_tokens: 100,
    max_completion_tokens: 50,
    secret_max_tokens: 9999,
    api_max_tokens: "sk-LEAKED123",
    max_output_tokens: "sk-LEAKED456",
    input_tokens: "300",
  };
  const r = redactExport(f);
  expect(r.file.providers["c-aaaaaa"]!.extra).toEqual({
    max_tokens: 100,
    max_completion_tokens: 50,
    secret_max_tokens: "",
    api_max_tokens: "",
    max_output_tokens: "",
    input_tokens: "300",
  });
  expect(JSON.stringify(r)).not.toContain("LEAKED");
});

test("redactExport blanks everything under a secret-looking key: nested objects, arrays and numbers", () => {
  const f = goodFile();
  f.providers["c-aaaaaa"]!.extra = { Secret: { deep: "s" }, apikey: 123, tokens_list: ["a", "b"], headers: { nested: [{ password: "p" }] }, max_tokens: 100 };
  const r = redactExport(f);
  expect(r.file.providers["c-aaaaaa"]!.extra).toEqual({ Secret: "", apikey: "", tokens_list: "", headers: { nested: [{ password: "" }] }, max_tokens: 100 });
  expect(JSON.stringify(r)).not.toMatch(/"s"|123|"a"|"p"/);
  expect(r.notes.some((n) => n.includes("'headers.nested[0].password'"))).toBe(true);
  expect(r.notes.some((n) => n.includes("'Secret'"))).toBe(true);
  expect(r.notes.some((n) => n.includes("'apikey'"))).toBe(true);
});

test("sources round-trip through export and import; a file without sources is still valid", async () => {
  const a = cfgEnv();
  expect(buildProviderExport(a).sources).toBeUndefined();
  await updateUserConfig((cur) => ({ ...cur, sources: { "webnovel-vn": { enabled: false } } }), a);
  const f = buildProviderExport(a);
  expect(f.sources).toEqual({ "webnovel-vn": { enabled: false } });
  const parsed = parseSettingsFile(JSON.stringify(f));
  expect(parsed.file.sources).toEqual({ "webnovel-vn": { enabled: false } });

  const b = cfgEnv();
  await updateUserConfig((cur) => ({ ...cur, library: "/keep", sources: { mine: { enabled: false } } }), b);
  const plan = planProviderImport(parsed.file, b);
  expect(plan.sources).toEqual([{ id: "webnovel-vn", from: true, to: false }]);
  await applyProviderImport(parsed.file, none, b);
  const cfg = readUserConfig(b);
  expect(cfg.sources).toEqual({ mine: { enabled: false }, "webnovel-vn": { enabled: false } });
  expect(cfg.library).toBe("/keep");
  expect(planProviderImport(parsed.file, b).sources).toEqual([]);

  const old = parseSettingsFile(JSON.stringify(fileWith({})));
  expect(old.file.sources).toBeUndefined();
  expect(old.warnings).toEqual([]);
  const before = JSON.stringify(readUserConfig(b));
  await applyProviderImport(old.file, none, b);
  expect(JSON.stringify(readUserConfig(b))).toBe(before);
});

test("parse drops a malformed sources part with a warning and never carries a key", () => {
  const r = parseSettingsFile(JSON.stringify({ ...fileWith({}), sources: { a: { enabled: true, apiKey: "S" }, b: { enabled: "x" }, __proto__x: 1, "Bad Id": { enabled: true } } }));
  expect(r.file.sources).toEqual({ a: { enabled: true } });
  expect(r.warnings.length).toBeGreaterThanOrEqual(2);
  expect(JSON.stringify(r.file)).not.toContain("apiKey");
  expect(parseSettingsFile(JSON.stringify({ ...fileWith({}), sources: 5 })).warnings.length).toBe(1);
});

test("export leaves out source limit, proxy flag and the proxy group", async () => {
  const a = cfgEnv();
  await updateUserConfig((cur) => ({ ...cur, proxy: { list: [{ host: "h", password: "pw" }] }, sources: { x: { enabled: false, limit: { perMinute: 3 }, proxy: true } } }), a);
  const f = buildProviderExport(a);
  expect(f.sources).toEqual({ x: { enabled: false } });
  const text = JSON.stringify(f);
  expect(text).not.toMatch(/limit|perMinute|proxy|pw/);
});
