/**
 * The parts every view of the Harness Map is built from. A `Diagram` knows which box is chosen,
 * what that one is connected with and which steps of an example to number; a `Box` inside it only
 * says which place it is, and gets its name, its sentence, its colour's mark and its fade from
 * there. `Arrows` draws lines between boxes, measured from where the boxes are.
 */
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode, RefObject } from "react";
import { AppTileIcon, useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import type { NodeSummary, Text } from "../../../../../docs/map/src/types";
import { standIn, threadOf } from "../../../lib/map/thread";
import type { Tone, ViewData, ViewId, ViewProps } from "../../../lib/map/views/types";
import { S } from "../../../lib/strings";
import { artOf } from "../map-art";
import { MapIcon, iconOf } from "../map-icon";
import "./kit.css";

/** How a box stands to the chosen one: it is that one, goes with it, does not, or nothing is chosen. */
export type BoxState = "on" | "near" | "away" | undefined;

interface DiagramValue {
  nodes: ViewProps["nodes"];
  locale: SiteLocale;
  planned: boolean;
  /** Its name and sentence, for a place or for one of the view's own items. */
  textOf(
    id: string,
  ): { title: Text; line: Text; planned?: boolean; node?: NodeSummary } | undefined;
  stateOf(id: string): BoxState;
  markOf(id: string): string | undefined;
  toggle(id: string): void;
}

const DiagramContext = createContext<DiagramValue | null>(null);

/** The diagram a part stands in; for a view that draws something of its own. */
export function useDiagram(): DiagramValue {
  const value = useContext(DiagramContext);
  if (!value) throw new Error("This part belongs inside a <Diagram>.");
  return value;
}

/** What is strong while `selected` is chosen, or null when nothing fades. */
function strongIds(id: ViewId, data: ViewData, props: ViewProps, drawn: ReadonlySet<string>) {
  const { nodes, index, selected, marks } = props;
  if (marks) return new Set([...marks.keys()].map((one) => standIn(nodes, drawn, one)));
  if (selected === null) return null;
  const on = standOf(selected, nodes, drawn);
  if (on === null) return null;
  // What the reader chose may be a part of what stands for it: that part's connections count.
  const near = data.near
    ? data.near(selected, nodes, index)
    : index
      ? threadOf(selected, nodes, index.edges)
      : [];
  const strong = new Set<string | null>([on]);
  for (const other of near) strong.add(standOf(other, nodes, drawn));
  return strong;
}

const standOf = (id: string, nodes: ViewProps["nodes"], drawn: ReadonlySet<string>) =>
  drawn.has(id) ? id : standIn(nodes, drawn, id);

/** The frame of a view: wrap everything it draws in one. `label` says what the picture shows. */
export function Diagram({
  id,
  data,
  view,
  className = "",
  children,
}: {
  id: ViewId;
  data: ViewData;
  view: ViewProps;
  className?: string;
  children: ReactNode;
}) {
  const { locale } = useSiteLocale();
  const { nodes, index, selected, planned, marks, onSelect } = view;
  const box = useRef<HTMLDivElement>(null);
  const drawn = useMemo(
    () =>
      new Set([
        ...data.places(nodes).filter((one) => planned || nodes.get(one)?.status !== "planned"),
        ...Object.entries(data.items ?? {})
          .filter(([, item]) => planned || !item.planned)
          .map(([own]) => `${id}:${own}`),
      ]),
    [id, data, nodes, planned],
  );
  const value = useMemo<DiagramValue>(() => {
    const strong = strongIds(id, data, view, drawn);
    const on = selected === null ? null : standOf(selected, nodes, drawn);
    const numbers = new Map<string, string>();
    for (const [one, number] of marks ?? []) {
      const at = standIn(nodes, drawn, one);
      if (at !== null) numbers.set(at, numbers.has(at) ? `${numbers.get(at)}, ${number}` : number);
    }
    return {
      nodes,
      locale,
      planned,
      textOf: (one) => {
        const node = nodes.get(one);
        if (node) return { ...node, planned: node.status === "planned", node };
        return data.items?.[one.slice(id.length + 1)];
      },
      stateOf: (one) => {
        if (one === on || one === selected) return "on";
        if (strong === null) return undefined;
        return strong.has(one) ? "near" : "away";
      },
      markOf: (one) => numbers.get(one),
      toggle: (one) => onSelect(one === selected ? null : one),
    };
    // `view` is a new object on every render; what it holds is listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, data, nodes, index, selected, marks, planned, drawn, locale, onSelect]);
  return (
    <DiagramContext.Provider value={value}>
      <div
        ref={box}
        role="group"
        aria-label={S.map.views[id].name}
        className={`mv mv-${id} ${className}`}
      >
        {children}
        <Sentence box={box} />
      </div>
    </DiagramContext.Provider>
  );
}

/** The one-sentence line of the box under the pointer or the focus, beside it. */
function Sentence({ box }: { box: RefObject<HTMLDivElement | null> }) {
  const [shown, setShown] = useState<{ text: string; x: number; y: number; up: boolean } | null>(
    null,
  );
  useEffect(() => {
    const root = box.current!;
    let timer = 0;
    let at: Element | null = null;
    const hide = () => {
      clearTimeout(timer);
      at = null;
      setShown(null);
    };
    const show = (target: EventTarget | null, wait: number) => {
      const over = (target as Element | null)?.closest?.("[data-line]") ?? null;
      if (over === at) return;
      hide();
      at = over;
      if (!over) return;
      timer = window.setTimeout(() => {
        const frame = root.getBoundingClientRect();
        const rect = over.getBoundingClientRect();
        const up = rect.bottom + 90 > window.innerHeight;
        const middle = rect.left + rect.width / 2 - frame.left;
        setShown({
          text: over.getAttribute("data-line")!,
          x: Math.max(130, Math.min(frame.width - 130, middle)),
          y: (up ? rect.top : rect.bottom) - frame.top,
          up,
        });
      }, wait);
    };
    const onOver = (event: PointerEvent) => {
      if (event.pointerType === "mouse") show(event.target, 200);
    };
    const onFocus = (event: FocusEvent) => {
      if ((event.target as Element).matches(":focus-visible")) show(event.target, 0);
    };
    root.addEventListener("pointerover", onOver);
    root.addEventListener("pointerleave", hide);
    root.addEventListener("pointerdown", hide);
    root.addEventListener("focusin", onFocus);
    root.addEventListener("focusout", hide);
    return () => {
      clearTimeout(timer);
      root.removeEventListener("pointerover", onOver);
      root.removeEventListener("pointerleave", hide);
      root.removeEventListener("pointerdown", hide);
      root.removeEventListener("focusin", onFocus);
      root.removeEventListener("focusout", hide);
    };
  }, [box]);
  if (!shown) return null;
  return (
    <p
      className="mv-sentence"
      aria-hidden="true"
      data-up={shown.up ? "" : undefined}
      style={{ left: shown.x, top: shown.y }}
    >
      {shown.text}
    </p>
  );
}

export interface BoxProps {
  /** A place's id, or `<view>:<own id>` for one of the view's items. */
  id: string;
  /** Another name than the place's own, where the diagram needs one. */
  title?: Text;
  tone?: Tone;
  /** `art` is the product's own app icon where there is one, `line` a line icon. */
  icon?: "art" | "line";
  /** The side of the app icon, in px. */
  iconSize?: number;
  /** Shows its sentence inside; without it the sentence comes with the pointer. */
  line?: boolean;
  className?: string;
  /** Whatever else stands in the box, after its name. */
  children?: ReactNode;
}

/** A box: a real button that chooses what it names. Nothing where the place is planned and hidden. */
export function Box({
  id,
  title,
  tone,
  icon,
  iconSize = 32,
  line = false,
  className = "",
  children,
}: BoxProps) {
  const { textOf, stateOf, markOf, toggle, locale, planned } = useDiagram();
  const text = textOf(id);
  if (!text || (text.planned && !planned)) return null;
  const { node } = text;
  const state = stateOf(id);
  const mark = markOf(id);
  const art = icon === "art" && node ? artOf(node.id, node.source) : undefined;
  const drawn = icon && !art && node ? iconOf(node) : null;
  return (
    <button
      type="button"
      className={`mv-box ${className}`}
      data-box={id}
      data-tone={tone}
      data-state={state}
      data-planned={text.planned ? "" : undefined}
      data-line={line ? undefined : text.line[locale]}
      aria-pressed={state === "on"}
      aria-description={line ? undefined : text.line[locale]}
      onClick={() => toggle(id)}
    >
      {art && <AppTileIcon art={art} size={iconSize} />}
      {drawn && <MapIcon name={drawn} />}
      <span className="mv-name">{(title ?? text.title)[locale]}</span>
      {line && <span className="mv-line">{text.line[locale]}</span>}
      {children}
      {mark !== undefined && <span className="mv-mark">{mark}</span>}
    </button>
  );
}

/** Boxes in a row that wraps, or in columns of the view's own CSS; a list to a screen reader. */
export function Boxes({
  ids,
  className = "",
  children,
  ...box
}: Omit<BoxProps, "id" | "children"> & {
  ids: readonly string[];
  /** Instead of a plain box. */
  children?: (id: string) => ReactNode;
}) {
  const { nodes, planned } = useDiagram();
  const shown = ids.filter((id) => planned || nodes.get(id)?.status !== "planned");
  return (
    <ul className={`mv-boxes ${className}`}>
      {shown.map((id) => (
        <li key={id}>{children ? children(id) : <Box id={id} {...box} />}</li>
      ))}
    </ul>
  );
}

/** An icon over a name: a box for a landscape of tiles. */
export function Tile(props: Omit<BoxProps, "icon">) {
  return <Box {...props} icon="art" className={`mv-tile ${props.className ?? ""}`} />;
}

/** A titled area in one colour. With an `id` its title opens that area's own text. */
export function Layer({
  id,
  title,
  tone,
  count,
  className = "",
  children,
}: {
  id?: string;
  /** Needed without an `id`; with one, another name than the area's own. */
  title?: Text;
  tone: Tone;
  count?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const { textOf, toggle, stateOf, locale } = useDiagram();
  const heading = useId();
  const text = id === undefined ? undefined : textOf(id);
  const name = (title ?? text?.title)?.[locale];
  return (
    <section className={`mv-layer ${className}`} data-tone={tone} aria-labelledby={heading}>
      <header>
        <h2 id={heading}>
          {id && text ? (
            <button
              type="button"
              data-line={text.line[locale]}
              aria-pressed={stateOf(id) === "on"}
              onClick={() => toggle(id)}
            >
              {name}
            </button>
          ) : (
            name
          )}
        </h2>
        {count !== undefined && <span className="mv-count">{count}</span>}
      </header>
      {children}
    </section>
  );
}

/** A thin titled frame, for what lies inside something else: a process on a computer, a loop. */
export function Frame({
  title,
  tone,
  dashed,
  className = "",
  children,
}: {
  title: Text;
  tone?: Tone;
  dashed?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { locale } = useDiagram();
  const heading = useId();
  return (
    <section
      className={`mv-frame ${className}`}
      data-tone={tone}
      data-dashed={dashed ? "" : undefined}
      aria-labelledby={heading}
    >
      <h3 id={heading}>{title[locale]}</h3>
      {children}
    </section>
  );
}

/** What the colours stand for. The page shows it from the view's `legend`. */
export function Legend({ tones }: { tones: readonly Tone[] }) {
  return (
    <ul className="mv-legend">
      {tones.map((tone) => (
        <li key={tone} data-tone={tone}>
          {S.map.tones[tone]}
        </li>
      ))}
    </ul>
  );
}

type Side = "top" | "right" | "bottom" | "left";

export interface Arrow {
  /** Ids of boxes, or of any element of the diagram that carries `data-box`. */
  from: string;
  to: string;
  label?: Text;
  tone?: Tone;
  dashed?: boolean;
  /** Another pattern than the usual dashes, as in SVG. */
  dash?: string;
  /** A head at each end. */
  both?: boolean;
  /** Straight across, or straight down: both ends at the middle of this one of its boxes. */
  level?: "from" | "to";
  /** Where it leaves and arrives; without them, on the sides that face each other. On one and the
   * same side, the line goes around, `around` px outside both boxes. */
  leave?: Side;
  arrive?: Side;
  around?: number;
  /** How far along that side, 0 to 1; the middle by default. */
  leaveAt?: number;
  arriveAt?: number;
  /**
   * Where the middle stretch between two facing sides runs: halfway, or close to the box it leaves
   * or the one it reaches, for a line that has to pass a whole column.
   */
  turn?: "start" | "end";
  /**
   * The item of the view the line belongs to. With that one chosen its lines are strong and carry
   * their `step`, and all others fade.
   */
  flow?: string;
  step?: string;
}

interface Point {
  x: number;
  y: number;
}
interface Drawn extends Arrow {
  key: string;
  path: string;
  heads: string;
  middle: Point;
}

const HEAD = 7;
/** Which way a line runs that arrives on this side. */
const INTO: Record<Side, readonly [number, number]> = {
  left: [1, 0],
  right: [-1, 0],
  top: [0, 1],
  bottom: [0, -1],
};
const ROUND = 6;
const TURN = 14;
const isAcross = (side: Side) => side === "left" || side === "right";

function facing(a: DOMRect, b: DOMRect): [Side, Side] {
  if (a.right <= b.left) return ["right", "left"];
  if (b.right <= a.left) return ["left", "right"];
  return a.bottom <= b.top ? ["bottom", "top"] : ["top", "bottom"];
}

function pointOn(rect: DOMRect, side: Side, at: number, origin: DOMRect): Point {
  const x = isAcross(side)
    ? side === "left"
      ? rect.left
      : rect.right
    : rect.left + rect.width * at;
  const y = isAcross(side) ? rect.top + rect.height * at : side === "top" ? rect.top : rect.bottom;
  return { x: x - origin.left, y: y - origin.top };
}

/** Through `points`, its corners rounded. */
function through(points: readonly Point[]): string {
  let path = `M${points[0]!.x} ${points[0]!.y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [before, corner, after] = [points[i - 1]!, points[i]!, points[i + 1]!];
    const step = (to: Point) => {
      const far = Math.hypot(to.x - corner.x, to.y - corner.y);
      const by = far === 0 ? 0 : Math.min(ROUND, far / 2) / far;
      return `${corner.x + (to.x - corner.x) * by} ${corner.y + (to.y - corner.y) * by}`;
    };
    path += `L${step(before)}Q${corner.x} ${corner.y} ${step(after)}`;
  }
  const last = points[points.length - 1]!;
  return `${path}L${last.x} ${last.y}`;
}

function drawArrow(arrow: Arrow, key: string, root: HTMLElement): Drawn | null {
  const find = (id: string) =>
    root.querySelector(`[data-box="${CSS.escape(id)}"]`)?.getBoundingClientRect();
  const [a, b, origin] = [find(arrow.from), find(arrow.to), root.getBoundingClientRect()];
  if (!a || !b) return null;
  const sides = facing(a, b);
  const leave = arrow.leave ?? sides[0];
  const arrive = arrow.arrive ?? sides[1];
  const start = pointOn(a, leave, arrow.leaveAt ?? 0.5, origin);
  const tip = pointOn(b, arrive, arrow.arriveAt ?? 0.5, origin);
  if (arrow.level) {
    const [own, other] = arrow.level === "from" ? [start, tip] : [tip, start];
    if (isAcross(leave)) other.y = own.y;
    else other.x = own.x;
  }
  // The line itself ends behind its head.
  const behind = ({ x, y }: Point, side: Side): Point => ({
    x: x - INTO[side][0] * HEAD,
    y: y - INTO[side][1] * HEAD,
  });
  const begin = arrow.both ? behind(start, leave) : start;
  const end = behind(tip, arrive);
  const turn = (from: number, to: number) => {
    const by = Math.sign(to - from) * TURN;
    return arrow.turn === "start" ? from + by : arrow.turn === "end" ? to - by : (from + to) / 2;
  };
  let points: Point[];
  if (leave === arrive) {
    const [dx, dy] = INTO[leave];
    const around = arrow.around ?? 14;
    const x = Math[dx > 0 ? "min" : "max"](start.x, tip.x) - dx * around;
    const y = Math[dy > 0 ? "min" : "max"](start.y, tip.y) - dy * around;
    points = isAcross(leave)
      ? [begin, { x, y: start.y }, { x, y: tip.y }, end]
      : [begin, { x: start.x, y }, { x: tip.x, y }, end];
  } else if (isAcross(leave) && isAcross(arrive)) {
    const x = turn(start.x, end.x);
    points = [begin, { x, y: start.y }, { x, y: end.y }, end];
  } else if (!isAcross(leave) && !isAcross(arrive)) {
    const y = turn(start.y, end.y);
    points = [begin, { x: start.x, y }, { x: end.x, y }, end];
  } else {
    const corner = isAcross(leave) ? { x: end.x, y: start.y } : { x: start.x, y: end.y };
    points = [begin, corner, end];
  }
  // Two ends at one height make one straight line.
  if (
    points.every((p) => Math.abs(p.y - start.y) < 1) ||
    points.every((p) => Math.abs(p.x - start.x) < 1)
  )
    points = [begin, end];
  const [i, j] = points.length === 2 ? [0, 1] : points.length === 3 ? [0, 1] : [1, 2];
  const headAt = (point: Point, side: Side) => {
    const base = behind(point, side);
    const [x, y] = [INTO[side][1] * (HEAD / 2), INTO[side][0] * (HEAD / 2)];
    return `M${point.x} ${point.y}L${base.x + x} ${base.y + y}L${base.x - x} ${base.y - y}Z`;
  };
  return {
    ...arrow,
    key,
    path: through(points),
    heads: headAt(tip, arrive) + (arrow.both ? headAt(start, leave) : ""),
    middle: { x: (points[i]!.x + points[j]!.x) / 2, y: (points[i]!.y + points[j]!.y) / 2 },
  };
}

/**
 * Lines from box to box, over the diagram they stand in; measured again whenever it changes size.
 * A view may hide them where there is no room, and then none are measured either.
 */
export function Arrows({ links }: { links: readonly Arrow[] }) {
  const { stateOf, locale } = useDiagram();
  const svg = useRef<SVGSVGElement>(null);
  const [drawn, setDrawn] = useState<readonly Drawn[]>([]);
  useLayoutEffect(() => {
    const own = svg.current!;
    const root = own.closest<HTMLElement>(".mv")!;
    const draw = () => {
      const shown = own.getClientRects().length > 0;
      setDrawn(
        shown ? links.flatMap((arrow, index) => drawArrow(arrow, `${index}`, root) ?? []) : [],
      );
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(root);
    void document.fonts.ready.then(draw);
    return () => observer.disconnect();
  }, [links]);
  return (
    <svg ref={svg} className="mv-arrows" aria-hidden="true">
      {drawn.map((arrow) => {
        const states = [stateOf(arrow.from), stateOf(arrow.to)];
        const picked = arrow.flow !== undefined && stateOf(arrow.flow) === "on";
        const away =
          !picked && states.some(Boolean) && !(states.includes("on") && !states.includes("away"));
        return (
          <g
            key={arrow.key}
            data-tone={arrow.tone}
            data-flow={arrow.flow}
            data-state={away ? "away" : undefined}
          >
            <path
              d={arrow.path}
              strokeDasharray={arrow.dash ?? (arrow.dashed ? "5 4" : undefined)}
            />
            <path className="mv-arrow-head" d={arrow.heads} />
            {picked && arrow.step !== undefined && (
              <g className="mv-arrow-step">
                <circle cx={arrow.middle.x} cy={arrow.middle.y} r="10" />
                <text x={arrow.middle.x} y={arrow.middle.y} dy="0.35em">
                  {arrow.step}
                </text>
              </g>
            )}
            {arrow.label && (
              <text x={arrow.middle.x} y={arrow.middle.y} dy="-0.4em">
                {arrow.label[locale]}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
