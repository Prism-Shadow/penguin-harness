/**
 * The figure of the RSI Loop where there is room (scene.ts says what is where). The Agent stands
 * on the ring from the first moment to the last; behind it lies what its helpers read, each
 * under a lens, and what they find runs along the ring into the Agent.
 *
 * The tapes are drawn on a canvas (tapes.ts) and the ring as lines; what stands on them are
 * sheets that face the reader, so a place and a size is all they need, and no browser's own 3D.
 *
 * `beat` says what has happened so far. `where` is asked on every frame that is drawn, and says
 * how far the scroll is, in beats.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { onScrollFrame } from "../../lib/scroll/ticker";
import { clamp, mix, smooth } from "../../lib/space";
import { AgentCard } from "./agent";
import { casesFor, sourcesFor } from "./records";
import {
  AGENT,
  cameraOn,
  CASES,
  DONE_AT,
  frontAt,
  HEAD_Z,
  lengthOn,
  LENS_HEIGHT,
  LENS_NAME,
  LENS_ROW,
  LENS_ROWS,
  onStage,
  ringAngle,
  ringOn,
  ROUND,
  seenFrom,
  sourcesOf,
  STEP_OF,
  STEPS,
  TAPE,
} from "./scene";
import type { Field } from "./scene";
import { useSeen } from "./seen";
import { traceLoopStrings } from "./strings";
import { fitCanvas, paintTapes, runAt } from "./tapes";
import type { TapeLine } from "./tapes";

/** How many lines run by while a tape is read, and for how long, s. */
const DIG_RUN = { lines: 9, seconds: 1.8 };
const CASE_RUN = { lines: 12, seconds: 2.4 };
/** Helpers do not read at one pace. */
const pace = (run: typeof DIG_RUN, i: number) => run.seconds + i * 0.16;
/** When every case has run again, ms after the change. */
const RETESTED = 3300;

/** Who reads a tape: a lens that stands on it, and shows what lies under it sharp and large. */
function Lens({
  field,
  index,
  lines,
  name,
  mark,
  lost,
}: {
  field: Field;
  index: number;
  lines: readonly TapeLine[];
  name: string;
  mark?: ReactNode;
  lost?: boolean;
}) {
  const size = {
    "--i": index,
    "--row": `${LENS_ROW}px`,
    width: field.width,
    height: LENS_HEIGHT,
  } as CSSProperties;
  return (
    <div className="tl-sheet" data-x={field.left(index)}>
      <div className="tl-lens" data-lost={lost} style={size}>
        <div className="tl-lens-name" style={{ height: LENS_NAME }}>
          {name}
          {mark}
        </div>
        <div className="tl-lens-view" style={{ height: LENS_ROWS * LENS_ROW }}>
          <div className="tl-lens-seat">
            {lines.map(({ kind, text }, i) => (
              <p key={i}>
                {kind && <i>{kind}</i>}
                <span>{text}</span>
              </p>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** What a helper found, on its way along the ring to the Agent. */
const Signal = ({ line, on, lost }: { line: string; on: boolean; lost?: boolean }) => (
  <g className="tl-signal" data-lost={lost} data-on={on}>
    <path data-line={line} pathLength={1} className="tl-glow" />
    <path data-line={line} pathLength={1} />
    <path data-line={line} pathLength={1} className="tl-light" />
  </g>
);

export function TraceFigure({
  beat,
  still,
  where,
  onRound,
}: {
  beat: number;
  /** One picture, where nothing may move. */
  still: boolean;
  where: () => number;
  /** Told where on the ring the Agent's work is. */
  onRound: (angle: number) => void;
}) {
  const { locale } = useSiteLocale();
  const T = traceLoopStrings(locale);
  const { ref: stage, seen } = useSeen<HTMLDivElement>();
  const sources = useMemo(() => sourcesFor(locale), [locale]);
  const cases = useMemo(() => casesFor(locale), [locale]);
  // The same turns come round: a Trace is far longer than one of them. v2's follows on v1's.
  const tapes = useMemo(
    () => cases.map(({ runs }) => [...runs[1], ...runs[1], ...runs[beat < 3 ? 1 : 2]]),
    [cases, beat],
  );
  /** Nothing starts before the figure is seen. */
  const now = seen ? beat : -1;
  /** The beat the tapes run in, and since when. */
  const run = useRef({ beat: -1, since: 0 });
  const round = useRef<number | null>(null);

  const [retested, setRetested] = useState(false);
  useEffect(() => {
    if (now !== 3) return setRetested(false);
    const timer = window.setTimeout(() => setRetested(true), still ? 0 : RETESTED);
    return () => window.clearTimeout(timer);
  }, [now, still]);
  const version = beat > 3 || (beat === 3 && retested) ? 2 : 1;
  const goal = beat === 3 && version === 1 ? 0.72 : ROUND[beat]!;

  useLayoutEffect(() => {
    if (run.current.beat !== now) run.current = { beat: now, since: performance.now() };
    const box = stage.current;
    const canvas = box?.querySelector("canvas");
    const ctx = canvas?.getContext("2d");
    if (!box || !canvas || !ctx) return;
    const agent = box.querySelector<HTMLElement>(".tl-agent-seat")!;
    const sheets = [...box.querySelectorAll<HTMLElement>(".tl-sheet")];
    const seats = [...box.querySelectorAll<HTMLElement>(".tl-lens-seat")];
    const fields = [...box.querySelectorAll<HTMLElement>("[data-field]")];
    const lines = [...box.querySelectorAll<SVGPathElement>("[data-line]")];
    const names = [...box.querySelectorAll<HTMLElement>("[data-round]")];
    const SOURCES = sourcesOf(sources.length);
    let last = "";
    let lastPlace = "";
    let before = 0;
    return onScrollFrame((time) => {
      const [width, height, way] = [box.clientWidth, box.clientHeight, where()];
      const elapsed = still ? Infinity : time - run.current.since;
      const at = run.current.beat;
      const left = (of: typeof DIG_RUN, i: number, lines = of.lines) =>
        lines * (1 - runAt(elapsed, pace(of, i)));
      const digAhead = (i: number) => {
        if (at < 0 || at === 3) return DIG_RUN.lines;
        return at === 0 || at === 4 ? left(DIG_RUN, i) : 0;
      };
      const caseAhead = (i: number) => {
        if (at < 1) return CASE_RUN.lines;
        if (at === 2 || at === 4) return 0;
        // The new run follows on the old one, which is as long as `cases` has it.
        return left(CASE_RUN, i, at === 3 ? cases[i]!.runs[2].length : CASE_RUN.lines);
      };
      // The light on the ring follows the work.
      const seconds = before === 0 ? 0 : Math.min(0.05, (time - before) / 1000);
      before = time;
      const aim = at < 0 ? 0 : goal;
      const from = round.current ?? aim;
      round.current =
        still || Math.abs(aim - from) < 0.002 ? aim : aim + (from - aim) * 2 ** (-seconds / 0.3);
      const going = round.current !== aim;
      const running = going || elapsed < pace(CASE_RUN, cases.length) * 1000;
      const key = `${width} ${height} ${way.toFixed(4)}`;
      if (!running && key === last) return false;
      last = running ? "" : key;

      const view = cameraOn(width, height);
      const see = seenFrom(view, width, height);
      /** What a lens hides of its tape; while every case runs again there is none. */
      const lensOn = (field: Field, i: number, on: boolean) => {
        if (!on) return {};
        const { x, y, near } = see({ x: field.left(i), y: 0, z: HEAD_Z });
        const scale = near * view.scale;
        const height = LENS_HEIGHT * scale;
        return { under: { x, y: y - height, width: field.width * scale, height } };
      };
      /** One set of tapes goes while the other comes, and the first is back for the next round. */
      const turn = way < 2 ? way : 4 - way;
      const dug = 1 - smooth(clamp(turn * 1.9));
      const come = smooth(clamp(turn * 1.9 - 0.7));
      // The lenses come and go with their tapes, and make way for the run that decides.
      for (const field of fields) {
        const shown =
          field.dataset.field === "sources" ? dug : come * (1 - smooth(clamp((way - 2) * 2.2)));
        field.style.opacity = shown.toFixed(3);
      }
      paintTapes(
        ctx,
        fitCanvas(canvas),
        (x, z) => see({ x, y: 0, z }),
        [
          ...sources.map(({ lines }, i) => ({
            x: SOURCES.left(i),
            width: SOURCES.width,
            lines,
            ahead: digAhead(i),
            alpha: dug,
            ...lensOn(SOURCES, i, true),
          })),
          ...cases.map(({ lost }, i) => ({
            x: CASES.left(i),
            width: CASES.width,
            lines: tapes[i]!,
            ahead: caseAhead(i),
            alpha:
              come *
              mix(1, lost ? 0.85 : 0.3, smooth(clamp(way - 1))) *
              mix(1, lost ? 0.6 : 1.7, smooth(clamp(way - 2))),
            ...lensOn(CASES, i, at !== 3),
          })),
        ],
        { ...TAPE, length: lengthOn(view, width, height) },
      );
      seats.forEach((seat, i) => {
        const own = i - sources.length;
        const [ahead, count] =
          own < 0 ? [digAhead(i), sources[i]!.lines.length] : [caseAhead(own), tapes[own]!.length];
        seat.style.transform = `translateY(${((LENS_ROWS - count + ahead) * LENS_ROW).toFixed(1)}px)`;
      });

      const stance = ringOn(width, height);
      const ring = onStage(stance);
      const path = (from: number, to: number) => {
        const count = Math.max(2, Math.ceil(Math.abs(to - from) * 24));
        return Array.from({ length: count + 1 }, (_, i) => {
          const { x, y } = ring(from + ((to - from) * i) / count);
          return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
        }).join("");
      };
      const draw = (name: string, d: string) => {
        for (const el of lines) if (el.dataset.line === name) el.setAttribute("d", d);
      };
      const done = round.current;
      onRound(ringAngle(done));
      // In the next round the first one is still there, and the light begins again.
      draw("done", path(ringAngle(done > 1 ? 1 : 0), ringAngle(done)));
      draw("lap", done > 1 ? path(ringAngle(0), ringAngle(1)) : "");
      if (key === lastPlace) return running;
      lastPlace = key;

      const front = ring(ringAngle(0));
      agent.style.transform = `translate(${front.x.toFixed(1)}px,${front.y.toFixed(1)}px) scale(${view.fit.toFixed(4)}) translate(-50%,-50%)`;
      // The line of words keeps under the Agent.
      box.parentElement!.parentElement!.style.setProperty(
        "--under",
        `${(front.y + (AGENT.height / 2) * view.fit).toFixed(1)}px`,
      );
      draw("ring", path(0, Math.PI * 2));
      for (const name of names) {
        const { x, y } = ring(ringAngle(+name.dataset.round!));
        name.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
      }
      for (const sheet of sheets) {
        const { x, y, near } = see({ x: +sheet.dataset.x!, y: 0, z: HEAD_Z });
        sheet.style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) scale(${(near * view.scale).toFixed(4)})`;
      }
      /** Down from the lens to the ring, and along it to the edge of the Agent's card. */
      const toAgent = (field: Field, i: number) => {
        const foot = see({ x: field.left(i) + field.width / 2, y: 0, z: HEAD_Z });
        const edge = (AGENT.width / 2) * view.fit;
        const off = foot.x - front.x;
        if (Math.abs(off) < edge)
          return `M${foot.x.toFixed(1)} ${foot.y.toFixed(1)}V${(front.y - (AGENT.height / 2) * view.fit).toFixed(1)}`;
        const from = frontAt(stance, foot.x, foot.y);
        const start = ring(from);
        const to = frontAt(stance, front.x + Math.sign(off) * edge);
        return `M${start.x.toFixed(1)} ${foot.y.toFixed(1)}${path(from, to).replace("M", "L")}`;
      };
      sources.forEach((_, i) => draw(`found-${i}`, toAgent(SOURCES, i)));
      cases.forEach(({ lost }, i) => lost && draw(`lost-${i}`, toAgent(CASES, i)));
      return running;
    });
  }, [stage, where, onRound, sources, cases, tapes, now, goal, still]);

  const lostCount = cases.filter(({ lost }) => lost).length;
  return (
    <div
      ref={stage}
      className="tl-stage"
      role="img"
      aria-label={T.figure}
      data-beat={beat}
      data-still={still}
      data-seen={seen}
    >
      <svg className="tl-lines" aria-hidden="true">
        <path data-line="ring" className="tl-ring" />
        <path data-line="lap" className="tl-lap" />
        <path data-line="done" className="tl-done" />
      </svg>
      <canvas className="tl-lines" aria-hidden="true" />
      <div className="tl-field" data-field="sources">
        {sources.map(({ name, lines }, i) => (
          <Lens key={name} field={sourcesOf(sources.length)} index={i} lines={lines} name={name} />
        ))}
      </div>
      <div className="tl-field" data-field="cases">
        {cases.map(({ lost }, i) => (
          <Lens
            key={i}
            field={CASES}
            index={i}
            lines={tapes[i]!}
            name={T.evaluator(i + 1)}
            mark={<b data-lost={lost}>{lost ? T.lost : T.full}</b>}
            lost={lost}
          />
        ))}
      </div>
      <svg className="tl-lines" aria-hidden="true">
        {sources.map(({ name }, i) => (
          <Signal key={name} line={`found-${i}`} on={now === 0 || now === 4} />
        ))}
        {cases.map(
          ({ lost }, i) => lost && <Signal key={i} line={`lost-${i}`} on={now === 2} lost />,
        )}
      </svg>
      <div className="tl-agent-seat" style={AGENT}>
        <AgentCard version={version} cases={cases} scored={beat > 0}>
          {(beat === 0 || beat === 4) && <span className="tl-late">{T.found}</span>}
          {beat === 1 && <span className="tl-late">{T.lostCount(lostCount)}</span>}
          {beat === 2 && <span className="tl-late">{T.cause}</span>}
          {beat === 3 && <span className="tl-added">{T.change}</span>}
        </AgentCard>
      </div>
      {STEPS.map((id, i) => (
        <div
          key={id}
          className="tl-name"
          data-round={DONE_AT[i]}
          data-at={["left", "back", "right"][i]}
          data-on={STEP_OF[beat] === i}
        >
          <span>{T.steps[id].name}</span>
        </div>
      ))}
    </div>
  );
}
