/**
 * One film of the app: its first frame until its turn comes, then the film, which rests on its
 * last frame. Nothing but the picture is loaded before that turn.
 */
import { useEffect, useRef, useState } from "react";
import { Still } from "../../components/still";
import { useVisibleActivity } from "../../lib/visible-activity";
import type { CaseTake } from "./films";

export function CaseFilm({
  film,
  size,
  alt,
  playing,
  rested,
  onInView,
  onRest,
}: {
  film: CaseTake;
  /** In the app's own px. */
  size: { width: number; height: number };
  alt: string;
  playing: boolean;
  /** It has played: what it came to is shown. */
  rested: boolean;
  onInView: (inView: boolean) => void;
  onRest: () => void;
}) {
  const { ref: middle, active } = useVisibleActivity<HTMLSpanElement>();
  const video = useRef<HTMLVideoElement>(null);
  const [wanted, setWanted] = useState(false);
  const [moving, setMoving] = useState(false);
  if (playing && !wanted) setWanted(true);

  useEffect(() => onInView(active), [active, onInView]);
  useEffect(() => {
    const player = video.current;
    if (!player) return;
    if (!playing) return player.pause();
    if (player.ended) player.currentTime = 0;
    // Not allowed to play (a phone that saves power): the last frame tells it.
    player.play().catch((error: DOMException) => {
      if (error.name !== "AbortError") onRest();
    });
  }, [playing, wanted, onRest]);

  return (
    <div className="case-film" style={{ aspectRatio: `${size.width} / ${size.height}` }}>
      <span ref={middle} className="case-film-middle" aria-hidden />
      <Still
        src={rested ? film.end : film.still}
        alt={alt}
        {...size}
        loading="lazy"
        decoding="async"
      />
      {wanted && (
        <video
          ref={video}
          muted
          playsInline
          preload="auto"
          aria-hidden="true"
          data-moving={moving}
          onPlaying={() => setMoving(true)}
          onEnded={onRest}
        >
          {film.sources.map((source, i) => (
            <source
              key={source.src}
              {...source}
              // The last one failing is the film failing.
              onError={i === film.sources.length - 1 ? onRest : undefined}
            />
          ))}
        </video>
      )}
    </div>
  );
}
