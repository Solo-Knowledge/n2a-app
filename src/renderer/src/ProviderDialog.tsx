import { LoaderCircle, Play, Square, Star } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorText } from "./api";
import { DefaultVoiceDialog } from "./DefaultVoiceDialog";
import { useSamplePlayer } from "./sample";
import { Modal, useUi } from "./ui";
import { defaultVoiceBlock } from "./view";

export type ProviderInfo = Awaited<ReturnType<typeof api.providers>>[number];
type Voice = Awaited<ReturnType<typeof api.providerVoices>>[number];
type Test = { state: "idle" } | { state: "busy" } | { state: "ok"; count: number } | { state: "fail"; message: string };

/**
 * One provider: its settings, a connection test that runs on what is typed (nothing is saved by it), the voices to
 * listen to, and making one of them the default. Edge has no settings, so only the voices show.
 */
export function ProviderDialog({
  provider,
  onTested,
  onClose,
}: {
  provider: ProviderInfo;
  onTested: (name: string, result: "ok" | "fail") => void;
  onClose: () => void;
}) {
  const { notify } = useUi();
  const [values, setValues] = useState<Record<string, string>>(provider.values);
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
  const hasFields = provider.fields.length > 0;

  // A secret box is blank when a key is saved (it is never sent back): blank then means "keep it".
  const formReady = provider.fields.every((f) => (values[f.id] ?? "").trim() !== "" || (f.secret && provider.configured));
  const dirty = provider.fields.some((f) => (values[f.id] ?? "") !== provider.values[f.id]);

  useEffect(() => {
    let live = true;
    api.settings().then(
      (s) => {
        if (!live) return;
        setDef({ provider: s.provider, voice: s.voice });
        if (s.provider === provider.name) setSelected(s.voice);
      },
      () => {},
    );
    if (provider.configured) {
      api.providerVoices(provider.name).then(
        (v) => live && setVoices(v),
        (e) => live && setVoicesError(errorText(e)),
      );
    }
    return () => {
      live = false;
    };
  }, [provider.name, provider.configured]);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (voices ?? []).filter((v) => q === "" || v.id.toLowerCase().includes(q) || v.name.toLowerCase().includes(q));
  }, [voices, filter]);

  const edit = (id: string, value: string) => {
    setValues((v) => ({ ...v, [id]: value }));
    setTest({ state: "idle" }); // the last test said nothing about what is typed now
  };

  const runTest = async () => {
    setTest({ state: "busy" });
    try {
      const r = await api.testProvider(provider.name, values);
      setTest({ state: "ok", count: r.voices.length });
      setVoices(r.voices);
      setVoicesError(null);
      onTested(provider.name, "ok");
    } catch (e) {
      setTest({ state: "fail", message: errorText(e) });
      onTested(provider.name, "fail");
    }
  };

  const save = async (): Promise<boolean> => {
    setBusy(true);
    try {
      await api.saveProvider(provider.name, values);
      return true;
    } catch (e) {
      notify(errorText(e), "error");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const listen = async (id: string) => {
    if (player.playing === id) return player.stop();
    const mine = ++request.current;
    player.stop();
    setLoading(id);
    try {
      const r = await api.previewVoice(provider.name, id, hasFields ? values : undefined);
      if (request.current === mine) await player.play(id, r.dataUrl);
    } catch (e) {
      if (request.current === mine) notify(errorText(e), "error");
    } finally {
      if (request.current === mine) setLoading(null);
    }
  };

  const makeDefault = async () => {
    if (!selected) return;
    if (def?.provider === provider.name && def.voice === selected) return notify("Đây đã là giọng mặc định.");
    const block = defaultVoiceBlock({ hasFields, dirty, configured: provider.configured, testOk: test.state === "ok" });
    if (block) return notify(block, "warn");
    if (hasFields && (dirty || !provider.configured) && !(await save())) return;
    setSwitching(true);
  };

  const testText =
    test.state === "busy" ? "Đang kiểm tra…" : test.state === "ok" ? `Kết nối được · ${test.count} giọng` : test.state === "fail" ? test.message : "";

  return (
    <>
      <Modal title={provider.label} onClose={onClose} wide>
        <div className="form">
          {provider.fields.map((f) => (
            <label className="field" key={f.id}>
              <span>{f.label}</span>
              <input
                type={f.secret ? "password" : "text"}
                value={values[f.id] ?? ""}
                placeholder={f.secret && provider.configured ? "đã lưu" : undefined}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => edit(f.id, e.target.value)}
              />
            </label>
          ))}
          {hasFields && (
            <div className="test-row">
              <button type="button" onClick={runTest} disabled={test.state === "busy" || !formReady}>
                {test.state === "busy" && <LoaderCircle size={14} className="spin" />}Kiểm tra kết nối
              </button>
              <span role="status" className={test.state === "fail" ? "error" : test.state === "ok" ? "ok-text" : "muted"}>{testText}</span>
            </div>
          )}

          <div className="voices-head">
            <h3>Giọng tiếng Việt</h3>
            <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Tìm giọng…" aria-label="Tìm giọng" />
          </div>
          {voicesError ? (
            <p className="error">Không tải được danh sách giọng: {voicesError}</p>
          ) : voices === null ? (
            <p className="muted">{provider.configured ? "Đang tải danh sách giọng…" : "Nhập thông tin rồi bấm Kiểm tra kết nối để xem danh sách giọng."}</p>
          ) : shown.length === 0 ? (
            <p className="muted">Không có giọng nào khớp.</p>
          ) : (
            <ul className="voice-list">
              {shown.map((v) => (
                <li key={v.id} className="voice-row">
                  <label className="voice-pick">
                    <input type="radio" name="voice" checked={selected === v.id} onChange={() => setSelected(v.id)} />
                    <span className="voice-name">
                      <span>{v.id}</span>
                      <span className="muted">{[v.name !== v.id ? v.name : null, v.gender].filter(Boolean).join(" · ")}</span>
                    </span>
                    {def?.provider === provider.name && def.voice === v.id && <Star size={14} className="star" aria-label="Giọng mặc định hiện tại" />}
                  </label>
                  <button type="button" className="sm" onClick={() => listen(v.id)} disabled={loading !== null && loading !== v.id}>
                    {loading === v.id ? <LoaderCircle size={13} className="spin" /> : player.playing === v.id ? <Square size={13} /> : <Play size={13} />}
                    {player.playing === v.id ? "Dừng" : "Nghe thử"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="actions wrap">
          <button type="button" className="ghost" onClick={onClose}>{hasFields ? "Huỷ" : "Đóng"}</button>
          {hasFields && (
            <>
              <button type="button" className="ghost" disabled={busy || !formReady || !dirty} onClick={async () => (await save()) && (notify(`Đã lưu ${provider.label}.`), onClose())}>
                Lưu dù chưa kiểm tra được
              </button>
              <button type="button" className="primary" disabled={busy || test.state !== "ok" || !formReady} onClick={async () => (await save()) && (notify(`Đã lưu ${provider.label}.`), onClose())}>
                Lưu
              </button>
            </>
          )}
          <button type="button" disabled={busy || !selected || (hasFields && !formReady)} onClick={makeDefault}>Đặt giọng đã chọn làm mặc định</button>
        </div>
      </Modal>
      {switching && selected && (
        <DefaultVoiceDialog
          provider={provider.name}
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
