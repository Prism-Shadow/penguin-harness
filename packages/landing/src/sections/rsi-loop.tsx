/**
 * What RSI Loop is: its five steps on one line, and the way back to the first. The way back is
 * dashed, because the next loop starts only when the person sends the next task. Beside each step
 * stands what one recorded run came to there; with no such recording the steps stand alone.
 *
 * In view the accent walks once from the first step to the last, and each figure appears as its
 * step is reached; then everything rests. All space is kept from the start. Reduced motion shows
 * the finished picture. The figures are data (lib/recordings.ts), never typed in here.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { SiteGlyph, useSiteLocale } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { DOCS_URL } from "../lib/links";
import { recordedLoop } from "../lib/recordings";
import { usePrefersReducedMotion } from "../lib/reduced-motion";
import { linesOf, minutesOf } from "../lib/rsi-loop";
import { useVisibleActivity } from "../lib/visible-activity";
import { Section } from "../components/section";

const STEP_MS = 650;
/** The step that goes round by itself, round after round. */
const ROUNDS = 2;
/** The way back: dashed, in the line's own weight. */
const BACK = "border-dashed border-gray-400 dark:border-gray-500";
const LINK =
  "font-medium text-brand-700 hover:text-brand-600 dark:text-brand-300 dark:hover:text-brand-200";

export function RsiLoop() {
  const T = S.rsiLoop;
  const { locale } = useSiteLocale();
  const recorded = recordedLoop(locale);
  const lines =
    recorded && linesOf(recorded.loop.steps, S.evolution.cases[recorded.id].title, T.run);
  const last = T.steps.length;
  const { ref, active } = useVisibleActivity<HTMLDivElement>(0.3);
  const reduced = usePrefersReducedMotion();
  const [walked, setWalked] = useState(0);
  const reached = reduced ? last : walked;
  useEffect(() => {
    if (!active || walked >= last) return;
    const timer = window.setTimeout(() => setWalked(walked + 1), STEP_MS);
    return () => window.clearTimeout(timer);
  }, [active, walked, last]);

  return (
    <Section id="rsi-loop" eyebrow={T.eyebrow} title={T.title} subtitle={T.subtitle}>
      <div
        ref={ref}
        className={`mx-auto rounded-xl border border-gray-200 bg-white p-5 sm:p-8 dark:border-gray-800 dark:bg-gray-900 ${lines ? "max-w-5xl" : "max-w-xl"}`}
      >
        {/* Columns: the way back, the numbers, the steps, the run. Rows: the run's head, the five
            steps (the last in two, so that the line can end at its number), the way back. */}
        <div
          className={`grid grid-cols-[1.5rem_2rem_minmax(0,1fr)] grid-rows-[repeat(5,auto)_2rem_auto_1.5rem_auto] ${lines ? "lg:grid-cols-[1.5rem_2rem_minmax(0,21rem)_minmax(0,1fr)]" : ""}`}
        >
          <span
            aria-hidden="true"
            className="col-start-2 row-start-2 row-end-7 my-4 w-px justify-self-center bg-gray-300 dark:bg-gray-600"
          />
          <span
            aria-hidden="true"
            className={`col-start-1 col-end-3 row-start-2 row-end-9 mt-4 mr-[calc(1rem+7px)] mb-3 ml-1 rounded-l-lg border-y border-l ${BACK}`}
          />
          <span
            aria-hidden="true"
            className={`col-start-2 row-start-6 row-end-9 mt-8 mr-4 mb-3 w-2 justify-self-end rounded-br-lg border-r border-b ${BACK}`}
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 8 10"
            className="col-start-1 row-start-2 mt-[11px] h-2.5 w-2 justify-self-end fill-none stroke-gray-500 stroke-[1.5] dark:stroke-gray-400"
          >
            <path d="m1.5 1 5 4-5 4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>

          {lines && (
            <>
              <span
                aria-hidden="true"
                className="col-start-4 row-start-1 row-end-10 hidden w-px bg-gray-200 lg:block dark:bg-gray-800"
              />
              <p className="col-span-full row-start-1 mb-6 flex flex-wrap gap-x-4 text-sm leading-6 text-gray-600 lg:col-start-4 lg:pl-8 dark:text-gray-400">
                <span className="font-semibold text-gray-900 dark:text-gray-100">{T.run.head}</span>
                <span>{recorded.loop.model}</span>
                <time>{recorded.loop.recordedAt.slice(0, 10)}</time>
                <span>{T.run.minutes(minutesOf(recorded.loop.durationMs))}</span>
              </p>
            </>
          )}

          <ol role="list" className="contents">
            {T.steps.map((step, i) => (
              <li
                key={step.name}
                style={{ gridRow: i === last - 1 ? `${i + 2} / span 2` : i + 2 }}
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
                  <p className="text-sm leading-6 text-pretty text-gray-600 dark:text-gray-400">
                    {step.note}
                  </p>
                </div>
                {lines && lines[i]!.length > 0 && (
                  <div
                    className={`col-start-2 mt-1 pl-4 text-base leading-7 text-pretty tabular-nums transition-opacity duration-300 lg:col-start-3 lg:mt-0 lg:pl-8 lg:leading-8 ${i < reached ? "" : "opacity-0"} ${i === last - 1 ? "font-semibold text-brand-600 dark:text-brand-300" : ""}`}
                  >
                    {lines[i]!.map((line) => (
                      <p key={line}>{line}</p>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ol>
          <p className="col-start-3 row-start-8 row-end-10 pl-4 text-sm leading-6 text-pretty text-gray-600 dark:text-gray-400">
            {T.next}
          </p>
        </div>
      </div>

      <div className="mx-auto mt-6 max-w-3xl text-center text-sm leading-6 text-gray-600 dark:text-gray-400">
        <p className="flex flex-wrap justify-center gap-x-6 gap-y-1">
          {lines && (
            <Link to="/#evolution-cases" className={LINK}>
              {T.casesLink}
            </Link>
          )}
          <a href={`${DOCS_URL}self-evolution-mode`} className={LINK}>
            {T.docsLink}
          </a>
        </p>
        {T.foot.map((line) => (
          <p key={line} className="mt-2 text-balance break-keep [overflow-wrap:break-word]">
            {line}
          </p>
        ))}
      </div>
    </Section>
  );
}
