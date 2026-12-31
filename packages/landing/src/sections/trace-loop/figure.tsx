/**
 * The figure of the RSI Loop, in one space under one camera (scene.ts). Every step has one thing
 * that leads; what belongs to the others is dimmed, not gone. The sheets are placed by CSS, and
 * the lines between them are drawn by the same arithmetic, on the floor or in the air.
 *
 * `step` says what has happened so far; the CSS makes the motion of it. `camera` is called on every
 * frame with where the camera is, in steps.
 */
import { Fragment, useLayoutEffect } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { onScrollFrame } from "../../lib/scroll/ticker";
import { cameraTransform, project } from "../../lib/space";
import type { Point } from "../../lib/space";
import { Said, Versions } from "./parts";
import { casesFor, conversationFor, fileOf } from "./records";
import type { Case, TraceRecord } from "./records";
import {
  cameraAt,
  CARD_HEIGHT,
  CARD_Z,
  CARDS,
  CASES,
  EDGE,
  FILE_HEAD_Z,
  FILES,
  GLASS_Z,
  HEAD_Z,
  LENS,
  LENS_HEIGHT,
  LENS_NAME,
  LENS_ROW,
  LENS_ROWS,
  onUpright,
  TAPE,
} from "./scene";
import { useSeen } from "./seen";
import { traceLoopStrings } from "./strings";

const at = ({ x, y, z }: Point): CSSProperties => ({
  transform: `translate3d(${x}px,${y}px,${z}px)`,
});
const row = (px: number) => ({ "--row": `${px}px` }) as CSSProperties;

/** Records under one another; `from` numbers them. */
function Records({ records, from = 0 }: { records: readonly TraceRecord[]; from?: number }) {
  return records.map((record, i) => (
    <p key={i} data-type={record.type} data-lost={record.lost}>
      <b>{String(from + i + 1).padStart(3, "0")}</b>
      <i>{record.type}</i>
      <span>{record.text}</span>
    </p>
  ));
}

/** A Trace on the floor, its end at the reader. */
function Tape({
  field,
  index,
  children,
  lost,
}: {
  field: typeof CASES;
  index: number;
  children: ReactNode;
  lost?: boolean;
}) {
  return (
    <div
      className="tl-tape"
      data-lost={lost}
      style={
        {
          ...row(TAPE.row),
          width: field.width,
          height: TAPE.length,
          "--i": index,
          transform: `translate3d(${field.left(index)}px,0,${-TAPE.length}px) rotateX(90deg)`,
        } as CSSProperties
      }
    >
      <div className="tl-records">{children}</div>
    </div>
  );
}

/** Who reads a Trace stands on it as a lens: what it reads faces us, sharp and large. */
function Lens({
  field,
  index,
  z,
  name,
  rest,
  children,
}: {
  field: typeof CASES;
  index: number;
  z: number;
  name: string;
  /** How many lines have gone by above it when it has come to rest. */
  rest: number;
  children: ReactNode;
}) {
  return (
    <div className="tl-up" style={at({ x: field.left(index), y: 0, z })}>
      <div
        className="tl-lens"
        style={
          {
            ...row(LENS_ROW),
            width: field.width,
            height: LENS_HEIGHT,
            "--i": index,
          } as CSSProperties
        }
      >
        <div className="tl-lens-name" style={{ height: LENS_NAME }}>
          {name}
        </div>
        <div className="tl-lens-view" style={{ height: LENS_ROWS * LENS_ROW }}>
          <div className="tl-lens-seat" style={{ top: -rest * LENS_ROW }}>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

/** A case: the Trace of its run, which every version writes anew, and the one who reads it. */
function Reading({
  index,
  item,
  version,
  reader,
  name,
}: {
  index: number;
  item: Case;
  version: 1 | 2;
  /** Another reader is another lens: it arrives, and the one before has left. */
  reader: string;
  name: string | undefined;
}) {
  const records = item.records[version];
  // The same turns come round: a Trace is far longer than one of them.
  const long = [...records, ...records];
  const fee = long.findLastIndex((record) => record.type === "tool_call_output");
  return (
    <>
      <Tape field={CASES} index={index} lost={item.lost}>
        <Records records={[...long, ...records.slice(1, 4)]} />
      </Tape>
      {name && (
        <Lens key={reader} field={CASES} index={index} z={HEAD_Z} name={name} rest={fee}>
          <div className="tl-records">
            <Records records={long} />
          </div>
        </Lens>
      )}
    </>
  );
}

function Card({
  name,
  title,
  children,
}: {
  name: keyof typeof CARDS;
  title: ReactNode;
  children: ReactNode;
}) {
  const { x, width } = CARDS[name];
  return (
    <div className="tl-up" style={at({ x: x - width / 2, y: 0, z: CARD_Z })}>
      <div className="tl-card" data-card={name} style={{ width, height: CARD_HEIGHT }}>
        <div className="tl-card-title">{title}</div>
        {children}
      </div>
    </div>
  );
}

/** A line that carries something in the step `at`: it is drawn, it glows, and a light runs on it. */
function Signal({
  line,
  at: own,
  step,
  still,
  lost,
}: {
  line: string;
  at: number;
  step: number;
  still: boolean;
  lost?: boolean;
}) {
  // The change stays on its way until the gate has let it through.
  const stays = still ? own === 2 || own === 3 : own === 3 && step === 4;
  return (
    <g
      className="tl-signal"
      data-at={own}
      data-line-of={line}
      data-lost={lost}
      data-on={stays ? "stays" : own === step}
    >
      <path data-line={line} pathLength={1} className="tl-glow" />
      <path data-line={line} pathLength={1} />
      <path data-line={line} pathLength={1} className="tl-light" />
    </g>
  );
}

export function TraceFigure({
  step,
  still,
  where,
}: {
  step: number;
  /** One picture for the whole loop, where nothing may move. */
  still: boolean;
  /** Where the camera is, in steps; asked on every frame that is drawn. */
  where: () => number;
}) {
  const { locale } = useSiteLocale();
  const T = traceLoopStrings(locale);
  const { ref: stage, seen } = useSeen<HTMLDivElement>();
  const cases = casesFor(locale);
  const files = conversationFor(locale);

  useLayoutEffect(() => {
    const box = stage.current;
    if (!box) return;
    const camera = box.querySelector<HTMLElement>(".tl-camera")!;
    const lines = [...box.querySelectorAll<SVGPathElement>("[data-line]")];
    let last = "";
    return onScrollFrame(() => {
      const [width, height, way] = [box.clientWidth, box.clientHeight, where()];
      const key = `${width} ${height} ${way.toFixed(4)}`;
      if (key === last) return false;
      last = key;
      const view = cameraAt(way, width, height);
      const eye = { x: width / 2, y: height / 2 };
      camera.style.transform = cameraTransform(view);
      box.style.setProperty("--face", `${-view.pitch}deg`);
      box.style.setProperty("--turn", `${-view.yaw}deg`);
      const line = (...points: (readonly [x: number, z: number, y?: number])[]) =>
        `M${points
          .map(([x, z, y = 0]) => {
            const seen = project(view, eye, { x, y, z }, LENS);
            return `${seen.x.toFixed(1)} ${seen.y.toFixed(1)}`;
          })
          .join("L")}`;
      const draw = (name: string, d: string) => {
        for (const el of lines) if (el.dataset.line === name) el.setAttribute("d", d);
      };

      const far = -TAPE.length - 26;
      const out = EDGE + 14;
      const { habit, note, cause, change, gate } = CARDS;
      const middle = (i: number) => CASES.left(i) + CASES.width / 2;
      /** On a standing sheet, `up` px from its foot. */
      const on = (x: number, z: number, up: number) => {
        const seat = onUpright(view.pitch, z, up);
        return [x, seat.z, seat.y] as const;
      };
      /** Where a line on the floor at `z` turns, to rise straight to the top of a card. */
      const under = (card: { x: number }, z: number) => {
        const [x, cz, cy] = on(card.x, CARD_Z, CARD_HEIGHT);
        const top = project(view, eye, { x, y: cy, z: cz }, LENS).near;
        const seen = project(view, eye, { x: 0, y: 0, z }, LENS).near;
        return view.pivot.x + ((x - view.pivot.x) * top) / seen;
      };
      const join = GLASS_Z + 34;
      /** Into a card from the floor in front of the glass. */
      const into = (card: { x: number }) =>
        [[under(card, join), join], on(card.x, CARD_Z, CARD_HEIGHT)] as const;
      /** From a row in a lens, down beside its tape and to the card it is reason for. */
      const found = (left: number, z: number, card: { x: number }) => {
        const side = left - TAPE.gap / 2;
        const up = LENS_HEIGHT - LENS_NAME - LENS_ROW / 2;
        return line(on(left, z, up), on(side, z, up), [side, z], [side, join], ...into(card));
      };
      draw(
        "floor",
        [FILES, CASES].map((field) => line([field.at - out, far], [field.at + out, far])).join(""),
      );
      files.forEach((_, i) => draw(`habit-${i}`, found(FILES.left(i), FILE_HEAD_Z, habit)));
      const fact = FILES.left(2) + FILES.width / 2;
      draw("fact", line([fact, FILE_HEAD_Z], [fact, join], ...into(note)));
      cases.forEach((item, i) => {
        draw(`pass-${i}`, line([middle(i), 4], [middle(i), join]));
        draw(`score-${i}`, line([middle(i), 4], [middle(i), join], ...into(gate)));
        if (item.lost) draw(`lost-${i}`, found(CASES.left(i), HEAD_Z, cause));
      });
      draw(
        "to-change",
        line(
          on(cause.x + cause.width / 2, CARD_Z, CARD_HEIGHT / 2),
          on(change.x - change.width / 2, CARD_Z, CARD_HEIGHT / 2),
        ),
      );
      const front = CARD_Z + 26;
      draw(
        "again",
        line([change.x, CARD_Z], [change.x, front], [out, front], [out, far], [middle(0), far]),
      );
      draw("back", line([gate.x, CARD_Z], [gate.x, front], [-out, front], [-out, far]));
      return false;
    });
  }, [stage, where, cases, files]);

  /** Nothing starts before the figure is seen. */
  const now = { step: seen ? step : -1, still };
  const reader = step === 1 ? "evaluate" : step === 2 ? "optimize" : "retest";
  return (
    <div
      ref={stage}
      className="tl-stage"
      role="img"
      aria-label={T.figure}
      data-step={step}
      data-still={still}
      data-seen={seen}
      style={{ perspective: LENS }}
    >
      <svg className="tl-lines" aria-hidden="true">
        <path data-line="floor" className="tl-hair" />
        <path data-line="back" className="tl-back" />
        <Signal line="again" at={3} {...now} />
      </svg>
      <div className="tl-camera">
        <div className="tl-field" data-field="files">
          {files.map((messages, i) => (
            <Fragment key={i}>
              <Tape field={FILES} index={i}>
                <Records records={fileOf(messages)} />
              </Tape>
              <Lens
                field={FILES}
                index={i}
                z={FILE_HEAD_Z}
                name={T.look(i + 1)}
                rest={messages.length - LENS_ROWS}
              >
                <Said messages={messages} />
              </Lens>
              <div className="tl-up" style={at({ x: FILES.left(i), y: 0, z: 6 })}>
                <div className="tl-result" style={{ width: FILES.width }}>
                  <span>{`…_00${i + 1}.jsonl`}</span>
                  <span>{T.compacted}</span>
                </div>
              </div>
            </Fragment>
          ))}
          <Card name="habit" title={T.habitFile}>
            <p>{T.habit}</p>
          </Card>
          <Card name="note" title={T.note}>
            <p>{T.fact}</p>
          </Card>
        </div>
        <div className="tl-field" data-field="cases">
          {cases.map((item, i) => (
            <Reading
              key={item.name}
              index={i}
              item={item}
              version={step < 3 ? 1 : 2}
              reader={reader}
              name={
                reader !== "optimize" ? T.evaluator(i + 1) : item.lost ? T.optimizer : undefined
              }
            />
          ))}
          <div className="tl-up" style={at({ x: -EDGE, y: 0, z: GLASS_Z })}>
            <div className="tl-glass" style={{ width: EDGE * 2 }}>
              <span className="tl-stopped">{T.rubric}</span>
              <strong>{T.barrier}</strong>
              <span className="tl-passed">{T.score}</span>
            </div>
          </div>
          {cases.map((item, i) => (
            <div key={item.name} className="tl-up" style={at({ x: CASES.left(i), y: 0, z: 6 })}>
              <div className="tl-result" data-lost={item.lost} style={{ width: CASES.width }}>
                <span>{item.name}</span>
                <b data-of="1">{item.lost ? T.lost : T.full}</b>
                <b data-of="2">{T.full}</b>
              </div>
            </div>
          ))}
          <Card
            name="cause"
            title={
              <>
                {T.optimizer}
                <span>{T.cause}</span>
              </>
            }
          >
            <p>{T.causeText}</p>
          </Card>
          <Card
            name="change"
            title={
              <>
                {T.file}
                <span>{T.change}</span>
              </>
            }
          >
            <p className="tl-added">{T.changeText}</p>
          </Card>
          <Card
            name="gate"
            title={
              <>
                {T.gate}
                <span>{T.back}</span>
              </>
            }
          >
            <Versions cases={cases} next={T.next} />
          </Card>
        </div>
      </div>
      <svg className="tl-lines" aria-hidden="true">
        {files.map((_, i) => (
          <Signal key={i} line={`habit-${i}`} at={0} {...now} />
        ))}
        <Signal line="fact" at={0} {...now} />
        {cases.map((item, i) => (
          <Fragment key={item.name}>
            <Signal line={`pass-${i}`} at={1} {...now} />
            {item.lost && <Signal line={`lost-${i}`} at={2} {...now} lost />}
            <Signal line={`score-${i}`} at={4} {...now} />
          </Fragment>
        ))}
        <Signal line="to-change" at={2} {...now} />
      </svg>
      <span className="tl-mode" data-mode="explore">
        {T.explore}
      </span>
      <span className="tl-mode" data-mode="evolve">
        {T.evolve}
      </span>
      <span className="tl-demo">{T.demo}</span>
    </div>
  );
}
