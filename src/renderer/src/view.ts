// Pure view helpers (no React, no IPC): labels, tones and ratios for the renderer. Tested in view.test.ts.
export type Tone = "ok" | "warn" | "err" | "run" | "none";
export type Badge = { tone: Tone; text: string };

/** What the user sees for each provider; a name not in the list (a provider added later) shows as itself. */
const PROVIDER_LABEL: Record<string, string> = { edge: "Edge", azure: "Azure AI Speech", google: "Google Cloud TTS", openai: "OpenAI TTS" };
export const providerLabel = (name: string): string => PROVIDER_LABEL[name] ?? name;

/** "Google Cloud TTS · vi-VN-Neural2-A": how a (provider, voice) pair reads on screen. */
export const voiceLabel = (provider: string, voice: string): string => `${providerLabel(provider)} · ${voice}`;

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

export function queueView(q: QueueStatus, nameOf: (slug: string) => string, clock: (ms: number) => string): QueueView {
  const none = { progress: null, ratio: null, jobId: null };
  // "tay" = paused by hand; any other reason is the provider whose service stopped answering.
  if (q.paused && q.pauseReason && q.pauseReason !== "tay")
    return { tone: "warn", title: "Hàng chờ đã dừng", detail: `Không gửi được tới ${providerLabel(q.pauseReason)}. Kiểm tra mạng rồi bấm Tiếp tục.`, ...none };
  if (q.paused) return { tone: "paused", title: "Hàng chờ đang tạm dừng", detail: null, ...none };
  const cur = q.current;
  const curText = cur ? `${nameOf(cur.story)} · ${cur.chapter}` : null;
  const run = cur ? { progress: `đoạn ${cur.done}/${cur.total} · job #${cur.jobId}`, ratio: ratio(cur.done, cur.total), jobId: cur.jobId } : none;
  if (q.runner?.name === "cli") {
    const since = `từ ${clock(q.runner.since)}`;
    return { tone: "run", title: "CLI đang chuyển thể", detail: curText ? `${since} · ${curText}` : since, ...run };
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
export function providerStatus(p: { name: string; configured: boolean }, lastTest: "ok" | "fail" | undefined): Badge {
  if (p.name === "edge") return { tone: "ok", text: "Sẵn sàng" };
  if (!p.configured) return { tone: "none", text: "Chưa cấu hình" };
  if (lastTest === "fail") return { tone: "err", text: "Lỗi kết nối" };
  return { tone: "ok", text: "Đã cấu hình" };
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
