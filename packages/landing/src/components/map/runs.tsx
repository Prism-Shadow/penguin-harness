/**
 * How it runs: two computers with the same server on each, the internet between them, and the
 * loop on both sides of the model. Boxes are HTML and stand in one grid; the lines are measured
 * from them. Under the drawing the same steps stand as a list, which is all a phone shows.
 */
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FocusEvent, PointerEvent } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { NodeSummary } from "../../../../docs/map/src/types";
import { behindHead, headAt, lineBetween, middleOf, pathThrough } from "../../lib/map/lines";
import type { End, Point, Side } from "../../lib/map/lines";
import {
  COMPUTERS,
  COMPUTER_BOXES,
  RUNS_LABELS,
  RUNS_LEAD,
  RUN_LINES,
  RUN_ROUTES,
  RUN_STEPS,
  SESSION,
  SHARED_BOXES,
  focusOnBox,
  focusOnRoute,
  focusOnSelected,
  focusOnStep,
  placeOf,
  runKey,
} from "../../lib/map/runs";
import type { BoxId, Computer, ComputerBox, RunFocus, RunLine } from "../../lib/map/runs";
import "./runs.css";

export interface RunsProps {
  /** The map's places by id: a box whose place is missing is not a button. */
  nodes: ReadonlyMap<string, NodeSummary>;
  /** A place's id, or `runs:<step>` for one of the numbered arrows. */
  selected: string | null;
  onSelect(id: string | null): void;
}

/** Where a step's arrow leaves and arrives, on your computer; the remote machine is its mirror. */
interface Way {
  leave: End;
  arrive: End;
  level?: "from" | "to";
  both?: boolean;
}
const WAYS: Record<string, Way> = {
  "send:ways>server": { leave: { side: "bottom" }, arrive: { side: "top", at: 0.3 }, level: "to" },
  "show:server>ways": { leave: { side: "top", at: 0.12 }, arrive: { side: "bottom" } },
  "write:app>platform": { leave: { side: "bottom", at: 0.36 }, arrive: { side: "top" } },
  "answer:platform>app": { leave: { side: "top", at: 0.64 }, arrive: { side: "bottom" } },
  "pick-up:platform>server": {
    leave: { side: "left", at: 0.78 },
    arrive: { side: "top", at: 0.9 },
  },
  "answer:server>platform": {
    leave: { side: "top", at: 0.7 },
    arrive: { side: "left", at: 0.22 },
  },
  "clock:schedule>server": { leave: { side: "right" }, arrive: { side: "left" }, level: "to" },
  "forward:server>server": { leave: { side: "right" }, arrive: { side: "left" }, both: true },
  "start:server>context": { leave: { side: "bottom" }, arrive: { side: "top" }, level: "to" },
  "context:state>context": { leave: { side: "right" }, arrive: { side: "left" }, level: "to" },
  "request:context>model": { leave: { side: "right" }, arrive: { side: "left" } },
  "call:model>approval": { leave: { side: "bottom", at: 0.25 }, arrive: { side: "right" } },
  "run:approval>tools": { leave: { side: "left" }, arrive: { side: "right" } },
  "again:tools>context": { leave: { side: "top" }, arrive: { side: "bottom" }, level: "to" },
  "compact:context>compaction": {
    leave: { side: "bottom", at: 0.86 },
    arrive: { side: "left" },
    both: true,
  },
  "record:session>traces": { leave: { side: "left" }, arrive: { side: "right" }, level: "to" },
  "hand-back:session>server": { leave: { side: "top", at: 0.86 }, arrive: { side: "bottom" } },
};
const LOOP = new Set(["request", "call", "run", "again"]);

const MIRROR: Record<Side, Side> = { left: "right", right: "left", top: "top", bottom: "bottom" };
const mirrored = ({ side, at = 0.5 }: End): End => ({
  side: MIRROR[side],
  at: side === "top" || side === "bottom" ? 1 - at : at,
});
function wayOf(line: RunLine): Way {
  const name = (box: BoxId) => box.split("@")[0]!;
  const way = WAYS[`${line.step}:${name(line.from)}>${name(line.to)}`]!;
  if (line.on !== "there") return way;
  return { ...way, leave: mirrored(way.leave), arrive: mirrored(way.arrive) };
}

interface Drawn {
  line: RunLine;
  path: string;
  heads: string;
  mark: Point;
}

function draw(root: HTMLElement): Drawn[] {
  const origin = root.getBoundingClientRect();
  const rectOf = (box: BoxId) => {
    const rect = root.querySelector(`[data-box="${box}"]`)!.getBoundingClientRect();
    return {
      left: rect.left - origin.left,
      right: rect.right - origin.left,
      top: rect.top - origin.top,
      bottom: rect.bottom - origin.top,
    };
  };
  return RUN_LINES.map((line) => {
    const { leave, arrive, level, both } = wayOf(line);
    const points = lineBetween(rectOf(line.from), leave, rectOf(line.to), arrive, level);
    const [start, end] = [points[0]!, points[points.length - 1]!];
    const heads = headAt(end, arrive.side) + (both ? headAt(start, leave.side) : "");
    // The line itself ends behind its heads.
    points[points.length - 1] = behindHead(end, arrive.side);
    if (both) points[0] = behindHead(start, leave.side);
    return { line, path: pathThrough(points), heads, mark: middleOf(points) };
  });
}

const NUMBER = new Map(RUN_STEPS.map(({ id }, index) => [id, index + 1]));

export function Runs({ nodes, selected, onSelect }: RunsProps) {
  const { locale } = useSiteLocale();
  const [route, setRoute] = useState<string | null>(null);
  const [pointed, setPointed] = useState<{ step: string } | { box: BoxId } | null>(null);
  const [lines, setLines] = useState<readonly Drawn[]>([]);
  const drawing = useRef<HTMLDivElement>(null);
  const label = useId();

  useLayoutEffect(() => {
    const root = drawing.current!;
    // On a phone the drawing is not shown, and there is nothing to measure.
    const measure = () => setLines(root.getClientRects().length > 0 ? draw(root) : []);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    void document.fonts.ready.then(measure);
    return () => observer.disconnect();
  }, [locale]);

  const chosen = useMemo(() => (selected === null ? null : focusOnSelected(selected)), [selected]);
  const followed = chosen === null ? RUN_ROUTES.find(({ id }) => id === route) : undefined;
  const focus = useMemo<RunFocus | null>(() => {
    if (pointed) return "step" in pointed ? focusOnStep(pointed.step) : focusOnBox(pointed.box);
    return chosen ?? (followed ? focusOnRoute(followed) : null);
  }, [pointed, chosen, followed]);

  const stateOf = (strong: boolean | null | undefined) =>
    strong == null ? undefined : strong ? "near" : "away";
  const pointAt = (what: { step: string } | { box: BoxId }) => ({
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType === "mouse") setPointed(what);
    },
    onPointerLeave: () => setPointed(null),
    onFocus: (event: FocusEvent) => {
      if (event.target.matches(":focus-visible")) setPointed(what);
    },
    onBlur: () => setPointed(null),
  });
  const choose = (id: string) => onSelect(id === selected ? null : id);

  const box = (
    id: BoxId,
    { title, note }: { title: { zh: string; en: string }; note?: { zh: string; en: string } },
    className = "",
  ) => {
    const place = placeOf(id)!;
    return (
      <button
        key={id}
        type="button"
        className={`runs-box ${className}`}
        data-box={id}
        data-name={id.split("@")[0]}
        data-state={stateOf(focus?.boxes.has(id))}
        aria-pressed={selected === place}
        disabled={!nodes.has(place)}
        onClick={() => choose(place)}
        {...pointAt({ box: id })}
      >
        <span>{title[locale]}</span>
        {note && <small>{note[locale]}</small>}
      </button>
    );
  };

  const computer = (on: Computer) => {
    const own = (name: ComputerBox): BoxId => `${name}@${on}`;
    const { place, title } = COMPUTERS[on];
    const inside = (name: keyof typeof COMPUTER_BOXES, className?: string) =>
      box(own(name), COMPUTER_BOXES[name], className);
    return (
      <section className="runs-computer" data-on={on} aria-label={title[locale]}>
        <div
          className="runs-frame"
          data-state={stateOf(focus && [...focus.boxes].some((id) => id.endsWith(`@${on}`)))}
        >
          <button type="button" disabled={!nodes.has(place)} onClick={() => choose(place)}>
            {title[locale]}
          </button>
        </div>
        {inside("server")}
        {inside("schedule", "runs-file")}
        <div
          className="runs-session"
          data-box={own("session")}
          data-state={stateOf(focus?.boxes.has(own("session")))}
        >
          <button
            type="button"
            disabled={!nodes.has(SESSION.place)}
            onClick={() => choose(SESSION.place)}
          >
            {SESSION.title[locale]}
          </button>
          <small>{SESSION.note![locale]}</small>
        </div>
        {inside("state", "runs-file")}
        {inside("context")}
        {inside("compaction", "runs-small")}
        {inside("approval")}
        {inside("tools")}
        {inside("traces", "runs-file")}
      </section>
    );
  };

  return (
    <div className="runs">
      <div className="runs-routes" role="group" aria-labelledby={label}>
        <span id={label}>{RUNS_LABELS.routes[locale]}</span>
        {RUN_ROUTES.map(({ id, title }) => (
          <button
            key={id}
            type="button"
            aria-pressed={followed?.id === id}
            onClick={() => {
              setRoute(followed?.id === id ? null : id);
              if (chosen) onSelect(null);
            }}
          >
            {title[locale]}
          </button>
        ))}
      </div>
      <p className="runs-lead" role="status">
        {(followed?.line ?? RUNS_LEAD)[locale]}
      </p>

      <div className="runs-body">
        <div
          ref={drawing}
          className="runs-drawing"
          role="group"
          aria-label={RUNS_LABELS.drawing[locale]}
        >
          <div
            className="runs-ways"
            data-box="ways"
            data-state={stateOf(focus?.boxes.has("ways"))}
            role="group"
            aria-label={RUNS_LABELS.ways[locale]}
          >
            {(["page", "desktop", "cli", "program"] as const).map((name) => {
              const { place, title } = SHARED_BOXES[name];
              return (
                <button
                  key={name}
                  type="button"
                  disabled={!nodes.has(place)}
                  aria-pressed={selected === place}
                  onClick={() => choose(place)}
                >
                  {title[locale]}
                </button>
              );
            })}
          </div>
          {computer("here")}
          {box("app", SHARED_BOXES.app)}
          {box("platform", SHARED_BOXES.platform)}
          {box("model", SHARED_BOXES.model)}
          {computer("there")}

          <svg className="runs-lines" aria-hidden="true">
            {lines.map(({ line, path, heads }) => (
              <g
                key={line.key}
                data-line={line.key}
                data-loop={LOOP.has(line.step) ? "" : undefined}
                data-state={stateOf(focus?.lines.has(line.key))}
                onClick={() => choose(runKey(line.step))}
                {...pointAt({ step: line.step })}
              >
                <path className="runs-hit" d={path} />
                <path d={path} />
                <path className="runs-head" d={heads} />
              </g>
            ))}
          </svg>
          {/* The list below says the same to a keyboard and a screen reader. */}
          <div className="runs-marks" aria-hidden="true">
            {lines.map(({ line, mark }) => (
              <span
                key={line.key}
                className="runs-number"
                data-state={stateOf(focus?.lines.has(line.key))}
                style={{ left: mark.x, top: mark.y }}
                onClick={() => choose(runKey(line.step))}
                {...pointAt({ step: line.step })}
              >
                {NUMBER.get(line.step)}
                {line.step === "forward" && <i>{RUNS_LABELS.ssh[locale]}</i>}
              </span>
            ))}
          </div>
        </div>

        <ol className="runs-steps" aria-label={RUNS_LABELS.steps[locale]}>
          {RUN_STEPS.map(({ id, title, line }) => (
            <li key={id} data-state={stateOf(focus?.steps.has(id))}>
              <button
                type="button"
                aria-pressed={selected === runKey(id)}
                onClick={() => choose(runKey(id))}
                {...pointAt({ step: id })}
              >
                <span className="runs-number">{NUMBER.get(id)}</span>
                <span>
                  <b>{title[locale]}</b>
                  {line[locale]}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
