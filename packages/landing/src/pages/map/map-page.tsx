/**
 * The Harness Map (/map and every place under it), a chunk of its own (see router.tsx): one page
 * of trees and drawings, and the chosen place's details over the side it leaves free. The address
 * is the state (lib/map/address.ts); this component reads it, loads what it needs, and turns what
 * the reader does into addresses.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import {
  SiteSearchDialog,
  currentSearchShortcutLabel,
  useSearchHotkey,
  useSiteLocale,
} from "@prismshadow/penguin-ui/site";
import type { SiteSearchResult } from "@prismshadow/penguin-ui/site";
import type { AtlasIndex } from "../../../../docs/map/src/types";
import { CopyButton } from "../../components/map/copy-button";
import { ExamplePanel } from "../../components/map/example-panel";
import { Know } from "../../components/map/know";
import { MapIcon } from "../../components/map/map-icon";
import { DetailPanel, ItemPanel } from "../../components/map/panel";
import { Repositories } from "../../components/map/repositories";
import { Runs } from "../../components/map/runs";
import { SkillGuide } from "../../components/map/skill-guide";
import { MapStateContext } from "../../components/map/state";
import type { MapState } from "../../components/map/state";
import { Trees, TreesLegend } from "../../components/map/trees/trees";
import { useDocumentMeta } from "../../lib/document-meta";
import { readAddress, writeAddress } from "../../lib/map/address";
import { loadIndex, world } from "../../lib/map/data";
import { MAP_ITEMS } from "../../lib/map/items";
import { roomFor } from "../../lib/map/room";
import { findPlaces, matchRanges } from "../../lib/map/search";
import { threadOf } from "../../lib/map/thread";
import { S } from "../../lib/strings";
import "../../components/map/map.css";

// Kept for the visit: switching the language remounts the page.
let index: AtlasIndex | null = null;

interface PlaceResult extends SiteSearchResult {
  id: string;
}

function Part({ name, children }: { name: keyof typeof S.map.parts; children: ReactNode }) {
  const { title, line } = S.map.parts[name];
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

/** The panel's width: as wide as the column it lies over where it can, so no names are cut. */
const NARROW = 352;
const WIDE = 456;

/** Lays the panel where it hides nothing that belongs to the choice, below the title line. */
function placePanel(root: HTMLElement, panel: HTMLElement) {
  const marked = [
    ...root.querySelectorAll<HTMLElement>(
      '[data-state="on"], [data-state="near"], [aria-pressed="true"]',
    ),
  ]
    .filter((one) => !one.closest("svg") && !panel.contains(one))
    .map((one) => one.getBoundingClientRect())
    .filter(({ width }) => width > 0);
  const page = root.getBoundingClientRect();
  const origin = panel.parentElement!.getBoundingClientRect().top;
  const title = root.querySelector(".map-top")!.getBoundingClientRect().bottom;
  const { side, top, height } = roomFor(
    marked,
    {
      left: page.left,
      right: page.right,
      top: Math.max(origin + 8, title),
      bottom: window.innerHeight - 16,
    },
    WIDE,
  );
  const columns = [...root.querySelectorAll(".wt-column")];
  const column = columns.at(side === "left" ? 0 : -1)!.getBoundingClientRect().width + 8;
  root.dataset.panel = side;
  panel.style.setProperty("--panel-width", `${Math.min(WIDE, Math.max(NARROW, column))}px`);
  panel.style.setProperty("--panel-top", `${top - origin}px`);
  panel.style.setProperty("--panel-room", `${height}px`);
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
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (selected !== null) placePanel(root.current!, panel.current!);
  }, [selected, atlas]);
  useEffect(() => {
    if (selected === null) return;
    const place = () => placePanel(root.current!, panel.current!);
    const reveal = () => {
      const boxes = [
        ...root.current!.querySelectorAll<HTMLElement>('[aria-pressed="true"]'),
      ].filter((box) => box.getClientRects().length > 0);
      const sheet = window.innerWidth < 768;
      const floor = sheet ? panel.current!.getBoundingClientRect().top : window.innerHeight;
      const seen = boxes.some((box) => {
        const { top, bottom } = box.getBoundingClientRect();
        return top >= 64 && bottom <= floor;
      });
      if (!seen)
        boxes[0]?.scrollIntoView({ block: sheet ? "start" : "center", behavior: "smooth" });
      place();
    };
    // What a part loads later may push the box away again, until the reader moves the page.
    const observer = new ResizeObserver(reveal);
    observer.observe(root.current!);
    const stop = () => {
      observer.disconnect();
      window.removeEventListener("scrollend", place);
    };
    window.addEventListener("scrollend", place);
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

  useEffect(() => {
    if (selected === null || searching) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) clear();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [selected, searching, clear]);
  const onClick = (event: MouseEvent) => {
    const on = event.target as Element;
    if (selected !== null && !on.closest("a, button, input, label, summary, code, pre, aside"))
      clear();
  };

  return (
    <MapStateContext.Provider value={state}>
      <div ref={root} className="map site-ui" onClick={onClick}>
        {selected !== null && (
          <div className="map-side">
            <aside ref={panel} className="map-panel" aria-label={S.map.panel.label}>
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
            </aside>
          </div>
        )}
        <header className="map-top">
          <h1>{S.map.title}</h1>
          <p>{S.map.lead}</p>
          <button type="button" className="map-search" onClick={openSearch}>
            <MapIcon name="search" />
            <span>{S.map.search.button}</span>
            <kbd>{currentSearchShortcutLabel()}</kbd>
          </button>
          <CopyButton
            className="map-copy"
            label={S.map.setup}
            text={atlas?.repositories?.setupPrompt[locale] ?? null}
          />
        </header>
        <Trees />
        <footer className="map-foot">
          <TreesLegend />
          {atlas && atlas.journeys.length > 0 && (
            <p>
              {S.map.example.menu}
              {atlas.journeys.map((one) => (
                <button
                  key={one.id}
                  type="button"
                  title={one.line[locale]}
                  onClick={() => toStep(one.id, 1)}
                >
                  {one.title[locale]}
                </button>
              ))}
            </p>
          )}
        </footer>
        <Part name="runs">
          <Runs nodes={nodes} selected={selected} onSelect={choose} />
        </Part>
        {atlas?.repositories && (
          <Part name="repos">
            <Repositories data={atlas.repositories} />
          </Part>
        )}
        {atlas && atlas.guide.length > 0 && (
          <Part name="skills">
            <SkillGuide guide={atlas.guide} />
          </Part>
        )}
        <Part name="know">
          <Know />
        </Part>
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
