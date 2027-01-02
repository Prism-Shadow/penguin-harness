/** The winners' film: its small picture on the big screen, and the film itself over all of it. */
import { useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import type { Won } from "./draw";
import { Movie } from "./shots";
import type { Script } from "./shots";
import { PRIZES, T } from "./strings";

const FONT = '"MiSans", "Noto Sans SC", system-ui, sans-serif';

const scriptOf = (won: Won): Script => ({
  title: T.film.title,
  subtitle: T.film.subtitle,
  credits: PRIZES.map(({ name, gift }, n) => ({ prize: name, gift, names: won[n]! }))
    .filter(({ names }) => names.length > 0)
    .reverse(),
  end: T.film.end,
  farewell: T.film.farewell,
});

/** The film for this canvas at its present size, once the lettering is there. */
async function moviesOf(canvas: HTMLCanvasElement, script: Script, most: number): Promise<Movie> {
  const names = script.credits.flatMap((credit) => credit.names).join("");
  await Promise.all(
    [500, 600, 700, 800].map((weight) => document.fonts.load(`${weight} 20px ${FONT}`, names)),
  ).catch(() => {});
  const scale = Math.min(most, window.devicePixelRatio || 1);
  canvas.width = Math.round(canvas.clientWidth * scale);
  canvas.height = Math.round(canvas.clientHeight * scale);
  return new Movie(canvas, script, FONT);
}

/** One picture of the film: the winner on stage, or the closed curtain while there is none. */
export function Poster({ won }: { won: Won }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const script = useMemo(() => scriptOf(won), [won]);
  useEffect(() => {
    let gone = false;
    void moviesOf(canvas.current!, script, 2).then((movie) => {
      if (gone) return;
      if (!script.credits.length) return movie.paintClosed();
      movie.prepareBest();
      movie.paint(movie.best);
    });
    return () => {
      gone = true;
    };
  }, [script]);
  return <canvas ref={canvas} data-closed={!script.credits.length} aria-hidden="true" />;
}

export function Film({
  won,
  moving,
  still,
  onClose,
}: {
  won: Won;
  moving: boolean;
  still: boolean;
  onClose: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const bar = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => close.current?.focus({ preventScroll: true }), []);
  const [script] = useState(() => scriptOf(won));
  const again = usePlay(canvas, bar, script, moving, still);
  return (
    <div
      className="raffle-over raffle-film"
      role="dialog"
      aria-label={T.film.name}
      onKeyDown={(event) => event.key === "Escape" && onClose()}
    >
      <canvas ref={canvas} role="img" aria-label={T.film.shows(script.credits)} />
      <div>
        <span>
          <i ref={bar} />
        </span>
        <button type="button" onClick={again}>
          {T.film.replay}
        </button>
        <button ref={close} type="button" onClick={onClose}>
          {T.close}
        </button>
      </div>
    </div>
  );
}

/** Runs the film on the canvas while it may move; gives a way back to its beginning. */
function usePlay(
  canvas: RefObject<HTMLCanvasElement | null>,
  bar: RefObject<HTMLElement | null>,
  script: Script,
  moving: boolean,
  still: boolean,
): () => void {
  const [movie, setMovie] = useState<Movie | null>(null);
  const time = useRef(0);
  /** With reduced motion the film is one picture, until the visitor asks for it. */
  const [asked, setAsked] = useState(0);
  const rests = still && asked === 0;

  useEffect(() => {
    let gone = false;
    let request = 0;
    const make = () =>
      void moviesOf(canvas.current!, script, 1.5).then((made) => {
        // One shot a frame, so that the page does not stand still.
        const step = () => {
          if (gone) return;
          if (made.prepare()) request = requestAnimationFrame(step);
          else setMovie(made);
        };
        step();
      });
    make();
    // Another size is another film.
    const size = canvas.current!.clientWidth;
    const sizes = new ResizeObserver(() => {
      if (canvas.current && canvas.current.clientWidth !== size) make();
    });
    sizes.observe(canvas.current!);
    return () => {
      gone = true;
      sizes.disconnect();
      cancelAnimationFrame(request);
    };
  }, [canvas, script]);

  useEffect(() => {
    if (!movie) return;
    const show = () => {
      movie.paint(time.current);
      bar.current!.style.scale = `${time.current / movie.long} 1`;
    };
    if (rests) {
      time.current = movie.best;
      return show();
    }
    if (!moving) return show();
    let request = 0;
    let last = performance.now();
    const frame = (now: number) => {
      time.current = Math.min(movie.long, time.current + Math.min(0.1, (now - last) / 1000));
      last = now;
      show();
      if (time.current < movie.long) request = requestAnimationFrame(frame);
    };
    request = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(request);
  }, [movie, moving, rests, asked, bar]);

  return () => {
    time.current = 0;
    setAsked((n) => n + 1);
  };
}
