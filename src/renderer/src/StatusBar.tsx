import { api, errorText, useLive } from "./api";
import { fmtClock, useUi } from "./ui";

export function StatusBar({ go }: { go: (jobId: number) => void }) {
  const { notify } = useUi();
  const { data: q } = useLive(() => api.queueStatus(), []);
  if (!q) return <footer className="statusbar" />;
  const act = (fn: () => Promise<unknown>) => fn().catch((e) => notify(errorText(e), "error"));
  let text: string;
  if (q.paused && q.pauseReason === "edge") text = "Hàng chờ đã dừng vì không gửi được tới dịch vụ đọc. Kiểm tra mạng rồi bấm Tiếp tục.";
  else if (q.paused) text = "Hàng chờ đang tạm dừng.";
  else if (q.runner?.name === "cli") text = `CLI đang chuyển thể (từ ${fmtClock(q.runner.since)})${q.current ? ` · ${q.current.story} · ${q.current.chapter} · đoạn ${q.current.done}/${q.current.total}` : ""}`;
  else if (q.current) text = `Job #${q.current.jobId} · ${q.current.story} · ${q.current.chapter} · đoạn ${q.current.done}/${q.current.total}`;
  else if (q.pendingJobs > 0) text = `${q.pendingJobs} job đang chờ`;
  else text = "Hàng chờ trống.";
  const busy = !q.paused && (q.current !== null || q.runner !== null);
  return (
    <footer className={`statusbar${q.paused && q.pauseReason === "edge" ? " warn" : ""}`}>
      <span className={`dot${busy ? " on" : ""}`} aria-hidden="true">●</span>
      {q.current ? (
        <button className="link" onClick={() => go(q.current!.jobId)}>{text}</button>
      ) : (
        <span>{text}</span>
      )}
      <span className="grow" />
      {q.paused ? (
        <button onClick={() => act(() => api.resumeQueue())}>Tiếp tục</button>
      ) : (
        <button onClick={() => act(() => api.pauseQueue())}>Tạm dừng</button>
      )}
    </footer>
  );
}
