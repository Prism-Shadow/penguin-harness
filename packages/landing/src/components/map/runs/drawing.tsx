/**
 * The drawing of one route: the computer with the Agent's circle, the page, the chat app, the
 * schedule and the model. What the route does not use stays where it is and is faint.
 */
import type { ReactNode } from "react";
import type { IconName } from "../../../../../ui/src/components/icons/icons";
import { headAt, pathThrough } from "../../../lib/map/lines";
import type { Point } from "../../../lib/map/lines";
import { LOOP, boxesOf, linesOf, runKey } from "../../../lib/map/runs";
import type { RunBox, RunLine, RunRoute } from "../../../lib/map/runs";
import { S } from "../../../lib/strings";
import { MapIcon } from "../map-icon";
import { RADIUS } from "./plan";
import type { Plan, Rect } from "./plan";

/** What each thing opens: a place on the map. */
const BOXES: Record<RunBox, { icon: IconName; place: string }> = {
  page: { icon: "appWindow", place: "entrances/web" },
  clock: { icon: "alarmClock", place: "capabilities/trigger" },
  chat: { icon: "paperPlane", place: "capabilities/world" },
  model: { icon: "sparkles", place: "capabilities/model" },
};
/** The circle the three stations stand on, within the Agent's own. */
const RING = 0.63 * RADIUS;
const MIDDLE: Point = { x: RADIUS, y: RADIUS };
const TURN = Math.PI / 180;
const onRing = (degrees: number): Point => ({
  x: MIDDLE.x + RING * Math.cos(degrees * TURN),
  y: MIDDLE.y + RING * Math.sin(degrees * TURN),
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
      <div className="runs-computer" style={at(plan.computer)}>
        {opens(
          "capabilities/workspace",
          words.computer.title,
          <>
            <MapIcon name="monitor" />
            <span>
              {words.computer.title}
              <small>{words.computer.note}</small>
            </span>
          </>,
          "runs-computer-name",
        )}
      </div>
      <div
        className="runs-agent"
        style={at({
          x: plan.agent.x - RADIUS,
          y: plan.agent.y - RADIUS,
          width: 2 * RADIUS,
          height: 2 * RADIUS,
        })}
      >
        <svg aria-hidden="true">
          <circle cx={MIDDLE.x} cy={MIDDLE.y} r={RING} />
          {[-30, 90, 210].map((degrees) => (
            <path key={degrees} d={headAt(onRing(degrees + 4), onRing(degrees - 4))} />
          ))}
        </svg>
        <p>
          <b>Agent</b>
          <small>{words.agent}</small>
        </p>
        {LOOP.map((name, index) => {
          const { x, y } = onRing(-90 + index * 120);
          return (
            <span
              key={name}
              className="runs-station"
              data-station={name}
              style={{ left: x, top: y }}
            >
              {number(steps.find(({ spot }) => "station" in spot && spot.station === name))}
              {words.stations[name]}
            </span>
          );
        })}
      </div>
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
          const where = plan.lines[key]!.number;
          const step = steps.find(({ spot }) => "line" in spot && spot.line === key);
          return step && <span key={key}>{number(step, where)}</span>;
        })}
      </div>
    </div>
  );
}
