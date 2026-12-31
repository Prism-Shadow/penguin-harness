/**
 * The RSI Loop as one picture. The work comes in on the left, with what Exploration mode adds to
 * it: your habits and what it found for the task. The loop itself is what Self-evolution mode
 * runs: a first try, a score, an improvement and a retest on new cases, up to one question, is it
 * better? Two lanes lead back to the start, a new version on one, the old one on the other.
 *
 * In view a mark goes round, one lap by each lane in turn, and lights the place it has reached; no
 * word changes. Off screen, and under reduced motion, the finished picture stands still.
 */
import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import type { SiteGlyphName } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { narrowTrack, wideTrack } from "../lib/loop-track";
import { usePrefersReducedMotion } from "../lib/reduced-motion";
import { useVisibleActivity } from "../lib/visible-activity";
import { useWidth } from "../lib/use-width";
import { EvolveIcon, ExploreIcon } from "../components/icons";
import { Section } from "../components/section";
import "./rsi-loop.css";

const STEPS = ["try", "score", "improve", "retest"] as const;
const STEP_ICONS: Record<(typeof STEPS)[number], SiteGlyphName> = {
  try: "pencil",
  score: "gauge",
  improve: "wrench",
  retest: "clipboard",
};

/** Where the mark is: the gate, the outcome's label, and the way back to the first step. */
const GATE = 4;
const OUTCOME = 5;
const HOME = 6;
/** One lap, in stops; the outcome rests a tick longer. */
const LAP = [1, 2, 3, GATE, OUTCOME, OUTCOME, HOME];
const TICK_MS = 1000;

/** The narrowest box the steps fit across: below it they run down. */
const WIDE_FROM = 600;

/** How a set of cases came out, without a number: which passed. */
function Checks({ passed }: { passed: readonly boolean[] }) {
  return (
    <span className="mt-1.5 flex gap-1" aria-hidden="true">
      {passed.map((ok, index) => (
        <SiteGlyph
          key={index}
          name={ok ? "check" : "cross"}
          width={16}
          height={16}
          className={ok ? "text-green-600 dark:text-green-400" : "text-gray-400 dark:text-gray-500"}
        />
      ))}
    </span>
  );
}

function Mode({ icon, name, desc }: { icon: ReactNode; name: string; desc: string }) {
  return (
    <>
      <h3 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
        <span className="text-brand-600 dark:text-brand-300">{icon}</span>
        {name}
      </h3>
      <p className="mt-1.5 text-base leading-6 text-pretty text-gray-600 dark:text-gray-400">
        {desc}
      </p>
    </>
  );
}

function Note({ icon, children }: { icon: SiteGlyphName; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
      <SiteGlyph
        name={icon}
        width={15}
        height={15}
        className="shrink-0 text-gray-400 dark:text-gray-500"
      />
      {children}
    </li>
  );
}

const place = ({ x, y }: { x: number; y: number }): CSSProperties => ({ left: x, top: y });

export function RsiLoop() {
  const T = S.rsiLoop;
  const { ref: view, active } = useVisibleActivity<HTMLDivElement>();
  const reduced = usePrefersReducedMotion();
  const running = active && !reduced;
  const { ref: box, width } = useWidth<HTMLDivElement>(832);
  const wide = width >= WIDE_FROM;
  const track = wide ? wideTrack(width) : narrowTrack(width);

  /** Ticks since the picture came into view. */
  const [tick, setTick] = useState(0);
  useEffect(() => {
    setTick(0);
    if (!running) return;
    const timer = window.setInterval(() => setTick((n) => n + 1), TICK_MS);
    return () => window.clearInterval(timer);
  }, [running]);

  const lap = Math.floor((tick - 1) / LAP.length);
  const turn = tick === 0 ? HOME : LAP[(tick - 1) % LAP.length]!;
  const resting = tick > 1 && LAP[(tick - 2) % LAP.length] === turn;
  const outcome = tick > 0 && lap % 2 === 1 ? "same" : "better";
  const route = track.lanes[outcome].stops;
  // The stop the mark stands at or is on its way to; the first step again at the end of a lap.
  const reached = running ? turn % HOME : null;

  // Inside the loop where there is room, over it on a phone.
  const evolve = (
    <Mode icon={<EvolveIcon className="h-5 w-5" />} name={T.evolve.name} desc={T.evolve.desc} />
  );

  return (
    <Section
      id="rsi-loop"
      aliases={["self-evolution", "rsi"]}
      title={T.title}
      subtitle={T.subtitle}
    >
      <div ref={view} className="loop-picture">
        <div className="loop-feed">
          <p className="loop-task">
            <span className="block text-xs text-gray-500 dark:text-gray-400">{T.task.label}</span>
            {T.task.text}
          </p>
          <div className="loop-explore">
            <Mode
              icon={<ExploreIcon className="h-5 w-5" />}
              name={T.explore.name}
              desc={T.explore.desc}
            />
            <ul className="mt-3 grid gap-2">
              <Note icon="user">{T.explore.notes.habit}</Note>
              <Note icon="globe">{T.explore.notes.research}</Note>
            </ul>
          </div>
        </div>

        {!wide && <div>{evolve}</div>}
        <div
          ref={box}
          className="loop-track"
          data-wide={wide}
          data-outcome={outcome}
          style={{ height: track.height }}
        >
          <svg
            className="absolute inset-0 overflow-visible"
            width={width}
            height={track.height}
            aria-hidden="true"
          >
            <path className="loop-ground" d={track.lanes.better.d} />
            <path className="loop-lane loop-lane-same" d={track.lanes.same.d} />
            <path className="loop-lane" d={track.lanes.better.d} />
            {track.heads.map(({ x, y, angle }) => (
              <path
                key={`${x} ${y}`}
                className="loop-head"
                d="M-3.5 -5 3 0l-6.5 5"
                transform={`translate(${x} ${y}) rotate(${angle})`}
              />
            ))}
            {wide && (
              // The way in: the work, and what Exploration mode adds to it on the way.
              <path
                className="loop-ramp"
                d={`M-72 107h2a24 24 0 0 0 24-24V30M-160 30H${track.steps[0]!.x}`}
              />
            )}
          </svg>
          {running && tick > 0 && !resting && (
            <span
              key={tick}
              className="loop-mark"
              aria-hidden="true"
              style={
                {
                  offsetPath: `path("${track.lanes[outcome].d}")`,
                  "--from": `${turn === 1 ? 0 : route[turn - 1]}%`,
                  "--to": `${route[turn]}%`,
                } as CSSProperties
              }
            />
          )}

          <ol>
            {STEPS.map((id, index) => (
              <li
                key={id}
                className="loop-step"
                data-reached={reached === index}
                style={place(track.steps[index]!)}
              >
                <span className="loop-node">
                  <SiteGlyph name={STEP_ICONS[id]} width={20} height={20} />
                </span>
                <span className="loop-step-text">
                  <strong className="font-semibold">{T.steps[id].name}</strong>
                  <span className="text-sm leading-5 text-gray-600 dark:text-gray-400">
                    {T.steps[id].note}
                  </span>
                  {id === "score" && <Checks passed={[true, false, true, false]} />}
                  {id === "retest" && <Checks passed={[true, true, true, true]} />}
                </span>
              </li>
            ))}
          </ol>

          {wide && <div className="loop-evolve">{evolve}</div>}

          <p className="loop-gate" data-reached={reached === GATE} style={place(track.gate)}>
            <span className="loop-diamond" aria-hidden="true" />
            <strong className="loop-gate-text font-semibold">{T.gate}</strong>
          </p>
          <p
            className="loop-outcome loop-outcome-better"
            data-reached={reached === OUTCOME && outcome === "better"}
            style={place(track.better)}
          >
            <span className="font-semibold tabular-nums">Agent v1 → v2</span>
            {T.better}
          </p>
          <p
            className="loop-outcome"
            data-reached={reached === OUTCOME && outcome === "same"}
            style={place(track.same)}
          >
            <span className="font-semibold tabular-nums">Agent v1</span>
            {T.same}
          </p>
          <p className="loop-next">{T.next}</p>
        </div>
      </div>
    </Section>
  );
}
