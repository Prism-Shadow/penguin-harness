/**
 * The drawing of one route: two computers, the Agent's circle on each, the page, the chat app and
 * the model. What the route does not use stays where it is and is faint.
 */
import type { ReactNode } from "react";
import type { IconName } from "../../../../../ui/src/components/icons/icons";
import { headAt, pathThrough } from "../../../lib/map/lines";
import type { Point } from "../../../lib/map/lines";
import { LOOP, boxesOf, linesOf, runKey } from "../../../lib/map/runs";
import type { Computer, RunBox, RunLine, RunRoute } from "../../../lib/map/runs";
import { S } from "../../../lib/strings";
import { MapIcon } from "../map-icon";
import type { Plan, Rect } from "./plan";

/** What each thing opens: a place on the map. */
const BOXES: Record<RunBox, { icon: IconName; place: string }> = {
  page: { icon: "appWindow", place: "entrances/web" },
  clock: { icon: "alarmClock", place: "capabilities/trigger" },
  chat: { icon: "paperPlane", place: "capabilities/world" },
  model: { icon: "sparkles", place: "capabilities/model" },
};
const COMPUTERS: Record<Computer, { icon: IconName; place: string }> = {
  here: { icon: "monitor", place: "capabilities/workspace" },
  there: { icon: "server", place: "capabilities/machines" },
};

/** The circle the three stations stand on, as a part of the Agent's own. */
const RING = 0.63;
const TURN = Math.PI / 180;
const onRing = (centre: Point, radius: number, degrees: number): Point => ({
  x: centre.x + radius * Math.cos(degrees * TURN),
  y: centre.y + radius * Math.sin(degrees * TURN),
});

export interface DrawingProps {
  plan: Plan;
  route: RunRoute;
  /** The open step, by its key. */
  opened: string | null;
  /** The step the reader points at. */
  pointed: string | null;
  onPoint(step: string | null): void;
  onStep(step: string): void;
  /** Opens a place; missing for one the map does not have. */
  onPlace(place: string): (() => void) | undefined;
  className: string;
}

export function Drawing({
  plan,
  route,
  opened,
  pointed,
  onPoint,
  onStep,
  onPlace,
  className,
}: DrawingProps) {
  const words = S.map.runs;
  const [boxes, lines] = [boxesOf(route), linesOf(route)];
  const steps = route.steps.map((step, index) => ({ ...step, number: index + 1 }));
  const at = (rect: Rect) => ({
    left: rect.x,
    top: rect.y,
    width: rect.width,
    height: rect.height,
  });

  /** A step's number; the list says the same to a keyboard and a screen reader. */
  const number = (step: (typeof steps)[number] | undefined, style?: Point) =>
    step && (
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className="runs-number"
        data-pointed={pointed === step.id ? "" : undefined}
        data-opened={opened === runKey(route.id, step.id) ? "" : undefined}
        style={style && { left: style.x, top: style.y }}
        onPointerEnter={() => onPoint(step.id)}
        onPointerLeave={() => onPoint(null)}
        onClick={() => onStep(step.id)}
      >
        {step.number}
      </button>
    );
  const opens = (place: string, name: string, body: ReactNode, cls: string) => (
    <button
      type="button"
      className={cls}
      disabled={!onPlace(place)}
      onClick={onPlace(place)}
      aria-label={name}
    >
      {body}
    </button>
  );

  return (
    <div
      className={`runs-drawing ${className}`}
      role="group"
      aria-label={words.drawing}
      style={{ width: plan.width, height: plan.height }}
    >
      {(Object.keys(plan.computers) as Computer[]).map((on) => (
        <div
          key={on}
          className="runs-computer"
          data-computer={on}
          data-state={route.on === on ? "works" : route.id === "remote" ? "used" : "off"}
          style={at(plan.computers[on]!)}
        >
          {opens(
            COMPUTERS[on].place,
            words.computers[on],
            <>
              <MapIcon name={COMPUTERS[on].icon} />
              {words.computers[on]}
            </>,
            "runs-computer-name",
          )}
        </div>
      ))}
      {(Object.keys(plan.agents) as Computer[]).map((on) => {
        const centre = plan.agents[on]!;
        const works = route.on === on;
        const ring = plan.radius * RING;
        return (
          <div
            key={on}
            className="runs-agent"
            data-state={works ? "works" : "off"}
            style={{
              left: centre.x - plan.radius,
              top: centre.y - plan.radius,
              width: 2 * plan.radius,
              height: 2 * plan.radius,
            }}
          >
            <svg aria-hidden="true">
              <circle cx={plan.radius} cy={plan.radius} r={ring} />
              {[-30, 90, 210].map((degrees) => {
                const middle = { x: plan.radius, y: plan.radius };
                return (
                  <path
                    key={degrees}
                    d={headAt(onRing(middle, ring, degrees + 4), onRing(middle, ring, degrees - 4))}
                  />
                );
              })}
            </svg>
            <p>
              <b>Agent</b>
              <small>{words.agent}</small>
            </p>
            {LOOP.map((name, index) => {
              const { x, y } = onRing({ x: plan.radius, y: plan.radius }, ring, -90 + index * 120);
              return (
                <span
                  key={name}
                  className="runs-station"
                  data-station={name}
                  style={{ left: x, top: y }}
                >
                  {works &&
                    number(steps.find(({ spot }) => "station" in spot && spot.station === name))}
                  {words.stations[name]}
                </span>
              );
            })}
          </div>
        );
      })}
      <svg className="runs-lines" aria-hidden="true" width={plan.width} height={plan.height}>
        {(Object.keys(plan.lines) as RunLine[])
          // What the route uses is drawn last, over the rest.
          .sort((a, b) => Number(lines.has(a)) - Number(lines.has(b)))
          .map((key) => {
            const { points } = plan.lines[key]!;
            const both = key.startsWith("model=");
            return (
              <g key={key} data-line={key} data-state={lines.has(key) ? "on" : "off"}>
                <path className="runs-way" d={pathThrough(points, { start: both, end: true })} />
                <path className="runs-head" d={headAt(points.at(-1)!, points.at(-2)!)} />
                {both && <path className="runs-head" d={headAt(points[0]!, points[1]!)} />}
              </g>
            );
          })}
      </svg>
      {(Object.keys(plan.boxes) as RunBox[]).map((name) => {
        const { icon, place } = BOXES[name];
        const { title, note } = words.boxes[name];
        return (
          <div
            key={name}
            className="runs-box"
            data-box={name}
            data-state={boxes.has(name) ? "on" : "off"}
            style={at(plan.boxes[name]!)}
          >
            {opens(
              place,
              title,
              <>
                <MapIcon name={icon} />
                <span>
                  <b>{title}</b>
                  <small>{note}</small>
                </span>
              </>,
              "",
            )}
            {number(steps.find(({ spot }) => "box" in spot && spot.box === name))}
          </div>
        );
      })}
      <div className="runs-marks">
        {(Object.keys(plan.lines) as RunLine[]).map((key) => {
          const { number: where, words: about } = plan.lines[key]!;
          const step = steps.find(({ spot }) => "line" in spot && spot.line === key);
          return (
            <span key={key}>
              {step && number(step, where)}
              {about && (
                <small
                  className="runs-link"
                  data-state={lines.has(key) ? "on" : "off"}
                  style={{ left: about.x, top: about.y }}
                >
                  {words.encrypted}
                </small>
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
}
