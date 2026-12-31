/**
 * The RSI Loop for a narrow screen: the same run told downwards, one picture for each step, under
 * its words. Nothing is held and nothing follows the scroll; a picture plays once, when it is seen.
 */
import type { CSSProperties, ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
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

/** Something long that is read: it goes by in a strip of `rows` lines and stops at its end. */
function Strip({
  index,
  name,
  mark,
  rows,
  children,
}: {
  index: number;
  name: string;
  mark: ReactNode;
  rows: number;
  children: ReactNode;
}) {
  return (
    <li style={{ "--i": index, "--rows": rows } as CSSProperties}>
      <div className="tlt-name">
        <span>{name}</span>
        {mark}
      </div>
      <div className="tlt-strip">{children}</div>
    </li>
  );
}

function Scene({ id, children }: { id: Step; children: ReactNode }) {
  const { locale } = useSiteLocale();
  const T = traceLoopStrings(locale);
  const { ref, seen } = useSeen<HTMLDivElement>();
  return (
    <li className="tlt-step" data-step={id}>
      <div>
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
  /** The run up to what came of it: the fee and the answer, or the answer alone. */
  const run = (item: Case, version: 1 | 2) => {
    const records = item.records[version];
    const fee = feeAt(records);
    return [...records.slice(0, fee), records[fee]!, records[fee + 2]!];
  };
  const strips = (version: 1 | 2) => (
    <ul className="tlt-strips">
      {cases.map((item, i) => {
        const lost = version === 1 && item.lost;
        return (
          <Strip
            key={item.name}
            index={i}
            name={item.name}
            mark={<b data-lost={lost}>{lost ? T.lost : T.full}</b>}
            rows={version === 1 ? 2 : 1}
          >
            <Rows records={run(item, version)} />
          </Strip>
        );
      })}
    </ul>
  );
  return (
    <ol className="tlt">
      <Scene id="explore">
        <ul className="tlt-strips">
          {conversationFor(locale).map((messages, i) => (
            <Strip
              key={i}
              index={i}
              name={T.look(i + 1)}
              mark={<span>{`…_00${i + 1}.jsonl`}</span>}
              rows={3}
            >
              <Said messages={messages} />
            </Strip>
          ))}
        </ul>
        <div className="tl-card">
          <div className="tl-card-title">{T.habitFile}</div>
          <p>{T.habit}</p>
        </div>
        <div className="tl-card">
          <div className="tl-card-title">{T.note}</div>
          <p>{T.fact}</p>
        </div>
      </Scene>
      <Scene id="evaluate">{strips(1)}</Scene>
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
      <Scene id="retest">{strips(2)}</Scene>
      <Scene id="upgrade">
        <div className="tl-card">
          <div className="tl-card-title">
            {T.gate}
            <span>{T.back}</span>
          </div>
          <Versions cases={cases} next={T.next} />
        </div>
      </Scene>
    </ol>
  );
}
