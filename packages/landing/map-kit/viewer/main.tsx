/** The page of a reader's project: the parts of the Harness Map, with a bar of its own. */
import { StrictMode, useEffect, useState } from "react";
import type { MouseEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  SiteLocaleProvider,
  SiteLocaleScope,
  SiteSegmented,
  SiteThemeProvider,
  SiteThemeToggle,
  useSiteLocale,
  useSiteTheme,
} from "@prismshadow/penguin-ui/site";
import { Board } from "../../src/components/map/board/board";
import Parts from "../../src/components/map/parts";
import { NeonBackground } from "../../src/components/neon-bg";
import { page } from "./page-data";
import { S, setLocale } from "./strings";
import "./viewer.css";
import "../../src/components/map/map.css";

const MAP = "https://penguin.ooo/map/";

function Bar() {
  const { locale, setLang } = useSiteLocale();
  const { mode, setMode } = useSiteTheme();
  const { bar } = S.map.here;
  const { name, url } = page.project;
  return (
    <header className="site-ui site-ui-header ui-glass">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 sm:px-6">
        {url === null ? (
          <strong className="font-semibold">{name}</strong>
        ) : (
          <a className="font-semibold" href={url} target="_blank" rel="noreferrer">
            {name}
          </a>
        )}
        <div className="ml-auto flex items-center gap-1">
          {page.languages.length > 1 && (
            <SiteSegmented
              role="radiogroup"
              label={bar.language}
              options={page.languages.map((id) => ({ id, label: bar[id] }))}
              value={locale}
              onChange={setLang}
            />
          )}
          <SiteThemeToggle
            mode={mode}
            onChange={setMode}
            labels={{ label: bar.theme, light: bar.light, dark: bar.dark, system: bar.system }}
          />
        </div>
      </div>
    </header>
  );
}

/** The scenario that the address names, behind its `#`. */
const named = () => new URLSearchParams(location.hash.slice(1)).get("scenario");

function Page() {
  const [chosen, choose] = useState<string | null>(null);
  const [scenario, setScenario] = useState(named);
  const { title, lead, board, here } = S.map;
  const { commit, date, files } = page.measured;
  const tokens = page.canvas.legends.some(({ encoding }) => encoding !== undefined);
  useEffect(() => {
    document.title = title;
  }, [title]);
  const letGo = (event: MouseEvent) => {
    if (chosen !== null && !(event.target as Element).closest("a, button")) choose(null);
  };
  return (
    <main className="map site-ui">
      <header className="map-top">
        <div className="map-ground">
          <NeonBackground />
        </div>
        <h1>{title}</h1>
        <p>{lead}</p>
      </header>
      <section id="board" className="map-part map-board" aria-label={board.title} onClick={letGo}>
        <h2 className="sr-only">{board.title}</h2>
        <Board chosen={chosen} onChoose={choose} />
      </section>
      <Parts
        scenario={scenario}
        onScenario={(name) => {
          history.replaceState(null, "", `#scenario=${encodeURIComponent(name)}`);
          setScenario(name);
        }}
      />
      <footer className="mk-foot">
        {here.measured(files.toLocaleString("en-US"), tokens, date, commit?.slice(0, 7) ?? "")}{" "}
        <a href={MAP} target="_blank" rel="noreferrer">
          {here.madeWith}
        </a>
      </footer>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SiteLocaleProvider
      onLocale={setLocale}
      only={page.languages.length === 1 ? page.languages[0] : undefined}
    >
      <SiteThemeProvider>
        <SiteLocaleScope>
          <div className="relative isolate">
            <Bar />
            <Page />
          </div>
        </SiteLocaleScope>
      </SiteThemeProvider>
    </SiteLocaleProvider>
  </StrictMode>,
);
