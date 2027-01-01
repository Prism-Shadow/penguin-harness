/**
 * The Harness Map (/map and every place under it), a chunk of its own (see router.tsx): a prompt
 * that hands it to an Agent, the canvas with the modules, the trees and the repositories, the
 * scenarios, and the documents of each module.
 */
import { lazy, Suspense, useState } from "react";
import type { MouseEvent } from "react";
import { useLocation, useSearchParams } from "react-router";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { Board } from "../../components/map/board/board";
import { Prompts } from "../../components/map/prompt";
import { NeonBackground } from "../../components/neon-bg";
import { useDocumentMeta } from "../../lib/document-meta";
import { placeOf, scenarioOf, siteHref } from "../../lib/map/address";
import { links } from "../../lib/map/links";
import { S } from "../../lib/strings";
import "../../components/map/map.css";

const Parts = lazy(() => import("../../components/map/parts"));

/** The map as one text (scripts/map-plugin.ts), on whichever host the page is read. */
const textUrl = (locale: "zh" | "en") =>
  new URL(siteHref(locale === "zh" ? "/harness-map.zh.md" : "/harness-map.md"), location.href).href;

/** What an Agent follows to make a map like this of another project (map-kit/). */
const guideUrl = (locale: "zh" | "en") =>
  new URL(siteHref(`/map-kit/guide.${locale === "zh" ? "zh.md" : "md"}`), location.href).href;

export function MapPage() {
  const { locale } = useSiteLocale();
  const { pathname } = useLocation();
  const [search, setSearch] = useSearchParams();
  const place = placeOf(pathname);
  // An address may name what is lit at first; what is lit then never writes one.
  const [chosen, choose] = useState(() => (links.lit(place) ? place : null));
  const scenario = search.get("scenario") ?? scenarioOf(place);
  const chooseScenario = (name: string) =>
    setSearch({ scenario: name }, { replace: true, preventScrollReset: true });
  useDocumentMeta(S.map.title, S.map.description);

  const letGo = (event: MouseEvent) => {
    if (chosen !== null && !(event.target as Element).closest("a, button")) choose(null);
  };
  return (
    <div className="map site-ui">
      <header className="map-top">
        {/* The light the site's other pages stand in, here behind the head alone. */}
        <div className="map-ground">
          <NeonBackground />
        </div>
        <h1>{S.map.title}</h1>
        <p>{S.map.lead}</p>
        <Prompts
          of={[
            { ...S.map.prompt, text: S.map.prompt.text(textUrl(locale)) },
            { ...S.map.replicate, text: S.map.replicate.text(guideUrl(locale)) },
          ]}
        />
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
