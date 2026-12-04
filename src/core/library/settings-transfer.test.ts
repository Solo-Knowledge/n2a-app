// Export / import of the settings with the default voice (spec 2026-12-04-import-export-settings). Config dirs are temp dirs.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { FakeProvider } from "../providers/fake";
import { type CustomImageConfig, type CustomTTSConfig, readCustomProvider, saveCustomProvider } from "../providers/config";
import { getProvider } from "../providers/index";
import type { SettingsFile } from "../providers/transfer";
import { applySettingsImport, exportSettings, planSettingsImport } from "./settings-transfer";
import { chapterText, type Ctx, makeLibrary, run, textFile } from "./test-helpers";

let env: { N2A_CONFIG_DIR: string };
let c: Ctx;
beforeEach(async () => {
  env = { N2A_CONFIG_DIR: mkdtempSync(join(tmpdir(), "n2a-st-")) };
  // edge stays a fake here (no network); every custom provider is read from this test's config.json
  c = await makeLibrary({ voiceProvider: (name) => (name === "edge" ? new FakeProvider() : getProvider(name, env)) });
});
afterEach(() => c.cleanup());

const tts = (id: string, o: Partial<CustomTTSConfig> = {}): CustomTTSConfig => ({
  id, kind: "tts", label: `Giọng ${id}`, baseUrl: "http://localhost:20128/v1", apiKey: "", model: "tts-1", extra: {}, voices: ["alloy", "nova"], maxChunkChars: 4000, ...o,
});
const image = (id: string): CustomImageConfig => ({ id, kind: "image", label: "Ảnh", baseUrl: "http://localhost:20128/v1", apiKey: "", model: "m", extra: {} });
const ttsEntry = (o: Record<string, unknown> = {}) =>
  ({ kind: "tts", label: "Nhà", baseUrl: "http://localhost:20128/v1", model: "tts-1", extra: {}, voices: ["alloy", "nova"], maxChunkChars: 4000, hadKey: false, ...o }) as SettingsFile["providers"][string];
const fileWith = (providers: SettingsFile["providers"], defaults?: SettingsFile["defaults"]): SettingsFile => ({
  format: "n2a-settings", version: 1, providers, ...(defaults ? { defaults } : {}),
});
const all = { skip: [], skipAi: [], defaults: true };
const wanted = { provider: "c-aaaaaa", voice: "alloy", rate: 1.25, autoJob: false };

test("export includes the defaults when a library is open, and omits them without one", () => {
  const withLib = exportSettings(c.lib, env, new Date("2026-12-04T00:00:00Z"));
  expect(withLib.defaults).toEqual({ provider: "edge", voice: "vi-VN-HoaiMyNeural", rate: 1, autoJob: true });
  expect(withLib.exportedAt).toBe("2026-12-04T00:00:00.000Z");
  expect(exportSettings(null, env).defaults).toBeUndefined();
});

test("plan without a library: defaults null and a warning", () => {
  const plan = planSettingsImport(fileWith({ "c-aaaaaa": ttsEntry() }, wanted), null, env);
  expect(plan.defaults).toBeNull();
  expect(plan.warnings.join("\n")).toContain("Chưa mở thư viện");
  expect(plan.providers.map((p) => p.action)).toEqual(["add"]);
});

test("a file without defaults gives no defaults and no warning", () => {
  const plan = planSettingsImport(fileWith({ "c-aaaaaa": ttsEntry() }), c.lib, env);
  expect(plan.defaults).toBeNull();
  expect(plan.warnings).toEqual([]);
});

test("plan: the affected chapters equal previewDefaults for the same pair and rate", async () => {
  c.lib.db.run("UPDATE settings SET voice = 'fake-vi'");
  const s = await c.lib.addStory({ name: "Truyện" });
  for (let i = 1; i <= 2; i++) await c.lib.addChapter(s.slug, { input: await textFile(c.dir, `c${i}.txt`, chapterText(i)) });
  await run(c.lib);
  const plan = planSettingsImport(fileWith({ "c-aaaaaa": ttsEntry() }, wanted), c.lib, env);
  const pre = c.lib.previewDefaults({ provider: "c-aaaaaa", voice: "alloy", rate: 1.25 });
  expect(pre.affectedChapters).toBe(2);
  expect(plan.defaults).toMatchObject({ ...wanted, changed: true, affectedChapters: pre.affectedChapters, affectedStories: pre.affectedStories });
});

test("apply changes provider and voice, rate and autoJob", async () => {
  const report = await applySettingsImport(fileWith({ "c-aaaaaa": ttsEntry() }, wanted), all, c.lib, env);
  expect(report).toMatchObject({ added: 1, updated: 0, unchanged: 0, defaultsApplied: true, warnings: [], needKey: [] });
  expect(c.lib.getDefaults()).toMatchObject(wanted);
  expect(readCustomProvider("c-aaaaaa", env)).not.toBeNull();
});

test("apply with choices.defaults false leaves the defaults alone, and says nothing about them", async () => {
  const before = c.lib.getDefaults();
  const report = await applySettingsImport(fileWith({ "c-aaaaaa": ttsEntry() }, wanted), { ...all, defaults: false }, c.lib, env);
  expect(report.defaultsApplied).toBe(false);
  expect(report.warnings).toEqual([]);
  expect(c.lib.getDefaults()).toEqual(before);
  expect(readCustomProvider("c-aaaaaa", env)).not.toBeNull();
});

test("the defaults may point at a provider imported in the same file (config.json is written first)", async () => {
  const report = await applySettingsImport(fileWith({ "c-aaaaaa": ttsEntry({ hadKey: true, label: "Gateway nhà" }) }, wanted), all, c.lib, env);
  expect(report.defaultsApplied).toBe(true);
  expect(report.needKey).toEqual(["Gateway nhà"]);
  expect(c.lib.getDefaults().provider).toBe("c-aaaaaa");
});

test("a voice the provider does not have: the provider stays imported, defaults are not changed, one warning", async () => {
  const before = c.lib.getDefaults();
  const f = fileWith({ "c-aaaaaa": ttsEntry() }, { ...wanted, voice: "nope" });
  const report = await applySettingsImport(f, all, c.lib, env);
  expect(report.defaultsApplied).toBe(false);
  expect(report.added).toBe(1);
  expect(report.warnings.join("\n")).toContain("Đã nhập provider, chưa đổi giọng mặc định");
  expect(c.lib.getDefaults()).toEqual(before);
  expect(readCustomProvider("c-aaaaaa", env)).not.toBeNull();
  // rate and autoJob did not change either: the defaults part is all or nothing
  expect(c.lib.getDefaults().autoJob).toBe(true);
});

test("defaults pointing at a skipped provider (not on the machine) are dropped with a warning", async () => {
  const f = fileWith({ "c-aaaaaa": ttsEntry() }, wanted);
  const before = c.lib.getDefaults();
  const plan = planSettingsImport(f, c.lib, env);
  expect(plan.defaults).not.toBeNull();
  const report = await applySettingsImport(f, { ...all, skip: ["c-aaaaaa"] }, c.lib, env);
  expect(report).toMatchObject({ added: 0, defaultsApplied: false });
  expect(report.warnings.join("\n")).toContain("c-aaaaaa");
  expect(c.lib.getDefaults()).toEqual(before);
  expect(readCustomProvider("c-aaaaaa", env)).toBeNull();
});

test("defaults pointing at an unknown provider, an image provider, or with a bad rate are dropped with a warning", () => {
  const unknown = planSettingsImport(fileWith({}, { ...wanted, provider: "c-gone00" }), c.lib, env);
  expect(unknown.defaults).toBeNull();
  expect(unknown.warnings.join("\n")).toContain("c-gone00");
  const notTts = planSettingsImport(fileWith({ "c-aaaaaa": { kind: "image", label: "x", baseUrl: "http://x", model: "m", extra: {}, hadKey: false } }, wanted), c.lib, env);
  expect(notTts.defaults).toBeNull();
  expect(notTts.warnings.length).toBeGreaterThan(0);
  const badRate = planSettingsImport(fileWith({ "c-aaaaaa": ttsEntry() }, { ...wanted, rate: 0 }), c.lib, env);
  expect(badRate.defaults).toBeNull();
  expect(badRate.warnings.join("\n")).toMatch(/[Tt]ốc độ/);
});

test("the built-in providers are valid defaults without being in the file", () => {
  const plan = planSettingsImport(fileWith({}, { provider: "edge", voice: "vi-VN-HoaiMyNeural", rate: 1.1, autoJob: true }), c.lib, env);
  expect(plan.defaults).toMatchObject({ provider: "edge", voice: "vi-VN-HoaiMyNeural", changed: true });
});

test("a hidden provider such as fake is not a valid default", () => {
  const plan = planSettingsImport(fileWith({}, { provider: "fake", voice: "fake-en", rate: 1, autoJob: true }), c.lib, env);
  expect(plan.defaults).toBeNull();
  expect(plan.warnings.join("\n")).toMatch(/fake/);
});

test("unchanged defaults: changed false and nothing is written", async () => {
  const d = c.lib.getDefaults();
  const f = fileWith({}, d);
  expect(planSettingsImport(f, c.lib, env).defaults).toMatchObject({ changed: false, affectedChapters: 0 });
  const report = await applySettingsImport(f, all, c.lib, env);
  expect(report.defaultsApplied).toBe(false);
  expect(report.warnings).toEqual([]);
  expect(c.lib.getDefaults()).toEqual(d);
});

test("the report counts added, updated and unchanged", async () => {
  await saveCustomProvider(tts("c-aaaaaa"), env);
  await saveCustomProvider(image("c-bbbbbb"), env);
  const f = fileWith({ "c-aaaaaa": ttsEntry({ label: "Giọng c-aaaaaa" }), "c-bbbbbb": { kind: "image", label: "Đổi", baseUrl: "http://localhost:20128/v1", model: "m", extra: {}, hadKey: false }, "c-cccccc": ttsEntry() });
  const report = await applySettingsImport(f, all, null, env);
  expect(report).toMatchObject({ added: 1, updated: 1, unchanged: 1, defaultsApplied: false });
});
