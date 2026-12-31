/**
 * The canvas: chat apps on one side, models on the other, the agent between them, and messages
 * travelling along the wires (run.ts says what is played, layout.ts where everything stands).
 *
 * It opens once: the penguin glides in and lands in the middle (lib/flight), its tile and the wires
 * appear, drawn outwards from it, and then the first message comes in. The logos are there all
 * along, and without a flight the penguin is too.
 *
 * Nothing on it moves but the messages: they are HTML elements carried along a wire by
 * `transform`, beneath the logos, so they leave from behind one and arrive behind another. A wire,
 * a logo's ring, the model in the agent's slot and an unread mark only fade. Off screen the canvas
 * waits at the start of its exchange, and under reduced motion it is one still picture of a whole
 * exchange, a message and an answer both under way.
 */
import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import { FlyingPenguin, useFlightAnchor } from "../../lib/flight";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { useWidth } from "../../lib/use-width";
import { useVisibleActivity } from "../../lib/visible-activity";
import { layoutFor, pointsAlong, travelAlong, wireLengths, wirePath, wireTo } from "./layout";
import type { Layout, Point } from "./layout";
import { ChatAppMark, ModelMark } from "./logos";
import { CHAT_APPS, MODEL_VENDORS, exchangeAt, modelInUse, nextMoment } from "./run";
import type { Beat, Moment } from "./run";
import { adaptersStrings, pictureText } from "./strings";
import "./adapters.css";

/** How long each beat holds: the travel in it, then a breath. */
const BEAT_MS: Readonly<Record<Beat, number>> = {
  ask: 1350,
  call: 1150,
  answer: 1650,
  reply: 1350,
  rest: 700,
  change: 900,
};
const TRAVEL_MS = 1300;
/** The call and its answer are streams of Tokens: dots in a row, each a little behind the last. */
const DOTS = 5;
const DOT_GAP_MS = 110;
const DOT_TRAVEL_MS = 1100;
const EASING = "cubic-bezier(0.45, 0, 0.3, 1)";

/** The opening: how many lengths a wire is drawn in, one after another, and when it is done. */
const LENGTHS = 14;
const LENGTH_MS = 45;
const OPENING_MS = LENGTHS * LENGTH_MS + 350;

/** Where the still picture holds its message and its dots, as shares of their wires. */
const STILL_MESSAGE = 0.6;
const STILL_DOTS = [0.42, 0.5, 0.58];

function place({ x, y }: Point): CSSProperties {
  return { "--x": x, "--y": y } as CSSProperties;
}

/** The transform that puts a traveller on a point: in the canvas's width, so it scales with it. */
function carry(layout: Layout, { x, y }: Point): string {
  const cqw = (n: number) => `${((n / layout.width) * 100).toFixed(3)}cqw`;
  return `translate(${cqw(x)}, ${cqw(y)})`;
}

function send(el: Element, layout: Layout, points: Point[], duration: number, delay = 0) {
  return el.animate(
    points.map((p) => ({ transform: carry(layout, p), opacity: 1 })),
    { duration, delay, easing: EASING },
  );
}

/** A message on its way: the question in the accent colour, the reply on the surface. */
function Bubble({ kind }: { kind: "ask" | "reply" }) {
  return (
    <span className="adapters-bubble" data-kind={kind}>
      <svg viewBox="0 0 34 28">
        <path d="M10 1.5h14a8 8 0 0 1 8 8v4a8 8 0 0 1-8 8H14.5L9 26v-4.6a8 8 0 0 1-7-7.9v-4a8 8 0 0 1 8-8Z" />
        <path d="M10 9h14M10 14h8.5" />
      </svg>
    </span>
  );
}

export function AdaptersCanvas({
  locale,
  held = false,
}: {
  locale: SiteLocale;
  /** Ends the exchange under way and begins no other. */
  held?: boolean;
}) {
  const s = adaptersStrings(locale);
  const { ref: box, width } = useWidth<HTMLDivElement>(
    typeof window === "undefined" ? 1104 : Math.min(1104, window.innerWidth - 32),
  );
  const { ref: stage, active } = useVisibleActivity<HTMLDivElement>();
  const reduced = usePrefersReducedMotion();
  const layout = layoutFor(width);

  // Complete until it is known that the penguin is still to come: the canvas is below the screen
  // and the page has a layer for it to fly in.
  const [phase, setPhase] = useState<"open" | "waiting" | "opening">("open");
  useEffect(() => {
    const below = (stage.current?.getBoundingClientRect().top ?? 0) > window.innerHeight * 0.8;
    if (reduced || !below || !document.querySelector(".flight-layer")) return;
    setPhase("waiting");
    return () => setPhase("open");
  }, [reduced, stage]);
  useEffect(() => {
    if (phase !== "opening") return;
    const timer = window.setTimeout(() => setPhase("open"), OPENING_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);
  const penguin = useFlightAnchor<HTMLSpanElement>("canvas", {
    from: "left",
    // Level with the canvas's upper edge: under the heading, over the first logos.
    rise: (layout.agent.y * Math.min(width, 1104)) / layout.width,
    onLand: () => setPhase((now) => (now === "waiting" ? "opening" : now)),
  });
  const running = active && !reduced && phase === "open";

  const [moment, setMoment] = useState<Moment>({ index: 0, beat: "ask" });
  const { index, beat } = moment;
  const { app } = exchangeAt(index);
  const model = modelInUse(moment);

  const ask = useRef<HTMLSpanElement>(null);
  const reply = useRef<HTMLSpanElement>(null);
  const dots = useRef<Array<HTMLSpanElement | null>>([]);

  useEffect(() => {
    if (running) return;
    setMoment((now) => ({ index: now.index, beat: "ask" }));
  }, [running]);

  useEffect(() => {
    if (!running || (held && beat === "rest")) return;
    const travel: Animation[] = [];
    const appWire = travelAlong(layout, layout.apps[app]);
    const modelWire = travelAlong(layout, layout.models[model]);
    if (beat === "ask" && ask.current) {
      travel.push(send(ask.current, layout, appWire.toReversed(), TRAVEL_MS));
    } else if (beat === "reply" && reply.current) {
      travel.push(send(reply.current, layout, appWire, TRAVEL_MS));
    } else if (beat === "call" || beat === "answer") {
      const points = beat === "call" ? modelWire : modelWire.toReversed();
      const sent = beat === "call" ? dots.current.slice(0, 1) : dots.current;
      sent.forEach((dot, i) => {
        if (dot) travel.push(send(dot, layout, points, DOT_TRAVEL_MS, i * DOT_GAP_MS));
      });
    }
    const timer = window.setTimeout(() => setMoment(nextMoment), BEAT_MS[beat]);
    return () => {
      window.clearTimeout(timer);
      for (const animation of travel) animation.cancel();
    };
  }, [running, held, layout, app, model, beat]);

  const stillApp = pointsAlong(wireTo(layout, layout.apps[app]), 100);
  const stillModel = pointsAlong(wireTo(layout, layout.models[model]), 100);
  const unread = reduced || beat === "rest" || beat === "change";

  return (
    <div ref={box}>
      <div
        ref={stage}
        role="img"
        aria-label={pictureText(locale)}
        className="adapters-canvas"
        data-axis={layout.axis}
        data-running={running}
        data-phase={phase}
        style={
          {
            "--w": layout.width,
            "--h": layout.height,
            "--tile": layout.tile,
            "--agent-tile": layout.agentTile,
          } as CSSProperties
        }
      >
        <div className="adapters-stage">
          <svg
            className="adapters-wires"
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            fill="none"
          >
            {[...Object.values(layout.apps), ...Object.values(layout.models)].map((logo) => {
              const wire = wireTo(layout, logo);
              const key = `${logo.x} ${logo.y}`;
              if (phase === "open") return <path key={key} d={wirePath(wire)} />;
              return wireLengths(wire, LENGTHS).map((d, i) => (
                <path
                  key={`${key} ${i}`}
                  className="adapters-length"
                  style={{ transitionDelay: `${i * LENGTH_MS}ms` }}
                  d={d}
                />
              ));
            })}
            {CHAT_APPS.map((id) => (
              <path
                key={`${id}-lit`}
                className="adapters-lit"
                data-on={id === app}
                d={wirePath(wireTo(layout, layout.apps[id]))}
              />
            ))}
            {MODEL_VENDORS.map((id) => (
              <path
                key={`${id}-lit`}
                className="adapters-lit"
                data-on={id === model}
                d={wirePath(wireTo(layout, layout.models[id]))}
              />
            ))}
          </svg>

          <span ref={ask} className="adapters-traveller">
            <Bubble kind="ask" />
          </span>
          <span ref={reply} className="adapters-traveller">
            <Bubble kind="reply" />
          </span>
          {Array.from({ length: DOTS }, (_, i) => (
            <span
              key={i}
              ref={(el) => {
                dots.current[i] = el;
              }}
              className="adapters-traveller"
            >
              <span className="adapters-dot" />
            </span>
          ))}
          {reduced && (
            <>
              <span className="adapters-held" style={place(stillApp[STILL_MESSAGE * 100]!)}>
                <Bubble kind="ask" />
              </span>
              {STILL_DOTS.map((at) => (
                <span
                  key={at}
                  className="adapters-held"
                  style={place(stillModel[Math.round(at * 100)]!)}
                >
                  <span className="adapters-dot" />
                </span>
              ))}
            </>
          )}

          {CHAT_APPS.map((id) => (
            <span
              key={id}
              className="adapters-node"
              data-side="app"
              data-on={id === app}
              style={place(layout.apps[id])}
            >
              <span className="adapters-tile">
                <ChatAppMark app={id} />
                <span className="adapters-unread" data-on={id === app && unread} />
              </span>
              <span className="adapters-name">{s.apps[id]}</span>
            </span>
          ))}
          {MODEL_VENDORS.map((id) => (
            <span
              key={id}
              className="adapters-node"
              data-on={id === model}
              style={place(layout.models[id])}
            >
              <span className="adapters-tile">
                <ModelMark model={id} />
              </span>
              <span className="adapters-name">{s.models[id]}</span>
            </span>
          ))}

          <span className="adapters-node adapters-agent" style={place(layout.agent)}>
            <span className="adapters-agent-tile">
              <span ref={penguin} className="adapters-penguin">
                <FlyingPenguin onTile />
              </span>
            </span>
            <span className="adapters-name">{s.agent}</span>
          </span>
          <span className="adapters-slot" style={place(layout.slot)}>
            {MODEL_VENDORS.map((id) => (
              <span key={id} data-on={id === model}>
                <ModelMark model={id} />
              </span>
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}
