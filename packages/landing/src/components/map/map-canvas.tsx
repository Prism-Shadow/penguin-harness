/**
 * The canvas: the places on screen, the thread or the route between them, and the gestures. What
 * is chosen lives in the address (pages/map/map-page.tsx); this component shows it and reports
 * what the reader does.
 */
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent, MouseEvent, Ref } from "react";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import type { AtlasWorld, NodeSummary } from "../../../../docs/map/src/types";
import { siteHref, writeAddress } from "../../lib/map/address";
import type { Cards } from "../../lib/map/cards";
import { MapDriver } from "../../lib/map/driver";
import { cover, fitScale, frame, toScreen } from "../../lib/map/geometry";
import type { Camera, Rect } from "../../lib/map/geometry";
import { FOOT, MARGIN, insideScale, pathTo } from "../../lib/map/layout";
import type { MapLayout } from "../../lib/map/layout";
import { neighbour } from "../../lib/map/neighbour";
import type { Direction } from "../../lib/map/neighbour";
import { placeAt, sceneAt } from "../../lib/map/scene";
import type { Scene } from "../../lib/map/scene";
import { lineBetween } from "../../lib/map/lanes";
import { litInside, postFor, shownAt, threadLines, within } from "../../lib/map/thread";
import type { NodeIndex, Thread } from "../../lib/map/thread";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { S } from "../../lib/strings";
import { Minimap } from "./minimap";
import { useDetails } from "./panel";
import { PlaceView, roleOf } from "./place-view";
import type { Meter, PlaceViewProps } from "./place-view";
import { usePlaceText } from "./use-place-text";
import { ZoomControls } from "./zoom-controls";

/** What the reader wants to see: the world, one place among its neighbours, or its inside. */
export interface Target {
  id: string | null;
  inside: boolean;
}

export interface MapCanvasHandle {
  show: (target: Target, options?: { instant?: boolean }) => void;
  /** Brings a chosen place out from under the panel, moving no more than that takes. */
  reveal: (id: string) => void;
  camera: () => Camera;
  restore: (camera: Camera) => void;
  focus: (id: string) => void;
}

export interface MapCanvasProps {
  ref: Ref<MapCanvasHandle>;
  layout: MapLayout;
  nodes: NodeIndex;
  /** What each place says on its own card. */
  cards: Cards;
  budgets: AtlasWorld["budgets"];
  locale: SiteLocale;
  /** The stage's size, and the part of it no panel covers. */
  view: Rect;
  area: Rect;
  selected: string | null;
  thread: Thread | null;
  /** The places of the worked example being followed, in order, and the current step (from 0). */
  route: { nodes: readonly string[]; current: number } | null;
  planned: boolean;
  size: boolean;
  onSelect: (id: string) => void;
  onEnter: (id: string) => void;
  onClear: () => void;
  onOut: () => void;
  /** Where the reader is, whenever that changes. */
  onWhere: (id: string | null) => void;
  /** After a gesture of the reader's own came to rest, in the place given to `onWhere`. */
  onWandered: (id: string | null) => void;
}

/** The part of a key press the map reads, from React or from the document. */
type KeyPress = Pick<
  KeyboardEvent,
  "key" | "altKey" | "metaKey" | "ctrlKey" | "shiftKey" | "preventDefault"
> & { target: EventTarget | null };

const DOUBLE_MS = 380;
const NONE: readonly never[] = [];
const CAPABILITIES = ["capabilities"] as const;

/** Moves `camera` no more than it takes to have `rect` in `room`; false when it is there. */
function bring(camera: Camera, rect: Rect, room: Rect): boolean {
  const at = toScreen(rect, camera);
  const shift = (start: number, length: number, from: number, space: number) =>
    start < from
      ? from - start
      : Math.min(0, Math.max(from + space - (start + length), from - start));
  const dx = shift(at.x, at.w, room.x, room.w);
  const dy = shift(at.y, at.h, room.y, room.h);
  camera.x += dx;
  camera.y += dy;
  return Math.hypot(dx, dy) > 1;
}

/** The minimap stays this long after the map has come to rest. */
const MINIMAP_MS = 700;
/** Lines show up to this many times the scale of the whole map. */
const LINES_TO = 1.4;
/** An open capability this wide has room for how to reach it, beside its heading. */
const REACH_FROM = 820;
/** Closed, under what it holds: the height of one row of that. */
const REACH_ROW = 24;

/** The room a place is framed in: the free area less a margin and the foot. */
function inset(area: Rect, margin: number): Rect {
  return {
    x: area.x + margin,
    y: area.y + margin,
    w: Math.max(80, area.w - 2 * margin),
    h: Math.max(80, area.h - margin - FOOT),
  };
}

/** The world's own scale: all of it in view, or on a phone its full width. */
function homeScale(layout: MapLayout, room: Rect): number {
  return layout.size.h > layout.size.w ? room.w / layout.size.w : fitScale(layout.size, room);
}

const METER_REGION: Record<string, readonly string[]> = {
  entrances: ["commands"],
  libraries: ["libraries"],
  engine: ["packages", "dependencies"],
};

export function MapCanvas({
  ref,
  layout,
  nodes,
  cards,
  budgets,
  locale,
  view,
  area,
  selected,
  thread,
  route: journey,
  planned,
  size,
  onSelect,
  onEnter,
  onClear,
  onOut,
  onWhere,
  onWandered,
}: MapCanvasProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const driverRef = useRef<MapDriver | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const [scene, setScene] = useState<Scene>({ seen: [], key: "" });
  const [scale, setScale] = useState(1);
  const [where, setWhere] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const home = useRef(true);
  const watchers = useRef(new Set<(camera: Camera) => void>());

  const phone = view.w < 640;
  const margin = phone ? 10 : MARGIN;
  const room = useMemo(() => inset(area, margin), [area, margin]);
  const minScale = homeScale(layout, room);
  const maxScale = useMemo(() => {
    let max = 4;
    for (const { rect, opensAt } of layout.places.values())
      max = Math.max(max, opensAt === Infinity ? 340 / rect.w : opensAt * 1.2);
    return max;
  }, [layout]);

  // The driver outlives renders and calls back into the latest of them.
  const latest = useRef({ layout, view, area, room, planned, onWhere, onWandered });
  latest.current = { layout, view, area, room, planned, onWhere, onWandered };

  // The place the last flight was for. While the camera stays there that is where the reader is,
  // even when a place at the world's edge cannot be brought to the middle.
  const aim = useRef<{ id: string | null; camera: Camera } | null>(null);
  const whereAt = useCallback((camera: Camera): string | null => {
    const at = aim.current;
    if (at && Math.hypot(camera.x - at.camera.x, camera.y - at.camera.y) < 24)
      if (Math.abs(Math.log(camera.z / at.camera.z)) < 0.03) return at.id;
    return placeAt(latest.current.layout, camera, latest.current.room);
  }, []);

  const settling = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(settling.current), []);
  const look = useCallback(
    (camera: Camera) => {
      const now = latest.current;
      const next = sceneAt(now.layout, camera, now.view, { planned: now.planned });
      setScene((shown) => (shown.key === next.key ? shown : next));
      setWhere(whereAt(camera));
      // Lines keep their corners' size on screen: redrawn when the scale has changed by a twentieth.
      // Once the map is at rest, for its exact scale: what a place says depends on where the
      // reader stopped, not on how they came.
      setScale((shown) => (Math.abs(Math.log(camera.z / shown)) < 0.05 ? shown : camera.z));
      clearTimeout(settling.current);
      settling.current = setTimeout(() => setScale(camera.z), 100);
      for (const watch of watchers.current) watch(camera);
    },
    [whereAt],
  );

  // The minimap says where the reader is on the way there, and then lets go of the corner.
  const [moving, setMoving] = useState(false);
  const calm = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(calm.current), []);
  const jumping = useRef(false);
  const stir = useCallback(() => {
    if (jumping.current) return;
    setMoving(true);
    clearTimeout(calm.current);
    calm.current = setTimeout(() => setMoving(false), MINIMAP_MS);
  }, []);
  const jump = useCallback((camera: Camera) => {
    jumping.current = true;
    driverRef.current!.jump(camera);
    jumping.current = false;
  }, []);

  // Where a disposed driver was going: one made anew on the same stage goes on from there.
  const left = useRef<Camera | null>(null);
  const started = useRef(false);
  useLayoutEffect(() => {
    const driver = new MapDriver(stageRef.current!, layerRef.current!);
    driverRef.current = driver;
    return () => {
      left.current = driver.destination;
      started.current = false;
      driver.dispose();
    };
  }, []);

  useLayoutEffect(() => {
    driverRef.current!.configure({
      world: layout.size,
      area: room,
      minScale,
      maxScale,
      reducedMotion,
      onMove: (camera, byHand) => {
        if (byHand) home.current = camera.z <= minScale * 1.001;
        look(camera);
        stir();
      },
      onRest: () => latest.current.onWandered(whereAt(driverRef.current!.camera)),
    });
  }, [layout, room, minScale, maxScale, reducedMotion, look, stir, whereAt]);

  const homeCamera = useCallback(
    () => frame({ x: 0, y: 0, ...layout.size }, room, minScale),
    [layout, room, minScale],
  );

  /** The camera that shows a target. */
  const cameraFor = useCallback(
    ({ id, inside }: Target): { camera: Camera; home: boolean; shows: string | null } => {
      const chain = id === null ? [] : pathTo(layout, id);
      const place = id === null ? undefined : layout.places.get(id);
      if (!place) return { camera: homeCamera(), home: true, shows: null };
      const holder = inside || place.depth === 0 ? place : layout.places.get(chain.at(-2)!)!;
      // The capabilities are named on the world itself: that is where one is chosen.
      const far = !inside && holder.opensAt === 0 && roleOf(place) === "tile";
      if (far) return { camera: homeCamera(), home: true, shows: null };
      const camera = frame(holder.rect, room, insideScale(holder, room));
      if (holder !== place) bring(camera, place.rect, room);
      return { camera: cover(camera, layout.size, room), home: false, shows: holder.id };
    },
    [layout, room, homeCamera],
  );

  const go = useCallback(
    (camera: Camera, instant = false) => {
      if (instant) jump(camera);
      else driverRef.current!.fly(camera);
    },
    [jump],
  );

  useImperativeHandle(
    ref,
    () => ({
      show: (target, options) => {
        const next = cameraFor(target);
        aim.current = { id: next.shows, camera: next.camera };
        home.current = next.home;
        go(next.camera, options?.instant);
      },
      reveal: (id) => {
        const driver = driverRef.current!;
        const place = layout.places.get(id);
        if (!place) return;
        if (home.current && layout.size.h * minScale <= room.h + 1) return go(homeCamera());
        const camera = { ...driver.camera };
        if (bring(camera, place.rect, room)) driver.fly(camera);
      },
      camera: () => driverRef.current!.destination,
      restore: (camera) => {
        home.current = Math.abs(camera.z / minScale - 1) < 0.01;
        go(home.current ? homeCamera() : camera);
      },
      focus: (id) => setFocused(id),
    }),
    [cameraFor, go, homeCamera, layout, minScale, room],
  );

  // The first frame, and a stage or a panel that changes size: the world stays framed; elsewhere
  // the camera stays where it is and only what is on screen is read again.
  useLayoutEffect(() => {
    const driver = driverRef.current!;
    if (!started.current) {
      started.current = true;
      jump(left.current ?? homeCamera());
    } else if (home.current) driver.fly(homeCamera());
    else look(driver.camera);
  }, [homeCamera, jump, look]);
  useLayoutEffect(() => look(driverRef.current!.camera), [planned, look]);
  useEffect(() => onWhere(where), [where, onWhere]);

  // ---- choosing ----------------------------------------------------------------------------
  const lastClick = useRef<{ id: string; at: number }>({ id: "", at: 0 });
  const onClick = (event: MouseEvent) => {
    const target = (event.target as Element).closest<HTMLElement>("[data-place]");
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    if (!target) {
      if (!(event.target as Element).closest("button, a")) onClear();
      return;
    }
    event.preventDefault();
    const id = target.dataset.place!;
    // The first click may already have moved the map: the second belongs to the same place.
    const double = event.detail >= 2 && event.timeStamp - lastClick.current.at < DOUBLE_MS;
    if (double) return onEnter(lastClick.current.id);
    lastClick.current = { id, at: event.timeStamp };
    setFocused(id);
    onSelect(id);
  };

  const focusable = scene.seen.filter(({ id }) => roleOf(layout.places.get(id)!) !== "main");
  const tabStop =
    focused !== null && focusable.some(({ id }) => id === focused)
      ? focused
      : selected !== null && focusable.some(({ id }) => id === selected)
        ? selected
        : (focusable[0]?.id ?? null);

  // Moves the browser's focus only while it is already on the map.
  useEffect(() => {
    if (focused === null) return;
    const stage = stageRef.current!;
    if (!stage.contains(document.activeElement)) return;
    stage
      .querySelector<HTMLElement>(`.map-face[data-place="${CSS.escape(focused)}"]`)
      ?.focus({ preventScroll: true });
  }, [focused, scene]);

  const onKeyDown = (event: KeyPress) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    // The zoom buttons keep their own keys.
    if (event.key !== "Escape" && (event.target as Element).closest("button")) return;
    const driver = driverRef.current!;
    const arrows: Record<string, Direction> = {
      ArrowLeft: "left",
      ArrowRight: "right",
      ArrowUp: "up",
      ArrowDown: "down",
    };
    const direction = arrows[event.key];
    if (direction && event.shiftKey) {
      event.preventDefault();
      const step = 160;
      driver.panBy(
        direction === "left" ? step : direction === "right" ? -step : 0,
        direction === "up" ? step : direction === "down" ? -step : 0,
      );
      return;
    }
    if (direction && tabStop !== null) {
      event.preventDefault();
      const holders = new Set(pathTo(layout, tabStop));
      const boxes = new Map<string, Rect>();
      for (const { id, face } of scene.seen)
        if (!holders.has(id) && face !== "open") boxes.set(id, layout.places.get(id)!.rect);
      const next = neighbour(layout.places.get(tabStop)!.rect, boxes, direction);
      if (next !== null) setFocused(next);
      return;
    }
    const keys: Record<string, () => void> = {
      Enter: () => tabStop !== null && onEnter(tabStop),
      " ": () => tabStop !== null && onSelect(tabStop),
      Escape: onOut,
      "+": () => driver.zoomBy(1.5),
      "=": () => driver.zoomBy(1.5),
      "-": () => driver.zoomBy(1 / 1.5),
      "0": () => {
        home.current = true;
        driver.fly(homeCamera());
      },
    };
    const act = keys[event.key];
    if (!act) return;
    event.preventDefault();
    act();
  };

  // With the focus nowhere, after a click on the open map say, the keys still belong to the map.
  const keys = useRef(onKeyDown);
  keys.current = onKeyDown;
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.target === document.body) keys.current(event);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // ---- what is lit -------------------------------------------------------------------------
  const chips = useMemo(
    () => (thread ? litInside(scene, nodes, thread) : new Map<string, string[]>()),
    [thread, scene, nodes],
  );
  const near = scale > minScale * 1.2;
  const { textOf, later, largest } = usePlaceText({
    scene,
    layout,
    nodes,
    cards,
    chips,
    scale,
    near,
    planned,
    locale,
  });
  // Lines are for the whole map: nearer, they would come from nowhere and lead off the screen.
  const far = scale < minScale * LINES_TO;
  const lines = useMemo(
    () => (thread && far ? threadLines(thread, nodes, layout, scale) : []),
    [thread, far, nodes, layout, scale],
  );
  const stops = useMemo(() => {
    const at = new Map<string, { number: number; current: boolean }>();
    journey?.nodes.forEach((id, index) => {
      const shown = shownAt(layout, nodes, id, scale);
      if (shown === null) return;
      const current = index === journey.current;
      if (!at.has(shown) || current) at.set(shown, { number: index + 1, current });
    });
    return at;
  }, [journey, layout, nodes, scale]);
  const legs = useMemo(() => {
    if (!journey || !far) return [];
    return journey.nodes.slice(1).flatMap((to, index) => {
      const a = postFor(layout, nodes, journey.nodes[index]!);
      const b = postFor(layout, nodes, to);
      const line = a === null || b === null ? null : lineBetween(a, b, layout, scale);
      return line ? [{ key: `${index}`, done: index < journey.current, ...line }] : [];
    });
  }, [journey, far, layout, nodes, scale]);

  const metersOf = (id: string): readonly Meter[] =>
    size && id in METER_REGION
      ? METER_REGION[id]!.flatMap((key) => {
          const budget = budgets.find((one) => one.key === key);
          return budget
            ? [{ label: S.map.budget[budget.key], value: budget.value, limit: budget.limit }]
            : [];
        })
      : NONE;

  const open = new Set(thread ? pathTo(layout, thread.id) : []);
  const details = useDetails(near ? CAPABILITIES : NONE);
  const reachOf = (id: string): PlaceViewProps["reach"] => {
    const { ties } = cards.get(id)!;
    const routes = details.get(id)?.facts?.filter(({ value }) => value.en.startsWith("/api/"));
    const named = (kind: NodeSummary["kind"]) => {
      const all = ties.filter((tie) => tie.kind === kind).map(({ title }) => title[locale]);
      const rest = all.length > 4 ? all.length - 3 : 0;
      const shown = all.slice(0, all.length - rest).join(locale === "zh" ? "、" : ", ");
      return rest > 0 ? `${shown} +${rest}` : shown;
    };
    return [
      ...(routes ?? []).map(({ label, value }) => ({
        label: label[locale],
        value: value[locale],
        code: true,
      })),
      { label: S.map.panel.commands, value: named("command"), code: true },
      { label: S.map.panel.plugins, value: named("plugin"), code: false },
    ].filter(({ value }) => value !== "");
  };
  const bands = scene.seen.some(({ id, face }) => id === "libraries" && face === "open")
    ? (layout.places.get("libraries")!.bands ?? NONE)
    : NONE;

  return (
    <div
      ref={stageRef}
      className="map-stage"
      role="region"
      aria-label={S.map.canvasLabel}
      data-thread={thread ? "" : undefined}
      data-tall={layout.size.h > layout.size.w ? "" : undefined}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        const { place } = event.target.dataset;
        if (place !== undefined) setFocused(place);
      }}
    >
      <div ref={layerRef} className="map-layer">
        <div
          className="map-sheet"
          style={{ "--w": layout.size.w, "--h": layout.size.h } as React.CSSProperties}
        />
        {scene.seen.map(({ id, face }) => {
          const node = nodes.get(id)!;
          const place = layout.places.get(id)!;
          const inside = chips.get(id);
          const lit =
            thread !== null &&
            (thread.id === id ||
              thread.ids.has(id) ||
              // A closed place too small to list what is lit in it.
              (inside !== undefined && place.depth > 0 && face === "name"));
          const { spare, ...text } = textOf(id, face);
          const width = place.rect.w * scale;
          const reach = near && roleOf(place) === "tile" ? reachOf(id) : NONE;
          const reachShows =
            face === "open" ? width >= REACH_FROM : 12 + reach.length * REACH_ROW <= spare;
          return (
            <PlaceView
              key={id}
              node={node}
              place={place}
              face={face}
              locale={locale}
              href={siteHref(writeAddress({ id }))}
              lit={lit}
              dim={
                thread !== null && !lit && !inside && !open.has(id) && !within(nodes, id, thread.id)
              }
              selected={selected === id}
              iconSize={
                place.rect.h * scale < 34
                  ? 20
                  : place.rect.w * scale < 116 && place.rect.w >= 120
                    ? 24
                    : place.rect.w * scale < 136 || place.rect.h * scale < 44
                      ? place.rect.h * scale < 70
                        ? 28
                        : 36
                      : 40
              }
              tabStop={tabStop === id}
              later={planned && face !== "open" ? (later.get(id) ?? 0) : 0}
              largest={size && node.size !== undefined ? largest.get(node.kind)! : null}
              step={stops.get(id) ?? null}
              meters={metersOf(id)}
              axis={!phone && face === "open" && place.bands ? S.map.bands.order : null}
              reach={reachShows ? reach : NONE}
              {...text}
              plannedLabel={S.map.status.planned}
              experimentalLabel={S.map.status.experimental}
            />
          );
        })}
        {bands.map(({ name, rect }) => (
          <div
            key={name}
            className="map-band"
            style={
              { "--x": rect.x, "--y": rect.y, "--w": rect.w, "--h": rect.h } as React.CSSProperties
            }
          >
            <b>{S.map.bands[name].name}</b>
            <span>{S.map.bands[name].line}</span>
          </div>
        ))}
        {(lines.length > 0 || legs.length > 0) && (
          <svg className="map-lines" aria-hidden="true">
            <g>
              {lines.map((line) => (
                <path key={`${thread!.id} ${line.key}`} d={line.d} pathLength={1} />
              ))}
              {legs.map((leg) => (
                <path key={leg.key} d={leg.d} data-leg={leg.done ? "done" : "ahead"} />
              ))}
            </g>
          </svg>
        )}
        {lines.map((line) => (
          <span
            key={line.key}
            className="map-dot"
            aria-hidden="true"
            style={{ "--x": line.end.x, "--y": line.end.y } as React.CSSProperties}
          />
        ))}
      </div>
      <div className="map-corner" style={{ right: view.w - area.x - area.w + 20 }}>
        {where !== null && !phone && (
          <Minimap
            layout={layout}
            view={view}
            where={where}
            shown={moving}
            watch={(watcher) => {
              watchers.current.add(watcher);
              watcher(driverRef.current!.camera);
              return () => watchers.current.delete(watcher);
            }}
            onPoint={(x, y) => {
              const { z } = driverRef.current!.camera;
              home.current = false;
              go({ x: room.x + room.w / 2 - x * z, y: room.y + room.h / 2 - y * z, z });
            }}
          />
        )}
        <ZoomControls
          onIn={() => driverRef.current!.zoomBy(1.6)}
          onOut={() => driverRef.current!.zoomBy(1 / 1.6)}
          onHome={() => {
            home.current = true;
            go(homeCamera());
          }}
        />
      </div>
    </div>
  );
}
