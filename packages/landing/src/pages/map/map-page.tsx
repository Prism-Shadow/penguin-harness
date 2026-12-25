/**
 * The Harness Map (/map and every place under it), a chunk of its own (see router.tsx): one page
 * of trees and drawings, and the chosen place's details over the side it leaves free. The address
 * is the state (lib/map/address.ts); this component reads it, loads what it needs, and turns what
 * the reader does into addresses.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import {
  SiteSearchButton,
  SiteSearchDialog,
  currentSearchShortcutLabel,
  useSearchHotkey,
  useSiteLocale,
} from "@prismshadow/penguin-ui/site";
import type { SiteSearchResult } from "@prismshadow/penguin-ui/site";
import type { AtlasIndex } from "../../../../docs/map/src/types";
import { CopyButton } from "../../components/map/copy-button";
import { Drawer } from "../../components/map/drawer";
import { ExamplePanel } from "../../components/map/example-panel";
import { Features } from "../../components/map/features/features";
import { Know } from "../../components/map/know";
import { DetailPanel, ItemPanel } from "../../components/map/panel";
import { Runs } from "../../components/map/runs/runs";
import { MapStateContext } from "../../components/map/state";
import type { MapState } from "../../components/map/state";
import { Structure } from "../../components/map/structure/structure";
import { TakePart } from "../../components/map/take-part/take-part";
import { NeonBackground } from "../../components/neon-bg";
import { useDocumentMeta } from "../../lib/document-meta";
import { readAddress, writeAddress } from "../../lib/map/address";
import { loadIndex, world } from "../../lib/map/data";
import { MAP_ITEMS } from "../../lib/map/items";
import { findPlaces, matchRanges } from "../../lib/map/search";
import { threadOf } from "../../lib/map/thread";
import { S } from "../../lib/strings";
import "../../components/map/map.css";

// Kept for the visit: switching the language remounts the page.
let index: AtlasIndex | null = null;

interface PlaceResult extends SiteSearchResult {
  id: string;
}

type PartName = "features" | "runs" | "structure" | "takePart" | "know";

function Part({ name, children }: { name: PartName; children: ReactNode }) {
  const { title, line } = S.map[name];
  return (
    <section id={name} className="map-part" aria-labelledby={`map-${name}`}>
      <header>
        <h2 id={`map-${name}`}>{title}</h2>
        <p>{line}</p>
      </header>
      {children}
    </section>
  );
}

export function MapPage() {
  const { locale } = useSiteLocale();
  const location = useLocation();
  const navigate = useNavigate();
  const address = useMemo(
    () => readAddress(location.pathname, location.search),
    [location.pathname, location.search],
  );

  const [atlas, setAtlas] = useState(index);
  useEffect(() => {
    if (atlas) return;
    // A chunk that fails to load reloads the page (main.tsx): nothing to handle here.
    loadIndex().then(
      (loaded) => setAtlas((index = loaded)),
      () => undefined,
    );
  }, [atlas]);
  const nodes = useMemo(
    () => new Map((atlas?.nodes ?? world.nodes).map((node) => [node.id, node])),
    [atlas],
  );

  // ---- what the address names --------------------------------------------------------------
  const node = address.id === null ? undefined : nodes.get(address.id);
  const item = address.at === null ? undefined : MAP_ITEMS[address.at];
  const journey = atlas?.journeys.find((one) => one.id === address.example);
  const step = journey ? Math.min(address.step, journey.steps.length) : 0;
  const selected = node?.id ?? (item ? address.at : null);
  useEffect(() => {
    if (!atlas || address.id === null || node) return;
    // A place that has gone: the nearest one its address still names.
    let id = address.id;
    while (id.includes("/") && !nodes.has(id)) id = id.slice(0, id.lastIndexOf("/"));
    void navigate(writeAddress({ id: nodes.has(id) ? id : null }), { replace: true });
  }, [atlas, address.id, node, nodes, navigate]);
  const thread = useMemo(
    () => (node ? threadOf(node.id, nodes, atlas?.edges ?? []) : new Set<string>()),
    [atlas, node, nodes],
  );

  const goTo = useCallback((to: string) => void navigate(to), [navigate]);
  const clear = useCallback(() => goTo(writeAddress({})), [goTo]);
  const choose = useCallback(
    (id: string | null) =>
      goTo(writeAddress(id === null ? {} : id in MAP_ITEMS ? { at: id } : { id })),
    [goTo],
  );
  const toStep = (id: string, next: number) => {
    const { steps } = atlas!.journeys.find((one) => one.id === id)!;
    goTo(writeAddress({ id: steps[next - 1]!.node, example: id, step: next }));
  };
  const state = useMemo((): MapState => {
    const marks = new Map<string, string>();
    journey?.steps.forEach(({ node: id }, at) =>
      marks.set(id, marks.has(id) ? `${marks.get(id)}, ${at + 1}` : `${at + 1}`),
    );
    return {
      nodes,
      selected,
      toggle: (id) => choose(id === selected ? null : id),
      marks: journey ? marks : null,
    };
  }, [nodes, selected, choose, journey]);

  // ---- keeping the choice in sight ---------------------------------------------------------
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected === null) return;
    const reveal = () => {
      const boxes = [
        ...root.current!.querySelectorAll<HTMLElement>('[aria-pressed="true"]'),
      ].filter((box) => box.getClientRects().length > 0);
      const seen = boxes.some((box) => {
        const { top, bottom } = box.getBoundingClientRect();
        return top >= 64 && bottom <= window.innerHeight;
      });
      if (!seen) boxes[0]?.scrollIntoView({ block: "center", behavior: "smooth" });
    };
    // What a part loads later may push the box away again, until the reader moves the page.
    const observer = new ResizeObserver(reveal);
    observer.observe(root.current!);
    const stop = () => observer.disconnect();
    const moves = ["wheel", "touchmove", "pointerdown", "keydown"] as const;
    for (const move of moves) window.addEventListener(move, stop, { passive: true });
    return () => {
      stop();
      for (const move of moves) window.removeEventListener(move, stop);
    };
  }, [selected, atlas]);

  // ---- search ------------------------------------------------------------------------------
  const [searching, setSearching] = useState(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  const openSearch = useCallback(() => {
    returnFocus.current = document.activeElement as HTMLElement | null;
    setSearching(true);
  }, []);
  useSearchHotkey(searching, openSearch);
  const search = useCallback(
    (query: string): PlaceResult[] =>
      findPlaces(nodes, query).map(({ id }) => {
        const found = nodes.get(id)!;
        const holders: string[] = [];
        for (let at = found.parent; at !== null; at = nodes.get(at)?.parent ?? null)
          holders.unshift(nodes.get(at)?.title[locale] ?? at);
        return {
          key: id,
          id,
          title: found.title[locale],
          context: holders.join(" / "),
          snippet: found.line[locale],
        };
      }),
    [nodes, locale],
  );

  useDocumentMeta(
    node ? `${node.title[locale]} | ${S.map.title}` : S.map.title,
    node ? node.line[locale] : S.map.description,
  );

  const onClick = (event: MouseEvent) => {
    const on = event.target as Element;
    if (
      selected !== null &&
      !on.closest("a, button, input, label, summary, code, pre, aside, [role=dialog]")
    )
      clear();
  };

  return (
    <MapStateContext.Provider value={state}>
      <div ref={root} className="map site-ui" onClick={onClick}>
        <header className="map-top">
          {/* The light the site's other pages stand in, here behind the head alone. */}
          <div className="map-ground">
            <NeonBackground />
          </div>
          <h1>{S.map.title}</h1>
          <div className="map-tools">
            <SiteSearchButton
              label={S.map.search.button}
              shortcut={currentSearchShortcutLabel()}
              onOpen={openSearch}
            />
            <CopyButton
              className="map-copy"
              label={S.map.setup}
              text={atlas?.repositories?.setupPrompt[locale] ?? null}
            />
            <Link className="map-download" to="/download/">
              {S.map.download}
            </Link>
          </div>
          <p>{S.map.lead}</p>
        </header>
        <Part name="features">
          <Features journeys={atlas?.journeys ?? []} onExample={(id) => toStep(id, 1)} />
        </Part>
        <Part name="runs">
          <Runs nodes={nodes} selected={selected} onSelect={choose} />
        </Part>
        <Part name="structure">
          <Structure repositories={atlas?.repositories ?? null} />
        </Part>
        <Part name="takePart">
          <TakePart
            guide={atlas?.guide ?? []}
            prompt={atlas?.repositories?.setupPrompt[locale] ?? null}
          />
        </Part>
        <Part name="know">
          <Know />
        </Part>
        {selected !== null && (
          <Drawer escape={!searching} onClose={clear}>
            {journey ? (
              <ExamplePanel
                journey={journey}
                step={step}
                nodes={nodes}
                locale={locale}
                onStep={(next) => toStep(journey.id, next)}
                onClose={clear}
              />
            ) : node ? (
              <DetailPanel
                key={node.id}
                node={node}
                nodes={nodes}
                thread={thread}
                locale={locale}
                onClose={clear}
              />
            ) : (
              <ItemPanel
                key={selected}
                item={item!}
                kind={S.map.item[selected.split(":")[0] as keyof typeof S.map.item]}
                nodes={nodes}
                locale={locale}
                onClose={clear}
              />
            )}
          </Drawer>
        )}
        <SiteSearchDialog<PlaceResult>
          open={searching}
          onClose={() => setSearching(false)}
          returnFocusRef={returnFocus}
          search={search}
          highlight={matchRanges}
          onSelect={({ id }) => goTo(writeAddress({ id }))}
          labels={S.map.search}
        />
      </div>
    </MapStateContext.Provider>
  );
}
