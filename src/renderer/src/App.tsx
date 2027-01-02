import { useCallback, useEffect, useRef, useState } from "react";
import type { AppState } from "../../shared/ipc";
import { api } from "./api";
import { AssetsScreen } from "./AssetsScreen";
import { DiscoverScreen } from "./DiscoverScreen";
import { JobsScreen } from "./JobsScreen";
import { MenuProvider } from "./menu";
import { LibraryScreen } from "./LibraryScreen";
import { SettingsScreen } from "./SettingsScreen";
import { Setup } from "./Setup";
import { Sidebar } from "./Sidebar";
import { FIRST_VIEW, StoryScreen, type StoryViewState } from "./StoryScreen";
import { UpdateBanner } from "./UpdateBanner";
import { reportScreen } from "./report";
import { leave, UiProvider, useUi } from "./ui";
import "./styles.css";

type Screen = { name: "library" } | { name: "discover" } | { name: "story"; slug: string } | { name: "jobs"; job: number | null } | { name: "assets" } | { name: "settings"; section?: string; source?: string };

export function App() {
  return (
    <UiProvider>
      <Shell />
    </UiProvider>
  );
}

function Shell() {
  const [state, setState] = useState<AppState>();
  const [screen, setScreen] = useState<Screen>({ name: "library" });
  const { notify } = useUi();
  // Filter, page and page size of each story, remembered while the app is open.
  const views = useRef(new Map<string, StoryViewState>());
  const [, redraw] = useState(0);
  const refresh = useCallback(() => void api.appState().then(setState), []);
  useEffect(() => {
    refresh();
    return window.n2a.onEvent((e) => e.type === "state" && refresh());
  }, [refresh]);
  useEffect(
    () =>
      window.n2a.onEvent((e) => {
        if (e.type !== "worker-error") return;
        notify(
          e.paused ? `Hàng chờ đã tự dừng sau ${e.failures} lần lỗi: ${e.message}` : `Tiến trình nền gặp lỗi (lần ${e.failures}): ${e.message}`,
          "error",
        );
      }),
    [notify],
  );
  const kind = state?.kind;
  const name = kind === undefined ? undefined : kind !== "ready" ? "setup" : screen.name;
  const slug = screen.name === "story" ? screen.slug : undefined;
  const job = screen.name === "jobs" && screen.job !== null ? screen.job : undefined;
  useEffect(() => {
    if (name === undefined) return;
    reportScreen({ name, ...(name === "story" && slug !== undefined ? { slug } : {}), ...(name === "jobs" && job !== undefined ? { job } : {}) });
  }, [name, slug, job]);
  if (!state) return null;
  if (state.kind !== "ready") return (
    <>
      <UpdateBanner />
      <Setup state={state} onChange={refresh} />
    </>
  );
  const tab = screen.name === "story" ? "library" : screen.name;
  const openJob = (job: number) => setScreen({ name: "jobs", job });
  // "Tự chỉnh…" of a stopped source: Settings, at that source's limits; "Chọn proxy khác": the proxy list.
  const openSourceSettings = (source: string, section: "set-sources" | "set-proxy" = "set-sources") => leave(() => setScreen({ name: "settings", section, source }));
  return (
    <MenuProvider>
      <Sidebar tab={tab} go={(t) => leave(() => setScreen(t === "jobs" ? { name: "jobs", job: null } : t === "library" ? { name: "library" } : t === "discover" ? { name: "discover" } : t === "assets" ? { name: "assets" } : { name: "settings" }))} openJob={(job) => leave(() => openJob(job))} />
      <div className="content-col">
        <UpdateBanner />
        <div className="content">
          {screen.name === "library" && <LibraryScreen open={(slug) => setScreen({ name: "story", slug })} openJob={openJob} openSourceSettings={openSourceSettings} />}
          {screen.name === "discover" && <DiscoverScreen openStory={(slug) => setScreen({ name: "story", slug })} />}
          {screen.name === "story" && (
            <StoryScreen
              key={screen.slug}
              slug={screen.slug}
              view={views.current.get(screen.slug) ?? FIRST_VIEW}
              setView={(v) => (views.current.set(screen.slug, v), redraw((n) => n + 1))}
              back={() => setScreen({ name: "library" })}
              openJob={openJob}
              openTextSettings={(section = "set-text") => setScreen({ name: "settings", section })}
              openSourceSettings={openSourceSettings}
            />
          )}
          {screen.name === "jobs" && <JobsScreen selected={screen.job} select={(job) => setScreen({ name: "jobs", job })} openStory={(slug) => setScreen({ name: "story", slug })} />}
          {screen.name === "assets" && <AssetsScreen />}
          {screen.name === "settings" && <SettingsScreen key={`${screen.section ?? ""}:${screen.source ?? ""}`} section={screen.section} source={screen.source} state={state} onLibraryChange={() => (views.current.clear(), setScreen({ name: "library" }), refresh())} />}
        </div>
      </div>
    </MenuProvider>
  );
}
