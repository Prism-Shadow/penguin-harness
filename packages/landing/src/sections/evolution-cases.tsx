/**
 * Recorded runs of Self-Evolution Mode, replayed: four everyday tasks to pick from, and the
 * conversation each one led to, whatever came of it.
 *
 * The replay plays by itself while it is on screen, once, and then rests on the finished
 * conversation. It is a picture of data that was recorded (lib/recordings.ts): nothing asks a
 * model. The conversation's renderer and the recordings load when the section comes near; the
 * window they appear in has its full size from the start, so nothing on the page moves. Reduced
 * motion shows the finished conversation.
 */
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { SitePlaybackButton, useSiteLocale } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { recordedCases } from "../lib/recordings";
import type { CaseId } from "../lib/recordings";
import { clockText, replayAt, replayLength } from "../lib/replay";
import type { Recording } from "../lib/replay";
import { usePrefersReducedMotion } from "../lib/reduced-motion";
import { useVisibleActivity } from "../lib/visible-activity";
import { Section } from "../components/section";

const loadTranscript = () => import("../components/replay-transcript");
const ReplayTranscript = lazy(loadTranscript);

const TICK_MS = 50;
/** How far below the screen the section starts to load. */
const LOAD_AHEAD = "600px 0px";

const TAB_ID = "evolution-case";
const PANEL_ID = "evolution-replay";

export function EvolutionCases() {
  const { locale } = useSiteLocale();
  const cases = recordedCases(locale);
  if (cases.length === 0) return null;
  return (
    <Section id="evolution-cases" title={S.evolution.title} subtitle={S.evolution.subtitle}>
      <Player key={locale} cases={cases} />
    </Section>
  );
}

function Player({ cases }: { cases: ReturnType<typeof recordedCases> }) {
  const T = S.evolution;
  const reduced = usePrefersReducedMotion();
  const { ref, active } = useVisibleActivity<HTMLDivElement>(0.4);
  const [near, setNear] = useState(false);
  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState<{ id: CaseId; recording: Recording }>();
  const [time, setTime] = useState(0);
  const [paused, setPaused] = useState(false);
  const tabs = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || !("IntersectionObserver" in window)) return setNear(true);
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setNear(true);
      },
      { rootMargin: LOAD_AHEAD },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);

  const chosen = cases[index]!;
  useEffect(() => {
    if (!near) return;
    let current = true;
    // Together with the renderer: the replay's time starts when both are here.
    void Promise.all([chosen.load(), loadTranscript()]).then(([recording]) => {
      if (current) setLoaded({ id: chosen.id, recording });
    });
    return () => {
      current = false;
    };
    // `cases` is a new list on every render; the case's id is what names the recording.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near, chosen.id]);

  const recording = loaded?.id === chosen.id ? loaded.recording : undefined;
  const length = recording ? replayLength(recording) : 0;
  const ended = reduced || (recording !== undefined && time >= length);
  const playing = recording !== undefined && active && !paused && !ended;
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const step = now - last;
      last = now;
      setTime((t) => t + step);
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [playing]);

  const play = (next: number) => {
    setIndex(next);
    setTime(0);
    setPaused(false);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = (index + step + cases.length) % cases.length;
    play(next);
    tabs.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
  };

  const frame = recording && replayAt(recording, reduced ? Infinity : time);
  return (
    <div className="grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-8">
      <div
        ref={tabs}
        role="tablist"
        aria-label={T.casesLabel}
        onKeyDown={onKeyDown}
        className="grid grid-cols-2 content-start gap-2 lg:grid-cols-1"
      >
        {cases.map(({ id }, i) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`${TAB_ID}-${id}`}
            aria-selected={i === index}
            aria-controls={PANEL_ID}
            tabIndex={i === index ? 0 : -1}
            onClick={() => play(i)}
            className="rounded-lg border border-gray-200 px-3 py-2.5 text-left sm:px-4 sm:py-3 hover:bg-gray-50 aria-selected:border-brand-600 aria-selected:bg-brand-50 dark:border-gray-800 dark:hover:bg-gray-900 dark:aria-selected:border-brand-400 dark:aria-selected:bg-brand-400/10"
          >
            <span className="block text-sm font-semibold sm:text-base">{T.cases[id].title}</span>
            <span className="mt-0.5 hidden text-sm text-gray-600 sm:block dark:text-gray-400">
              {T.cases[id].scene}
            </span>
          </button>
        ))}
      </div>

      <div
        ref={ref}
        role="tabpanel"
        id={PANEL_ID}
        aria-labelledby={`${TAB_ID}-${chosen.id}`}
        className="flex h-[36rem] min-w-0 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white lg:row-span-2 lg:h-[40rem] dark:border-gray-800 dark:bg-gray-900"
      >
        <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-gray-200 px-4 dark:border-gray-800">
          {/* What does not fit wraps out of sight as a whole: the date first, then the model. */}
          <p className="flex h-6 min-w-0 flex-1 flex-wrap gap-x-3 overflow-hidden text-sm leading-6 whitespace-nowrap text-gray-600 dark:text-gray-400">
            {frame && (
              <>
                {import.meta.env.DEV && recording.sample && <strong>SAMPLE</strong>}
                <span>
                  {T.runTime}{" "}
                  <span
                    className="inline-block tabular-nums"
                    // The width of the longest clock, so the words beside it stay put.
                    style={{ minWidth: `${clockText(recording.durationMs).length * 2 + 2}ch` }}
                  >
                    {!frame.done && `${clockText(frame.elapsed)} / `}
                    {clockText(recording.durationMs)}
                  </span>
                </span>
                <span>{recording.model}</span>
                <time>{recording.recordedAt.slice(0, 10)}</time>
              </>
            )}
          </p>
          {!reduced && recording && (
            <SitePlaybackButton
              // At the end the same button starts the run again.
              paused={paused || ended}
              onPausedChange={(next) => (ended ? play(index) : setPaused(next))}
              labels={{ pause: T.pause, play: ended ? T.replay : T.play }}
            />
          )}
        </div>
        {near && frame && (
          <Suspense fallback={null}>
            <ReplayTranscript key={chosen.id} lang={recording.lang} words={T} frame={frame} />
          </Suspense>
        )}
        {recording?.acceptance && (
          <p
            // It is about the delivered result, so it appears with it; its space is kept from the start.
            className={`shrink-0 border-t border-gray-200 px-4 py-3 text-sm text-pretty text-gray-700 sm:px-6 dark:border-gray-800 dark:text-gray-300 ${frame?.done ? "" : "invisible"}`}
          >
            {T.acceptance(recording.acceptance.passed, recording.acceptance.total)}
          </p>
        )}
      </div>

      <div className="space-y-2 text-sm leading-6 text-pretty text-gray-600 dark:text-gray-400">
        <p>{T.recorded}</p>
        <p>{T.safer}</p>
      </div>
    </div>
  );
}
