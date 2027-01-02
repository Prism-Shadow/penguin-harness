/**
 * The self-evolution algorithms as chips on a circuit board, around the harness's one interface.
 * One chip is out of its socket; it goes in, its traces light up and a signal runs to the
 * interface, and the next chip comes out. After every chip has had its turn the board stays as it
 * is: all at work, one lifted out.
 *
 * It is finished in the first paint, and stays so under reduced motion and in print; only a board
 * still below the screen starts from the beginning. What moves does so by `transform`.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import { ExternalLink, ExternalLinkScope } from "../../components/external-link";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { useWidth } from "../../lib/use-width";
import { useVisibleActivity } from "../../lib/visible-activity";
import { FINISHED, RSI_TOOLKITS, TURNS, chipAtWork, chipOut, nextProgress } from "./algorithms";
import type { Progress, TurnBeat } from "./algorithms";
import { layBoard, pathOf, wayAlong } from "./board";
import type { Box, Place, Point } from "./board";
import { algorithmsStrings } from "./strings";
import "./algorithms.css";

const BEAT_MS: Readonly<Record<TurnBeat, number>> = { plug: 420, run: 1000, lift: 900 };
const SIGNAL_MS = 720;
/** From one trace's light to the next one's: together they read as data, not as a front. */
const STAGGER_MS = 70;

const boxStyle = ({ x, y, width, height }: Box): CSSProperties => ({
  left: x,
  top: y,
  width,
  height,
});

/** The end of the interface a chip's traces arrive at; those in the middle arrive at the Agent. */
function endOf(chip: number | null): "start" | "middle" | "end" {
  const place = (chip ?? 2) % 5;
  return place < 2 ? "start" : place > 2 ? "end" : "middle";
}

/** A light on each of a chip's traces, once, from its pins to the interface. */
function Signal({ traces }: { traces: Place["traces"] }) {
  const lights = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const running = [...(lights.current?.children ?? [])].map((light, i) => {
      const at = ([x, y]: Point) => `translate(${x}px, ${y}px)`;
      const frames = wayAlong(traces[i]!).map(({ at: point, share }) => ({
        transform: at(point),
        opacity: 1,
        offset: share,
      }));
      return light.animate(frames, {
        duration: SIGNAL_MS,
        delay: ((i * 5) % traces.length) * STAGGER_MS,
      });
    });
    return () => running.forEach((animation) => animation.cancel());
  }, [traces]);
  return (
    <span ref={lights}>
      {traces.map((_, i) => (
        <i key={i} className="board-light" />
      ))}
    </span>
  );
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
    typeof window === "undefined"
      ? 1184
      : Math.min(1184, window.innerWidth - (window.innerWidth < 768 ? 40 : 48)),
  );
  const board = useMemo(() => layBoard(width), [width]);
  const reduced = usePrefersReducedMotion();
  // The middle of the board decides: it starts once it can be seen what it does.
  const { ref: middle, active } = useVisibleActivity<HTMLDivElement>();
  // `null` before the first turn.
  const [at, setAt] = useState<Progress | null>(FINISHED);
  const [waiting, setWaiting] = useState(false);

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
        const next = at === null ? { turn: 0, beat: "plug" as const } : nextProgress(at);
        if (next) setAt(next);
        else setWaiting(false);
      },
      at === null ? 700 : BEAT_MS[at.beat],
    );
    return () => window.clearTimeout(timer);
  }, [playing, at]);

  const out = chipOut(at);
  const atWork = chipAtWork(at);
  // While one chip goes in or out, two others are heard: the rest of the board is at work too.
  const heard =
    !playing || at === null
      ? []
      : at.beat === "run"
        ? [TURNS[at.turn]!]
        : at.beat === "lift"
          ? [3, 6].map((ahead) => TURNS[(at.turn + ahead) % TURNS.length]!)
          : [];
  return (
    <div ref={box}>
      <div
        className="board"
        data-across={board.across}
        data-moving={waiting}
        data-tight={board.width < 340}
        style={{ height: board.height }}
        role="group"
        aria-label={s.picture}
      >
        <svg className="board-traces" width={board.width} height={board.height} aria-hidden="true">
          {board.places.map(({ traces }, i) => {
            const d = traces.map(pathOf).join("");
            return (
              <g key={i} data-out={out === i} data-lit={atWork === i}>
                <path d={d} />
                <path className="board-lit" d={d} />
              </g>
            );
          })}
        </svg>
        <div className="board-hub" style={boxStyle(board.hub)}>
          <p className="board-interface">{s.interface}</p>
          <div
            ref={middle}
            className="board-bus"
            data-lit={atWork !== null}
            data-from={endOf(atWork)}
          >
            <p className="board-agent">Agent</p>
          </div>
        </div>
        <ExternalLinkScope>
          <ul>
            {RSI_TOOLKITS.map(({ name, paper }, i) => {
              const place = board.places[i]!;
              return (
                <li
                  key={name}
                  style={boxStyle(place)}
                  data-facing={place.facing}
                  data-out={out === i}
                  data-lit={atWork === i}
                >
                  {paper === null ? (
                    <span className="board-chip">
                      <strong>{name}</strong>
                      <small>{s.builtIn}</small>
                    </span>
                  ) : (
                    <ExternalLink
                      href={`https://arxiv.org/abs/${paper.arxiv}`}
                      className="board-chip"
                      aria-label={s.paper(name, paper.venue)}
                    >
                      <strong>{name}</strong>
                      <small>
                        {paper.venue}
                        <SiteGlyph name="arrowUpRight" width={11} height={11} />
                      </small>
                    </ExternalLink>
                  )}
                </li>
              );
            })}
          </ul>
        </ExternalLinkScope>
        <div className="board-signals" aria-hidden="true">
          {heard.map((chip) => (
            <Signal key={`${at?.turn}-${chip}`} traces={board.places[chip]!.traces} />
          ))}
        </div>
      </div>
    </div>
  );
}
