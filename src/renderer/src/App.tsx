import { useCallback, useEffect, useState } from "react";
import type { AppState } from "../../shared/ipc";
import { api } from "./api";
import { JobsScreen } from "./JobsScreen";
import { LibraryScreen } from "./LibraryScreen";
import { PlayerProvider } from "./Player";
import { SettingsScreen } from "./SettingsScreen";
import { Setup } from "./Setup";
import { StatusBar } from "./StatusBar";
import { StoryScreen } from "./StoryScreen";
import { UiProvider } from "./ui";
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
  const refresh = useCallback(() => void api.appState().then(setState), []);
  useEffect(() => {
    refresh();
    return window.n2a.onEvent((e) => e.type === "state" && refresh());
  }, [refresh]);
  if (!state) return null;
  if (state.kind !== "ready") return <Setup state={state} onChange={refresh} />;
  const tab = screen.name === "story" ? "library" : screen.name;
  const openJob = (job: number) => setScreen({ name: "jobs", job });
  return (
    <div className="app">
      <PlayerProvider>
      <header>
        <strong>n2a</strong>
        <nav>
          <button aria-current={tab === "library"} onClick={() => setScreen({ name: "library" })}>Thư viện</button>
          <button aria-current={tab === "jobs"} onClick={() => setScreen({ name: "jobs", job: null })}>Job</button>
          <button aria-current={tab === "settings"} onClick={() => setScreen({ name: "settings" })}>Cài đặt</button>
        </nav>
      </header>
      <div className="content">
        {screen.name === "library" && <LibraryScreen open={(slug) => setScreen({ name: "story", slug })} openJob={openJob} />}
        {screen.name === "story" && <StoryScreen key={screen.slug} slug={screen.slug} back={() => setScreen({ name: "library" })} openJob={openJob} />}
        {screen.name === "jobs" && <JobsScreen selected={screen.job} select={(job) => setScreen({ name: "jobs", job })} />}
        {screen.name === "settings" && <SettingsScreen state={state} onLibraryChange={() => (setScreen({ name: "library" }), refresh())} />}
      </div>
      </PlayerProvider>
      <StatusBar go={openJob} />
    </div>
  );
}
