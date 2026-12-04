// Export, check and file I/O of the settings file (spec 2026-12-04-import-export-settings). Config dirs are temp dirs.
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { InputError } from "../text/loader";
import { configFile } from "../user-config";
import { type CustomImageConfig, type CustomTTSConfig, saveCustomProvider, setAiChoice } from "./config";
import { buildProviderExport, parseSettingsFile, readSettingsFile, type SettingsFile, writeSettingsFile } from "./transfer";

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
    ["id __proto__", `{"format":"n2a-settings","version":1,"providers":{"__proto__":{"kind":"tts","label":"x","baseUrl":"http://x"}}}`],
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
