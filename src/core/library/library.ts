// The one operation layer used by the app (spec 3.0). Each method is a complete call:
// dedupe, auto job, file renames included. Results are plain objects (the app sends them to the renderer).
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import {
  AiNotConfigured,
  getImageProvider,
  getTextProvider,
  type ImageProvider,
  SUMMARY_MAX_CHARS,
  summaryPrompt,
  summarySource,
  type TextProvider,
  withSafeRetry,
} from "../ai/index";
import { FfmpegError, type FfmpegTools, isWebp, probeImage, webpToPng } from "../media/ffmpeg";
import { ProviderError, ProviderNotConfigured, TransientProviderError, UnknownProviderError, type TTSProvider } from "../providers/base";
import { HttpStatusError } from "../providers/http";
import type { TocEntry } from "../sources/types";
import { AUTO_AUDIO_CAP, type KnownChapter, planTailApply, planTocApply, type SyncDecision, syncDecision, tocTrustProblem } from "./source-sync";
import { cacheIdentity } from "../pipeline";
import { getProvider } from "../providers/index";
import { decodeText } from "../text/loader";
import { cleanText, splitParagraphs } from "../text/paragraphs";
import { autoSpeech, hasWords, mergeSpeech, speechLines } from "../text/speech";
import { effectiveRules, isScanned, scanChapter } from "./text-rules";
import { writeConfiguredLibrary } from "./config";
import { InputError, NotFound, ProcessingError } from "./errors";
import type { SourceStop, StopKind } from "./source-stop";
import { type JobFilter, jobGroup, type JobItemFilter, JOBS_PER_PAGE, jobScope } from "./job-page";
import { type ChapterFilter, checkPageSize, filterCounts, inFilter, isSelectable, isTickable, paginate, progressCounts, rangePreview } from "./story-page";
import { type AssetKind, assetDir, resetInterruptedAssets, sweepAssetParts } from "./assets";
import type { VideoMix } from "./video";
import { chapterFileName, deriveTitle, slugify, uniqueSlug, validateCustomSlug } from "./naming";
import { Db, openDb, type Row } from "./store";
import { normalizeStoredText } from "./stored-text";
import { renderThumbnail } from "./thumbnail";

export const DEFAULT_VOICE = "vi-VN-HoaiMyNeural";
export const UNFINISHED = ["cho", "dang-chay", "tam-dung"] as const;
export const HISTORY_LIMIT = 200;

export type LibraryOptions = {
  /** Only the process that owns asset prep (the app's main process) sets this: opening then resets rows left `dang-xu-ly` and removes `.part.*`. Default false. */
  resetAssets?: boolean;
  /** ffmpeg/ffprobe, needed to check images. */
  tools?: () => Promise<FfmpegTools>;
  /** Font file for the generated thumbnail. */
  fontPath?: string;
  /** Provider (by name) used to check voice codes. Default: `getProvider`, which reads the keys saved in config.json. */
  voiceProvider?: (name: string) => TTSProvider;
  /** Reads stdin when an input is "-". */
  readStdin?: () => Promise<Uint8Array>;
  now?: () => number;
  /** Replaceable file operations (tests simulate a file that cannot be renamed or deleted). */
  fsOps?: { rename?: (from: string, to: string) => Promise<void>; rm?: (path: string) => Promise<void>; mkdir?: (path: string) => Promise<void> };
  /** Lock owner name shown to other processes. */
  processName?: "app" | "other";
  /** Text provider for summaries. Default: `getTextProvider()` (the app passes its env). */
  textProvider?: () => TextProvider;
  /** Image provider for covers. Default: `getImageProvider()`. */
  imageProvider?: () => ImageProvider;
  /** First wait before a retry-safe summary retry (tests: 0). */
  aiBackoffMs?: number;
};

/** chapterStatus note for a co-audio chapter whose .srt is missing; the video preview reads it. */
export const NOTE_NO_SRT = "thiếu phụ đề";
export type ChapterState = "chua-co-audio" | "co-audio" | "lech" | "mat-file";
export type OutdatedReason = "noi-dung" | "giong-toc-do";
/** What is left of a chapter's voice: in a job, ready to re-render, partly there, or has to be made again. */
export type VoiceCacheState = "dang-xu-ly" | "san-sang" | "mot-phan" | "can-tao";
export type ChapterStatus = {
  id: number;
  position: number;
  title: string;
  sourceUrl: string | null;
  state: ChapterState;
  reasons: OutdatedReason[];
  notes: string[];
  audioFile: string | null;
  durationS: number | null;
  renamePending: boolean;
  voiceCache: VoiceCacheState;
  /** When the kept voice expires (for san-sang and mot-phan), else null. */
  voiceCacheExpiresAt: number | null;
  /** NULL = the chapter has text; otherwise why it has none yet (spec 6a 4.1). */
  fetch: FetchState | null;
  fetchError: string | null;
  /** `bi-khoa` that was deduced (a run of locked chapters), the page was never opened. */
  fetchInferred: boolean;
  /** The source no longer lists this chapter (`gone_at` set). */
  gone: boolean;
  /** The source text changed while the local text was edited (`conflict_hash` set). */
  conflict: boolean;
  /** The reading was edited by hand (`speech_hash` set). */
  speechEdited: boolean;
  /** Appeared at the source since the last time the user looked. */
  isNew: boolean;
};
export type FetchState = "chua-tai" | "bi-khoa" | "loi-tai";

const IMAGE_EXT = { mjpeg: "jpg", png: "png", gif: "gif" } as const;
type ImageInfo = NonNullable<Awaited<ReturnType<typeof probeImage>>>;
const sha256 = (b: string | Uint8Array) => createHash("sha256").update(b).digest("hex");

/** What the chapter's audio is made from: its text, plus the hand-edited reading when there is one. */
export const contentHash = (ch: Row): string =>
  ch.rules_hash != null
    ? sha256(`${ch.text_hash}\0${ch.speech_hash ?? ""}\0${ch.rules_hash}`)
    : ch.speech_hash == null
      ? (ch.text_hash as string)
      : sha256(`${ch.text_hash}\0${ch.speech_hash}`);

/** NFC, trimmed; blank = null (no description). */
export function normalizeDescription(d: string): string | null {
  const t = d.normalize("NFC").trim();
  return t === "" ? null : t;
}

export function normalizeRate(rate: number): number {
  if (!Number.isFinite(rate) || rate <= 0) throw new InputError("Tốc độ phải là số lớn hơn 0 (1.0 = bình thường).");
  return Math.round(rate * 100) / 100;
}

export type TocApplyResult = { added: number; retitled: number; gone: number; back: number; reordered: boolean; skippedAudio: number; renameWarnings: string[] };

export type WorkKind = "selected" | "check" | "download" | "tail" | "sync";

export class Library {
  readonly now: () => number;
  constructor(
    readonly root: string,
    readonly db: Db,
    readonly opts: LibraryOptions = {},
  ) {
    this.now = opts.now ?? Date.now;
  }

  close(): void {
    this.db.close();
  }

  // ---- paths ----
  storyDir = (slug: string) => join(this.root, slug);
  textPath = (slug: string, id: number) => join(this.root, slug, "text", `${id}.txt`);
  outDir = (slug: string) => join(this.root, slug, "out");
  videoDir = (slug: string) => join(this.root, slug, "video");
  workDir = (chapterId: number) => join(this.root, ".work", String(chapterId));
  assetDir = (kind: AssetKind) => assetDir(this, kind);

  /** The mp3 of a chapter, or null when it has none or the file is gone. */
  chapterAudioPath(id: number): string | null {
    const r = this.db.get("SELECT c.audio_file, s.slug FROM chapters c JOIN stories s ON s.id = c.story_id WHERE c.id = ?", id);
    if (!r || r.audio_file === null) return null;
    const path = join(this.outDir(r.slug as string), `${r.audio_file}.mp3`);
    return existsSync(path) ? path : null;
  }

  /** The story's out/ folder (where its .mp3 and .srt live), created if missing. Throws NotFound for an unknown story. */
  async ensureOutDir(slug: string): Promise<string> {
    const dir = this.outDir(this.storyRow(slug).slug as string);
    await mkdir(dir, { recursive: true });
    return dir;
  }

  /** The story's video/ folder (where composed videos live), created if missing. Throws NotFound for an unknown story. */
  async ensureVideoDir(slug: string): Promise<string> {
    const dir = this.videoDir(this.storyRow(slug).slug as string);
    await mkdir(dir, { recursive: true });
    return dir;
  }

  // ---- file operations (replaceable in tests) ----
  doRename(from: string, to: string): Promise<void> {
    return (this.opts.fsOps?.rename ?? rename)(from, to);
  }
  doMkdir(path: string): Promise<void> {
    return this.opts.fsOps?.mkdir ? this.opts.fsOps.mkdir(path) : mkdir(path, { recursive: true }).then(() => {});
  }
  doRm(path: string): Promise<void> {
    return (this.opts.fsOps?.rm ?? ((p: string) => rm(p, { force: true, recursive: true, maxRetries: 3, retryDelay: 100 })))(path);
  }

  // ---- lookups ----
  settingsRow(): Row {
    return this.db.get("SELECT * FROM settings WHERE id = 1")!;
  }
  storyRow(slug: string): Row {
    const r = this.db.get("SELECT * FROM stories WHERE slug = ?", slug);
    if (!r) throw new NotFound(`Không có truyện '${slug}'.`);
    return r;
  }
  storyById(id: number): Row {
    const r = this.db.get("SELECT * FROM stories WHERE id = ?", id);
    if (!r) throw new NotFound(`Không có truyện #${id}.`);
    return r;
  }
  chapterRow(id: number): Row {
    const r = this.db.get("SELECT * FROM chapters WHERE id = ?", id);
    if (!r) throw new NotFound(`Không có chương #${id}.`);
    return r;
  }

  effective(story: Row, defaults: Row = this.settingsRow()): { provider: string; voice: string; rate: number } {
    return {
      provider: story.provider ?? defaults.provider,
      voice: story.voice ?? defaults.voice,
      rate: story.rate ?? defaults.rate,
    };
  }

  /** Why the chapter's audio differs from the current content and settings (empty = in sync). */
  reasonsFor(ch: Row, story: Row, defaults: Row): OutdatedReason[] {
    if (ch.audio_file === null) return [];
    const eff = this.effective(story, defaults);
    const reasons: OutdatedReason[] = [];
    if (contentHash(ch) !== ch.audio_text_hash) reasons.push("noi-dung");
    if (eff.provider !== ch.audio_provider || eff.voice !== ch.audio_voice || eff.rate !== ch.audio_rate) reasons.push("giong-toc-do");
    return reasons;
  }

  /** `active` = ids (as strings) of chapters in an unfinished job; computed here when the caller has no list of its own. */
  chapterStatus(ch: Row, story: Row, defaults: Row, active: Set<string> = this.cacheInUse(), keys: Map<string, string | null> = new Map()): ChapterStatus {
    const reasons = this.reasonsFor(ch, story, defaults);
    const notes: string[] = [];
    let state: ChapterState;
    if (ch.audio_file === null) state = "chua-co-audio";
    else if (!existsSync(join(this.outDir(story.slug), `${ch.audio_file}.mp3`))) state = "mat-file";
    else {
      state = reasons.length > 0 ? "lech" : "co-audio";
      if (!existsSync(join(this.outDir(story.slug), `${ch.audio_file}.srt`))) notes.push(NOTE_NO_SRT);
    }
    if (ch.rename_pending) notes.push("chờ đổi tên file");
    const { voiceCache, voiceCacheExpiresAt } = this.voiceCacheOf(ch, story, defaults, active, keys);
    return {
      id: ch.id,
      position: ch.position,
      title: ch.title,
      sourceUrl: ch.source_url,
      state,
      reasons: state === "lech" ? reasons : [],
      notes,
      audioFile: ch.audio_file,
      durationS: ch.audio_duration,
      renamePending: !!ch.rename_pending,
      voiceCache,
      voiceCacheExpiresAt,
      fetch: (ch.fetch_state ?? null) as FetchState | null,
      fetchError: (ch.fetch_error ?? null) as string | null,
      fetchInferred: ch.fetch_state === "bi-khoa" && ch.fetched_at === null,
      gone: ch.gone_at != null,
      conflict: ch.conflict_hash != null,
      speechEdited: ch.speech_hash != null,
      isNew: !!ch.is_new,
    };
  }

  /** Spec 5.8: one existsSync per chapter; the snapshot says whether what the cache holds still fits the chapter. */
  private voiceCacheOf(ch: Row, story: Row, defaults: Row, active: Set<string>, keys: Map<string, string | null>): { voiceCache: VoiceCacheState; voiceCacheExpiresAt: number | null } {
    if (active.has(String(ch.id))) return { voiceCache: "dang-xu-ly", voiceCacheExpiresAt: null };
    const none = { voiceCache: "can-tao" as const, voiceCacheExpiresAt: null };
    if (ch.work_text_hash === null || !existsSync(this.workDir(ch.id))) return none;
    const eff = this.effective(story, defaults);
    if (ch.work_text_hash !== contentHash(ch) || ch.work_provider !== eff.provider || ch.work_voice !== eff.voice || ch.work_rate !== eff.rate) return none;
    // NULL = cached before the key existed: not lowered. A provider that cannot be built gives no key either (the chapter cannot render anyway).
    if (ch.work_cache_key !== null) {
      let cur = keys.get(eff.provider);
      if (cur === undefined) {
        try {
          cur = cacheIdentity((this.opts.voiceProvider ?? ((name: string) => getProvider(name)))(eff.provider));
        } catch {
          cur = null;
        }
        keys.set(eff.provider, cur);
      }
      if (cur !== null && cur !== ch.work_cache_key) return none;
    }
    const used = ch.work_used_at as number | null;
    return {
      voiceCache: ch.work_complete ? "san-sang" : "mot-phan",
      voiceCacheExpiresAt: used === null ? null : used + (defaults.work_keep_hours as number) * 3_600_000,
    };
  }

  /** Number of chapters with audio that differ from the current content or settings. */
  outdatedCount(storyId?: number): number {
    const defaults = this.settingsRow();
    let n = 0;
    for (const s of storyId === undefined ? this.db.all("SELECT * FROM stories") : [this.storyById(storyId)]) {
      for (const ch of this.db.all("SELECT * FROM chapters WHERE story_id = ? AND audio_file IS NOT NULL", s.id)) {
        if (this.reasonsFor(ch, s, defaults).length > 0) n++;
      }
    }
    return n;
  }

  // ---- input helpers ----
  async readInput(source: string): Promise<string> {
    let bytes: Uint8Array;
    if (source === "-") {
      if (!this.opts.readStdin) throw new InputError("Không đọc được stdin.");
      bytes = await this.opts.readStdin();
    } else {
      try {
        bytes = await readFile(source);
      } catch (e) {
        const err = e as NodeJS.ErrnoException;
        throw new InputError(err.code === "ENOENT" ? `Không tìm thấy file: ${source}` : `Không đọc được file ${source}: ${err.message}`);
      }
    }
    return this.checkText(decodeText(bytes, source === "-" ? "stdin" : source));
  }

  /** The text as it is stored; refuses one without a single word. */
  private checkText(raw: string): string {
    const text = normalizeStoredText(raw);
    if (!splitParagraphs(cleanText(text)).some((p) => p.kind !== "break")) {
      throw new InputError("Văn bản không có chữ nào để đọc.");
    }
    return text;
  }

  /**
   * The voice must exist in that provider's list; no network = saved with a warning (spec 3.3).
   * A provider that is unknown or has no key yet is the user's mistake, not a network problem: InputError.
   */
  async checkVoice(provider: string, voice: string, warnings: string[]): Promise<void> {
    let ids: Set<string>;
    try {
      const p = (this.opts.voiceProvider ?? ((name: string) => getProvider(name)))(provider);
      ids = new Set((await p.listVoices()).map((v) => v.id));
    } catch (e) {
      if (e instanceof UnknownProviderError || e instanceof ProviderNotConfigured) throw new InputError(e.message);
      warnings.push("chưa kiểm tra được giọng (không lấy được danh sách giọng)");
      return;
    }
    if (ids.size > 0 && !ids.has(voice)) throw new InputError(`Không có giọng '${voice}'. Hãy chọn giọng trong danh sách của provider.`);
  }

  /**
   * The (provider, voice) a story ends up with after `p`, or undefined when `p` changes neither. The pair stays whole:
   * both null (follow the default) or both set. A voice alone keeps the story's provider (the default's, if it had none).
   */
  private resolvePair(
    cur: Row | null,
    p: { provider?: string | null; voice?: string | null },
  ): { provider: string | null; voice: string | null } | undefined {
    const { provider, voice } = p;
    if (provider === undefined && voice === undefined) return undefined;
    if (voice === null || (voice === undefined && provider === null)) {
      if (typeof provider === "string") throw new InputError("Chọn provider thì phải chọn luôn giọng; muốn theo mặc định thì bỏ cả hai.");
      return { provider: null, voice: null };
    }
    if (typeof voice === "string") {
      if (provider === null) throw new InputError("Giọng riêng phải đi kèm provider; muốn theo mặc định thì bỏ cả hai.");
      return { provider: provider ?? cur?.provider ?? this.settingsRow().provider, voice };
    }
    // Only a provider was given.
    if (cur !== null && cur.provider === provider && cur.voice !== null) return undefined;
    throw new InputError(`Đổi sang provider '${provider}' thì phải chọn luôn giọng (--voice).`);
  }

  /** Checks that a file is an image ffmpeg can read, without writing anything. */
  private async checkImage(src: string, what: string): Promise<ImageInfo> {
    if (!this.opts.tools) throw new ProcessingError("Chưa cấu hình ffmpeg.");
    const info = await probeImage(await this.opts.tools(), src);
    if (!info) throw new InputError(`${what} phải là ảnh JPG, PNG hoặc GIF đọc được: ${src}`);
    return info;
  }

  private async importImage(src: string, destBase: string, what: string, checked?: ImageInfo): Promise<{ file: string; hash: string }> {
    const info = checked ?? (await this.checkImage(src, what));
    const file = `${destBase}.${IMAGE_EXT[info.codec]}`;
    return { file, hash: await this.copyImage(src, file) };
  }

  private async copyImage(src: string, dest: string): Promise<string> {
    await mkdir(join(dest, ".."), { recursive: true });
    if (resolve(src) !== resolve(dest)) await copyFile(src, dest);
    return sha256(await readFile(dest));
  }

  private async makeThumbnail(name: string, dest: string): Promise<string> {
    if (!this.opts.fontPath) throw new ProcessingError("Không tìm thấy font để vẽ thumbnail.");
    const png = await renderThumbnail(name, this.opts.fontPath);
    await writeFile(dest, png);
    return sha256(png);
  }

  // ---- defaults & settings ----
  getDefaults() {
    const s = this.settingsRow();
    return { provider: s.provider as string, voice: s.voice as string, rate: s.rate as number, autoJob: !!s.auto_job, workKeepHours: s.work_keep_hours as number };
  }

  /** Every slug must be a story that follows the default; anything else is the caller's mistake. */
  private checkKeep(keep: string[]): void {
    for (const slug of keep) {
      const s = this.db.get("SELECT voice FROM stories WHERE slug = ?", slug);
      if (!s || s.voice !== null) throw new InputError(`Truyện '${slug}' không dùng giọng mặc định.`);
    }
  }

  /**
   * `keep` = stories (now following the default) that stay on the old pair instead of following the new one.
   * It only matters when the pair changes. Pinning and the change of settings are one transaction.
   */
  async setDefaults(p: { provider?: string; voice?: string; rate?: number; keep?: string[] }) {
    const keep = p.keep ?? [];
    this.checkKeep(keep);
    const cur = this.settingsRow();
    // The default is always a whole pair: a new provider needs its own voice.
    if (p.provider !== undefined && p.provider !== cur.provider && p.voice === undefined) {
      throw new InputError(`Đổi sang provider '${p.provider}' thì phải chọn luôn giọng (--voice).`);
    }
    const provider = p.provider ?? (cur.provider as string);
    const warnings: string[] = [];
    if (p.voice !== undefined) await this.checkVoice(provider, p.voice, warnings);
    const rate = p.rate === undefined ? undefined : normalizeRate(p.rate);
    const before = this.outdatedChapters();
    this.db.tx(() => {
      this.checkKeep(keep);
      if (p.voice !== undefined) {
        if (provider !== cur.provider || p.voice !== cur.voice) {
          for (const slug of keep) this.db.run("UPDATE stories SET provider = ?, voice = ? WHERE slug = ?", cur.provider, cur.voice, slug);
        }
        this.db.run("UPDATE settings SET provider = ?, voice = ? WHERE id = 1", provider, p.voice);
      }
      if (rate !== undefined) this.db.run("UPDATE settings SET rate = ? WHERE id = 1", rate);
    });
    const { affectedChapters, affectedStories } = this.newlyOutdated(before, this.outdatedChapters());
    return { ...this.getDefaults(), affectedChapters, affectedStories, warnings };
  }

  /** Every chapter whose audio is out of date under `defaults`, in story and chapter order. */
  private outdatedChapters(defaults: Row = this.settingsRow()): { id: number; position: number; slug: string; name: string }[] {
    return this.db.all("SELECT * FROM stories ORDER BY sort_order, id").flatMap((s) =>
      this.db
        .all("SELECT * FROM chapters WHERE story_id = ? AND audio_file IS NOT NULL ORDER BY position", s.id)
        .filter((ch) => this.reasonsFor(ch, s, defaults).length > 0)
        .map((ch) => ({ id: ch.id as number, position: ch.position as number, slug: s.slug as string, name: s.name as string })),
    );
  }

  /**
   * The chapters of `after` that were not out of date in `before`, by story. Never a difference of two totals: chapters
   * that become current again must not hide the ones that go out of date.
   */
  private newlyOutdated(before: ReturnType<Library["outdatedChapters"]>, after: ReturnType<Library["outdatedChapters"]>) {
    const was = new Set(before.map((x) => x.id));
    const fresh = after.filter((x) => !was.has(x.id));
    const stories = new Map<string, { slug: string; name: string; positions: number[] }>();
    for (const { slug, name, position } of fresh) {
      const s = stories.get(slug) ?? { slug, name, positions: [] };
      s.positions.push(position);
      stories.set(slug, s);
    }
    return { affectedChapters: fresh.length, affectedStories: stories.size, stories: [...stories.values()] };
  }

  /** What `setDefaults` would newly mark out of date (which chapters of which stories), without changing anything (the app warns before saving). `rate` = as it would be saved. */
  previewDefaults(p: { provider?: string; voice?: string; rate?: number }) {
    const cur = this.settingsRow();
    const next: Row = { ...cur, provider: p.provider ?? cur.provider, voice: p.voice ?? cur.voice, rate: p.rate === undefined ? cur.rate : normalizeRate(p.rate) };
    return { rate: next.rate as number, ...this.newlyOutdated(this.outdatedChapters(cur), this.outdatedChapters(next)) };
  }

  /**
   * What the confirmation box of a default-voice change shows: the stories that follow the default, and per story
   * how many chapters with audio would newly go out of date if it followed the new pair.
   */
  previewDefaultVoice(p: { provider: string; voice: string }) {
    const cur = this.settingsRow();
    const next: Row = { ...cur, provider: p.provider, voice: p.voice };
    const stories = this.db.all("SELECT * FROM stories WHERE voice IS NULL ORDER BY sort_order, id").map((s) => {
      let n = 0;
      for (const ch of this.db.all("SELECT * FROM chapters WHERE story_id = ? AND audio_file IS NOT NULL", s.id)) {
        const was = this.reasonsFor(ch, s, cur);
        if (this.reasonsFor(ch, s, next).some((r) => !was.includes(r))) n++;
      }
      return { slug: s.slug as string, name: s.name as string, affectedChapters: n };
    });
    return { old: { provider: cur.provider as string, voice: cur.voice as string }, stories };
  }

  /**
   * What removing a provider from the settings would do: whether the default voice itself uses it (then removal is
   * refused), and the stories that pin one of its voices with the chapters that would be redone on the default.
   */
  previewRemoveProvider(name: string) {
    const defaults = this.settingsRow();
    const stories = this.db.all("SELECT * FROM stories WHERE provider = ? ORDER BY sort_order, id", name).map((s) => {
      const next: Row = { ...s, provider: null, voice: null };
      let n = 0;
      for (const ch of this.db.all("SELECT * FROM chapters WHERE story_id = ? AND audio_file IS NOT NULL", s.id)) {
        const was = this.reasonsFor(ch, s, defaults);
        if (this.reasonsFor(ch, next, defaults).some((r) => !was.includes(r))) n++;
      }
      return { slug: s.slug as string, name: s.name as string, voice: s.voice as string, affectedChapters: n };
    });
    return { blockedByDefault: defaults.provider === name, stories };
  }

  /** Puts every story that pins `name` back on the default voice (its own rate stays), in one transaction. */
  moveStoriesToDefault(name: string): { moved: number } {
    return this.db.tx(() => {
      if (this.settingsRow().provider === name) throw new InputError("Hãy chọn giọng mặc định thuộc provider khác trước khi xóa.");
      const r = this.db.run("UPDATE stories SET provider = NULL, voice = NULL WHERE provider = ?", name);
      return { moved: r.changes };
    });
  }

  /** How many chapters with audio `setStory` would newly mark out of date (only a voice or rate change can). */
  previewStory(slug: string, p: { provider?: string | null; voice?: string | null; rate?: number | null }) {
    const s = this.storyRow(slug);
    const defaults = this.settingsRow();
    const next: Row = { ...s };
    const pair = this.resolvePair(s, p);
    if (pair) Object.assign(next, pair);
    if (p.rate !== undefined) next.rate = p.rate === null ? null : normalizeRate(p.rate);
    let n = 0;
    for (const ch of this.db.all("SELECT * FROM chapters WHERE story_id = ? AND audio_file IS NOT NULL", s.id)) {
      const was = this.reasonsFor(ch, s, defaults);
      const now = this.reasonsFor(ch, next, defaults);
      if (now.some((r) => !was.includes(r))) n++;
    }
    return { affectedChapters: n };
  }

  setSettings(p: { autoJob?: boolean; workKeepHours?: number }) {
    if (p.workKeepHours !== undefined && !(Number.isInteger(p.workKeepHours) && p.workKeepHours >= 0 && p.workKeepHours <= 720)) {
      throw new InputError("Số giờ giữ file tạm phải là số nguyên từ 0 đến 720.");
    }
    if (p.workKeepHours !== undefined) this.db.run("UPDATE settings SET work_keep_hours = ? WHERE id = 1", p.workKeepHours);
    if (p.autoJob !== undefined) this.db.run("UPDATE settings SET auto_job = ? WHERE id = 1", p.autoJob ? 1 : 0);
    return this.getDefaults();
  }

  // ---- stories ----
  async addStory(p: {
    name: string;
    slug?: string;
    sourceUrl?: string;
    /** Id of the story source it is saved from (phase 6a); only written when given. */
    source?: string;
    thumbnail?: string;
    /** With `voice`; without `provider` it is the library default's provider. */
    provider?: string;
    voice?: string;
    rate?: number;
    /** Blank = no description. */
    description?: string;
  }) {
    const name = p.name.normalize("NFC").trim();
    const description = p.description === undefined ? null : normalizeDescription(p.description);
    if (name === "") throw new InputError("Tên truyện không được để trống.");
    const inDb = (s: string) => !!this.db.get("SELECT 1 FROM stories WHERE slug = ?", s);
    // A slug is also busy while its folder waits to be deleted or is still on disk (a locked delete, a folder put there by hand):
    // reusing it would let the old delete, or the failure path below, wipe the new story (review 2026-12-04, CB-01/CB-02).
    const leftover = (s: string) => !!this.db.get("SELECT 1 FROM pending_deletes WHERE path = ?", s) || existsSync(this.storyDir(s));
    const taken = (s: string) => inDb(s) || leftover(s);
    let slug: string;
    if (p.slug !== undefined) {
      validateCustomSlug(p.slug);
      if (inDb(p.slug)) throw new InputError(`Slug đã có: ${p.slug}`);
      if (leftover(p.slug)) throw new InputError(`Slug ${p.slug} đang chờ xoá hoặc thư mục còn trên đĩa, chọn slug khác.`);
      slug = p.slug;
    } else slug = uniqueSlug(slugify(name), taken);
    const warnings: string[] = [];
    const pair = this.resolvePair(null, p);
    if (pair?.voice) await this.checkVoice(pair.provider!, pair.voice, warnings);
    const rate = p.rate === undefined ? null : normalizeRate(p.rate);
    const dir = this.storyDir(slug);
    await mkdir(this.root, { recursive: true });
    try {
      await mkdir(dir); // not recursive: a folder that exists is somebody else's, and the failure path below must not remove it
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") throw new InputError(`Thư mục ${slug} đã có trên đĩa, không dùng lại.`);
      throw e;
    }
    try {
      await mkdir(join(dir, "text"));
      await mkdir(join(dir, "out"));
      let thumb: { file: string; hash: string };
      let auto = 0;
      if (p.thumbnail !== undefined) thumb = await this.importImage(p.thumbnail, join(dir, "thumbnail"), "--thumbnail");
      else {
        const file = join(dir, "thumbnail.png");
        thumb = { file, hash: await this.makeThumbnail(name, file) };
        auto = 1;
      }
      const base = (f: string) => f.slice(dir.length + 1);
      const id = this.db.tx(() => {
        const order = (this.db.get("SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM stories")!.n as number) ?? 1;
        return this.db.run(
          `INSERT INTO stories (slug, name, source_url, thumbnail_file, thumbnail_auto, provider, voice, rate, sort_order, created_at, description, source)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          slug, name, p.sourceUrl ?? null, base(thumb.file), auto, pair?.provider ?? null, pair?.voice ?? null, rate, order, this.now(), description, p.source ?? null,
        ).id;
      });
      return { id, slug, name, description, thumbnail: base(thumb.file), thumbnailGenerated: !!auto, warnings };
    } catch (e) {
      await rm(dir, { recursive: true, force: true }).catch(() => {});
      throw e;
    }
  }

  async listStories() {
    const defaults = this.settingsRow();
    return this.db.all("SELECT * FROM stories ORDER BY sort_order, id").map((s) => {
      const chapters = this.db.all("SELECT * FROM chapters WHERE story_id = ?", s.id);
      return {
        id: s.id as number,
        slug: s.slug as string,
        name: s.name as string,
        description: (s.description ?? null) as string | null,
        sourceUrl: s.source_url as string | null,
        source: (s.source ?? null) as string | null,
        chapters: chapters.length,
        withAudio: chapters.filter((c) => c.audio_file !== null).length,
        newChapters: chapters.filter((c) => c.is_new).length,
        outdated: chapters.filter((c) => this.reasonsFor(c, s, defaults).length > 0).length,
      };
    });
  }

  /**
   * How many chapters of a story are downloaded, locked, failed or not downloaded (`fetched` = has text). `waiting` =
   * the `pending` ones the downloader will still fetch: a chapter gone from the source never is.
   */
  private fetchCounts(storyId: number) {
    const fetchCounts = { total: 0, fetched: 0, locked: 0, failed: 0, pending: 0, waiting: 0 };
    for (const r of this.db.all("SELECT fetch_state AS f, gone_at IS NOT NULL AS gone, COUNT(*) AS n FROM chapters WHERE story_id = ? GROUP BY fetch_state, gone", storyId)) {
      const n = r.n as number;
      fetchCounts.total += n;
      if (r.f === null) fetchCounts.fetched += n;
      else if (r.f === "bi-khoa") fetchCounts.locked += n;
      else if (r.f === "loi-tai") fetchCounts.failed += n;
      else {
        fetchCounts.pending += n;
        if (!r.gone) fetchCounts.waiting += n;
      }
    }
    return fetchCounts;
  }

  /** The name and the download counts of a story, without its chapter list. */
  fetchSummary(slug: string) {
    const s = this.storyRow(slug);
    return { name: s.name as string, counts: this.fetchCounts(s.id as number) };
  }

  private storyInfo(s: Row) {
    const eff = this.effective(s);
    const fetchCounts = this.fetchCounts(s.id as number);
    return {
      source: (s.source ?? null) as string | null,
      tocDone: !!s.toc_done,
      fetchError: (s.fetch_error ?? null) as string | null,
      fetchCounts,
      autoCheck: !!s.auto_check,
      autoAudio: !!s.auto_audio,
      checkedAt: (s.checked_at ?? null) as number | null,
      checkError: (s.check_error ?? null) as string | null,
      checkWanted: !!s.check_wanted,
      paused: !!s.paused,
      tocNext: (s.toc_next ?? null) as number | null,
      tocPages: (s.toc_pages ?? null) as number | null,
      sourceStop: this.sourceStopOf(s.source as string | null),
      selectedPending: this.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ? AND fetch_state = 'chua-tai' AND force_open = 1 AND gone_at IS NULL", s.id)!.n as number,
      newChapters: this.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ? AND is_new = 1", s.id)!.n as number,
      textIssues: this.db.get("SELECT COUNT(*) AS n FROM (SELECT DISTINCT i.kind, i.key FROM text_issues i JOIN chapters c ON c.id = i.chapter_id WHERE c.story_id = ?)", s.id)!.n as number,
      removedCount: this.db.get("SELECT COUNT(*) AS n FROM source_removed WHERE story_id = ?", s.id)!.n as number,
      id: s.id as number,
      slug: s.slug as string,
      name: s.name as string,
      description: (s.description ?? null) as string | null,
      sourceUrl: s.source_url as string | null,
      thumbnail: s.thumbnail_file as string,
      thumbnailGenerated: !!s.thumbnail_auto,
      provider: (s.provider ?? null) as string | null,
      voice: s.voice as string | null,
      rate: s.rate as number | null,
      effectiveProvider: eff.provider,
      effectiveVoice: eff.voice,
      effectiveRate: eff.rate,
    };
  }

  async showStory(slug: string) {
    const s = this.storyRow(slug);
    const defaults = this.settingsRow();
    const active = this.cacheInUse();
    const keys = new Map<string, string | null>();
    const chapters = this.db.all("SELECT * FROM chapters WHERE story_id = ? ORDER BY position", s.id).map((c) => this.chapterStatus(c, s, defaults, active, keys));
    return { ...this.storyInfo(s), chapterList: chapters };
  }

  /** `showStory` plus, per chapter, where it stands in its latest job (waiting, running, failed) or null. */
  async storyView(slug: string) {
    const story = await this.showStory(slug);
    const rows = this.db.all(
      `SELECT ji.* , j.status AS job_status FROM job_items ji JOIN jobs j ON j.id = ji.job_id
       WHERE ji.id IN (SELECT MAX(ji2.id) FROM job_items ji2 JOIN chapters c ON c.id = ji2.chapter_id
                       WHERE c.story_id = ? AND ji2.status != 'bo-qua' GROUP BY ji2.chapter_id)`,
      story.id,
    );
    const byChapter = new Map<number, Row>(rows.map((r) => [r.chapter_id as number, r]));
    const chapterList = story.chapterList.map((c) => {
      const r = byChapter.get(c.id);
      let job: { jobId: number; status: "cho" | "dang-lam" | "loi"; done: number; total: number; error: string | null } | null = null;
      if (r && (r.status === "loi" || ((r.status === "cho" || r.status === "dang-lam") && r.job_status !== "da-huy"))) {
        job = { jobId: r.job_id, status: r.status, done: r.progress_done, total: r.progress_total, error: r.error ?? null };
      }
      return { ...c, job };
    });
    return { ...story, chapterList };
  }

  /**
   * One page of a story for the story screen: the story itself, counts over all its chapters and the
   * chapters of the asked page of the asked filter. Only these cross to the renderer.
   */
  async storyPage(slug: string, q: { filter: ChapterFilter; page: number; size: number }) {
    const size = checkPageSize(q.size);
    const { chapterList, ...story } = await this.storyView(slug);
    const p = paginate(chapterList.filter((c) => inFilter(c, q.filter)), q.page, size);
    return {
      ...story,
      counts: progressCounts(chapterList),
      filterCounts: filterCounts(chapterList),
      ready: chapterList.filter((c) => isSelectable(c) && c.state !== "co-audio").length,
      page: p.page,
      pages: p.pages,
      size,
      total: p.total,
      chapters: p.items.map((c) => ({ ...c, selectable: isSelectable(c), tickable: isTickable(c, story.source !== null) })),
    };
  }

  /** Ids of the chapters of a filter that can go into a job (`tick`: that have a tick box, see `isTickable`), by position. */
  async chapterIds(slug: string, filter: ChapterFilter, o: { tick?: boolean } = {}): Promise<number[]> {
    const { chapterList, ...story } = await this.storyView(slug);
    const keep = o.tick ? (c: (typeof chapterList)[number]) => isTickable(c, story.source !== null) : isSelectable;
    return chapterList.filter((c) => inFilter(c, filter) && keep(c)).map((c) => c.id);
  }

  /** The page of a filter that holds the chapter at `position`; null when the filter leaves that chapter out. */
  async chapterPageOf(slug: string, position: number, filter: ChapterFilter, size: number): Promise<number | null> {
    const pageSize = checkPageSize(size);
    const { chapterList } = await this.storyView(slug);
    const i = chapterList.filter((c) => inFilter(c, filter)).findIndex((c) => c.position === position);
    return i < 0 ? null : Math.floor(i / pageSize) + 1;
  }

  /** Those of `ids` that are still chapters of the story, in the order given. */
  keptChapterIds(slug: string, ids: number[]): number[] {
    const there = new Set(this.db.all("SELECT id FROM chapters WHERE story_id = ?", this.storyRow(slug).id).map((r) => r.id as number));
    return ids.filter((id) => there.has(id));
  }

  async rangePreview(slug: string, from: number, to: number) {
    return rangePreview((await this.storyView(slug)).chapterList, from, to);
  }

  /** The chapter at `position`; with `id`, that chapter wherever it is now (removing one above it shifts positions). */
  async storyChapter(slug: string, position: number, id?: number) {
    const { chapterList } = await this.storyView(slug);
    const c = chapterList.find((x) => (id === undefined ? x.position === position : x.id === id));
    if (!c) throw new NotFound(`Truyện '${slug}' không có chương ${position}.`);
    return { ...c, selectable: isSelectable(c), total: chapterList.length };
  }

  async setStory(
    slug: string,
    p: {
      name?: string;
      sourceUrl?: string;
      thumbnail?: string;
      /** `null` (with no voice, or `voice: null`) = inherit the library default. */
      provider?: string | null;
      /** `null` = inherit the library default. */
      voice?: string | null;
      rate?: number | null;
      /** Blank = clear. Never makes audio out of date. */
      description?: string;
    },
  ) {
    const s = this.storyRow(slug);
    if (p.sourceUrl !== undefined && s.source !== null && (p.sourceUrl === "" ? null : p.sourceUrl) !== s.source_url) {
      throw new InputError("Không đổi được địa chỉ nguồn của truyện lưu từ nguồn.");
    }
    const warnings: string[] = [];
    const pair = this.resolvePair(s, p);
    if (pair?.voice) await this.checkVoice(pair.provider!, pair.voice, warnings);
    const rate = p.rate === undefined || p.rate === null ? p.rate : normalizeRate(p.rate);
    const before = this.outdatedCount(s.id);
    const dir = this.storyDir(slug);
    // Check the image before anything is written: a bad one must leave files and database as they were.
    const thumbInfo = p.thumbnail !== undefined ? await this.checkImage(p.thumbnail, "--thumbnail") : undefined;
    // Old files to delete, but only once the row points at the new ones.
    const stale: string[] = [];
    const set: Record<string, string | number | null> = {};
    const base = (f: string) => f.slice(dir.length + 1);
    let thumbFile = join(dir, s.thumbnail_file);
    const auto = !!s.thumbnail_auto;

    if (p.name !== undefined) {
      const name = p.name.normalize("NFC").trim();
      if (name === "") throw new InputError("Tên truyện không được để trống.");
      set.name = name;
      if (auto && name !== s.name) {
        set.thumbnail_file = "thumbnail.png";
        thumbFile = join(dir, "thumbnail.png");
        await this.makeThumbnail(name, thumbFile);
      }
    }
    if (p.thumbnail !== undefined) {
      const t = await this.importImage(p.thumbnail, join(dir, "thumbnail"), "--thumbnail", thumbInfo);
      if (t.file !== thumbFile) stale.push(thumbFile);
      thumbFile = t.file;
      set.thumbnail_file = base(thumbFile);
      set.thumbnail_auto = 0;
    }
    if (p.sourceUrl !== undefined) set.source_url = p.sourceUrl === "" ? null : p.sourceUrl;
    if (p.description !== undefined) set.description = normalizeDescription(p.description);
    if (pair) {
      set.provider = pair.provider;
      set.voice = pair.voice;
    }
    if (rate !== undefined) set.rate = rate;

    const keys = Object.keys(set);
    if (keys.length > 0) {
      this.db.run(`UPDATE stories SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`, ...keys.map((k) => set[k] ?? null), s.id);
    }
    for (const f of stale) await this.doRm(f).catch(() => {}); // the row is saved: a file that cannot be removed is only a leftover
    return { ...this.storyInfo(this.storyById(s.id)), affectedChapters: Math.max(0, this.outdatedCount(s.id) - before), warnings };
  }

  async deleteStory(slug: string) {
    const s = this.storyRow(slug);
    const chapters = this.db.all("SELECT id, audio_file FROM chapters WHERE story_id = ?", s.id);
    const ids = chapters.map((c) => c.id as number);
    const deletedAudios = chapters.filter((c) => c.audio_file !== null).length;
    this.db.tx(() => {
      for (const id of ids) this.db.run("DELETE FROM job_items WHERE chapter_id = ?", id);
      // A job left with no chapters held only this story's: cancel and remove it.
      this.db.run("DELETE FROM jobs WHERE kind != 'video' AND id NOT IN (SELECT DISTINCT job_id FROM job_items) AND status IN ('cho','dang-chay','tam-dung')");
      this.db.run("DELETE FROM text_rules WHERE scope = 'truyen' AND scope_key = ?", String(s.id));
      this.db.run("DELETE FROM stories WHERE id = ?", s.id);
    });
    const warnings: string[] = [];
    for (const id of ids) await this.doRm(this.workDir(id)).catch(() => {});
    try {
      await this.doRm(this.storyDir(slug));
    } catch (e) {
      warnings.push(`Không xoá được thư mục ${slug}: ${(e as Error).message}`);
      this.db.run("INSERT OR IGNORE INTO pending_deletes (path) VALUES (?)", slug);
    }
    return { slug, deletedChapters: ids.length, deletedAudios, warnings };
  }

  // ---- AI: summary and covers (spec 2026-12-03-anh-bia-ai). Nothing here writes to the database. ----
  /**
   * Runs one AI call: a cancelled call is "Đã huỷ.", a provider failure a ProcessingError with its message.
   * AiNotConfigured (an InputError) passes through.
   */
  private async aiCall<T>(fn: () => Promise<T>, signal?: AbortSignal, o: { keepCause?: boolean } = {}): Promise<T> {
    const cancelled = () => new ProcessingError("Đã huỷ.");
    if (signal?.aborted) throw cancelled();
    try {
      const r = await fn();
      if (signal?.aborted) throw cancelled();
      return r;
    } catch (e) {
      if (signal?.aborted) throw cancelled();
      if (e instanceof AiNotConfigured) throw e;
      if (e instanceof ProviderError) throw new ProcessingError(e.message, o.keepCause ? { cause: e } : undefined);
      throw e;
    }
  }

  /**
   * One call to the text provider in use, retried only when that is safe (`withSafeRetry`); errors as in `aiCall`.
   * `hideDetail`: any failure other than a cancel or an InputError (AiNotConfigured) becomes a fixed message (with the
   * HTTP status when there is one), because a provider's message may echo the prompt back.
   */
  async completeText(prompt: string, o: { signal?: AbortSignal; hideDetail?: boolean } = {}): Promise<string> {
    try {
      return await this.aiCall(async () => {
        const provider = (this.opts.textProvider ?? (() => getTextProvider()))();
        return withSafeRetry(() => provider.complete(prompt, { signal: o.signal }), { signal: o.signal, backoffMs: this.opts.aiBackoffMs });
      }, o.signal, { keepCause: o.hideDetail });
    } catch (e) {
      if (!o.hideDetail || o.signal?.aborted || e instanceof InputError) throw e;
      const cause = e instanceof ProcessingError && e.cause !== undefined ? e.cause : e;
      const status = cause instanceof HttpStatusError ? ` (HTTP ${cause.status})` : "";
      throw new ProcessingError(cause instanceof TransientProviderError ? `AI tạm thời không trả lời được lượt này${status}. Hãy thử lại sau.` : `AI báo lỗi khi xử lý lượt này${status}.`);
    }
  }

  /** A description written by AI from the story's opening chapters. Returned only: saving is `setStory`'s job. */
  async summarizeStory(slug: string, o: { signal?: AbortSignal } = {}): Promise<{ description: string; chaptersUsed: number; truncated: boolean }> {
    const s = this.storyRow(slug);
    const rows = this.db.all("SELECT id, title FROM chapters WHERE story_id = ? ORDER BY position", s.id);
    if (rows.length === 0) throw new InputError("Truyện chưa có chương nào để tóm tắt.");
    // Read only as many chapters as can fit: a long story need not be read in full.
    const chapters: { title: string; text: string }[] = [];
    let size = 0;
    for (const r of rows) {
      if (size > SUMMARY_MAX_CHARS) break;
      const text = await readFile(this.textPath(s.slug, r.id), "utf8");
      chapters.push({ title: r.title as string, text });
      size += Array.from(cleanText(text)).length;
    }
    const { source, chaptersUsed, truncated } = summarySource(chapters);
    const prompt = summaryPrompt(s.name as string, source);
    const description = await this.completeText(prompt, o);
    const text = description.normalize("NFC").trim();
    if (text === "") throw new ProcessingError("AI không trả về mô tả.");
    return { description: text, chaptersUsed, truncated };
  }

  /** Where generated covers wait for the user's choice: in the library, never in a story folder. */
  coverTmpDir = () => join(this.root, ".cover-tmp");

  /**
   * Checks one image from the provider the way `importImage` does (by content, JPG/PNG/GIF only; a WebP is first
   * converted to PNG): writes it to
   * `<dir>/<uuid>.bin`, then renames it to its real extension. Not an image: the file is removed and null returned.
   */
  private async storeCoverImage(bytes: Uint8Array, dir: string, written: string[]): Promise<string | null> {
    if (!this.opts.tools) throw new ProcessingError("Chưa cấu hình ffmpeg.");
    const base = join(dir, randomUUID());
    await writeFile(`${base}.bin`, bytes);
    written.push(`${base}.bin`);
    if (isWebp(bytes)) {
      // Some gateways answer in WebP: convert it, then check the PNG like any image (spec 2026-12-03-noi-anh-bia-provider-custom).
      const png = `${base}.webp.png`;
      written.push(png);
      try {
        await webpToPng(await this.opts.tools(), `${base}.bin`, png);
      } catch (e) {
        if (e instanceof FfmpegError) return null;
        throw e;
      }
      await rm(`${base}.bin`, { force: true });
      await rename(png, `${base}.bin`);
    }
    const info = await probeImage(await this.opts.tools(), `${base}.bin`);
    if (!info) return null;
    const file = `${base}.${IMAGE_EXT[info.codec]}`;
    await rename(`${base}.bin`, file);
    written.push(file);
    return file;
  }

  /**
   * Asks the image provider for `count` covers (1..4, default 2) and keeps the readable ones in `.cover-tmp/`.
   * Never retried (an image call may be billed even when its answer is lost). Fewer images than asked is fine;
   * none at all is a ProcessingError. On any failure or cancel, this call's files are removed.
   */
  async generateCovers(p: { prompt: string; count?: number; signal?: AbortSignal }): Promise<{ files: string[]; warnings: string[] }> {
    const count = p.count ?? 2;
    if (!Number.isInteger(count) || count < 1 || count > 4) throw new InputError("Số ảnh phải từ 1 đến 4.");
    const prompt = p.prompt.normalize("NFC").trim();
    if (prompt === "") throw new InputError("Yêu cầu gửi cho AI không được để trống.");
    let partial: string | null = null;
    const images = await this.aiCall(async () => {
      const provider = (this.opts.imageProvider ?? (() => getImageProvider()))();
      return provider.generate(prompt, { count, signal: p.signal, onPartial: (reason) => (partial = reason) });
    }, p.signal);
    const dir = this.coverTmpDir();
    const written: string[] = [];
    try {
      await mkdir(dir, { recursive: true });
      const files: string[] = [];
      for (const bytes of images.slice(0, count)) {
        const f = await this.storeCoverImage(bytes, dir, written);
        if (f) files.push(f);
      }
      if (p.signal?.aborted) throw new ProcessingError("Đã huỷ.");
      if (files.length === 0) throw new ProcessingError("AI không trả về ảnh dùng được.");
      for (const f of written) if (!files.includes(f)) await rm(f, { force: true });
      // The user asked (and paid) for `count`: say when fewer came back, and why when the provider said.
      const warnings: string[] = [];
      if (files.length < count) {
        const why = partial ?? (images.length > files.length ? "một số ảnh không đọc được" : null);
        warnings.push(`Chỉ tạo được ${files.length}/${count} ảnh${why ? `: ${why}` : ""}`);
      }
      return { files, warnings };
    } catch (e) {
      for (const f of written) await rm(f, { force: true }).catch(() => {});
      throw e;
    }
  }

  /** Removes generated covers. Only files directly inside `.cover-tmp/` are touched, whatever the caller sends. */
  async discardCovers(files: string[]): Promise<{ removed: number }> {
    const dir = resolve(this.coverTmpDir());
    let removed = 0;
    for (const f of files) {
      const abs = resolve(f);
      if (dirname(abs) !== dir || !existsSync(abs)) continue;
      try {
        await rm(abs, { force: true });
        removed++;
      } catch {
        // in use: the next cleanCoverTmp gets it
      }
    }
    return { removed };
  }

  /** Removes covers left behind (older than `maxAgeMs`, default one day). Run when the library is opened. */
  async cleanCoverTmp(maxAgeMs = 86_400_000): Promise<void> {
    const dir = this.coverTmpDir();
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return;
    }
    const limit = this.now() - maxAgeMs;
    for (const n of names) {
      const f = join(dir, n);
      try {
        if ((await stat(f)).mtimeMs < limit) await rm(f, { force: true, recursive: true });
      } catch {
        // vanished or in use
      }
    }
  }

  // ---- chapters ----
  private async writeText(slug: string, id: number, text: string): Promise<void> {
    await mkdir(join(this.storyDir(slug), "text"), { recursive: true });
    await writeFile(this.textPath(slug, id), text, "utf8");
  }

  /** Writes the text to a temporary file next to its final place; the caller renames it. A crash leaves only a `.new-*` file. */
  private async stageText(slug: string, text: string): Promise<string> {
    const dir = join(this.storyDir(slug), "text");
    await mkdir(dir, { recursive: true });
    const tmp = join(dir, `.new-${randomUUID()}.txt`);
    await writeFile(tmp, text, "utf8");
    return tmp;
  }

  /** A sourced story whose table of contents is still loading cannot be edited by hand (spec 4.8). */
  private assertTocDone(story: Row): void {
    if (story.source !== null && !story.toc_done) throw new InputError("Truyện đang tải mục lục, thử lại khi tải xong.");
  }

  async addChapter(slug: string, p: { input: string; title?: string; sourceUrl?: string }) {
    const story = this.storyRow(slug);
    this.assertTocDone(story);
    const text = await this.readInput(p.input);
    const hash = sha256(text);
    const title = p.title?.normalize("NFC").trim() || undefined;
    const warnings: string[] = [];
    if (p.sourceUrl) {
      const ex = this.db.get("SELECT * FROM chapters WHERE story_id = ? AND source_url = ?", story.id, p.sourceUrl);
      if (ex) {
        const contentChanged = hash !== ex.text_hash;
        const titleChanged = title !== undefined && title !== ex.title;
        if (contentChanged) {
          await this.writeText(slug, ex.id, text);
          this.db.run("UPDATE chapters SET text_hash = ?, updated_at = ?, fetch_state = NULL, fetch_error = NULL WHERE id = ?", hash, this.now(), ex.id);
        }
        if (titleChanged) {
          this.db.run("UPDATE chapters SET title = ?, updated_at = ? WHERE id = ?", title!, this.now(), ex.id);
          warnings.push(...(await this.syncNames(story.id)));
        }
        return { id: ex.id as number, slug, action: contentChanged ? ("updated" as const) : ("unchanged" as const), jobId: null as number | null, warnings };
      }
    }
    const finalTitle = title ?? deriveTitle(text);
    // The text goes to disk first (under a temporary name), then the rows, then the rename to text/<id>.txt: a failure in
    // between is undone here, and a crash leaves at worst a `.new-*` file or (in the tiny window after the transaction) a chapter
    // without its text file (spec 2026-12-04-dot1, CB-05).
    const tmp = await this.stageText(slug, text);
    let id: number;
    let jobId: number | null;
    try {
      ({ id, jobId } = this.db.tx(() => {
        const position = (this.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ?", story.id)!.n as number) + 1;
        const id = this.db.run(
          "INSERT INTO chapters (story_id, position, title, source_url, text_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
          story.id, position, finalTitle, p.sourceUrl || null, hash, this.now(), this.now(),
        ).id;
        return { id, jobId: this.settingsRow().auto_job ? this.addToAutoJob(id) : null };
      }));
    } catch (e) {
      await this.doRm(tmp).catch(() => {});
      throw e;
    }
    try {
      await this.doRename(tmp, this.textPath(slug, id));
    } catch (e) {
      this.db.tx(() => {
        this.db.run("DELETE FROM job_items WHERE chapter_id = ?", id);
        this.db.run("DELETE FROM chapters WHERE id = ?", id);
        this.db.run("DELETE FROM jobs WHERE kind != 'video' AND id NOT IN (SELECT DISTINCT job_id FROM job_items) AND status IN ('cho','dang-chay','tam-dung')");
      });
      await this.doRm(tmp).catch(() => {});
      throw e;
    }
    return { id, slug, action: "added" as const, jobId, warnings };
  }


  // ---- chapters and stories from a source (spec phase 6a, 4.4 and 4.5) ----
  findSourced(source: string, url: string): { slug: string } | null {
    const r = this.db.get("SELECT slug FROM stories WHERE source = ? AND source_url = ?", source, url);
    return r ? { slug: r.slug as string } : null;
  }

  /** The addresses of every story saved from a source (Discover marks them). */
  savedSourceUrls(): string[] {
    return this.db.all("SELECT source_url FROM stories WHERE source IS NOT NULL AND source_url IS NOT NULL").map((r) => r.source_url as string);
  }

  /** How many stories each source gave (Settings shows it beside the source's switch). */
  storiesBySource(): Record<string, number> {
    return Object.fromEntries(this.db.all("SELECT source, COUNT(*) AS n FROM stories WHERE source IS NOT NULL GROUP BY source").map((r) => [r.source as string, r.n as number]));
  }

  /** Adds the entries whose url is not there yet at the end, without text (`chua-tai`). One transaction; touches no job. */
  appendTocEntries(storyId: number, entries: TocEntry[]): number {
    return this.db.tx(() => {
      let pos = this.db.get("SELECT COALESCE(MAX(position), 0) AS n FROM chapters WHERE story_id = ?", storyId)!.n as number;
      let added = 0;
      for (const e of entries) {
        if (this.db.get("SELECT 1 FROM chapters WHERE story_id = ? AND source_url = ?", storyId, e.url)) continue;
        const title = e.title.normalize("NFC").trim() || `Chương ${e.index}`;
        this.db.run(
          "INSERT INTO chapters (story_id, position, title, source_url, source_title, text_hash, fetch_state, created_at, updated_at) VALUES (?, ?, ?, ?, ?, '', 'chua-tai', ?, ?)",
          storyId, ++pos, title, e.url, title, this.now(), this.now(),
        );
        added++;
      }
      return added;
    });
  }

  /**
   * Applies a freshly read table of contents in one transaction. State is read again inside it: a chapter the user deleted
   * (tombstone) is not added back, a title the user edited is kept. An untrusted toc writes nothing.
   */
  async applyToc(storyId: number, entries: TocEntry[], sourceName: string): Promise<TocApplyResult | { untrusted: string }> {
    const outcome = this.db.tx((): (Omit<TocApplyResult, "renameWarnings"> & { rename: boolean }) | { untrusted: string } => {
      const story = this.storyById(storyId);
      const known: KnownChapter[] = this.db
        .all("SELECT id, position, source_url, title, source_title, gone_at FROM chapters WHERE story_id = ?", storyId)
        .map((r) => ({ id: r.id as number, position: r.position as number, sourceUrl: (r.source_url as string | null) ?? null, title: r.title as string, sourceTitle: (r.source_title as string | null) ?? null, gone: r.gone_at != null }));
      const problem = tocTrustProblem(entries, known);
      if (problem !== null) return { untrusted: `${sourceName}: ${problem}` };
      const removed = new Set(this.db.all("SELECT source_url FROM source_removed WHERE story_id = ?", storyId).map((r) => r.source_url as string));
      const plan = planTocApply(known, entries, removed);
      const now = this.now();
      const indexOf = new Map(entries.map((e) => [e.url, e.index]));

      const newIds = new Map<string, number>();
      let tmpPos = known.reduce((m, c) => Math.max(m, c.position), 0);
      let skippedAudio = 0;
      plan.add.forEach((a, i) => {
        const title = a.title || `Chương ${indexOf.get(a.url)}`;
        const auto = story.auto_audio === 1 && i < AUTO_AUDIO_CAP ? 1 : 0;
        if (story.auto_audio === 1 && !auto) skippedAudio++;
        const r = this.db.run(
          "INSERT INTO chapters (story_id, position, title, source_url, source_title, text_hash, fetch_state, is_new, auto_audio, created_at, updated_at) VALUES (?, ?, ?, ?, ?, '', 'chua-tai', 1, ?, ?, ?)",
          storyId, ++tmpPos, title, a.url, title, auto, now, now,
        );
        newIds.set(a.url, r.id);
      });
      for (const t of plan.retitle) {
        if (t.title !== null) this.db.run("UPDATE chapters SET title = ?, source_title = ?, updated_at = ? WHERE id = ?", t.title, t.sourceTitle, now, t.id);
        else this.db.run("UPDATE chapters SET source_title = ? WHERE id = ?", t.sourceTitle, t.id);
      }
      for (const id of plan.gone) this.db.run("UPDATE chapters SET gone_at = ? WHERE id = ?", now, id);
      for (const id of plan.back) this.db.run("UPDATE chapters SET gone_at = NULL WHERE id = ?", id);
      plan.order.forEach((x, i) => this.db.run("UPDATE chapters SET position = ? WHERE id = ?", i + 1, typeof x === "number" ? x : newIds.get(x.url)!));
      this.db.run("UPDATE stories SET checked_at = ?, check_error = NULL, check_wanted = 0 WHERE id = ?", now, storyId);
      return {
        added: plan.add.length, retitled: plan.retitle.length, gone: plan.gone.length, back: plan.back.length,
        reordered: plan.reordered, skippedAudio, rename: plan.reordered || plan.retitle.some((t) => t.title !== null),
      };
    });
    if ("untrusted" in outcome) return outcome;
    const { rename, ...result } = outcome;
    return { ...result, renameWarnings: rename ? await this.syncNames(storyId) : [] };
  }

  /**
   * Applies the tail of a toc (see `planTailApply`): only adds chapters, as `applyToc` does (`is_new`, `auto_audio` up to
   * the cap), never renames, reorders or marks one gone. Sets `checked_at`, clears `check_error` and `check_wanted`.
   * Chapters added before old ones move those later, so file names are brought up to date.
   */
  async applyTail(storyId: number, entries: TocEntry[]): Promise<{ added: number; skippedAudio: number }> {
    const out = this.db.tx(() => {
      const story = this.storyById(storyId);
      const known: KnownChapter[] = this.db
        .all("SELECT id, position, source_url, title, source_title, gone_at FROM chapters WHERE story_id = ?", storyId)
        .map((r) => ({ id: r.id as number, position: r.position as number, sourceUrl: (r.source_url as string | null) ?? null, title: r.title as string, sourceTitle: (r.source_title as string | null) ?? null, gone: r.gone_at != null }));
      const removed = new Set(this.db.all("SELECT source_url FROM source_removed WHERE story_id = ?", storyId).map((r) => r.source_url as string));
      const plan = planTailApply(known, entries, removed);
      const now = this.now();
      const indexOf = new Map(entries.map((e) => [e.url, e.index]));
      const newIds = new Map<string, number>();
      let tmpPos = known.reduce((m, c) => Math.max(m, c.position), 0);
      let skippedAudio = 0;
      plan.add.forEach((a, i) => {
        const title = a.title || `Chương ${indexOf.get(a.url)}`;
        const auto = story.auto_audio === 1 && i < AUTO_AUDIO_CAP ? 1 : 0;
        if (story.auto_audio === 1 && !auto) skippedAudio++;
        const r = this.db.run(
          "INSERT INTO chapters (story_id, position, title, source_url, source_title, text_hash, fetch_state, is_new, auto_audio, created_at, updated_at) VALUES (?, ?, ?, ?, ?, '', 'chua-tai', 1, ?, ?, ?)",
          storyId, ++tmpPos, title, a.url, title, auto, now, now,
        );
        newIds.set(a.url, r.id);
      });
      plan.order.forEach((x, i) => this.db.run("UPDATE chapters SET position = ? WHERE id = ?", i + 1, typeof x === "number" ? x : newIds.get(x.url)!));
      this.db.run("UPDATE stories SET checked_at = ?, check_error = NULL, check_wanted = 0 WHERE id = ?", now, storyId);
      const lastOld = plan.order.map((x) => typeof x === "number").lastIndexOf(true);
      const moved = plan.order.slice(0, lastOld + 1).some((x) => typeof x !== "number");
      return { added: plan.add.length, skippedAudio, moved };
    });
    if (out.moved) await this.syncNames(storyId);
    return { added: out.added, skippedAudio: out.skippedAudio };
  }

  markTocDone(storyId: number): void {
    // checked_at: the toc just read counts as a first check, so the due scan does not check it again at once.
    this.db.run("UPDATE stories SET toc_done = 1, toc_next = NULL, checked_at = COALESCE(checked_at, ?) WHERE id = ?", this.now(), storyId);
  }

  /** Where the toc download stands: the next page to read and the page count seen so far. */
  setTocProgress(storyId: number, next: number, pages: number): void {
    this.db.run("UPDATE stories SET toc_next = ?, toc_pages = ? WHERE id = ?", next, pages, storyId);
  }

  /** Chapters a content sync may touch: from the source, with text, still listed, in the (optional) position range. */
  syncTargets(slug: string, range?: { from: number; to: number }): number[] {
    const s = this.storyRow(slug);
    let from = 1;
    let to = Number.MAX_SAFE_INTEGER;
    if (range) {
      const n = this.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ?", s.id)!.n as number;
      if (!Number.isInteger(range.from) || !Number.isInteger(range.to) || range.from < 1 || range.from > range.to || range.to > n) {
        throw new InputError(`Khoảng chương phải từ 1 đến ${n}.`);
      }
      ({ from, to } = range);
    }
    return this.db
      .all(
        "SELECT id FROM chapters WHERE story_id = ? AND source_url IS NOT NULL AND fetch_state IS NULL AND gone_at IS NULL AND position BETWEEN ? AND ? ORDER BY position",
        s.id, from, to,
      )
      .map((r) => r.id as number);
  }

  /** The count and a time estimate (one request a second per host) shown before a sync. */
  previewSync(slug: string, range?: { from: number; to: number }): { chapters: number; seconds: number } {
    const chapters = this.syncTargets(slug, range).length;
    return { chapters, seconds: chapters };
  }

  requestSync(slug: string, range?: { from: number; to: number }): number {
    const ids = this.syncTargets(slug, range);
    this.db.tx(() => {
      this.reopen(this.storyRow(slug));
      for (const id of ids) this.db.run("UPDATE chapters SET sync_wanted = 1 WHERE id = ?", id);
    });
    return ids.length;
  }

  nextSyncChapter(storyId: number): { id: number; sourceUrl: string; textHash: string; sourceHash: string | null } | null {
    const r = this.db.get(
      "SELECT id, source_url, text_hash, source_hash FROM chapters WHERE story_id = ? AND sync_wanted = 1 AND fetch_state IS NULL AND source_url IS NOT NULL ORDER BY position LIMIT 1",
      storyId,
    );
    return r ? { id: r.id as number, sourceUrl: r.source_url as string, textHash: r.text_hash as string, sourceHash: (r.source_hash as string | null) ?? null } : null;
  }

  clearSyncWanted(chapterId: number): void {
    this.db.run("UPDATE chapters SET sync_wanted = 0 WHERE id = ?", chapterId);
  }

  /**
   * Applies source text (already normalized) to a chapter by the sync table. Every write is conditional on the
   * `text_hash` the caller read, so an edit made meanwhile is never overwritten: then (or when the chapter or its story
   * is gone) the answer is "skipped". Audio is never regenerated: a changed text only makes the audio outdated.
   */
  async applySyncedText(chapterId: number, text: string, expectedTextHash: string): Promise<SyncDecision | "skipped"> {
    const ch = this.db.get("SELECT id, story_id, text_hash, source_hash FROM chapters WHERE id = ? AND fetch_state IS NULL", chapterId);
    const story = ch && this.db.get("SELECT slug FROM stories WHERE id = ?", ch.story_id);
    if (!ch || !story || ch.text_hash !== expectedTextHash) return "skipped";
    const h = sha256(text);
    const decision = syncDecision(h, ch.text_hash as string, (ch.source_hash as string | null) ?? null);
    const cond = "WHERE id = ? AND text_hash = ? AND fetch_state IS NULL";
    if (decision === "same") {
      return this.db.run(`UPDATE chapters SET source_hash = ?, conflict_hash = NULL ${cond}`, h, chapterId, expectedTextHash).changes ? decision : "skipped";
    }
    if (decision === "kept-edit") {
      return this.db.run(`UPDATE chapters SET conflict_hash = NULL ${cond}`, chapterId, expectedTextHash).changes ? decision : "skipped";
    }
    if (decision === "conflict") {
      return this.db.run(`UPDATE chapters SET conflict_hash = ? ${cond}`, h, chapterId, expectedTextHash).changes ? decision : "skipped";
    }
    // update: the row first (conditional), then the file; a failed rename puts the row back.
    const slug = story.slug as string;
    const dir = join(this.storyDir(slug), "text");
    const tmp = join(dir, `.new-${randomUUID()}.txt`);
    try {
      await writeFile(tmp, text, "utf8"); // no mkdir: a story folder that is gone stays gone
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT" && !existsSync(this.storyDir(slug))) return "skipped";
      throw e;
    }
    const changed = this.db.run(
      `UPDATE chapters SET text_hash = ?, source_hash = ?, conflict_hash = NULL, updated_at = ? ${cond}`,
      h, h, this.now(), chapterId, expectedTextHash,
    ).changes;
    if (!changed) {
      await this.doRm(tmp).catch(() => {});
      return "skipped";
    }
    try {
      await this.doRename(tmp, this.textPath(slug, chapterId));
    } catch (e) {
      await this.doRm(tmp).catch(() => {});
      this.db.run("UPDATE chapters SET text_hash = ?, source_hash = ? WHERE id = ? AND text_hash = ?", expectedTextHash, ch.source_hash, chapterId, h);
      if ((e as NodeJS.ErrnoException).code === "ENOENT" && !existsSync(this.storyDir(slug))) return "skipped";
      throw e;
    }
    return "update";
  }

  /** "Giữ bản của tôi": the source's current version counts as seen. */
  resolveConflict(chapterId: number, _choice: "mine"): void {
    this.db.run("UPDATE chapters SET source_hash = conflict_hash, conflict_hash = NULL WHERE id = ? AND conflict_hash IS NOT NULL", chapterId);
  }

  /** "Dùng bản từ nguồn": overwrites the text with the source's (already normalized) and clears the conflict. */
  async replaceWithSource(chapterId: number, text: string): Promise<void> {
    const ch = this.db.get("SELECT id, story_id FROM chapters WHERE id = ?", chapterId);
    const story = ch && this.db.get("SELECT slug FROM stories WHERE id = ?", ch.story_id);
    if (!ch || !story) return; // deleted meanwhile: nothing to write
    const slug = story.slug as string;
    const tmp = join(this.storyDir(slug), "text", `.new-${randomUUID()}.txt`);
    try {
      await writeFile(tmp, text, "utf8"); // no mkdir: a story folder that is gone stays gone
      await this.doRename(tmp, this.textPath(slug, chapterId));
    } catch (e) {
      await this.doRm(tmp).catch(() => {});
      if ((e as NodeJS.ErrnoException).code === "ENOENT" && !existsSync(this.storyDir(slug))) return;
      throw e;
    }
    const hash = sha256(text);
    this.db.run(
      "UPDATE chapters SET text_hash = ?, source_hash = ?, conflict_hash = NULL, fetch_state = NULL, fetch_error = NULL, updated_at = ? WHERE id = ?",
      hash, hash, this.now(), chapterId,
    );
  }

  /**
   * Stores downloaded text: a temporary file first, renamed to `text/<id>.txt`, then the row says it has text.
   * Returns false, writing nothing, when the chapter or its story was deleted meanwhile.
   */
  async storeFetchedText(chapterId: number, text: string): Promise<boolean> {
    // fetch_state NULL = the chapter already has text (e.g. the user uploaded it): a late download never replaces it.
    const ch = this.db.get("SELECT id, story_id FROM chapters WHERE id = ? AND fetch_state IS NOT NULL", chapterId);
    const story = ch && this.db.get("SELECT slug FROM stories WHERE id = ?", ch.story_id);
    if (!ch || !story) return false;
    const slug = story.slug as string;
    const dir = join(this.storyDir(slug), "text");
    const tmp = join(dir, `.new-${randomUUID()}.txt`);
    try {
      await writeFile(tmp, text, "utf8"); // no mkdir: a story folder that is gone stays gone
      await this.doRename(tmp, this.textPath(slug, chapterId));
    } catch (e) {
      await this.doRm(tmp).catch(() => {});
      if ((e as NodeJS.ErrnoException).code === "ENOENT" && !existsSync(this.storyDir(slug))) return false;
      throw e;
    }
    const hash = sha256(text);
    const changes = this.db.tx(() => {
      const r = this.db.run(
        "UPDATE chapters SET text_hash = ?, source_hash = ?, fetch_state = NULL, fetch_error = NULL, fetched_at = ?, updated_at = ? WHERE id = ? AND fetch_state IS NOT NULL",
        hash, hash, this.now(), this.now(), chapterId,
      );
      if (r.changes > 0) {
        const u = this.db.run("UPDATE chapters SET auto_audio = 0 WHERE id = ? AND auto_audio = 1", chapterId);
        if (u.changes > 0) this.addToAutoJob(chapterId);
      }
      return r.changes;
    });
    if (changes === 0) {
      // The chapter is gone, or got text meanwhile (then the file is the user's, keep it).
      if (!this.db.get("SELECT 1 FROM chapters WHERE id = ?", chapterId)) await this.doRm(this.textPath(slug, chapterId)).catch(() => {});
      return false;
    }
    return true;
  }

  setFetchState(chapterId: number, state: "bi-khoa" | "loi-tai", error?: string): void {
    this.db.run("UPDATE chapters SET fetch_state = ?, fetch_error = ?, fetched_at = ? WHERE id = ? AND fetch_state IS NOT NULL", state, state === "loi-tai" ? (error ?? null) : null, this.now(), chapterId);
  }

  /** Marks the `chua-tai` chapters after `afterPosition` as locked without opening them (`fetched_at` NULL = inferred). */
  markRestLocked(storyId: number, afterPosition: number): number {
    return this.db.run(
      "UPDATE chapters SET fetch_state = 'bi-khoa', fetch_error = NULL, fetched_at = NULL WHERE story_id = ? AND position > ? AND fetch_state = 'chua-tai' AND force_open = 0",
      storyId, afterPosition,
    ).changes;
  }

  setStoryFetchError(storyId: number, message: string | null): void {
    this.db.run("UPDATE stories SET fetch_error = ? WHERE id = ?", message, storyId);
  }

  /**
   * What the source worker has to do, in the order it takes it: the chapters the user chose, a manual check, every
   * download, the daily (tail) checks, then every sync, each group oldest story first. Stories of a stopped source
   * and stories with an error give nothing; a paused story only gives chosen chapters, a manual check and a sync.
   * The work is derived from the database (flags and chapter states), there is no queue table.
   */
  sourceWork(): { storyId: number; slug: string; source: string; sourceUrl: string; tocDone: boolean; tocNext: number | null; kind: WorkKind }[] {
    const pick = (kind: WorkKind, where: string) =>
      this.db
        .all(
          `SELECT id, slug, source, source_url, toc_done, toc_next FROM stories WHERE source IS NOT NULL AND fetch_error IS NULL AND source NOT IN (SELECT source FROM source_stops) AND ${where} ORDER BY created_at, id`,
        )
        .map((r) => ({ storyId: r.id as number, slug: r.slug as string, source: r.source as string, sourceUrl: r.source_url as string, tocDone: !!r.toc_done, tocNext: (r.toc_next ?? null) as number | null, kind }));
    const pending = "EXISTS (SELECT 1 FROM chapters c WHERE c.story_id = stories.id AND c.fetch_state = 'chua-tai' AND c.gone_at IS NULL";
    return [
      ...pick("selected", `${pending} AND c.force_open = 1)`),
      ...pick("check", "check_wanted = 1 AND toc_done = 1"),
      ...pick("download", `paused = 0 AND (toc_done = 0 OR ${pending} AND c.force_open = 0))`), // chosen chapters are "selected"
      ...pick("tail", "paused = 0 AND check_wanted = 2 AND toc_done = 1"),
      ...pick("sync", "EXISTS (SELECT 1 FROM chapters c WHERE c.story_id = stories.id AND c.sync_wanted = 1 AND c.fetch_state IS NULL AND c.source_url IS NOT NULL)"),
    ];
  }

  private sourceStopOf(source: string | null): SourceStop | null {
    if (source === null) return null;
    const r = this.db.get("SELECT kind, message, retry_at FROM source_stops WHERE source = ?", source);
    return r ? { kind: r.kind as StopKind, message: r.message as string, retryAt: (r.retry_at ?? null) as number | null } : null;
  }

  /** Records that the background work must leave this source alone; a newer stop replaces the older one. */
  setSourceStop(source: string, stop: SourceStop): void {
    this.db.run(
      "INSERT INTO source_stops (source, kind, message, retry_at, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(source) DO UPDATE SET kind = excluded.kind, message = excluded.message, retry_at = excluded.retry_at, at = excluded.at",
      source, stop.kind, stop.message, stop.retryAt, this.now(),
    );
  }

  clearSourceStop(source: string): void {
    this.db.run("DELETE FROM source_stops WHERE source = ?", source);
  }

  /** Every stopped source, with the number of its stories whose check is still waiting. */
  sourceStops(): (SourceStop & { source: string; waitingChecks: number })[] {
    return this.db.all("SELECT source, kind, message, retry_at FROM source_stops ORDER BY at, source").map((r) => ({
      source: r.source as string,
      kind: r.kind as StopKind,
      message: r.message as string,
      retryAt: (r.retry_at ?? null) as number | null,
      waitingChecks: this.db.get("SELECT COUNT(*) AS n FROM stories WHERE source = ? AND check_wanted > 0", r.source)!.n as number,
    }));
  }

  /** A button that asks for downloading clears the error of the story and the stop of its source. */
  private reopen(s: Row): void {
    this.db.run("UPDATE stories SET fetch_error = NULL WHERE id = ?", s.id);
    if (s.source !== null && s.source !== undefined) this.db.run("DELETE FROM source_stops WHERE source = ?", s.source);
  }

  /** Clears the error of the story and the stop of its source. */
  reopenStory(slug: string): void {
    this.db.tx(() => this.reopen(this.storyRow(slug)));
  }

  /** "Dừng": the story keeps its `chua-tai` chapters but asks for nothing; the user must ask again. */
  pauseStory(slug: string): void {
    const s = this.sourcedStory(slug);
    this.db.tx(() => {
      this.db.run("UPDATE stories SET paused = 1, check_wanted = 0 WHERE id = ?", s.id);
      this.db.run("UPDATE chapters SET sync_wanted = 0, force_open = 0 WHERE story_id = ?", s.id);
    });
  }

  /** "Tiếp tục": ends the pause, clears the story error and the stop of the source. `loi-tai` chapters stay as they are. */
  resumeFetch(slug: string): void {
    const s = this.storyRow(slug);
    this.db.tx(() => {
      this.db.run("UPDATE stories SET paused = 0 WHERE id = ?", s.id);
      this.reopen(s);
    });
  }

  /** The user picks chapters to download: they go first and are really opened. */
  selectForDownload(slug: string, ids: number[]): { queued: number; skipped: number } {
    const s = this.sourcedStory(slug);
    return this.db.tx(() => {
      this.reopen(s);
      let queued = 0;
      for (const id of ids) {
        const n = this.db.run(
          "UPDATE chapters SET fetch_state = 'chua-tai', fetch_error = NULL, fetched_at = NULL, force_open = 1 WHERE id = ? AND story_id = ? AND source_url IS NOT NULL AND gone_at IS NULL AND fetch_state IN ('chua-tai', 'loi-tai', 'bi-khoa')",
          id, s.id,
        ).changes;
        queued += n > 0 ? 1 : 0;
      }
      return { queued, skipped: ids.length - queued };
    });
  }

  private sourcedStory(slug: string): Row {
    const s = this.storyRow(slug);
    if (s.source === null) throw new InputError("Truyện này không lấy từ nguồn.");
    return s;
  }

  requestCheck(slug: string): void {
    const s = this.sourcedStory(slug);
    if (!s.toc_done) throw new InputError("Truyện chưa tải xong mục lục.");
    this.db.tx(() => {
      this.reopen(s);
      this.db.run("UPDATE stories SET check_wanted = 1 WHERE id = ?", s.id); // also turns a waiting tail check (2) into a full one
    });
  }

  /**
   * Once per local day: queues a tail check (`check_wanted = 2`) for every story that is checked automatically, and
   * clears the stops that a new day cures (network, 429 without a time still ahead). The day is saved in the same
   * transaction. Returns the number of stories queued.
   */
  queueDailyChecks(now: Date, enabled: (sourceId: string) => boolean): number {
    const pad = (n: number) => String(n).padStart(2, "0");
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return this.db.tx(() => {
      if (this.settingsRow().daily_check === today) return 0;
      this.db.run("UPDATE settings SET daily_check = ? WHERE id = 1", today);
      this.db.run("DELETE FROM source_stops WHERE kind IN ('limited', 'network') AND (retry_at IS NULL OR retry_at <= ?)", now.getTime());
      const due = this.db
        .all("SELECT id, source FROM stories WHERE source IS NOT NULL AND auto_check = 1 AND toc_done = 1 AND paused = 0 AND fetch_error IS NULL AND check_wanted = 0 AND (checked_at IS NULL OR checked_at < ?)", midnight)
        .filter((r) => enabled(r.source as string));
      for (const r of due) this.db.run("UPDATE stories SET check_wanted = 2 WHERE id = ?", r.id);
      return due.length;
    });
  }

  setSourceOptions(slug: string, p: { autoCheck?: boolean; autoAudio?: boolean }): void {
    const s = this.sourcedStory(slug);
    if (p.autoCheck !== undefined) this.db.run("UPDATE stories SET auto_check = ? WHERE id = ?", p.autoCheck ? 1 : 0, s.id);
    if (p.autoAudio !== undefined) this.db.run("UPDATE stories SET auto_audio = ? WHERE id = ?", p.autoAudio ? 1 : 0, s.id);
    // Turned off: the chapters still waiting for their text (locked ones) must not be queued when it comes later.
    if (p.autoAudio === false) this.db.run("UPDATE chapters SET auto_audio = 0 WHERE story_id = ?", s.id);
  }

  markNewSeen(slug: string): void {
    const s = this.sourcedStory(slug);
    this.db.run("UPDATE chapters SET is_new = 0 WHERE story_id = ?", s.id);
  }

  /** "Thử mở lại": a locked chapter goes back to `chua-tai` and is opened even after a locked streak. */
  retryLocked(chapterId: number): void {
    const ch = this.chapterRow(chapterId);
    this.sourcedStory(this.storyById(ch.story_id).slug as string);
    if (ch.fetch_state !== "bi-khoa") throw new InputError("Chương này không bị khoá.");
    this.db.tx(() => {
      this.reopen(this.storyById(ch.story_id as number));
      this.db.run("UPDATE chapters SET fetch_state = 'chua-tai', fetch_error = NULL, fetched_at = NULL, force_open = 1 WHERE id = ?", chapterId);
    });
  }

  /** Forgets the chapters the user deleted and asks for a check, which brings them back. Returns how many were forgotten. */
  restoreRemoved(slug: string): number {
    const s = this.sourcedStory(slug);
    if (!s.toc_done) throw new InputError("Truyện chưa tải xong mục lục.");
    return this.db.tx(() => {
      const n = this.db.run("DELETE FROM source_removed WHERE story_id = ?", s.id).changes;
      this.reopen(s);
      this.db.run("UPDATE stories SET check_wanted = 1 WHERE id = ?", s.id);
      return n;
    });
  }

  /** The first chapter still to download; with `chosenOnly`, the first one the user chose (`force_open`). */
  nextPendingChapter(storyId: number, chosenOnly = false): { id: number; position: number; sourceUrl: string; forceOpen: boolean } | null {
    const r = this.db.get(
      `SELECT id, position, source_url, force_open FROM chapters WHERE story_id = ? AND fetch_state = 'chua-tai' AND gone_at IS NULL${chosenOnly ? " AND force_open = 1" : ""} ORDER BY position LIMIT 1`,
      storyId,
    );
    return r ? { id: r.id as number, position: r.position as number, sourceUrl: r.source_url as string, forceOpen: r.force_open === 1 } : null;
  }

  clearForceOpen(chapterId: number): void {
    this.db.run("UPDATE chapters SET force_open = 0 WHERE id = ?", chapterId);
  }

  /** The locked chapters of a story (not gone), in order: the "lock wall" a check walks along. */
  lockWall(storyId: number): { id: number; sourceUrl: string; position: number }[] {
    return this.db
      .all("SELECT id, source_url, position FROM chapters WHERE story_id = ? AND fetch_state = 'bi-khoa' AND gone_at IS NULL AND source_url IS NOT NULL ORDER BY position", storyId)
      .map((r) => ({ id: r.id as number, sourceUrl: r.source_url as string, position: r.position as number }));
  }

  /** The chapter was opened and is still locked. */
  noteStillLocked(chapterId: number): void {
    this.db.run("UPDATE chapters SET fetched_at = ? WHERE id = ? AND fetch_state = 'bi-khoa'", this.now(), chapterId);
  }

  /** A locked chapter turned out to be open: it is new to the reader, and may join the auto job once its text is stored. */
  markUnlocked(chapterId: number, autoAudio: boolean): void {
    this.db.run("UPDATE chapters SET is_new = 1, auto_audio = ? WHERE id = ? AND fetch_state IS NOT NULL", autoAudio ? 1 : 0, chapterId);
  }

  /** A check that could not finish: the reason is shown, the request is cleared and the next one waits for the interval. */
  /** Rows in auto jobs, to count what a check queued. */
  autoItemCount(): number {
    return this.db.get("SELECT COUNT(*) AS n FROM job_items ji JOIN jobs j ON j.id = ji.job_id WHERE j.kind = 'auto'")!.n as number;
  }

  retryFetch(chapterId: number): void {
    const ch = this.chapterRow(chapterId);
    this.db.tx(() => {
      this.reopen(this.storyById(ch.story_id as number));
      // A paused story downloads only the chapters the user chose: a retried one counts as chosen there.
      this.db.run("UPDATE chapters SET fetch_state = 'chua-tai', fetch_error = NULL, force_open = (SELECT paused FROM stories WHERE id = chapters.story_id) WHERE id = ? AND fetch_state = 'loi-tai'", chapterId);
    });
  }

  retryFetchFailed(slug: string): number {
    const s = this.storyRow(slug);
    this.reopen(s);
    return this.db.run("UPDATE chapters SET fetch_state = 'chua-tai', fetch_error = NULL, force_open = ? WHERE story_id = ? AND fetch_state = 'loi-tai'", s.paused ? 1 : 0, s.id).changes;
  }

  /** Puts the chapter in the open auto job (status `cho`, not yet started), creating it if needed. */
  private addToAutoJob(chapterId: number): number {
    let job = this.db.get("SELECT id FROM jobs WHERE kind = 'auto' AND status = 'cho' AND closed = 0 ORDER BY id LIMIT 1");
    const jobId = job ? (job.id as number) : this.newJob("auto");
    this.db.run("INSERT INTO job_items (job_id, chapter_id, status) VALUES (?, ?, 'cho')", jobId, chapterId);
    return jobId;
  }

  newJob(kind: "manual" | "auto" | "video"): number {
    const order = this.db.get("SELECT COALESCE(MAX(queue_order), 0) + 1 AS n FROM jobs")!.n as number;
    return this.db.run("INSERT INTO jobs (kind, status, queue_order, created_at, closed) VALUES (?, 'cho', ?, ?, ?)", kind, order, this.now(), kind === "video" ? 1 : 0).id;
  }

  async updateChapter(id: number, input: string) {
    const ch = this.chapterRow(id);
    const story = this.storyById(ch.story_id);
    const text = await this.readInput(input);
    const hash = sha256(text);
    if (hash === ch.text_hash) return { id, action: "unchanged" as const, state: this.chapterStatus(ch, story, this.settingsRow()).state };
    await this.writeText(story.slug, id, text);
    // A chapter that had no text (not downloaded, locked, failed) has text now.
    this.db.run("UPDATE chapters SET text_hash = ?, updated_at = ?, fetch_state = NULL, fetch_error = NULL WHERE id = ?", hash, this.now(), id);
    await scanChapter(this, id).catch(() => {});
    return { id, action: "updated" as const, state: this.chapterStatus(this.chapterRow(id), story, this.settingsRow()).state };
  }

  // ---- the reading: what is really sent to the voice service (spec 2026-12-28-ban-doc-tts) ----
  private speechRow(id: number): { base: string[]; mine: string[] } | undefined {
    const r = this.db.get("SELECT base, text FROM chapter_speech WHERE chapter_id = ?", id);
    return r && { base: (r.base as string).split("\n"), mine: (r.text as string).split("\n") };
  }

  /** For the worker: turns the chapter's text into the hand-edited reading; undefined = nothing was edited. */
  speechReader(id: number): ((raw: string) => string[]) | undefined {
    const s = this.speechRow(id);
    const ch = this.chapterRow(id);
    const story = this.storyById(ch.story_id);
    // The rules are read now, not when the closure runs: the reading stays the one the audio is marked with.
    const rules = effectiveRules(this, story);
    if (!s && ch.rules_hash == null && isScanned(this, ch, story)) return undefined;
    return (raw) => (s ? mergeSpeech(s.base, s.mine, autoSpeech(raw, rules)).lines : autoSpeech(raw, rules));
  }

  /**
   * The text and its reading for the compare screen. `base` = the automatic reading `mine` was edited from (it may be
   * older than the text: the screen merges). `token` goes back to `saveReading`.
   */
  async chapterReading(id: number) {
    const ch = this.chapterRow(id);
    if (ch.fetch_state !== null) throw new InputError("Chương chưa có nội dung.");
    // Scan first so the token is the one the chapter keeps.
    await scanChapter(this, id).catch(() => {});
    const now = this.chapterRow(id);
    const story = this.storyById(now.story_id);
    const rules = effectiveRules(this, story);
    const s = this.speechRow(id);
    const raw = normalizeStoredText(await readFile(this.textPath(story.slug, id), "utf8"));
    const auto = autoSpeech(raw, rules);
    return { id, title: now.title as string, raw, base: s?.base ?? auto, mine: s?.mine ?? auto, edited: !!s, token: contentHash(now), rules };
  }

  /**
   * Saves both sides of the compare screen. `raw` absent = the text was not touched. A reading equal to the automatic
   * one is not stored. Refused when the chapter changed since `token` was read.
   */
  async saveReading(id: number, p: { raw?: string; speech: string; token: string }) {
    const ch = this.chapterRow(id);
    const story = this.storyById(ch.story_id);
    const stale = () => new InputError("Nội dung chương đã thay đổi ở nơi khác. Đóng màn hình này rồi mở lại để xem bản mới.");
    if (ch.fetch_state !== null || contentHash(ch) !== p.token) throw stale();
    const path = this.textPath(story.slug, id);
    const raw = p.raw === undefined ? normalizeStoredText(await readFile(path, "utf8")) : this.checkText(p.raw);
    const mine = speechLines(p.speech);
    if (!hasWords(mine)) throw new InputError("Bản gửi TTS không có chữ nào để đọc.");
    const base = autoSpeech(raw, effectiveRules(this, story)).join("\n");
    const text = mine.join("\n");
    const speechHash = text === base ? null : sha256(`${base}\0${text}`);
    const textHash = p.raw === undefined ? (ch.text_hash as string) : sha256(raw);
    const tmp = textHash === ch.text_hash ? null : await this.stageText(story.slug, raw);
    try {
      const done = this.db.tx(() => {
        const n = this.db.run(
          "UPDATE chapters SET text_hash = ?, speech_hash = ?, updated_at = ? WHERE id = ? AND text_hash = ? AND speech_hash IS ? AND fetch_state IS NULL",
          textHash, speechHash, this.now(), id, ch.text_hash, ch.speech_hash,
        ).changes;
        if (n === 0) return false;
        this.db.run("DELETE FROM chapter_speech WHERE chapter_id = ?", id);
        if (speechHash !== null) this.db.run("INSERT INTO chapter_speech (chapter_id, base, text) VALUES (?, ?, ?)", id, base, text);
        return true;
      });
      if (!done) throw stale();
      if (tmp) await this.doRename(tmp, path);
    } catch (e) {
      if (tmp) await this.doRm(tmp).catch(() => {});
      // The rename failed after the rows were written: the old text is still on disk, so its hash goes back.
      if (tmp) this.db.run("UPDATE chapters SET text_hash = ? WHERE id = ? AND text_hash = ? AND speech_hash IS ?", ch.text_hash, id, textHash, speechHash);
      throw e;
    }
    await scanChapter(this, id).catch(() => {});
    return { id, edited: speechHash !== null, state: this.chapterStatus(this.chapterRow(id), story, this.settingsRow()).state };
  }

  async setChapter(id: number, p: { title: string }) {
    const ch = this.chapterRow(id);
    const title = p.title.normalize("NFC").trim();
    if (title === "") throw new InputError("Tiêu đề không được để trống.");
    this.db.run("UPDATE chapters SET title = ?, updated_at = ? WHERE id = ?", title, this.now(), id);
    return { id, title, warnings: await this.syncNames(ch.story_id) };
  }

  async moveChapter(id: number, to: number) {
    const ch = this.chapterRow(id);
    this.assertTocDone(this.storyById(ch.story_id));
    const ids = this.db.all("SELECT id FROM chapters WHERE story_id = ? ORDER BY position", ch.story_id).map((r) => r.id as number);
    if (!Number.isInteger(to) || to < 1 || to > ids.length) throw new InputError(`Vị trí phải từ 1 đến ${ids.length}.`);
    this.db.tx(() => {
      ids.splice(ids.indexOf(id), 1);
      ids.splice(to - 1, 0, id);
      ids.forEach((cid, i) => this.db.run("UPDATE chapters SET position = ? WHERE id = ?", i + 1, cid));
    });
    return { id, from: ch.position as number, to, warnings: await this.syncNames(ch.story_id) };
  }

  async deleteChapter(id: number) {
    const ch = this.chapterRow(id);
    const story = this.storyById(ch.story_id);
    this.assertTocDone(story);
    this.db.tx(() => {
      this.db.run("UPDATE job_items SET status = 'bo-qua', chapter_id = NULL, note = 'chương đã bị xoá' WHERE chapter_id = ?", id);
      this.db.run("DELETE FROM chapters WHERE id = ?", id);
      if (ch.source_url !== null && story.source !== null) this.db.run("INSERT OR IGNORE INTO source_removed (story_id, source_url) VALUES (?, ?)", story.id, ch.source_url);
      this.db.run("UPDATE chapters SET position = position - 1 WHERE story_id = ? AND position > ?", story.id, ch.position);
    });
    const warnings: string[] = [];
    if (ch.audio_file !== null) await this.removeOutFiles(story.slug, ch.audio_file, warnings);
    await this.doRm(this.textPath(story.slug, id)).catch(() => {});
    await this.doRm(this.workDir(id)).catch(() => {});
    warnings.push(...(await this.syncNames(story.id)));
    return { id, deletedAudio: ch.audio_file !== null, warnings };
  }

  async showChapter(id: number, withText = false) {
    const ch = this.chapterRow(id);
    const story = this.storyById(ch.story_id);
    const status = this.chapterStatus(ch, story, this.settingsRow());
    const job = this.db.get(
      "SELECT j.id FROM job_items ji JOIN jobs j ON j.id = ji.job_id WHERE ji.chapter_id = ? AND ji.status != 'bo-qua' AND j.status IN ('cho','dang-chay','tam-dung') LIMIT 1",
      id,
    );
    return {
      ...status,
      story: story.slug as string,
      inJob: (job?.id as number | undefined) ?? null,
      ...(withText ? { text: await readFile(this.textPath(story.slug, id), "utf8") } : {}),
    };
  }

  // ---- status ----
  queueInfo() {
    const s = this.settingsRow();
    const w = this.db.get("SELECT * FROM worker WHERE id = 1");
    return {
      paused: !!s.queue_paused,
      pauseReason: (s.pause_reason as string | null) ?? null,
      worker: w ? { name: w.name as string, pid: w.pid as number, since: w.started_at as number, heartbeat: w.heartbeat_at as number } : null,
      pendingJobs: this.db.get("SELECT COUNT(*) AS n FROM jobs WHERE status IN ('cho','dang-chay','tam-dung')")!.n as number,
    };
  }

  async getStatus(slug?: string, o: { outdated?: boolean } = {}) {
    const defaults = this.settingsRow();
    const stories = slug ? [this.storyRow(slug)] : this.db.all("SELECT * FROM stories ORDER BY sort_order, id");
    const active = this.cacheInUse();
    const keys = new Map<string, string | null>();
    return {
      defaults: this.getDefaults(),
      queue: this.queueInfo(),
      stories: stories.map((s) => {
        let chapters = this.db.all("SELECT * FROM chapters WHERE story_id = ? ORDER BY position", s.id).map((c) => this.chapterStatus(c, s, defaults, active, keys));
        if (o.outdated) chapters = chapters.filter((c) => c.state === "lech" || c.state === "mat-file");
        return { slug: s.slug as string, name: s.name as string, chapters };
      }),
    };
  }

  // ---- file names in out/ ----
  /** Records the file names the chapters of a story should have, then renames what can be renamed. */
  async syncNames(storyId: number): Promise<string[]> {
    this.db.tx(() => {
      for (const c of this.db.all("SELECT id, position, title, audio_file FROM chapters WHERE story_id = ? AND audio_file IS NOT NULL", storyId)) {
        const wanted = chapterFileName(c.position, c.title);
        this.db.run("UPDATE chapters SET wanted_file = ?, rename_pending = ? WHERE id = ?", wanted, wanted === c.audio_file ? 0 : 1, c.id);
      }
    });
    return [...(await this.retryPending(storyId))];
  }

  /**
   * Is the folder or file a pending delete points at still in use? Only the three shapes this class writes are accepted:
   * `<slug>`, `<slug>/out/<name>.mp3|srt` and `.work/.trash/<name>`. Anything else (`..`, an absolute path) is dropped, never deleted.
   * "alive" means a story with that slug exists, or a chapter of the story has (or would get) that file name: the slug and
   * the name are rebuilt from the same inputs when a story or chapter is created again, so they can collide with an old pending row.
   */
  private pendingState(rel: string): "delete" | "alive" | "unknown" {
    const parts = rel.split(/[\\/]+/).filter((x) => x !== "");
    const slugLike = (x: string | undefined) => x !== undefined && /^[a-z0-9-]{1,40}$/.test(x);
    if (parts.length === 1 && slugLike(parts[0])) return this.db.get("SELECT 1 FROM stories WHERE slug = ?", parts[0]) ? "alive" : "delete";
    if (parts.length === 3 && slugLike(parts[0]) && parts[1] === "out" && /^[^\\/]+\.(mp3|srt)$/.test(parts[2]!)) {
      const s = this.db.get("SELECT id FROM stories WHERE slug = ?", parts[0]);
      if (!s) return "delete";
      const name = parts[2]!.replace(/\.(mp3|srt)$/, "");
      const mine = this.db
        .all("SELECT position, title, audio_file, wanted_file FROM chapters WHERE story_id = ?", s.id)
        .some((ch) => ch.audio_file === name || ch.wanted_file === name || chapterFileName(ch.position, ch.title) === name);
      return mine ? "alive" : "delete";
    }
    if (parts.length === 3 && parts[0] === "_assets" && (parts[1] === "video" || parts[1] === "sound") && /^\d+\.(mp4|m4a)$/.test(parts[2]!)) {
      return this.db.get("SELECT 1 FROM assets WHERE kind = ? AND file = ?", parts[1], parts[2]) ? "alive" : "delete";
    }
    if (parts.length === 3 && parts[0] === ".work" && parts[1] === ".trash" && parts[2] !== ".." && parts[2] !== ".") return "delete";
    return "unknown";
  }

  /** Retries unfinished renames (of one story, or all) and deletes. Returns warnings for what is still stuck. */
  async retryPending(storyId?: number): Promise<string[]> {
    const warnings: string[] = [];
    for (const d of this.db.all("SELECT * FROM pending_deletes")) {
      // Never delete what is alive or what this class did not write: drop the row (nothing is lost, the leftover is harmless).
      if (this.pendingState(d.path) !== "delete") {
        this.db.run("DELETE FROM pending_deletes WHERE id = ?", d.id);
        continue;
      }
      try {
        await this.doRm(join(this.root, d.path));
        this.db.run("DELETE FROM pending_deletes WHERE id = ?", d.id);
      } catch (e) {
        warnings.push(`Chưa xoá được ${d.path}: ${(e as Error).message}`);
      }
    }
    const stories = storyId === undefined ? this.db.all("SELECT * FROM stories") : [this.storyById(storyId)];
    for (const s of stories) warnings.push(...(await this.renamePendingOf(s)));
    return warnings;
  }

  private async renamePendingOf(story: Row): Promise<string[]> {
    const warnings: string[] = [];
    const out = this.outDir(story.slug);
    // `.tmp-<id>.*` names in out/: one directory read, so a story without leftovers costs no per-chapter lookups.
    const leftovers = new Set(await readdir(out).then((names) => names.filter((n) => n.startsWith(".tmp-")), () => [] as string[]));
    const withAudio = this.db.all("SELECT * FROM chapters WHERE story_id = ? AND audio_file IS NOT NULL", story.id);
    const rows = withAudio.filter((r) => r.rename_pending);
    if (rows.length === 0 && leftovers.size === 0) return warnings;
    // Step 0: a process that died between step 1 and step 2 left `.tmp-<id>.*` where `audio_file` still points: put them back.
    // Every chapter with audio is checked, not only the pending ones: the chapter may have got its old name back since.
    // Both names present is not ours to settle (a file got in the way): keep both and say so.
    const conflicted = new Set<unknown>();
    for (const r of withAudio) {
      for (const ext of ["mp3", "srt"]) {
        if (!leftovers.has(`.tmp-${r.id}.${ext}`)) continue;
        const held = join(out, `.tmp-${r.id}.${ext}`);
        const home = join(out, `${r.audio_file}.${ext}`);
        if (existsSync(home)) {
          warnings.push(`Còn file tạm ${basename(held)} bên cạnh "${r.audio_file}.${ext}": n2a giữ cả hai, hãy xoá bản không cần.`);
          conflicted.add(r.id);
          continue;
        }
        try {
          await this.doRename(held, home);
        } catch (e) {
          warnings.push(`Chưa khôi phục được "${r.audio_file}.${ext}" từ file tạm: ${(e as Error).message}`);
        }
      }
    }
    const moved: Row[] = [];
    // Step 1: every file to a temporary name, so no target name collides with a source name.
    for (const r of rows) {
      if (conflicted.has(r.id)) continue; // renaming over the kept temp file would destroy it
      const tmp = join(out, `.tmp-${r.id}`);
      try {
        await this.doRename(join(out, `${r.audio_file}.mp3`), `${tmp}.mp3`);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") warnings.push(`Chưa đổi tên được "${r.audio_file}": ${(e as Error).message}`);
        else await this.finishHalfDoneRename(r, out, withAudio, warnings);
        continue;
      }
      try {
        await this.doRename(join(out, `${r.audio_file}.srt`), `${tmp}.srt`);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") {
          await this.doRename(`${tmp}.mp3`, join(out, `${r.audio_file}.mp3`)).catch(() => {});
          warnings.push(`Chưa đổi tên được "${r.audio_file}": ${(e as Error).message}`);
          continue;
        }
      }
      moved.push(r);
    }
    // Step 2: temporary name → wanted name.
    for (const r of moved) {
      const tmp = join(out, `.tmp-${r.id}`);
      const target = join(out, `${r.wanted_file}`);
      try {
        if (existsSync(`${target}.mp3`) || existsSync(`${target}.srt`)) throw new Error("tên đích đang bị chiếm");
        await this.doRename(`${tmp}.mp3`, `${target}.mp3`);
        if (existsSync(`${tmp}.srt`)) await this.doRename(`${tmp}.srt`, `${target}.srt`);
        this.db.run("UPDATE chapters SET audio_file = ?, rename_pending = 0 WHERE id = ?", r.wanted_file, r.id);
      } catch (e) {
        warnings.push(`Chưa đổi tên được "${r.audio_file}" thành "${r.wanted_file}": ${(e as Error).message}`);
        await this.doRename(`${tmp}.mp3`, join(out, `${r.audio_file}.mp3`)).catch(() => {});
        if (existsSync(`${tmp}.srt`)) await this.doRename(`${tmp}.srt`, join(out, `${r.audio_file}.srt`)).catch(() => {});
      }
    }
    return warnings;
  }

  /**
   * A process that died in step 2 after `.tmp-<id>.mp3` became `<wanted_file>.mp3` but before the `.srt` followed leaves the
   * .mp3 under the new name while `audio_file` still names the old one (step 0 has put the `.srt` back there). Finish the
   * rename. A `<wanted_file>.mp3` that is another chapter's current file is not ours: leave the chapter pending.
   */
  private async finishHalfDoneRename(r: Row, out: string, withAudio: Row[], warnings: string[]): Promise<void> {
    const target = join(out, `${r.wanted_file}`);
    if (!existsSync(`${target}.mp3`)) return;
    if (withAudio.some((o) => o.id !== r.id && o.audio_file === r.wanted_file)) return;
    const oldSrt = join(out, `${r.audio_file}.srt`);
    try {
      if (existsSync(oldSrt)) {
        if (existsSync(`${target}.srt`)) throw new Error("tên đích đang bị chiếm");
        await this.doRename(oldSrt, `${target}.srt`);
      }
      this.db.run("UPDATE chapters SET audio_file = ?, rename_pending = 0 WHERE id = ?", r.wanted_file, r.id);
    } catch (e) {
      warnings.push(`Chưa đổi tên được "${r.audio_file}" thành "${r.wanted_file}": ${(e as Error).message}`);
    }
  }

  async removeOutFiles(slug: string, name: string, warnings: string[]): Promise<void> {
    for (const ext of ["mp3", "srt"]) {
      const rel = join(slug, "out", `${name}.${ext}`);
      try {
        await this.doRm(join(this.root, rel));
      } catch (e) {
        this.db.run("INSERT OR IGNORE INTO pending_deletes (path) VALUES (?)", rel);
        warnings.push(`Chưa xoá được ${rel}: ${(e as Error).message}`);
      }
    }
  }

  // ---- cache ----
  /**
   * A chapter starts rendering: record what the cache will hold (text and voice) and when it was last used.
   * `work_complete` survives only when the snapshot is unchanged (the old chunks still fit).
   */
  noteWorkStart(chapterId: number, snap: { textHash: string; provider: string; voice: string; rate: number; cacheKey: string }): void {
    this.db.tx(() => {
      const old = this.db.get("SELECT work_text_hash, work_provider, work_voice, work_rate, work_cache_key FROM chapters WHERE id = ?", chapterId);
      if (!old) return;
      // work_complete is trusted only while chunk audio is really on disk (the folder may have been deleted by hand or
      // emptied by a render with keep hours 0, and the caller has just created it empty).
      const same =
        old.work_text_hash === snap.textHash && old.work_provider === snap.provider && old.work_voice === snap.voice && old.work_rate === snap.rate && (old.work_cache_key === null || old.work_cache_key === snap.cacheKey) && this.hasCachedAudio(chapterId);
      this.db.run(
        "UPDATE chapters SET work_text_hash = ?, work_provider = ?, work_voice = ?, work_rate = ?, work_cache_key = ?, work_complete = ?, work_used_at = ? WHERE id = ?",
        snap.textHash, snap.provider, snap.voice, snap.rate, snap.cacheKey, same ? (this.db.get("SELECT work_complete FROM chapters WHERE id = ?", chapterId)!.work_complete as number) : 0, this.now(), chapterId,
      );
    });
  }

  /** True when `.work/<id>` has a hash folder holding at least one audio file (not just `.json` or `.part`). */
  private hasCachedAudio(chapterId: number): boolean {
    try {
      const base = this.workDir(chapterId);
      return readdirSync(base, { withFileTypes: true }).some(
        (d) => d.isDirectory() && readdirSync(join(base, d.name)).some((f) => !f.endsWith(".json") && !f.endsWith(".part")),
      );
    } catch {
      return false;
    }
  }

  /** Every chunk of the chapter now has audio. */
  noteVoiceReady(chapterId: number): void {
    this.db.run("UPDATE chapters SET work_complete = 1 WHERE id = ?", chapterId);
  }

  /** The cache folders that can be chapters: real directories whose name does not start with a dot (so never `.trash`). */
  private async workEntries(): Promise<string[]> {
    try {
      return (await readdir(join(this.root, ".work"), { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name);
    } catch {
      return []; // no cache yet
    }
  }

  /** What `cleanCache` would free, without deleting. `active` = chapters kept because they are in an unfinished job. */
  async cacheInfo() {
    const keep = this.cacheInUse();
    let freedBytes = 0;
    let removable = 0;
    let active = 0;
    for (const name of await this.workEntries()) {
      if (keep.has(name)) {
        active++;
        continue;
      }
      removable++;
      freedBytes += await dirSize(join(this.root, ".work", name));
    }
    return { removable, freedBytes, active };
  }

  /**
   * After a successful render: drops the older hash folders of `.work/<chapterId>` (left by earlier texts), keeping `keepDir`.
   * Only folders named like a hash are touched; a removal that fails is a leftover that expires with the chapter's cache.
   */
  async pruneStaleHashDirs(chapterId: number, keepDir: string): Promise<number> {
    let entries;
    try {
      entries = await readdir(this.workDir(chapterId), { withFileTypes: true });
    } catch {
      return 0;
    }
    const keepName = basename(keepDir);
    let removed = 0;
    for (const e of entries) {
      if (!e.isDirectory() || !/^[0-9a-f]{16}$/.test(e.name) || e.name === keepName) continue;
      try {
        await this.doRm(join(this.workDir(chapterId), e.name));
        removed++;
      } catch {
        // best effort
      }
    }
    return removed;
  }

  private cacheInUse(): Set<string> {
    const names = new Set(
      this.db
        .all("SELECT DISTINCT ji.chapter_id AS id FROM job_items ji JOIN jobs j ON j.id = ji.job_id WHERE j.status IN ('cho','dang-chay','tam-dung') AND ji.chapter_id IS NOT NULL")
        .map((r) => String(r.id)),
    );
    // `.work/video-<id>` belongs to a video job only while it runs; any other one is a leftover of a dead process.
    for (const r of this.db.all("SELECT id FROM jobs WHERE kind = 'video' AND status = 'dang-chay'")) names.add(`video-${r.id}`);
    return names;
  }

  /** Empties `.work/.trash` (what an earlier clean could not finish deleting). Failures stay for the next time. */
  private async purgeTrash(): Promise<void> {
    const trash = join(this.root, ".work", ".trash");
    let names: string[];
    try {
      names = await readdir(trash);
    } catch {
      return;
    }
    for (const n of names) await this.doRm(join(trash, n)).catch(() => {});
  }

  /**
   * Removes one chapter's cache folder (spec 5.4-5.5): re-checks the conditions now, renames it into `.work/.trash/`
   * in one step, then deletes it. A rename that fails (Windows locking a file) leaves the folder alone: "skipped".
   * `expired` mode also needs the last use to be older than the keep hours; `all` does not.
   * "gone" = someone else removed it first (not counted).
   * Two sweeps (of this process or another) never work on the same folder at once: each first claims the name by
   * creating `.work/.claims/<name>`, which only one can do. Without it, on Windows a rename goes through an open
   * handle, so a second rename started before the first one finished moves the folder again instead of failing
   * with ENOENT, and both sweeps would count it.
   */
  private async removeWorkEntry(name: string, mode: "all" | "expired"): Promise<{ outcome: "removed" | "skipped" | "active" | "kept" | "gone"; bytes: number }> {
    const claim = await this.claimWorkEntry(name);
    if (!claim) return { outcome: "gone", bytes: 0 };
    try {
      return await this.removeWorkEntryNow(name, mode);
    } finally {
      await rm(claim, { force: true, recursive: true }).catch(() => {});
    }
  }

  /**
   * Claims a cache folder for removal: the claim folder's path, or null when another sweep holds it.
   * A claim older than 10 minutes was left by a process that died: it is taken over.
   */
  private async claimWorkEntry(name: string): Promise<string | null> {
    const claims = join(this.root, ".work", ".claims");
    const claim = join(claims, name);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await mkdir(claims, { recursive: true });
        await mkdir(claim);
        return claim;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST" || attempt > 0) return null;
        try {
          // File times are wall-clock time, not `this.now()`.
          if (Date.now() - (await stat(claim)).mtimeMs < 10 * 60_000) return null;
          await rm(claim, { force: true, recursive: true });
        } catch {
          return null;
        }
      }
    }
    return null;
  }

  private async removeWorkEntryNow(name: string, mode: "all" | "expired"): Promise<{ outcome: "removed" | "skipped" | "active" | "kept" | "gone"; bytes: number }> {
    const dir = join(this.root, ".work", name);
    if (this.cacheInUse().has(name)) return { outcome: "active", bytes: 0 };
    if (mode === "expired") {
      const ch = /^\d+$/.test(name) ? this.db.get("SELECT work_used_at FROM chapters WHERE id = ?", Number(name)) : undefined;
      const keepHours = this.settingsRow().work_keep_hours as number;
      if (ch && keepHours > 0) {
        let used = ch.work_used_at as number | null;
        if (used === null) {
          try {
            used = (await stat(dir)).mtimeMs;
          } catch {
            return { outcome: "gone", bytes: 0 };
          }
        }
        // A clock that went backwards leaves `used` in the future: not expired.
        if (!(this.now() - used > keepHours * 3_600_000)) return { outcome: "kept", bytes: 0 };
      }
      // No such chapter (deleted, or not a chapter folder), or keeping is off: expired at once.
    }
    const rel = join(".work", ".trash", `${name}-${Date.now().toString(36)}${randomUUID().slice(0, 6)}`);
    const dest = join(this.root, rel);
    try {
      await this.doMkdir(join(this.root, ".work", ".trash"));
      // Re-check right before the rename: the awaits above leave a window in which a job may have been added.
      if (this.cacheInUse().has(name)) return { outcome: "active", bytes: 0 };
      await this.doRename(dir, dest);
    } catch (e) {
      return { outcome: (e as NodeJS.ErrnoException).code === "ENOENT" ? "gone" : "skipped", bytes: 0 };
    }
    const bytes = await dirSize(dest);
    try {
      await this.doRm(dest);
    } catch {
      this.db.run("INSERT OR IGNORE INTO pending_deletes (path) VALUES (?)", rel);
    }
    if (/^\d+$/.test(name)) this.db.run("UPDATE chapters SET work_complete = 0, work_used_at = NULL WHERE id = ?", Number(name));
    return { outcome: "removed", bytes };
  }

  private async removeWorkEntries(mode: "all" | "expired", signal?: AbortSignal) {
    await this.purgeTrash();
    const r = { removed: 0, freedBytes: 0, skipped: 0, active: 0 };
    for (const name of await this.workEntries()) {
      if (signal?.aborted) break;
      const { outcome, bytes } = await this.removeWorkEntry(name, mode);
      if (outcome === "removed") {
        r.removed++;
        r.freedBytes += bytes;
      } else if (outcome === "skipped") r.skipped++;
      else if (outcome === "active") r.active++;
    }
    return r;
  }

  /** Removes the cache of chapters whose last use is older than the keep hours (never one in an unfinished job). */
  async sweepWork(o: { signal?: AbortSignal } = {}): Promise<{ removed: number; freedBytes: number; skipped: number }> {
    const { removed, freedBytes, skipped } = await this.removeWorkEntries("expired", o.signal);
    sweepAssetParts(this); // leftovers of an interrupted asset prep (a prep running now writes `.part.*` too; see runAssetPrep)
    return { removed, freedBytes, skipped };
  }

  /** The "clean all" button: every cache folder except the ones in an unfinished job. */
  async cleanCache() {
    return this.removeWorkEntries("all");
  }

  // ---- jobs ----
  jobSummary(j: Row) {
    const items = this.db.all("SELECT status, COUNT(*) AS n FROM job_items WHERE job_id = ? GROUP BY status", j.id);
    const counts: Record<string, number> = {};
    for (const i of items) counts[i.status] = i.n;
    return {
      id: j.id as number,
      kind: j.kind as string,
      status: j.status as string,
      createdAt: j.created_at as number,
      finishedAt: (j.finished_at as number | null) ?? null,
      items: counts,
      video: j.kind === "video" ? this.videoJobInfo(j.id as number) : null,
    };
  }

  /** The video_jobs row of a video job (null for any other job). */
  private videoJobInfo(jobId: number) {
    const v = this.db.get("SELECT * FROM video_jobs WHERE job_id = ?", jobId);
    if (!v) return null;
    // The mix as names (an asset removed since shows as null) and the published file, for the job detail.
    let raw: Partial<VideoMix> = {};
    try {
      raw = JSON.parse(v.mix as string) as Partial<VideoMix>;
    } catch {
      raw = {};
    }
    const named = (ids: unknown) =>
      (Array.isArray(ids) ? ids : []).filter((i): i is number => typeof i === "number").map((id) => ({ id, name: (this.db.get("SELECT name FROM assets WHERE id = ?", id)?.name as string | undefined) ?? null }));
    const video = v.video_id === null ? undefined : this.db.get("SELECT file FROM videos WHERE id = ?", v.video_id);
    return {
      mix: { videos: named(raw.videos), sounds: named(raw.sounds), voice: raw.voice ?? null, sound: raw.sound ?? null, original: raw.original ?? null },
      file: (video?.file as string | undefined) ?? null,
      fromPos: v.from_pos as number,
      toPos: v.to_pos as number,
      chapters: (JSON.parse(v.chapter_ids as string) as number[]).length,
      progressMs: v.progress_ms as number,
      totalMs: v.total_ms as number,
      error: (v.error as string | null) ?? null,
      videoId: (v.video_id as number | null) ?? null,
    };
  }

  listJobs() {
    return this.db.all("SELECT * FROM jobs ORDER BY id DESC").map((j) => this.jobSummary(j));
  }

  getJob(id: number) {
    const j = this.db.get("SELECT * FROM jobs WHERE id = ?", id);
    if (!j) throw new NotFound(`Không có job #${id}.`);
    const items = this.db
      .all(
        `SELECT ji.*, c.position, c.title, s.slug FROM job_items ji
         LEFT JOIN chapters c ON c.id = ji.chapter_id LEFT JOIN stories s ON s.id = c.story_id
         WHERE ji.job_id = ? ORDER BY s.sort_order, c.position, ji.id`,
        id,
      )
      .map((i) => ({
        chapterId: (i.chapter_id as number | null) ?? null,
        story: (i.slug as string | null) ?? null,
        position: (i.position as number | null) ?? null,
        title: (i.title as string | null) ?? null,
        status: i.status as string,
        progress: i.status === "dang-lam" ? { done: i.progress_done as number, total: i.progress_total as number } : null,
        error: (i.error as string | null) ?? null,
        note: (i.note as string | null) ?? null,
      }));
    return { ...this.jobSummary(j), items };
  }

  /** Story names and the scope line of the given jobs. */
  private jobLabels<J extends { id: number; kind: string }>(jobs: J[]) {
    const ids = jobs.map((j) => j.id);
    const inIds = `job_id IN (${ids.map(() => "?").join(",")})`;
    const from = "FROM job_items ji LEFT JOIN chapters c ON c.id = ji.chapter_id LEFT JOIN stories s ON s.id = c.story_id";
    const spans = new Map<number, Row>(
      ids.length === 0 ? [] : this.db.all(`SELECT ji.job_id AS job, COUNT(*) AS n, MIN(c.position) AS lo, MAX(c.position) AS hi ${from} WHERE ji.${inIds} GROUP BY ji.job_id`, ...ids).map((r) => [r.job as number, r]),
    );
    const stories = new Map<number, { slug: string; name: string }[]>();
    for (const r of ids.length === 0 ? [] : this.db.all(`SELECT ji.job_id AS job, s.slug, s.name ${from} WHERE ji.${inIds} AND s.id IS NOT NULL GROUP BY ji.job_id, s.id ORDER BY s.sort_order`, ...ids)) {
      const list = stories.get(r.job as number) ?? [];
      list.push({ slug: r.slug as string, name: r.name as string });
      stories.set(r.job as number, list);
    }
    for (const r of ids.length === 0 ? [] : this.db.all(`SELECT v.job_id AS job, s.slug, s.name FROM video_jobs v JOIN stories s ON s.id = v.story_id WHERE v.${inIds}`, ...ids)) {
      stories.set(r.job as number, [{ slug: r.slug as string, name: r.name as string }]);
    }
    return jobs.map((j) => {
      const span = spans.get(j.id);
      const of = stories.get(j.id) ?? [];
      if (j.kind === "video") {
        const v = this.videoJobInfo(j.id);
        return { ...j, stories: of, scope: jobScope({ kind: "video", count: v?.chapters ?? 0, minPos: v?.fromPos ?? null, maxPos: v?.toPos ?? null, stories: of.length }) };
      }
      const scope = jobScope({ kind: j.kind, count: (span?.n as number) ?? 0, minPos: (span?.lo as number | null) ?? null, maxPos: (span?.hi as number | null) ?? null, stories: of.length });
      return { ...j, stories: of, scope };
    });
  }

  /** The job screen's list: `limit` jobs of a filter from `offset`, and totals over all jobs. */
  jobPage(q: { filter: JobFilter; limit?: number; offset: number }) {
    const limit = q.limit ?? JOBS_PER_PAGE;
    const all = this.db.all("SELECT * FROM jobs ORDER BY id DESC");
    const filterCounts = { active: 0, done: 0, failed: 0, all: all.length };
    for (const j of all) {
      const g = jobGroup(j.status as string);
      if (g) filterCounts[g]++;
    }
    const matching = q.filter === "all" ? all : all.filter((j) => jobGroup(j.status as string) === q.filter);
    const active = { done: 0, running: 0, waiting: 0, failed: 0 };
    const key: Record<string, keyof typeof active> = { xong: "done", "dang-lam": "running", cho: "waiting", loi: "failed" };
    for (const r of this.db.all(
      "SELECT ji.status, COUNT(*) AS n FROM job_items ji JOIN jobs j ON j.id = ji.job_id WHERE j.status IN ('cho','dang-chay','tam-dung') GROUP BY ji.status",
    )) {
      const k = key[r.status as string];
      if (k) active[k] += r.n as number;
    }
    const running = all.find((j) => j.status === "dang-chay");
    return {
      jobs: this.jobLabels(matching.slice(q.offset, q.offset + limit).map((j) => this.jobSummary(j))),
      filterCounts,
      active,
      runningJob: running ? this.jobLabels([this.jobSummary(running)])[0]! : null,
      hasMore: matching.length > q.offset + limit,
    };
  }

  /** One job with one page of its chapters of a filter. */
  jobItems(id: number, q: { filter: JobItemFilter; page: number; size: number }) {
    const size = checkPageSize(q.size);
    const { items, ...job } = this.getJob(id);
    const byStatus: Record<string, number> = {};
    for (const i of items) byStatus[i.status] = (byStatus[i.status] ?? 0) + 1;
    const matches = { all: () => true, failed: (i: (typeof items)[number]) => i.status === "loi", open: (i: (typeof items)[number]) => i.status !== "xong" };
    const p = paginate(items.filter(matches[q.filter]), q.page, size);
    return {
      ...this.jobLabels([job])[0]!,
      counts: { all: items.length, failed: items.filter(matches.failed).length, open: items.filter(matches.open).length },
      byStatus,
      page: p.page,
      pages: p.pages,
      size,
      total: p.total,
      items: p.items,
    };
  }

  /** chapter id → id of the unfinished job that holds it (a job's own chapters are not blocked by that job). */
  private blockedBy(ids: number[], exceptJob?: number): Map<number, number> {
    const m = new Map<number, number>();
    if (ids.length === 0) return m;
    const rows = this.db.all(
      `SELECT ji.chapter_id AS c, j.id AS j FROM job_items ji JOIN jobs j ON j.id = ji.job_id
       WHERE j.status IN ('cho','dang-chay','tam-dung') AND ji.status != 'bo-qua' AND ji.chapter_id IN (${ids.map(() => "?").join(",")})`,
      ...ids,
    );
    for (const r of rows) if (r.j !== exceptJob) m.set(r.c, r.j);
    return m;
  }

  /** Creates a job from the chapters not already in an unfinished job. No chapter left = InputError. */
  private createJobFrom(ids: number[], kind: "manual" | "auto" = "manual") {
    return this.db.tx(() => {
      const blocked = this.blockedBy(ids);
      const skipped = ids.filter((i) => blocked.has(i)).map((i) => ({ chapterId: i, jobId: blocked.get(i)!, reason: `chương ${i} đã có trong job #${blocked.get(i)}` }));
      const ok = ids.filter((i) => !blocked.has(i));
      if (ok.length === 0) {
        throw new InputError(ids.length === 0 ? "Không có chương nào để tạo job." : `Mọi chương đã nằm trong job khác: ${skipped.map((s) => s.reason).join("; ")}`);
      }
      const jobId = this.newJob(kind);
      for (const c of ok) this.db.run("INSERT INTO job_items (job_id, chapter_id, status) VALUES (?, ?, 'cho')", jobId, c);
      return { jobId, chapters: ok, skipped };
    });
  }

  /**
   * `range` (needs `story`): chapters at positions from..to that do not have up-to-date audio (`co-audio` ones are left out and
   * counted in `alreadyDone`, at creation time only). `alreadyDone` is 0 in every other mode.
   */
  createJob(p: { story?: string; chapters?: number[]; missing?: boolean; range?: { from: number; to: number } }): {
    jobId: number;
    chapters: number[];
    skipped: { chapterId: number; jobId: number; reason: string }[];
    alreadyDone: number;
    noText: number;
  } {
    // Chapters without text (`fetch_state` not NULL) never go into a job; they are counted in `noText`.
    const noTextError = (what: string) => new InputError(`${what} chưa có nội dung.`);
    if (p.range) {
      if (p.story === undefined) throw new InputError("Cần chọn truyện để tạo job theo khoảng chương.");
      const s = this.storyRow(p.story);
      const { from, to } = p.range;
      const n = this.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ?", s.id)!.n as number;
      if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || from > to || to > n) {
        throw new InputError(`Khoảng chương không hợp lệ: ${from}–${to} (truyện có ${n} chương).`);
      }
      const defaults = this.settingsRow();
      const active = this.cacheInUse();
      const keys = new Map<string, string | null>();
      const rows = this.db.all("SELECT * FROM chapters WHERE story_id = ? AND position BETWEEN ? AND ? ORDER BY position", s.id, from, to);
      const withText = rows.filter((c) => c.fetch_state === null);
      const noText = rows.length - withText.length;
      const ids = withText.filter((c) => this.chapterStatus(c, s, defaults, active, keys).state !== "co-audio").map((c) => c.id as number);
      if (ids.length === 0) throw withText.length === 0 ? noTextError(`Các chương ${from}–${to}`) : new InputError(`Các chương ${from}–${to} đều đã có audio.`);
      return { ...this.createJobFrom(ids), alreadyDone: withText.length - ids.length, noText };
    }
    let ids: number[];
    let noText = 0;
    if (p.missing) {
      const sql = "SELECT c.id, c.fetch_state AS f FROM chapters c JOIN stories s ON s.id = c.story_id WHERE (c.audio_file IS NULL";
      let rows: Row[];
      if (p.story !== undefined) {
        const s = this.storyRow(p.story);
        rows = this.db.all(`${sql}) AND s.id = ? ORDER BY c.position`, s.id);
      } else rows = this.db.all(`${sql}) ORDER BY s.sort_order, c.position`);
      noText = rows.filter((r) => r.f !== null).length;
      ids = rows.filter((r) => r.f === null).map((r) => r.id as number);
      // Chapters whose file vanished also have no audio to play.
      const defaults = this.settingsRow();
      const active = this.cacheInUse();
      const keys = new Map<string, string | null>();
      for (const s of p.story !== undefined ? [this.storyRow(p.story)] : this.db.all("SELECT * FROM stories ORDER BY sort_order")) {
        for (const c of this.db.all("SELECT * FROM chapters WHERE story_id = ? AND audio_file IS NOT NULL AND fetch_state IS NULL ORDER BY position", s.id)) {
          if (this.chapterStatus(c, s, defaults, active, keys).state === "mat-file") ids.push(c.id);
        }
      }
    } else {
      if (p.story === undefined) throw new InputError("Cần --story <slug> hoặc --missing.");
      const s = this.storyRow(p.story);
      const all = this.db.all("SELECT id, fetch_state AS f FROM chapters WHERE story_id = ? ORDER BY position", s.id);
      let wanted: Row[] = all;
      if (p.chapters) {
        const byId = new Map(all.map((r) => [r.id as number, r]));
        for (const c of p.chapters) if (!byId.has(c)) throw new InputError(`Chương #${c} không thuộc truyện '${p.story}'.`);
        wanted = [...new Set(p.chapters)].map((c) => byId.get(c)!);
      }
      noText = wanted.filter((r) => r.f !== null).length;
      ids = wanted.filter((r) => r.f === null).map((r) => r.id as number);
    }
    if (ids.length === 0 && noText > 0) throw noTextError(`Các chương đã chọn (${noText})`);
    return { ...this.createJobFrom(ids), alreadyDone: 0, noText };
  }

  /** Puts failed chapters (or one chapter) back to `cho`; a finished job goes to the end of the queue. */
  retryJob(id: number, chapterId?: number) {
    return this.db.tx(() => {
      const j = this.db.get("SELECT * FROM jobs WHERE id = ?", id);
      if (!j) throw new NotFound(`Không có job #${id}.`);
      if (UNFINISHED.includes(j.status) && j.status !== "tam-dung") throw new InputError(`Job #${id} chưa kết thúc (${j.status}).`);
      if (j.kind === "video") {
        if (j.status !== "xong-co-loi" && j.status !== "da-huy") throw new InputError(`Job #${id} không có gì để chạy lại.`);
        const order = this.db.get("SELECT COALESCE(MAX(queue_order), 0) + 1 AS n FROM jobs")!.n as number;
        this.db.run("UPDATE video_jobs SET error = NULL, progress_ms = 0 WHERE job_id = ?", id);
        this.db.run("UPDATE jobs SET status = 'cho', closed = 1, finished_at = NULL, queue_order = ? WHERE id = ?", order, id);
        return { jobId: id, retried: 1, skipped: [] as { chapterId: number; jobId: number }[] };
      }
      let items = this.db.all("SELECT * FROM job_items WHERE job_id = ?", id);
      if (chapterId !== undefined) {
        items = items.filter((i) => i.chapter_id === chapterId);
        if (items.length === 0) throw new NotFound(`Chương #${chapterId} không có trong job #${id}.`);
        if (items[0]!.chapter_id === null) throw new InputError("Chương đã bị xoá.");
      } else items = items.filter((i) => i.status === "loi" || (j.status === "da-huy" && i.status === "cho"));
      const blocked = this.blockedBy(items.map((i) => i.chapter_id).filter((c) => c !== null), id);
      let revived = 0;
      const skipped: { chapterId: number; jobId: number }[] = [];
      for (const i of items) {
        if (i.chapter_id === null) continue;
        const other = blocked.get(i.chapter_id);
        if (other !== undefined) {
          this.db.run("UPDATE job_items SET status = 'bo-qua', note = ? WHERE id = ?", `đang nằm trong job #${other}`, i.id);
          skipped.push({ chapterId: i.chapter_id, jobId: other });
        } else {
          this.db.run("UPDATE job_items SET status = 'cho', error = NULL, note = NULL WHERE id = ?", i.id);
          revived++;
        }
      }
      if (revived === 0) throw new InputError(`Job #${id} không có chương nào để chạy lại.`);
      const order = this.db.get("SELECT COALESCE(MAX(queue_order), 0) + 1 AS n FROM jobs")!.n as number;
      this.db.run("UPDATE jobs SET status = 'cho', closed = 1, finished_at = NULL, queue_order = ? WHERE id = ?", order, id);
      return { jobId: id, retried: revived, skipped };
    });
  }

  retryFailed(id: number) {
    const job = this.getJob(id);
    const ids = job.items.filter((i) => i.status === "loi" && i.chapterId !== null).map((i) => i.chapterId!);
    if (ids.length === 0) throw new InputError(`Job #${id} không có chương lỗi.`);
    return this.createJobFrom(ids);
  }

  cancelJob(id: number) {
    return this.db.tx(() => {
      const j = this.db.get("SELECT * FROM jobs WHERE id = ?", id);
      if (!j) throw new NotFound(`Không có job #${id}.`);
      if (!UNFINISHED.includes(j.status)) throw new InputError(`Job #${id} đã kết thúc (${j.status}).`);
      this.db.run("UPDATE job_items SET status = 'cho' WHERE job_id = ? AND status = 'dang-lam'", id);
      this.db.run("UPDATE jobs SET status = 'da-huy', finished_at = ? WHERE id = ?", this.now(), id);
      return { jobId: id, status: "da-huy" };
    });
  }

  topJob(id: number) {
    return this.db.tx(() => {
      const j = this.db.get("SELECT * FROM jobs WHERE id = ?", id);
      if (!j) throw new NotFound(`Không có job #${id}.`);
      if (j.status !== "cho") throw new InputError(`Chỉ đưa lên đầu được job đang chờ (job #${id}: ${j.status}).`);
      const min = this.db.get("SELECT COALESCE(MIN(queue_order), 0) - 1 AS n FROM jobs")!.n as number;
      this.db.run("UPDATE jobs SET queue_order = ? WHERE id = ?", min, id);
      return { jobId: id };
    });
  }

  deleteJob(id: number) {
    return this.db.tx(() => {
      const j = this.db.get("SELECT * FROM jobs WHERE id = ?", id);
      if (!j) throw new NotFound(`Không có job #${id}.`);
      if (UNFINISHED.includes(j.status)) throw new InputError(`Job #${id} chưa kết thúc (${j.status}); hãy huỷ trước.`);
      this.db.run("DELETE FROM jobs WHERE id = ?", id);
      return { jobId: id };
    });
  }

  /** Keeps the newest HISTORY_LIMIT finished jobs. */
  pruneHistory(): void {
    this.db.run(
      `DELETE FROM jobs WHERE status IN ('xong','xong-co-loi','da-huy') AND id NOT IN
       (SELECT id FROM jobs WHERE status IN ('xong','xong-co-loi','da-huy') ORDER BY finished_at DESC, id DESC LIMIT ?)`,
      HISTORY_LIMIT,
    );
  }

  // ---- queue pause ----
  pauseQueue(reason = "tay") {
    this.db.run("UPDATE settings SET queue_paused = 1, pause_reason = ? WHERE id = 1", reason);
    return { paused: true, reason };
  }

  resumeQueue() {
    this.db.run("UPDATE settings SET queue_paused = 0, pause_reason = NULL WHERE id = 1");
    return { paused: false, reason: null };
  }
}

async function dirSize(dir: string): Promise<number> {
  let total = 0;
  try {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      total += e.isDirectory() ? await dirSize(p) : (await stat(p)).size;
    }
  } catch {
    // vanished
  }
  return total;
}

/** Library folder → opened Library. The folder must already hold library.db. */
export function openLibrary(root: string, opts: LibraryOptions = {}): Library {
  const dbPath = join(root, "library.db");
  if (!existsSync(dbPath)) throw new InputError(`Thư mục không phải thư viện n2a (thiếu library.db): ${root}`);
  const lib = new Library(root, openDb(dbPath, false), opts);
  if (opts.resetAssets) resetInterruptedAssets(lib);
  return lib;
}

/** Registers a folder as a library: creates library.db when missing, otherwise just opens the existing one. */
export async function initLibrary(root: string, opts: LibraryOptions = {}): Promise<{ library: Library; created: boolean }> {
  await mkdir(root, { recursive: true });
  const dbPath = join(root, "library.db");
  const created = !existsSync(dbPath);
  return { library: new Library(root, openDb(dbPath, true), opts), created };
}

/** Opens (or creates) the library at `root` and makes it the current one. */
export async function registerLibrary(
  root: string,
  opts: LibraryOptions = {},
  env: Record<string, string | undefined> = process.env,
): Promise<{ path: string; created: boolean }> {
  const { library, created } = await initLibrary(root, opts);
  library.close();
  await writeConfiguredLibrary(root, env);
  return { path: root, created };
}

/** One chapter as the story screen gets it. */
export type StoryChapter = Awaited<ReturnType<Library["storyView"]>>["chapterList"][number];
