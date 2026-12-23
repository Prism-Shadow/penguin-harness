/**
 * The Harness Map (/map and every place under it), a chunk of its own (see router.tsx): an
 * ordinary page with one diagram for each question, and the chosen place's details beside it. The
 * address is the state (lib/map/address.ts); this component reads it, loads what it needs, and
 * turns what the reader does into addresses.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import {
  SiteSearchDialog,
  currentSearchShortcutLabel,
  useSearchHotkey,
  useSiteLocale,
} from "@prismshadow/penguin-ui/site";
import type { SiteSearchResult } from "@prismshadow/penguin-ui/site";
import type { AtlasIndex, Journey, NodeSummary } from "../../../../docs/map/src/types";
import { DetailPanel, ItemPanel } from "../../components/map/panel";
import { ExamplePanel } from "../../components/map/example-panel";
import { MapIcon } from "../../components/map/map-icon";
import { PlaceHref } from "../../components/map/place-link";
import { Legend } from "../../components/map/views/kit";
import { useView } from "../../components/map/views/registry";
import { useDocumentMeta } from "../../lib/document-meta";
import { readAddress, writeAddress } from "../../lib/map/address";
import type { Address } from "../../lib/map/address";
import { loadIndex, world } from "../../lib/map/data";
import { findPlaces, matchRanges } from "../../lib/map/search";
import { standIn, threadOf } from "../../lib/map/thread";
import { homeOf } from "../../lib/map/views/home";
import { VIEW_IDS } from "../../lib/map/views/types";
import type { ViewId } from "../../lib/map/views/types";
import { S } from "../../lib/strings";
import "../../components/map/map.css";

// Kept for the visit: switching the language remounts the page.
let index: AtlasIndex | null = null;
const shown = { planned: false };

interface PlaceResult extends SiteSearchResult {
  id: string;
}

function Tabs({ view }: { view: ViewId }) {
  const list = useRef<HTMLUListElement>(null);
  // On a phone the row is wider than the page: the open tab stands in the middle of it.
  useLayoutEffect(() => {
    const row = list.current!;
    const tab = row.querySelector<HTMLElement>("[aria-current]")!;
    row.scrollLeft = tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
  }, [view]);
  return (
    <nav className="map-tabs" aria-label={S.map.viewsLabel}>
      <ul ref={list}>
        {VIEW_IDS.map((id) => (
          <li key={id}>
            <Link
              to={writeAddress({ view: id === VIEW_IDS[0] ? null : id })}
              aria-current={id === view ? "page" : undefined}
            >
              {S.map.views[id].name}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Examples({
  journeys,
  onExample,
}: {
  journeys: readonly Journey[];
  onExample: (id: string) => void;
}) {
  const { locale } = useSiteLocale();
  return (
    <section className="map-examples">
      <h2>{S.map.example.menu}</h2>
      <ul>
        {journeys.map((journey) => (
          <li key={journey.id}>
            <button type="button" onClick={() => onExample(journey.id)}>
              <span>{journey.title[locale]}</span>
              <small>{journey.line[locale]}</small>
            </button>
          </li>
        ))}
      </ul>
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
  const journey = atlas?.journeys.find((one) => one.id === address.example);
  const step = journey ? Math.min(address.step, journey.steps.length) : 0;
  const view: ViewId = journey
    ? "architecture"
    : (address.view ?? (address.id === null ? "architecture" : homeOf({ id: address.id })));
  const open = useView(view);
  const item = address.at === null ? undefined : open?.data.items?.[address.at];
  const selected = node?.id ?? (item ? `${view}:${address.at}` : null);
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
  const drawn = useMemo(() => new Set(open?.data.places(nodes)), [open, nodes]);
  const marks = useMemo(() => {
    if (!journey) return null;
    const numbers = new Map<string, string>();
    journey.steps.forEach(({ node: id }, at) =>
      numbers.set(id, numbers.has(id) ? `${numbers.get(id)}, ${at + 1}` : `${at + 1}`),
    );
    return numbers;
  }, [journey]);

  const [planned, setPlanned] = useState(shown.planned);
  useEffect(() => {
    shown.planned = planned;
  }, [planned]);
  const later =
    [...drawn].some((id) => nodes.get(id)?.status === "planned") ||
    Object.values(open?.data.items ?? {}).some((one) => one.planned);

  // ---- where a place opens -----------------------------------------------------------------
  const goTo = useCallback((to: Partial<Address>) => void navigate(writeAddress(to)), [navigate]);
  /** In this view if it draws the place or what holds it, and in the place's home if not. */
  const hrefOf = useCallback(
    (id: string) => {
      const home = homeOf({ id });
      const here = view !== home && standIn(nodes, drawn, id) !== null;
      return writeAddress({ id, view: here ? view : null });
    },
    [nodes, drawn, view],
  );
  const clear = useCallback(
    () => goTo({ view: view === "architecture" ? null : view }),
    [goTo, view],
  );
  const onSelect = useCallback(
    (id: string | null) => {
      if (id === null) clear();
      else if (id.startsWith(`${view}:`)) goTo({ view, at: id.slice(view.length + 1) });
      else goTo({ id, view: homeOf({ id }) === view ? null : view });
    },
    [clear, goTo, view],
  );
  const toStep = (id: string, next: number) => {
    const journeyNext = atlas!.journeys.find((one) => one.id === id)!;
    goTo({ id: journeyNext.steps[next - 1]!.node, example: id, step: next });
  };

  // ---- keeping the choice in sight ---------------------------------------------------------
  const stage = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [side, setSide] = useState<"left" | "right">("right");
  const lastView = useRef(view);
  useEffect(() => {
    if (lastView.current !== view) window.scrollTo(0, 0);
    lastView.current = view;
  }, [view]);
  useEffect(() => {
    const root = stage.current;
    if (selected === null || !open || !root) return;
    const reveal = () => {
      // The chosen box, or where a place stands for several (a stage of a Task), the last of them.
      const box =
        root.querySelector<HTMLElement>('.mv [aria-pressed="true"]') ??
        [...root.querySelectorAll<HTMLElement>('.mv [data-state="near"][data-box]')].pop();
      if (!box) return;
      box.scrollIntoView({ block: "nearest", behavior: "smooth" });
      // Where the panel lies over the diagram, it takes the side the box is not on.
      const { left, right } = box.getBoundingClientRect();
      setSide((left + right) / 2 > window.innerWidth * 0.6 ? "left" : "right");
    };
    // What a view loads later may push the box away again, until the reader moves the page.
    const observer = new ResizeObserver(reveal);
    observer.observe(root);
    const stop = () => observer.disconnect();
    const moves = ["wheel", "touchmove", "pointerdown", "keydown"] as const;
    for (const move of moves) window.addEventListener(move, stop, { passive: true });
    return () => {
      stop();
      for (const move of moves) window.removeEventListener(move, stop);
    };
  }, [selected, open, atlas]);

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
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) clear();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [selected, searching, clear]);
  const onStageClick = (event: MouseEvent) => {
    const on = event.target as Element;
    if (selected !== null && !on.closest("a, button, input, label, summary, code, pre")) clear();
  };

  const home = node ? homeOf(node) : view;
  const examples = <Examples journeys={atlas?.journeys ?? []} onExample={(id) => toStep(id, 1)} />;
  const legend = open?.data.legend && (
    <section className="map-colours">
      <h2>{S.map.legend}</h2>
      <Legend tones={open.data.legend} />
    </section>
  );
  return (
    <PlaceHref.Provider value={hrefOf}>
      <div className="map site-ui">
        <header className="map-top">
          <h1>{S.map.title}</h1>
          <p>{S.map.lead}</p>
          <button type="button" className="map-search" onClick={openSearch}>
            <MapIcon name="search" />
            <span>{S.map.search.button}</span>
            <kbd>{currentSearchShortcutLabel()}</kbd>
          </button>
          {/* On a narrow page the examples are under the diagram, out of sight. */}
          <button
            type="button"
            className="map-examples-button"
            onClick={() => {
              if (selected !== null) clear();
              requestAnimationFrame(() =>
                panel.current?.scrollIntoView({ block: "center", behavior: "smooth" }),
              );
            }}
          >
            {S.map.example.menu}
          </button>
        </header>
        <Tabs view={view} />
        <div className="map-body" data-panel={selected === null ? undefined : ""}>
          <div ref={stage} className="map-stage" onClick={onStageClick}>
            <div className="map-says">
              <p>{S.map.views[view].line}</p>
              {later && (
                <label>
                  <input
                    type="checkbox"
                    checked={planned}
                    onChange={(event) => setPlanned(event.target.checked)}
                  />
                  {S.map.planned}
                </label>
              )}
            </div>
            {open && (
              <open.View
                nodes={nodes}
                index={atlas}
                budgets={world.budgets}
                selected={selected}
                onSelect={onSelect}
                // A planned place that is chosen shows, whatever the box says.
                planned={planned || node?.status === "planned" || item?.planned === true}
                marks={marks}
              />
            )}
          </div>
          <div className="map-side" data-side={side}>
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
                  elsewhere={
                    home === view
                      ? null
                      : { name: S.map.views[home].name, href: writeAddress({ id: node.id }) }
                  }
                  onClose={clear}
                />
              ) : item ? (
                <ItemPanel
                  key={selected}
                  item={item}
                  view={S.map.views[view].name}
                  nodes={nodes}
                  locale={locale}
                  onClose={clear}
                />
              ) : (
                <div className="map-start">
                  {examples}
                  {legend}
                </div>
              )}
            </aside>
          </div>
        </div>
        <SiteSearchDialog<PlaceResult>
          open={searching}
          onClose={() => setSearching(false)}
          returnFocusRef={returnFocus}
          search={search}
          highlight={matchRanges}
          onSelect={({ id }) => goTo({ id })}
          labels={S.map.search}
        />
      </div>
    </PlaceHref.Provider>
  );
}
