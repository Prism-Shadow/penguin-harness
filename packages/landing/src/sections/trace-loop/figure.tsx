/**
 * The figure of the RSI Loop, in one space under one camera (scene.ts). Every step has one thing
 * that leads; what belongs to the others is dimmed, not gone. The sheets are placed by CSS, and
 * the lines between them are drawn by the same arithmetic, on the floor or in the air.
 *
 * `step` says what has happened so far; the CSS makes the motion of it. `camera` is called on every
 * frame with where the camera is, in steps.
 */
import { useLayoutEffect, useRef } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { onScrollFrame } from "../../lib/flight/ticker";
import { cameraTransform, project } from "../../lib/space";
import type { Point } from "../../lib/space";
import { casesFor, conversationFor } from "./records";
import type { Case, TraceRecord } from "./records";
import {
  cameraAt,
  CARD_HEIGHT,
  CARD_Z,
  CARDS,
  EDGE,
  GLASS_Z,
  HEAD_Z,
  LENS,
  LENS_NAME,
  LENS_ROWS,
  NOTES_AT,
  onUpright,
  SHEET,
  sheetAt,
  TAPE,
  tapeX,
} from "./scene";
import { traceLoopStrings } from "./strings";

const at = ({ x, y, z }: Point): CSSProperties => ({
  transform: `translate3d(${x}px,${y}px,${z}px)`,
});
/** The first record a lens shows when it has come to rest; the one after it is where points go. */
const REST_AT = 29;

/** What follows on the tape after its last whole turn, so that a lens stands on what it shows. */
const AFTER = 3;

/** The records of a run, twice: the same turns come round, and a Trace is far longer than this. */
function Records({ records }: { records: readonly TraceRecord[] }) {
  return [records, records, records.slice(1, 1 + AFTER)].map((part, round) =>
    part.map((record, i) => (
      <p key={`${round}-${i}`} data-type={record.type} data-lost={round === 1 && record.lost}>
        <b>{String(round * records.length + i + 1).padStart(3, "0")}</b>
        <i>{record.type}</i>
        <span>{record.text}</span>
      </p>
    )),
  );
}

/** A Trace on the floor and the Evaluator that reads it: the records run on under its lens. */
function Reading({
  index,
  item,
  version,
  name,
}: {
  index: number;
  item: Case;
  version: 1 | 2;
  name: string;
}) {
  const records = item.records[version];
  const rest = (records.length + REST_AT) * TAPE.row;
  const x = tapeX(index);
  return (
    <>
      <div
        className="tl-tape"
        data-lost={item.lost}
        style={
          {
            width: TAPE.width,
            height: TAPE.length,
            "--i": index,
            transform: `translate3d(${x}px,0,${-TAPE.length}px) rotateX(90deg)`,
          } as CSSProperties
        }
      >
        <div className="tl-records">
          <Records records={records} />
        </div>
      </div>
      <div className="tl-up" style={at({ x, y: 0, z: HEAD_Z })}>
        <div
          className="tl-lens"
          data-lost={item.lost}
          style={
            {
              width: TAPE.width,
              height: LENS_NAME + LENS_ROWS * TAPE.row,
              "--i": index,
            } as CSSProperties
          }
        >
          <div className="tl-lens-name">{name}</div>
          <div className="tl-lens-view">
            <div className="tl-lens-seat" style={{ top: -rest }}>
              <div className="tl-records">
                <Records records={records} />
              </div>
            </div>
          </div>
        </div>
      </div>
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

export function TraceFigure({
  step,
  where,
}: {
  step: number;
  /** Where the camera is, in steps; asked on every frame that is drawn. */
  where: () => number;
}) {
  const { locale } = useSiteLocale();
  const T = traceLoopStrings(locale);
  const stage = useRef<HTMLDivElement>(null);
  const cases = casesFor(locale);
  const files = conversationFor(locale);

  useLayoutEffect(() => {
    const box = stage.current;
    if (!box) return;
    const camera = box.querySelector<HTMLElement>(".tl-camera")!;
    const lines = new Map(
      [...box.querySelectorAll<SVGPathElement>("[data-line]")].map((el) => [el.dataset.line!, el]),
    );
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
      const draw = (name: string, d: string) => lines.get(name)?.setAttribute("d", d);

      const far = -TAPE.length - 26;
      const out = EDGE + 26;
      const { cause, change, gate } = CARDS;
      const middle = (i: number) => tapeX(i) + TAPE.width / 2;
      /** On a standing sheet, `up` px from its foot. */
      const on = (x: number, z: number, up: number) => {
        const seat = onUpright(view.pitch, z, up);
        return [x, seat.z, seat.y] as const;
      };
      /** Where a line on the floor at `z` turns to rise straight to the top of a card. */
      const under = (x: number, z: number) => {
        const [cx, cz, cy] = on(x, CARD_Z, CARD_HEIGHT);
        const top = project(view, eye, { x: cx, y: cy, z: cz }, LENS).near;
        return (x * top) / project(view, eye, { x: 0, y: 0, z }, LENS).near;
      };
      draw(
        "floor",
        cases
          .map((_, i) => line([middle(i), 0], [middle(i), GLASS_Z + 22]))
          .concat(line([-out, far], [out, far]), line([-out, far], [-out, 0]))
          .join(""),
      );
      // Down beside the tape, through the glass, and together into the one cause.
      const join = GLASS_Z + 34;
      const lostAt = (LENS_ROWS - 1.5) * TAPE.row;
      cases.forEach((item, i) => {
        if (!item.lost) return;
        const left = tapeX(i);
        const side = left - TAPE.gap / 2;
        draw(
          `lost-${i}`,
          line(
            on(left, HEAD_Z, lostAt),
            on(side, HEAD_Z, lostAt),
            [side, HEAD_Z],
            [side, join],
            [under(cause.x, join), join],
            on(cause.x, CARD_Z, CARD_HEIGHT),
          ),
        );
      });
      const beside = (from: { x: number; width: number }, to: { x: number; width: number }) =>
        line(
          on(from.x + from.width / 2, CARD_Z, CARD_HEIGHT / 2),
          on(to.x - to.width / 2, CARD_Z, CARD_HEIGHT / 2),
        );
      draw("to-change", beside(cause, change));
      const front = CARD_Z + 26;
      draw(
        "again",
        line([change.x, CARD_Z], [change.x, front], [out, front], [out, far], [middle(0), far]),
      );
      cases.forEach((_, i) =>
        draw(
          `score-${i}`,
          line(
            [middle(i), 0],
            [middle(i), join],
            [under(gate.x, join), join],
            on(gate.x, CARD_Z, CARD_HEIGHT),
          ),
        ),
      );
      draw("back", line([gate.x, CARD_Z], [gate.x, front], [-out, front], [-out, far]));
      // From the sheet looked at last to what is kept of it.
      const seat = sheetAt(2);
      const right = seat.x + SHEET.width;
      draw(
        "found",
        [56, 120]
          .map((down) => line([right, seat.z, seat.y + down], [NOTES_AT.x, seat.z, seat.y + down]))
          .join(""),
      );
      return false;
    });
  }, [where, cases]);

  return (
    <div
      ref={stage}
      className="tl-stage"
      role="img"
      aria-label={T.figure}
      data-step={step}
      style={{ perspective: LENS }}
    >
      <svg className="tl-lines" aria-hidden="true">
        <path data-line="floor" className="tl-hair" />
        <path data-line="back" className="tl-back" />
        <path data-line="again" className="tl-again" pathLength={1} />
        <path data-line="found" className="tl-found" pathLength={2} />
      </svg>
      <div className="tl-camera">
        <div className="tl-behind">
          {files.map((file, i) => (
            <div key={i} className="tl-place" style={at(sheetAt(i))}>
              <div
                className="tl-sheet"
                style={{ width: SHEET.width, height: SHEET.height, "--i": i } as CSSProperties}
              >
                <p className="tl-file">
                  {`…_00${i + 1}.jsonl`}
                  <span>{T.compacted}</span>
                  <b>{T.look(i + 1)}</b>
                </p>
                {file.map((message) => (
                  <p
                    key={message.text}
                    className="tl-said"
                    data-who={message.who}
                    data-found={message.habit ? "habit" : message.fact ? "fact" : undefined}
                  >
                    <i>{message.who === "user" ? T.user : "Agent"}</i>
                    <span>{message.text}</span>
                  </p>
                ))}
                <div className="tl-look" />
              </div>
            </div>
          ))}
          <div className="tl-place" style={at(NOTES_AT)}>
            <div className="tl-notes">
              <div className="tl-card" data-card="habit">
                <div className="tl-card-title">{T.habitFile}</div>
                <p>{T.habit}</p>
              </div>
              <div className="tl-card" data-card="note">
                <div className="tl-card-title">{T.note}</div>
                <p>{T.fact}</p>
              </div>
            </div>
          </div>
        </div>
        <div className="tl-front">
          {cases.map((item, i) => (
            <Reading
              key={item.name}
              index={i}
              item={item}
              version={step < 3 ? 1 : 2}
              name={T.evaluator(i + 1)}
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
            <div key={item.name} className="tl-up" style={at({ x: tapeX(i), y: 0, z: 6 })}>
              <div className="tl-result" data-lost={item.lost} style={{ width: TAPE.width }}>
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
            <div className="tl-versions">
              {[1, 2].map((version) => (
                <div key={version} data-version={version}>
                  <b>v{version}</b>
                  {cases.map((item) => (
                    <i key={item.name} data-lost={version === 1 && item.lost} />
                  ))}
                </div>
              ))}
              <strong>{T.next}</strong>
            </div>
          </Card>
        </div>
      </div>
      <svg className="tl-lines" aria-hidden="true">
        {cases.map((item, i) =>
          item.lost ? (
            <path key={item.name} data-line={`lost-${i}`} className="tl-lost" pathLength={1} />
          ) : null,
        )}
        <path data-line="to-change" className="tl-signal" data-at="2" pathLength={1} />
        {cases.map((item, i) => (
          <path
            key={item.name}
            data-line={`score-${i}`}
            className="tl-signal"
            data-at="4"
            pathLength={1}
          />
        ))}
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
