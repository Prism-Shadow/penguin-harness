/**
 * What RSI Loop is: five steps that close into a loop, and what comes out of it, the Agent's next
 * version or the one it had. At each step stands what one recorded run came to there; with no
 * such recording the steps stand alone. A wide screen shows the loop itself, a narrow one the
 * same steps one under the other.
 *
 * In view the accent walks once from the first step to the last, and each figure appears as its
 * step is reached; then everything rests. All space is kept from the start. Reduced motion shows
 * the finished picture. The figures are data (lib/recordings.ts), never typed in here.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { DOCS_URL } from "../lib/links";
import { recordedLoop } from "../lib/recordings";
import { usePrefersReducedMotion } from "../lib/reduced-motion";
import { linesOf, minutesOf, versionsOf } from "../lib/rsi-loop";
import type { LoopView } from "../lib/rsi-loop";
import { useVisibleActivity } from "../lib/visible-activity";
import { RsiLoopList } from "../components/rsi-loop-list";
import { RsiLoopTrack } from "../components/rsi-loop-track";
import { Section } from "../components/section";

const STEP_MS = 650;
const LINK =
  "font-medium text-brand-700 hover:text-brand-600 dark:text-brand-300 dark:hover:text-brand-200";

export function RsiLoop() {
  const T = S.rsiLoop;
  const { locale } = useSiteLocale();
  const recorded = recordedLoop(locale);
  const steps = recorded?.loop.steps;
  const last = T.steps.length;
  const { ref, active } = useVisibleActivity<HTMLDivElement>(0.3);
  const reduced = usePrefersReducedMotion();
  const [walked, setWalked] = useState(0);
  useEffect(() => {
    if (!active || walked >= last) return;
    const timer = window.setTimeout(() => setWalked(walked + 1), STEP_MS);
    return () => window.clearTimeout(timer);
  }, [active, walked, last]);
  const view: LoopView = {
    lines: steps && linesOf(steps, S.evolution.cases[recorded!.id].title, T.run),
    versions: versionsOf(steps?.version, T.run),
    reached: reduced ? last : walked,
  };

  return (
    <Section id="rsi-loop" eyebrow={T.eyebrow} title={T.title} subtitle={T.subtitle}>
      <div
        ref={ref}
        className="mx-auto max-w-xl rounded-xl border border-gray-200 bg-white p-5 sm:p-8 min-[900px]:max-w-none min-[900px]:py-6 dark:border-gray-800 dark:bg-gray-900"
      >
        {recorded && (
          <p className="mb-6 flex flex-wrap gap-x-4 text-sm leading-6 text-gray-600 min-[900px]:mb-8 min-[900px]:justify-center dark:text-gray-400">
            <span className="w-full font-semibold text-gray-900 sm:w-auto dark:text-gray-100">
              {T.run.head}
            </span>
            <span>{recorded.loop.model}</span>
            <time>{recorded.loop.recordedAt.slice(0, 10)}</time>
            <span>{T.run.minutes(minutesOf(recorded.loop.durationMs))}</span>
          </p>
        )}
        <div className="min-[900px]:hidden">
          <RsiLoopList {...view} />
        </div>
        <div className="hidden min-[900px]:block">
          <RsiLoopTrack {...view} />
        </div>
      </div>

      <div className="mx-auto mt-5 max-w-3xl text-center text-sm leading-6 text-gray-600 dark:text-gray-400">
        <p className="flex flex-wrap justify-center gap-x-6 gap-y-1">
          {recorded && (
            <Link to="/#evolution-cases" className={LINK}>
              {T.casesLink}
            </Link>
          )}
          <a href={`${DOCS_URL}rsi-loop`} className={LINK}>
            {T.docsLink}
          </a>
        </p>
        <div className="mt-2 text-balance break-keep [overflow-wrap:break-word]">
          {T.foot.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      </div>
    </Section>
  );
}
