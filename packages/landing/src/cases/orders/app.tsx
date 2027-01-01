/**
 * A test report one can work with: every test against every round of a change to an old order
 * system, each cell twenty runs, and beside it what failed and the change that put it right. The
 * tests run here, in the page (tests.ts), against the code as it was in each round (orders.ts).
 */
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { CHANGES } from "./orders";
import type { Fix } from "./orders";
import { STRINGS } from "./strings";
import { ROUNDS, runCell, RUNS, TESTS } from "./tests";
import type { Lang, Outcome } from "./tests";

export interface CaseProps {
  lang: "zh" | "en";
  dark: boolean;
  /** On the screen: without it nothing runs. */
  active: boolean;
  /** Nothing moves until the visitor acts. */
  still: boolean;
  asset: (name: string) => string;
  keep?: string;
  onUse?: () => void;
}

const LAST = ROUNDS.length - 1;
/** Between two cells while the report fills, ms. */
const PACE = 65;

/** Every cell, round after round; one that is still to run is null. */
type Cells = readonly (readonly Outcome[] | null)[];
const at = (round: number, test: number) => round * TESTS.length + test;
const fixesIn = (round: number, undone: Fix | null) =>
  new Set(ROUNDS[round]!.filter((fix) => round < LAST || fix !== undone));
const run = (index: number, undone: Fix | null, turn: number, lang: Lang) => {
  const round = Math.floor(index / TESTS.length);
  return runCell(
    TESTS[index % TESTS.length]!.id,
    fixesIn(round, undone),
    turn * ROUNDS.length + round,
    lang,
  );
};
const COUNT = ROUNDS.length * TESTS.length;
const failures = (cell: readonly Outcome[]) => cell.filter((outcome) => outcome !== null).length;

export function App({ lang, dark, active, still, onUse }: CaseProps) {
  const T = STRINGS[lang];
  const [cells, setCells] = useState<Cells>(() =>
    Array.from({ length: COUNT }, (_, i) => run(i, null, 0, lang)),
  );
  const [open, setOpen] = useState({ round: 0, test: 1 });
  const [undone, setUndone] = useState<Fix | null>(null);
  const turn = useRef(0);
  /** The next cell to run; past the end nothing does. */
  const [next, setNext] = useState(COUNT);
  const running = next < COUNT;

  const begin = (from: number, without: Fix | null) => {
    turn.current += 1;
    setUndone(without);
    setCells((now) => now.map((cell, i) => (i < from ? cell : null)));
    setNext(from);
  };
  // At work once, by itself.
  const shown = useRef(false);
  useEffect(() => {
    if (!active || still || shown.current) return;
    const timer = window.setTimeout(() => {
      // The visitor was quicker.
      if (shown.current) return;
      shown.current = true;
      begin(0, null);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [active, still]);
  useEffect(() => {
    if (!active || !running) return;
    const timer = window.setTimeout(() => {
      const cell = run(next, undone, turn.current, lang);
      setCells((now) => now.map((one, i) => (i === next ? cell : one)));
      setNext(next + 1);
    }, PACE);
    return () => window.clearTimeout(timer);
  }, [active, running, next, undone, lang]);

  const use = () => {
    shown.current = true;
    onUse?.();
  };
  /** How many tests pass in each round; null while the round is not through. */
  const passing = ROUNDS.map((_, round) => {
    const own = TESTS.map((_, test) => cells[at(round, test)] ?? null);
    return own.includes(null) ? null : own.filter((cell) => failures(cell!) === 0).length;
  });

  return (
    <div className="case-orders" data-dark={dark} onPointerDown={use} onKeyDown={use}>
      <div className="orders-page">
        <header className="orders-head">
          <p>{T.place}</p>
          <h3>{T.title}</h3>
          <span>{passing[LAST] !== null && T.state(passing[LAST]!, TESTS.length)}</span>
          <button type="button" disabled={running} onClick={() => begin(0, undone)}>
            {running ? T.running : T.rerun}
          </button>
        </header>
        <div className="orders-table">
          <table>
            <thead>
              <tr>
                <td />
                {ROUNDS.map((_, round) => (
                  <th key={round} scope="col">
                    <span className="orders-long">{T.round(round + 1)}</span>
                    <span className="orders-short">{round + 1}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {TESTS.map(({ id, group }, test) => (
                <Fragment key={id}>
                  {TESTS[test - 1]?.group !== group && (
                    <tr className="orders-group">
                      <th colSpan={ROUNDS.length + 1} scope="colgroup">
                        {T.groups[group]}
                      </th>
                    </tr>
                  )}
                  <tr>
                    <th scope="row">{T.tests[id]}</th>
                    {ROUNDS.map((_, round) => {
                      const cell = cells[at(round, test)] ?? null;
                      const failed = cell ? failures(cell) : 0;
                      return (
                        <td key={round}>
                          <button
                            type="button"
                            aria-pressed={open.round === round && open.test === test}
                            aria-label={
                              cell ? T.cell(T.tests[id], round + 1, failed, RUNS) : T.running
                            }
                            data-state={cell ? (failed ? "failed" : "passed") : "waiting"}
                            onClick={() => setOpen({ round, test })}
                          >
                            <Runs cell={cell} />
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                </Fragment>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td />
                {passing.map((count, round) => (
                  <td key={round}>{count !== null && `${count}/${TESTS.length}`}</td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
        <Detail
          {...open}
          cell={cells[at(open.round, open.test)] ?? null}
          T={T}
          undone={undone}
          running={running}
          onUndo={(fix) => {
            setOpen({ round: LAST, test: open.test });
            begin(at(LAST, 0), fix);
          }}
        />
      </div>
    </div>
  );
}

/** Twenty runs as twenty squares. */
function Runs({ cell }: { cell: readonly Outcome[] | null }) {
  const squares = (wanted: (outcome: Outcome | undefined) => boolean) =>
    Array.from({ length: RUNS }, (_, i) =>
      wanted(cell ? cell[i] : undefined)
        ? `M${(i % 10) * 7} ${Math.floor(i / 10) * 7}h5v5h-5z`
        : "",
    ).join("");
  return (
    <svg viewBox="0 0 68 12" preserveAspectRatio="none" aria-hidden="true">
      <path className="orders-wait" d={squares((outcome) => outcome === undefined)} />
      <path className="orders-pass" d={squares((outcome) => outcome === null)} />
      <path className="orders-fail" d={squares((outcome) => Boolean(outcome))} />
    </svg>
  );
}

/** What one cell came to, and the change that put it right. */
function Detail({
  round,
  test,
  cell,
  T,
  undone,
  running,
  onUndo,
}: {
  round: number;
  test: number;
  cell: readonly Outcome[] | null;
  T: (typeof STRINGS)["zh"];
  undone: Fix | null;
  running: boolean;
  onUndo: (fix: Fix | null) => void;
}) {
  const { id, fix } = TESTS[test]!;
  const failed = cell ? failures(cell) : 0;
  const failure = cell?.find((outcome) => outcome !== null);
  const change = fix && CHANGES[fix];
  const fixedIn = useMemo(() => ROUNDS.findIndex((fixes) => fix && fixes.includes(fix)), [fix]);
  return (
    <section className="orders-detail" aria-live="polite">
      <h4>{T.tests[id]}</h4>
      <p data-failed={failed > 0}>
        {T.round(round + 1)}
        <b>{!cell ? T.running : failed ? T.failed(failed, RUNS) : T.passed(RUNS)}</b>
      </p>
      {failure ? (
        <dl>
          <dt>{T.want}</dt>
          <dd data-sign="+">{failure.want}</dd>
          <dt>{T.got}</dt>
          <dd data-sign="-">{failure.got || " "}</dd>
        </dl>
      ) : (
        cell && <p>{T.clean}</p>
      )}
      {fix && change && (
        <>
          <h5>
            {T.fixed(fixedIn + 1)}
            <code>
              {change.file}:{change.line}
            </code>
          </h5>
          <pre>
            {change.before.map((line) => (
              <code key={line} data-sign="-">
                {line}
              </code>
            ))}
            {change.after.map((line) => (
              <code key={line} data-sign="+">
                {line}
              </code>
            ))}
          </pre>
          <button
            type="button"
            disabled={running}
            onClick={() => onUndo(undone === fix ? null : fix)}
          >
            {undone === fix ? T.redo : T.undo}
          </button>
        </>
      )}
    </section>
  );
}
