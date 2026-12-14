import { RefreshCw, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StoryCard } from "../../core/sources/types";
import { api, errorText } from "./api";
import { Cover } from "./Cover";
import { StoryDetail } from "./StoryDetail";
import { Empty } from "./ui";
import { discoverQuery, searchState, type SearchResult } from "./view";

type Source = Awaited<ReturnType<typeof api.discoverSources>>[number];
type Rows = { title: string; items: StoryCard[] }[];
type Suggest = { status: "loading" } | { status: "ok"; rows: Rows } | { status: "error"; error: string };

function Cards({ items, pick }: { items: StoryCard[]; pick: (c: StoryCard) => void }) {
  return (
    <>
      {items.map((c) => (
        <li key={c.url}>
          <button className="discover-card" onClick={() => pick(c)} title={c.name}>
            <Cover url={c.cover} />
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

  const search = () => {
    const q = discoverQuery(input);
    const n = ++seq.current;
    if (q === null || !sources) return setResults(null);
    setResults(Object.fromEntries(sources.map((s) => [s.id, { status: "loading" } as SearchResult])));
    for (const s of sources) {
      const put = (r: SearchResult) => n === seq.current && setResults((m) => (m ? { ...m, [s.id]: r } : m));
      api.discoverSearch(s.id, q).then(
        (items) => put({ status: "ok", items }),
        (e) => put({ status: "error", error: errorText(e) }),
      );
    }
  };
  const nameOf = (id: string) => sources?.find((s) => s.id === id)?.name ?? id;
  const pick = (sourceId: string) => (c: StoryCard) => setOpen({ sourceId, url: c.url });
  const state = results ? searchState(results) : null;

  return (
    <main>
      <div className="screen-head">
        <h1>Discover</h1>
        {sources && (
          <button className="sm" onClick={() => loadSuggestions(sources, true)} aria-label="Làm mới đề xuất">
            <RefreshCw size={13} />Làm mới
          </button>
        )}
      </div>
      <div className="discover-search">
        <input
          value={input}
          placeholder="Tìm trên mọi nguồn…"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && search()}
          aria-label="Tìm truyện"
        />
        <button onClick={search}><Search size={15} />Tìm</button>
      </div>
      {loadError && <p className="warn-text">{loadError}</p>}
      {sources && sources.length === 0 && <Empty>Chưa có nguồn truyện nào đang bật. Bật lại trong Cài đặt, mục “Nguồn truyện”.</Empty>}
      {state ? (
        <>
          {state.nothing && <Empty>Không tìm thấy truyện nào.</Empty>}
          {state.blocks.map((b) => (
            <section key={b.id} className="discover-block" data-source={b.id}>
              <h2>{nameOf(b.id)} · Kết quả</h2>
              {b.kind === "loading" && <p className="muted">Đang tìm…</p>}
              {b.kind === "error" && <p className="warn-text">{b.message}</p>}
              {b.kind === "empty" && !state.nothing && <p className="muted">Không có kết quả.</p>}
              {b.kind === "items" && <ul className="discover-grid"><Cards items={b.items} pick={pick(b.id)} /></ul>}
            </section>
          ))}
        </>
      ) : (
        sources?.map((s) => {
          const g = suggest[s.id];
          return (
            <div key={s.id} data-source={s.id}>
              {g?.status === "loading" && <p className="muted">{s.name} · Đang tải đề xuất…</p>}
              {g?.status === "error" && (
                <section className="discover-block">
                  <h2>{s.name}</h2>
                  <p className="warn-text">{g.error}</p>
                  <button className="sm" onClick={() => loadSuggestions([s], true)}>Thử lại</button>
                </section>
              )}
              {g?.status === "ok" &&
                g.rows.map((r) => (
                  <section key={r.title} className="discover-block">
                    <h2>{s.name} · {r.title}</h2>
                    <ul className="discover-row"><Cards items={r.items} pick={pick(s.id)} /></ul>
                  </section>
                ))}
            </div>
          );
        })
      )}
      {open && <StoryDetail key={open.url} {...open} onClose={() => setOpen(null)} openStory={openStory} />}
    </main>
  );
}
