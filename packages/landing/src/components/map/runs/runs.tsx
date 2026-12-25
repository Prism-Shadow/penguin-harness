/**
 * How it runs: a switch with three routes, one of them always chosen, its drawing, and its steps
 * in plain words under the same numbers. A step opens where it stands, a box opens its place in the
 * drawer. The route and the open step are in the address (lib/map/address.ts).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router";
import { Fold, useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { NodeSummary } from "../../../../../docs/map/src/types";
import { readAddress, writeAddress } from "../../../lib/map/address";
import { untilMoved } from "../../../lib/map/in-sight";
import { RUN_ITEMS, RUN_ROUTES, routeOf, runKey } from "../../../lib/map/runs";
import type { RunRoute } from "../../../lib/map/runs";
import { S } from "../../../lib/strings";
import { MapIcon } from "../map-icon";
import { About, CodeList } from "../panel";
import { PlaceLink } from "../place-link";
import { Switch } from "../switch";
import { Drawing } from "./drawing";
import { WIDE, narrowPlan } from "./plan";
import "./runs.css";

type Nodes = ReadonlyMap<string, NodeSummary>;

export interface RunsProps {
  /** The map's places by id: a box whose place is missing is not a button. */
  nodes: Nodes;
  /** A place's id, or `runs:<route>/<step>` for a step. */
  selected: string | null;
  onSelect(id: string | null): void;
}

/** What this part shows: a route, and at most one open step, by its key. */
interface View {
  route: RunRoute;
  step: string | null;
}
const FIRST: View = { route: RUN_ROUTES[0]!, step: null };
const addressOf = ({ route, step }: View) =>
  writeAddress(step === null ? { run: route.id } : { at: step });

/** What a step has to add, for who wants more of it. */
function More({ step, nodes }: { step: string; nodes: Nodes }) {
  const { locale } = useSiteLocale();
  const { more, code, places } = RUN_ITEMS[step]!;
  return (
    <>
      <About text={more[locale]} whole />
      <ul className="map-names" aria-label={S.map.panel.connected}>
        {places
          .flatMap((id) => nodes.get(id) ?? [])
          .map((place) => (
            <li key={place.id}>
              <PlaceLink id={place.id} still>
                {place.title[locale]}
              </PlaceLink>
            </li>
          ))}
      </ul>
      <details className="map-developers">
        <summary>{S.map.panel.developers}</summary>
        <CodeList code={code} locale={locale} />
      </details>
    </>
  );
}

interface ToldProps {
  view: View;
  nodes: Nodes;
  /** The step the reader points at. */
  pointed?: string | null;
  onPoint?(step: string | null): void;
  onStep?(step: string): void;
}

/** A route in words. */
function Told({ view: { route, step: opened }, nodes, pointed, onPoint, onStep }: ToldProps) {
  const { locale } = useSiteLocale();
  return (
    <div className="runs-told">
      <ol className="runs-steps">
        {route.steps.map(({ id, title, line }, index) => {
          const key = runKey(route.id, id);
          return (
            <li key={key}>
              <button
                type="button"
                aria-expanded={opened === key}
                data-pointed={pointed === id ? "" : undefined}
                onClick={() => onStep?.(id)}
                onPointerEnter={() => onPoint?.(id)}
                onPointerLeave={() => onPoint?.(null)}
              >
                <span className="runs-number">{index + 1}</span>
                <b>{title[locale]}</b>
                <span className="runs-line">{line[locale]}</span>
              </button>
              <Fold open={opened === key} bodyClassName="runs-more">
                <More step={key} nodes={nodes} />
              </Fold>
            </li>
          );
        })}
      </ol>
      <p className="runs-gist">
        <b>{route.gist.main[locale]}</b> {route.gist.rest?.[locale]}
      </p>
    </div>
  );
}

/** What holds for every route: the computer can be another one. */
function Elsewhere() {
  const { before, name, after } = S.map.runs.elsewhere;
  return (
    <p className="runs-elsewhere">
      <MapIcon name="server" />
      <span>
        {before}
        <PlaceLink id="capabilities/machines">{name}</PlaceLink>
        {after}
      </span>
    </p>
  );
}

/** The room a route takes, so that the page below stays where it is from route to route. */
function Room({ route, nodes }: { route: RunRoute; nodes: Nodes }) {
  const { width, height } = narrowPlan(route);
  return (
    <div className="runs-body runs-room" inert aria-hidden="true">
      <div className="runs-picture">
        <div className="runs-wide" style={{ width: WIDE.width, height: WIDE.height }} />
        <div className="runs-narrow" style={{ width, height }} />
        <Elsewhere />
      </div>
      <Told view={{ route, step: null }} nodes={nodes} />
    </div>
  );
}

export function Runs({ nodes, selected, onSelect }: RunsProps) {
  const { locale } = useSiteLocale();
  const words = S.map.runs;
  const location = useLocation();
  const navigate = useNavigate();
  const arrival = useNavigationType();
  const root = useRef<HTMLDivElement>(null);
  const [last, setLast] = useState(FIRST);
  const [pointed, setPointed] = useState<string | null>(null);

  // ---- what the address asks for ---------------------------------------------------------------
  const address = useMemo(
    () => readAddress(location.pathname, location.search),
    [location.pathname, location.search],
  );
  const bare = [address.id, address.at, address.tree, address.run].every((one) => one === null);
  const view = useMemo((): View => {
    const named = routeOf(address.at);
    if (named) return { route: named, step: address.at };
    const asked = RUN_ROUTES.find(({ id }) => id === address.run);
    if (asked) return { route: asked, step: null };
    // A place or a tree says nothing about the route: it stays. Back to the bare page is the first.
    return bare && arrival === "POP" ? FIRST : last;
  }, [address, bare, arrival, last]);
  if (view.route !== last.route || view.step !== last.step) setLast(view);

  // A drawer that closes leaves the bare address: it gets back what is shown here.
  const lost = bare && (view.route !== FIRST.route || view.step !== null);
  useEffect(() => {
    if (lost) void navigate(addressOf(view), { replace: true, state: { still: true } });
  }, [lost, view, navigate]);

  // A link to a route brings it into sight. A step is shown by the page, as every choice is.
  const arrived = useRef(address.run !== null && !location.state?.still);
  useEffect(() => {
    if (!arrived.current) return;
    const part = root.current!.closest("section") ?? root.current!;
    return untilMoved(document.body, () =>
      part.scrollIntoView({ block: "start", behavior: "instant" }),
    );
  }, []);

  // ---- what the reader does --------------------------------------------------------------------
  const go = useCallback((next: View) => void navigate(addressOf(next)), [navigate]);
  const onStep = (id: string) => {
    const step = runKey(view.route.id, id);
    go({ route: view.route, step: step === view.step ? null : step });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || view.step === null || selected !== view.step) return;
    event.preventDefault();
    root.current!.querySelector<HTMLElement>('.runs-steps [aria-expanded="true"]')!.focus();
    go({ route: view.route, step: null });
  };

  const narrow = useMemo(() => narrowPlan(view.route), [view.route]);
  const drawing = {
    route: view.route,
    opened: view.step,
    pointed,
    onPoint: setPointed,
    onStep,
    onPlace: (place: string) =>
      nodes.has(place) ? () => onSelect(place === selected ? null : place) : undefined,
  };

  return (
    <div ref={root} className="runs" onKeyDown={onKeyDown}>
      <Switch
        label={words.routes}
        options={RUN_ROUTES.map(({ id, title }) => ({ id, title: title[locale] }))}
        value={view.route.id}
        onChange={(id) => {
          setPointed(null);
          go({ route: RUN_ROUTES.find((one) => one.id === id)!, step: null });
        }}
        className="runs-views"
      >
        <div className="runs-body">
          <div className="runs-picture">
            <Drawing {...drawing} plan={WIDE} className="runs-wide" />
            <Drawing {...drawing} plan={narrow} className="runs-narrow" />
            <Elsewhere />
          </div>
          <Told view={view} nodes={nodes} pointed={pointed} onPoint={setPointed} onStep={onStep} />
        </div>
        {RUN_ROUTES.filter((one) => one !== view.route).map((one) => (
          <Room key={one.id} route={one} nodes={nodes} />
        ))}
      </Switch>
    </div>
  );
}
