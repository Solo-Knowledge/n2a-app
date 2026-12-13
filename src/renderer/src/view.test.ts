import { describe, expect, test } from "vitest";
import {
  audioBadge,
  backgroundPreview,
  backgroundShown,
  liveDelay,
  previewArgs,
  storyPatch,
  bgFromThumbSend,
  bgHint,
  lagReasons,
  thumbWillChange,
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
  videoBadge,
  voiceLabel,
} from "./view";

test("videoBadge", () => {
  expect(videoBadge({ state: "co-audio", reasons: [], notes: [] })).toEqual({ tone: "ok", text: "Có video" });
  expect(videoBadge({ state: "lech", reasons: ["noi-dung", "giong-toc-do"], notes: [] })).toEqual({ tone: "warn", text: "Lệch: nội dung, giọng/tốc độ" });
  expect(videoBadge({ state: "mat-file", reasons: [], notes: ["x"] })).toEqual({ tone: "warn", text: "Mất file video (x)" });
  expect(videoBadge({ state: "chua-co-audio", reasons: [], notes: [] })).toEqual({ tone: "none", text: "Chưa có video" });
});
test("audioBadge", () => {
  const H = 3_600_000;
  const now = 1_000_000_000;
  expect(audioBadge({ audio: "san-sang", audioExpiresAt: now + 30.5 * H }, now)).toEqual({ tone: "ok", text: "Có âm thanh · còn ~31 giờ" });
  expect(audioBadge({ audio: "san-sang", audioExpiresAt: now + 31 * H }, now)).toEqual({ tone: "ok", text: "Có âm thanh · còn ~31 giờ" });
  expect(audioBadge({ audio: "san-sang", audioExpiresAt: now + 0.5 * H }, now)).toEqual({ tone: "ok", text: "Có âm thanh · sắp hết hạn" });
  expect(audioBadge({ audio: "san-sang", audioExpiresAt: now - H }, now)).toEqual({ tone: "ok", text: "Có âm thanh · sắp hết hạn" });
  expect(audioBadge({ audio: "san-sang", audioExpiresAt: null }, now)).toEqual({ tone: "ok", text: "Có âm thanh" });
  expect(audioBadge({ audio: "mot-phan", audioExpiresAt: now + H }, now)).toEqual({ tone: "warn", text: "Âm thanh chưa đủ" });
  expect(audioBadge({ audio: "can-tao", audioExpiresAt: null }, now)).toEqual({ tone: "none", text: "Cần tạo TTS mới" });
  expect(audioBadge({ audio: "dang-xu-ly", audioExpiresAt: null }, now)).toEqual({ tone: "run", text: "Đang xử lý" });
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

test("backgroundPreview: the picked file wins, then the thumbnail when it is followed, then the saved background", () => {
  expect(backgroundPreview({ picked: "P", fromThumb: true, thumb: "T", saved: "S" })).toBe("P");
  expect(backgroundPreview({ picked: null, fromThumb: true, thumb: "T", saved: "S" })).toBe("T");
  expect(backgroundPreview({ picked: null, fromThumb: false, thumb: "T", saved: "S" })).toBe("S");
  expect(backgroundPreview({ picked: null, fromThumb: true, thumb: null, saved: "S" })).toBe("S");
  expect(backgroundPreview({ picked: null, fromThumb: false, thumb: null, saved: null })).toBeNull();
});

test("bgFromThumbSend: true when newly checked or the thumbnail changes under a checked box, false when unticked on a saved follower", () => {
  expect(bgFromThumbSend({ saved: true, checked: true, thumbChanged: false })).toBeUndefined();
  expect(bgFromThumbSend({ saved: false, checked: true, thumbChanged: false })).toBe(true);
  expect(bgFromThumbSend({ saved: true, checked: true, thumbChanged: true })).toBe(true);
  expect(bgFromThumbSend({ saved: true, checked: false, thumbChanged: false })).toBe(false);
  expect(bgFromThumbSend({ saved: true, checked: false, thumbChanged: true })).toBe(false);
  expect(bgFromThumbSend({ saved: false, checked: false, thumbChanged: true })).toBeUndefined();
  expect(bgFromThumbSend({ saved: false, checked: false, thumbChanged: false })).toBeUndefined();
});

test("thumbWillChange: a picked file, or a rename of a story whose thumbnail is generated", () => {
  expect(thumbWillChange({ picked: false, generated: true, oldName: "Đấu Phá", newName: "  Đấu Phá  " })).toBe(false);
  expect(thumbWillChange({ picked: false, generated: true, oldName: "Đấu Phá", newName: "Đấu Phá 2" })).toBe(true);
  expect(thumbWillChange({ picked: false, generated: false, oldName: "Đấu Phá", newName: "Đấu Phá 2" })).toBe(false);
  expect(thumbWillChange({ picked: true, generated: false, oldName: "A", newName: "A" })).toBe(true);
  expect(thumbWillChange({ picked: false, generated: true, oldName: "\u00e9", newName: "e\u0301" })).toBe(false);
});

test("bgHint: only when ticked, the thumbnail will change and videos exist", () => {
  expect(bgHint({ checked: true, thumbChanged: true, videos: 3 })).toContain("3 chương");
  expect(bgHint({ checked: true, thumbChanged: true, videos: 0 })).toBeNull();
  expect(bgHint({ checked: false, thumbChanged: true, videos: 3 })).toBeNull();
  expect(bgHint({ checked: true, thumbChanged: false, videos: 3 })).toBeNull();
});

test("lagReasons names why chapters go out of date", () => {
  expect(lagReasons({ voice: true, background: true })).toBe("vì đổi giọng hoặc tốc độ và đổi nền");
  expect(lagReasons({ voice: true, background: false })).toBe("vì đổi giọng hoặc tốc độ");
  expect(lagReasons({ voice: false, background: true })).toBe("vì đổi nền");
  expect(lagReasons({ voice: false, background: false })).toBe("");
});

test("isImagePath: only jpg, jpeg, png, gif by the last extension of the file name", () => {
  for (const ok of ["a.PNG", "C:\\x\\ảnh bìa.JPEG", "/t/a.gif", "/t/a.jpg"]) expect(isImagePath(ok)).toBe(true);
  for (const bad of ["a.txt", "a.docx", "a.png.txt", "png", "", "/t.png/a", "C:\\x.png\\a"]) expect(isImagePath(bad)).toBe(false);
});

const form0: StoryFormState = { name: "A", description: "d", sourceUrl: "", pick: "", customVoice: "", rate: "", thumb: undefined, bg: undefined, bgFromThumb: false, aiThumb: false };

test("storyFormDirty: false until something differs from how the form opened", () => {
  expect(storyFormDirty(form0, { ...form0 })).toBe(false);
  expect(storyFormDirty(form0, { ...form0, rate: "  " })).toBe(false);
  for (const change of [{ name: "B" }, { description: "x" }, { sourceUrl: "u" }, { pick: "edge/v" }, { rate: "1.2" }, { thumb: "/a.png" }, { bg: "/b.png" }, { bgFromThumb: true }, { aiThumb: true }])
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

describe("backgroundShown", () => {
  const base = { story: true, bg: undefined as string | undefined, thumb: undefined as string | undefined, bgFromThumb: false, pickedBg: null as string | null, thumbShown: null as string | null, savedBg: "SAVED" as string | null };
  test("main rows", () => {
    // new story, nothing picked, thumbnail ready: follows the thumbnail
    expect(backgroundShown({ ...base, story: false, thumb: "t.png", thumbShown: "THUMB", savedBg: null })).toBe("THUMB");
    // edit, ticked, thumbnail still loading: nothing, not the saved background
    expect(backgroundShown({ ...base, bgFromThumb: true, thumb: "t.png", thumbShown: null })).toBeNull();
    // a picked background wins whatever the box says
    expect(backgroundShown({ ...base, bg: "b.png", pickedBg: "PICKED", bgFromThumb: true, thumb: "t.png", thumbShown: "THUMB" })).toBe("PICKED");
    // edit, not ticked, nothing picked: the saved background
    expect(backgroundShown(base)).toBe("SAVED");
    // ticked, no new thumbnail: the saved thumbnail
    expect(backgroundShown({ ...base, bgFromThumb: true, thumbShown: "SAVEDTHUMB" })).toBe("SAVEDTHUMB");
  });
  test("a picked background that cannot be read shows nothing, never the saved one", () => {
    expect(backgroundShown({ ...base, bg: "bad.png", pickedBg: null })).toBeNull();
  });
  test("never the saved background while a file is picked (full table)", () => {
    for (const story of [true, false])
      for (const bgFromThumb of [true, false])
        for (const thumb of [undefined, "t.png"])
          for (const thumbShown of [null, "THUMB"])
            expect(backgroundShown({ story, bg: "b.png", pickedBg: "PICKED", thumb, bgFromThumb, thumbShown, savedBg: "SAVED" })).not.toBe("SAVED");
  });
});

describe("storyPatch and previewArgs", () => {
  const f = { name: "A", url: "", desc: "", thumb: undefined, bg: undefined, bgFromThumb: false, savedBgFromThumb: false, thumbChanged: false, pair: null, rate: null };
  test("backgroundFromThumbnail is sent only when it changes", () => {
    expect(storyPatch({ ...f, bgFromThumb: true, savedBgFromThumb: true }).backgroundFromThumbnail).toBeUndefined();
    expect(storyPatch({ ...f, bgFromThumb: true, savedBgFromThumb: true, thumbChanged: true }).backgroundFromThumbnail).toBe(true);
    expect(storyPatch({ ...f, bgFromThumb: true }).backgroundFromThumbnail).toBe(true);
    expect(storyPatch({ ...f, savedBgFromThumb: true }).backgroundFromThumbnail).toBe(false);
  });
  test("the voice pair goes whole; no pair means both null", () => {
    expect(storyPatch(f)).toMatchObject({ provider: null, voice: null, rate: null });
    expect(storyPatch({ ...f, pair: { provider: "edge", voice: "v" }, rate: 1.2 })).toMatchObject({ provider: "edge", voice: "v", rate: 1.2 });
  });
  test("previewArgs: voice only when different, background when picked or following", () => {
    const saved = { provider: "edge", voice: "v", rate: 1 };
    const same = { ...saved, backgroundFromThumbnail: undefined };
    expect(previewArgs(same, saved, undefined)).toEqual({ background: false });
    expect(previewArgs({ ...same, voice: "w" }, saved, undefined)).toEqual({ provider: "edge", voice: "w", rate: 1, background: false });
    expect(previewArgs(same, saved, "b.png")).toEqual({ background: true });
    expect(previewArgs({ ...same, backgroundFromThumbnail: true }, saved, undefined)).toEqual({ background: true });
    expect(previewArgs({ ...same, backgroundFromThumbnail: false }, saved, undefined)).toEqual({ background: false });
  });
});
