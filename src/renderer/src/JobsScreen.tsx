import { api, errorText, useLive } from "./api";
import { Empty, fmtTime, ITEM_STATUS, JOB_STATUS, skippedText, useUi } from "./ui";

function JobDetail({ id, close, open }: { id: number; close: () => void; open: (id: number) => void }) {
  const { notify, confirm } = useUi();
  const { data: j, error, reload } = useLive(() => api.job(id), [id]);
  const act = async (fn: () => Promise<any>, ok: string, then?: (r: any) => void) => {
    try {
      const r = await fn();
      const sk = skippedText(r?.skipped ?? []);
      notify(sk ? `${ok} ${sk}` : ok, sk ? "warn" : "ok");
      reload();
      then?.(r);
    } catch (e) {
      notify(errorText(e), "error");
    }
  };
  if (error) return <section className="detail"><p className="error">{error}</p><button onClick={close}>Đóng</button></section>;
  if (!j) return <section className="detail" />;
  const finished = !["cho", "dang-chay", "tam-dung"].includes(j.status);
  return (
    <section className="detail" aria-label={`Job #${j.id}`}>
      <div className="toolbar">
        <h2>Job #{j.id} · {JOB_STATUS[j.status]}</h2>
        <span className="grow" />
        {finished && <button onClick={() => act(() => api.retryJob(id), "Đã đưa job vào hàng chờ chạy lại.")}>Chạy lại job</button>}
        {finished && j.items.some((i) => i.status === "loi") && (
          <button onClick={() => act(() => api.retryFailed(id), "Đã tạo job từ chương lỗi.", (r) => open(r.jobId))}>Tạo job từ chương lỗi</button>
        )}
        {j.status === "cho" && <button onClick={() => act(() => api.topJob(id), "Đã đưa lên đầu hàng chờ.")}>Đưa lên đầu</button>}
        {!finished && (
          <button className="danger" onClick={async () => (await confirm(`Huỷ job #${id}?`, "Huỷ job")) && void act(() => api.cancelJob(id), "Đã huỷ job.")}>Huỷ</button>
        )}
        {finished && (
          <button className="danger" onClick={async () => (await confirm(`Xoá job #${id} khỏi lịch sử?`, "Xoá")) && void act(() => api.deleteJob(id), "Đã xoá job.", close)}>Xoá</button>
        )}
        <button onClick={close} aria-label="Đóng chi tiết job">✕</button>
      </div>
      <table>
        <thead><tr><th>Truyện</th><th>Chương</th><th>Trạng thái</th><th>Tiến độ</th><th>Lỗi / ghi chú</th><th /></tr></thead>
        <tbody>
          {j.items.map((i, n) => (
            <tr key={n}>
              <td>{i.story ?? "—"}</td>
              <td>{i.position ?? ""} {i.title ?? "(đã xoá)"}</td>
              <td>{ITEM_STATUS[i.status] ?? i.status}</td>
              <td>{i.progress ? `đoạn ${i.progress.done}/${i.progress.total}` : ""}</td>
              <td>{i.error ?? i.note ?? ""}</td>
              <td>{finished && i.chapterId !== null && (i.status === "loi" || i.status === "bo-qua") && <button onClick={() => act(() => api.retryChapter(id, i.chapterId!), "Đã đưa chương vào hàng chờ chạy lại.")}>Chạy lại chương</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function JobsScreen({ selected, select }: { selected: number | null; select: (id: number | null) => void }) {
  const { data: jobs, error } = useLive(() => api.jobs(), []);
  return (
    <main>
      <div className="toolbar"><h1>Job</h1></div>
      {error && <p className="error">{error}</p>}
      {jobs && jobs.length === 0 && <Empty>Chưa có job. Thêm chương hoặc bấm “Convert chương chưa có video” để tạo job.</Empty>}
      {jobs && jobs.length > 0 && (
        <table className="jobs">
          <thead><tr><th>Job</th><th>Nguồn</th><th>Trạng thái</th><th>Xong</th><th>Lỗi</th><th>Tổng</th><th>Tạo lúc</th><th>Kết thúc</th></tr></thead>
          <tbody>
            {jobs.map((j) => {
              const total = Object.values(j.items).reduce((a, b) => a + b, 0);
              return (
                <tr key={j.id} className={selected === j.id ? "sel" : ""}>
                  <td><button className="link" onClick={() => select(j.id)}>#{j.id}</button></td>
                  <td>{j.kind === "auto" ? "tự động" : "tay"}</td>
                  <td>{JOB_STATUS[j.status] ?? j.status}</td>
                  <td>{j.items.xong ?? 0}</td>
                  <td>{j.items.loi ?? 0}</td>
                  <td>{total}</td>
                  <td>{fmtTime(j.createdAt)}</td>
                  <td>{fmtTime(j.finishedAt)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {selected !== null && <JobDetail id={selected} close={() => select(null)} open={select} />}
    </main>
  );
}
