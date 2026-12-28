/**
 * The RSI Loop for a narrow screen: the five steps one under the other on one line, and beside
 * them, dashed, the way back to the first. A wide screen gets the loop itself (rsi-loop-track.tsx).
 */
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import type { LoopView } from "../lib/rsi-loop";

/** The step that goes round by itself, round after round. */
const ROUNDS = 2;
/** The way back: dashed, in the line's own weight. */
const BACK = "border-dashed border-gray-400 dark:border-gray-500";

export function RsiLoopList({ lines, reached }: LoopView) {
  const T = S.rsiLoop;
  const last = T.steps.length;
  return (
    // Columns: the way back, the numbers, the steps. Rows: the five steps (the last in two, so that
    // the line can end at its number), then the way back.
    <div className="grid grid-cols-[1.5rem_2rem_minmax(0,1fr)] grid-rows-[repeat(4,auto)_2rem_auto_1.5rem_auto]">
      <span
        aria-hidden="true"
        className="col-start-2 row-start-1 row-end-6 my-4 w-0.5 justify-self-center bg-gray-300 dark:bg-gray-600"
      />
      <span
        aria-hidden="true"
        className={`col-start-1 col-end-3 row-start-1 row-end-8 mt-[15px] mr-[calc(1rem+7px)] mb-[11px] ml-0.5 rounded-l-lg border-y-2 border-l-2 ${BACK}`}
      />
      <span
        aria-hidden="true"
        className={`col-start-2 row-start-5 row-end-8 mt-8 mr-[15px] mb-[11px] w-2 justify-self-end rounded-br-lg border-r-2 border-b-2 ${BACK}`}
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 8 10"
        className="col-start-1 row-start-1 mt-[11px] h-2.5 w-2 justify-self-end fill-gray-500 dark:fill-gray-400"
      >
        <path d="M0 0v10l8-5z" />
      </svg>

      <ol role="list" className="contents">
        {T.steps.map((step, i) => (
          <li
            key={step.name}
            style={{ gridRow: i === last - 1 ? `${i + 1} / span 2` : i + 1 }}
            className="col-start-2 -col-end-1 grid grid-cols-subgrid pb-6 last:pb-5"
          >
            <span
              aria-hidden="true"
              className={`z-10 flex h-8 w-8 items-center justify-center rounded-full border bg-white text-sm font-semibold tabular-nums transition-colors duration-300 dark:bg-gray-900 ${
                i === reached - 1
                  ? "border-brand-600 text-brand-600 dark:border-brand-300 dark:text-brand-300"
                  : "border-gray-300 text-gray-600 dark:border-gray-600 dark:text-gray-400"
              }`}
            >
              {i + 1}
            </span>
            <div className="min-w-0 pl-4">
              <p className="flex items-center gap-2 text-base leading-8 font-semibold">
                {step.name}
                {i === ROUNDS && (
                  <SiteGlyph
                    name="rotateCw"
                    width={14}
                    height={14}
                    aria-hidden="true"
                    className="text-gray-500 dark:text-gray-400"
                  />
                )}
              </p>
              <p className="text-sm leading-6 text-balance break-keep text-gray-600 [overflow-wrap:break-word] dark:text-gray-400">
                {step.note}
              </p>
              {lines && lines[i]!.length > 0 && (
                <div
                  className={`mt-1 text-base leading-7 text-balance break-keep tabular-nums transition-opacity duration-300 [overflow-wrap:break-word] ${i < reached ? "" : "opacity-0"} ${i === last - 1 ? "font-semibold text-brand-600 dark:text-brand-300" : ""}`}
                >
                  {lines[i]!.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
      <p className="col-start-3 row-start-7 row-end-9 pl-4 text-sm leading-6 font-medium text-balance break-keep text-gray-900 [overflow-wrap:break-word] dark:text-gray-100">
        {T.next}
      </p>
    </div>
  );
}
