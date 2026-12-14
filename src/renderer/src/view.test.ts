import { describe, expect, test } from "vitest";
import {
  voiceCacheBadge,
  fetchBadge,
  selectableOrder,
  visibleWindow,
  sourceHeader,
  canSelectForAudio,
  editLockedWhileToc,
  discoverQuery,
  storyDetailLine,
  searchState,
  liveDelay,
  previewArgs,
  storyPatch,
  lagReasons,
  cardFacts,
  isImagePath,
  dataUrlBytes,
  defaultVoiceBlock,
  importActionLabel,
  importChangeNote,
  importDefaultsNote,
  storyFormDirty,
  closeMessage,
  providerSaveMode,
  summaryAction,
  storyFormControls,
  showClearImage,
  imageDataError,
  keyDroppedByAddress,
  type StoryFormState,
  importDefaultChecked,
  importNeedKeyLabels,
  jobBadge,
  jobCounts,
  jobsHeadline,
  nameLookup,
  parseExtra,
  parseVoices,
  providerLabel,
  removedVoicesWarning,
  providerStatus,
  aiUse,
  aiGroupNote,
  queueView,
  selectAllState,
  storyStats,
  chapterBadge,
  voiceLabel,
  rangeToggle,
  rangeJobPreview,
  jobCreatedMessage,
  pageButtons,
  jumpTarget,
  statusOf,
  storiesLabel,
  selectionPages,
} from "./view";

test("chapterBadge", () => {
  expect(chapterBadge({ state: "co-audio", reasons: [], notes: [] })).toEqual({ tone: "ok", text: "Có audio" });
  expect(chapterBadge({ state: "lech", reasons: ["noi-dung", "giong-toc-do"], notes: [] })).toEqual({ tone: "warn", text: "Lệch: nội dung, giọng/tốc độ" });
  expect(chapterBadge({ state: "mat-file", reasons: [], notes: ["x"] })).toEqual({ tone: "warn", text: "Mất file audio (x)" });
  expect(chapterBadge({ state: "chua-co-audio", reasons: [], notes: [] })).toEqual({ tone: "none", text: "Chưa có audio" });
});
test("voiceCacheBadge", () => {
  const H = 3_600_000;
  const now = 1_000_000_000;
  expect(voiceCacheBadge({ voiceCache: "san-sang", voiceCacheExpiresAt: now + 30.5 * H }, now)).toEqual({ tone: "ok", text: "Đã lưu giọng đọc · còn ~31 giờ" });
  expect(voiceCacheBadge({ voiceCache: "san-sang", voiceCacheExpiresAt: now + 31 * H }, now)).toEqual({ tone: "ok", text: "Đã lưu giọng đọc · còn ~31 giờ" });
  expect(voiceCacheBadge({ voiceCache: "san-sang", voiceCacheExpiresAt: now + 0.5 * H }, now)).toEqual({ tone: "ok", text: "Đã lưu giọng đọc · sắp hết hạn" });
  expect(voiceCacheBadge({ voiceCache: "san-sang", voiceCacheExpiresAt: now - H }, now)).toEqual({ tone: "ok", text: "Đã lưu giọng đọc · sắp hết hạn" });
  expect(voiceCacheBadge({ voiceCache: "san-sang", voiceCacheExpiresAt: null }, now)).toEqual({ tone: "ok", text: "Đã lưu giọng đọc" });
  expect(voiceCacheBadge({ voiceCache: "mot-phan", voiceCacheExpiresAt: now + H }, now)).toEqual({ tone: "warn", text: "Giọng đọc lưu chưa đủ" });
  expect(voiceCacheBadge({ voiceCache: "can-tao", voiceCacheExpiresAt: null }, now)).toEqual({ tone: "none", text: "Cần tạo TTS mới" });
  expect(voiceCacheBadge({ voiceCache: "dang-xu-ly", voiceCacheExpiresAt: null }, now)).toEqual({ tone: "run", text: "Đang xử lý" });
});
test("jobBadge", () => {
  expect(jobBadge(null)).toBeNull();
  expect(jobBadge({ jobId: 8, status: "cho", done: 0, total: 0, error: null })).toEqual({ tone: "none", text: "Chờ ở job #8" });
  expect(jobBadge({ jobId: 7, status: "dang-lam", done: 12, total: 31, error: null })).toEqual({ tone: "run", text: "Job #7 · đoạn 12/31" });
  expect(jobBadge({ jobId: 6, status: "loi", done: 0, total: 0, error: "mất mạng" })).toEqual({ tone: "err", text: "Lỗi ở job #6: mất mạng" });
  expect(jobBadge({ jobId: 6, status: "loi", done: 0, total: 0, error: null })).toEqual({ tone: "err", text: "Lỗi ở job #6" });
});
test("storyStats đếm lệch (lech + mat-file) và lỗi", () => {
  expect(storyStats([{ state: "lech", job: null }, { state: "mat-file", job: null }, { state: "chua-co-audio", job: { status: "loi" } }, { state: "co-audio", job: { status: "cho" } }])).toEqual({ outdated: 2, failed: 1 });
});
test("cardFacts", () => {
  expect(cardFacts({ slug: "a", chapters: 58, withAudio: 42, outdated: 1 }, "a")).toEqual({ ratio: 42 / 58, full: false, running: true });
  expect(cardFacts({ slug: "b", chapters: 30, withAudio: 30, outdated: 0 }, null)).toEqual({ ratio: 1, full: true, running: false });
  expect(cardFacts({ slug: "c", chapters: 0, withAudio: 0, outdated: 0 }, "a")).toEqual({ ratio: 0, full: false, running: false });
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
  const lw = queueView({ ...base, paused: true, pauseReason: "loi-worker" } as any, names, clock);
  expect(lw).toMatchObject({ tone: "warn", title: "Hàng chờ đã dừng" });
  expect(lw.detail).toContain("bị lỗi nhiều lần");
  expect(lw.detail).not.toContain("Không gửi được tới");
  expect(queueView({ ...base, paused: true, pauseReason: "edge" } as any, names, clock)).toMatchObject({ tone: "warn", title: "Hàng chờ đã dừng", detail: "Không gửi được tới Edge. Kiểm tra mạng rồi bấm Tiếp tục." });
  expect(queueView({ ...base, paused: true, pauseReason: "c-aaaaaa" } as any, names, clock, { "c-aaaaaa": "Gateway local" }).detail).toBe(
    "Không gửi được tới Gateway local. Kiểm tra mạng rồi bấm Tiếp tục.",
  );
  expect(queueView({ ...base, paused: true, pauseReason: "lạ" } as any, names, clock)).toMatchObject({ tone: "warn", detail: "Không gửi được tới lạ. Kiểm tra mạng rồi bấm Tiếp tục." });
  expect(queueView({ ...base, paused: true, pauseReason: "tay" } as any, names, clock)).toMatchObject({ tone: "paused", detail: null });
  expect(queueView({ ...base, paused: true } as any, names, clock)).toMatchObject({ tone: "paused", title: "Hàng chờ đang tạm dừng", detail: null });
  const cur = { jobId: 7, story: "kiem-lai", chapter: "Chương 43", done: 12, total: 31 };
  expect(queueView({ ...base, current: cur } as any, names, clock)).toEqual({ tone: "run", title: "Đang chuyển thể", detail: "Kiếm Lai · Chương 43", progress: "đoạn 12/31 · job #7", ratio: 12 / 31, jobId: 7 });
  expect(queueView({ ...base, runner: { name: "other", since: 0 }, current: null } as any, names, clock)).toMatchObject({ tone: "run", title: "Tiến trình khác đang chuyển thể", detail: "từ 14:02", jobId: null });
  expect(queueView({ ...base, runner: { name: "other", since: 0 }, current: cur } as any, names, clock)).toMatchObject({ tone: "run", title: "Tiến trình khác đang chuyển thể", detail: "từ 14:02 · Kiếm Lai · Chương 43", progress: "đoạn 12/31 · job #7", jobId: 7 });
  // library.db from before phase 4: a lock row still named "cli"
  expect(queueView({ ...base, runner: { name: "cli", since: 0 }, current: null } as any, names, clock)).toMatchObject({ tone: "run", title: "Tiến trình khác đang chuyển thể" });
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

test("providerStatus: Edge is always ready; a custom one is configured unless its last test failed", () => {
  expect(providerStatus({ builtin: true }, undefined)).toEqual({ tone: "ok", text: "Sẵn sàng" });
  expect(providerStatus({ builtin: true }, "fail")).toEqual({ tone: "ok", text: "Sẵn sàng" });
  expect(providerStatus({ builtin: false }, "fail")).toEqual({ tone: "err", text: "Lỗi kết nối" });
  expect(providerStatus({ builtin: false }, "ok")).toEqual({ tone: "ok", text: "Đã cấu hình" });
  expect(providerStatus({ builtin: false }, undefined)).toEqual({ tone: "ok", text: "Đã cấu hình" });
});

test("voiceLabel names the provider by the name the user gave it", () => {
  const labels = { "c-aaaaaa": "Gateway local" };
  expect(voiceLabel("c-aaaaaa", "alloy", labels)).toBe("Gateway local · alloy");
  expect(voiceLabel("c-aaaaaa", "*", labels)).toBe("Gateway local · Giọng mặc định của model");
  expect(voiceLabel("edge", "vi-VN-HoaiMyNeural")).toBe("Edge · vi-VN-HoaiMyNeural");
  expect(voiceLabel("c-gone00", "x", labels)).toBe("c-gone00 · x");
  expect(providerLabel("c-aaaaaa", labels)).toBe("Gateway local");
});

test("parseExtra: blank is {}, only a JSON object passes", () => {
  expect(parseExtra("  ")).toEqual({ ok: true, value: {} });
  expect(parseExtra('{"response_format":"mp3"}')).toEqual({ ok: true, value: { response_format: "mp3" } });
  expect(parseExtra("[1]")).toEqual({ ok: false, error: "Tham số thêm phải là một JSON object." });
  expect(parseExtra("null")).toMatchObject({ ok: false });
  expect(parseExtra("{x:1}")).toMatchObject({ ok: false, error: expect.stringMatching(/^JSON không hợp lệ: /) });
});

test("parseVoices splits on commas and lines, drops blanks and repeats", () => {
  expect(parseVoices("alloy, nova\nalloy,")).toEqual(["alloy", "nova"]);
  expect(parseVoices("  ")).toEqual([]);
});

test("removedVoicesWarning names the dropped voices still in use", () => {
  const usage = { stories: [{ voice: "nova" }, { voice: "nova" }, { voice: "alloy" }], defaultVoice: null };
  expect(removedVoicesWarning(["alloy", "nova"], ["alloy"], usage)).toBe(
    "Giọng nova bị bỏ khỏi danh sách nhưng 2 truyện đang dùng. Các chương đọc bằng giọng đó sẽ lỗi nếu gateway không nhận nó. Vẫn lưu?",
  );
  expect(removedVoicesWarning(["alloy", "nova"], ["alloy", "nova", "x"], usage)).toBeNull();
  expect(removedVoicesWarning(["alloy", "echo"], ["alloy"], usage)).toBeNull();
  expect(removedVoicesWarning([], ["alloy"], { stories: [], defaultVoice: "*" })).toMatch(/^Giọng Giọng mặc định của model bị bỏ .* là giọng mặc định\./);
  expect(removedVoicesWarning(["alloy", "nova"], [], { stories: [{ voice: "alloy" }], defaultVoice: "nova" })).toMatch(/1 truyện đang dùng và là giọng mặc định/);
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

test("aiUse: the star label and button of each AI provider group", () => {
  expect(aiUse("image")).toEqual({ slot: "coverImage", label: "Dùng cho ảnh bìa" });
  expect(aiUse("text")).toEqual({ slot: "summaryText", label: "Dùng để tóm tắt" });
  expect(aiUse("tts")).toBeNull();
});

test("aiGroupNote: only when two or more providers of the group and none is used", () => {
  const p = (usedFor: string | null) => ({ kind: "image", usedFor });
  expect(aiGroupNote([], "image")).toBeNull();
  expect(aiGroupNote([p("coverImage")], "image")).toBeNull();
  expect(aiGroupNote([p(null), p(null)], "image")).toBe("Chưa chọn provider dùng cho ảnh bìa: tạo ảnh bìa sẽ báo lỗi cho tới khi chọn.");
  expect(aiGroupNote([p(null), p("coverImage")], "image")).toBeNull();
  expect(aiGroupNote([{ kind: "text", usedFor: null }, { kind: "text", usedFor: null }], "text")).toBe("Chưa chọn provider dùng để tóm tắt: nút Tóm tắt sẽ báo lỗi cho tới khi chọn.");
});

test("importActionLabel and importDefaultChecked: add and update are on by default, same is off", () => {
  expect(importActionLabel("add")).toBe("Thêm");
  expect(importActionLabel("update")).toBe("Cập nhật");
  expect(importActionLabel("same")).toBe("Không đổi");
  expect(importDefaultChecked("add")).toBe(true);
  expect(importDefaultChecked("update")).toBe(true);
  expect(importDefaultChecked("same")).toBe(false);
});

test("importNeedKeyLabels: only the providers still ticked and needing a key", () => {
  const ps = [
    { id: "a", label: "A", needKey: true },
    { id: "b", label: "B", needKey: true },
    { id: "c", label: "C", needKey: false },
  ];
  expect(importNeedKeyLabels(ps, { a: true, b: false, c: true })).toEqual(["A"]);
  expect(importNeedKeyLabels(ps, { a: false, b: false, c: true })).toEqual([]);
});

test("importChangeNote:what the user must know before an update is applied", () => {
  const base = { action: "add" as const, changed: [] as string[], keyDropped: false, cacheLost: false };
  expect(importChangeNote(base)).toEqual([]);
  expect(importChangeNote({ ...base, action: "same" })).toEqual([]);
  expect(importChangeNote({ ...base, action: "update", changed: ["label"] })).toEqual([]);
  expect(importChangeNote({ ...base, action: "update", changed: ["baseUrl", "model"], keyDropped: true, cacheLost: true })).toEqual([
    "baseUrl đổi",
    "Key sẽ bị xóa vì địa chỉ đổi. Nhập lại key.",
    "Audio đã cache của provider này sẽ không dùng lại",
  ]);
  expect(importChangeNote({ ...base, action: "update", changed: ["model"], cacheLost: true })).toEqual(["Audio đã cache của provider này sẽ không dùng lại"]);
});

test("lagReasons names why chapters go out of date: only a voice or rate change", () => {
  expect(lagReasons({ voice: true })).toBe("vì đổi giọng hoặc tốc độ");
  expect(lagReasons({ voice: false })).toBe("");
});

test("isImagePath: only jpg, jpeg, png, gif by the last extension of the file name", () => {
  for (const ok of ["a.PNG", "C:\\x\\ảnh bìa.JPEG", "/t/a.gif", "/t/a.jpg"]) expect(isImagePath(ok)).toBe(true);
  for (const bad of ["a.txt", "a.docx", "a.png.txt", "png", "", "/t.png/a", "C:\\x.png\\a"]) expect(isImagePath(bad)).toBe(false);
});

const form0: StoryFormState = { name: "A", description: "d", sourceUrl: "", pick: "", customVoice: "", rate: "", thumb: undefined, aiThumb: false };

test("storyFormDirty: false until something differs from how the form opened", () => {
  expect(storyFormDirty(form0, { ...form0 })).toBe(false);
  expect(storyFormDirty(form0, { ...form0, rate: "  " })).toBe(false);
  for (const change of [{ name: "B" }, { description: "x" }, { sourceUrl: "u" }, { pick: "edge/v" }, { rate: "1.2" }, { thumb: "/a.png" }, { aiThumb: true }])
    expect(storyFormDirty(form0, { ...form0, ...change })).toBe(true);
});

test("closeMessage names what is lost", () => {
  expect(closeMessage("cover", { images: 2 })).toMatch(/2 ảnh.*mất/);
  expect(closeMessage("cover", { running: true })).toMatch(/huỷ/);
  expect(closeMessage("story", { aiThumb: true })).toMatch(/Ảnh bìa AI/);
  expect(closeMessage("chapter")).toMatch(/chương/);
  expect(closeMessage("provider")).toMatch(/provider/);
});

test("providerSaveMode: a provider created in this box is updated by the next save", () => {
  expect(providerSaveMode({ id: null, hadSaved: false })).toBe("create");
  expect(providerSaveMode({ id: "c-abc123", hadSaved: false })).toBe("update");
  expect(providerSaveMode({ id: "c-abc123", hadSaved: true })).toBe("update");
});

test("summaryAction never overwrites what was typed without asking", () => {
  expect(summaryAction({ descAtStart: "", descNow: "" })).toBe("replace");
  expect(summaryAction({ descAtStart: "", descNow: "abc" })).toBe("ask");
  expect(summaryAction({ descAtStart: "x", descNow: "x" })).toBe("ask");
  expect(summaryAction({ descAtStart: "x", descNow: "" })).toBe("replace");
});

test("story form while busy: Huỷ is locked, the form cannot close or send twice", () => {
  expect(storyFormControls({ busy: true, name: "A" })).toEqual({ cancelDisabled: true, submitDisabled: true, closable: false });
  expect(storyFormControls({ busy: false, name: "A" })).toEqual({ cancelDisabled: false, submitDisabled: false, closable: true });
  expect(storyFormControls({ busy: false, name: "  " }).submitDisabled).toBe(true);
});

test("'Bỏ ảnh đã chọn' shows only while a file is picked", () => {
  expect(showClearImage("/a.png", true)).toBe(true);
  expect(showClearImage(undefined, true)).toBe(false);
  expect(showClearImage("/a.png", false)).toBe(false);
});

test("importChangeNote also gives the old address and the new extra; importDefaultsNote says when auto job flips", () => {
  const up = { action: "update" as const, changed: ["baseUrl", "extra"], keyDropped: false, cacheLost: false, before: { baseUrl: "http://old/v1", extra: {} }, extra: { a: 1 } };
  expect(importChangeNote(up)).toEqual(["Địa chỉ cũ: http://old/v1", 'Tham số thêm đổi thành: {"a":1}']);
  expect(importDefaultsNote({ autoJob: true, currentAutoJob: false })).toMatch(/bật tự tạo job/);
  expect(importDefaultsNote({ autoJob: false, currentAutoJob: true })).toMatch(/tắt tự tạo job/);
  expect(importDefaultsNote({ autoJob: true, currentAutoJob: true })).toBe("");
});

test("imageDataError passes main's message through and is null when there is none", () => {
  expect(imageDataError(null)).toBeNull();
  expect(imageDataError("")).toBeNull();
  expect(imageDataError("Ảnh quá lớn (tối đa 25 MB).")).toBe("Ảnh quá lớn (tối đa 25 MB).");
});

test("keyDroppedByAddress: a saved key is dropped only when the address changes and no new key is typed", () => {
  const base = { hasKey: true, clearKey: false, apiKey: "", savedBaseUrl: "http://a/v1", baseUrl: "http://a/v1/" };
  expect(keyDroppedByAddress(base)).toBe(false);
  expect(keyDroppedByAddress({ ...base, baseUrl: "http://b/v1" })).toBe(true);
  expect(keyDroppedByAddress({ ...base, baseUrl: "http://b/v1", apiKey: "new" })).toBe(false);
  expect(keyDroppedByAddress({ ...base, baseUrl: "http://b/v1", clearKey: true })).toBe(false);
  expect(keyDroppedByAddress({ ...base, baseUrl: "http://b/v1", hasKey: false })).toBe(false);
  expect(keyDroppedByAddress({ ...base, baseUrl: "http://b/v1", savedBaseUrl: undefined })).toBe(false);
});

test("liveDelay: queue events wait 500 ms or are skipped, others 100 ms", () => {
  expect(liveDelay({ type: "queue" })).toBe(500);
  expect(liveDelay({ type: "queue" }, { queue: false })).toBeNull();
  expect(liveDelay({ type: "changed" }, { queue: false })).toBe(100);
  expect(liveDelay({ type: "state" })).toBe(100);
});

describe("storyPatch and previewArgs", () => {
  const f = { name: "A", url: "", desc: "", thumb: undefined, pair: null, rate: null };
  test("no background field is sent any more", () => {
    const p = storyPatch(f);
    expect(Object.keys(p).filter((k) => k.startsWith("background"))).toEqual([]);
  });
  test("the voice pair goes whole; no pair means both null", () => {
    expect(storyPatch(f)).toMatchObject({ provider: null, voice: null, rate: null });
    expect(storyPatch({ ...f, pair: { provider: "edge", voice: "v" }, rate: 1.2 })).toMatchObject({ provider: "edge", voice: "v", rate: 1.2 });
  });
  test("previewArgs: the voice triple only when different", () => {
    const saved = { provider: "edge", voice: "v", rate: 1 };
    expect(previewArgs(saved, saved)).toEqual({});
    expect(previewArgs({ ...saved, voice: "w" }, saved)).toEqual({ provider: "edge", voice: "w", rate: 1 });
    expect(previewArgs({ ...saved, rate: null }, saved)).toEqual({ provider: "edge", voice: "v", rate: null });
  });
});

describe("rangeToggle", () => {
  test("rangeToggle selects the run from anchor to clicked when clicked becomes selected", () => {
    expect(rangeToggle(new Set([2]), [1, 2, 3, 4, 5], 2, 5)).toEqual(new Set([2, 3, 4, 5]));
  });
  test("rangeToggle clears the run when clicked becomes unselected", () => {
    expect(rangeToggle(new Set([1, 2, 3, 4]), [1, 2, 3, 4], 1, 4)).toEqual(new Set());
  });
  test("rangeToggle works upward", () => {
    expect(rangeToggle(new Set([4]), [1, 2, 3, 4, 5], 4, 2)).toEqual(new Set([2, 3, 4]));
    expect(rangeToggle(new Set([1, 2, 3, 4, 5]), [1, 2, 3, 4, 5], 4, 2)).toEqual(new Set([1, 5]));
  });
  test("rangeToggle follows the order shown, not the ids", () => {
    expect(rangeToggle(new Set([30]), [10, 30, 20, 40], 30, 40)).toEqual(new Set([30, 20, 40]));
  });
  test("rangeToggle: a vanished anchor acts like a plain click", () => {
    expect(rangeToggle(new Set([1]), [1, 2, 3], 9, 3)).toEqual(new Set([1, 3]));
    expect(rangeToggle(new Set([1, 3]), [1, 2, 3], 9, 3)).toEqual(new Set([1]));
    expect(rangeToggle(new Set([1]), [1, 2, 3], null, 3)).toEqual(new Set([1, 3]));
  });
  test("rangeToggle does not change its input", () => {
    const sel = new Set([2]);
    rangeToggle(sel, [1, 2, 3], 2, 3);
    expect(sel).toEqual(new Set([2]));
  });
});

describe("rangeJobPreview", () => {
  const five = [1, 2, 3, 4, 5].map((position) => ({ position, state: position === 3 ? "co-audio" : "chua-co-audio" }));
  test("counts chapters to make and chapters already done", () => {
    expect(rangeJobPreview(five, "2", "5")).toEqual({ ok: true, todo: 3, done: 1 });
    expect(rangeJobPreview(five, "3", "3")).toEqual({ ok: true, todo: 0, done: 1 });
    expect(rangeJobPreview(five, "1", "5")).toEqual({ ok: true, todo: 4, done: 1 });
  });
  test("chapters with no text yet are not counted as to make", () => {
    const withFetch = five.map((c) => ({ ...c, fetch: c.position >= 4 ? ("chua-tai" as const) : null }));
    expect(rangeJobPreview(withFetch, "1", "5")).toEqual({ ok: true, todo: 2, done: 1 });
  });
  test("an empty, reversed, out of range or non-integer range is not ok", () => {
    for (const [from, to] of [["", "5"], ["0", "2"], ["3", "2"], ["1", "6"], ["1.5", "2"], ["1", ""], ["-1", "2"], ["1e0", "2"]]) {
      expect(rangeJobPreview(five, from, to), `${from}-${to}`).toEqual({ ok: false });
    }
    expect(rangeJobPreview([], "1", "1")).toEqual({ ok: false });
  });
});

describe("jobCreatedMessage", () => {
  test("says what was left out", () => {
    expect(jobCreatedMessage({ jobId: 7, chapters: [1, 2, 3], alreadyDone: 0, noText: 0 })).toBe("Đã tạo job #7 với 3 chương.");
    expect(jobCreatedMessage({ jobId: 2, chapters: [1, 2, 3], alreadyDone: 1, noText: 0 }, { from: 1, to: 4 })).toBe("Đã tạo job #2 với 3 chương (chương 1–4). Bỏ qua 1 chương đã có audio.");
    expect(jobCreatedMessage({ chapters: [1], alreadyDone: 2, noText: 0 })).toBe("Đã tạo job với 1 chương. Bỏ qua 2 chương đã có audio.");
    expect(jobCreatedMessage({ jobId: 1, chapters: [1, 2], alreadyDone: 1, noText: 4 })).toBe(
      "Đã tạo job #1 với 2 chương. Bỏ qua 1 chương đã có audio. Bỏ qua 4 chương chưa có nội dung.",
    );
  });
});

test("discoverQuery trims and empty means suggestions", () => {
  expect(discoverQuery("  tiên hiệp  ")).toBe("tiên hiệp");
  expect(discoverQuery("   ")).toBeNull();
  expect(discoverQuery("")).toBeNull();
});

test("storyDetailLine shows khoảng for an approximate count and formats 3635 as 3.635", () => {
  const info = { url: "u", name: "n", author: "Quý Việt Nhân", genres: ["Tiên Hiệp"], chapters: 3635, chaptersApprox: false };
  expect(storyDetailLine(info)).toBe("Quý Việt Nhân · Tiên Hiệp · 3.635 chương");
  expect(storyDetailLine({ ...info, chaptersApprox: true })).toBe("Quý Việt Nhân · Tiên Hiệp · khoảng 3.635 chương");
  expect(storyDetailLine({ ...info, author: undefined, genres: [] })).toBe("3.635 chương");
});

test("searchState keeps a failed source apart from the others", () => {
  const card = { url: "u", name: "n" };
  const s = searchState({
    a: { status: "ok", items: [card] },
    b: { status: "error", error: "Nguồn hỏng" },
    c: { status: "loading" },
    d: { status: "ok", items: [] },
  });
  expect(s.blocks.map((b) => [b.id, b.kind])).toEqual([["a", "items"], ["b", "error"], ["c", "loading"], ["d", "empty"]]);
  expect(s.blocks[1]!.message).toBe("Nguồn hỏng");
  expect(s.loading).toBe(true);
  expect(s.found).toBe(1);
  expect(s.nothing).toBe(false);
  expect(searchState({ a: { status: "ok", items: [] } }).nothing).toBe(true);
});

describe("fetch state of chapters from a source (phase 6a)", () => {
  test("fetchBadge: the chapter being downloaded shows Đang tải; inferred locks still show Bị khoá", () => {
    expect(fetchBadge({ id: 7, fetch: null, fetchInferred: false }, null)).toBeNull();
    expect(fetchBadge({ id: 7, fetch: "chua-tai", fetchInferred: false }, null)).toMatchObject({ label: "Chưa tải" });
    expect(fetchBadge({ id: 7, fetch: "chua-tai", fetchInferred: false }, 7)).toMatchObject({ label: "Đang tải", tone: "run" });
    expect(fetchBadge({ id: 7, fetch: "chua-tai", fetchInferred: false }, 8)).toMatchObject({ label: "Chưa tải" });
    expect(fetchBadge({ id: 7, fetch: "bi-khoa", fetchInferred: true }, 7)).toMatchObject({ label: "Bị khoá" });
    expect(fetchBadge({ id: 7, fetch: "loi-tai", fetchInferred: false }, null)).toMatchObject({ label: "Lỗi tải", tone: "err" });
  });
  test("sourceHeader formats counts with dots", () => {
    expect(sourceHeader({ sourceName: "webnovel.vn", fetchCounts: { total: 3635, fetched: 20, locked: 3615, failed: 0, pending: 0 } })).toBe(
      "webnovel.vn · 3.635 chương (đã tải 20, 3.615 bị khoá, 0 lỗi)",
    );
  });
  test("canSelectForAudio is false for chapters without text", () => {
    expect(canSelectForAudio({ fetch: null })).toBe(true);
    expect(canSelectForAudio({ fetch: "chua-tai" })).toBe(false);
    expect(canSelectForAudio({ fetch: "bi-khoa" })).toBe(false);
  });
  test("editLockedWhileToc only for sourced stories with toc not done", () => {
    expect(editLockedWhileToc({ source: "webnovel", tocDone: false })).toBe(true);
    expect(editLockedWhileToc({ source: "webnovel", tocDone: true })).toBe(false);
    expect(editLockedWhileToc({ source: null, tocDone: false })).toBe(false);
  });
});

test("visibleWindow draws only the rows in view plus overscan, and stays inside the list", () => {
  expect(visibleWindow(3635, 44, 0, 440, 5)).toEqual({ start: 0, end: 15 });
  expect(visibleWindow(3635, 44, 44 * 1000, 440, 5)).toEqual({ start: 995, end: 1015 });
  expect(visibleWindow(3635, 44, 44 * 3630, 880, 5)).toEqual({ start: 3625, end: 3635 });
  expect(visibleWindow(3635, 44, -500, 440, 5)).toEqual({ start: 0, end: 4 });
  expect(visibleWindow(3635, 44, 1e9, 440, 5)).toEqual({ start: 3635, end: 3635 });
  expect(visibleWindow(0, 44, 0, 440)).toEqual({ start: 0, end: 0 });
});

test("shift+click range skips chapters without text", () => {
  const chapters = [{ id: 1, fetch: null }, { id: 2, fetch: "bi-khoa" }, { id: 3, fetch: null }, { id: 4, fetch: "chua-tai" }, { id: 5, fetch: null }];
  const order = selectableOrder(chapters);
  expect(order).toEqual([1, 3, 5]);
  expect([...rangeToggle(new Set(), order, 1, 5)].sort()).toEqual([1, 3, 5]);
});

test("pageButtons keeps the first, the last and two on each side of the current page", () => {
  expect(pageButtons(4, 73)).toEqual([1, 2, 3, 4, 5, 6, "…", 73]);
  expect(pageButtons(1, 1)).toEqual([1]);
  expect(pageButtons(37, 73)).toEqual([1, "…", 35, 36, 37, 38, 39, "…", 73]);
  expect(pageButtons(2, 3)).toEqual([1, 2, 3]);
});

test("jumpTarget takes a whole chapter number of the story and finds its page", () => {
  expect(jumpTarget("350", 3635, 50)).toEqual({ position: 350, page: 7 });
  expect(jumpTarget(" 51 ", 3635, 50)).toEqual({ position: 51, page: 2 });
  for (const bad of ["0", "abc", "", "4000", "1.5", "-2"]) expect(jumpTarget(bad, 3635, 50), bad).toBeNull();
});

describe("statusOf", () => {
  const base = { id: 1, state: "chua-co-audio", reasons: [] as string[], fetch: null, durationS: null, job: null };
  const of = (o: object, downloading: number | null = null) => statusOf({ ...base, ...o } as never, downloading);
  test("a chapter with text, no audio and no job says nothing", () => expect(of({})).toBeNull());
  test("audio states", () => {
    expect(of({ state: "co-audio", durationS: 754.6 })).toEqual({ tone: "ok", text: "Có audio · 12:35" });
    expect(of({ state: "co-audio" })).toEqual({ tone: "ok", text: "Có audio" });
    expect(of({ state: "lech", reasons: ["noi-dung"] })).toEqual({ tone: "warn", text: "Lệch nội dung", action: "redo" });
    expect(of({ state: "lech", reasons: ["noi-dung", "giong-toc-do"] })).toEqual({ tone: "warn", text: "Lệch nội dung, giọng/tốc độ", action: "redo" });
    expect(of({ state: "mat-file" })).toEqual({ tone: "warn", text: "Mất file audio", action: "redo" });
  });
  test("job states win over audio states", () => {
    const job = (status: string) => ({ jobId: 4, status, done: 2, total: 9, error: null });
    expect(of({ state: "lech", job: job("cho") })).toEqual({ tone: "run", text: "Chờ ở job #4", action: "open-job" });
    expect(of({ job: job("dang-lam") })).toEqual({ tone: "run", text: "Đang tạo · đoạn 2/9", action: "open-job" });
    expect(of({ state: "co-audio", job: job("loi") })).toEqual({ tone: "err", text: "Lỗi TTS", action: "retry-tts" });
  });
  test("chapters with no text yet", () => {
    expect(of({ fetch: "bi-khoa" })).toEqual({ tone: "lock", text: "Bị khoá" });
    expect(of({ fetch: "loi-tai" })).toEqual({ tone: "err", text: "Lỗi tải", action: "retry-fetch" });
    expect(of({ fetch: "chua-tai" }, 1)).toEqual({ tone: "run", text: "Đang tải" });
    expect(of({ fetch: "chua-tai" }, 2)).toEqual({ tone: "none", text: "Chưa tải" });
  });
});

test("storiesLabel names one story, or the first and how many more", () => {
  expect(storiesLabel([])).toBe("(truyện đã xoá)");
  expect(storiesLabel([{ name: "Kiếm Lai" }])).toBe("Kiếm Lai");
  expect(storiesLabel([{ name: "Kiếm Lai" }, { name: "B" }, { name: "C" }])).toBe("Kiếm Lai và 2 truyện khác");
});

test("selectionPages counts the pages the ticked chapters are on, 0 when one was never shown", () => {
  const positions = new Map([[10, 1], [11, 50], [12, 51], [13, 120]]);
  expect(selectionPages(new Set([10, 11]), positions, 50)).toBe(1);
  expect(selectionPages(new Set([10, 12, 13]), positions, 50)).toBe(3);
  expect(selectionPages(new Set([10, 12, 13]), positions, 200)).toBe(1);
  expect(selectionPages(new Set([10, 99]), positions, 50)).toBe(0);
});
