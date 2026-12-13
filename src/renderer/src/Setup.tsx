import { useState } from "react";
import type { AppState } from "../../shared/ipc";
import { api, errorText } from "./api";
import { useUi } from "./ui";

/** Shown when no library is open: first run, folder gone, a library from a newer n2a (spec 3.4) or from before phase 5. */
export function Setup({ state, onChange }: { state: AppState; onChange: () => void }) {
  const { notify } = useUi();
  const [busy, setBusy] = useState(false);
  const choose = async () => {
    setBusy(true);
    try {
      const path = await api.pickLibraryFolder();
      if (path) {
        await api.chooseLibrary(path);
        onChange();
      }
    } catch (e) {
      notify(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const retry = async () => {
    await api.retryOpen();
    onChange();
  };
  return (
    <main className="setup">
      <span className="logo-mark big">n2a</span>
      <h1>n2a</h1>
      {state.kind === "none" && <p>Chưa có thư viện. Chọn một thư mục để tạo thư viện mới, hoặc mở thư viện n2a có sẵn.</p>}
      {state.kind === "missing" && (
        <>
          <h2>Không tìm thấy thư viện ở {state.path}</h2>
          <p>Có thể ổ đĩa chưa được cắm. Cắm lại rồi bấm Thử lại, hoặc chọn thư viện khác.</p>
        </>
      )}
      {state.kind === "too-new" && (
        <>
          <h2>Thư viện được tạo bởi phiên bản n2a mới hơn, hãy cập nhật.</h2>
          <p>{state.path}</p>
        </>
      )}
      {state.kind === "too-old" && (
        <>
          <h2>Thư viện này được tạo bởi bản n2a cũ và không mở được bằng bản này. Hãy chọn hoặc tạo một thư mục thư viện mới.</h2>
          <p>{state.path}</p>
        </>
      )}
      {state.kind === "failed" && (
        <>
          <h2>Không mở được thư viện ở {state.path}</h2>
          <p>{state.message}</p>
        </>
      )}
      <div className="actions">
        {(state.kind === "missing" || state.kind === "failed") && <button onClick={retry}>Thử lại</button>}
        <button className="primary" disabled={busy} onClick={choose}>
          {state.kind === "none" ? "Chọn thư mục thư viện" : "Chọn thư viện khác"}
        </button>
      </div>
    </main>
  );
}
