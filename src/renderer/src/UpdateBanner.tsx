import { useEffect, useRef, useState } from "react";
import type { UpdateStatus } from "../../shared/ipc";
import { api, errorText } from "./api";
import { leave, useUi } from "./ui";
import { updateBanner, type UpdateAction } from "./view";

/** The newest self-update status: loaded once, then pushed by `update` events (they never reload a screen). */
export function useUpdate(): UpdateStatus | undefined {
  const [status, setStatus] = useState<UpdateStatus>();
  useEffect(() => {
    let live = true;
    const off = window.n2a.onEvent((e) => e.type === "update" && (live = false, setStatus(e.status)));
    void api.updateStatus().then((s) => live && setStatus(s), () => {});
    return off;
  }, []);
  return status;
}

const LABEL: Record<UpdateAction, string> = {
  notes: "Xem thay đổi",
  page: "Mở trang tải",
  dismiss: "Để sau",
  download: "Cập nhật",
  cancel: "Huỷ",
  install: "Khởi động lại để cập nhật",
  retry: "Thử lại",
};

export function UpdateBanner() {
  const status = useUpdate();
  const { notify } = useUi();
  const run = (f: () => Promise<unknown>) => void f().catch((e) => notify(errorText(e), "error"));
  const act: Record<UpdateAction, () => void> = {
    notes: () => run(() => api.openUpdatePage()),
    page: () => run(() => api.openUpdatePage()),
    dismiss: () => run(() => api.dismissUpdate()),
    download: () => run(() => api.downloadUpdate()),
    retry: () => run(() => api.downloadUpdate()),
    cancel: () => run(() => api.cancelUpdate()),
    install: () => leave(() => run(() => api.installUpdate())),
  };
  // When a download finishes while the strip is up: restart at once unless a dialog or a page holding unsaved text (the compare page) is open.
  const kind = status?.state.kind;
  const prev = useRef<string | undefined>(undefined);
  useEffect(() => {
    // Only a real transition into ready; a banner that mounts already in ready waits for a click.
    if (kind === "ready" && prev.current !== undefined && prev.current !== "ready" && !document.querySelector('[role="dialog"], [data-holds-text]')) run(() => api.installUpdate());
    prev.current = kind;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);
  const banner = status && updateBanner(status);
  if (!banner) return null;
  return (
    <div className="update-banner" role="status">
      <span className="text">{banner.text}</span>
      <span className="actions">
        {banner.actions.map((a) => (
          <button key={a} className={`sm${a === "download" || a === "install" ? " primary" : ""}`} onClick={act[a]}>{LABEL[a]}</button>
        ))}
      </span>
    </div>
  );
}
