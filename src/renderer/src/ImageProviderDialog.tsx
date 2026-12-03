import { ImagePlus, LoaderCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { api, errorText } from "./api";
import { CustomFields, type CustomForm, formDraft, initialForm } from "./CustomFields";
import type { ProviderInfo } from "./ProviderDialog";
import { Modal, useUi } from "./ui";

type Test = { state: "idle" } | { state: "busy" } | { state: "ok"; note: string | null } | { state: "fail"; message: string };
type Sample = { dataUrl: string; format: string; ms: number; size: string | null };

const DEFAULT_PROMPT = "A cute cat wearing a hat";

/**
 * An image provider (add: `provider` null, or edit). The same boxes as a TTS provider, a connection test, and a test
 * image made from the form as typed. A test image that came back counts as a passed test for "Lưu". Nothing is saved
 * to disk but the provider itself.
 */
export function ImageProviderDialog({
  provider,
  onTested,
  onClose,
}: {
  provider: ProviderInfo | null;
  onTested: (id: string, result: "ok" | "fail") => void;
  onClose: () => void;
}) {
  const { notify } = useUi();
  const start = useMemo(() => initialForm(provider?.values ?? null), [provider]);
  const [form, setForm] = useState<CustomForm>(start);
  const [test, setTest] = useState<Test>({ state: "idle" });
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [making, setMaking] = useState(false);
  const [sample, setSample] = useState<Sample | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = provider?.id ?? null;

  const { draft, error: formError } = formDraft(form, "image");
  const dirty = JSON.stringify(form) !== JSON.stringify(start);

  const edit = (patch: Partial<CustomForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setTest({ state: "idle" });
  };

  const runTest = async () => {
    if (!draft) return;
    setTest({ state: "busy" });
    try {
      const r = await api.testProvider(id, "image", draft);
      setTest({ state: "ok", note: r.note });
      if (id) onTested(id, "ok");
    } catch (e) {
      setTest({ state: "fail", message: errorText(e) });
      if (id) onTested(id, "fail");
    }
  };

  const makeImage = async () => {
    if (!draft) return;
    setMaking(true);
    setSampleError(null);
    try {
      const r = await api.generateTestImage(id, draft, prompt);
      setSample({ ...r, size: null });
      setTest({ state: "ok", note: null }); // a real image proves more than GET /models
      if (id) onTested(id, "ok");
    } catch (e) {
      setSample(null);
      setSampleError(errorText(e));
      if (id) onTested(id, "fail");
    } finally {
      setMaking(false);
    }
  };

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      if (id) await api.saveProvider(id, draft);
      else await api.createProvider("image", draft);
      notify(`Đã lưu ${form.label.trim()}.`);
      onClose();
    } catch (e) {
      notify(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const testText =
    test.state === "busy" ? "Đang kiểm tra…" : test.state === "ok" ? (test.note ?? "Kết nối được") : test.state === "fail" ? test.message : "";
  const seconds = (ms: number) => `${(ms / 1000).toFixed(1).replace(".", ",")} s`;

  return (
    <Modal title={provider ? provider.label : "Thêm provider tạo ảnh"} onClose={onClose} wide>
      <div className="form">
        <CustomFields kind="image" form={form} hasKey={provider?.values?.hasKey ?? false} extraError={formError} onChange={edit} />
        <div className="test-row">
          <button type="button" onClick={runTest} disabled={test.state === "busy" || !draft}>
            {test.state === "busy" && <LoaderCircle size={14} className="spin" />}Kiểm tra kết nối
          </button>
          <span role="status" className={test.state === "fail" ? "error" : test.state === "ok" ? (test.note ? "warn-text" : "ok-text") : "muted"}>
            {testText}
          </span>
        </div>
        <label className="field">
          <span>Prompt thử</span>
          <input value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        </label>
        <div className="test-row">
          <button type="button" onClick={makeImage} disabled={making || !draft || prompt.trim() === ""}>
            {making ? <LoaderCircle size={14} className="spin" /> : <ImagePlus size={14} />}Tạo ảnh thử
          </button>
          {making && <span className="muted">Đang tạo ảnh…</span>}
          {sampleError && <span role="alert" className="error">{sampleError}</span>}
        </div>
        {sample && (
          <div className="test-image">
            <img
              src={sample.dataUrl}
              alt="Ảnh thử"
              onLoad={(e) => {
                const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
                setSample((s) => (s ? { ...s, size: `${w}×${h}` } : s));
              }}
            />
            <span className="muted">{[sample.size, sample.format, seconds(sample.ms)].filter(Boolean).join(" · ")}</span>
          </div>
        )}
      </div>
      <div className="actions wrap">
        <button type="button" className="ghost" onClick={onClose}>Huỷ</button>
        <button type="button" className="ghost" disabled={busy || !draft || (!dirty && id !== null)} onClick={save}>
          Lưu dù chưa kiểm tra được
        </button>
        <button type="button" className="primary" disabled={busy || test.state !== "ok" || !draft} onClick={save}>
          Lưu
        </button>
      </div>
    </Modal>
  );
}
