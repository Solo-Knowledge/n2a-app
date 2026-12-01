import { expect, test } from "vitest";
import {
  cardFacts,
  dataUrlBytes,
  defaultVoiceBlock,
  jobBadge,
  jobCounts,
  jobsHeadline,
  nameLookup,
  providerLabel,
  providerStatus,
  queueView,
  selectAllState,
  storyStats,
  videoBadge,
  voiceLabel,
} from "./view";

test("videoBadge", () => {
  expect(videoBadge({ state: "co-video", reasons: [], notes: [] })).toEqual({ tone: "ok", text: "Có video" });
  expect(videoBadge({ state: "lech", reasons: ["noi-dung", "nen"], notes: [] })).toEqual({ tone: "warn", text: "Lệch: nội dung, nền" });
  expect(videoBadge({ state: "mat-file", reasons: [], notes: ["x"] })).toEqual({ tone: "warn", text: "Mất file video (x)" });
  expect(videoBadge({ state: "chua-co", reasons: [], notes: [] })).toEqual({ tone: "none", text: "Chưa có video" });
});
test("jobBadge", () => {
  expect(jobBadge(null)).toBeNull();
  expect(jobBadge({ jobId: 8, status: "cho", done: 0, total: 0, error: null })).toEqual({ tone: "none", text: "Chờ ở job #8" });
  expect(jobBadge({ jobId: 7, status: "dang-lam", done: 12, total: 31, error: null })).toEqual({ tone: "run", text: "Job #7 · đoạn 12/31" });
  expect(jobBadge({ jobId: 6, status: "loi", done: 0, total: 0, error: "mất mạng" })).toEqual({ tone: "err", text: "Lỗi ở job #6: mất mạng" });
  expect(jobBadge({ jobId: 6, status: "loi", done: 0, total: 0, error: null })).toEqual({ tone: "err", text: "Lỗi ở job #6" });
});
test("storyStats đếm lệch (lech + mat-file) và lỗi", () => {
  expect(storyStats([{ state: "lech", job: null }, { state: "mat-file", job: null }, { state: "chua-co", job: { status: "loi" } }, { state: "co-video", job: { status: "cho" } }])).toEqual({ outdated: 2, failed: 1 });
});
test("cardFacts", () => {
  expect(cardFacts({ slug: "a", chapters: 58, withVideo: 42, outdated: 1 }, "a")).toEqual({ ratio: 42 / 58, full: false, running: true });
  expect(cardFacts({ slug: "b", chapters: 30, withVideo: 30, outdated: 0 }, null)).toEqual({ ratio: 1, full: true, running: false });
  expect(cardFacts({ slug: "c", chapters: 0, withVideo: 0, outdated: 0 }, "a")).toEqual({ ratio: 0, full: false, running: false });
});
test("jobsHeadline", () => {
  expect(jobsHeadline([{ status: "dang-chay" }, { status: "cho" }, { status: "xong" }])).toBe("1 đang chạy, 1 đang chờ");
  expect(jobsHeadline([{ status: "cho" }, { status: "cho" }])).toBe("2 đang chờ");
  expect(jobsHeadline([{ status: "xong" }])).toBe("");
});
test("jobCounts", () => {
  expect(jobCounts({ items: { xong: 9, loi: 1 } })).toEqual({ done: 9, failed: 1, total: 10, ratio: 0.9 });
  expect(jobCounts({ items: {} })).toEqual({ done: 0, failed: 0, total: 0, ratio: 0 });
});
const base = { paused: false, pauseReason: null, pendingJobs: 0, runner: null, current: null };
const names = nameLookup([{ slug: "kiem-lai", name: "Kiếm Lai" }]);
const clock = () => "14:02";
test("queueView", () => {
  expect(queueView({ ...base, paused: true, pauseReason: "edge" } as any, names, clock)).toMatchObject({ tone: "warn", title: "Hàng chờ đã dừng", detail: "Không gửi được tới Edge. Kiểm tra mạng rồi bấm Tiếp tục." });
  expect(queueView({ ...base, paused: true, pauseReason: "google" } as any, names, clock).detail).toMatch(/Google Cloud TTS/);
  expect(queueView({ ...base, paused: true, pauseReason: "openai" } as any, names, clock).detail).toBe("Không gửi được tới OpenAI TTS. Kiểm tra mạng rồi bấm Tiếp tục.");
  expect(queueView({ ...base, paused: true, pauseReason: "lạ" } as any, names, clock)).toMatchObject({ tone: "warn", detail: "Không gửi được tới lạ. Kiểm tra mạng rồi bấm Tiếp tục." });
  expect(queueView({ ...base, paused: true, pauseReason: "tay" } as any, names, clock)).toMatchObject({ tone: "paused", detail: null });
  expect(queueView({ ...base, paused: true } as any, names, clock)).toMatchObject({ tone: "paused", title: "Hàng chờ đang tạm dừng", detail: null });
  const cur = { jobId: 7, story: "kiem-lai", chapter: "Chương 43", done: 12, total: 31 };
  expect(queueView({ ...base, current: cur } as any, names, clock)).toEqual({ tone: "run", title: "Đang chuyển thể", detail: "Kiếm Lai · Chương 43", progress: "đoạn 12/31 · job #7", ratio: 12 / 31, jobId: 7 });
  expect(queueView({ ...base, runner: { name: "cli", since: 0 }, current: null } as any, names, clock)).toMatchObject({ tone: "run", title: "CLI đang chuyển thể", detail: "từ 14:02", jobId: null });
  expect(queueView({ ...base, runner: { name: "cli", since: 0 }, current: cur } as any, names, clock)).toMatchObject({ tone: "run", title: "CLI đang chuyển thể", detail: "từ 14:02 · Kiếm Lai · Chương 43", progress: "đoạn 12/31 · job #7", jobId: 7 });
  expect(queueView({ ...base, paused: true, current: cur } as any, names, clock)).toMatchObject({ tone: "paused", jobId: null });
  expect(queueView({ ...base, pendingJobs: 2 } as any, names, clock)).toMatchObject({ tone: "idle", title: "2 job đang chờ" });
  expect(queueView(base as any, names, clock)).toMatchObject({ tone: "idle", title: "Hàng chờ trống." });
  expect(nameLookup(undefined)("x")).toBe("x");
});

test("selectAllState drives the three-state checkbox", () => {
  expect(selectAllState(0, 3)).toBe("none");
  expect(selectAllState(2, 3)).toBe("some");
  expect(selectAllState(3, 3)).toBe("all");
  expect(selectAllState(0, 0)).toBe("none");
});

test("providerStatus: Edge is always ready; then not configured; then a failed test; else configured", () => {
  expect(providerStatus({ name: "edge", configured: true }, undefined)).toEqual({ tone: "ok", text: "Sẵn sàng" });
  expect(providerStatus({ name: "edge", configured: true }, "fail")).toEqual({ tone: "ok", text: "Sẵn sàng" });
  expect(providerStatus({ name: "google", configured: false }, undefined)).toEqual({ tone: "none", text: "Chưa cấu hình" });
  expect(providerStatus({ name: "google", configured: false }, "fail")).toEqual({ tone: "none", text: "Chưa cấu hình" });
  expect(providerStatus({ name: "google", configured: true }, "fail")).toEqual({ tone: "err", text: "Lỗi kết nối" });
  expect(providerStatus({ name: "google", configured: true }, "ok")).toEqual({ tone: "ok", text: "Đã cấu hình" });
  expect(providerStatus({ name: "google", configured: true }, undefined)).toEqual({ tone: "ok", text: "Đã cấu hình" });
});

test("voiceLabel names the provider the way the screen does", () => {
  expect(voiceLabel("google", "vi-VN-Neural2-A")).toBe("Google Cloud TTS · vi-VN-Neural2-A");
  expect(voiceLabel("edge", "vi-VN-HoaiMyNeural")).toBe("Edge · vi-VN-HoaiMyNeural");
  expect(voiceLabel("azure", "x")).toBe("Azure AI Speech · x");
  expect(voiceLabel("openai", "gpt-4o-mini-tts/nova")).toBe("OpenAI TTS · gpt-4o-mini-tts/nova");
  expect(voiceLabel("lạ", "x")).toBe("lạ · x");
  expect(providerLabel("openai")).toBe("OpenAI TTS");
});

test("dataUrlBytes reads the audio a sample call returns", () => {
  expect([...dataUrlBytes("data:audio/mpeg;base64,AQI=")]).toEqual([1, 2]);
  expect([...dataUrlBytes("data:audio/wav;base64,")]).toEqual([]);
  expect(() => dataUrlBytes("hello")).toThrow();
});

test("defaultVoiceBlock: a key typed or edited since the last good test is never saved on the way to a new default", () => {
  const ok = { hasFields: true, dirty: false, configured: true, testOk: false };
  // nothing to save: a saved, untouched provider (and Edge, which has no fields) may go on
  expect(defaultVoiceBlock(ok)).toBeNull();
  expect(defaultVoiceBlock({ ...ok, hasFields: false, configured: true })).toBeNull();
  // something would be saved, and the connection test has not passed on it
  expect(defaultVoiceBlock({ ...ok, dirty: true })).toMatch(/Kiểm tra kết nối/);
  expect(defaultVoiceBlock({ ...ok, configured: false })).toMatch(/Kiểm tra kết nối/);
  // ... or it has
  expect(defaultVoiceBlock({ ...ok, dirty: true, testOk: true })).toBeNull();
  expect(defaultVoiceBlock({ ...ok, configured: false, dirty: true, testOk: true })).toBeNull();
});
