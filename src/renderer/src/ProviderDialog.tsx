import { LoaderCircle, Play, Square, Star } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorText } from "./api";
import { CustomFields, type CustomForm, formDraft, initialForm } from "./CustomFields";
import { DefaultVoiceDialog } from "./DefaultVoiceDialog";
import { useSamplePlayer } from "./sample";
import { Modal, useCloseGuard, useUi } from "./ui";
import { closeMessage, defaultVoiceBlock, providerSaveMode, removedVoicesWarning, voiceName } from "./view";

export type ProviderInfo = Awaited<ReturnType<typeof api.providers>>[number];
type Voice = Awaited<ReturnType<typeof api.providerVoices>>[number];
type Test = { state: "idle" } | { state: "busy" } | { state: "ok"; count: number } | { state: "fail"; message: string };

export const EDIT_NOTE = "Đổi model hoặc tham số chỉ áp dụng cho chương làm sau; audio đã có không bị đánh dấu làm lại.";

/**
 * A TTS provider: Edge (voices only) or a custom one (its form, a connection test on what is typed, the voices to
 * listen to, making one the default). `provider` null = a new custom provider, saved on the first "Lưu".
 */
export function ProviderDialog({
  provider,
  onTested,
  onClose,
}: {
  provider: ProviderInfo | null;
  onTested: (id: string, result: "ok" | "fail") => void;
  onClose: () => void;
}) {
  const { notify, confirm } = useUi();
  const builtin = provider?.builtin ?? false;
  const start = useMemo(() => initialForm(provider?.values ?? null), [provider]);
  const [form, setForm] = useState<CustomForm>(start);
  const [id, setId] = useState<string | null>(provider?.id ?? null);
  const [test, setTest] = useState<Test>({ state: "idle" });
  const [voices, setVoices] = useState<Voice[] | null>(null);
  const [voicesError, setVoicesError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [def, setDef] = useState<{ provider: string; voice: string } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null); // the voice whose sample is being fetched
  const [busy, setBusy] = useState(false);
  const [switching, setSwitching] = useState(false);
  const player = useSamplePlayer();
  const request = useRef(0);

  const { draft, error: formError } = formDraft(form, "tts");
  const formReady = builtin || draft !== null;
  // What the form looked like when it was last saved (or opened): "dirty" is measured from there, so a second
  // "Đặt giọng đã chọn làm mặc định" does not save (and so create) the same provider again.
  const [baseline, setBaseline] = useState<CustomForm>(start);
  const lastVoices = useRef<string[] | null>(null);
  const dirty = !builtin && JSON.stringify(form) !== JSON.stringify(baseline);
  const guard = useCloseGuard(dirty && !busy, closeMessage("provider"));
  const title = builtin ? provider!.label : provider ? provider.label : "Thêm provider TTS";

  useEffect(() => {
    let live = true;
    api.settings().then(
      (s) => {
        if (!live) return;
        setDef({ provider: s.provider, voice: s.voice });
        if (provider && s.provider === provider.id) setSelected(s.voice);
      },
      () => {},
    );
    if (provider) {
      api.providerVoices(provider.id).then(
        (v) => live && setVoices(v),
        (e) => live && setVoicesError(errorText(e)),
      );
    }
    return () => {
      live = false;
    };
  }, [provider]);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (voices ?? []).filter((v) => q === "" || v.id.toLowerCase().includes(q) || v.name.toLowerCase().includes(q));
  }, [voices, filter]);

  const edit = (patch: Partial<CustomForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setTest({ state: "idle" }); // the last test said nothing about what is typed now
  };

  const runTest = async () => {
    if (!draft) return;
    setTest({ state: "busy" });
    try {
      const r = await api.testProvider(id, "tts", draft);
      setTest({ state: "ok", count: r.voices.length });
      setVoices(r.voices);
      setVoicesError(null);
      if (id) onTested(id, "ok");
    } catch (e) {
      setTest({ state: "fail", message: errorText(e) });
      if (id) onTested(id, "fail");
    }
  };

  /** Saves the form (creating the provider the first time); returns its id, or null when it was not saved. */
  const save = async (): Promise<string | null> => {
    if (!draft) return null;
    setBusy(true);
    try {
      if (id !== null && providerSaveMode({ id, hadSaved: lastVoices.current !== null }) === "update") {
        const [pre, s] = await Promise.all([api.previewRemoveProvider(id), api.settings()]);
        const warn = removedVoicesWarning(provider?.values?.voices ?? lastVoices.current ?? [], (draft.voices as string[]) ?? [], {
          stories: pre.stories,
          defaultVoice: s.provider === id ? s.voice : null,
        });
        if (warn && !(await confirm(warn, "Vẫn lưu"))) return null;
        await api.saveProvider(id, draft);
        lastVoices.current = (draft.voices as string[]) ?? [];
        setBaseline(form);
        return id;
      }
      const r = await api.createProvider("tts", draft);
      setId(r.id);
      lastVoices.current = (draft.voices as string[]) ?? [];
      setBaseline(form);
      return r.id;
    } catch (e) {
      notify(errorText(e), "error");
      return null;
    } finally {
      setBusy(false);
    }
  };
  const saveAndClose = async () => {
    if (await save()) {
      notify(`Đã lưu ${form.label.trim()}.`);
      onClose();
    }
  };

  const listen = async (voice: string) => {
    if (player.playing === voice) return player.stop();
    const mine = ++request.current;
    player.stop();
    setLoading(voice);
    try {
      const r = builtin ? await api.previewVoice(provider!.id, voice) : await api.previewVoice(id, voice, draft);
      if (request.current === mine) await player.play(voice, r.dataUrl);
    } catch (e) {
      if (request.current === mine) notify(errorText(e), "error");
    } finally {
      if (request.current === mine) setLoading(null);
    }
  };

  const makeDefault = async () => {
    if (!selected) return;
    if (id && def?.provider === id && def.voice === selected) return notify("Đây đã là giọng mặc định.");
    const block = defaultVoiceBlock({ hasFields: !builtin, dirty, configured: id !== null, testOk: test.state === "ok" });
    if (block) return notify(block, "warn");
    if (!builtin && (dirty || id === null) && !(await save())) return;
    setSwitching(true);
  };

  const testText =
    test.state === "busy" ? "Đang kiểm tra…" : test.state === "ok" ? `Kết nối được · ${test.count} giọng` : test.state === "fail" ? test.message : "";

  return (
    <>
      <Modal title={title} onClose={() => guard(onClose)} wide>
        <div className="form">
          {!builtin && (
            <>
              <CustomFields kind="tts" form={form} hasKey={provider?.values?.hasKey ?? false} savedBaseUrl={provider?.values?.baseUrl} extraError={formError} onChange={edit} />
              {provider && <p className="muted">{EDIT_NOTE}</p>}
              <div className="test-row">
                <button type="button" onClick={runTest} disabled={test.state === "busy" || !formReady}>
                  {test.state === "busy" && <LoaderCircle size={14} className="spin" />}Kiểm tra kết nối
                </button>
                <span role="status" className={test.state === "fail" ? "error" : test.state === "ok" ? "ok-text" : "muted"}>{testText}</span>
              </div>
            </>
          )}

          <div className="voices-head">
            <h3>{builtin ? "Giọng tiếng Việt" : "Giọng"}</h3>
            <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Tìm giọng…" aria-label="Tìm giọng" />
          </div>
          {voicesError ? (
            <p className="error">Không tải được danh sách giọng: {voicesError}</p>
          ) : voices === null ? (
            <p className="muted">{provider ? "Đang tải danh sách giọng…" : "Nhập thông tin rồi bấm Kiểm tra kết nối để xem danh sách giọng."}</p>
          ) : shown.length === 0 ? (
            <p className="muted">Không có giọng nào khớp.</p>
          ) : (
            <ul className="voice-list">
              {shown.map((v) => (
                <li key={v.id} className="voice-row">
                  <label className="voice-pick">
                    <input type="radio" name="voice" checked={selected === v.id} onChange={() => setSelected(v.id)} />
                    <span className="voice-name">
                      <span>{voiceName(v.id)}</span>
                      <span className="muted">{[v.name !== v.id ? v.name : null, v.gender].filter(Boolean).join(" · ")}</span>
                    </span>
                    {id && def?.provider === id && def.voice === v.id && <Star size={14} className="star" aria-label="Giọng mặc định hiện tại" />}
                  </label>
                  <button type="button" className="sm" onClick={() => listen(v.id)} disabled={!formReady || (loading !== null && loading !== v.id)}>
                    {loading === v.id ? <LoaderCircle size={13} className="spin" /> : player.playing === v.id ? <Square size={13} /> : <Play size={13} />}
                    {player.playing === v.id ? "Dừng" : "Nghe thử"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="actions wrap">
          <button type="button" className="ghost" onClick={() => guard(onClose)}>{builtin ? "Đóng" : "Huỷ"}</button>
          {!builtin && (
            <>
              <button type="button" className="ghost" disabled={busy || !formReady || (!dirty && id !== null)} onClick={saveAndClose}>
                Lưu dù chưa kiểm tra được
              </button>
              <button type="button" className="primary" disabled={busy || test.state !== "ok" || !formReady} onClick={saveAndClose}>
                Lưu
              </button>
            </>
          )}
          <button type="button" disabled={busy || !selected || !formReady} onClick={makeDefault}>Đặt giọng đã chọn làm mặc định</button>
        </div>
      </Modal>
      {switching && selected && id && (
        <DefaultVoiceDialog
          provider={id}
          voice={selected}
          onClose={(changed) => {
            setSwitching(false);
            if (changed) onClose();
          }}
        />
      )}
    </>
  );
}
