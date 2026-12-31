/**
 * The loop's film, a step at a time. Held by the scroll it plays the step the reader has reached
 * and waits at its end; going back shows the end of the step gone back to. Not held it plays
 * through once, and says which step it is in. The row of the evaluation that decides is marked
 * with a hairline, drawn from the run's place on the ring.
 */
import { useEffect, useRef, useState } from "react";
import type { Ref } from "react";
import { useVisibleActivity } from "../../lib/visible-activity";
import type { Film } from "./app-film";

export interface LoopFilm extends Film {
  /** The end of each step, in seconds. */
  ends: readonly number[];
  /** The last picture of each step, for a page without motion and until the film is there. */
  stills: readonly string[];
  /** The row a step's result is read in, and when it is written. */
  rows: readonly ({ at: number; y: number; right: number; tone: "fail" | "pass" } | null)[];
}

export function StepFilm({
  film,
  alt,
  step,
  held,
  still,
  onStep,
  mark,
  ref,
}: {
  film: LoopFilm;
  alt: string;
  step: number;
  held: boolean;
  still: boolean;
  onStep: (step: number) => void;
  /** The step's place on the ring, in the picture's px. */
  mark?: { x: number; y: number };
  ref: Ref<HTMLDivElement>;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const shown = useRef(step);
  const [ready, setReady] = useState(false);
  const [now, setNow] = useState(0);
  const { ref: box, active } = useVisibleActivity<HTMLDivElement>();
  const row = film.rows[step];
  const start = step === 0 ? 0 : film.ends[step - 1]!;
  const end = film.ends[step]!;

  // Held: one step on is played, anything else is gone to.
  useEffect(() => {
    const player = video.current;
    if (!player || !held || !ready) return;
    const last = shown.current;
    shown.current = step;
    if (step === last + 1 || step === 0) {
      if (Math.abs(player.currentTime - start) > 0.4) player.currentTime = start;
      if (active) void player.play().catch(() => undefined);
    } else if (step !== last) {
      player.pause();
      player.currentTime = end - 0.02;
    }
  }, [step, held, ready, active, start, end]);

  // Not held: it plays through once it is on the screen.
  useEffect(() => {
    const player = video.current;
    if (!player || held || still) return;
    if (active) void player.play().catch(() => undefined);
    else player.pause();
  }, [held, still, active, ready]);

  useEffect(() => {
    const player = video.current;
    if (!player || still) return;
    let frame = 0;
    const read = () => {
      frame = requestAnimationFrame(read);
      const time = player.currentTime;
      setNow(Math.floor(time * 10) / 10);
      if (held) {
        if (time >= end - 0.03 && !player.paused) player.pause();
      } else {
        const reached = film.ends.findIndex((at) => time < at - 0.03);
        onStep(reached < 0 ? film.ends.length - 1 : reached);
      }
    };
    if (active) read();
    return () => cancelAnimationFrame(frame);
  }, [active, held, still, end, film, onStep]);

  const [app, setApp] = useState<HTMLDivElement | null>(null);
  const decided = row && (still || !ready || now >= row.at);
  const scale = app ? app.clientWidth / film.size.width : 1;
  return (
    <div className="step-film" ref={box}>
      <div
        ref={(node) => {
          setApp(node);
          if (typeof ref === "function") ref(node);
          else if (ref) ref.current = node;
        }}
        className="app-film"
        style={{ aspectRatio: `${film.size.width} / ${film.size.height}` }}
      >
        <img
          src={film.stills[step]}
          alt={alt}
          width={film.size.width}
          height={film.size.height}
          decoding="async"
        />
        {!still && (
          <video
            ref={video}
            muted
            playsInline
            preload="auto"
            aria-hidden="true"
            data-ready={ready}
            onLoadedData={() => setReady(true)}
          >
            {film.sources?.map((source) => (
              <source key={source.src} {...source} />
            ))}
          </video>
        )}
      </div>
      {row && app && (
        <Leader
          key={step}
          lit={Boolean(decided)}
          tone={row.tone}
          from={mark}
          left={app.offsetLeft + 26 * scale}
          right={app.offsetLeft + row.right * scale}
          edge={app.offsetLeft + app.clientWidth}
          y={app.offsetTop + row.y * scale}
        />
      )}
    </div>
  );
}

/** From the ring to the row: a line under the row, and on to the step it belongs to. */
function Leader({
  lit,
  tone,
  from,
  left,
  right,
  edge,
  y,
}: {
  lit: boolean;
  tone: "fail" | "pass";
  from?: { x: number; y: number };
  left: number;
  right: number;
  edge: number;
  y: number;
}) {
  const bend = edge + 26;
  const path = from
    ? `M${from.x} ${from.y}L${bend + Math.min(20, Math.abs(from.y - y))} ${from.y}L${bend} ${y}L${left} ${y}`
    : `M${edge} ${y}L${left} ${y}`;
  return (
    <svg className="loop-leader" data-tone={tone} data-lit={lit} aria-hidden="true">
      <path d={path} pathLength={1} />
      <circle cx={right} cy={y} r={2.5} />
    </svg>
  );
}
