/**
 * The RSI Loop for a narrow screen: the same run told downwards, one picture for each step, under
 * its words. Nothing is held and nothing follows the scroll; a picture plays once, when it is seen.
 */
import type { CSSProperties, ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { useVisibleActivity } from "../../lib/visible-activity";
import { Said, Versions } from "./parts";
import { casesFor, conversationFor } from "./records";
import type { Case, TraceRecord } from "./records";
import type { Step } from "./scene";
import { useSeen } from "./seen";
import { traceLoopStrings } from "./strings";

const Rows = ({ records }: { records: readonly TraceRecord[] }) => (
  <div className="tl-records">
    {records.map((record, i) => (
      <p key={i} data-type={record.type} data-lost={record.lost}>
        <i>{record.type}</i>
        <span>{record.text}</span>
      </p>
    ))}
  </div>
);

const feeAt = (records: readonly TraceRecord[]) =>
  records.findLastIndex((record) => record.type === "tool_call_output");

/** Who reads, as a lens at the near end of a tape: `lines` of 22 px go by, the last ones stay. */
function Lens({
  index = 0,
  name,
  rows,
  row = 22,
  shown,
  wide,
  children,
}: {
  index?: number;
  name: string;
  /** All lines, their height, and how many of them the lens shows. */
  rows: number;
  row?: number;
  shown: number;
  wide?: boolean;
  children: ReactNode;
}) {
  const style = {
    "--i": index,
    "--row": `${row}px`,
    "--all": `${rows * row}px`,
    "--window": `${shown * row}px`,
  } as CSSProperties;
  return (
    <div className="tlt-lens" data-wide={wide} style={style}>
      <b>{name}</b>
      <div>
        <div>{children}</div>
      </div>
    </div>
  );
}

function Scene({ id, children }: { id: Step; children: ReactNode }) {
  const { locale } = useSiteLocale();
  const T = traceLoopStrings(locale);
  const { ref, seen } = useSeen<HTMLDivElement>();
  return (
    <li className="tlt-step" data-step={id}>
      <div>
        {id === "evaluate" && <p className="tlt-mode">{T.evolve}</p>}
        <h3>{T.steps[id].name}</h3>
        <p>{T.steps[id].note}</p>
      </div>
      <div ref={ref} className="tlt-picture" data-seen={seen} aria-hidden="true">
        {children}
      </div>
    </li>
  );
}

export function TallFigure() {
  const { locale } = useSiteLocale();
  const T = traceLoopStrings(locale);
  const cases = casesFor(locale);
  /** Five Traces read at the same time, and the score of each. */
  const evaluation = (version: 1 | 2) => (
    <>
      <div className="tlt-floor">
        <div className="tlt-tapes">
          {cases.map((item, i) => (
            <div key={item.name} style={{ "--i": i } as CSSProperties}>
              <Rows records={[...item.records[version], ...item.records[version]]} />
            </div>
          ))}
        </div>
        <div className="tlt-readers">
          {cases.map((item, i) => {
            const read = item.records[version].filter(({ text }) => text !== "");
            const fee = read.findLastIndex(({ type }) => type === "tool_call_output");
            const lines = [...read.slice(0, fee + 1), read[fee + 2]!];
            return (
              <Lens
                key={item.name}
                index={i}
                name={T.evaluatorShort(i + 1)}
                rows={lines.length}
                shown={2}
              >
                {lines.map(({ text }, line) => (
                  <p key={line}>{text}</p>
                ))}
              </Lens>
            );
          })}
        </div>
      </div>
      <ul className="tlt-scores">
        {cases.map((item, i) => {
          const lost = version === 1 && item.lost;
          return (
            <li key={item.name} style={{ "--i": i } as CSSProperties}>
              {item.name}
              <b data-lost={lost}>{lost ? T.lost : T.full}</b>
            </li>
          );
        })}
      </ul>
    </>
  );
  const { ref, active } = useVisibleActivity<HTMLOListElement>();
  const talk = conversationFor(locale);
  const all = talk.flat();
  return (
    <ol ref={ref} className="tlt" data-active={active}>
      <Scene id="explore">
        <div className="tlt-floor" data-tall>
          <div className="tlt-tapes">
            <div>
              <Said messages={all.slice(0, -3)} />
            </div>
          </div>
          <div className="tlt-readers">
            <Lens name={T.look(talk.length)} rows={all.length} row={28} shown={3} wide>
              <Said messages={all} />
            </Lens>
          </div>
        </div>
        <div className="tl-card">
          <div className="tl-card-title">{T.habitFile}</div>
          <p>{T.habit}</p>
        </div>
        <div className="tl-card">
          <div className="tl-card-title">{T.note}</div>
          <p>{T.fact}</p>
        </div>
      </Scene>
      <Scene id="evaluate">{evaluation(1)}</Scene>
      <Scene id="optimize">
        <div className="tlt-barrier">
          <span className="tl-stopped">{T.rubric}</span>
          <strong>{T.barrier}</strong>
          <span className="tl-passed">{T.score}</span>
        </div>
        <ul className="tlt-lost">
          {cases
            .filter((item) => item.lost)
            .map((item) => (
              <li key={item.name}>
                <span>{item.name}</span>
                <Rows records={[item.records[1][feeAt(item.records[1])]!]} />
              </li>
            ))}
        </ul>
        <div className="tl-card">
          <div className="tl-card-title">
            {T.optimizer}
            <span>{T.cause}</span>
          </div>
          <p>{T.causeText}</p>
        </div>
        <div className="tl-card" data-from="cause">
          <div className="tl-card-title">
            {T.file}
            <span>{T.change}</span>
          </div>
          <p className="tl-added">{T.changeText}</p>
        </div>
      </Scene>
      <Scene id="retest">{evaluation(2)}</Scene>
      <Scene id="upgrade">
        <div className="tl-card">
          <div className="tl-card-title">
            {T.gate}
            <span>{T.back}</span>
          </div>
          <Versions cases={cases} next={T.next} />
        </div>
        <p className="tlt-demo">{T.demo}</p>
      </Scene>
    </ol>
  );
}
