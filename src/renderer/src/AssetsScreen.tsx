import { Plus, RotateCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { api, errorText, useLive } from "./api";
import { PageHead } from "./kit";
import { Empty, useUi } from "./ui";
import { assetStateLabel, formatDuration } from "./view";

type Asset = Awaited<ReturnType<typeof api.listAssets>>[number];

function Row({ a, act }: { a: Asset; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const { confirm } = useUi();
  const [name, setName] = useState<string | null>(null);
  const commit = async () => {
    const n = name;
    setName(null);
    if (n !== null && n.trim() !== "" && n !== a.name) await act(() => api.renameAsset(a.id, n));
  };
  return (
    <div className="set-row">
      <input
        className="grow"
        aria-label="Tên"
        value={name ?? a.name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setName(null);
        }}
      />
      <span className="muted">{a.durationS === null ? "" : formatDuration(a.durationS)}</span>
      <span className={a.state === "loi" ? "error" : "muted"}>{assetStateLabel(a)}</span>
      {a.state === "loi" && (
        <button className="sm" onClick={() => void act(() => api.retryAsset(a.id))}>
          <RotateCw size={13} />Thử lại
        </button>
      )}
      <button
        className="sm danger"
        onClick={async () => {
          if (await confirm(`Xoá “${a.name}”?`, "Xoá")) await act(() => api.removeAsset(a.id));
        }}
      >
        <Trash2 size={13} />Xoá
      </button>
    </div>
  );
}

export function AssetsScreen() {
  const { notify } = useUi();
  const { data, error, reload } = useLive(() => api.listAssets(), [], { keep: true });
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      notify(errorText(e), "error");
    }
    reload();
  };
  const add = (kind: "video" | "sound") =>
    act(async () => {
      const added = await api.addAssets(kind);
      if (added.length > 0) notify(`Đã thêm ${added.length} tệp, đang chuẩn hoá ở nền.`, "ok");
    });
  const block = (kind: "video" | "sound", title: string, addLabel: string, empty: string) => {
    const rows = (data ?? []).filter((a) => a.kind === kind);
    return (
      <section className="surface" aria-label={title}>
        <div className="set-row">
          <h2>{title}</h2>
          <button className="sm" onClick={() => void add(kind)}>
            <Plus size={13} />{addLabel}
          </button>
        </div>
        {data && rows.length === 0 ? <Empty>{empty}</Empty> : rows.map((a) => <Row key={a.id} a={a} act={act} />)}
      </section>
    );
  };
  return (
    <main>
      <PageHead title="Tài nguyên" sub="Video nguồn và âm thanh nền cho video ghép. Tệp được chuẩn hoá ở nền sau khi thêm." />
      {error && <p className="error">{error}</p>}
      {block("video", "Video nguồn", "Thêm video…", "Chưa có video nào.")}
      {block("sound", "Âm thanh nền", "Thêm âm thanh…", "Chưa có âm thanh nào.")}
    </main>
  );
}
