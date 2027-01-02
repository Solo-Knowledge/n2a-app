import type { UpdateStatus } from "../../shared/ipc";
import { cutPattern, fitsExact, type IssueKind, type RuleKind } from "../../core/text/rules";
import type { Proposal, StoryChapter, SwitchId } from "../../core/library/index";
import type { StoryCard, StoryInfo } from "../../core/sources/types";
import { LIMIT_MAX } from "../../core/sources/limits";
import { FAULT_NAME, ipText, suggestionText } from "../../shared/source-text";
// Pure view helpers (no React, no IPC): labels, tones and ratios for the renderer. Tested in view.test.ts.
export type Tone = "ok" | "warn" | "err" | "run" | "none";
export type Badge = { tone: Tone; text: string };

/** Provider id → the name the user gave it (from `api.providers()`, see `useProviderLabels`). */
export type Labels = Record<string, string>;

/** What the user sees for a provider: its name, "Edge", or the id itself when it is gone. */
export const providerLabel = (id: string, labels: Labels = {}): string => labels[id] ?? (id === "edge" ? "Edge" : id);

/** The voice a custom provider has when its voice list is empty (sends no `voice`). */
export const DEFAULT_VOICE_ID = "*";
export const voiceName = (voice: string): string => (voice === DEFAULT_VOICE_ID ? "Giọng mặc định của model" : voice);

/** "Gateway local · alloy": how a (provider, voice) pair reads on screen. */
export const voiceLabel = (provider: string, voice: string, labels: Labels = {}): string => `${providerLabel(provider, labels)} · ${voiceName(voice)}`;

/** The "Tham số thêm" box: blank = {}; anything but a JSON object is refused with a reason shown under the box. */
export function parseExtra(text: string): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  if (text.trim() === "") return { ok: true, value: {} };
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch (e) {
    return { ok: false, error: `JSON không hợp lệ: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (v === null || typeof v !== "object" || Array.isArray(v)) return { ok: false, error: "Tham số thêm phải là một JSON object." };
  return { ok: true, value: v as Record<string, unknown> };
}

/** The "Giọng" box: split on commas and new lines, trimmed, without blanks or repeats. */
export function parseVoices(text: string): string[] {
  return [...new Set(text.split(/[,\n]/).map((v) => v.trim()).filter((v) => v !== ""))];
}

/**
 * The warning shown before saving a voice list that drops voices still in use (the stories that pin them, the
 * default voice), or null when none is. An empty list means the one voice "*".
 */
export function removedVoicesWarning(saved: string[], next: string[], usage: { stories: { voice: string }[]; defaultVoice: string | null }): string | null {
  const ids = (l: string[]) => (l.length === 0 ? [DEFAULT_VOICE_ID] : l);
  const keep = new Set(ids(next));
  const gone = ids(saved).filter((v) => !keep.has(v));
  const stories = usage.stories.filter((s) => gone.includes(s.voice)).length;
  const isDefault = usage.defaultVoice !== null && gone.includes(usage.defaultVoice);
  if (stories === 0 && !isDefault) return null;
  const used = gone.filter((v) => v === usage.defaultVoice || usage.stories.some((s) => s.voice === v)).map(voiceName);
  const who = [stories > 0 ? `${stories} truyện đang dùng` : null, isDefault ? "là giọng mặc định" : null].filter(Boolean).join(" và ");
  return `Giọng ${used.join(", ")} bị bỏ khỏi danh sách nhưng ${who}. Các chương đọc bằng giọng đó sẽ lỗi nếu gateway không nhận nó. Vẫn lưu?`;
}

export const REASON: Record<string, string> = { "noi-dung": "nội dung", "giong-toc-do": "giọng/tốc độ" };
export const JOB_STATUS: Record<string, string> = {
  cho: "chờ",
  "dang-chay": "đang chạy",
  "tam-dung": "tạm dừng",
  xong: "xong",
  "xong-co-loi": "xong, có lỗi",
  "da-huy": "đã huỷ",
};
export const ITEM_STATUS: Record<string, string> = { cho: "chờ", "dang-lam": "đang làm", xong: "xong", loi: "lỗi", "bo-qua": "bỏ qua" };

const ratio = (a: number, b: number) => (b > 0 ? a / b : 0);

/** The badge for a chapter's kept voice (spec 2026-12-04-file-tam-giu-lai 5.8), shown beside the chapter badge. */
export function voiceCacheBadge(c: { voiceCache: string; voiceCacheExpiresAt: number | null }, now: number): Badge {
  switch (c.voiceCache) {
    case "san-sang": {
      if (c.voiceCacheExpiresAt === null) return { tone: "ok", text: "Đã lưu giọng đọc" };
      const hours = (c.voiceCacheExpiresAt - now) / 3_600_000;
      return { tone: "ok", text: hours < 1 ? "Đã lưu giọng đọc · sắp hết hạn" : `Đã lưu giọng đọc · còn ~${Math.ceil(hours)} giờ` };
    }
    case "mot-phan":
      return { tone: "warn", text: "Giọng đọc lưu chưa đủ" };
    case "dang-xu-ly":
      return { tone: "run", text: "Đang xử lý" };
    default:
      return { tone: "none", text: "Cần tạo TTS mới" };
  }
}

export function cardFacts(s: { slug: string; chapters: number; withAudio: number; outdated: number }, runningSlug: string | null) {
  return { ratio: ratio(s.withAudio, s.chapters), full: s.chapters > 0 && s.withAudio === s.chapters, running: runningSlug !== null && s.slug === runningSlug };
}

export function jobCounts(j: { items: Record<string, number> }) {
  const done = j.items.xong ?? 0;
  const failed = j.items.loi ?? 0;
  const total = Object.values(j.items).reduce((a, b) => a + b, 0);
  return { done, failed, total, ratio: ratio(done, total) };
}

export type QueueStatus = Awaited<ReturnType<typeof import("./api").api.queueStatus>>;
export type QueueView = {
  tone: "run" | "idle" | "paused" | "warn";
  title: string;
  detail: string | null;
  progress: string | null;
  ratio: number | null;
  jobId: number | null;
  /** Only while a provider's limit holds the chapter back. */
  wait?: string;
};

export function nameLookup(stories: { slug: string; name: string }[] | undefined): (slug: string) => string {
  const m = new Map((stories ?? []).map((s) => [s.slug, s.name]));
  return (slug) => m.get(slug) ?? slug;
}

export function queueView(q: QueueStatus, nameOf: (slug: string) => string, clock: (ms: number) => string, labels: Labels = {}): QueueView {
  const none = { progress: null, ratio: null, jobId: null };
  if (q.paused && q.pauseReason === "loi-worker")
    return { tone: "warn", title: "Hàng chờ đã dừng", detail: "Tiến trình xử lý bị lỗi nhiều lần. Xem lỗi gần nhất rồi bấm Tiếp tục.", ...none };
  // "tay" = paused by hand; any other reason is the provider whose service stopped answering.
  if (q.paused && q.pauseReason && q.pauseReason !== "tay")
    return { tone: "warn", title: "Hàng chờ đã dừng", detail: `Không gửi được tới ${providerLabel(q.pauseReason, labels)}. Kiểm tra mạng rồi bấm Tiếp tục.`, ...none };
  if (q.paused) return { tone: "paused", title: "Hàng chờ đang tạm dừng", detail: null, ...none };
  const cur = q.current;
  const curText = cur ? `${nameOf(cur.story)} · ${cur.chapter}` : null;
  const run = cur ? { progress: `đoạn ${cur.done}/${cur.total} · job #${cur.jobId}`, ratio: ratio(cur.done, cur.total), jobId: cur.jobId } : none;
  if (q.runner && q.runner.name !== "app") {
    const since = `từ ${clock(q.runner.since)}`;
    return { tone: "run", title: "Tiến trình khác đang chuyển thể", detail: curText ? `${since} · ${curText}` : since, ...run };
  }
  if (cur) {
    const w = q.limitWait;
    const wait = w ? { wait: `Đã đạt giới hạn của ${providerLabel(w.provider, labels)}, tiếp tục lúc ${clock(w.until)}.` } : {};
    return { tone: "run", title: "Đang chuyển thể", detail: curText, ...run, ...wait };
  }
  if (q.pendingJobs > 0) return { tone: "idle", title: `${q.pendingJobs} job đang chờ`, detail: null, ...none };
  return { tone: "idle", title: "Hàng chờ trống.", detail: null, ...none };
}

/** State of a "select all" checkbox over `total` ticks; "some" is shown with `indeterminate`. */
export function selectAllState(checked: number, total: number): "all" | "none" | "some" {
  if (total === 0 || checked <= 0) return "none";
  return checked >= total ? "all" : "some";
}

/**
 * A chapter checkbox click. With an `anchor` (chapter id) still in `order` (ids as shown), every chapter from
 * the anchor to `clicked` takes the state `clicked` moves to; otherwise only `clicked` is toggled.
 */
export function rangeToggle(selected: Set<number>, order: number[], anchor: number | null, clicked: number): Set<number> {
  const next = new Set(selected);
  const on = !selected.has(clicked);
  const a = anchor === null ? -1 : order.indexOf(anchor);
  const b = order.indexOf(clicked);
  const run = a < 0 || b < 0 ? [clicked] : order.slice(Math.min(a, b), Math.max(a, b) + 1);
  for (const id of run) on ? next.add(id) : next.delete(id);
  return next;
}

/** What the story screen says after a job was made: its size, then what was left out and why. */
export function jobCreatedMessage(r: { jobId?: number; chapters: number[]; alreadyDone: number; noText: number }, range?: { from: number; to: number }): string {
  const parts = [`Đã tạo job${r.jobId === undefined ? "" : ` #${r.jobId}`} với ${r.chapters.length} chương${range ? ` (chương ${range.from}–${range.to})` : ""}.`];
  if (r.alreadyDone > 0) parts.push(`Bỏ qua ${r.alreadyDone} chương đã có audio.`);
  if (r.noText > 0) parts.push(`Bỏ qua ${r.noText} chương chưa có nội dung.`);
  return parts.join(" ");
}

/** The chapters a job request left out because another job holds them: how many, and which jobs (not their database ids). */
export function skippedText(skipped: { jobId: number }[]): string {
  if (!skipped.length) return "";
  const jobs = [...new Set(skipped.map((s) => s.jobId))].sort((a, b) => a - b);
  return `Bỏ qua ${skipped.length} chương đã nằm trong job khác (job ${jobs.map((j) => `#${j}`).join(", ")}).`;
}

// ---- chapters and stories saved from a source (phase 6a) ----

/** While the first table of contents loads, removing, reordering and adding chapters by hand is off (spec 4.8). */
export const editLockedWhileToc = (s: { source: string | null; tocDone: boolean }): boolean => s.source !== null && !s.tocDone;

/** The pill of a provider row. `lastTest` is the latest connection test of this session (never saved). */
export function providerStatus(p: { builtin: boolean }, lastTest: "ok" | "fail" | undefined): Badge {
  if (p.builtin) return { tone: "ok", text: "Sẵn sàng" };
  if (lastTest === "fail") return { tone: "err", text: "Lỗi kết nối" };
  return { tone: "ok", text: "Đã cấu hình" };
}

/** The AI feature a group of providers serves in Settings, and the text of its star button; null for TTS. */
export function aiUse(kind: string): { slot: "coverImage" | "summaryText"; label: string } | null {
  if (kind === "image") return { slot: "coverImage", label: "Dùng cho ảnh bìa" };
  if (kind === "text") return { slot: "summaryText", label: "Dùng cho văn bản" };
  return null;
}

/** A line under an AI provider group when several exist and none is chosen (the feature then fails until one is). */
export function aiGroupNote(providers: { kind: string; usedFor: string | null }[], kind: "image" | "text"): string | null {
  const group = providers.filter((p) => p.kind === kind);
  if (group.length < 2 || group.some((p) => p.usedFor !== null)) return null;
  return kind === "image"
    ? "Chưa chọn provider dùng cho ảnh bìa: tạo ảnh bìa sẽ báo lỗi cho tới khi chọn."
    : "Chưa chọn provider dùng cho văn bản: tóm tắt truyện và AI đề xuất quy tắc sẽ báo lỗi cho tới khi chọn.";
}

/** The bytes of a `data:<type>;base64,<payload>` URL (the voice samples come this way). */
export function dataUrlBytes(dataUrl: string): Uint8Array {
  const m = /^data:[^;,]+;base64,(.*)$/s.exec(dataUrl);
  if (!m) throw new Error("Dữ liệu âm thanh không hợp lệ.");
  const bin = atob(m[1]!);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Why "Đặt giọng đã chọn làm mặc định" must wait, or null when it may go on. It saves the provider's form first when
 * the form differs from what is saved; that save follows the same rule as "Lưu": only after a connection test that passed
 * on what is typed now. Otherwise a typo after a good test would send every story that follows the default to a provider
 * with a wrong key.
 */
export function defaultVoiceBlock(p: { hasFields: boolean; dirty: boolean; configured: boolean; testOk: boolean }): string | null {
  const wouldSave = p.hasFields && (p.dirty || !p.configured);
  if (!wouldSave || p.testOk) return null;
  return "Thông tin vừa nhập chưa được kiểm tra. Hãy bấm “Kiểm tra kết nối” trước (hoặc bấm “Lưu dù chưa kiểm tra được”), rồi chọn lại giọng.";
}

// ---- importing settings (spec 2026-12-04-import-export-settings) ----

export type ImportAction = "add" | "update" | "same";

export const importActionLabel = (a: ImportAction): string => (a === "add" ? "Thêm" : a === "update" ? "Cập nhật" : "Không đổi");

/** Add and update are on by default; a provider that would not change is off. */
export const importDefaultChecked = (a: ImportAction): boolean => a !== "same";

/** The lines under a provider of the import box: what changes besides the plain fields. */
export function importChangeNote(c: {
  action: ImportAction;
  changed: string[];
  keyDropped: boolean;
  cacheLost: boolean;
  baseUrl?: string;
  before?: { baseUrl: string; extra: Record<string, unknown> } | null;
  extra?: Record<string, unknown>;
}): string[] {
  if (c.action !== "update") return [];
  const out: string[] = [];
  if (c.changed.includes("baseUrl")) out.push(c.before ? `Địa chỉ cũ: ${c.before.baseUrl}` : "baseUrl đổi");
  // Only the new value: the old one may hold a secret that this machine keeps and the file never had.
  if (c.changed.includes("extra") && c.extra) out.push(`Tham số thêm đổi thành: ${JSON.stringify(c.extra)}`);
  if (c.keyDropped) out.push("Key sẽ bị xóa vì địa chỉ đổi. Nhập lại key.");
  if (c.cacheLost) out.push("Audio đã cache của provider này sẽ không dùng lại");
  return out;
}

/** The line about "auto job" in the import box, or "" when the file does not change it. */
export function importDefaultsNote(d: { autoJob: boolean; currentAutoJob?: boolean }): string {
  if (d.currentAutoJob === undefined || d.currentAutoJob === d.autoJob) return "";
  return d.autoJob ? "Sẽ bật tự tạo job khi thêm chương." : "Sẽ tắt tự tạo job khi thêm chương.";
}

/** Labels of the providers still ticked in the import box that need their key typed again. */
export const importNeedKeyLabels = (ps: { id: string; label: string; needKey: boolean }[], on: Record<string, boolean>): string[] =>
  ps.filter((p) => p.needKey && on[p.id]).map((p) => p.label);

/** The fields the story dialog sends when saving an existing story (the voice pair goes whole: null = follow the default). */
export function storyPatch(f: { name: string; url: string; desc: string; thumb: string | undefined; pair: { provider: string; voice: string } | null; rate: number | null }) {
  return {
    name: f.name,
    sourceUrl: f.url,
    description: f.desc,
    thumbnail: f.thumb,
    provider: f.pair?.provider ?? null,
    voice: f.pair?.voice ?? null,
    rate: f.rate,
  };
}

/** The arguments of `previewStory`: the voice triple only when it differs from the saved one. */
export function previewArgs(
  patch: { provider: string | null; voice: string | null; rate: number | null },
  saved: { provider: string | null; voice: string | null; rate: number | null },
): { provider?: string | null; voice?: string | null; rate?: number | null } {
  const same = patch.provider === saved.provider && patch.voice === saved.voice && patch.rate === saved.rate;
  return same ? {} : { provider: patch.provider, voice: patch.voice, rate: patch.rate };
}

// ---- self-update banner (spec 2026-12-28-tu-cap-nhat) ----

export type UpdateAction = "notes" | "dismiss" | "download" | "page" | "cancel" | "install" | "retry";

const availableText = (s: UpdateStatus, version: string) => `Có bản mới ${version} (đang dùng ${s.current})`;

/** The strip shown above every screen: its text and buttons, or null when nothing is to be shown. */
export function updateBanner(s: UpdateStatus): { text: string; actions: UpdateAction[] } | null {
  const k = s.state;
  switch (k.kind) {
    case "available":
      if (k.dismissed) return null;
      return { text: availableText(s, k.version), actions: k.canInstall ? ["notes", "dismiss", "download"] : ["dismiss", "page"] };
    case "downloading":
      return { text: `Đang tải bản ${k.version}… ${k.percent}%`, actions: ["cancel"] };
    case "ready":
      return { text: `Đã tải xong bản ${k.version}`, actions: ["install"] };
    case "installing":
      return { text: `Đang cài bản ${k.version}, n2a sẽ tự mở lại…`, actions: [] };
    case "failed":
      return k.version === null || k.dismissed ? null : { text: k.message, actions: ["dismiss", "retry"] };
    default:
      return null;
  }
}

/** The line under "Phiên bản" in Settings. */
export function updateNote(s: UpdateStatus): string {
  const k = s.state;
  switch (k.kind) {
    case "latest":
      return "Bạn đang dùng bản mới nhất.";
    case "checking":
      return "Đang kiểm tra…";
    case "unsupported":
      return "Chỉ bản đóng gói trên Windows mới kiểm tra được cập nhật.";
    case "failed":
      return k.message;
    case "available":
      return availableText(s, k.version);
    case "downloading":
    case "ready":
    case "installing":
      return updateBanner(s)?.text ?? "";
    default:
      return "";
  }
}

/**
 * How long `useLive` waits before reloading after an event (ms), or null to ignore it. `queue` events (progress) can be
 * skipped by a screen that does not show them; `every` makes a screen reload at most that often (a proxy check sends
 * one event per line).
 */
export function liveDelay(e: { type: string }, o: { queue?: boolean; every?: number } = {}): number | null {
  if (e.type === "update") return null; // shown by the banner only
  const wait = e.type === "assets" ? 500 : e.type !== "queue" ? 100 : o.queue === false ? null : 500;
  return wait === null ? null : Math.max(wait, o.every ?? 0);
}

/** Why the chapters in the save confirmation go out of date. */
export function lagReasons(o: { voice: boolean }): string {
  return o.voice ? "vì đổi giọng hoặc tốc độ" : "";
}

/** Whether a picked or dropped path looks like an image the app reads (by the extension of its file name only; the content is checked when it is read and saved). */
export function isImagePath(path: string): boolean {
  const name = path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
  const dot = name.lastIndexOf(".");
  return dot >= 0 && ["jpg", "jpeg", "png", "gif"].includes(name.slice(dot + 1).toLowerCase());
}

// ---- closing a dialog that has changes (spec dot4 D5) ----

export type StoryFormState = {
  name: string;
  description: string;
  sourceUrl: string;
  pick: string;
  customVoice: string;
  rate: string;
  thumb: string | undefined;
  aiThumb: boolean;
};

/** Whether the story form differs from how it opened (`rate` "" and null are the same: both mean "follow the default"). */
export function storyFormDirty(a: StoryFormState, b: StoryFormState): boolean {
  const rate = (r: string) => r.trim();
  return (
    a.name !== b.name ||
    a.description !== b.description ||
    a.sourceUrl !== b.sourceUrl ||
    a.pick !== b.pick ||
    a.customVoice !== b.customVoice ||
    rate(a.rate) !== rate(b.rate) ||
    a.thumb !== b.thumb ||
    a.aiThumb !== b.aiThumb
  );
}

/** What the "discard changes?" box says, naming what is lost. */
export function closeMessage(kind: "story" | "provider" | "chapter" | "cover", o: { images?: number; running?: boolean; aiThumb?: boolean } = {}): string {
  if (kind === "cover") {
    const parts: string[] = [];
    if (o.running) parts.push("yêu cầu tạo ảnh đang chạy sẽ bị huỷ");
    if ((o.images ?? 0) > 0) parts.push(`${o.images} ảnh vừa tạo sẽ mất`);
    return `Đóng hộp này thì ${parts.join(" và ")}. Ảnh đã tạo có thể đã tính phí.`;
  }
  if (kind === "story") return o.aiThumb ? "Bỏ các thay đổi chưa lưu? Ảnh bìa AI vừa tạo sẽ mất." : "Bỏ các thay đổi chưa lưu của truyện?";
  if (kind === "chapter") return "Bỏ các thay đổi chưa lưu của chương? Nội dung đã sửa sẽ mất.";
  return "Bỏ các thay đổi chưa lưu của provider?";
}

/** A new provider is created once; every save after that (even before the box closes) updates it. */
export function providerSaveMode(o: { id: string | null; hadSaved: boolean }): "create" | "update" {
  return o.id === null && !o.hadSaved ? "create" : "update";
}

/** What to do with an AI summary that arrives: replace the box, or ask first when something was typed meanwhile. */
export function summaryAction(o: { descAtStart: string; descNow: string }): "replace" | "ask" | "keep" {
  if (o.descNow.trim() === "") return "replace";
  return "ask";
}

/** The controls of the story form that follow `busy`: while a save runs it cannot be cancelled or sent twice. */
export function storyFormControls(o: { busy: boolean; name: string }): { cancelDisabled: boolean; submitDisabled: boolean; closable: boolean } {
  return { cancelDisabled: o.busy, submitDisabled: o.busy || o.name.trim() === "", closable: !o.busy };
}

/** "Bỏ ảnh đã chọn" shows only while a file is picked and the field can drop it. */
export const showClearImage = (value: string | undefined, hasHandler: boolean): boolean => !!value && hasHandler;

/** The line under an image box when the picked file cannot be shown (the message main gave), or null. */
export function imageDataError(message: string | null): string | null {
  return message === null || message === "" ? null : message;
}

/** True when the saved key will be dropped on save: a key is saved, none typed, not cleared, and the address changed (same rule as main). */
export function keyDroppedByAddress(o: { hasKey: boolean; clearKey: boolean; apiKey: string; savedBaseUrl?: string; baseUrl: string }): boolean {
  if (!o.hasKey || o.clearKey || o.apiKey !== "" || o.savedBaseUrl === undefined) return false;
  const norm = (u: string) => u.trim().replace(/\/+$/, "");
  return norm(o.savedBaseUrl) !== norm(o.baseUrl);
}

// ---- Discover ----

/** The search box: trimmed; blank = null (back to the suggestions). */
export const discoverQuery = (input: string): string | null => input.trim() || null;

/** "Tác giả · Thể loại · 3.635 chương" (with "khoảng " when the count is approximate). */
export function storyDetailLine(info: StoryInfo): string {
  const n = `${info.chaptersApprox ? "khoảng " : ""}${info.chapters.toLocaleString("vi-VN")} chương`;
  return [info.author, info.genres.join(", "), n].filter((x) => x).join(" · ");
}

export type SearchResult = { status: "loading" | "ok" | "error"; items?: StoryCard[]; error?: string };
export type SearchBlock = { id: string; kind: "loading" | "error" | "empty" | "items"; items: StoryCard[]; message?: string };

/** Per-source search results in one list of blocks: a failing source is its own block and hides nothing. */
export function searchState(results: Record<string, SearchResult>): { blocks: SearchBlock[]; loading: boolean; found: number; nothing: boolean } {
  const blocks: SearchBlock[] = Object.entries(results).map(([id, r]) => {
    if (r.status === "loading") return { id, kind: "loading", items: [] };
    if (r.status === "error") return { id, kind: "error", items: [], message: r.error ?? "Không tìm được." };
    const items = r.items ?? [];
    return { id, kind: items.length ? "items" : "empty", items };
  });
  const loading = blocks.some((b) => b.kind === "loading");
  const found = blocks.reduce((n, b) => n + b.items.length, 0);
  return { blocks, loading, found, nothing: blocks.length > 0 && !loading && found === 0 && blocks.every((b) => b.kind === "empty") };
}

// ---- redesigned screens: paging, status dots ----

/** The page numbers of the pager: the first, the last, two on each side of `page`, "…" over a gap. */
export function pageButtons(page: number, pages: number): (number | "…")[] {
  const out: (number | "…")[] = [];
  let last = 0;
  for (let p = 1; p <= pages; p++) {
    if (p !== 1 && p !== pages && Math.abs(p - page) > 2) continue;
    if (p - last > 1) out.push("…");
    out.push(p);
    last = p;
  }
  return out;
}

/** What "Đến chương #" goes to; null for anything but a whole chapter number of the story. */
export function jumpTarget(input: string, total: number, size: number): { position: number; page: number } | null {
  const text = input.trim();
  const position = /^\d+$/.test(text) ? Number(text) : 0;
  return position >= 1 && position <= total ? { position, page: Math.ceil(position / size) } : null;
}

export type DotTone = "ok" | "warn" | "run" | "err" | "lock" | "none";
export type ChapterStatusView = { tone: DotTone; text: string; action?: "redo" | "retry-tts" | "retry-fetch" | "open-job" | "open-drawer" | "retry-locked" };

const clockTime = (seconds: number) => {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const GONE_TEXT = "Không còn ở nguồn";

/** The status of a chapter row; a chapter with text, no audio and no job reads "Chưa có audio". */
export function statusOf(c: StoryChapter & { selectable: boolean }, downloadingId: number | null): ChapterStatusView {
  if (c.fetch === "bi-khoa") return { tone: "lock", text: "Bị khoá", action: "retry-locked" };
  if (c.fetch === "loi-tai") return { tone: "err", text: "Lỗi tải", action: "retry-fetch" };
  if (c.fetch === "chua-tai") return c.id === downloadingId ? { tone: "run", text: "Đang tải" } : { tone: "none", text: "Chưa tải" };
  if (c.job?.status === "cho") return { tone: "run", text: `Chờ ở job #${c.job.jobId}`, action: "open-job" };
  if (c.job?.status === "dang-lam") return { tone: "run", text: `Đang tạo · đoạn ${c.job.done}/${c.job.total}`, action: "open-job" };
  if (c.job?.status === "loi") return { tone: "err", text: "Lỗi TTS", action: "retry-tts" };
  if (c.conflict) return { tone: "warn", text: "Khác nguồn", action: "open-drawer" };
  if (c.state === "lech") return { tone: "warn", text: `Lệch ${c.reasons.map((r) => REASON[r] ?? r).join(", ")}`, action: "redo" };
  if (c.state === "mat-file") return { tone: "warn", text: "Mất file audio", action: "redo" };
  if (c.state === "co-audio") {
    return c.gone ? { tone: "ok", text: `Có audio · ${GONE_TEXT}` } : { tone: "ok", text: "Có audio" };
  }
  if (c.gone) return { tone: "warn", text: GONE_TEXT };
  return { tone: "none", text: "Chưa có audio" };
}

/** "Chương 2: Quán trọ"; the number is added only when the title does not already start with one. */
export function chapterHeading(position: number, title: string): string {
  return /^chương\s+\d/iu.test(title.normalize("NFC").trim()) ? title : `Chương ${position}: ${title}`;
}

/** The length column of a chapter row ("12:35"); null unless the chapter has audio (current or outdated) with a known length. */
export function chapterLength(c: Pick<StoryChapter, "state" | "durationS">): string | null {
  return (c.state === "co-audio" || c.state === "lech") && c.durationS !== null ? clockTime(c.durationS) : null;
}

/** The status text of the reader drawer: "Có audio" gets its length, "Có audio · 12:35". */
export function drawerStatusText(c: Pick<StoryChapter, "state" | "durationS">, status: ChapterStatusView): string {
  const len = chapterLength(c);
  return len && c.state === "co-audio" && status.text.startsWith("Có audio") ? status.text.replace("Có audio", `Có audio · ${len}`) : status.text;
}

/** The stories of a job, in one line. */
export function storiesLabel(stories: { name: string }[]): string {
  if (stories.length === 0) return "(truyện đã xoá)";
  return stories.length === 1 ? stories[0]!.name : `${stories[0]!.name} và ${stories.length - 1} truyện khác`;
}

/** On how many pages the ticked chapters are (`positions`: id → position of those seen); 0 when one was never seen. */
export function selectionPages(ids: Set<number>, positions: Map<number, number>, size: number): number {
  const pages = new Set<number>();
  for (const id of ids) {
    const position = positions.get(id);
    if (position === undefined) return 0;
    pages.add(Math.ceil(position / size));
  }
  return pages.size;
}

// ---- sync with the source (phase 6b) ----

type CheckSummary = import("../../core/library/chapter-fetch").CheckSummary;
type SyncSummary = import("../../core/library/chapter-fetch").SyncSummary;

/** The line under a source story's buttons: the last check (this session's summary when there is one). */
export function checkLine(s: { checkedAt: number | null; checkError: string | null; newChapters: number }, last: CheckSummary | null, clock: (ms: number) => string): string | null {
  const at = s.checkedAt === null ? null : clock(s.checkedAt);
  if (s.checkError) return `Lần kiểm${at ? ` ${at}` : ""} không xong: ${s.checkError}`;
  if (at === null) return null;
  if (!last) return `Đã kiểm ${at}${s.newChapters > 0 ? ` · +${s.newChapters} mới` : ""}`;
  const parts: string[] = [];
  if (last.added > 0) parts.push(`+${last.added} chương mới${last.addedLocked > 0 ? ` (${last.addedLocked} bị khoá)` : ""}`);
  if (last.unlocked > 0) parts.push(`${last.unlocked} chương hết khoá`);
  if (last.retitled > 0) parts.push(`${last.retitled} đổi tiêu đề`);
  if (last.gone > 0) parts.push(`${last.gone} chương không còn ở nguồn`);
  if (last.back > 0) parts.push(`${last.back} chương có lại ở nguồn`);
  if (last.reordered) parts.push("nguồn đổi thứ tự chương");
  return `Đã kiểm ${at}: ${parts.length ? parts.join(", ") : "không có gì mới"}`;
}

/** What a finished sync says: the parts that are not zero. */
export function syncLine(r: SyncSummary): string {
  const parts: string[] = [];
  if (r.updated > 0) parts.push(`${r.updated} cập nhật${r.outdatedAudio > 0 ? ` (${r.outdatedAudio} audio lệch)` : ""}`);
  if (r.conflicts > 0) parts.push(`${r.conflicts} khác nguồn`);
  if (r.same > 0) parts.push(`${r.same} giống hệt`);
  if (r.locked > 0) parts.push(`${r.locked} nay bị khoá ở nguồn, giữ bản đã có`);
  if (r.failed > 0) parts.push(`${r.failed} lỗi`);
  return `Đồng bộ ${r.total} chương: ${parts.join(", ")}`;
}

/** The question before a sync: how many chapters and about how long (the reading is one chapter a second). */
export const syncAsk = (p: { chapters: number; seconds: number }): string => `Đồng bộ ${p.chapters.toLocaleString("vi-VN")} chương, khoảng ${Math.max(1, Math.ceil(p.seconds / 60))} phút?`;

/** What a running check or sync says (Jobs screen and story screen); null for the other phases. */
export function sourceWorkText(d: { phase: string; page?: number; pages?: number; done?: number; total?: number }): string | null {
  if (d.phase === "check") return d.pages ? `Kiểm mục lục ${d.page ?? 0}/${d.pages}` : "Kiểm mục lục";
  if (d.phase === "sync") return `Đồng bộ ${d.done ?? 0}/${d.total ?? 0}`;
  return null;
}

type StopKind = import("../../core/library/source-stop").StopKind;
type DownloadStatus = import("../../shared/ipc").DownloadStatus;

/** What `fetchLine` needs of a story (`storyInfo`). */
export type FetchLineStory = {
  paused: boolean;
  tocDone: boolean;
  tocNext: number | null;
  tocPages: number | null;
  fetchError: string | null;
  fetchCounts: { total: number; fetched: number; waiting: number };
  sourceStop: { kind: StopKind; message: string; retryAt: number | null } | null;
  checkWanted: boolean;
  selectedPending: number;
};

/** The status block of a source story: what it does, why it stopped, and its one button. */
export type FetchLine = { tone: "run" | "wait" | "paused" | "error"; text: string; action: "pause" | "resume" };

/** Why the background work leaves a source alone. */
export function stopText(stop: { kind: StopKind; message: string; retryAt: number | null }, sourceName: string, clock: (ms: number) => string): string {
  if (stop.kind === "limited") return `${sourceName} giới hạn lượt tải${stop.retryAt !== null ? ` · nên thử lại sau ${clock(stop.retryAt)}` : ""}`;
  if (stop.kind === "network") return `Mất kết nối tới ${sourceName}`;
  if (stop.kind === "refused") return `${sourceName} từ chối n2a`;
  if (stop.kind === "broken") return brokenText(stop.message, sourceName);
  return stop.message;
}

/** The stop row keeps only the message: the HTTP status is read back from its "(HTTP 503)". */
function brokenText(message: string, sourceName: string): string {
  const status = /HTTP (\d{3})/.exec(message)?.[1];
  return `${sourceName} đang hỏng${status ? ` (HTTP ${status})` : ""}`;
}

// ---- source limits and blocks (spec 2026-12-31-proxy-nguon-truyen) ----
type BlockView = import("../../shared/ipc").BlockView;
type FaultKind = import("../../core/sources/history").FaultKind;
type LimitField = import("../../core/sources/limits").LimitField;
type SourceLimit = import("../../core/sources/limits").SourceLimit;

/** One item of `api.sourceStops()`. */
export type SourceStopView = { source: string; name: string; kind: StopKind; message: string; retryAt: number | null; waitingChecks: number; block: BlockView | null };
export type NoticeAction = "apply" | "edit" | "keep" | "pick-proxy";

/** The small line of a source that left an IP for another one; the downloads go on. */
export function switchedText(e: { name: string; from: string; to: string; kind: FaultKind }): string {
  if (e.kind === "limited" || e.kind === "refused") return `${e.name} chặn ${ipText(e.from)}, chuyển sang ${e.to}`;
  return `Không kết nối được qua ${e.from === "home" ? "IP nhà" : e.from}, chuyển sang ${e.to}`;
}

/**
 * The notice of a stopped source: what stopped it, the last block with its suggestion, when an IP is free again, and
 * its buttons. `apply` only with a suggestion to set a number, `pick-proxy` only when the source uses a fixed proxy.
 */
export function blockedNotice(
  stop: SourceStopView,
  /** `inSettings`: the source's own row there already shows its suggestion and limits, so the notice leaves them out. */
  o: { limit: SourceLimit; ipCount: number; canPickProxy: boolean; inSettings?: boolean },
  clock: (ms: number) => string,
): { title: string; lines: string[]; actions: NoticeAction[] } {
  const again = stop.retryAt !== null ? [`IP sớm nhất dùng lại được lúc ${clock(stop.retryAt)}.`] : [];
  if (stop.kind === "proxy") return { title: stop.message, lines: again, actions: o.canPickProxy ? ["keep", "pick-proxy"] : ["keep"] };
  if (stop.kind !== "limited" && stop.kind !== "refused") return { title: stopText(stop, stop.name, clock), lines: [], actions: ["keep"] };
  const b = stop.block;
  // Blocked at home (a table of contents, Discover): the proxies are not what stopped it.
  const home = b?.ip === "home";
  const who = o.ipCount > 1 && !home ? `cả ${o.ipCount} IP đều bị chặn` : `${ipText(b?.ip ?? "home")} bị chặn`;
  const lines: string[] = [];
  if (b) {
    const hour = b.suggestion?.kind === "set" && b.suggestion.field === "perHour";
    lines.push(`Gần nhất: ${ipText(b.ip)} (HTTP ${b.status}), sau ${hour ? b.h : b.m} lượt trong 1 ${hour ? "giờ" : "phút"}.`);
    const text = suggestionText(b, o.limit, o.ipCount, clock);
    if (text && !o.inSettings) lines.push(text);
  }
  lines.push(...again);
  const actions: NoticeAction[] = [];
  if (!o.inSettings) {
    if (b?.suggestion?.kind === "set") actions.push("apply");
    actions.push("edit");
  }
  actions.push("keep");
  if (o.canPickProxy && !home) actions.push("pick-proxy");
  return { title: `Đã dừng tải từ ${stop.name}: ${who}`, lines, actions };
}

// ---- the proxy list in Settings (spec 2026-12-31-proxy-nguon-truyen, "Màn hình") ----
export type ProxyRowView = import("../../core/proxy/pool").ProxyRow;
type ProxyMode = import("../../core/sources/config").ProxyMode;
type ProxyUse = import("../../core/sources/config").ProxyUse;
type BadLine = import("../../core/proxy/parse").BadLine;

const CHECK_FAIL: Record<"same-ip" | "bad-answer", string> = { "same-ip": "Không đổi được IP", "bad-answer": "Trả lời lạ" };
const seconds = (ms: number) => `${(ms / 1000).toFixed(1).replace(".", ",")} giây`;

/**
 * One line of the list: its last check (`ok` = passed, `off` = failed or never checked, `busy` = checking now) and one
 * fault line per source that cannot use it now (a 407 once: it holds for every source until the line is edited).
 */
export function proxyRowText(r: ProxyRowView, clock: (ms: number) => string, names: Record<string, string> = {}): { tone: "ok" | "off" | "busy"; text: string; faults: string[] } {
  const faults: string[] = [];
  for (const f of r.faults) {
    const line = f.kind === "auth"
      ? `${FAULT_NAME.auth}, sửa dòng này để dùng lại`
      : `${names[f.source] ?? f.source}: ${FAULT_NAME[f.kind]}${f.until === null ? "" : `, dùng lại lúc ${clock(f.until)}`}`;
    if (!faults.includes(line)) faults.push(line);
  }
  const c = r.check;
  if (c === "checking") return { tone: "busy", text: "đang kiểm…", faults };
  if (c === "unchecked") return { tone: "off", text: "chưa kiểm", faults };
  if (c.ok) return { tone: "ok", text: ["khả dụng", c.country, seconds(c.ms)].filter(Boolean).join(" · "), faults };
  const why = c.kind === "same-ip" || c.kind === "bad-answer" ? CHECK_FAIL[c.kind] : FAULT_NAME[c.kind];
  return { tone: "off", text: `không khả dụng · ${why} · ${clock(c.at)}`, faults };
}

/** "24 sẵn sàng · 3 bị chặn · 11 hỏng" */
export const proxyCountText = (c: { ready: number; blocked: number; dead: number }): string => `${c.ready} sẵn sàng · ${c.blocked} bị chặn · ${c.dead} hỏng`;

/** A refused line of the list or of a paste, by its line number. */
export const proxyBadText = (b: BadLine): string => `Dòng ${b.lineNo}: ${b.shown} (${b.why})`;

/** When the first fault still shown ends (the screen reloads then, so the line goes away), or null. */
export function nextFaultEnd(rows: ProxyRowView[], now: number): number | null {
  let next: number | null = null;
  for (const r of rows) for (const f of r.faults) if (f.until !== null && f.until > now && (next === null || f.until < next)) next = f.until;
  return next;
}

/** The uses a source with "Dùng proxy" on may send through the list, in the order of Settings > Proxy. */
export const PROXY_USE_ROWS: { id: ProxyUse; label: string; note: string }[] = [
  { id: "discover", label: "Discover", note: "Tìm kiếm, đề xuất, trang truyện và ảnh bìa." },
  { id: "toc", label: "Tải mục lục", note: "Cả khi kiểm chương mới." },
  { id: "chapters", label: "Tải chương", note: "Cả khi đồng bộ nội dung." },
];

/** The line under "Dùng proxy" of a source: what goes through the list and what leaves from home. */
export function sourceProxyText(on: boolean, use: Record<ProxyUse, boolean>): string {
  const names = (want: boolean) => PROXY_USE_ROWS.filter((r) => use[r.id] === want).map((r) => (r.id === "discover" ? r.label : r.label.toLowerCase())).join(", ");
  if (!on) return "Gọi thẳng từ IP của bạn.";
  if (names(true) === "") return "Chưa việc nào đi qua proxy (chọn trong mục Proxy), đang gọi thẳng từ IP của bạn.";
  return `Qua proxy: ${names(true)}.${names(false) ? ` Gọi thẳng: ${names(false)}.` : ""}`;
}

/** "Chọn proxy khác" of a stopped source: only when it goes through the proxy list in Cố định. */
export const canPickProxy = (proxyOn: boolean, mode: ProxyMode | undefined): boolean => proxyOn && mode === "fixed";

const rangeText = (f: LimitField) => `Từ 1 đến ${LIMIT_MAX[f].toLocaleString("vi-VN")}`;

/** A limit box of Settings: empty = no limit; "6.000" is read as 6000; anything else says the range at the box. */
export function limitInput(field: LimitField, text: string): { value: number | null } | { error: string } {
  const t = text.trim();
  if (t === "") return { value: null };
  if (!/^\d+$|^\d{1,3}(\.\d{3})+$/.test(t)) return { error: rangeText(field) };
  const n = Number(t.replace(/\./g, ""));
  return n >= 1 && n <= LIMIT_MAX[field] ? { value: n } : { error: rangeText(field) };
}

/** The "đoạn cùng lúc" box of a TTS provider: a whole number from 1 to `max`. */
export function parallelInput(text: string, max: number): { value: number } | { error: string } {
  const t = text.trim();
  const n = Number(t);
  return /^\d+$/.test(t) && n >= 1 && n <= max ? { value: n } : { error: `Từ 1 đến ${max}` };
}

/** "Mục lục 3/12 trang · Nội dung 37/150 chương"; no toc part once it is done, no page count when unknown. */
export function fetchProgress(s: FetchLineStory): string {
  const c = s.fetchCounts;
  const text = `Nội dung ${c.fetched}/${c.total} chương`;
  if (s.tocDone) return text;
  const toc = s.tocPages === null ? "Mục lục chưa tải xong" : `Mục lục ${Math.max(0, (s.tocNext ?? 1) - 1)}/${s.tocPages} trang`;
  return `${toc} · ${text}`;
}

/** null = nothing left to do: the line of the last check is shown instead. */
export function fetchLine(s: FetchLineStory, d: DownloadStatus | undefined, sourceName: string, clock: (ms: number) => string): FetchLine | null {
  // The user asked for these after the pause: they run even while the story is paused.
  const asked = s.checkWanted || s.selectedPending > 0;
  const work = asked || !s.tocDone || s.fetchCounts.waiting > 0;
  if (d && !s.fetchError && !s.sourceStop) {
    if (d.wait) return { tone: "wait", text: waitText(d.wait, clock), action: "pause" };
    return { tone: "run", text: runningText(s, d), action: "pause" };
  }
  if (s.paused) {
    if (asked && !s.sourceStop && !s.fetchError) return { tone: "wait", text: "Đang chờ tới lượt", action: "pause" };
    return { tone: "paused", text: `Đã dừng · ${work ? fetchProgress(s) : "không tự kiểm và không tải chương mới"}`, action: "resume" };
  }
  if (s.fetchError) return { tone: "error", text: s.fetchError, action: "resume" };
  if (!work) return null;
  if (s.sourceStop) return { tone: "error", text: stopText(s.sourceStop, sourceName, clock), action: "resume" };
  return { tone: "wait", text: "Đang chờ tới lượt", action: "pause" };
}

function runningText(s: FetchLineStory, d: DownloadStatus): string {
  const work = sourceWorkText(d);
  if (work) return `Đang ${work.charAt(0).toLowerCase()}${work.slice(1)}`;
  if (d.phase === "toc") {
    const pages = d.pages ?? s.tocPages;
    return `Đang tải mục lục${pages ? ` ${d.page ?? Math.max(0, (s.tocNext ?? 1) - 1)}/${pages}` : ""}`;
  }
  const c = d.counts;
  return `Đang tải chương ${Math.min(c.total, c.total - c.waiting + 1)}/${c.total}`;
}

type Wait = NonNullable<DownloadStatus["wait"]>;

/** A download held by the source's limit, or by the proxy check: "Đã đạt giới hạn tải, tiếp tục lúc 10:52". */
export const waitText = (w: Wait, clock: (ms: number) => string): string =>
  w.why === "limit" ? `Đã đạt giới hạn tải, tiếp tục lúc ${clock(w.until)}` : "Đang kiểm proxy…";

/** The same, inside a line of the Jobs screen. */
export const waitNote = (w: Wait, clock: (ms: number) => string): string => {
  const t = waitText(w, clock);
  return t.charAt(0).toLowerCase() + t.slice(1);
};

/** What "Tải nội dung" says: how many chapters wait to download, and how many were left out. */
export function downloadQueuedMessage(r: { queued: number; skipped: number }): string {
  return `Đã đưa ${r.queued} chương vào hàng chờ tải.${r.skipped > 0 ? ` Bỏ qua ${r.skipped} chương đã có nội dung hoặc không lấy từ nguồn.` : ""}`;
}

/** The "Đang dừng" badge of a library card: the story is paused by the user or stopped by an error. */
export function stoppedBadge(line: FetchLine | null): Badge | null {
  if (line?.tone === "paused") return { tone: "warn", text: "Đang dừng" };
  if (line?.tone === "error") return { tone: "err", text: "Đang dừng" };
  return null;
}

/** What an asset row says about its state (the ready one shows no reason, a failed one shows why). */
export function assetStateLabel(a: { state: string; progress: number | null; error: string | null }): string {
  if (a.state === "cho") return "Đang chờ";
  if (a.state === "dang-xu-ly") return a.progress === null ? "Đang chuẩn hoá" : `Đang chuẩn hoá ${Math.round(a.progress * 100)}%`;
  if (a.state === "san-sang") return "Sẵn sàng";
  return `Lỗi: ${a.error ?? "không rõ"}`;
}

/** Seconds as "3:05" or "4:12:00". */
export function formatDuration(s: number): string {
  const t = Math.max(0, Math.round(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}

// ---- composed videos (phase 7a) ----

/** Chapter positions as "7, 12, 18–20" (consecutive ones become a range). */
export function chapterRuns(positions: number[]): string {
  const sorted = [...new Set(positions)].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j++;
    out.push(j > i ? `${sorted[i]}–${sorted[j]}` : String(sorted[i]));
    i = j + 1;
  }
  return out.join(", ");
}

/** The create button of the video dialog: it says how many chapters without text are left out. */
export const videoButtonLabel = (skipped: number): string => (skipped > 0 ? `Tạo video (bỏ qua ${skipped} chương)` : "Tạo video");

/** Progress of a video job by duration: "1:12:05 / 4:12:00". */
export const videoProgressLabel = (doneMs: number, totalMs: number): string => `${formatDuration(doneMs / 1000)} / ${formatDuration(totalMs / 1000)}`;

/** A rough length for the video dialog: "≈ 4 giờ 12 phút", "≈ 3 phút" (never under a minute). */
export function approxDuration(s: number): string {
  const min = Math.max(1, Math.round(s / 60));
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `≈ ${m} phút`;
  return m === 0 ? `≈ ${h} giờ` : `≈ ${h} giờ ${m} phút`;
}

/** Why the chosen assets of the video dialog are not all usable yet (deleted, then failed, then still preparing); null when all are ready. */
export function assetHint(chosen: number[], assets: { id: number; state: string }[]): string | null {
  const byId = new Map(assets.map((a) => [a.id, a.state]));
  const states = chosen.map((id) => byId.get(id));
  if (states.some((s) => s === undefined)) return "Có tài nguyên đã bị xoá khỏi kho. Bỏ nó khỏi danh sách.";
  if (states.some((s) => s === "loi")) return "Có tài nguyên bị lỗi. Bỏ nó khỏi danh sách hoặc thử lại trong tab Tài nguyên.";
  if (states.some((s) => s !== "san-sang")) return "Đang chờ tài nguyên chuẩn hoá xong.";
  return null;
}

// ---- "Làm sạch" dialog ----
export type FixScope = "here" | "truyen" | "nguon" | "chung";

/** What "Sửa"/"Cắt" sends: a hand edit at one place, or a rule for the story or the whole source. */
export function fixRequest(
  g: { kind: IssueKind; phrase: string },
  value: string,
  scope: FixScope,
): { here: true; replacement: string } | { here: false; scope: "truyen" | "nguon" | "chung"; kind: RuleKind; pattern: string; replacement: string } {
  const v = value.trim();
  if (g.kind === "rac") return scope === "here" ? { here: true, replacement: "" } : { here: false, scope, kind: "cat", pattern: cutPattern(v), replacement: "" };
  if (scope === "here") return { here: true, replacement: v };
  // A masked word typed back in full is a "che" rule (the true phrase); anything else replaces the phrase as it stands.
  if (g.kind === "che" && fitsExact(g.phrase, v)) return { here: false, scope, kind: "che", pattern: v, replacement: "" };
  return { here: false, scope, kind: "thay", pattern: g.phrase, replacement: v };
}

/** The three choices of a story's switch: follow the shared one (shown with its value), or force on/off. */
export function switchOptions(globalOn: boolean): { value: "" | "on" | "off"; label: string }[] {
  return [
    { value: "", label: `Theo chung (${globalOn ? "Bật" : "Tắt"})` },
    { value: "on", label: "Bật" },
    { value: "off", label: "Tắt" },
  ];
}

/** "3 chỗ · chương 12, 31": how many places, and the first chapters (at most 5, each once). */
export function placesLabel(count: number, positions: number[]): string {
  const uniq = [...new Set(positions)];
  const shown = uniq.slice(0, 5).join(", ");
  return `${count} chỗ · chương ${shown}${uniq.length > 5 ? "…" : ""}`;
}

/** A pause typed in seconds ("0,45", "0.45", ".5") -> whole milliseconds within 100..3000, else null. */
export function parseSeconds(text: string): number | null {
  const t = text.trim().replace(",", ".");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const ms = Math.round(Number(t) * 1000);
  return ms >= 100 && ms <= 3000 ? ms : null;
}

/** Milliseconds as seconds with a decimal comma: 450 -> "0,45", 1000 -> "1". */
export function secondsText(ms: number): string {
  return String(ms / 1000).replace(".", ",");
}

/** Labels of the five reading switches; `off` explains what happens when one is turned off. */
export const SWITCH_LABELS: Record<SwitchId, { label: string; off: string }> = {
  cat: { label: "Cắt watermark", off: "Tắt: câu quảng cáo của trang nguồn được đọc thành tiếng." },
  che: { label: "Sửa chữ bị che", off: "Tắt: chữ có dấu * được gửi đọc nguyên văn." },
  dots: { label: 'Bỏ dòng chỉ có "..."', off: "Tắt: dòng đó thành chỗ ngắt cảnh, nghỉ dài." },
  colon: { label: 'Nối dòng sau dấu ":"', off: "Tắt: nghỉ lâu hơn trước lời thoại." },
  lines: { label: "Nối dòng bị ngắt giữa câu", off: "Tắt: mỗi dòng của file là một đoạn." },
};

/** The question before a shared change that touches the reading of `stories` stories. */
export function impactQuestion(stories: number): string {
  return `Áp dụng cho ${stories} truyện. Chương nào đổi bản đọc sẽ có audio cũ bị "lệch". Tiếp tục?`;
}

export type MenuMode = "docked" | "hidden" | "over";

/** How the side menu shows: the user's own choice only counts while the window is wide; a narrow window hides it unless it was popped open. */
export function menuMode(p: { narrow: boolean; userHidden: boolean; popped: boolean }): MenuMode {
  if (p.narrow) return p.popped ? "over" : "hidden";
  return p.userHidden ? "hidden" : "docked";
}

// ---- AI rule proposals (spec 2026-12-30-ai-de-xuat-quy-tac) ----

/** The question before the AI calls of a run. */
export function sendQuestion(p: { phrases: number; calls: number; provider: string }): string {
  return `Gửi ${p.phrases} cụm kèm câu trích tới ${p.provider} trong ${p.calls} lượt gọi?`;
}

/** "214 chỗ, 87 chương": where a proposed phrase is found. */
export function proposalPlaces(p: { count: number; chapters: number }): string {
  return `${p.count} chỗ, ${p.chapters} chương`;
}

/** What the user did to one proposal: the replacement text and whether it is picked. */
export type ProposalDraft = { value: string; on: boolean };

/** Drafts after a reload: what the user changed stays, new items get their default, gone items leave. */
export function mergeDrafts(old: Record<string, ProposalDraft>, pending: Proposal[]): Record<string, ProposalDraft> {
  const next: Record<string, ProposalDraft> = {};
  let same = Object.keys(old).length === pending.length;
  for (const p of pending) {
    const d = old[p.key];
    if (d) next[p.key] = d;
    else {
      next[p.key] = { value: p.value, on: p.preselect };
      same = false;
    }
  }
  return same ? old : next;
}

/** After "Thêm": `picked` items left the list, `added` of them became new rules (the others the story already had). */
export function addedNote(picked: number, added: number): string {
  if (added === 0) return `Truyện đã có sẵn quy tắc cho ${picked} mục này.`;
  if (added === picked) return `Đã thêm ${added} quy tắc.`;
  return `Đã thêm ${added} quy tắc. ${picked - added} mục đã có sẵn quy tắc.`;
}

/** Why the "AI đề xuất" tab has no text provider to ask. */
export const providerIssueNote = (issue: "none" | "many"): string =>
  issue === "many" ? 'Có nhiều provider văn bản. Vào Cài đặt và bấm "Dùng cho văn bản" ở một provider.' : "Chưa có provider văn bản.";
