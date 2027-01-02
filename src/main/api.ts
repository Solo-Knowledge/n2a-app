// The calls the renderer may make. Each one validates its input, calls one operation of core/library
// and returns plain data; errors with a code become Vietnamese messages in Controller.invoke.
import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, open, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join } from "node:path";
import { coverPrompt } from "../core/ai/index";
import { addProposals, BATCH, dismissProposals, findCandidates, proposalsView, resetProposals, reviewCandidates, addAssets, addSharedRule, addTextRule, setGlobalSwitch, setRuleOff, textConfigView, textImpact, applySettingsImport, cleanView, fixIssueHere, removeTextRule, setStorySwitch, SWITCH_IDS, createVideoJob, dropVideo, listAssets, listVideos, videoPreview, previewMix, type VideoMix, removeAsset, renameAsset, retryAsset, type ChapterFilter, exportSettings, InputError, type Library, NotFound, planSettingsImport, ProcessingError, saveFromSource } from "../core/library/index";
import { builtinProviders, isBuiltinProvider, ProviderError, ProviderNotConfigured, synthesisSettings, UnknownProviderError, type Voice } from "../core/providers/base";
import {
  AI_SLOTS,
  type AiSlot,
  CUSTOM_KINDS,
  type CustomKind,
  type CustomProviderConfig,
  type CustomTTSConfig,
  DEFAULT_MAX_CHUNK_CHARS,
  newProviderId,
  pickAiProvider,
  readCustomProvider,
  readCustomProviders,
  removeCustomProvider,
  saveCustomProvider,
  sameAddress,
  setAiChoice,
  validateCustomProvider,
  withoutKey,
} from "../core/providers/config";
import type { TtsLimitView } from "../shared/ipc";
import type { Pauses } from "../core/media/pauses";
import { maxParallel, type TtsLimitPatch } from "../core/providers/limits";
import { readTtsLimit, saveTtsLimit, ttsLimitIsDefault } from "../core/providers/limits-config";
import { defaultPauses, readPauses, savePauses, SHORT_PAUSES } from "../core/providers/pauses";
import { testProvider as probeProvider } from "../core/providers/index";
import { parseSettingsFile, readSettingsFile, redactExport, writeSettingsFile } from "../core/providers/transfer";
import { PROXY_USES, type ProxyMode, type ProxyUse, readSourceSettings, setSourceEnabled, sourceEnabled } from "../core/sources/config";
import type { LimitField, SourceLimit } from "../core/sources/limits";
import { takeFromSource } from "../core/library/source-check";
import type { Source, SourceCtx, StoryCard, StoryInfo } from "../core/sources/types";
import type { Candidate } from "../core/text/candidates";
import { configDir, UserConfigError } from "../core/user-config";
import type { Controller } from "./controller";
import { type GeneralSettings, readCloseToTray, saveCloseToTray } from "./general";

/** The sentence every voice sample reads. */
export const PREVIEW_TEXT = "Xin chào, đây là giọng đọc thử của n2a.";

const LIMIT_ONLY_TTS = "Chỉ provider đọc giọng mới có giới hạn tốc độ.";
const BAD_LIMIT = "Giới hạn không hợp lệ.";
const collator = new Intl.Collator("vi", { numeric: true, sensitivity: "base" });
const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif" };

const SUGGESTIONS_TTL_MS = 60 * 60 * 1000;
const COVER_CACHE_MAX = 200;
const VIEWED_MAX = 50;
const COVER_MAX_BYTES = 2 * 1024 * 1024;
/** Cover addresses a source returned this session are remembered (bounded) so `discoverCover` may fetch them from any https host. */
const COVER_URLS_MAX = 5000;
const COVER_TYPES = /^image\/(png|jpeg|jpg|webp|gif)$/i;

/** The biggest picked image the preview reads (the renderer gets it as a data URL held in memory). */
export const MAX_PREVIEW_BYTES = 25 * 1024 * 1024;

/** The image type a file's first bytes say it is, whatever its name says; null when it is none of JPEG, PNG or GIF. */
export function sniffImage(head: Uint8Array): "image/png" | "image/jpeg" | "image/gif" | null {
  const is = (...b: number[]) => b.every((x, i) => head[i] === x);
  if (is(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (is(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (is(0x47, 0x49, 0x46, 0x38)) return "image/gif";
  return null;
}

/**
 * An image file as a data URL (the renderer's CSP only allows data: images). Only a regular file of at most MAX_PREVIEW_BYTES
 * whose first bytes say JPEG, PNG or GIF is read: a FIFO would hang the main process, a huge file would fill its memory.
 */
export async function readImageDataUrl(file: string): Promise<string> {
  let st;
  try {
    st = await stat(file);
  } catch {
    throw new InputError("Không đọc được ảnh.");
  }
  if (!st.isFile()) throw new InputError("Không đọc được ảnh.");
  if (st.size > MAX_PREVIEW_BYTES) throw new InputError("Ảnh quá lớn (tối đa 25 MB).");
  let data: Buffer;
  try {
    data = await readFile(file);
  } catch {
    throw new InputError("Không đọc được ảnh.");
  }
  const type = sniffImage(data);
  if (!type) {
    const webp = data.length >= 12 && data.subarray(0, 4).toString("latin1") === "RIFF" && data.subarray(8, 12).toString("latin1") === "WEBP";
    throw new InputError(webp ? "WebP chưa được hỗ trợ, hãy đổi sang PNG hoặc JPG." : "File không phải ảnh JPG, PNG hoặc GIF.");
  }
  return `data:${type};base64,${data.toString("base64")}`;
}

const str = (v: unknown, what: string): string => {
  if (typeof v !== "string") throw new InputError(`${what} không hợp lệ.`);
  return v;
};
const int = (v: unknown, what: string): number => {
  if (typeof v !== "number" || !Number.isInteger(v)) throw new InputError(`${what} không hợp lệ.`);
  return v;
};
const optRange = (v: unknown): { from: number; to: number } | undefined => {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "object" || Array.isArray(v)) throw new InputError("Khoảng chương không hợp lệ.");
  const from = int((v as Record<string, unknown>).from, "Chương đầu");
  const to = int((v as Record<string, unknown>).to, "Chương cuối");
  if (from < 1 || to < from) throw new InputError("Khoảng chương không hợp lệ.");
  return { from, to };
};
const ints = (v: unknown, what: string): number[] => {
  if (!Array.isArray(v)) throw new InputError(`${what} không hợp lệ.`);
  return v.map((x) => int(x, what));
};
const oneOf = <T extends string>(v: unknown, values: readonly T[]): T => {
  if (!values.includes(v as T)) throw new InputError("Bộ lọc không hợp lệ.");
  return v as T;
};
const SHARED_SCOPES = ["chung", "nguon", "provider"] as const;
const videoMix = (v: unknown): VideoMix => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new InputError("Bản trộn không hợp lệ.");
  const m = v as Record<string, unknown>;
  return {
    videos: ints(m.videos, "Video nguồn"),
    sounds: ints(m.sounds, "Âm thanh nền"),
    voice: int(m.voice, "Âm lượng"),
    sound: int(m.sound, "Âm lượng"),
    original: int(m.original, "Âm lượng"),
  };
};
const chapterFilter = (v: unknown): ChapterFilter => oneOf(v, ["all", "todo", "ok", "attn", "locked"] as const);
/** The id a provider being tried before it is saved goes by. */
const DRAFT_ID = "c-nhap00";
const IMAGE_MIME = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" } as const;

/** What the Settings screen gets of a custom provider: everything but the key. */
export type ProviderValues = {
  label: string;
  baseUrl: string;
  model: string;
  extra: Record<string, unknown>;
  hasKey: boolean;
  voices: string[];
  /** null for an image provider. */
  maxChunkChars: number | null;
};

const optStr = (v: unknown) => (typeof v === "string" && v !== "" ? v : undefined);
const optRate = (v: unknown) => (typeof v === "number" ? v : undefined);

const PROXY_MODES: readonly ProxyMode[] = ["fixed", "sequential", "perRequest"];
/** The biggest proxy text taken at once (pasted or from a file): 500 lines fit many times over. */
const PROXY_TEXT_MAX = 1024 * 1024;
const proxyText = (v: unknown): string => {
  const t = str(v, "Danh sách proxy");
  if (t.length > PROXY_TEXT_MAX) throw new InputError("Danh sách proxy quá dài.");
  return t;
};

const LIMIT_FIELDS: LimitField[] = ["perSecond", "perMinute", "perHour"];
/** A limit patch from the renderer: only the three fields, each a number or null (no limit); the range is checked when saved. */
function limitPatch(v: unknown): Partial<SourceLimit> {
  if (v === null || typeof v !== "object" || Array.isArray(v)) throw new InputError("Giới hạn không hợp lệ.");
  const out: Partial<SourceLimit> = {};
  for (const [k, x] of Object.entries(v)) {
    if (!LIMIT_FIELDS.includes(k as LimitField) || (x !== null && typeof x !== "number")) throw new InputError("Giới hạn không hợp lệ.");
    out[k as LimitField] = x as number | null;
  }
  return out;
}

/** A provider that is unknown or has no key is the user's to fix (InputError); any other provider error, or a config file n2a will not overwrite, keeps its Vietnamese reason. */
async function providerCall<T>(fn: () => Promise<T> | T): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ProviderNotConfigured || e instanceof UnknownProviderError) throw new InputError(e.message);
    if (e instanceof ProviderError || e instanceof UserConfigError) throw new ProcessingError(e.message);
    throw e;
  }
}

/** Text from the editor goes through a temp file so the library reads it like any other input. */
async function withTempText<T>(text: string, fn: (path: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "n2a-edit-"));
  const file = join(dir, "chuong.txt");
  try {
    await writeFile(file, text, "utf8");
    return await fn(file);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export function makeApi(c: Controller) {
  const lib = () => c.requireLibrary();

  /** Long AI calls and video listen-tests (previewMix), by the id the renderer chose, so `cancelAi(id)` can stop them. */
  const aborts = new Map<string, AbortController>();
  const withAbort = async <T>(requestId: unknown, fn: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const id = str(requestId, "Yêu cầu");
    const ac = new AbortController();
    aborts.get(id)?.abort();
    aborts.set(id, ac);
    try {
      return await fn(ac.signal);
    } finally {
      if (aborts.get(id) === ac) aborts.delete(id);
    }
  };

  // ---- AI rule proposals (spec 2026-12-30-ai-de-xuat-quy-tac) ----
  // The phrases found by prepareProposals wait here, per library object and story, for the calls of proposeNext.
  // Another library (even at the same path, or with the same slug) has nothing prepared.
  const prepared = new WeakMap<Library, Map<string, Candidate[]>>();
  /** The label of the text provider the proposals would use; when null, `providerIssue` says why: none configured, or several and none chosen. */
  const textProviderInUse = (): { provider: string; providerIssue: null } | { provider: null; providerIssue: "none" | "many" } => {
    if (c.env.N2A_PROVIDER === "fake") return { provider: "Giả", providerIssue: null };
    const { id, reason } = pickAiProvider("summaryText", c.env);
    if (id === null) return { provider: null, providerIssue: reason };
    const label = readCustomProvider(id, c.env)?.label;
    return label === undefined ? { provider: null, providerIssue: "none" } : { provider: label, providerIssue: null };
  };
  const proposalItems = (v: unknown): { key: string; value: string }[] => {
    if (!Array.isArray(v)) throw new InputError("Danh sách đề xuất không hợp lệ.");
    return v.map((x) => {
      if (typeof x !== "object" || x === null || Array.isArray(x)) throw new InputError("Đề xuất không hợp lệ.");
      const o = x as Record<string, unknown>;
      return { key: str(o.key, "Đề xuất"), value: str(o.value ?? "", "Chữ thay thế") };
    });
  };
  const strs = (v: unknown, what: string): string[] => {
    if (!Array.isArray(v)) throw new InputError(`${what} không hợp lệ.`);
    return v.map((x) => str(x, what));
  };

  // ---- Discover (phase 6a) ----
  const suggestionsCache = new Map<string, { at: number; value: unknown }>();
  const coverCache = new Map<string, string>(); // LRU: oldest first
  /** Covers being fetched or waiting for their turn: how many views want each one, and how to stop it. */
  const coverJobs = new Map<string, { wanted: number; ctl: AbortController; job: Promise<string> }>();
  const knownCovers = new Map<string, string>(); // cover address -> the source that gave it
  const viewed = new Map<string, StoryInfo>(); // the last stories the detail pane read, oldest first
  const sourceOf = (id: unknown): Source => {
    const sid = str(id, "Nguồn");
    const s = c.sources().find((x) => x.id === sid);
    if (!s) throw new InputError(`Không có nguồn truyện "${sid}".`);
    return s;
  };
  const enabledSource = (id: unknown): Source => {
    const s = sourceOf(id);
    if (!sourceEnabled(s.id, c.env)) throw new InputError(`${s.name} đang tắt (bật lại trong Cài đặt).`);
    return s;
  };
  /** The url must belong to the source: checked before any request is made. */
  const ownedUrl = (s: Source, url: unknown): string => {
    const u = str(url, "Địa chỉ");
    if (u.length > 2048 || !s.owns(u)) throw new InputError(`Địa chỉ không thuộc ${s.name}.`);
    return u;
  };
  const ctxOf = (s: Source): SourceCtx => ({ http: c.http().forSource(s.id), signal: c.ioSignal, priority: "interactive" });
  const rememberCovers = (s: Source, cards: StoryCard[]) => {
    for (const k of cards) {
      if (!k.cover) continue;
      knownCovers.delete(k.cover);
      if (knownCovers.size >= COVER_URLS_MAX) knownCovers.delete(knownCovers.keys().next().value!);
      knownCovers.set(k.cover, s.id);
    }
  };

  /** The file chosen in the last import preview: the token the renderer holds, and a hash of the text it saw. */
  let pendingImport: { token: string; path: string; digest: string } | null = null;
  const sha = (t: string) => createHash("sha256").update(t).digest("hex");

  const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
  const kindOf = (v: unknown): CustomKind => {
    if (typeof v === "string" && (CUSTOM_KINDS as readonly string[]).includes(v)) return v as CustomKind;
    throw new InputError("Loại provider không hợp lệ.");
  };
  const savedProvider = (id: string): CustomProviderConfig => {
    if (isBuiltinProvider(id)) throw new InputError(`${id === "edge" ? "Edge" : id} không cần cấu hình.`);
    const saved = readCustomProvider(id, c.env);
    if (!saved) throw new InputError(`Provider '${id}' không còn tồn tại.`);
    return saved;
  };
  /** Pause levels belong to a TTS provider: edge or a saved custom one of kind tts. */
  const ttsId = (id: string, message = "Chỉ provider đọc giọng mới có khoảng nghỉ."): string => {
    if (id === "edge") return id;
    const saved = readCustomProvider(id, c.env);
    if (saved?.kind !== "tts") throw new InputError(message);
    return id;
  };
  const removable = (id: string): string => {
    if (isBuiltinProvider(id)) throw new InputError(`Không xóa được ${id === "edge" ? "Edge" : id}.`);
    return id;
  };
  /**
   * What the form holds, as a checked config. A blank key box keeps the saved key (the screen never receives it, so
   * blank cannot mean "erase"); `clearKey` erases it; a typed key wins over both.
   */
  const formConfig = (id: string, kind: CustomKind, draft: unknown, saved: CustomProviderConfig | null): CustomProviderConfig => {
    const d = isObj(draft) ? draft : {};
    const s = (k: string) => (typeof d[k] === "string" ? (d[k] as string) : "");
    const typed = s("apiKey").trim();
    // The saved key stays only for the same address: it must not go to one the form now names (as in an import).
    const keptKey = saved && sameAddress(saved.baseUrl, s("baseUrl")) ? saved.apiKey : "";
    const apiKey = typed !== "" ? typed : d.clearKey === true ? "" : keptKey;
    const extra = d.extra === undefined || d.extra === null ? {} : (d.extra as Record<string, unknown>);
    const common = { id, label: s("label"), baseUrl: s("baseUrl"), apiKey, model: s("model"), extra };
    if (kind === "image" || kind === "text") return validateCustomProvider({ ...common, kind });
    const voices = Array.isArray(d.voices) ? d.voices.filter((v): v is string => typeof v === "string") : [];
    const max = d.maxChunkChars === undefined || d.maxChunkChars === null ? DEFAULT_MAX_CHUNK_CHARS : Number(d.maxChunkChars);
    return validateCustomProvider({ ...common, kind, voices, maxChunkChars: max });
  };
  /** The form of provider `id` (null = not saved yet) as a config; the kind of a saved one is its own. */
  const draftOf = (id: unknown, kind: unknown, draft: unknown): CustomProviderConfig => {
    if (id === null || id === undefined) return formConfig(DRAFT_ID, kindOf(kind), draft, null);
    const saved = savedProvider(str(id, "Provider"));
    return formConfig(saved.id, saved.kind, draft, saved);
  };
  const ttsDraft = (cfg: CustomProviderConfig): CustomTTSConfig => {
    if (cfg.kind !== "tts") throw new InputError("Provider này không phải provider đọc.");
    return cfg;
  };
  const AUDIO_MIME = { mp3: "audio/mpeg", wav: "audio/wav" } as const;
  return {
    // ---- which library ----
    appState: () => c.state,
    retryOpen: () => c.retryOpen(),
    chooseLibrary: (path: unknown) => c.chooseLibrary(str(path, "Đường dẫn")),
    pickLibraryFolder: () => c.deps.dialogs.pickFolder(),
    pickTextFiles: () => c.deps.dialogs.pickTextFiles(),
    pickImage: () => c.deps.dialogs.pickImage(),

    // ---- assets (source videos, background sounds) ----
    listAssets: () => listAssets(lib()),
    /** The user picks the files in a dialog (main); they are copied and normalized in the background. [] = cancelled. */
    async addAssets(kind: unknown) {
      if (kind !== "video" && kind !== "sound") throw new InputError("Loại tài nguyên không hợp lệ.");
      const l = lib();
      const paths = await (kind === "video" ? c.deps.dialogs.pickVideoFiles() : c.deps.dialogs.pickSoundFiles());
      if (!paths || paths.length === 0) return [];
      const added = addAssets(l, kind, paths);
      c.scheduleAssetPrep(l);
      return added;
    },
    renameAsset: (id: unknown, name: unknown) => renameAsset(lib(), int(id, "Tài nguyên"), str(name, "Tên")),
    removeAsset: (id: unknown) => removeAsset(lib(), int(id, "Tài nguyên")),
    retryAsset(id: unknown) {
      const l = lib();
      retryAsset(l, int(id, "Tài nguyên"));
      c.scheduleAssetPrep(l);
    },

    // ---- library & stories ----
    async overview() {
      const l = lib();
      const stories = await l.listStories();
      const withThumb = [];
      for (const s of stories) {
        const info = await l.showStory(s.slug);
        let rev = 0;
        try {
          const st = await stat(join(l.storyDir(s.slug), info.thumbnail));
          rev = st.mtimeMs + st.size;
        } catch {
          // missing file: no thumbnail
        }
        // What `fetchLine` needs, so a card can say the story is paused or stopped.
        const fetch = {
          paused: info.paused, tocDone: info.tocDone, tocNext: info.tocNext, tocPages: info.tocPages, fetchError: info.fetchError,
          fetchCounts: info.fetchCounts, sourceStop: info.sourceStop, checkWanted: info.checkWanted, selectedPending: info.selectedPending,
        };
        withThumb.push({ ...s, thumbnailRev: rev, effectiveProvider: info.effectiveProvider, effectiveVoice: info.effectiveVoice, effectiveRate: info.effectiveRate, fetch });
      }
      return { stories: withThumb, defaults: l.getDefaults() };
    },
    async thumbnail(slug: unknown) {
      const l = lib();
      const info = await l.showStory(str(slug, "Truyện"));
      const file = join(l.storyDir(info.slug), info.thumbnail);
      try {
        return await readImageDataUrl(file);
      } catch {
        return null;
      }
    },
    /** A picked image file as a data URL (the renderer's CSP only allows data: images). */
    async imageData(path: unknown) {
      const file = str(path, "Ảnh");
      if (!MIME[extname(file).toLowerCase()]) throw new InputError("Ảnh phải là JPG, PNG hoặc GIF.");
      return readImageDataUrl(file);
    },
    async story(slug: unknown) {
      const l = lib();
      const v = await l.storyView(str(slug, "Truyện"));
      const st = await stat(join(l.storyDir(v.slug), v.thumbnail)).catch(() => null);
      return { ...v, thumbnailRev: st ? st.mtimeMs + st.size : 0 };
    },
    async storyPage(slug: unknown, filter: unknown, page: unknown, size: unknown) {
      const l = lib();
      const v = await l.storyPage(str(slug, "Truyện"), { filter: chapterFilter(filter), page: int(page, "Trang"), size: int(size, "Cỡ trang") });
      const st = await stat(join(l.storyDir(v.slug), v.thumbnail)).catch(() => null);
      return { ...v, thumbnailRev: st ? st.mtimeMs + st.size : 0 };
    },
    chapterIds: (slug: unknown, filter: unknown, tick?: unknown) => {
      if (tick !== undefined && typeof tick !== "boolean") throw new InputError("Tuỳ chọn không hợp lệ.");
      return lib().chapterIds(str(slug, "Truyện"), chapterFilter(filter), { tick: tick === true });
    },
    chapterPageOf: (slug: unknown, position: unknown, filter: unknown, size: unknown) =>
      lib().chapterPageOf(str(slug, "Truyện"), int(position, "Vị trí"), chapterFilter(filter), int(size, "Cỡ trang")),
    keptChapterIds: (slug: unknown, ids: unknown) => lib().keptChapterIds(str(slug, "Truyện"), ints(ids, "Chương")),
    /** Opens the story's (or one chapter's) page on its website. Only a stored web address: the renderer passes no URL. */
    async openSourcePage(slug: unknown, position: unknown) {
      const l = lib();
      const story = l.storyRow(str(slug, "Truyện"));
      const chapter = position === null ? null : await l.storyChapter(story.slug as string, int(position, "Vị trí"));
      const url = String(chapter?.sourceUrl || story.source_url || "");
      if (!/^https?:\/\//i.test(url)) throw new InputError("Không có địa chỉ web để mở.");
      await c.deps.dialogs.openUrl(url);
    },
    rangePreview: (slug: unknown, from: unknown, to: unknown) => lib().rangePreview(str(slug, "Truyện"), int(from, "Chương đầu"), int(to, "Chương cuối")),
    storyChapter: (slug: unknown, position: unknown, id: unknown) =>
      lib().storyChapter(str(slug, "Truyện"), int(position, "Vị trí"), id === undefined || id === null ? undefined : int(id, "Chương")),
    addStory(form: any) {
      return lib().addStory({
        name: str(form?.name, "Tên truyện"),
        slug: optStr(form?.slug),
        sourceUrl: optStr(form?.sourceUrl),
        thumbnail: optStr(form?.thumbnail),
        provider: optStr(form?.provider),
        voice: optStr(form?.voice),
        rate: optRate(form?.rate),
        description: typeof form?.description === "string" ? form.description : undefined,
      });
    },
    setStory(slug: unknown, p: any) {
      return lib().setStory(str(slug, "Truyện"), {
        name: optStr(p?.name),
        sourceUrl: typeof p?.sourceUrl === "string" ? p.sourceUrl : undefined,
        thumbnail: optStr(p?.thumbnail),
        provider: p?.provider === null ? null : optStr(p?.provider),
        voice: p?.voice === null ? null : optStr(p?.voice),
        rate: p?.rate === null ? null : optRate(p?.rate),
        // "" must get through: it clears the description.
        description: typeof p?.description === "string" ? p.description : undefined,
      });
    },
    previewStory(slug: unknown, p: any) {
      return lib().previewStory(str(slug, "Truyện"), {
        provider: p?.provider === null ? null : optStr(p?.provider),
        voice: p?.voice === null ? null : optStr(p?.voice),
        rate: p?.rate === null ? null : optRate(p?.rate),
      });
    },
    deleteStory: (slug: unknown) => lib().deleteStory(str(slug, "Truyện")),

    // ---- AI: description and cover (nothing saved here; picking a cover goes through setStory) ----
    summarizeStory: (slug: unknown, requestId: unknown) =>
      withAbort(requestId, (signal) => lib().summarizeStory(str(slug, "Truyện"), { signal })),
    coverPrompt: (p: any) =>
      coverPrompt({ name: str(p?.name, "Tên truyện"), description: optStr(p?.description), style: optStr(p?.style) }),
    /** Each image as its temp path (for setStory) and a data URL (the renderer's CSP only allows data: images). */
    generateCovers: (p: any, requestId: unknown) =>
      withAbort(requestId, async (signal) => {
        const count = p?.count === undefined ? undefined : int(p.count, "Số ảnh");
        const { files, warnings } = await lib().generateCovers({ prompt: str(p?.prompt, "Yêu cầu gửi cho AI"), count, signal });
        const images = [];
        for (const path of files) {
          images.push({ path, dataUrl: await readImageDataUrl(path) });
        }
        return { images, warning: warnings[0] ?? null };
      }),
    /** Aborts a running summarizeStory / generateCovers / previewMix / prepareProposals / proposeNext. An unknown id (already finished) is ignored. */
    cancelAi: (requestId: unknown) => {
      aborts.get(str(requestId, "Yêu cầu"))?.abort();
      return null;
    },
    discardCovers: (paths: unknown) => {
      if (!Array.isArray(paths)) throw new InputError("Danh sách ảnh không hợp lệ.");
      return lib().discardCovers(paths.map((x) => str(x, "Ảnh")));
    },

    // ---- chapters ----
    /** Files are added in natural filename order; one that cannot be read is reported and the rest still go in. */
    async addChapters(slug: unknown, paths: unknown) {
      const l = lib();
      const s = str(slug, "Truyện");
      if (!Array.isArray(paths)) throw new InputError("Danh sách file không hợp lệ.");
      const sorted = paths.map((p) => str(p, "File")).sort((a, b) => collator.compare(basename(a), basename(b)));
      const added: { id: number; file: string; action: string; jobId: number | null }[] = [];
      const rejected: { file: string; error: string }[] = [];
      for (const p of sorted) {
        try {
          const r = await l.addChapter(s, { input: p });
          added.push({ id: r.id, file: basename(p), action: r.action, jobId: r.jobId });
        } catch (e) {
          if (!(e instanceof InputError)) throw e;
          rejected.push({ file: basename(p), error: e.message });
        }
      }
      return { added, rejected };
    },
    async chapterText(id: unknown) {
      const ch = await lib().showChapter(int(id, "Chương"), true);
      return { title: ch.title, text: ch.text };
    },
    updateChapterText: (id: unknown, text: unknown) => {
      const t = str(text, "Nội dung");
      return withTempText(t, (file) => lib().updateChapter(int(id, "Chương"), file));
    },
    /** The text next to what is really sent to the voice service (the compare screen). */
    chapterReading: (id: unknown) => lib().chapterReading(int(id, "Chương")),
    // Cleaning rules (spec 2026-12-29-lam-sach-van-ban); the rules themselves live in core/library/text-rules.ts.
    cleanView: (slug: unknown) => cleanView(lib(), str(slug, "Truyện")),
    addTextRule: (slug: unknown, o: any) => {
      if (typeof o !== "object" || o === null) throw new InputError("Quy tắc không hợp lệ.");
      return addTextRule(lib(), str(slug, "Truyện"), {
        scope: oneOf(o.scope, ["chung", "nguon", "truyen", "provider"] as const),
        kind: oneOf(o.kind, ["cat", "che", "thay", "bo-qua"] as const),
        pattern: str(o.pattern, "Cụm từ"),
        replacement: str(o.replacement ?? "", "Chữ thay thế"),
      });
    },
    removeTextRule: (id: unknown) => removeTextRule(lib(), int(id, "Quy tắc")),
    /** The proposals waiting for the user, and the text provider a new run would use. Read only. */
    textProposals: (slug: unknown) => ({ ...proposalsView(lib(), str(slug, "Truyện")), ...textProviderInUse() }),
    /** Scans the story for phrases (no AI call, no write); they wait in this process for proposeNext. */
    prepareProposals: (slug: unknown, requestId: unknown) =>
      withAbort(requestId, async (signal) => {
        const l = lib();
        const s = str(slug, "Truyện");
        const { items, remaining } = await findCandidates(l, s, { signal });
        let byStory = prepared.get(l);
        if (!byStory) prepared.set(l, (byStory = new Map()));
        if (items.length > 0) byStory.set(s, items);
        else byStory.delete(s);
        return { phrases: items.length, calls: Math.ceil(items.length / BATCH), remaining };
      }),
    /** One AI call for the next batch. The batch leaves the list first, so a failed or cancelled call is never sent twice. */
    proposeNext: (slug: unknown, requestId: unknown) =>
      withAbort(requestId, async (signal) => {
        const l = lib();
        const s = str(slug, "Truyện");
        const byStory = prepared.get(l);
        const list = byStory?.get(s);
        if (!byStory || !list || list.length === 0) throw new InputError("Hãy tìm đề xuất lại.");
        const batch = list.splice(0, BATCH);
        if (list.length === 0) byStory.delete(s);
        const { proposed, kept } = await reviewCandidates(l, s, batch, { signal });
        return { proposed, kept, callsLeft: Math.ceil(list.length / BATCH) };
      }),
    /** All or nothing; a refused item comes back in `failed` (its message never reaches the log). */
    addProposals: (slug: unknown, items: unknown) => addProposals(lib(), str(slug, "Truyện"), proposalItems(items)),
    dismissProposals: (slug: unknown, keys: unknown) => {
      dismissProposals(lib(), str(slug, "Truyện"), strs(keys, "Đề xuất"));
      return null;
    },
    resetProposals: (slug: unknown) => {
      resetProposals(lib(), str(slug, "Truyện"));
      return null;
    },
    /** `on` null = the story follows the library's switch. */
    setStorySwitch: (slug: unknown, id: unknown, on: unknown) => {
      if (on !== null && typeof on !== "boolean") throw new InputError("Lựa chọn không hợp lệ.");
      return setStorySwitch(lib(), str(slug, "Truyện"), oneOf(id, SWITCH_IDS), on);
    },
    /** The shared levels (Chung, sources, voices) for Settings: read only. */
    textConfig: () =>
      textConfigView(lib(), {
        sources: c.sources().map((x) => ({ key: x.id, name: x.name })),
        providers: [{ key: "edge", name: "Edge" }, ...readCustomProviders(c.env, "tts").map((x) => ({ key: x.id, name: x.label }))],
      }),
    textImpact: (o: any) => {
      if (typeof o !== "object" || o === null) throw new InputError("Yêu cầu không hợp lệ.");
      if (o.switch !== undefined) return textImpact(lib(), { switch: oneOf(o.switch, SWITCH_IDS) });
      return textImpact(lib(), { scope: oneOf(o.scope, SHARED_SCOPES), key: str(o.key ?? "", "Cấp"), kind: oneOf(o.kind, ["cat", "che", "thay"] as const), pattern: str(o.pattern ?? "", "Cụm từ") });
    },
    setGlobalSwitch: (id: unknown, on: unknown) => {
      if (typeof on !== "boolean") throw new InputError("Lựa chọn không hợp lệ.");
      return setGlobalSwitch(lib(), oneOf(id, SWITCH_IDS), on);
    },
    addSharedRule: (o: any) => {
      if (typeof o !== "object" || o === null) throw new InputError("Quy tắc không hợp lệ.");
      return addSharedRule(lib(), {
        scope: oneOf(o.scope, SHARED_SCOPES),
        key: str(o.key ?? "", "Cấp"),
        kind: oneOf(o.kind, ["cat", "che", "thay"] as const),
        pattern: str(o.pattern, "Cụm từ"),
        replacement: str(o.replacement ?? "", "Chữ thay thế"),
      });
    },
    /** Turns an inherited phrase off for one story, or back on. */
    setRuleOff: (slug: unknown, o: any) => {
      if (typeof o !== "object" || o === null) throw new InputError("Yêu cầu không hợp lệ.");
      if (typeof o.off !== "boolean") throw new InputError("Lựa chọn không hợp lệ.");
      return setRuleOff(lib(), str(slug, "Truyện"), { kind: oneOf(o.kind, ["cat", "che", "thay"] as const), pattern: str(o.pattern, "Cụm từ"), off: o.off });
    },
    fixIssueHere: (o: any) => {
      if (typeof o !== "object" || o === null) throw new InputError("Yêu cầu không hợp lệ.");
      return fixIssueHere(lib(), { chapterId: int(o.chapterId, "Chương"), line: int(o.line, "Dòng"), phrase: str(o.phrase, "Cụm từ"), replacement: str(o.replacement, "Chữ thay thế") });
    },
    saveReading: (id: unknown, o: any) => {
      if (typeof o !== "object" || o === null) throw new InputError("Yêu cầu lưu bản đọc không hợp lệ.");
      return lib().saveReading(int(id, "Chương"), {
        ...(o.raw === undefined ? {} : { raw: str(o.raw, "Nội dung") }),
        speech: str(o.speech, "Bản gửi TTS"),
        token: str(o.token, "Phiên bản"),
      });
    },
    updateChapterFile: (id: unknown, path: unknown) => lib().updateChapter(int(id, "Chương"), str(path, "File")),
    setChapterTitle: (id: unknown, title: unknown) => lib().setChapter(int(id, "Chương"), { title: str(title, "Tiêu đề") }),
    moveChapter: (id: unknown, to: unknown) => lib().moveChapter(int(id, "Chương"), int(to, "Vị trí")),
    deleteChapter: (id: unknown) => lib().deleteChapter(int(id, "Chương")),

    /** Opens the story's out/ folder (created if missing) in the system file manager; returns its path. */
    async openStoryFolder(slug: unknown) {
      const dir = await lib().ensureOutDir(str(slug, "Truyện"));
      const err = await c.deps.dialogs.openFolder(dir);
      if (err) throw new ProcessingError(`Không mở được thư mục: ${err}`);
      return dir;
    },

    // ---- composed videos (phase 7a) ----
    videoPreview: (slug: unknown, from: unknown, to: unknown) => videoPreview(lib(), str(slug, "Truyện"), int(from, "Chương đầu"), int(to, "Chương cuối")),
    /** 30 s listen-before-you-make; cancelled with cancelAi(requestId). Changes nothing. */
    previewMix: (requestId: unknown, slug: unknown, o: any) =>
      withAbort(requestId, async (signal) => {
        if (typeof o !== "object" || o === null) throw new InputError("Yêu cầu nghe thử không hợp lệ.");
        const getTools = c.deps.libraryOptions().tools;
        if (!getTools) throw new ProcessingError("Chưa cấu hình ffmpeg.");
        const tools = await getTools();
        const r = await previewMix(lib(), str(slug, "Truyện"), { from: int(o.from, "Chương đầu"), to: int(o.to, "Chương cuối"), mix: videoMix(o.mix) }, { tools, signal });
        return { dataUrl: `data:audio/mpeg;base64,${r.data.toString("base64")}`, position: r.position, title: r.title };
      }),
    createVideoJob: (slug: unknown, o: any) => {
      if (typeof o !== "object" || o === null) throw new InputError("Yêu cầu tạo video không hợp lệ.");
      return createVideoJob(lib(), str(slug, "Truyện"), { from: int(o.from, "Chương đầu"), to: int(o.to, "Chương cuối"), mix: videoMix(o.mix) });
    },
    listVideos: (slug: unknown) => listVideos(lib(), str(slug, "Truyện")),
    dropVideo: (id: unknown) => dropVideo(lib(), int(id, "Video")),
    /** Opens the story's video/ folder (created if missing) in the system file manager; returns its path. */
    async openVideoFolder(slug: unknown) {
      const dir = await lib().ensureVideoDir(str(slug, "Truyện"));
      const err = await c.deps.dialogs.openFolder(dir);
      if (err) throw new ProcessingError(`Không mở được thư mục: ${err}`);
      return dir;
    },

    /** Opens the folder of the operation log (created if missing); needs no library, so it works when one cannot be opened. */
    async openLogFolder() {
      if (!c.deps.log) throw new ProcessingError("Không có thư mục log.");
      const dir = c.deps.log.ensureDir();
      const err = await c.deps.dialogs.openFolder(dir);
      if (err) throw new ProcessingError(`Không mở được thư mục: ${err}`);
      return dir;
    },

    /** What the renderer reports: the screen it shows and its errors. Needs no library; writes only to the log. */
    logScreen: (v: unknown) => c.uiLog.screen(v),
    logUiError: (v: unknown) => c.uiLog.error(v),

    // ---- "Cài đặt chung" (no library needed) ----
    generalSettings: (): GeneralSettings => ({ openAtLogin: c.deps.loginItem?.get() ?? null, closeToTray: readCloseToTray(c.env) }),
    setOpenAtLogin: (on: unknown) => {
      if (typeof on !== "boolean") throw new InputError("Giá trị bật/tắt không hợp lệ.");
      const item = c.deps.loginItem;
      if (!item) throw new InputError("Chỉ dùng được trên bản n2a đóng gói cho Windows.");
      item.set(on);
      // Electron does not report a refused registry write: read it back.
      if (item.get() !== on) throw new ProcessingError(`Windows không cho ${on ? "bật" : "tắt"} khởi động n2a khi mở máy. Hãy thử trong Task Manager, mục Startup apps.`);
      return null;
    },
    setCloseToTray: async (on: unknown) => {
      if (typeof on !== "boolean") throw new InputError("Giá trị bật/tắt không hợp lệ.");
      await providerCall(() => saveCloseToTray(on, c.env));
      return null;
    },

    // ---- self-update (no library needed) ----
    updateStatus: () => c.updates.status(),
    async checkUpdate() {
      const problem = await c.updates.check();
      if (problem) throw new ProcessingError(problem);
    },
    // Returns at once: the download takes minutes and progress comes as "update" events.
    downloadUpdate: () => {
      void c.updates.download();
    },
    cancelUpdate: () => c.updates.cancel(),
    installUpdate: () => c.updates.install(),
    dismissUpdate: () => c.updates.dismiss(),
    async openUpdatePage() {
      try {
        await c.updates.openPage();
      } catch (e) {
        throw new ProcessingError(`Không mở được trang tải: ${(e as Error)?.message ?? e}`);
      }
    },

    // ---- jobs ----
    createJob: (story: unknown, chapters: unknown) => lib().createJob({ story: str(story, "Truyện"), chapters: ints(chapters, "Chương") }),
    createRangeJob: (story: unknown, from: unknown, to: unknown) => lib().createJob({ story: str(story, "Truyện"), range: { from: int(from, "Chương đầu"), to: int(to, "Chương cuối") } }),
    createMissingJob: (story: unknown) => lib().createJob({ story: optStr(story), missing: true }),
    jobs: () => lib().listJobs(),
    job: (id: unknown) => lib().getJob(int(id, "Job")),
    jobPage: (filter: unknown, offset: unknown) => lib().jobPage({ filter: oneOf(filter, ["active", "done", "failed", "all"] as const), offset: int(offset, "Vị trí") }),
    jobItems: (id: unknown, filter: unknown, page: unknown, size: unknown) =>
      lib().jobItems(int(id, "Job"), { filter: oneOf(filter, ["all", "failed", "open"] as const), page: int(page, "Trang"), size: int(size, "Cỡ trang") }),
    retryJob: (id: unknown) => lib().retryJob(int(id, "Job")),
    retryChapter: (id: unknown, chapterId: unknown) => lib().retryJob(int(id, "Job"), int(chapterId, "Chương")),
    retryFailed: (id: unknown) => lib().retryFailed(int(id, "Job")),
    topJob: (id: unknown) => lib().topJob(int(id, "Job")),
    cancelJob: (id: unknown) => lib().cancelJob(int(id, "Job")),
    deleteJob: (id: unknown) => lib().deleteJob(int(id, "Job")),

    // ---- queue ----
    queueStatus() {
      const l = lib();
      const q = l.queueInfo();
      let current: { jobId: number; story: string; chapter: string; done: number; total: number } | null = null;
      const running = l.listJobs().find((j) => j.status === "dang-chay");
      if (running) {
        const item = l.getJob(running.id).items.find((i) => i.status === "dang-lam");
        if (item) {
          current = { jobId: running.id, story: item.story ?? "", chapter: item.title ?? "", done: item.progress?.done ?? 0, total: item.progress?.total ?? 0 };
        }
      }
      return {
        paused: q.paused,
        pauseReason: q.pauseReason,
        pendingJobs: q.pendingJobs,
        runner: q.worker && Date.now() - q.worker.heartbeat < 30_000 ? { name: q.worker.name, since: q.worker.since } : null,
        current,
        limitWait: c.limitWait,
      };
    },
    pauseQueue: () => c.pause(),
    resumeQueue: () => c.resume(),

    // ---- settings ----
    settings: () => lib().getDefaults(),
    setDefaults: (p: any) =>
      lib().setDefaults({
        provider: optStr(p?.provider),
        voice: optStr(p?.voice),
        rate: optRate(p?.rate),
        keep: Array.isArray(p?.keep) ? p.keep.map((s: unknown) => str(s, "Truyện")) : undefined,
      }),
    /** What saving a new speed would put out of date (the voice has its own box: previewDefaultVoice). */
    previewDefaults: (p: any) => lib().previewDefaults({ rate: optRate(p?.rate) }),
    previewDefaultVoice: (p: any) => lib().previewDefaultVoice({ provider: str(p?.provider, "Provider"), voice: str(p?.voice, "Giọng") }),

    // ---- providers (config.json) ----
    /** Edge first, then the custom providers in file order. A key never leaves: `values.hasKey` says one is saved. */
    providers() {
      // Which AI feature each provider serves, by the same rule the features use (core/providers/config.ts).
      const usedBy = new Map<string, AiSlot>();
      for (const slot of Object.keys(AI_SLOTS) as AiSlot[]) {
        const { id } = pickAiProvider(slot, c.env);
        if (id) usedBy.set(id, slot);
      }
      const usedFor = (id: string) => usedBy.get(id) ?? null;
      const edge = builtinProviders().map((m) => ({ id: m.name, kind: "tts" as CustomKind, label: m.label, builtin: true, configured: true, values: null as ProviderValues | null, usedFor: null as AiSlot | null }));
      const custom = readCustomProviders(c.env).map((p) => {
        const { id, kind, label, baseUrl, model, extra, hasKey } = withoutKey(p);
        const values: ProviderValues = { label, baseUrl, model, extra, hasKey, voices: p.kind === "tts" ? p.voices : [], maxChunkChars: p.kind === "tts" ? p.maxChunkChars : null };
        return { id, kind, label, builtin: false, configured: true, values: values as ProviderValues | null, usedFor: usedFor(id) };
      });
      return [...edge, ...custom];
    },
    /**
     * Saves the providers, the AI choice and the default voice to a file the user picks (no key inside). The path comes
     * from the save dialog, never from the renderer. null = the user cancelled.
     */
    exportSettings: () =>
      providerCall(async () => {
        const path = await c.deps.dialogs.saveSettingsFile(`n2a-settings-${new Date().toISOString().slice(0, 10)}.json`);
        if (path === null) return null;
        const { file, notes } = redactExport(exportSettings(c.library, c.env));
        await writeSettingsFile(path, file);
        return { file: path, providers: Object.keys(file.providers).length, includesKeys: false as const, redacted: notes };
      }),
    /** Step 1 of an import: the user picks a file, it is checked and planned, nothing is written. null = cancelled. */
    previewImportSettings: () =>
      providerCall(async () => {
        const path = await c.deps.dialogs.pickSettingsFile();
        if (path === null) return null;
        const text = await readSettingsFile(path);
        const { file, warnings } = parseSettingsFile(text);
        const plan = planSettingsImport(file, c.library, c.env);
        const token = randomUUID();
        pendingImport = { token, path, digest: sha(text) };
        return { token, source: basename(path), exportedAt: file.exportedAt ?? null, plan: { ...plan, warnings: [...warnings, ...plan.warnings] } };
      }),
    /** Step 2: reads the same file again, refuses it when it changed since the preview, and imports with the user's choices. */
    applyImportSettings: (token: unknown, choices: unknown) =>
      providerCall(async () => {
        const p = pendingImport;
        if (!p || typeof token !== "string" || token !== p.token) throw new InputError("Phiên nhập đã hết hạn, hãy chọn file lại.");
        if (!isObj(choices) || typeof choices.defaults !== "boolean") throw new InputError("Lựa chọn nhập không hợp lệ.");
        const strings = (v: unknown, what: string): string[] => {
          if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) throw new InputError(`${what} không hợp lệ.`);
          return v as string[];
        };
        const skip = strings(choices.skip, "Danh sách bỏ qua");
        const skipAi = strings(choices.skipAi, "Danh sách bỏ qua AI").filter((s): s is AiSlot => Object.hasOwn(AI_SLOTS, s));
        const text = await readSettingsFile(p.path);
        if (sha(text) !== p.digest) {
          pendingImport = null;
          throw new InputError("File đã thay đổi sau khi xem trước, hãy chọn lại.");
        }
        const { file, warnings } = parseSettingsFile(text);
        const report = await applySettingsImport(file, { skip, skipAi, defaults: choices.defaults }, c.library, c.env);
        pendingImport = null;
        // The import may have switched a source off (or on): restart the downloads so it is honoured at once.
        if (c.library) {
          await c.stopDownloads({ io: false });
          c.wakeDownloads();
        }
        return { ...report, warnings: [...warnings, ...report.warnings] };
      }),
    /** Uses provider `id` for an AI feature ("coverImage" or "summaryText"); it must be of the feature's kind. */
    setAiChoice: (slot: unknown, id: unknown) =>
      providerCall(async () => {
        const s = str(slot, "Tính năng");
        if (!Object.hasOwn(AI_SLOTS, s)) throw new InputError("Tính năng AI không hợp lệ.");
        await setAiChoice(s as AiSlot, str(id, "Provider"), c.env);
        return null;
      }),
    /** Saves a new custom provider from the form; returns its new id. */
    createProvider: (kind: unknown, draft: unknown) =>
      providerCall(async () => {
        const id = newProviderId(c.env);
        await saveCustomProvider(formConfig(id, kindOf(kind), draft, null), c.env);
        return { id };
      }),
    saveProvider: (id: unknown, draft: unknown) =>
      providerCall(async () => {
        const saved = savedProvider(str(id, "Provider"));
        await saveCustomProvider(formConfig(saved.id, saved.kind, draft, saved), c.env);
        return null;
      }),
    /**
     * Tries the form as typed (a blank key = the saved one), without saving it. `id` null = a provider not saved yet.
     * TTS: a short real synthesis, then its voices. Image: GET /models, with a note when the gateway has none.
     */
    testProvider: (id: unknown, kind: unknown, draft: unknown) =>
      providerCall(async () => {
        const cfg = draftOf(id, kind, draft);
        if (cfg.kind === "image") return { voices: [] as Voice[], note: (await c.imageGenerator(cfg.id, cfg).testConnection()).note };
        if (cfg.kind === "text") return { voices: [] as Voice[], note: (await c.textGenerator(cfg.id, cfg).testConnection()).note };
        const p = c.ttsProvider(cfg.id, cfg);
        await probeProvider(p);
        return { voices: await p.listVoices("vi"), note: null as string | null };
      }),
    /** One image from the form as typed, as a data URL; nothing is written to disk. */
    generateTestImage: (id: unknown, draft: unknown, prompt: unknown) =>
      providerCall(async () => {
        const text = str(prompt, "Prompt").trim();
        if (text === "") throw new InputError("Chưa nhập prompt thử.");
        const cfg = draftOf(id, "image", draft);
        if (cfg.kind !== "image") throw new InputError("Provider này không phải provider tạo ảnh.");
        const t0 = Date.now();
        const img = await c.imageGenerator(cfg.id, cfg).generate(text);
        return { dataUrl: `data:${IMAGE_MIME[img.format]};base64,${Buffer.from(img.data).toString("base64")}`, format: img.format, ms: Date.now() - t0 };
      }),
    /** One answer from the text provider as typed (the "Hỏi thử" button); nothing is saved. */
    askTestText: (id: unknown, draft: unknown, prompt: unknown) =>
      providerCall(async () => {
        const q = str(prompt, "Câu hỏi").trim();
        if (q === "") throw new InputError("Chưa nhập câu hỏi thử.");
        const cfg = draftOf(id, "text", draft);
        if (cfg.kind !== "text") throw new InputError("Provider này không phải provider văn bản.");
        const t0 = Date.now();
        const text = await c.textGenerator(cfg.id, cfg).complete(q);
        return { text, ms: Date.now() - t0 };
      }),
    /** The pause levels of a TTS provider: what is saved (or the default), the default, and the suggested short levels. */
    pauses: (id: unknown) =>
      providerCall(() => {
        const n = ttsId(str(id, "Provider"));
        return { value: readPauses(n, c.env), default: defaultPauses(n), suggested: { ...SHORT_PAUSES } };
      }),
    savePauses: (id: unknown, value: unknown) =>
      providerCall(async () => {
        const n = ttsId(str(id, "Provider"));
        if (value !== null && (typeof value !== "object" || Array.isArray(value))) throw new InputError("Mỗi mức nghỉ phải từ 0,1 đến 3 giây.");
        await savePauses(n, value as Pauses | null, c.env);
        return null;
      }),
    /** The rate limits of Edge and of every custom TTS provider. */
    ttsLimits: (): TtsLimitView[] =>
      ["edge", ...readCustomProviders(c.env, "tts").map((p) => p.id)].map((provider) => ({
        provider,
        limit: readTtsLimit(provider, c.env),
        isDefault: ttsLimitIsDefault(provider, c.env),
        maxParallel: maxParallel(provider),
      })),
    setTtsLimit: (id: unknown, patch: unknown) =>
      providerCall(async () => {
        const n = ttsId(str(id, "Provider"), LIMIT_ONLY_TTS);
        if (typeof patch !== "object" || patch === null || Array.isArray(patch)) throw new InputError(BAD_LIMIT);
        const keys = ["parallel", "perSecond", "perMinute", "perHour"];
        const p = patch as Record<string, unknown>;
        for (const k of Object.keys(p)) if (!keys.includes(k)) throw new InputError(BAD_LIMIT);
        if (p.parallel === null || (p.parallel !== undefined && typeof p.parallel !== "number")) throw new InputError(BAD_LIMIT);
        for (const k of keys.slice(1)) if (p[k] !== undefined && p[k] !== null && typeof p[k] !== "number") throw new InputError(BAD_LIMIT);
        await saveTtsLimit(n, p as TtsLimitPatch, c.env);
        return null;
      }),
    resetTtsLimit: (id: unknown) =>
      providerCall(async () => {
        await saveTtsLimit(ttsId(str(id, "Provider"), LIMIT_ONLY_TTS), null, c.env);
        return null;
      }),
    providerVoices: (id: unknown) => providerCall(() => c.ttsProvider(str(id, "Provider")).listVoices("vi")),
    /** A sample of one voice as a data URL; `draft` tries the form as typed (`id` null: not saved yet). No chunk cache. */
    previewVoice: (id: unknown, voice: unknown, draft?: unknown) =>
      providerCall(async () => {
        const n = id === null ? null : str(id, "Provider");
        const typed = draft !== undefined && draft !== null && (n === null || !isBuiltinProvider(n));
        const cfg = typed ? ttsDraft(draftOf(n, "tts", draft)) : null;
        const p = cfg ? c.ttsProvider(cfg.id, cfg) : c.ttsProvider(str(n, "Provider"));
        const chunk = await p.synthesize(PREVIEW_TEXT, synthesisSettings(str(voice, "Giọng")));
        return { dataUrl: `data:${AUDIO_MIME[chunk.format]};base64,${Buffer.from(chunk.data).toString("base64")}` };
      }),
    /** An image or text provider is used by no story: nothing to move. */
    previewRemoveProvider: (id: unknown) =>
      providerCall(() => {
        const n = removable(str(id, "Provider"));
        const saved = readCustomProvider(n, c.env);
        if (saved?.kind === "image" || saved?.kind === "text") return { blockedByDefault: false, stories: [] as ReturnType<Library["previewRemoveProvider"]>["stories"], inConfig: true };
        return { ...lib().previewRemoveProvider(n), inConfig: saved !== null };
      }),
    /** Stories first (one transaction), then the entry; if the entry cannot be erased the stories stay moved. */
    removeProvider: (id: unknown) =>
      providerCall(async () => {
        const n = removable(str(id, "Provider"));
        const kind = readCustomProvider(n, c.env)?.kind;
        const moved = kind === "image" || kind === "text" ? 0 : lib().moveStoriesToDefault(n).moved;
        try {
          await removeCustomProvider(n, c.env);
        } catch (e) {
          if (moved === 0) throw e;
          throw new ProcessingError(`Đã chuyển các truyện về giọng mặc định nhưng chưa xóa được provider: ${(e as Error).message}`);
        }
        return { moved };
      }),
    discoverSources: () => {
      const set = readSourceSettings(c.env);
      return c.sources().map((s) => ({ id: s.id, name: s.name, home: s.home, enabled: set[s.id]?.enabled ?? true }));
    },
    discoverSuggestions: (sourceId: unknown, refresh?: unknown) =>
      providerCall(() =>
        c.tracked(async () => {
          const s = enabledSource(sourceId);
          const hit = suggestionsCache.get(s.id);
          if (hit && refresh !== true && Date.now() - hit.at < SUGGESTIONS_TTL_MS) return hit.value as Awaited<ReturnType<Source["suggestions"]>>;
          const rows = await s.suggestions(ctxOf(s));
          for (const r of rows) rememberCovers(s, r.items);
          suggestionsCache.set(s.id, { at: Date.now(), value: rows });
          return rows;
        }),
      ),
    discoverSearch: (sourceId: unknown, query: unknown) =>
      c.tracked(async () => {
        const s = enabledSource(sourceId);
        const q = str(query, "Từ khoá");
        if (q.length > 200) throw new InputError("Từ khoá quá dài.");
        const cards = await s.search(q, ctxOf(s));
        rememberCovers(s, cards);
        return cards;
      }),
    discoverStory: (sourceId: unknown, url: unknown) =>
      c.tracked(async () => {
        const s = enabledSource(sourceId);
        const u = ownedUrl(s, url);
        const info = await s.story(u, ctxOf(s));
        rememberCovers(s, [info]);
        const key = `${s.id} ${u}`;
        viewed.delete(key);
        viewed.set(key, info);
        if (viewed.size > VIEWED_MAX) viewed.delete(viewed.keys().next().value!);
        return { ...info, notice: s.notice ?? null, savedSlug: c.library?.findSourced(s.id, u)?.slug ?? null };
      }),
    /** A cover as a data URL: from an address a source returned, or one the source owns; images up to 2 MB only. */
    savedSourceUrls: () => c.library?.savedSourceUrls() ?? [],
    storiesBySource: (): Record<string, number> => c.library?.storiesBySource() ?? {},
    discoverCover: (url: unknown) =>
      c.tracked(async () => {
        const u = str(url, "Địa chỉ ảnh");
        if (u.length > 2048) throw new InputError("Địa chỉ ảnh không hợp lệ.");
        const cached = coverCache.get(u);
        if (cached !== undefined) {
          coverCache.delete(u);
          coverCache.set(u, cached);
          return cached;
        }
        let parsed: URL | null = null;
        try {
          parsed = new URL(u);
        } catch {
          parsed = null;
        }
        // https only, except an address a source owns itself (a local test server answers over http in the e2e).
        const owner = c.sources().find((s) => s.owns(u));
        const known = parsed?.protocol === "https:" ? knownCovers.get(u) : undefined;
        if (!parsed || !(known || owner)) throw new InputError("Địa chỉ ảnh không hợp lệ.");
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new InputError("Địa chỉ ảnh không hợp lệ.");
        const running = coverJobs.get(u);
        if (running) {
          running.wanted++;
          return running.job;
        }
        const ctl = new AbortController();
        // Counted under the limit of the source that gave the address (or owns it). Covers come after everything else.
        const http = c.http().forSource(known ?? owner!.id);
        const job = (async () => {
          const { bytes, contentType } = await http.getBytes(u, { signal: AbortSignal.any([c.ioSignal, ctl.signal]), priority: "cover", maxBytes: COVER_MAX_BYTES, accept: (t) => COVER_TYPES.test(t.split(";")[0]!.trim()) });
          const type = contentType.split(";")[0]!.trim();
          const dataUrl = `data:${type.toLowerCase()};base64,${Buffer.from(bytes).toString("base64")}`;
          coverCache.set(u, dataUrl);
          if (coverCache.size > COVER_CACHE_MAX) coverCache.delete(coverCache.keys().next().value!);
          return dataUrl;
        })();
        const rec = { wanted: 1, ctl, job };
        coverJobs.set(u, rec);
        try {
          return await job;
        } finally {
          if (coverJobs.get(u) === rec) coverJobs.delete(u);
        }
      }),
    /** A view no longer shows this cover: once nobody wants it, it leaves the queue (or stops), and the next request goes. */
    discoverCoverDrop: (url: unknown) => {
      const u = str(url, "Địa chỉ ảnh");
      const rec = coverJobs.get(u);
      if (rec && --rec.wanted <= 0) {
        coverJobs.delete(u);
        rec.ctl.abort();
      }
      return null;
    },
    /** Saves a story from a source into the library and wakes the downloads. Never makes an audio job. */
    discoverSave: (sourceId: unknown, url: unknown) =>
      c.tracked(async () => {
        const s = enabledSource(sourceId);
        const u = ownedUrl(s, url);
        const l = lib();
        const info = viewed.get(`${s.id} ${u}`);
        const dataUrl = info?.cover ? coverCache.get(info.cover) : undefined;
        const cover = dataUrl ? new Uint8Array(Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64")) : undefined;
        const r = await saveFromSource(l, s, u, ctxOf(s), info ? { info, cover } : undefined);
        c.wakeDownloads();
        return r;
      }),
    setSourceEnabled: async (sourceId: unknown, on: unknown) => {
      const s = sourceOf(sourceId);
      if (typeof on !== "boolean") throw new InputError("Giá trị bật/tắt không hợp lệ.");
      await providerCall(() => setSourceEnabled(s.id, on, c.env));
      if (!on) suggestionsCache.delete(s.id);
      // A running download may be on this very source: restart so the switch is honoured at once.
      await c.stopDownloads({ io: false });
      c.wakeDownloads();
      return null;
    },
    retryFetch: (chapterId: unknown) => {
      lib().retryFetch(int(chapterId, "Chương"));
      c.wakeDownloads();
      return null;
    },
    retryFetchFailed: (slug: unknown) => {
      const n = lib().retryFetchFailed(str(slug, "Truyện"));
      c.wakeDownloads();
      return { retried: n };
    },
    resumeFetch: (slug: unknown) => {
      lib().resumeFetch(str(slug, "Truyện"));
      c.wakeDownloads();
      return null;
    },
    downloadsStatus: () => c.downloadsStatus(),
    // ---- sync with the source (phase 6b) ----
    checkSource: (slug: unknown) => {
      lib().requestCheck(str(slug, "Truyện"));
      c.wakeDownloads();
      return null;
    },
    previewSync: (slug: unknown, range?: unknown) => lib().previewSync(str(slug, "Truyện"), optRange(range)),
    syncSource: (slug: unknown, range?: unknown) => {
      const l = lib();
      const stops = l.sourceStops().length;
      const n = l.requestSync(str(slug, "Truyện"), optRange(range));
      // A cleared stop wakes too: the source's IP may go early even with nothing new to do.
      if (n > 0 || l.sourceStops().length < stops) c.wakeDownloads();
      return { requested: n };
    },
    /** "Dừng": the story asks for nothing more; its running request is cut at once and the other stories go on. */
    pauseStory: async (slug: unknown) => {
      await c.pauseStory(str(slug, "Truyện"));
      return null;
    },
    /** "Tải nội dung": the chosen chapters go before any other work and are really opened. Never makes an audio job. */
    downloadChapters: (slug: unknown, ids: unknown) => {
      const name = str(slug, "Truyện");
      const list = ints(ids, "Chương");
      if (list.length === 0) throw new InputError("Chưa chọn chương nào.");
      const l = lib();
      try {
        l.storyRow(name);
      } catch (e) {
        if (e instanceof NotFound) throw new InputError(e.message);
        throw e;
      }
      const stops = l.sourceStops().length;
      const r = l.selectForDownload(name, list);
      if (r.queued > 0 || l.sourceStops().length < stops) c.wakeDownloads();
      return r;
    },
    /** The sources the background work leaves alone, with their display name and their last block. */
    sourceStops: () => {
      const names = new Map(c.sources().map((s) => [s.id, s.name]));
      return lib().sourceStops().map((s) => ({ source: s.source, name: names.get(s.source) ?? s.source, kind: s.kind, message: s.message, retryAt: s.retryAt, waitingChecks: s.waitingChecks, block: c.blockView(s.source) }));
    },
    /** "Giữ nguyên, tiếp tục" / "Tiếp tục" of a stop notice: clears the stop of a source, lets its IP go early and wakes the downloads. */
    resumeSource: (sourceId: unknown) => {
      lib();
      c.resumeSource(str(sourceId, "Nguồn"));
      return null;
    },
    // ---- limits and suggestions (spec 2026-12-31-proxy-nguon-truyen) ----
    sourceLimits: () => providerCall(() => c.sourceLimits()),
    setSourceLimit: async (sourceId: unknown, patch: unknown) => {
      const s = sourceOf(sourceId);
      await providerCall(() => c.saveSourceLimit(s.id, limitPatch(patch)));
      return null;
    },
    /** "Về mặc định": drops the user's limit of the source. */
    resetSourceLimit: async (sourceId: unknown) => {
      const s = sourceOf(sourceId);
      await providerCall(() => c.saveSourceLimit(s.id, null));
      return null;
    },
    /** `seen` = the field and value the screen showed: a suggestion that changed since is refused. */
    applySuggestion: async (sourceId: unknown, seen: unknown, resume: unknown) => {
      const s = sourceOf(sourceId);
      if (!isObj(seen) || !LIMIT_FIELDS.includes(seen.field as LimitField) || typeof seen.value !== "number") throw new InputError("Đề xuất không hợp lệ.");
      if (typeof resume !== "boolean") throw new InputError("Giá trị tiếp tục không hợp lệ.");
      await providerCall(() => c.applySuggestion(s.id, { field: seen.field as LimitField, value: seen.value as number }, resume));
      return null;
    },
    dismissSuggestion: (sourceId: unknown) => {
      c.dismissSuggestion(sourceOf(sourceId).id);
      return null;
    },
    // ---- proxies (spec 2026-12-31-proxy-nguon-truyen); a change never restarts a stopped source ----
    proxyState: () => providerCall(() => c.proxyState()),
    /** "Dùng proxy" of a source: from its next call. */
    setSourceProxy: async (sourceId: unknown, on: unknown) => {
      const s = sourceOf(sourceId);
      if (typeof on !== "boolean") throw new InputError("Giá trị bật/tắt không hợp lệ.");
      await providerCall(() => c.setSourceProxy(s.id, on));
      return null;
    },
    setProxyMode: async (mode: unknown) => {
      if (!PROXY_MODES.includes(mode as ProxyMode)) throw new InputError("Chế độ proxy không hợp lệ.");
      await providerCall(() => c.setProxyMode(mode as ProxyMode));
      return null;
    },
    /** Which calls of the sources with "Dùng proxy" on go through the list; the others leave from home. */
    setProxyUse: async (use: unknown, on: unknown) => {
      if (!PROXY_USES.includes(use as ProxyUse)) throw new InputError("Việc dùng proxy không hợp lệ.");
      if (typeof on !== "boolean") throw new InputError("Giá trị bật/tắt không hợp lệ.");
      await providerCall(() => c.setProxyUse(use as ProxyUse, on));
      return null;
    },
    setFixedProxy: async (id: unknown) => {
      await providerCall(() => c.setFixedProxy(str(id, "Proxy")));
      return null;
    },
    /** Lần lượt: the source uses this line from its next call. */
    assignSource: (sourceId: unknown, id: unknown) => {
      c.assignSource(sourceOf(sourceId).id, str(id, "Proxy"));
      return null;
    },
    /** The × of a source's label: it moves to the next line. */
    moveSource: (sourceId: unknown) => {
      c.moveSource(sourceOf(sourceId).id);
      return null;
    },
    addProxies: (text: unknown) => c.addProxies(proxyText(text)),
    /** Adds the lines of a .txt the user picks in a dialog (main); null = cancelled. */
    importProxyFile: async () => {
      const path = await c.deps.dialogs.pickProxyFile();
      if (path === null) return null;
      let st;
      try {
        st = await stat(path);
      } catch {
        throw new InputError("Không đọc được file.");
      }
      if (!st.isFile() || st.size > PROXY_TEXT_MAX) throw new InputError("File không đọc được hoặc quá lớn.");
      return c.addProxies(proxyText(await readFile(path, "utf8")));
    },
    /** Opens the folder of proxies.txt (the config folder). */
    async openProxyFolder() {
      const dir = configDir(c.env);
      await mkdir(dir, { recursive: true });
      const err = await c.deps.dialogs.openFolder(dir);
      if (err) throw new ProcessingError(`Không mở được thư mục: ${err}`);
      return dir;
    },
    removeProxies: async (ids: unknown) => {
      await c.removeProxies(strs(ids, "Proxy"));
      return null;
    },
    removeDeadProxies: () => c.removeDeadProxies(),
    checkProxies: (ids?: unknown) => c.checkProxies(ids === undefined || ids === null ? undefined : strs(ids, "Proxy")),

    /** Discover's "Thử lại": the IP of the source may be used early; no stop is cleared. */
    retrySource: (sourceId: unknown) => {
      c.net().gate.resumeEarly(sourceOf(sourceId).id, "discover");
      return null;
    },
    setSourceOptions: (slug: unknown, opts: unknown) => {
      if (!isObj(opts)) throw new InputError("Tuỳ chọn không hợp lệ.");
      for (const k of ["autoCheck", "autoAudio"]) if (opts[k] !== undefined && typeof opts[k] !== "boolean") throw new InputError("Tuỳ chọn không hợp lệ.");
      lib().setSourceOptions(str(slug, "Truyện"), { autoCheck: opts.autoCheck as boolean | undefined, autoAudio: opts.autoAudio as boolean | undefined });
      return null;
    },
    markNewSeen: (slug: unknown) => {
      lib().markNewSeen(str(slug, "Truyện"));
      return null;
    },
    resolveConflict: (chapterId: unknown, choice: unknown) => {
      const id = int(chapterId, "Chương");
      const ch = oneOf(choice, ["source", "mine"] as const);
      const l = lib();
      if (ch === "mine") {
        l.chapterRow(id);
        l.resolveConflict(id, "mine");
        return null;
      }
      return c.tracked(async () => {
        const sid = l.storyById(l.chapterRow(id).story_id as number).source as string | null;
        const s = sid ? c.sources().find((x) => x.id === sid) : undefined;
        if (!s) throw new InputError("Không tìm thấy nguồn của truyện này.");
        await takeFromSource(l, s, id, ctxOf(s));
        return null;
      });
    },
    retryLocked: (chapterId: unknown) => {
      lib().retryLocked(int(chapterId, "Chương"));
      c.wakeDownloads();
      return null;
    },
    restoreRemoved: (slug: unknown) => {
      const n = lib().restoreRemoved(str(slug, "Truyện"));
      c.wakeDownloads();
      return { restored: n };
    },
    setAutoJob: (on: unknown) => lib().setSettings({ autoJob: on === true }),
    setWorkKeepHours: (h: unknown) => lib().setSettings({ workKeepHours: typeof h === "number" ? h : NaN }),
    cacheInfo: () => lib().cacheInfo(),
    cleanCache: () => lib().cleanCache(),
  };
}

export type Api = ReturnType<typeof makeApi>;
