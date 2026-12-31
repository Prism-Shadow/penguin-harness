/**
 * The same conversation in the app: a film of the real Web App (scene `adaptation` of
 * packages/ui-gallery/scripts/films). It plays once, while it is on the screen, and says which
 * second it is at; before that it shows its first picture, and after it, or where it cannot play,
 * its last one.
 */
import { useEffect, useRef } from "react";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";

/** The app's window in the film, in px of the app: beside the chat, and on a phone. */
export const FILM_SIZE = {
  desktop: { width: 540, height: 560 },
  phone: { width: 390, height: 500 },
} as const;
export type FilmLayout = keyof typeof FILM_SIZE;

const files = import.meta.glob<string>("./film/*.{webp,mp4}", {
  eager: true,
  query: "?url",
  import: "default",
});

export function ConversationFilm({
  locale,
  dark,
  layout,
  alt,
  state,
  playing,
  onTime,
  onEnd,
}: {
  locale: SiteLocale;
  dark: boolean;
  layout: FilmLayout;
  alt: string;
  /** What stands: the first picture before the film, the film, or the last picture. */
  state: "waiting" | "playing" | "finished";
  /** Whether it may run now. */
  playing: boolean;
  onTime: (seconds: number) => void;
  onEnd: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const name = `./film/adaptation-${layout}-${locale}-${dark ? "dark" : "light"}`;
  const sources = [
    { src: files[`${name}.av1.mp4`], type: 'video/mp4; codecs="av01.0.12M.08"' },
    { src: files[`${name}.h264.mp4`], type: "video/mp4" },
  ].filter((source) => source.src);
  const films = sources.length > 0;

  useEffect(() => {
    const player = video.current;
    if (state !== "playing") return;
    if (!films || !player) return onEnd();
    if (!playing) return player.pause();
    // A phone saving power refuses to play by itself: the finished picture says it all.
    player.play().catch((error: DOMException) => {
      if (error.name === "NotAllowedError") onEnd();
    });
    let frame = requestAnimationFrame(function read() {
      onTime(player.currentTime);
      frame = requestAnimationFrame(read);
    });
    return () => cancelAnimationFrame(frame);
  }, [state, playing, films, name, onTime, onEnd]);

  const size = FILM_SIZE[layout];
  return (
    <div className="look-panel film" style={{ aspectRatio: `${size.width} / ${size.height}` }}>
      <img
        src={files[`${name}${state === "finished" ? "-end" : ""}.webp`]}
        alt={alt}
        {...size}
        loading={state === "waiting" ? "eager" : "lazy"}
        decoding="async"
      />
      {state !== "finished" && films && (
        <video
          key={name}
          ref={video}
          muted
          playsInline
          preload={state === "waiting" ? "metadata" : "auto"}
          aria-hidden="true"
          onEnded={onEnd}
          onError={onEnd}
        >
          {sources.map((source) => (
            <source key={source.type} {...source} />
          ))}
        </video>
      )}
    </div>
  );
}
