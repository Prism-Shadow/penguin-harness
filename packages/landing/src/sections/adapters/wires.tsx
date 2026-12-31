/**
 * The two wires of the figure. One joins the chat to the app. The other leaves the app for a rail
 * on which every vendor has a contact; the way to the model in use is lit, and is drawn anew when
 * the model changes. A light runs along a wire whenever something is said on it.
 *
 * A wire is drawn from left to right, or from top to bottom on a phone (`down`). Places on it are
 * shares of its box: `deep` from the app towards the other side, `along` the rail.
 */
import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import { MODEL_VENDORS } from "./models";
import type { ModelVendor } from "./models";

type Place = readonly [deep: number, along: number];

const RUN_MS = 560;
const CENTRE = 50;
const contactOf = (vendor: ModelVendor) =>
  ((MODEL_VENDORS.indexOf(vendor) + 0.5) / MODEL_VENDORS.length) * 100;

const at = ([deep, along]: Place, down: boolean) =>
  down ? `translate(${along}%, ${deep}%)` : `translate(${deep}%, ${along}%)`;

/** The straight line from one place to another, growing from the first. */
function line(from: Place, to: Place, down: boolean): CSSProperties {
  const deep = from[0] !== to[0];
  const axis = deep ? 0 : 1;
  const start = Math.min(from[axis], to[axis]);
  const length = Math.abs(to[axis] - from[axis]);
  const across = deep !== down;
  const cross = `${from[1 - axis]}%`;
  return {
    [across ? "left" : "top"]: `${start}%`,
    [across ? "width" : "height"]: `${length}%`,
    [across ? "top" : "left"]: cross,
    transformOrigin: to[axis] >= from[axis] ? "0 0" : "100% 100%",
    ["--from" as string]: across ? "scaleX(0)" : "scaleY(0)",
  };
}

/** The light: as large as the wire's box, so a share of its own size is a place on the wire. */
function Light({ way, down, run }: { way: readonly Place[]; down: boolean; run: string | null }) {
  const light = useRef<HTMLSpanElement>(null);
  const path = JSON.stringify(way);
  useEffect(() => {
    if (run === null) return;
    const places = JSON.parse(path) as Place[];
    if (run.startsWith("back")) places.reverse();
    const lengths = places
      .slice(1)
      .map(([d, a], i) => Math.abs(d - places[i]![0]) * 0.4 + Math.abs(a - places[i]![1]));
    const total = lengths.reduce((sum, length) => sum + length, 0);
    let gone = 0;
    const animation = light.current?.animate(
      places.map((place, i) => {
        gone += i === 0 ? 0 : lengths[i - 1]!;
        return { transform: at(place, down), opacity: 1, offset: total ? gone / total : i };
      }),
      { duration: RUN_MS, easing: "cubic-bezier(0.4, 0, 0.3, 1)" },
    );
    return () => animation?.cancel();
  }, [run, path, down]);
  return <span ref={light} className="wire-light" />;
}

const runOf = (light: boolean | null, moment: number) =>
  light === null ? null : `${light ? "forth" : "back"} ${moment}`;

interface WireProps {
  down: boolean;
  /** Whether a light runs now, and whether away from the person. */
  light: boolean | null;
  moment: number;
}

export function ChatWire({ down, light, moment }: WireProps) {
  const way: Place[] = [
    [0, CENTRE],
    [100, CENTRE],
  ];
  return (
    <div className="wire wire-chat" aria-hidden="true">
      <i style={line(way[0]!, way[1]!, down)} />
      <i data-lit data-on={light !== null} style={line(way[0]!, way[1]!, down)} />
      <Light way={way} down={down} run={runOf(light, moment)} />
    </div>
  );
}

export function ModelWire({
  down,
  light,
  moment,
  vendor,
  drawn,
}: WireProps & {
  vendor: ModelVendor;
  /** Whether a change of model is drawn; else its way simply stands. */
  drawn: boolean;
}) {
  const contact = contactOf(vendor);
  const way: Place[] = [
    [0, CENTRE],
    [CENTRE, CENTRE],
    [CENTRE, contact],
    [100, contact],
  ];
  const first = contactOf(MODEL_VENDORS[0]);
  const last = contactOf(MODEL_VENDORS.at(-1)!);
  return (
    <div className="wire wire-model" aria-hidden="true">
      <i style={line(way[0]!, way[1]!, down)} />
      <i style={line([CENTRE, first], [CENTRE, last], down)} />
      {MODEL_VENDORS.map((name) => (
        <i
          key={name}
          data-contact
          style={line([CENTRE, contactOf(name)], [100, contactOf(name)], down)}
        />
      ))}
      {way.slice(1).map((to, i) => (
        <i
          key={`${vendor} ${i}`}
          data-lit
          data-on="true"
          data-contact={i === 2 || undefined}
          data-drawn={drawn}
          style={{ ...line(way[i]!, to, down), animationDelay: `${i * 130}ms` }}
        />
      ))}
      <Light way={way} down={down} run={runOf(light, moment)} />
    </div>
  );
}
