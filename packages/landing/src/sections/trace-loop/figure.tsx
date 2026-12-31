/**
 * The figure of the RSI Loop, in one space under one camera (scene.ts): several Agents that read
 * Traces at the same time. Every beat has one thing that leads; what has been read steps back.
 *
 * The tapes are drawn on a canvas (tapes.ts), and what stands on them are sheets that face the
 * reader, so a place and a size is all they need: no browser's own 3D is asked for.
 *
 * `beat` says what has happened so far. `where` is asked on every frame that is drawn, and says
 * where the camera is, in beats.
 */
import { useLayoutEffect, useMemo, useRef } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { onScrollFrame } from "../../lib/scroll/ticker";
import { clamp, mix, smooth } from "../../lib/space";
import { Version } from "./parts";
import { casesFor, conversationFor } from "./records";
import {
  cameraAt,
  CARD_HEIGHT,
  CARD_Z,
  CARDS,
  CASES,
  HEAD_Z,
  JOIN_Z,
  LENS_HEIGHT,
  LENS_NAME,
  LENS_ROW,
  LENS_ROWS,
  onUpright,
  seenFrom,
  TALK,
  TAPE,
} from "./scene";
import type { Field } from "./scene";
import { useSeen } from "./seen";
import { traceLoopStrings } from "./strings";
import { fitCanvas, paintTapes, runAt } from "./tapes";
import type { TapeLine } from "./tapes";

/** How many lines run by while a Trace is read, and for how long, s. */
const TALK_RUN = { lines: 9, seconds: 1.8 };
const CASE_RUN = { lines: 12, seconds: 2.4 };
/** The five do not read at one pace. */
const pace = (i: number) => CASE_RUN.seconds + i * 0.16;

/** A sheet that stands on the floor and faces the reader, its foot at `x`, `z`. */
const Sheet = ({ x, z, children }: { x: number; z: number; children: ReactNode }) => (
  <div className="tl-sheet" data-x={x} data-z={z}>
    {children}
  </div>
);

/** Who reads a tape: a lens that stands on it, and shows what lies under it sharp and large. */
function Lens({
  field,
  index = 0,
  lines,
  name,
  mark,
  lost,
}: {
  field: Field;
  index?: number;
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
    <Sheet x={field.left(index)} z={HEAD_Z}>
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
    </Sheet>
  );
}

function Card({ name, children }: { name: keyof typeof CARDS; children: ReactNode }) {
  const { x, width } = CARDS[name];
  return (
    <Sheet x={x - width / 2} z={CARD_Z}>
      <div className="tl-card" data-card={name} style={{ width, height: CARD_HEIGHT }}>
        {children}
      </div>
    </Sheet>
  );
}

/** A line that carries something in its beat: it is drawn, it glows, and a light runs on it. */
const Signal = ({ line, on, lost }: { line: string; on: boolean; lost?: boolean }) => (
  <g className="tl-signal" data-line-of={line} data-lost={lost} data-on={on}>
    <path data-line={line} pathLength={1} className="tl-glow" />
    <path data-line={line} pathLength={1} />
    <path data-line={line} pathLength={1} className="tl-light" />
  </g>
);

export function TraceFigure({
  beat,
  still,
  where,
}: {
  beat: number;
  /** One picture, where nothing may move. */
  still: boolean;
  where: () => number;
}) {
  const { locale } = useSiteLocale();
  const T = traceLoopStrings(locale);
  const { ref: stage, seen } = useSeen<HTMLDivElement>();
  const talk = conversationFor(locale);
  const cases = useMemo(() => casesFor(locale), [locale]);
  // The same turns come round: a Trace is far longer than one of them. v2's follows on v1's.
  const tapes = useMemo(
    () => cases.map(({ runs }) => [...runs[1], ...runs[1], ...runs[beat < 3 ? 1 : 2]]),
    [cases, beat],
  );
  /** The beat the tapes run in, and since when. */
  const run = useRef({ beat: -1, since: 0 });
  /** Nothing starts before the figure is seen. */
  const now = seen ? beat : -1;

  useLayoutEffect(() => {
    if (run.current.beat !== now) run.current = { beat: now, since: performance.now() };
    const box = stage.current;
    const canvas = box?.querySelector("canvas");
    const ctx = canvas?.getContext("2d");
    if (!box || !canvas || !ctx) return;
    const sheets = [...box.querySelectorAll<HTMLElement>(".tl-sheet")];
    const seats = [...box.querySelectorAll<HTMLElement>(".tl-lens-seat")];
    const lines = [...box.querySelectorAll<SVGPathElement>("[data-line]")];
    let last = "";
    let lastPlace = "";
    return onScrollFrame((time) => {
      const [width, height, way] = [box.clientWidth, box.clientHeight, where()];
      const elapsed = still ? Infinity : time - run.current.since;
      const at = run.current.beat;
      const left = ({ lines, seconds }: typeof TALK_RUN) => lines * (1 - runAt(elapsed, seconds));
      const talkAhead = at < 0 ? TALK_RUN.lines : at === 0 ? left(TALK_RUN) : 0;
      const caseAhead = (i: number) => {
        if (at < 1) return CASE_RUN.lines;
        // The new run follows on the old one, which is as long as `cases` has it.
        const lines = at === 3 ? cases[i]!.runs[2].length : CASE_RUN.lines;
        return at === 2 ? 0 : left({ lines, seconds: pace(i) });
      };
      const running = elapsed < pace(cases.length) * 1000;
      const key = `${width} ${height} ${way.toFixed(4)}`;
      if (!running && key === last) return false;
      last = running ? "" : key;

      const view = cameraAt(way, width, height);
      const see = seenFrom(view, width, height);
      const size = { length: TAPE.length, row: TAPE.row, font: TAPE.font, inset: TAPE.inset };
      /** Where a lens is seen; in the last beat there is none. */
      const lensOn = (field: Field, i: number) => {
        if (at === 3) return {};
        const { x, y, near } = see({ x: field.left(i), y: 0, z: HEAD_Z });
        const scale = near * view.scale;
        const height = LENS_HEIGHT * scale;
        return { under: { x, y: y - height, width: field.width * scale, height } };
      };
      const come = smooth(clamp(way * 1.6 - 0.4));
      paintTapes(
        ctx,
        fitCanvas(canvas),
        (x, z) => see({ x, y: 0, z }),
        [
          {
            x: TALK.left(0),
            width: TALK.width,
            lines: talk,
            ahead: talkAhead,
            alpha: 1 - smooth(clamp(way * 1.8)),
            ...lensOn(TALK, 0),
          },
          ...cases.map(({ lost }, i) => ({
            x: CASES.left(i),
            width: CASES.width,
            lines: tapes[i]!,
            ahead: caseAhead(i),
            alpha:
              come *
              mix(1, lost ? 0.85 : 0.3, smooth(clamp(way - 1))) *
              mix(1, lost ? 0.6 : 1.7, smooth(clamp(way - 2))),
            ...lensOn(CASES, i),
          })),
        ],
        size,
      );
      seats.forEach((seat, i) => {
        const [ahead, count] =
          i === 0 ? [talkAhead, talk.length] : [caseAhead(i - 1), tapes[i - 1]!.length];
        seat.style.transform = `translateY(${((LENS_ROWS - count + ahead) * LENS_ROW).toFixed(1)}px)`;
      });
      if (key === lastPlace) return running;
      lastPlace = key;

      for (const sheet of sheets) {
        const { x, y, near } = see({ x: +sheet.dataset.x!, y: 0, z: +sheet.dataset.z! });
        sheet.style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) scale(${(near * view.scale).toFixed(4)})`;
      }
      const line = (...points: (readonly [x: number, z: number, y?: number])[]) =>
        `M${points
          .map(([x, z, y = 0]) => {
            const point = see({ x, y, z });
            return `${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
          })
          .join("L")}`;
      const draw = (name: string, d: string) => {
        for (const el of lines) if (el.dataset.line === name) el.setAttribute("d", d);
      };
      /** On a card, `up` px from its foot. */
      const on = (x: number, up: number) => {
        const seat = onUpright(view.pitch, CARD_Z, up);
        return [x, seat.z, seat.y] as const;
      };
      const half = CARD_HEIGHT / 2;
      const { habit, cause, v1, change, v2 } = CARDS;
      draw("habit", line([habit.x, HEAD_Z], on(habit.x, CARD_HEIGHT)));
      cases.forEach(({ lost }, i) => {
        const x = CASES.left(i) + CASES.width / 2;
        if (lost)
          draw(
            `lost-${i}`,
            line([x, HEAD_Z], [x, JOIN_Z], [cause.x, JOIN_Z], on(cause.x, CARD_HEIGHT)),
          );
      });
      const end = (card: { x: number; width: number }, side: 1 | -1) =>
        on(card.x + (side * card.width) / 2, half);
      draw("change", line(end(v1, 1), end(change, -1)));
      draw("next", line(end(change, 1), end(v2, -1)));
      const front = CARD_Z + 34;
      draw("back", line([v2.x, CARD_Z], [v2.x, front], [v1.x, front], [v1.x, CARD_Z]));
      return running;
    });
  }, [stage, where, cases, talk, tapes, now, still]);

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
      <canvas className="tl-lines" aria-hidden="true" />
      <svg className="tl-lines" aria-hidden="true">
        <path data-line="back" className="tl-back" />
      </svg>
      <div className="tl-field" data-field="talk">
        <Lens field={TALK} lines={talk} name={T.looker} />
        <Card name="habit">{T.habit}</Card>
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
        <Card name="cause">
          <i>{T.optimizer}</i>
          {T.cause}
        </Card>
        <Card name="v1">
          <Version of={1} cases={cases} />
        </Card>
        <Card name="change">
          <span className="tl-added">{T.change}</span>
        </Card>
        <Card name="v2">
          <Version of={2} cases={cases} />
        </Card>
      </div>
      <svg className="tl-lines" aria-hidden="true">
        <Signal line="habit" on={now === 0} />
        {cases.map(
          ({ lost }, i) => lost && <Signal key={i} line={`lost-${i}`} on={now === 2} lost />,
        )}
        <Signal line="change" on={now === 3} />
        <Signal line="next" on={now === 3} />
      </svg>
      <span className="tl-demo">{T.demo}</span>
    </div>
  );
}
