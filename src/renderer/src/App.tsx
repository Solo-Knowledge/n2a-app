import { useCallback, useEffect, useState } from "react";
import type { AppState } from "../../shared/ipc";
import { api } from "./api";
import { JobsScreen } from "./JobsScreen";
import { LibraryScreen } from "./LibraryScreen";
import { SettingsScreen } from "./SettingsScreen";
import { Setup } from "./Setup";
import { Sidebar } from "./Sidebar";
import { StoryScreen } from "./StoryScreen";
import { UiProvider, useUi } from "./ui";
import "./styles.css";

type Screen = { name: "library" } | { name: "story"; slug: string } | { name: "jobs"; job: number | null } | { name: "settings" };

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
  // A one-time message a migration left in the library (e.g. stories moved off Azure/Google/OpenAI): shown once.
  const readyPath = state?.kind === "ready" ? state.path : null;
  useEffect(() => {
    if (readyPath) api.takeNotice().then((n) => n && notify(n, "warn"), () => {});
  }, [readyPath, notify]);
  if (!state) return null;
  if (state.kind !== "ready") return <Setup state={state} onChange={refresh} />;
  const tab = screen.name === "story" ? "library" : screen.name;
  const openJob = (job: number) => setScreen({ name: "jobs", job });
  return (
    <div className="app">
      <Sidebar tab={tab} go={(t) => setScreen(t === "jobs" ? { name: "jobs", job: null } : t === "library" ? { name: "library" } : { name: "settings" })} openJob={openJob} />
      <div className="content">
        {screen.name === "library" && <LibraryScreen open={(slug) => setScreen({ name: "story", slug })} openJob={openJob} />}
        {screen.name === "story" && <StoryScreen key={screen.slug} slug={screen.slug} back={() => setScreen({ name: "library" })} openJob={openJob} />}
        {screen.name === "jobs" && <JobsScreen selected={screen.job} select={(job) => setScreen({ name: "jobs", job })} />}
        {screen.name === "settings" && <SettingsScreen state={state} onLibraryChange={() => (setScreen({ name: "library" }), refresh())} />}
      </div>
    </div>
  );
}
