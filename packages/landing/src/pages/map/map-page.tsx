/**
 * The Harness Map (/map and every place under it), a chunk of its own (see router.tsx): a prompt
 * that hands it to an Agent, the canvas with the modules, the trees and the repositories, the
 * documents of each module, and the scenarios. The address is the state (lib/map/address.ts).
 */
import { lazy, Suspense, useCallback, useEffect, useMemo } from "react";
import type { MouseEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import { hasEscLayers, useSiteLocale } from "@prismshadow/penguin-ui/site";
import { Board } from "../../components/map/board/board";
import { CopyButton } from "../../components/map/copy-button";
import { NeonBackground } from "../../components/neon-bg";
import { useDocumentMeta } from "../../lib/document-meta";
import { readAddress, siteHref, writeAddress } from "../../lib/map/address";
import { nodes } from "../../lib/map/data";
import { nearest } from "../../lib/map/links";
import { S } from "../../lib/strings";
import "../../components/map/map.css";

const Parts = lazy(() => import("../../components/map/parts"));

/** The map as one text (scripts/map-plugin.ts), on whichever host the page is read. */
const textUrl = (locale: "zh" | "en") =>
  new URL(siteHref(locale === "zh" ? "/harness-map.zh.md" : "/harness-map.md"), location.href).href;

export function MapPage() {
  const { locale } = useSiteLocale();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { id, scenario } = useMemo(() => readAddress(pathname, search), [pathname, search]);
  const chosen = useMemo(() => (id === null ? null : nearest(id)), [id]);

  const choose = useCallback(
    (place: string | null) => void navigate(writeAddress({ id: place, scenario })),
    [navigate, scenario],
  );
  const chooseScenario = useCallback(
    (name: string | null) => void navigate(writeAddress({ id, scenario: name }), { replace: true }),
    [navigate, id],
  );
  useEffect(() => {
    if (chosen === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // A dialog over the page takes the key for itself.
      if (event.key === "Escape" && !event.defaultPrevented && !hasEscLayers()) choose(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [chosen, choose]);

  const node = chosen === null ? undefined : nodes.get(chosen);
  useDocumentMeta(node ? `${node.title[locale]} | ${S.map.title}` : S.map.title, S.map.description);

  const letGo = (event: MouseEvent) => {
    if (chosen !== null && !(event.target as Element).closest("a, button")) choose(null);
  };
  const prompt = S.map.prompt.text(textUrl(locale));
  return (
    <div className="map site-ui">
      <header className="map-top">
        {/* The light the site's other pages stand in, here behind the head alone. */}
        <div className="map-ground">
          <NeonBackground />
        </div>
        <h1>{S.map.title}</h1>
        <p>{S.map.lead}</p>
        <div className="map-prompt">
          <div>
            <h2>{S.map.prompt.title}</h2>
            <CopyButton className="map-copy" label={S.map.prompt.copy} text={prompt} />
          </div>
          <pre>{prompt}</pre>
        </div>
      </header>
      <section
        id="board"
        className="map-part map-board"
        aria-label={S.map.board.title}
        onClick={letGo}
      >
        <h2 className="sr-only">{S.map.board.title}</h2>
        <Board chosen={chosen} onChoose={choose} />
      </section>
      <Suspense fallback={<div className="map-rest" />}>
        <Parts scenario={scenario} onScenario={chooseScenario} />
      </Suspense>
    </div>
  );
}
