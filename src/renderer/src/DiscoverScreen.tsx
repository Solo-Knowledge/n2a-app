import { Check, RefreshCw, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StoryCard } from "../../core/sources/types";
import { api, errorText } from "./api";
import { Cover } from "./Cover";
import { PageHead } from "./kit";
import { StoryDetail } from "./StoryDetail";
import { Empty } from "./ui";
import { discoverQuery, searchState, type SearchResult } from "./view";

type Source = Awaited<ReturnType<typeof api.discoverSources>>[number];
type Rows = { title: string; items: StoryCard[] }[];
type Suggest = { status: "loading" } | { status: "ok"; rows: Rows } | { status: "error"; error: string };

function Cards({ items, saved, pick }: { items: StoryCard[]; saved: Set<string>; pick: (c: StoryCard) => void }) {
  return (
    <>
      {items.map((c) => (
        <li key={c.url}>
          <button className="discover-card" onClick={() => pick(c)} title={c.name}>
            <Cover url={c.cover} />
            {saved.has(c.url) && <span className="saved"><Check size={11} />Đã lưu</span>}
            <span className="name">{c.name}</span>
            {c.author && <span className="muted">{c.author}</span>}
          </button>
        </li>
      ))}
    </>
  );
}

export function DiscoverScreen({ openStory }: { openStory: (slug: string) => void }) {
  const [sources, setSources] = useState<Source[]>();
  const [loadError, setLoadError] = useState<string | null>(null);
  const [suggest, setSuggest] = useState<Record<string, Suggest>>({});
  const [input, setInput] = useState("");
  const [results, setResults] = useState<Record<string, SearchResult> | null>(null);
  const [open, setOpen] = useState<{ sourceId: string; url: string } | null>(null);
  // Sources left out on this screen only (the setting in Cài đặt is untouched).
  const [off, setOff] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const loadSaved = useCallback(() => void api.savedSourceUrls().then((urls) => setSaved(new Set(urls)), () => {}), []);
  useEffect(loadSaved, [loadSaved]);
  // A search that was replaced by a newer one (or left) must not write its answer.
  const seq = useRef(0);

  const loadSuggestions = useCallback((list: Source[], refresh: boolean) => {
    for (const s of list) {
      setSuggest((m) => ({ ...m, [s.id]: { status: "loading" } }));
      api.discoverSuggestions(s.id, refresh).then(
        (rows) => setSuggest((m) => ({ ...m, [s.id]: { status: "ok", rows } })),
        (e) => setSuggest((m) => ({ ...m, [s.id]: { status: "error", error: errorText(e) } })),
      );
    }
  }, []);
  useEffect(() => {
    api.discoverSources().then(
      (all) => {
        const on = all.filter((s) => s.enabled);
        setSources(on);
        loadSuggestions(on, false);
      },
      (e) => setLoadError(errorText(e)),
    );
    return () => void seq.current++;
  }, [loadSuggestions]);

  // "Thử lại": the source's IP may be used again at once (a fault it had ends early), then the call is made again.
  const retry = (sourceId: string) => api.retrySource(sourceId).catch(() => {});
  const ask = (sourceId: string, q: string, n: number) => {
    const put = (r: SearchResult) => n === seq.current && setResults((m) => (m ? { ...m, [sourceId]: r } : m));
    put({ status: "loading" });
    api.discoverSearch(sourceId, q).then(
      (items) => put({ status: "ok", items }),
      (e) => put({ status: "error", error: errorText(e) }),
    );
  };
  // The words of the search being shown: a source switched back on is asked for the same ones.
  const asked = useRef<string | null>(null);
  const search = () => {
    const q = discoverQuery(input);
    const n = ++seq.current;
    asked.current = q;
    if (q === null || !sources) return setResults(null);
    setResults({});
    for (const s of sources) if (!off.has(s.id)) ask(s.id, q, n);
  };
  const toggle = (id: string) => {
    const next = new Set(off);
    if (next.delete(id)) {
      if (asked.current !== null && results && !results[id]) ask(id, asked.current, seq.current);
    } else next.add(id);
    setOff(next);
  };
  const nameOf = (id: string) => sources?.find((s) => s.id === id)?.name ?? id;
  const pick = (sourceId: string) => (c: StoryCard) => setOpen({ sourceId, url: c.url });
  const shown = sources?.filter((s) => !off.has(s.id));
  // In the order of the sources, whatever order the answers came in.
  const state = results ? searchState(Object.fromEntries((shown ?? []).flatMap((s) => (results[s.id] ? [[s.id, results[s.id]!]] : [])))) : null;

  return (
    <main className="discover-screen">
      <PageHead title="Discover" sub="Tìm truyện trên các nguồn đang bật và lưu vào thư viện để tạo audio.">
        <div className="discover-search">
          <input
            value={input}
            placeholder="Tên truyện hoặc tác giả…"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && search()}
            aria-label="Tìm truyện"
          />
          <button className="primary" onClick={search}><Search size={15} />Tìm</button>
        </div>
        {sources && sources.length > 0 && (
          <div className="source-chips">
            <span className="muted">Nguồn:</span>
            {sources.map((s) => (
              <button key={s.id} aria-pressed={!off.has(s.id)} onClick={() => toggle(s.id)}>{s.name}</button>
            ))}
            <span className="grow" />
            <button className="sm ghost" onClick={() => loadSuggestions(shown!, true)} aria-label="Làm mới đề xuất">
              <RefreshCw size={13} />Làm mới đề xuất
            </button>
          </div>
        )}
      </PageHead>
      {loadError && <p className="warn-text">{loadError}</p>}
      {sources && sources.length === 0 && <Empty>Chưa có nguồn truyện nào đang bật. Bật lại trong Cài đặt, mục “Nguồn truyện”.</Empty>}
      {state ? (
        <>
          {state.nothing && <Empty>Không tìm thấy truyện nào.</Empty>}
          {state.blocks.map((b) => (
            <section key={b.id} className="discover-block" data-source={b.id}>
              <h2>Kết quả<span className="aside">{nameOf(b.id)}</span></h2>
              {b.kind === "loading" && <p className="muted">Đang tìm…</p>}
              {b.kind === "error" && <p className="warn-text">{b.message}</p>}
              {b.kind === "empty" && !state.nothing && <p className="muted">Không có kết quả.</p>}
              {b.kind === "items" && <ul className="discover-grid"><Cards items={b.items} saved={saved} pick={pick(b.id)} /></ul>}
            </section>
          ))}
        </>
      ) : (
        shown?.map((s) => {
          const g = suggest[s.id];
          return (
            <div key={s.id} className="discover-screen" data-source={s.id}>
              {g?.status === "loading" && <p className="muted">{s.name} · Đang tải đề xuất…</p>}
              {g?.status === "error" && (
                <section className="discover-block">
                  <h2>{s.name}<span className="aside warn-text">{g.error}</span><button className="sm" onClick={() => void retry(s.id).then(() => loadSuggestions([s], true))}>Thử lại</button></h2>
                </section>
              )}
              {g?.status === "ok" &&
                g.rows.map((r) => (
                  <section key={r.title} className="discover-block">
                    <h2>{r.title}<span className="aside">{s.name}</span></h2>
                    <ul className="discover-row"><Cards items={r.items} saved={saved} pick={pick(s.id)} /></ul>
                  </section>
                ))}
            </div>
          );
        })
      )}
      {open && <StoryDetail key={open.url} {...open} sourceName={nameOf(open.sourceId)} onClose={() => (setOpen(null), loadSaved())} openStory={openStory} />}
    </main>
  );
}
