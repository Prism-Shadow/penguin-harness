/**
 * The real app in its window: a photograph of it first, and over that its film once it can play.
 * The film tells the stage what the agent does at each moment.
 */
import { useEffect, useRef, useState } from "react";
import type { ReactNode, Ref } from "react";
import type { FilmSource } from "../../lib/home-films";
import type { Signal } from "./director";
import { Still } from "../../components/still";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { useStage } from "./stage";

export interface Film {
  /** Its size in the app's own px. */
  size: { width: number; height: number };
  /** The first frame, until the film plays. */
  still: string;
  /** The last frame: the picture of a page without motion. */
  end?: string;
  /** What to play, best first; without any its stills are shown. */
  sources: readonly FilmSource[];
  /** What the agent does, in seconds of the film. */
  cues?: readonly { at: number; signal: Signal }[];
}

export function AppFilm({
  film,
  alt,
  once = false,
  ref,
  children,
}: {
  film: Film;
  /** Plays through once and stays at its end. */
  once?: boolean;
  alt: string;
  ref?: Ref<HTMLDivElement>;
  children?: ReactNode;
}) {
  const stage = useStage();
  const reduced = usePrefersReducedMotion();
  const video = useRef<HTMLVideoElement>(null);
  // Both are laid on as light, so only one of them may be there.
  const [playing, setPlaying] = useState(false);
  // A phone that saves power lets no film play by itself: the finished picture says it all.
  const [refused, setRefused] = useState(false);
  const moves = film.sources.length > 0 && !reduced && !refused;
  useEffect(() => {
    if (!moves) return;
    video.current?.play().catch((error: DOMException) => {
      if (error.name === "NotAllowedError") setRefused(true);
    });
  }, [moves]);
  useEffect(() => {
    const cues = film.cues ?? [];
    if (!stage || reduced || cues.length === 0) return;
    const from = performance.now();
    let last = 0;
    const length = cues.at(-1)!.at + 4;
    const timer = window.setInterval(() => {
      // Without a film the same story is told by the clock.
      const now = video.current?.duration
        ? video.current.currentTime
        : ((performance.now() - from) / 1000) % length;
      if (now < last) last = 0;
      for (const { at, signal } of cues) if (at > last && at <= now) stage.signal(signal);
      last = now;
    }, 60);
    return () => window.clearInterval(timer);
  }, [stage, film, reduced]);
  return (
    <div
      ref={ref}
      className="app-film"
      data-glass
      data-playing={playing && !reduced}
      style={{ aspectRatio: `${film.size.width} / ${film.size.height}` }}
    >
      {/* The film's ground is black and it is laid on as light: its side bar and header are the
          glass under them, its content lies on a calm pane of the app's own colour. */}
      <i className="app-film-glass look-glass" aria-hidden="true" />
      <i className="app-film-calm" aria-hidden="true" />
      <Still
        src={reduced || refused ? (film.end ?? film.still) : film.still}
        alt={alt}
        {...film.size}
        // In the first screen: painted with the words, not a moment after them.
        decoding="sync"
        fetchPriority="high"
      />
      {moves && (
        <video
          ref={video}
          muted
          loop={!once}
          playsInline
          autoPlay
          preload="auto"
          aria-hidden="true"
          onPlaying={() => setPlaying(true)}
        >
          {film.sources.map((source) => (
            <source key={source.src} {...source} />
          ))}
        </video>
      )}
      {children}
    </div>
  );
}
