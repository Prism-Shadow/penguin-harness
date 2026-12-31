/**
 * The RSI Loop for a narrow screen: the same three steps, each a picture that is read at a glance.
 * Nothing is held and nothing follows the scroll; a picture plays once, when it is seen.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { project } from "../../lib/space";
import { useVisibleActivity } from "../../lib/visible-activity";
import { Version } from "./parts";
import { casesFor, conversationFor } from "./records";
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
        <p>{T.steps[id].note}</p>
      </div>
      <div ref={ref} className="tlt-picture" data-seen={seen} aria-hidden="true">
        {children(seen)}
      </div>
    </li>
  );
}

const FLOOR = { length: 560, gap: 6, inset: 7, lens: 640, pitch: -31, lines: 10 };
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
        { length: FLOOR.length, row, font, inset: tapes.length === 1 ? 20 : FLOOR.inset },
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

export function TallFigure() {
  const { locale } = useSiteLocale();
  const T = traceLoopStrings(locale);
  const { ref, active } = useVisibleActivity<HTMLOListElement>();
  const cases = casesFor(locale);
  const talk = conversationFor(locale);
  // A narrow tape has room for what was said or called, not for its type as well.
  const narrow = cases.map(({ runs }) =>
    [...runs[1], ...runs[1]].slice(0, -1).map(({ text, bright }) => ({ text, bright })),
  );
  return (
    <ol ref={ref} className="tlt" data-active={active}>
      <Scene id="explore">
        {(seen) => (
          <>
            <Floor tapes={[talk.slice(0, -1)]} row={44} font={17} run={seen}>
              <div className="tlt-lens" data-one>
                <span>{T.looker}</span>
                <strong>{talk.at(-1)!.text}</strong>
              </div>
            </Floor>
            <Lines from={[50]} />
            <div className="tl-card">{T.habit}</div>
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
                  <strong>{lost ? T.lost : T.full}</strong>
                </div>
              ))}
            </Floor>
            <Lines from={cases.flatMap(({ lost }, i) => (lost ? [10 + 20 * i] : []))} lost />
            <div className="tl-card" data-card="cause">
              <i>{T.optimizer}</i>
              {T.cause}
            </div>
          </>
        )}
      </Scene>
      <Scene id="upgrade">
        {() => (
          <>
            <div className="tl-card">
              <span className="tl-added">{T.change}</span>
            </div>
            <Lines from={[50]} />
            <div className="tlt-versions">
              <Version of={1} cases={cases} />
              <span>{T.rerun}</span>
              <Version of={2} cases={cases} />
            </div>
            <p className="tlt-demo">{T.demo}</p>
          </>
        )}
      </Scene>
    </ol>
  );
}
