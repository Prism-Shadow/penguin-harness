/**
 * The Harness Map (/map and every place under it), a chunk of its own (see router.tsx). The
 * address is the state (lib/map/address.ts); this component reads it, loads what it needs, and
 * turns what the reader does on the canvas, in the panel and in the search into addresses.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { NavigationType, useLocation, useNavigate, useNavigationType } from "react-router";
import {
  SiteSearchDialog,
  currentSearchShortcutLabel,
  useSearchHotkey,
  useSiteLocale,
} from "@prismshadow/penguin-ui/site";
import type { SiteSearchResult } from "@prismshadow/penguin-ui/site";
import type { AtlasIndex, NodeSummary } from "../../../../docs/map/src/types";
import { DetailPanel } from "../../components/map/panel";
import { ExamplePanel } from "../../components/map/example-panel";
import { MapCanvas } from "../../components/map/map-canvas";
import type { MapCanvasHandle, Target } from "../../components/map/map-canvas";
import { MapIcon } from "../../components/map/map-icon";
import { Outline } from "../../components/map/outline";
import { Toolbar } from "../../components/map/toolbar";
import { useDocumentMeta } from "../../lib/document-meta";
import { readAddress, writeAddress } from "../../lib/map/address";
import type { Address } from "../../lib/map/address";
import { cardsOf } from "../../lib/map/cards";
import { loadIndex, world } from "../../lib/map/data";
import type { Camera, Rect } from "../../lib/map/geometry";
import { layOut } from "../../lib/map/layout";
import { besidePanel, planFor } from "../../lib/map/plan";
import { findPlaces, matchRanges } from "../../lib/map/search";
import { threadOf } from "../../lib/map/thread";
import { S } from "../../lib/strings";
import "../../components/map/map.css";

// Kept for the visit: switching the language remounts the page, and must not move the map.
let index: AtlasIndex | null = null;
const cameras = new Map<string, Camera>();
const shown = { planned: false, size: false, view: null as "map" | "outline" | null };

/** History state of a move the reader made on the canvas: the map is already where it should be. */
const STAY = { mapStay: true };
const stays = (state: unknown) => (state as { mapStay?: boolean } | null)?.mapStay === true;

interface PlaceResult extends SiteSearchResult {
  id: string;
}

const isArea = (node: NodeSummary | undefined) => node?.kind === "region" || node?.kind === "group";

export function MapPage() {
  const { locale } = useSiteLocale();
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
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

  const [planned, setPlanned] = useState(shown.planned);
  const [size, setSize] = useState(shown.size);
  const [chosenView, setChosenView] = useState(shown.view);
  useEffect(() => {
    Object.assign(shown, { planned, size, view: chosenView });
  }, [planned, size, chosenView]);

  // ---- the stage ---------------------------------------------------------------------------
  const bodyRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<Rect | null>(null);
  useEffect(() => {
    const body = bodyRef.current!;
    const read = () => {
      const { clientWidth: w, clientHeight: h } = body;
      setView((now) => (now?.w === w && now.h === h ? now : { x: 0, y: 0, w, h }));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(body);
    return () => observer.disconnect();
  }, []);
  const viewMode = chosenView ?? (view !== null && view.w < 640 ? "outline" : "map");
  const node = address.id === null ? undefined : nodes.get(address.id);
  // A planned place that is chosen shows, whatever the switch says.
  const showPlanned = planned || node?.status === "planned";
  const cards = useMemo(() => cardsOf([...nodes.values()], atlas?.edges ?? []), [nodes, atlas]);
  const layout = useMemo(() => {
    if (!view) return null;
    const drawn = [...nodes.values()].filter((one) => showPlanned || one.status !== "planned");
    return layOut(drawn, planFor(view.w), view, cards);
  }, [nodes, cards, view, showPlanned]);

  // ---- what the address names --------------------------------------------------------------
  const journey = atlas?.journeys.find((one) => one.id === address.example);
  const step = journey ? Math.min(address.step, journey.steps.length) : 0;
  useEffect(() => {
    if (!atlas || address.id === null || node) return;
    // A place that has gone: the nearest one its address still names.
    let id = address.id;
    while (id.includes("/") && !nodes.has(id)) id = id.slice(0, id.lastIndexOf("/"));
    void navigate(writeAddress({ id: nodes.has(id) ? id : null }), { replace: true });
  }, [atlas, address.id, node, nodes, navigate]);

  const [where, setWhere] = useState<string | null>(null);
  const [about, setAbout] = useState(false);
  useEffect(() => setAbout(false), [address.id]);
  const chosen = node !== undefined && !isArea(node) && !journey;
  const framing = !chosen || address.inside;
  const panel = journey ? "example" : node && (chosen || about) ? "detail" : null;
  const thread = useMemo(
    () => (chosen && atlas ? threadOf(node!.id, nodes, atlas.edges) : null),
    [chosen, atlas, node, nodes],
  );

  const area = useMemo<Rect | null>(() => {
    if (!view) return null;
    if (panel === null || viewMode === "outline") return view;
    return { ...view, ...besidePanel(view) };
  }, [view, panel, viewMode]);

  // ---- moving the map ----------------------------------------------------------------------
  const canvas = useRef<MapCanvasHandle>(null);
  const target = useMemo<Target | null>(() => {
    if (!layout) return null;
    if (address.id === null) return { id: null, inside: false };
    if (!node) return null;
    if (layout.places.has(node.id)) return { id: node.id, inside: address.inside || isArea(node) };
    let at: string | null = node.id;
    while (at !== null && !layout.places.has(at)) at = nodes.get(at)?.parent ?? null;
    return { id: at, inside: true };
  }, [layout, address.id, address.inside, node, nodes]);

  const arrived = useRef<string | null>(null);
  // How near a place opens is known once what it holds is: only the whole map can show before.
  const ready =
    target !== null &&
    area !== null &&
    viewMode === "map" &&
    (atlas !== null || address.id === null);
  useEffect(() => {
    if (!ready || arrived.current === location.key) return;
    const map = canvas.current!;
    const first = arrived.current === null;
    arrived.current = location.key;
    const kept = cameras.get(location.key);
    if (kept && (first || navigationType === NavigationType.Pop)) map.restore(kept);
    else if (stays(location.state) && !first) {
      if (target!.id !== null) map.reveal(target!.id);
    } else map.show(target!);
  }, [ready, target, location.key, location.state, navigationType]);
  // Mounted again (another language): the first arrival is restored, not skipped.
  useEffect(
    () => () => {
      arrived.current = null;
    },
    [],
  );
  useEffect(() => {
    const { key } = location;
    const map = canvas;
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      if (map.current) cameras.set(key, map.current.camera());
    };
  }, [location]);

  // ---- what the reader does ----------------------------------------------------------------
  const goTo = useCallback(
    (to: Partial<Address>, options?: { stay?: boolean; replace?: boolean }) => {
      void navigate(writeAddress(to), {
        replace: options?.replace,
        state: options?.stay ? STAY : null,
      });
    },
    [navigate],
  );
  const onSelect = (id: string) => {
    if (isArea(nodes.get(id))) {
      if (id === address.id) canvas.current?.show({ id, inside: true });
      else goTo({ id });
    } else if (id !== address.id || journey) goTo({ id }, { stay: true });
  };
  const onEnter = (id: string) => {
    if (isArea(nodes.get(id))) onSelect(id);
    else if (layout!.places.get(id)?.children.length) goTo({ id, inside: true });
    else onSelect(id);
  };
  const leaveTo = (id: string | null) => {
    const inside = id !== null && !isArea(nodes.get(id));
    goTo({ id, inside }, { stay: true });
  };
  const close = () => {
    if (journey) goTo({ id: address.id }, { stay: true });
    else if (about) setAbout(false);
    else if (viewMode === "outline") goTo({ id: null }, { stay: true });
    else leaveTo(address.inside ? (node?.parent ?? null) : where);
  };
  const onOut = () => {
    if (journey || about || (chosen && !address.inside)) close();
    else if (address.inside) goTo({ id: address.id });
    else if (node) goTo({ id: node.parent === "capabilities" ? null : node.parent });
    else canvas.current?.show({ id: null, inside: false });
  };
  const onWandered = (at: string | null) => {
    if (framing && !journey && at !== address.id)
      goTo(
        { id: at, inside: at !== null && !isArea(nodes.get(at)) },
        { stay: true, replace: true },
      );
  };
  const toStep = (id: string, next: number) => {
    const journeyNext = atlas!.journeys.find((one) => one.id === id)!;
    goTo({ id: journeyNext.steps[next - 1]!.node, example: id, step: next });
  };

  // ---- search ------------------------------------------------------------------------------
  const [searching, setSearching] = useState(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  const openSearch = useCallback(() => {
    returnFocus.current = document.activeElement as HTMLElement | null;
    setSearching(true);
  }, []);
  useSearchHotkey(searching, openSearch);
  const pathOf = useCallback(
    (id: string | null) => {
      const path: NodeSummary[] = [];
      for (let at = id; at !== null;) {
        const one = nodes.get(at);
        if (!one) break;
        path.unshift(one);
        at = one.parent;
      }
      return path;
    },
    [nodes],
  );
  const search = useCallback(
    (query: string): PlaceResult[] =>
      findPlaces(nodes, query).map(({ id }) => {
        const found = nodes.get(id)!;
        return {
          key: id,
          id,
          title: found.title[locale],
          context: pathOf(found.parent)
            .map((one) => one.title[locale])
            .join(" / "),
          snippet: found.line[locale],
        };
      }),
    [nodes, locale, pathOf],
  );

  const path = pathOf(chosen || journey ? address.id : viewMode === "outline" ? address.id : where);
  const here = path[path.length - 1];
  useDocumentMeta(
    node ? `${node.title[locale]} | ${S.map.title}` : S.map.title,
    node ? node.line[locale] : S.map.description,
  );

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || panel === null) return;
    event.preventDefault();
    close();
  };
  const route = useMemo(
    () => (journey ? { nodes: journey.steps.map((one) => one.node), current: step - 1 } : null),
    [journey, step],
  );

  return (
    <div className="map site-ui" onKeyDown={onKeyDown}>
      <Toolbar
        path={path}
        locale={locale}
        journeys={atlas?.journeys ?? []}
        planned={planned}
        size={size}
        view={viewMode}
        shortcut={currentSearchShortcutLabel()}
        onExample={(id) => toStep(id, 1)}
        onPlanned={setPlanned}
        onSize={setSize}
        onView={setChosenView}
        onSearch={openSearch}
        about={isArea(here) ? { open: about && here!.id === address.id } : null}
        onAbout={() => {
          if (here!.id !== address.id) goTo({ id: here!.id }, { stay: true, replace: true });
          // The address's own effect closes the panel; opening it comes after.
          setTimeout(() => setAbout((open) => !open));
        }}
      />
      <div ref={bodyRef} className="map-body" data-view={viewMode} data-panel={panel ?? undefined}>
        {view && layout && area && viewMode === "map" && (
          <MapCanvas
            ref={canvas}
            layout={layout}
            nodes={nodes}
            cards={cards}
            budgets={world.budgets}
            locale={locale}
            view={view}
            area={area}
            selected={chosen || journey ? address.id : null}
            thread={thread}
            route={route}
            planned={showPlanned}
            size={size}
            onSelect={onSelect}
            onEnter={onEnter}
            onClear={() => (chosen || about ? close() : undefined)}
            onOut={onOut}
            onWhere={setWhere}
            onWandered={onWandered}
          />
        )}
        {view && viewMode === "outline" && (
          <Outline nodes={nodes} locale={locale} selected={address.id} planned={planned} />
        )}
        {panel !== null && (
          <aside className="map-panel" aria-label={S.map.panel.label}>
            {journey ? (
              <ExamplePanel
                journey={journey}
                step={step}
                nodes={nodes}
                locale={locale}
                onStep={(next) => toStep(journey.id, next)}
                onClose={close}
              />
            ) : (
              <DetailPanel
                key={node!.id}
                node={node!}
                nodes={nodes}
                thread={thread}
                locale={locale}
                canEnter={
                  viewMode === "map" && chosen && !!layout?.places.get(node!.id)?.children.length
                }
                inside={address.inside}
                onEnter={() => onEnter(node!.id)}
                onClose={close}
              />
            )}
          </aside>
        )}
        {viewMode === "map" && path.length === 0 && panel === null && (
          <p className="map-hint">
            <MapIcon name="info" />
            {S.map.hint}
          </p>
        )}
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
  );
}
