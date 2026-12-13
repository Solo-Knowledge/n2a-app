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

export const REASON: Record<string, string> = { "noi-dung": "nội dung", "giong-toc-do": "giọng/tốc độ", nen: "nền" };
export const JOB_STATUS: Record<string, string> = {
  cho: "chờ",
  "dang-chay": "đang chạy",
  "tam-dung": "tạm dừng",
  xong: "xong",
  "xong-co-loi": "xong, có lỗi",
  "da-huy": "đã huỷ",
};
export const ITEM_STATUS: Record<string, string> = { cho: "chờ", "dang-lam": "đang làm", xong: "xong", loi: "lỗi", "bo-qua": "bỏ qua" };
export const JOB_TONE: Record<string, Tone> = { cho: "none", "dang-chay": "run", "tam-dung": "warn", xong: "ok", "xong-co-loi": "err", "da-huy": "none" };
export const ITEM_TONE: Record<string, Tone> = { cho: "none", "dang-lam": "run", xong: "ok", loi: "err", "bo-qua": "warn" };

const ratio = (a: number, b: number) => (b > 0 ? a / b : 0);

/** The badge for a chapter's kept voice (spec 2026-12-04-file-tam-giu-lai 5.8), shown beside the video badge. */
export function audioBadge(c: { audio: string; audioExpiresAt: number | null }, now: number): Badge {
  switch (c.audio) {
    case "san-sang": {
      if (c.audioExpiresAt === null) return { tone: "ok", text: "Có âm thanh" };
      const hours = (c.audioExpiresAt - now) / 3_600_000;
      return { tone: "ok", text: hours < 1 ? "Có âm thanh · sắp hết hạn" : `Có âm thanh · còn ~${Math.ceil(hours)} giờ` };
    }
    case "mot-phan":
      return { tone: "warn", text: "Âm thanh chưa đủ" };
    case "dang-xu-ly":
      return { tone: "run", text: "Đang xử lý" };
    default:
      return { tone: "none", text: "Cần tạo TTS mới" };
  }
}

export function videoBadge(c: { state: string; reasons: string[]; notes: string[] }): Badge {
  const notes = c.notes.length ? ` (${c.notes.join(", ")})` : "";
  switch (c.state) {
    case "co-video":
      return { tone: "ok", text: `Có video${notes}` };
    case "lech":
      return { tone: "warn", text: `Lệch: ${c.reasons.map((r) => REASON[r] ?? r).join(", ")}${notes}` };
    case "mat-file":
      return { tone: "warn", text: `Mất file video${notes}` };
    default:
      return { tone: "none", text: `Chưa có video${notes}` };
  }
}

export function jobBadge(j: { jobId: number; status: string; done: number; total: number; error: string | null } | null): Badge | null {
  if (!j) return null;
  if (j.status === "cho") return { tone: "none", text: `Chờ ở job #${j.jobId}` };
  if (j.status === "dang-lam") return { tone: "run", text: `Job #${j.jobId} · đoạn ${j.done}/${j.total}` };
  if (j.status === "loi") return { tone: "err", text: `Lỗi ở job #${j.jobId}${j.error ? `: ${j.error}` : ""}` };
  return { tone: "none", text: `Job #${j.jobId}` };
}

export function storyStats(chapters: { state: string; job: { status: string } | null }[]): { outdated: number; failed: number } {
  return {
    outdated: chapters.filter((c) => c.state === "lech" || c.state === "mat-file").length,
    failed: chapters.filter((c) => c.job?.status === "loi").length,
  };
}

export function cardFacts(s: { slug: string; chapters: number; withVideo: number; outdated: number }, runningSlug: string | null) {
  return { ratio: ratio(s.withVideo, s.chapters), full: s.chapters > 0 && s.withVideo === s.chapters, running: runningSlug !== null && s.slug === runningSlug };
}

export function jobsHeadline(jobs: { status: string }[]): string {
  const running = jobs.filter((j) => j.status === "dang-chay").length;
  const waiting = jobs.filter((j) => j.status === "cho").length;
  return [running && `${running} đang chạy`, waiting && `${waiting} đang chờ`].filter(Boolean).join(", ");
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
  if (cur) return { tone: "run", title: "Đang chuyển thể", detail: curText, ...run };
  if (q.pendingJobs > 0) return { tone: "idle", title: `${q.pendingJobs} job đang chờ`, detail: null, ...none };
  return { tone: "idle", title: "Hàng chờ trống.", detail: null, ...none };
}

/** State of a "select all" checkbox over `total` ticks; "some" is shown with `indeterminate`. */
export function selectAllState(checked: number, total: number): "all" | "none" | "some" {
  if (total === 0 || checked <= 0) return "none";
  return checked >= total ? "all" : "some";
}

/** The pill of a provider row. `lastTest` is the latest connection test of this session (never saved). */
export function providerStatus(p: { builtin: boolean }, lastTest: "ok" | "fail" | undefined): Badge {
  if (p.builtin) return { tone: "ok", text: "Sẵn sàng" };
  if (lastTest === "fail") return { tone: "err", text: "Lỗi kết nối" };
  return { tone: "ok", text: "Đã cấu hình" };
}

/** The AI feature a group of providers serves in Settings, and the text of its star button; null for TTS. */
export function aiUse(kind: string): { slot: "coverImage" | "summaryText"; label: string } | null {
  if (kind === "image") return { slot: "coverImage", label: "Dùng cho ảnh bìa" };
  if (kind === "text") return { slot: "summaryText", label: "Dùng để tóm tắt" };
  return null;
}

/** A line under an AI provider group when several exist and none is chosen (the feature then fails until one is). */
export function aiGroupNote(providers: { kind: string; usedFor: string | null }[], kind: "image" | "text"): string | null {
  const group = providers.filter((p) => p.kind === kind);
  if (group.length < 2 || group.some((p) => p.usedFor !== null)) return null;
  return kind === "image"
    ? "Chưa chọn provider dùng cho ảnh bìa: tạo ảnh bìa sẽ báo lỗi cho tới khi chọn."
    : "Chưa chọn provider dùng để tóm tắt: nút Tóm tắt sẽ báo lỗi cho tới khi chọn.";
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

/** The image shown under "Nền video": a file just picked, else the thumbnail when the background follows it, else the saved background. */
export function backgroundPreview(o: { picked: string | null; fromThumb: boolean; thumb: string | null; saved: string | null }): string | null {
  return o.picked ?? (o.fromThumb ? o.thumb : null) ?? o.saved;
}

/**
 * The background preview of the story dialog, from its raw state. The background follows the thumbnail when the box is
 * ticked, or when a new story has no background of its own. A thumbnail that is picked but cannot be read shows nothing
 * (never the old image); a picked background shows its own preview whatever the box says.
 */
export function backgroundShown(o: {
  story: boolean;
  bg: string | undefined;
  thumb: string | undefined;
  bgFromThumb: boolean;
  pickedBg: string | null;
  thumbShown: string | null;
  savedBg: string | null;
}): string | null {
  const follows = o.bgFromThumb || (!o.story && !o.bg);
  if (o.bg) return o.pickedBg;
  if (follows && o.thumb && !o.thumbShown) return null;
  return backgroundPreview({ picked: o.pickedBg, fromThumb: follows, thumb: o.thumbShown, saved: o.savedBg });
}

/** The fields the story dialog sends when saving an existing story (the voice pair goes whole: null = follow the default). */
export function storyPatch(f: {
  name: string;
  url: string;
  desc: string;
  thumb: string | undefined;
  bg: string | undefined;
  bgFromThumb: boolean;
  savedBgFromThumb: boolean;
  thumbChanged: boolean;
  pair: { provider: string; voice: string } | null;
  rate: number | null;
}) {
  return {
    name: f.name,
    sourceUrl: f.url,
    description: f.desc,
    thumbnail: f.thumb,
    background: f.bg,
    backgroundFromThumbnail: bgFromThumbSend({ saved: f.savedBgFromThumb, checked: f.bgFromThumb, thumbChanged: f.thumbChanged }),
    provider: f.pair?.provider ?? null,
    voice: f.pair?.voice ?? null,
    rate: f.rate,
  };
}

/** The arguments of `previewStory`: the voice triple only when it differs from the saved one; `background` when a file is picked or the story starts following its thumbnail. */
export function previewArgs(
  patch: { provider: string | null; voice: string | null; rate: number | null; backgroundFromThumbnail: boolean | undefined },
  saved: { provider: string | null; voice: string | null; rate: number | null },
  bg: string | undefined,
): { provider?: string | null; voice?: string | null; rate?: number | null; background: boolean } {
  const same = patch.provider === saved.provider && patch.voice === saved.voice && patch.rate === saved.rate;
  const background = !!bg || patch.backgroundFromThumbnail === true;
  return same ? { background } : { provider: patch.provider, voice: patch.voice, rate: patch.rate, background };
}

/** How long `useLive` waits before reloading after an event (ms), or null to ignore it. `queue` events (progress) can be skipped by a screen that does not show them. */
export function liveDelay(e: { type: string }, o: { queue?: boolean } = {}): number | null {
  if (e.type !== "queue") return 100;
  return o.queue === false ? null : 500;
}

/**
 * What to send as `backgroundFromThumbnail`. Opening and saving a story that already follows its thumbnail sends nothing
 * (it would mark chapters out of date for no reason). A changed thumbnail under a checked box is sent explicitly: the background
 * only follows a new thumbnail by itself while the story has no video, so this keeps the result equal to the preview.
 * Unticking a box that was saved ticked sends `false` so the story stops following its thumbnail.
 */
export function bgFromThumbSend(o: { saved: boolean; checked: boolean; thumbChanged: boolean }): boolean | undefined {
  if (o.checked) return !o.saved || o.thumbChanged ? true : undefined;
  return o.saved ? false : undefined;
}

/** Whether saving will give the story a new thumbnail: a picked file, or a rename of a story whose thumbnail is drawn from its name. */
export function thumbWillChange(o: { picked: boolean; generated: boolean; oldName: string; newName: string }): boolean {
  return o.picked || (o.generated && o.newName.normalize("NFC").trim() !== o.oldName.normalize("NFC"));
}

/** The line under the "background follows the thumbnail" box when changing the thumbnail would also move the background of videos. */
export function bgHint(o: { checked: boolean; thumbChanged: boolean; videos: number }): string | null {
  if (!o.checked || !o.thumbChanged || o.videos <= 0) return null;
  return `Nền đang theo thumbnail nên đổi thumbnail cũng đổi nền và đánh dấu ${o.videos} chương lệch. Bỏ tick để giữ nền hiện tại.`;
}

/** Why the chapters in the save confirmation go out of date. */
export function lagReasons(o: { voice: boolean; background: boolean }): string {
  if (o.voice && o.background) return "vì đổi giọng hoặc tốc độ và đổi nền";
  if (o.voice) return "vì đổi giọng hoặc tốc độ";
  if (o.background) return "vì đổi nền";
  return "";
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
  bg: string | undefined;
  bgFromThumb: boolean;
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
    a.bg !== b.bg ||
    a.bgFromThumb !== b.bgFromThumb ||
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
