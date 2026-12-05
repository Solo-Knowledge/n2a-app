import { KeyRound } from "lucide-react";
import type { ProviderValues } from "../../main/api";
import { keyDroppedByAddress, parseExtra, parseVoices } from "./view";

/** The form of a custom provider as typed. Shared by every kind; the TTS-only boxes show only for "tts". */
export type CustomForm = {
  label: string;
  baseUrl: string;
  /** Blank = keep the saved key (the screen never receives it). */
  apiKey: string;
  /** "Xóa key" was pressed: the next save writes an empty key. */
  clearKey: boolean;
  model: string;
  extraText: string;
  voicesText: string;
  maxChunkText: string;
};

export function initialForm(v: ProviderValues | null): CustomForm {
  return {
    label: v?.label ?? "",
    baseUrl: v?.baseUrl ?? "",
    apiKey: "",
    clearKey: false,
    model: v?.model ?? "",
    extraText: v && Object.keys(v.extra).length > 0 ? JSON.stringify(v.extra) : "",
    voicesText: v?.voices.join(", ") ?? "",
    maxChunkText: String(v?.maxChunkChars ?? 4000),
  };
}

/** What the main process gets (`ProviderDraftIn`), or why the form cannot be sent yet. */
export function formDraft(f: CustomForm, kind: string): { draft: Record<string, unknown> | null; error: string | null } {
  const extra = parseExtra(f.extraText);
  if (!extra.ok) return { draft: null, error: extra.error };
  if (f.label.trim() === "" || f.baseUrl.trim() === "") return { draft: null, error: null };
  const draft: Record<string, unknown> = { label: f.label, baseUrl: f.baseUrl, apiKey: f.apiKey, clearKey: f.clearKey, model: f.model, extra: extra.value };
  if (kind === "tts") {
    const max = Number(f.maxChunkText);
    if (!Number.isInteger(max)) return { draft: null, error: "Độ dài chunk tối đa phải là số nguyên." };
    Object.assign(draft, { voices: parseVoices(f.voicesText), maxChunkChars: max });
  }
  return { draft, error: null };
}

/** The boxes every custom provider has (name, URL, key, model, extra JSON), plus voices and chunk size for TTS. */
export function CustomFields({
  kind,
  form,
  hasKey,
  savedBaseUrl,
  extraError,
  onChange,
}: {
  kind: string;
  form: CustomForm;
  /** A key is saved for this provider. */
  hasKey: boolean;
  /** The address the saved provider has (undefined for a new one): a changed address drops the saved key. */
  savedBaseUrl?: string;
  extraError: string | null;
  onChange: (patch: Partial<CustomForm>) => void;
}) {
  const keySaved = hasKey && !form.clearKey;
  const dropped = keyDroppedByAddress({ hasKey, clearKey: !!form.clearKey, apiKey: form.apiKey, savedBaseUrl, baseUrl: form.baseUrl });
  return (
    <>
      <label className="field">
        <span>Tên</span>
        <input value={form.label} onChange={(e) => onChange({ label: e.target.value })} spellCheck={false} />
      </label>
      <label className="field">
        <span>Base URL</span>
        <input value={form.baseUrl} placeholder="http://localhost:20128/v1" onChange={(e) => onChange({ baseUrl: e.target.value })} spellCheck={false} />
      </label>
      <div className="field">
        <span>API key</span>
        <span className="key-row">
          <input
            type="password"
            aria-label="API key"
            value={form.apiKey}
            placeholder={keySaved ? (dropped ? "đã lưu cho địa chỉ cũ" : "đã lưu (để trống = giữ key cũ)") : "để trống nếu gateway không cần key"}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => onChange({ apiKey: e.target.value })}
          />
          {keySaved && (
            <button type="button" className="sm" onClick={() => onChange({ clearKey: true, apiKey: "" })}>
              <KeyRound size={13} />Xóa key
            </button>
          )}
        </span>
        {dropped && <span className="warn-text field-note">Địa chỉ đã đổi: key đã lưu sẽ bị bỏ, hãy nhập key cho địa chỉ mới.</span>}
        {hasKey && form.clearKey && <span className="muted field-note">Key đã lưu sẽ bị xóa khi bấm Lưu.</span>}
      </div>
      <label className="field">
        <span>Model</span>
        <input value={form.model} onChange={(e) => onChange({ model: e.target.value })} spellCheck={false} />
      </label>
      {kind === "tts" && (
        <>
          <label className="field">
            <span>Giọng</span>
            <input aria-label="Giọng" value={form.voicesText} placeholder="alloy, nova" onChange={(e) => onChange({ voicesText: e.target.value })} spellCheck={false} />
            <span className="muted field-note">Cách nhau bằng dấu phẩy. Để trống = giọng mặc định của model.</span>
          </label>
          <label className="field">
            <span>Độ dài chunk tối đa</span>
            <input value={form.maxChunkText} inputMode="numeric" onChange={(e) => onChange({ maxChunkText: e.target.value })} />
          </label>
        </>
      )}
      <label className="field">
        <span>Tham số thêm (JSON)</span>
        <textarea
          aria-label="Tham số thêm (JSON)"
          className="code"
          rows={3}
          value={form.extraText}
          placeholder={kind === "tts" ? '{"response_format":"mp3"}' : kind === "text" ? '{"temperature":0.7}' : '{"size":"auto","output_format":"png"}'}
          spellCheck={false}
          onChange={(e) => onChange({ extraText: e.target.value })}
        />
        {kind === "image" && (
          <span className="muted field-note">Ảnh bìa là ảnh ngang 16:9: để size là auto hoặc một kích thước ngang (ví dụ 1536x1024).</span>
        )}
        {extraError && <span className="error field-note">{extraError}</span>}
      </label>
    </>
  );
}
