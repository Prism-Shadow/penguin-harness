/**
 * The RSI Loop for a narrow screen: the same three steps, each a picture that is read at a glance.
 * Nothing is held and nothing follows the scroll; a picture plays once, when it is seen.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { Phrases } from "../../components/phrases";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { project } from "../../lib/space";
import { useVisibleActivity } from "../../lib/visible-activity";
import { onRing, poseOf } from "../stage/pose";
import { AgentCard } from "./agent";
import { casesFor, shortly, sourcesFor } from "./records";
import { DONE_AT, ringAngle, STEPS } from "./scene";
import type { Step } from "./scene";
import { useSeen } from "./seen";
import { traceLoopStrings } from "./strings";
import { fitCanvas, paintTapes, runAt } from "./tapes";
import type { TapeLine } from "./tapes";

function Scene({ id, children }: { id: Step; children: (seen: boolean) => ReactNode }) {
  const { locale } = useSiteLocale();
  const T = traceLoopStrings(locale);
  const { ref, seen } = useSeen<HTMLDivElement>();
  return (
    <li className="tlt-step">
      <div>
        <h3>{T.steps[id].name}</h3>
        <p>
          <Phrases>{T.steps[id].note}</Phrases>
        </p>
      </div>
      <div ref={ref} className="tlt-picture" data-seen={seen} aria-hidden="true">
        {children(seen)}
      </div>
    </li>
  );
}

const FLOOR = { length: 560, gap: 6, inset: 6, lens: 640, pitch: -31, lines: 10 };
const secondsOf = (i: number) => 2 + i * 0.14;

/** Tapes on a floor of their own, up to where their readers stand. They run once, when seen. */
function Floor({
  tapes,
  row,
  font,
  run,
  children,
}: {
  tapes: readonly (readonly TapeLine[])[];
  row: number;
  font: number;
  run: boolean;
  children: ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const still = usePrefersReducedMotion();
  const since = useRef(0);
  const draw = useRef<(now: number) => boolean>(() => false);
  useLayoutEffect(() => {
    draw.current = (now) => {
      const el = canvas.current;
      const ctx = el?.getContext("2d");
      if (!el || !ctx || el.clientWidth === 0) return false;
      const [width, height] = [el.clientWidth, el.clientHeight];
      const view = {
        ...{ x: width / 2, y: height, z: 0, pitch: FLOOR.pitch, yaw: 0, scale: 1 },
        pivot: { x: width / 2, y: 0, z: 0 },
      };
      const each = (width - (tapes.length - 1) * FLOOR.gap) / tapes.length;
      const passed = (i: number) => {
        if (still) return 1;
        return run && since.current > 0 ? runAt(now - since.current, secondsOf(i)) : 0;
      };
      paintTapes(
        ctx,
        fitCanvas(el),
        (x, z) => project(view, { x: width / 2, y: 0 }, { x, y: 0, z }, FLOOR.lens),
        tapes.map((lines, i) => ({
          x: i * (each + FLOOR.gap),
          width: each,
          lines,
          ahead: FLOOR.lines * (1 - passed(i)),
          alpha: 1,
        })),
        { length: FLOOR.length, row, font, inset: tapes.length < 3 ? 12 : FLOOR.inset },
      );
      return !still && run && passed(tapes.length - 1) < 1;
    };
    draw.current(performance.now());
  });
  useEffect(() => {
    if (!run) return;
    since.current = performance.now();
    let frame = 0;
    const next = (now: number) => {
      frame = draw.current(now) ? requestAnimationFrame(next) : 0;
    };
    frame = requestAnimationFrame(next);
    return () => cancelAnimationFrame(frame);
  }, [run]);
  useEffect(() => {
    if (!canvas.current || !("ResizeObserver" in window)) return;
    const observer = new ResizeObserver(() => draw.current(performance.now()));
    observer.observe(canvas.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="tlt-floor">
      <canvas ref={canvas} />
      <div className="tlt-readers">{children}</div>
    </div>
  );
}

/** Lines that begin at these places, in hundredths of the width, and end together in the middle. */
const Lines = ({ from, lost }: { from: readonly number[]; lost?: boolean }) => (
  <svg className="tlt-lines" viewBox="0 0 100 40" preserveAspectRatio="none" data-lost={lost}>
    {from.map((x) => (
      <path key={x} d={x === 50 ? "M50 0V40" : `M${x} 0V20H50V40`} pathLength={1} />
    ))}
  </svg>
);

/** The whole loop first: the Agent on its ring, and a light that goes round and makes it v2. */
const RING = { width: 340, height: 212 };
const pose = poseOf({
  ...{ x: RING.width / 2, y: 72, radius: 148, spread: 0 },
  ...{ open: 1, turn: 0, lean: 1.05, roll: 0 },
});
const ROUND_PATH = Array.from({ length: 65 }, (_, i) => {
  const { x, y } = onRing(pose, ringAngle(i / 64));
  return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
}).join("");

function Loop() {
  const { locale } = useSiteLocale();
  const T = traceLoopStrings(locale);
  const { ref, seen } = useSeen<HTMLDivElement>();
  return (
    <div ref={ref} className="tlt-loop" data-seen={seen} role="img" aria-label={T.figure}>
      <svg viewBox={`0 0 ${RING.width} ${RING.height}`}>
        <path d={ROUND_PATH} className="tl-ring" />
        <path d={ROUND_PATH} className="tl-done" pathLength={1} />
      </svg>
      {STEPS.map((id, i) => {
        const { x, y } = onRing(pose, ringAngle(DONE_AT[i]!));
        return (
          <span
            key={id}
            data-step={id}
            style={{
              left: `${(x / RING.width) * 100}%`,
              top: `${(y / RING.height) * 100}%`,
            }}
          >
            {T.steps[id].name}
          </span>
        );
      })}
      <b>
        <img src={`${import.meta.env.BASE_URL}penguin-logo.svg`} alt="" />
        Agent
        <span>
          <i>v1</i>
          <i>v2</i>
        </span>
      </b>
    </div>
  );
}

export function TallFigure() {
  const { locale } = useSiteLocale();
  const T = traceLoopStrings(locale);
  const { ref, active } = useVisibleActivity<HTMLDivElement>();
  const cases = casesFor(locale);
  const sources = sourcesFor(locale);
  const narrow = cases.map(({ runs }) => shortly([...runs[1], ...runs[1]].slice(0, -1)));
  /** The middles of `count` columns, in hundredths. */
  const middles = (count: number) =>
    Array.from({ length: count }, (_, i) => (100 * (i + 0.5)) / count);
  return (
    <div ref={ref} className="tlt" data-active={active}>
      <Loop />
      <ol>
        <Scene id="dig">
          {(seen) => (
            <>
              <Floor
                tapes={sources.map(({ lines }) => lines.slice(0, -1))}
                row={42}
                font={15}
                run={seen}
              >
                {sources.map(({ name, lines, brief }, i) => (
                  <div key={name} className="tlt-lens" style={{ "--i": i } as CSSProperties}>
                    <span>{sources.length > 2 ? brief[0] : name}</span>
                    <strong>{sources.length > 2 ? brief[1] : lines.at(-1)!.text}</strong>
                  </div>
                ))}
              </Floor>
              <Lines from={middles(sources.length)} />
              <AgentCard version={1} cases={cases} scored={false}>
                {T.found}
              </AgentCard>
            </>
          )}
        </Scene>
        <Scene id="review">
          {(seen) => (
            <>
              <Floor tapes={narrow} row={38} font={13} run={seen}>
                {cases.map(({ lost }, i) => (
                  <div
                    key={i}
                    className="tlt-lens"
                    data-lost={lost}
                    style={{ "--i": i } as CSSProperties}
                  >
                    <span>{T.evaluatorShort(i + 1)}</span>
                    <strong>{lost ? T.lostShort : T.fullShort}</strong>
                  </div>
                ))}
              </Floor>
              <Lines from={middles(cases.length).filter((_, i) => cases[i]!.lost)} lost />
              <AgentCard version={1} cases={cases} scored>
                {T.cause}
              </AgentCard>
            </>
          )}
        </Scene>
        <Scene id="evolve">
          {() => (
            <>
              <AgentCard version={1} cases={cases} scored>
                <span className="tl-added">{T.change}</span>
              </AgentCard>
              <div className="tlt-rerun">{T.rerun}</div>
              <AgentCard version={2} cases={cases} scored>
                {T.again}
              </AgentCard>
            </>
          )}
        </Scene>
      </ol>
    </div>
  );
}
