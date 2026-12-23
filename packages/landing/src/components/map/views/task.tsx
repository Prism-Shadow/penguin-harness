/**
 * One Task as a UML sequence diagram: a head and a dashed lifeline for everybody who takes part,
 * the messages between them from top to bottom, and frames for what repeats or may not happen.
 * It is one CSS grid of two columns per lifeline and one row per message, so nothing is measured;
 * on a phone the same list reads as numbered steps.
 */
import { useMemo } from "react";
import type { CSSProperties } from "react";
import type { Text } from "../../../../../docs/map/src/types";
import {
  LIFELINES,
  MESSAGES,
  STEPS,
  isFrame,
  lifelineKey,
  messagesOf,
  task,
} from "../../../lib/map/views/task";
import type { Frame, LifelineId, Message } from "../../../lib/map/views/task";
import type { ViewProps } from "../../../lib/map/views/types";
import { Box, Diagram, useDiagram } from "./kit";
import "./task.css";

const at = (id: LifelineId): number => LIFELINES.findIndex((line) => line.id === id);
/** The grid line on which a lifeline stands: every lifeline has two columns, and stands between. */
const middle = (index: number): number => index * 2 + 2;
const numberOf = (message: Message): number => MESSAGES.indexOf(message) + 1;

type Row =
  | { kind: "message"; message: Message; depth: number }
  /** The first row of a frame holds its name and condition, the last one is its lower edge. */
  | { kind: "open"; frame: Frame; depth: number; end: number }
  | { kind: "close"; depth: number };

function rowsOf(steps: readonly (Message | Frame)[], depth = 0, from = 0): Row[] {
  const rows: Row[] = [];
  for (const step of steps) {
    if (!isFrame(step)) {
      rows.push({ kind: "message", message: step, depth });
      continue;
    }
    const inside = rowsOf(step.steps, depth + 1, from + rows.length + 1);
    const end = from + rows.length + 1 + inside.length;
    rows.push({ kind: "open", frame: step, depth, end }, ...inside, { kind: "close", depth });
  }
  return rows;
}
const ROWS = rowsOf(STEPS);
/** Every row takes the height of its message; the two edges of a frame have their own. */
const TRACKS = ROWS.map(({ kind }) => ({ open: "2rem", close: "0.625rem", message: "auto" })[kind]);
const rowOf = (id: string): number =>
  ROWS.findIndex((row) => row.kind === "message" && row.message.id === id) + 1;

/** When somebody is at work, from one message to another: the narrow bars on the lifelines. */
const ACTIVE: readonly [LifelineId, string, string][] = [
  ["server", "start", "end"],
  ["engine", "hand-over", "end"],
  ["model", "request", "reply"],
  ["tools", "run", "result"],
  ["model", "compact", "compact"],
];

const BETWEEN: Text = { zh: "步骤", en: "steps" };

function MessageRow({ message, row, depth }: { message: Message; row: number; depth: number }) {
  const { locale } = useDiagram();
  const [from, to] = [at(message.from), at(message.to)];
  const [left, right] = from === to ? [from, from + 1] : [Math.min(from, to), Math.max(from, to)];
  const name = (index: number) => LIFELINES[index]!.title[locale];
  return (
    <li
      className="sq-row"
      data-depth={depth}
      data-room={right - left > 1 || from === to ? "" : undefined}
      style={
        {
          "--row": row,
          "--left": middle(left),
          // The words of a message to oneself run on beyond the next lifeline.
          "--right": middle(right) + (from === to ? 1 : 0),
          "--span": right - left,
        } as CSSProperties
      }
    >
      <Box id={`task:${message.id}`} className="sq-message" tone={LIFELINES[from]!.tone}>
        <span className="sq-number">{numberOf(message)}</span>
        <span className="sq-ends">{from === to ? name(from) : `${name(from)} → ${name(to)}`}</span>
        <span className="sq-sentence">{message.line[locale]}</span>
        <span
          className="sq-arrow"
          aria-hidden="true"
          data-way={from === to ? "self" : from < to ? "right" : "left"}
          data-answer={message.answer ? "" : undefined}
        />
      </Box>
    </li>
  );
}

function FrameRow({ row, at: index }: { row: Extract<Row, { kind: "open" }>; at: number }) {
  const { locale } = useDiagram();
  const { frame, depth, end } = row;
  const inside = messagesOf(frame.steps);
  const ends = inside.flatMap((one) => [at(one.from), at(one.to)]);
  const numbers = [numberOf(inside[0]!), numberOf(inside[inside.length - 1]!)];
  const style = {
    "--row": index,
    "--end": end + 2,
    "--left": middle(Math.min(...ends)) - 1,
    "--right": middle(Math.max(...ends)) + 1,
    "--span": Math.max(...ends) - Math.min(...ends) + 1,
  } as CSSProperties;
  return (
    <li className="sq-frame" data-depth={depth} style={style}>
      <span className="sq-tab">{frame.kind}</span>
      <span className="sq-when">[{frame.when[locale]}]</span>
      <span className="sr-only">{`${BETWEEN[locale]} ${[...new Set(numbers)].join("–")}`}</span>
    </li>
  );
}

function Bars() {
  const { stateOf } = useDiagram();
  return ACTIVE.map(([id, first, last]) => {
    const line = LIFELINES[at(id)]!;
    return (
      <span
        key={first}
        className="sq-active"
        aria-hidden="true"
        data-tone={line.tone}
        data-state={stateOf(lifelineKey(line))}
        style={
          {
            "--at": middle(at(id)),
            "--row": rowOf(first) + 1,
            "--end": Math.max(rowOf(last), rowOf(first) + 1) + 1,
          } as CSSProperties
        }
      />
    );
  });
}

export function TaskView(props: ViewProps) {
  const heads = useMemo(() => LIFELINES.map((line) => ({ ...line, key: lifelineKey(line) })), []);
  return (
    <Diagram id="task" data={task} view={props}>
      <ul className="sq-heads">
        {heads.map((line) => (
          <li key={line.id}>
            <Box id={line.key} title={line.title} tone={line.tone} className="sq-head" />
          </li>
        ))}
      </ul>
      <div
        className="sq-body"
        style={{ "--tracks": TRACKS.join(" "), "--rows": ROWS.length } as CSSProperties}
      >
        {LIFELINES.map((line, index) => (
          <span
            key={line.id}
            className="sq-line"
            aria-hidden="true"
            style={{ "--at": middle(index) } as CSSProperties}
          />
        ))}
        <Bars />
        <ol className="sq-rows">
          {ROWS.map((row, index) =>
            row.kind === "message" ? (
              <MessageRow
                key={row.message.id}
                message={row.message}
                row={index + 1}
                depth={row.depth}
              />
            ) : row.kind === "open" ? (
              <FrameRow key={row.frame.id} row={row} at={index + 1} />
            ) : null,
          )}
        </ol>
      </div>
    </Diagram>
  );
}
