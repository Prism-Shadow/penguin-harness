/**
 * The self-evolution algorithms on the harness's one interface, drawn as a circuit: every
 * algorithm has a pin on the interface's one edge and every app a wire from the other. A pin makes
 * contact, a signal runs along the interface to an app, the app is a version up, and the next
 * algorithm takes its turn; after all of them the picture stays as it is.
 *
 * Everything that moves does so by `transform`, the rest fades. Down a phone the same circuit
 * stands on its side: apps, interface, algorithms from left to right. It is finished in the first
 * paint, and stays so under reduced motion and in print; only a scene still below the screen starts
 * from the beginning.
 */
import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import { MadeAppMark } from "../../components/app-mark";
import { ExternalLink, ExternalLinkScope } from "../../components/external-link";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { useWidth } from "../../lib/use-width";
import { useVisibleActivity } from "../../lib/visible-activity";
import {
  EVOLVING_APPS,
  FINISHED,
  ROUNDS,
  RSI_TOOLKITS,
  nextProgress,
  versionOf,
} from "./algorithms";
import type { EvolvingApp, Progress, RoundBeat } from "./algorithms";
import { algorithmsStrings } from "./strings";
import "./algorithms.css";

const BEAT_MS: Readonly<Record<RoundBeat, number>> = { plug: 420, run: 860, better: 1050 };
/** The signal's way: into the interface, along it, out to the app. */
const LEGS_MS = [110, 640, 110] as const;
const SIGNAL_MS = LEGS_MS[0] + LEGS_MS[1] + LEGS_MS[2];
const ALONG = "cubic-bezier(0.5, 0, 0.2, 1)";
/** How deep in the interface the signal runs, from the apps' edge. */
const LANE = 72;

/** Below this the ten modules do not fit side by side. */
const ACROSS_FROM = 900;

const APP_LOOK = {
  refund: { tile: "teal", glyph: "bubbleLines" },
  contract: { tile: "blue", glyph: "file" },
  data: { tile: "purple", glyph: "barChart" },
  report: { tile: "orange", glyph: "calendar" },
  code: { tile: "graphite", glyph: "angleBrackets" },
} as const satisfies Record<EvolvingApp, { tile: string; glyph: string }>;

/** A round's two places on the interface, as shares of its length. */
function ends(round: number): { from: number; to: number } {
  const { algorithm, app } = ROUNDS[round]!;
  return {
    from: ((algorithm + 0.5) / RSI_TOOLKITS.length) * 100,
    to: ((app + 0.5) / EVOLVING_APPS.length) * 100,
  };
}

/** The signal's way as places on the interface: `along` it, and `over` it from the apps' edge. */
function route(round: number, across: boolean): Keyframe[] {
  const { from, to } = ends(round);
  const at = (along: number, over: number) =>
    across ? `translate(${along}%, ${over}%)` : `translate(${over}%, ${along}%)`;
  return [
    { transform: at(from, 100), opacity: 1 },
    { transform: at(from, LANE), opacity: 1, offset: LEGS_MS[0] / SIGNAL_MS, easing: ALONG },
    { transform: at(to, LANE), opacity: 1, offset: 1 - LEGS_MS[2] / SIGNAL_MS },
    { transform: at(to, 0), opacity: 1 },
  ];
}

/** The way the signal has gone: three straight lines, each growing from where it came. */
function Trace({ round, across, drawn }: { round: number; across: boolean; drawn: boolean }) {
  const { from, to } = ends(round);
  const line = (along: number, length: number, over: number, depth: number): CSSProperties =>
    across
      ? {
          left: `${along}%`,
          width: length && `${length}%`,
          top: `${over}%`,
          height: depth && `calc(${depth}% + 3px)`,
        }
      : {
          top: `${along}%`,
          height: length && `${length}%`,
          left: `${over}%`,
          width: depth && `calc(${depth}% + 3px)`,
        };
  const legs = [
    { style: line(from, 0, LANE, 100 - LANE), grows: "in", easing: "linear" },
    {
      style: line(Math.min(from, to), Math.abs(to - from), LANE, 0),
      grows: to > from ? "on" : "back",
      easing: ALONG,
    },
    { style: line(to, 0, 0, LANE), grows: "in", easing: "linear" },
  ];
  return legs.map(({ style, grows, easing }, i) => (
    <span
      key={i}
      className="algo-trace"
      data-grows={grows}
      data-drawn={drawn}
      style={{
        ...style,
        animationDuration: `${LEGS_MS[i]}ms`,
        animationDelay: `${LEGS_MS.slice(0, i).reduce((sum, ms) => sum + ms, 0)}ms`,
        animationTimingFunction: easing,
      }}
    />
  ));
}

export function AlgorithmsScene({
  locale,
  onPlaying,
}: {
  locale: SiteLocale;
  /** Whether it has the reader's eye: the canvas above waits meanwhile. */
  onPlaying: (playing: boolean) => void;
}) {
  const s = algorithmsStrings(locale);
  const { ref: box, width } = useWidth<HTMLDivElement>(
    typeof window === "undefined" ? 1152 : Math.min(1152, window.innerWidth - 32),
  );
  const across = width >= ACROSS_FROM;
  const reduced = usePrefersReducedMotion();
  // The middle of the picture decides: it starts once it can be seen what it does.
  const { ref: middle, active } = useVisibleActivity<HTMLDivElement>();
  // `null` before the first round.
  const [at, setAt] = useState<Progress | null>(FINISHED);
  const [waiting, setWaiting] = useState(false);
  const signal = useRef<HTMLSpanElement>(null);
  const light = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const top = middle.current?.getBoundingClientRect().top ?? 0;
    if (reduced || top < window.innerHeight) return;
    setAt(null);
    setWaiting(true);
    return () => {
      setAt(FINISHED);
      setWaiting(false);
    };
  }, [reduced, middle]);

  const playing = waiting && active;
  useEffect(() => onPlaying(playing), [playing, onPlaying]);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(
      () => {
        const next = at === null ? { round: 0, beat: "plug" as const } : nextProgress(at);
        if (next) setAt(next);
        else setWaiting(false);
      },
      at === null ? 500 : BEAT_MS[at.beat],
    );
    return () => window.clearTimeout(timer);
  }, [playing, at]);

  const running = playing && at?.beat === "run" ? at.round : null;
  useEffect(() => {
    if (running === null) return;
    const frames = route(running, across);
    const travel = [signal, light].map(({ current }) => current?.animate(frames, SIGNAL_MS));
    return () => travel.forEach((animation) => animation?.cancel());
  }, [running, across]);

  const round = at && ROUNDS[at.round];
  return (
    <div ref={box}>
      <div className="algo" data-across={across} role="group" aria-label={s.picture}>
        <p className="algo-label" data-side="start">
          {s.interface}
        </p>
        <p className="algo-label" data-side="end">
          {s.pairs}
        </p>
        <ul className="algo-apps">
          {EVOLVING_APPS.map((app, i) => {
            const version = versionOf(i, at);
            const { tile, glyph } = APP_LOOK[app];
            return (
              <li key={app} data-on={round?.app === i && at?.beat === "better"}>
                <MadeAppMark tile={tile} size={28}>
                  <SiteGlyph name={glyph} width={16} height={16} />
                </MadeAppMark>
                <strong>{s.apps[app]}</strong>
                <span className="algo-version">
                  <span key={version} data-up={waiting && version > 1}>
                    v{version}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
        <div ref={middle} className="algo-bus" aria-hidden="true">
          <span className="algo-field">
            <span ref={light} className="algo-light" />
          </span>
          {at && at.beat !== "plug" && (
            <Trace key={at.round} round={at.round} across={across} drawn={waiting} />
          )}
          <span ref={signal} className="algo-signal" />
        </div>
        <ExternalLinkScope>
          <ul className="algo-modules">
            {RSI_TOOLKITS.map(({ name, arxiv }, i) => (
              <li key={name} data-on={round?.algorithm === i}>
                <span className="algo-pin" aria-hidden="true">
                  <i />
                </span>
                {arxiv === null ? (
                  <span className="algo-module">
                    <strong>{name}</strong>
                    <small>{s.builtIn}</small>
                  </span>
                ) : (
                  <ExternalLink
                    href={`https://arxiv.org/abs/${arxiv}`}
                    className="algo-module"
                    aria-label={s.paper(name, arxiv)}
                  >
                    <strong>{name}</strong>
                    <small>
                      <span className="font-mono">{arxiv}</span>
                      <SiteGlyph name="arrowUpRight" width={11} height={11} />
                    </small>
                  </ExternalLink>
                )}
              </li>
            ))}
          </ul>
        </ExternalLinkScope>
      </div>
    </div>
  );
}
