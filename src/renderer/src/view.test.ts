import { describe, expect, test } from "vitest";
import type { BlockView, DownloadStatus, UpdateState, UpdateStatus } from "../../shared/ipc";
import type { StopKind } from "../../core/library/source-stop";
import { SWITCH_IDS } from "../../core/library/text-rules";
import { switchOptions, impactQuestion, SWITCH_LABELS, fixRequest, menuMode, parseSeconds, placesLabel, secondsText, sendQuestion, proposalPlaces, providerIssueNote, mergeDrafts, addedNote, parallelInput } from "./view";
import type { Proposal } from "../../core/library/index";
import { updateBanner, updateNote, assetHint,
  skippedText,
  chapterRuns,
  videoButtonLabel,
  videoProgressLabel,
  approxDuration,
  voiceCacheBadge,
  editLockedWhileToc,
  discoverQuery,
  storyDetailLine,
  searchState,
  assetStateLabel,
  formatDuration,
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
  jobCounts,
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
  voiceLabel,
  rangeToggle,
  jobCreatedMessage,
  pageButtons,
  jumpTarget,
  statusOf,
  chapterLength,
  chapterHeading,
  drawerStatusText,
  checkLine,
  syncAsk,
  sourceWorkText,
  syncLine,
  storiesLabel,
  selectionPages,
  fetchLine,
  fetchProgress,
  stopText,
  blockedNotice,
  switchedText,
  limitInput,
  type SourceStopView,
  proxyRowText,
  proxyCountText,
  proxyBadText,
  nextFaultEnd,
  canPickProxy,
  sourceProxyText,
  type ProxyRowView,
  downloadQueuedMessage,
  waitNote,
  stoppedBadge,
  type FetchLineStory,
} from "./view";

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
test("cardFacts", () => {
  expect(cardFacts({ slug: "a", chapters: 58, withAudio: 42, outdated: 1 }, "a")).toEqual({ ratio: 42 / 58, full: false, running: true });
  expect(cardFacts({ slug: "b", chapters: 30, withAudio: 30, outdated: 0 }, null)).toEqual({ ratio: 1, full: true, running: false });
  expect(cardFacts({ slug: "c", chapters: 0, withAudio: 0, outdated: 0 }, "a")).toEqual({ ratio: 0, full: false, running: false });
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
  expect(aiUse("text")).toEqual({ slot: "summaryText", label: "Dùng cho văn bản" });
  expect(aiUse("tts")).toBeNull();
});

test("aiGroupNote: only when two or more providers of the group and none is used", () => {
  const p = (usedFor: string | null) => ({ kind: "image", usedFor });
  expect(aiGroupNote([], "image")).toBeNull();
  expect(aiGroupNote([p("coverImage")], "image")).toBeNull();
  expect(aiGroupNote([p(null), p(null)], "image")).toBe("Chưa chọn provider dùng cho ảnh bìa: tạo ảnh bìa sẽ báo lỗi cho tới khi chọn.");
  expect(aiGroupNote([p(null), p("coverImage")], "image")).toBeNull();
  expect(aiGroupNote([{ kind: "text", usedFor: null }, { kind: "text", usedFor: null }], "text")).toBe("Chưa chọn provider dùng cho văn bản: tóm tắt truyện và AI đề xuất quy tắc sẽ báo lỗi cho tới khi chọn.");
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
  expect(liveDelay({ type: "sources-changed" }, { queue: false, every: 500 })).toBe(500);
  expect(liveDelay({ type: "queue" }, { queue: false, every: 500 })).toBeNull();
  expect(liveDelay({ type: "update" }, { every: 500 })).toBeNull();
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
  test("editLockedWhileToc only for sourced stories with toc not done", () => {
    expect(editLockedWhileToc({ source: "webnovel", tocDone: false })).toBe(true);
    expect(editLockedWhileToc({ source: "webnovel", tocDone: true })).toBe(false);
    expect(editLockedWhileToc({ source: null, tocDone: false })).toBe(false);
  });
});


test("shift+click range skips chapters without text", () => {
  const chapters = [{ id: 1, fetch: null }, { id: 2, fetch: "bi-khoa" }, { id: 3, fetch: null }, { id: 4, fetch: "chua-tai" }, { id: 5, fetch: null }];
  const order = chapters.filter((c) => c.fetch === null).map((c) => c.id);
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
  test("a chapter with text, no audio and no job says so", () => expect(of({})).toEqual({ tone: "none", text: "Chưa có audio" }));
  test("audio states", () => {
    expect(of({ state: "co-audio", durationS: 754.6 })).toEqual({ tone: "ok", text: "Có audio" });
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
    expect(of({ fetch: "bi-khoa" })).toMatchObject({ tone: "lock", text: "Bị khoá" });
    expect(of({ fetch: "loi-tai" })).toEqual({ tone: "err", text: "Lỗi tải", action: "retry-fetch" });
    expect(of({ fetch: "chua-tai" }, 1)).toEqual({ tone: "run", text: "Đang tải" });
    expect(of({ fetch: "chua-tai" }, 2)).toEqual({ tone: "none", text: "Chưa tải" });
  });
  test("a locked chapter can be tried again", () => expect(of({ fetch: "bi-khoa" })).toEqual({ tone: "lock", text: "Bị khoá", action: "retry-locked" }));
  test("conflict and gone (phase 6b)", () => {
    expect(of({ conflict: true })).toEqual({ tone: "warn", text: "Khác nguồn", action: "open-drawer" });
    expect(of({ conflict: true, state: "co-audio" })).toEqual({ tone: "warn", text: "Khác nguồn", action: "open-drawer" });
    expect(of({ gone: true })).toEqual({ tone: "warn", text: "Không còn ở nguồn" });
    expect(of({ gone: true, state: "co-audio", durationS: 754.6 })).toEqual({ tone: "ok", text: "Có audio · Không còn ở nguồn" });
    expect(of({ gone: true, state: "lech", reasons: ["noi-dung"] })).toEqual({ tone: "warn", text: "Lệch nội dung", action: "redo" });
    expect(of({ gone: true, fetch: "bi-khoa" })).toMatchObject({ text: "Bị khoá" });
  });
});

test("chapterHeading: thêm số chương chỉ khi tên chưa có", () => {
  expect(chapterHeading(2, "Chương 2: Quán trọ")).toBe("Chương 2: Quán trọ");
  expect(chapterHeading(7, "CHƯƠNG 05 - Lên núi")).toBe("CHƯƠNG 05 - Lên núi");
  expect(chapterHeading(3, "Lên núi")).toBe("Chương 3: Lên núi");
  expect(chapterHeading(4, "Chương cuối")).toBe("Chương 4: Chương cuối");
});

describe("chapterLength", () => {
  test("only for a chapter with audio and a known length", () => {
    expect(chapterLength({ state: "co-audio", durationS: 754.6 })).toBe("12:35");
    expect(chapterLength({ state: "lech", durationS: 754.6 })).toBe("12:35");
    expect(chapterLength({ state: "chua-co-audio", durationS: 754.6 })).toBeNull();
    expect(chapterLength({ state: "mat-file", durationS: 10 })).toBeNull();
    expect(chapterLength({ state: "co-audio", durationS: null })).toBeNull();
  });
  test("the drawer keeps `Có audio · 12:35`", () => {
    const c = { state: "co-audio", durationS: 754.6 } as const;
    expect(drawerStatusText(c, { tone: "ok", text: "Có audio" })).toBe("Có audio · 12:35");
    expect(drawerStatusText({ state: "lech", durationS: 5 }, { tone: "warn", text: "Lệch nội dung" })).toBe("Lệch nội dung");
  });
});

describe("checkLine", () => {
  const clock = () => "07:10";
  const info = (o: object = {}) => ({ checkedAt: 1, checkError: null, newChapters: 0, ...o });
  const sum = { added: 0, addedLocked: 0, unlocked: 0, retitled: 0, gone: 0, back: 0, reordered: false, queued: 0, skippedAudio: 0 };
  test("never checked says nothing", () => expect(checkLine(info({ checkedAt: null }), null, clock)).toBeNull());
  test("this session's summary", () => {
    expect(checkLine(info(), { ...sum, added: 3, addedLocked: 3, unlocked: 1, retitled: 1 }, clock)).toBe("Đã kiểm 07:10: +3 chương mới (3 bị khoá), 1 chương hết khoá, 1 đổi tiêu đề");
    expect(checkLine(info(), sum, clock)).toBe("Đã kiểm 07:10: không có gì mới");
    expect(checkLine(info(), { ...sum, added: 2 }, clock)).toBe("Đã kiểm 07:10: +2 chương mới");
  });
  test("gone, back and reordered", () => {
    expect(checkLine(info(), { ...sum, gone: 2, back: 1, reordered: true }, clock)).toBe("Đã kiểm 07:10: 2 chương không còn ở nguồn, 1 chương có lại ở nguồn, nguồn đổi thứ tự chương");
  });
  test("an error with no time", () => expect(checkLine(info({ checkedAt: null, checkError: "Mất mạng" }), null, clock)).toBe("Lần kiểm không xong: Mất mạng"));
  test("an error", () => expect(checkLine(info({ checkError: "Mất mạng" }), sum, clock)).toBe("Lần kiểm 07:10 không xong: Mất mạng"));
  test("without a summary", () => {
    expect(checkLine(info(), null, clock)).toBe("Đã kiểm 07:10");
    expect(checkLine(info({ newChapters: 4 }), null, clock)).toBe("Đã kiểm 07:10 · +4 mới");
  });
});

describe("syncLine", () => {
  test("every part", () => expect(syncLine({ total: 20, updated: 2, outdatedAudio: 2, conflicts: 1, same: 17, locked: 0, failed: 0 })).toBe("Đồng bộ 20 chương: 2 cập nhật (2 audio lệch), 1 khác nguồn, 17 giống hệt"));
  test("zero parts are left out", () => {
    expect(syncLine({ total: 5, updated: 0, outdatedAudio: 0, conflicts: 0, same: 5, locked: 0, failed: 0 })).toBe("Đồng bộ 5 chương: 5 giống hệt");
    expect(syncLine({ total: 4, updated: 1, outdatedAudio: 0, conflicts: 0, same: 1, locked: 2, failed: 1 })).toBe(
      "Đồng bộ 4 chương: 1 cập nhật, 1 giống hệt, 2 nay bị khoá ở nguồn, giữ bản đã có, 1 lỗi",
    );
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

describe("skippedText", () => {
  test("says how many chapters were skipped and which jobs hold them, without listing database ids", () => {
    expect(skippedText([])).toBe("");
    const many = Array.from({ length: 300 }, (_, i) => ({ chapterId: 18000 + i, jobId: i < 200 ? 3 : 5 }));
    expect(skippedText(many)).toBe("Bỏ qua 300 chương đã nằm trong job khác (job #3, #5).");
  });
});

test("syncAsk and sourceWorkText", () => {
  expect(syncAsk({ chapters: 20, seconds: 20 })).toBe("Đồng bộ 20 chương, khoảng 1 phút?");
  expect(syncAsk({ chapters: 3638, seconds: 3638 })).toBe("Đồng bộ 3.638 chương, khoảng 61 phút?");
  expect(sourceWorkText({ phase: "check", page: 37, pages: 182 })).toBe("Kiểm mục lục 37/182");
  expect(sourceWorkText({ phase: "sync", done: 12, total: 20 })).toBe("Đồng bộ 12/20");
  expect(sourceWorkText({ phase: "text" })).toBeNull();
});

test("assetStateLabel", () => {
  expect(assetStateLabel({ state: "cho", progress: null, error: null })).toBe("Đang chờ");
  expect(assetStateLabel({ state: "dang-xu-ly", progress: 0.42, error: null })).toBe("Đang chuẩn hoá 42%");
  expect(assetStateLabel({ state: "san-sang", progress: null, error: null })).toBe("Sẵn sàng");
  expect(assetStateLabel({ state: "loi", progress: null, error: "hỏng" })).toBe("Lỗi: hỏng");
});

test("formatDuration", () => {
  expect(formatDuration(185)).toBe("3:05");
  expect(formatDuration(15120)).toBe("4:12:00");
});

test("chapterRuns gathers consecutive positions into ranges", () => {
  expect(chapterRuns([7, 12, 18, 19, 20])).toBe("7, 12, 18–20");
  expect(chapterRuns([3, 1, 2])).toBe("1–3");
  expect(chapterRuns([5])).toBe("5");
  expect(chapterRuns([])).toBe("");
});

test("videoButtonLabel and videoProgressLabel", () => {
  expect(videoButtonLabel(0)).toBe("Tạo video");
  expect(videoButtonLabel(3)).toBe("Tạo video (bỏ qua 3 chương)");
  expect(videoProgressLabel(4325000, 15120000)).toBe("1:12:05 / 4:12:00");
  expect(videoProgressLabel(0, 65000)).toBe("0:00 / 1:05");
});

test("approxDuration", () => {
  expect(approxDuration(15120)).toBe("≈ 4 giờ 12 phút");
  expect(approxDuration(7200)).toBe("≈ 2 giờ");
  expect(approxDuration(185)).toBe("≈ 3 phút");
  expect(approxDuration(20)).toBe("≈ 1 phút");
});

describe("assetHint", () => {
  const a = [{ id: 1, state: "san-sang" }, { id: 2, state: "dang-xu-ly" }, { id: 3, state: "loi" }];
  test("says what blocks the video, deleted first, then failed, then waiting", () => {
    expect(assetHint([1], a)).toBeNull();
    expect(assetHint([1, 2], a)).toBe("Đang chờ tài nguyên chuẩn hoá xong.");
    expect(assetHint([2, 3], a)).toBe("Có tài nguyên bị lỗi. Bỏ nó khỏi danh sách hoặc thử lại trong tab Tài nguyên.");
    expect(assetHint([2, 9], a)).toBe("Có tài nguyên đã bị xoá khỏi kho. Bỏ nó khỏi danh sách.");
  });
});

const st = (state: UpdateState): UpdateStatus => ({ current: "0.1.0", state });
const v = "0.2.0";
test("updateBanner", () => {
  const a = { kind: "available", version: v, canInstall: true, dismissed: false } as const;
  expect(updateBanner(st(a))).toEqual({ text: "Có bản mới 0.2.0 (đang dùng 0.1.0)", actions: ["notes", "dismiss", "download"] });
  expect(updateBanner(st({ ...a, canInstall: false }))?.actions).toEqual(["dismiss", "page"]);
  expect(updateBanner(st({ ...a, dismissed: true }))).toBeNull();
  expect(updateBanner(st({ kind: "downloading", version: v, percent: 45 }))).toEqual({ text: "Đang tải bản 0.2.0… 45%", actions: ["cancel"] });
  expect(updateBanner(st({ kind: "ready", version: v }))).toEqual({ text: "Đã tải xong bản 0.2.0", actions: ["install"] });
  expect(updateBanner(st({ kind: "installing", version: v }))).toEqual({ text: "Đang cài bản 0.2.0, n2a sẽ tự mở lại…", actions: [] });
  expect(updateBanner(st({ kind: "failed", version: v, message: "Hỏng", dismissed: false }))).toEqual({ text: "Hỏng", actions: ["dismiss", "retry"] });
  expect(updateBanner(st({ kind: "failed", version: null, message: "Hỏng", dismissed: false }))).toBeNull();
  for (const kind of ["unsupported", "idle", "checking", "latest"] as const) expect(updateBanner(st({ kind }))).toBeNull();
});
test("updateNote", () => {
  expect(updateNote(st({ kind: "latest" }))).toBe("Bạn đang dùng bản mới nhất.");
  expect(updateNote(st({ kind: "checking" }))).toBe("Đang kiểm tra…");
  expect(updateNote(st({ kind: "unsupported" }))).toBe("Chỉ bản đóng gói trên Windows mới kiểm tra được cập nhật.");
  expect(updateNote(st({ kind: "failed", version: null, message: "Hỏng", dismissed: false }))).toBe("Hỏng");
  expect(updateNote(st({ kind: "available", version: v, canInstall: true, dismissed: true }))).toBe("Có bản mới 0.2.0 (đang dùng 0.1.0)");
  expect(updateNote(st({ kind: "idle" }))).toBe("");
});
test("update events never reload a screen", () => {
  expect(liveDelay({ type: "update" })).toBeNull();
});

describe("cleaning dialog (fixRequest, placesLabel)", () => {
  const che = { kind: "che" as const, phrase: "nh*c nh*i" };
  test("fixRequest turns a typed value into a hand edit or a rule", () => {
    expect(fixRequest(che, " nhức nhối ", "truyen")).toEqual({ here: false, scope: "truyen", kind: "che", pattern: "nhức nhối", replacement: "" });
    expect(fixRequest(che, "đau", "nguon")).toEqual({ here: false, scope: "nguon", kind: "thay", pattern: "nh*c nh*i", replacement: "đau" });
    expect(fixRequest(che, "nhức nhối", "here")).toEqual({ here: true, replacement: "nhức nhối" });
    expect(fixRequest({ kind: "rac", phrase: "Đọc tại abc.xyz" }, "Đọc tại abc.xyz", "nguon")).toEqual({ here: false, scope: "nguon", kind: "cat", pattern: "Đọc tại abc.xyz", replacement: "" });
    expect(fixRequest({ kind: "rac", phrase: "Đọc tại abc.xyz" }, "Đọc tại abc.xyz", "here")).toEqual({ here: true, replacement: "" });
  });
  test("switchOptions and the shared scope", () => {
    expect(switchOptions(true).map((o) => o.label)).toEqual(["Theo chung (Bật)", "Bật", "Tắt"]);
    expect(switchOptions(false)[0]!.label).toBe("Theo chung (Tắt)");
    expect(fixRequest(che, "nhức nhối", "chung")).toEqual({ here: false, scope: "chung", kind: "che", pattern: "nhức nhối", replacement: "" });
  });
  test("fixRequest saves a che rule only when the visible letters match", () => {
    const m = { kind: "che" as const, phrase: "d*c" };
    expect(fixRequest(m, "dốc", "truyen")).toMatchObject({ kind: "che", pattern: "dốc" });
    expect(fixRequest(m, "dốt", "truyen")).toMatchObject({ kind: "thay", pattern: "d*c", replacement: "dốt" });
  });
  test("placesLabel lists at most five chapters, once each", () => {
    expect(placesLabel(3, [12, 31, 31])).toBe("3 chỗ · chương 12, 31");
    expect(placesLabel(9, [1, 2, 3, 4, 5, 6])).toBe("9 chỗ · chương 1, 2, 3, 4, 5…");
  });
});

describe("pause seconds", () => {
  test.each<[string, number | null]>([
    ["0,45", 450], ["0.45", 450], [" 1,2 ", 1200], [".5", 500], ["3", 3000], ["0,1", 100],
    ["", null], ["99", null], ["0,05", null], ["-1", null], ["1,2,3", null], ["abc", null],
  ])("parseSeconds(%j)", (t, ms) => expect(parseSeconds(t)).toBe(ms));
  test.each([[450, "0,45"], [1200, "1,2"], [1000, "1"]])("secondsText(%i)", (ms, t) => expect(secondsText(ms)).toBe(t));
});

describe("switch labels", () => {
  test("impactQuestion", () => {
    expect(impactQuestion(3)).toBe('Áp dụng cho 3 truyện. Chương nào đổi bản đọc sẽ có audio cũ bị "lệch". Tiếp tục?');
  });
  test("every switch has a label and an off note", () => {
    for (const id of SWITCH_IDS) {
      expect(SWITCH_LABELS[id].label).not.toBe("");
      expect(SWITCH_LABELS[id].off).toMatch(/^Tắt:/);
    }
  });
});

test("menuMode: all eight combinations", () => {
  for (const userHidden of [false, true])
    for (const popped of [false, true]) {
      expect(menuMode({ narrow: false, userHidden, popped })).toBe(userHidden ? "hidden" : "docked");
      expect(menuMode({ narrow: true, userHidden, popped })).toBe(popped ? "over" : "hidden");
    }
});

describe("AI rule proposals", () => {
  const item = (key: string, over: Partial<Proposal> = {}): Proposal => ({
    key, phrase: key, action: "doc", value: `${key}-v`, preselect: true, sure: true, count: 1, chapters: 1, snippets: [], ...over,
  });
  test("sendQuestion", () => {
    expect(sendQuestion({ phrases: 214, calls: 4, provider: "Gateway chat" })).toBe("Gửi 214 cụm kèm câu trích tới Gateway chat trong 4 lượt gọi?");
    expect(sendQuestion({ phrases: 1, calls: 1, provider: "Giả" })).toBe("Gửi 1 cụm kèm câu trích tới Giả trong 1 lượt gọi?");
  });
  test("proposalPlaces", () => {
    expect(proposalPlaces({ count: 214, chapters: 87 })).toBe("214 chỗ, 87 chương");
    expect(proposalPlaces({ count: 1, chapters: 1 })).toBe("1 chỗ, 1 chương");
  });
  test("mergeDrafts: new items take their default", () => {
    expect(mergeDrafts({}, [item("a"), item("b", { preselect: false })])).toEqual({ a: { value: "a-v", on: true }, b: { value: "b-v", on: false } });
  });
  test("mergeDrafts: typed text and an unticked box survive a reload, gone items leave", () => {
    const old = { a: { value: "typed", on: true }, b: { value: "b-v", on: false }, gone: { value: "x", on: true } };
    const merged = mergeDrafts(old, [item("a"), item("b"), item("c", { preselect: false })]);
    expect(merged).toEqual({ a: { value: "typed", on: true }, b: { value: "b-v", on: false }, c: { value: "c-v", on: false } });
  });
  test("addedNote: items whose rule the story already had are not called new rules", () => {
    expect(addedNote(3, 3)).toBe("Đã thêm 3 quy tắc.");
    expect(addedNote(3, 1)).toBe("Đã thêm 1 quy tắc. 2 mục đã có sẵn quy tắc.");
    expect(addedNote(2, 0)).toBe("Truyện đã có sẵn quy tắc cho 2 mục này.");
  });
  test("mergeDrafts: unchanged input gives the same object", () => {
    const old = mergeDrafts({}, [item("a")]);
    expect(mergeDrafts(old, [item("a")])).toBe(old);
  });
});

test("providerIssueNote: no text provider and several with none chosen are told apart", () => {
  expect(providerIssueNote("none")).toBe("Chưa có provider văn bản.");
  expect(providerIssueNote("many")).toBe('Có nhiều provider văn bản. Vào Cài đặt và bấm "Dùng cho văn bản" ở một provider.');
});

describe("fetchLine, fetchProgress, stopText", () => {
  const clock = (ms: number) => (ms === 1 ? "10:41" : ms === 2 ? "10:52" : "??");
  const counts = { total: 150, fetched: 37, locked: 0, failed: 0, pending: 113, waiting: 113 };
  const story = (o: Partial<FetchLineStory> = {}): FetchLineStory => ({
    paused: false,
    tocDone: false,
    tocNext: 4,
    tocPages: 12,
    fetchError: null,
    fetchCounts: counts,
    sourceStop: null,
    checkWanted: false,
    selectedPending: 0,
    ...o,
  });
  const done = story({ tocDone: true, tocNext: null, fetchCounts: { total: 150, fetched: 150, waiting: 0 } });
  const dl = (o: Partial<DownloadStatus> = {}): DownloadStatus => ({ slug: "a", name: "A", phase: "toc", counts, ...o });
  const line = (s: FetchLineStory, d?: DownloadStatus) => fetchLine(s, d, "truyenhh.com", clock);

  test("fetchProgress", () => {
    expect(fetchProgress(story({ tocNext: 4 }))).toBe("Mục lục 3/12 trang · Nội dung 37/150 chương");
    expect(fetchProgress(story({ tocDone: true, tocNext: null }))).toBe("Nội dung 37/150 chương");
    expect(fetchProgress(story({ tocNext: null, tocPages: null }))).toBe("Mục lục chưa tải xong · Nội dung 37/150 chương");
  });

  test("running", () => {
    expect(line(story(), dl({ page: 3, pages: 12 }))).toEqual({ tone: "run", text: "Đang tải mục lục 3/12", action: "pause" });
    expect(line(story({ tocDone: true }), dl({ phase: "text" }))).toEqual({ tone: "run", text: "Đang tải chương 38/150", action: "pause" });
    expect(line(done, dl({ phase: "check", page: 3, pages: 12 }))).toEqual({ tone: "run", text: "Đang kiểm mục lục 3/12", action: "pause" });
    expect(line(done, dl({ phase: "sync", done: 12, total: 20 }))).toEqual({ tone: "run", text: "Đang đồng bộ 12/20", action: "pause" });
  });

  test("waiting for the limit or the proxy check", () => {
    expect(line(story(), dl({ wait: { why: "limit", until: 1 } }))).toEqual({ tone: "wait", text: "Đã đạt giới hạn tải, tiếp tục lúc 10:41", action: "pause" });
    expect(line(story(), dl({ wait: { why: "checking" } }))).toEqual({ tone: "wait", text: "Đang kiểm proxy…", action: "pause" });
  });

  test("work left, not its turn yet", () => {
    const wait = { tone: "wait", text: "Đang chờ tới lượt", action: "pause" };
    expect(line(story())).toEqual(wait);
    expect(line({ ...done, checkWanted: true })).toEqual(wait);
    expect(line({ ...done, selectedPending: 2 })).toEqual(wait);
    expect(line(story({ tocDone: true, tocNext: null }))).toEqual(wait);
  });

  test("paused by the user", () => {
    expect(line(story({ paused: true }))).toEqual({ tone: "paused", text: "Đã dừng · Mục lục 3/12 trang · Nội dung 37/150 chương", action: "resume" });
    expect(line({ ...done, paused: true })).toEqual({ tone: "paused", text: "Đã dừng · không tự kiểm và không tải chương mới", action: "resume" });
    // the user's pause wins over the stop of the source and the story error
    const stop = { kind: "limited" as const, message: "x", retryAt: 2 };
    expect(line(story({ paused: true, sourceStop: stop }))?.text).toBe("Đã dừng · Mục lục 3/12 trang · Nội dung 37/150 chương");
    expect(line(story({ paused: true, fetchError: "Hỏng" }))?.tone).toBe("paused");
  });

  test("stopped by an error", () => {
    const err = (text: string) => ({ tone: "error", text, action: "resume" });
    const stopped = (kind: StopKind, retryAt: number | null = null, message = "Trang đổi cấu trúc") => line(story({ sourceStop: { kind, message, retryAt } }));
    expect(stopped("limited", 2)).toEqual(err("truyenhh.com giới hạn lượt tải · nên thử lại sau 10:52"));
    expect(stopped("limited")).toEqual(err("truyenhh.com giới hạn lượt tải"));
    expect(stopped("network")).toEqual(err("Mất kết nối tới truyenhh.com"));
    expect(stopped("refused")).toEqual(err("truyenhh.com từ chối n2a"));
    expect(stopped("layout")).toEqual(err("Trang đổi cấu trúc"));
    expect(line(story({ fetchError: "Không thấy mục lục." }))).toEqual(err("Không thấy mục lục."));
    expect(line({ ...done, fetchError: "Mục lục không đáng tin." })).toEqual(err("Mục lục không đáng tin."));
  });

  test("nothing left to do", () => {
    expect(line(done)).toBeNull();
    expect(line({ ...done, sourceStop: { kind: "network", message: "x", retryAt: null } })).toBeNull();
  });

  test("stopText", () => {
    expect(stopText({ kind: "limited", message: "x", retryAt: 2 }, "truyenhh.com", clock)).toBe("truyenhh.com giới hạn lượt tải · nên thử lại sau 10:52");
    expect(stopText({ kind: "refused", message: "x", retryAt: null }, "truyenhh.com", clock)).toBe("truyenhh.com từ chối n2a");
    expect(stopText({ kind: "layout", message: "Trang đổi cấu trúc", retryAt: null }, "truyenhh.com", clock)).toBe("Trang đổi cấu trúc");
  });
});

test("fetchLine: a paused story waits for what the user asked after the pause", () => {
  const s: FetchLineStory = { paused: true, tocDone: true, tocNext: null, tocPages: 3, fetchError: null, fetchCounts: { total: 5, fetched: 3, waiting: 2 }, sourceStop: null, checkWanted: true, selectedPending: 0 };
  expect(fetchLine(s, undefined, "x", () => "")).toEqual({ tone: "wait", text: "Đang chờ tới lượt", action: "pause" });
  expect(fetchLine({ ...s, checkWanted: false, selectedPending: 1 }, undefined, "x", () => "")?.tone).toBe("wait");
  expect(sourceWorkText({ phase: "check" })).toBe("Kiểm mục lục");
});

test("downloadQueuedMessage", () => {
  expect(downloadQueuedMessage({ queued: 3, skipped: 0 })).toBe("Đã đưa 3 chương vào hàng chờ tải.");
  expect(downloadQueuedMessage({ queued: 3, skipped: 2 })).toBe("Đã đưa 3 chương vào hàng chờ tải. Bỏ qua 2 chương đã có nội dung hoặc không lấy từ nguồn.");
  expect(downloadQueuedMessage({ queued: 0, skipped: 2 })).toBe("Đã đưa 0 chương vào hàng chờ tải. Bỏ qua 2 chương đã có nội dung hoặc không lấy từ nguồn.");
});

test("stoppedBadge: the library card marks a paused or stopped story", () => {
  expect(stoppedBadge({ tone: "paused", text: "", action: "resume" })).toEqual({ tone: "warn", text: "Đang dừng" });
  expect(stoppedBadge({ tone: "error", text: "", action: "resume" })).toEqual({ tone: "err", text: "Đang dừng" });
  expect(stoppedBadge({ tone: "run", text: "", action: "pause" })).toBeNull();
  expect(stoppedBadge(null)).toBeNull();
});

test("waitNote", () => {
  expect(waitNote({ why: "limit", until: 5 }, () => "10:41")).toBe("đã đạt giới hạn tải, tiếp tục lúc 10:41");
  expect(waitNote({ why: "checking" }, () => "10:41")).toBe("đang kiểm proxy…");
});

test("fetchLine: chapters gone from the source never keep a story waiting", () => {
  const s: FetchLineStory = { paused: false, tocDone: true, tocNext: null, tocPages: 3, fetchError: null, fetchCounts: { total: 5, fetched: 3, waiting: 0 }, sourceStop: null, checkWanted: false, selectedPending: 0 };
  expect(fetchLine(s, undefined, "x", () => "")).toBeNull();
  expect(fetchLine({ ...s, fetchCounts: { total: 5, fetched: 3, waiting: 1 } }, undefined, "x", () => "")?.text).toBe("Đang chờ tới lượt");
  const d: DownloadStatus = { slug: "a", name: "A", phase: "text", counts: { total: 5, fetched: 3, locked: 0, failed: 0, pending: 2, waiting: 1 } };
  expect(fetchLine({ ...s, fetchCounts: d.counts }, d, "x", () => "")?.text).toBe("Đang tải chương 5/5");
});

describe("source limits and blocks (spec 2026-12-31-proxy-nguon-truyen)", () => {
  const clock = (ms: number) => (ms === 1 ? "10:36" : ms === 2 ? "10:38" : "??");
  const block = (o: Partial<BlockView> = {}): BlockView => ({ ip: "1.2.3.4", status: 429, at: 1, m: 20, h: 40, suggestion: { kind: "set", field: "perMinute", value: 16, wholeSource: false }, ...o });
  const stop = (o: Partial<SourceStopView> = {}): SourceStopView => ({ source: "truyenhh-com", name: "truyenhh.com", kind: "limited", message: "Trang giới hạn", retryAt: 2, waitingChecks: 0, block: block(), ...o });
  const limit = { perSecond: 5, perMinute: null, perHour: null };
  const one = { limit, ipCount: 1, canPickProxy: false };

  test("switchedText: a block and a connection fault", () => {
    expect(switchedText({ name: "truyenhh.com", from: "1.2.3.4", to: "5.6.7.8", kind: "limited" })).toBe("truyenhh.com chặn IP 1.2.3.4, chuyển sang 5.6.7.8");
    expect(switchedText({ name: "truyenhh.com", from: "1.2.3.4", to: "5.6.7.8", kind: "refused" })).toBe("truyenhh.com chặn IP 1.2.3.4, chuyển sang 5.6.7.8");
    for (const kind of ["connect", "timeout", "cert", "auth"] as const) {
      expect(switchedText({ name: "truyenhh.com", from: "1.2.3.4", to: "5.6.7.8", kind })).toBe("Không kết nối được qua 1.2.3.4, chuyển sang 5.6.7.8");
    }
    expect(switchedText({ name: "truyenhh.com", from: "home", to: "5.6.7.8", kind: "limited" })).toBe("truyenhh.com chặn IP nhà, chuyển sang 5.6.7.8");
  });

  test("blockedNotice: title for one IP and for many", () => {
    expect(blockedNotice(stop({ block: block({ ip: "home" }) }), one, clock).title).toBe("Đã dừng tải từ truyenhh.com: IP nhà bị chặn");
    expect(blockedNotice(stop(), { ...one, ipCount: 15 }, clock).title).toBe("Đã dừng tải từ truyenhh.com: cả 15 IP đều bị chặn");
    // the chapters have proxies, but the block was at home (a table of contents): no proxy to pick, no total of 15 IPs
    const home = blockedNotice(stop({ block: block({ ip: "home" }) }), { ...one, ipCount: 15, canPickProxy: true }, clock);
    expect(home.title).toBe("Đã dừng tải từ truyenhh.com: IP nhà bị chặn");
    expect(home.actions).toEqual(["apply", "edit", "keep"]);
    expect(home.lines.join()).not.toContain("15 IP");
    expect(blockedNotice(stop({ kind: "refused", block: null }), one, clock).title).toBe("Đã dừng tải từ truyenhh.com: IP nhà bị chặn");
  });

  test("blockedNotice: the lines", () => {
    const n = blockedNotice(stop(), one, clock);
    expect(n.lines).toEqual([
      "Gần nhất: IP 1.2.3.4 (HTTP 429), sau 20 lượt trong 1 phút.",
      "Đề xuất: 16 lượt/phút cho mỗi IP (đang để trống). IP 1.2.3.4 bị chặn lúc 10:36 sau 20 lượt.",
      "IP sớm nhất dùng lại được lúc 10:38.",
    ]);
    const hour = blockedNotice(stop({ retryAt: null, block: block({ suggestion: { kind: "set", field: "perHour", value: 30, wholeSource: false } }) }), one, clock);
    expect(hour.lines[0]).toBe("Gần nhất: IP 1.2.3.4 (HTTP 429), sau 40 lượt trong 1 giờ.");
    expect(hour.lines).toHaveLength(2);
    expect(blockedNotice(stop({ block: block({ suggestion: null }) }), one, clock).lines).toEqual(["Gần nhất: IP 1.2.3.4 (HTTP 429), sau 20 lượt trong 1 phút.", "IP sớm nhất dùng lại được lúc 10:38."]);
    expect(blockedNotice(stop({ block: null, retryAt: null }), one, clock).lines).toEqual([]);
  });

  test("blockedNotice: actions", () => {
    expect(blockedNotice(stop(), one, clock).actions).toEqual(["apply", "edit", "keep"]);
    expect(blockedNotice(stop({ block: block({ suggestion: { kind: "keep", reason: "few-calls" } }) }), one, clock).actions).toEqual(["edit", "keep"]);
    expect(blockedNotice(stop({ block: null }), one, clock).actions).toEqual(["edit", "keep"]);
    expect(blockedNotice(stop(), { ...one, canPickProxy: true }, clock).actions).toEqual(["apply", "edit", "keep", "pick-proxy"]);
  });

  test("blockedNotice in Settings: no suggestion and no limit buttons, the row below has them", () => {
    const n = blockedNotice(stop(), { ...one, inSettings: true }, clock);
    expect(n.lines).toEqual(["Gần nhất: IP 1.2.3.4 (HTTP 429), sau 20 lượt trong 1 phút.", "IP sớm nhất dùng lại được lúc 10:38."]);
    expect(n.actions).toEqual(["keep"]);
    expect(blockedNotice(stop(), { ...one, canPickProxy: true, inSettings: true }, clock).actions).toEqual(["keep", "pick-proxy"]);
  });

  test("blockedNotice: a broken site, a proxy stop, the network and the layout", () => {
    expect(blockedNotice(stop({ kind: "broken", message: "truyenhh.com tạm thời không phản hồi (HTTP 503).", retryAt: null, block: null }), one, clock)).toEqual({ title: "truyenhh.com đang hỏng (HTTP 503)", lines: [], actions: ["keep"] });
    expect(blockedNotice(stop({ kind: "proxy", message: "Không còn proxy nào dùng được cho truyenhh.com.", retryAt: null }), one, clock)).toEqual({ title: "Không còn proxy nào dùng được cho truyenhh.com.", lines: [], actions: ["keep"] });
    expect(blockedNotice(stop({ kind: "network", retryAt: null }), one, clock).title).toBe("Mất kết nối tới truyenhh.com");
    expect(blockedNotice(stop({ kind: "layout", message: "Trang đổi cấu trúc", retryAt: null }), one, clock).title).toBe("Trang đổi cấu trúc");
  });

  test("stopText of the new kinds", () => {
    expect(stopText({ kind: "broken", message: "x tạm thời không phản hồi (HTTP 502).", retryAt: null }, "truyenhh.com", clock)).toBe("truyenhh.com đang hỏng (HTTP 502)");
    expect(stopText({ kind: "proxy", message: "Hết proxy", retryAt: null }, "truyenhh.com", clock)).toBe("Hết proxy");
  });

  test("limitInput: empty is no limit, a bad number says why at the box", () => {
    expect(limitInput("perMinute", "")).toEqual({ value: null });
    expect(limitInput("perMinute", " 16 ")).toEqual({ value: 16 });
    expect(limitInput("perMinute", "6.000")).toEqual({ value: 6000 });
    expect(limitInput("perSecond", "0")).toEqual({ error: "Từ 1 đến 100" });
    expect(limitInput("perSecond", "101")).toEqual({ error: "Từ 1 đến 100" });
    expect(limitInput("perHour", "1,5")).toEqual({ error: "Từ 1 đến 360.000" });
    expect(limitInput("perMinute", "abc")).toEqual({ error: "Từ 1 đến 6.000" });
  });
});

describe("proxy list (spec 2026-12-31-proxy-nguon-truyen, Màn hình)", () => {
  const clock = (ms: number) => (ms === 1 ? "10:21" : ms === 2 ? "10:38" : "??");
  const names = { "truyenhh-com": "truyenhh.com", "webnovel-vn": "webnovel.vn" };
  const row = (o: Partial<ProxyRowView> = {}): ProxyRowView => ({ id: "http://1.2.3.4:8000", shown: "http://1.2.3.4:8000", session: false, check: "unchecked", faults: [], sources: [], ...o });

  test("proxyRowText: the check of a line", () => {
    expect(proxyRowText(row({ check: { ok: true, ip: "1.2.3.4", country: "VN", ms: 412, at: 1 } }), clock, names)).toEqual({ tone: "ok", text: "khả dụng · VN · 0,4 giây", faults: [] });
    expect(proxyRowText(row({ check: { ok: false, kind: "timeout", at: 1 } }), clock, names)).toEqual({ tone: "off", text: "không khả dụng · Quá giờ · 10:21", faults: [] });
    expect(proxyRowText(row({ check: "checking" }), clock, names)).toEqual({ tone: "busy", text: "đang kiểm…", faults: [] });
    expect(proxyRowText(row(), clock, names)).toEqual({ tone: "off", text: "chưa kiểm", faults: [] });
    expect(proxyRowText(row({ check: { ok: false, kind: "same-ip", at: 1 } }), clock, names).text).toMatch(/^không khả dụng · Không đổi được IP/);
    expect(proxyRowText(row({ check: { ok: false, kind: "bad-answer", at: 1 } }), clock, names).text).toMatch(/^không khả dụng · Trả lời lạ/);
    expect(proxyRowText(row({ check: { ok: true, ip: "1.2.3.4", country: "", ms: 1250, at: 1 } }), clock, names).text).toBe("khả dụng · 1,3 giây");
  });

  test("proxyRowText: one fault line per source, a 407 once", () => {
    const r = row({
      check: { ok: true, ip: "1.2.3.4", country: "VN", ms: 400, at: 1 },
      faults: [
        { source: "truyenhh-com", kind: "limited", until: 2 },
        { source: "webnovel-vn", kind: "refused", until: null },
        { source: "truyenhh-com", kind: "auth", until: null },
        { source: "webnovel-vn", kind: "auth", until: null },
        { source: "la-nguon", kind: "timeout", until: 2 },
      ],
    });
    expect(proxyRowText(r, clock, names).faults).toEqual([
      "truyenhh.com: Gọi quá nhanh (429), dùng lại lúc 10:38",
      "webnovel.vn: Trang từ chối IP (403)",
      "Sai tài khoản proxy (407), sửa dòng này để dùng lại",
      "la-nguon: Quá giờ, dùng lại lúc 10:38",
    ]);
  });

  test("proxyCountText, proxyBadText, nextFaultEnd", () => {
    expect(proxyCountText({ ready: 24, blocked: 3, dead: 11 })).toBe("24 sẵn sàng · 3 bị chặn · 11 hỏng");
    expect(proxyBadText({ lineNo: 3, shown: "abc", why: "Thiếu cổng" })).toBe("Dòng 3: abc (Thiếu cổng)");
    expect(nextFaultEnd([row({ faults: [{ source: "a", kind: "limited", until: 50 }, { source: "a", kind: "auth", until: null }] }), row({ faults: [{ source: "b", kind: "limited", until: 30 }] })], 10)).toBe(30);
    expect(nextFaultEnd([row({ faults: [{ source: "a", kind: "limited", until: 5 }] })], 10)).toBeNull();
    expect(nextFaultEnd([], 10)).toBeNull();
  });

  test("sourceProxyText: what goes through the list and what leaves from home", () => {
    const use = { discover: false, toc: false, chapters: true };
    expect(sourceProxyText(false, use)).toBe("Gọi thẳng từ IP của bạn.");
    expect(sourceProxyText(true, use)).toBe("Qua proxy: tải chương. Gọi thẳng: Discover, tải mục lục.");
    expect(sourceProxyText(true, { discover: true, toc: true, chapters: true })).toBe("Qua proxy: Discover, tải mục lục, tải chương.");
    expect(sourceProxyText(true, { ...use, chapters: false })).toBe("Chưa việc nào đi qua proxy (chọn trong mục Proxy), đang gọi thẳng từ IP của bạn.");
  });

  test("canPickProxy: only a source with its proxy on, in Cố định", () => {
    expect(canPickProxy(true, "fixed")).toBe(true);
    expect(canPickProxy(false, "fixed")).toBe(false);
    expect(canPickProxy(true, "sequential")).toBe(false);
    expect(canPickProxy(true, undefined)).toBe(false);
  });
});

test("parallelInput: a whole number in range, never empty", () => {
  expect(parallelInput(" 4 ", 8)).toEqual({ value: 4 });
  for (const bad of ["", "0", "9", "1,5", "abc"]) expect(parallelInput(bad, 8)).toEqual({ error: "Từ 1 đến 8" });
  expect(parallelInput("32", 32)).toEqual({ value: 32 });
});

test("queueView: the wait for a provider's limit", () => {
  const cur = { jobId: 7, story: "kiem-lai", chapter: "Chương 43", done: 12, total: 31 };
  const q = { ...base, current: cur, limitWait: { provider: "edge", until: 1 } } as any;
  expect(queueView(q, names, () => "14:03", { edge: "Edge" }).wait).toBe("Đã đạt giới hạn của Edge, tiếp tục lúc 14:03.");
  expect(queueView({ ...q, paused: true, pauseReason: "tay" }, names, () => "14:03").wait).toBeUndefined();
  expect("wait" in queueView({ ...q, limitWait: null }, names, () => "14:03")).toBe(false);
});
