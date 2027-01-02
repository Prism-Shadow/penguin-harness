/**
 * The raffle of a company's holiday party, for the big screen: everybody's name on rings round a
 * golden disc, three prizes below. One press sets the rings going, the next one stops them, and whoever
 * the draw has picked comes to rest in the disc. Afterwards a short film names all the winners.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { namesIn, pick } from "./draw";
import type { Won } from "./draw";
import { Film, Poster } from "./film";
import { Rings } from "./rings";
import { GUESTS, PRIZES, T } from "./strings";

export interface CaseProps {
  dark: boolean;
  /** On the screen: otherwise nothing moves. */
  active: boolean;
  /** Nothing moves until the visitor acts. */
  still: boolean;
  /** The address of a file in `assets/`. */
  asset: (name: string) => string;
  /** Where the real app keeps its list and winners; without it nothing is kept. */
  keep?: string;
  /** The visitor took over. */
  onUse?: () => void;
}

const FONT = '"MiSans", "Noto Sans SC", system-ui, sans-serif';
/** It shows itself once: this long a look first, then this long a race. */
const LOOK_MS = 1200;
const SHOW_MS = 2200;
/** Nobody presses stop: it stops by itself. */
const PATIENCE_MS = 7000;

interface Kept {
  people: string[];
  won: Won;
}

function recall(keep: string | undefined): Kept | null {
  if (!keep) return null;
  try {
    const kept = JSON.parse(localStorage.getItem(keep) ?? "null") as Kept | null;
    return Array.isArray(kept?.people) && Array.isArray(kept.won) ? kept : null;
  } catch {
    return null;
  }
}

/** The evening as it stands at first: all prizes drawn. */
const evening = (people: readonly string[]): Won =>
  [[62], [80, 6, 248], [65, 110, 134, 251, 68]].map((won) => won.map((n) => people[n]!));
const NONE: Won = [[], [], []];

export function App({ active, still, keep, onUse }: CaseProps) {
  const [kept] = useState(() => recall(keep));
  const [people, setPeople] = useState(() => kept?.people ?? GUESTS);
  const [won, setWon] = useState<Won>(() => kept?.won ?? (keep ? NONE : evening(GUESTS)));
  const [prize, setPrize] = useState(() => (keep && !kept ? 2 : 0));
  const [state, setState] = useState<"rest" | "race" | "slow">("rest");
  const [over, setOver] = useState<"film" | "list" | null>(null);
  const [used, setUsed] = useState(false);

  const root = useRef<HTMLDivElement>(null);
  const band = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const rings = useRef<Rings>(undefined);
  const coming = useRef<string[]>([]);
  const live = useRef({ people, won, prize });
  live.current = { people, won, prize };

  const count = PRIZES[prize]!.count;
  const winners = won[prize]!;

  useEffect(() => {
    const made = new Rings(back.current!, front.current!, FONT);
    rings.current = made;
    made.onLand = () => {
      setWon((now) =>
        now.map((names, n) => (n === live.current.prize ? [...names, ...coming.current] : names)),
      );
      setState("rest");
    };
    const box = root.current!;
    const measure = () => {
      made.measure(box.clientWidth, box.clientHeight, band.current!.offsetHeight);
      box.style.setProperty("--x", `${made.center.x}px`);
      box.style.setProperty("--y", `${made.center.y}px`);
      box.style.setProperty("--disc", `${made.center.disc}px`);
    };
    measure();
    made.invite(live.current.people);
    made.settle(live.current.won[live.current.prize]!);
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    // The names are pictures: drawn again once their lettering is there.
    void document.fonts.load(`600 17px ${FONT}`, live.current.people.join("")).then(
      () => made.relettered(),
      () => {},
    );
    return () => {
      observer.disconnect();
      made.pause();
    };
  }, []);

  useEffect(() => {
    if (active) rings.current?.play();
    else rings.current?.pause();
  }, [active]);

  const race = useCallback((n: number) => {
    const { won, people } = live.current;
    setPrize(n);
    // All drawn: the prize is drawn anew, and its winners are in again.
    if (won[n]!.length >= PRIZES[n]!.count) setWon(won.map((names, i) => (i === n ? [] : names)));
    rings.current!.invite(people);
    rings.current!.race();
    setState("race");
  }, []);

  const stop = useCallback(() => {
    const { won, people, prize } = live.current;
    coming.current = pick(people, won, PRIZES[prize]!.count - won[prize]!.length);
    rings.current!.stop(coming.current);
    setState("slow");
  }, []);

  // Shows itself at work once.
  const shown = useRef(false);
  useEffect(() => {
    if (!active || still || used || keep || shown.current || state !== "rest") return;
    const timer = window.setTimeout(() => {
      shown.current = true;
      race(0);
    }, LOOK_MS);
    return () => window.clearTimeout(timer);
  }, [active, still, used, keep, state, race]);
  useEffect(() => {
    if (!active || state !== "race") return;
    const timer = window.setTimeout(stop, used || keep ? PATIENCE_MS : SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [active, state, used, keep, stop]);

  useEffect(() => {
    if (!keep || state !== "rest") return;
    try {
      localStorage.setItem(keep, JSON.stringify({ people, won }));
    } catch {
      // Full or forbidden: the evening goes on without being kept.
    }
  }, [keep, people, won, state]);

  const take = () => {
    if (used) return;
    setUsed(true);
    onUse?.();
  };
  const choose = (n: number) => {
    if (state !== "rest") return;
    setPrize(n);
    rings.current!.settle(won[n]!);
  };

  const busy = state !== "rest";
  const drawn = winners.length >= count;
  return (
    <div
      ref={root}
      className="case-raffle"
      data-state={state}
      data-shown={!busy && winners.length > 0}
      onPointerDownCapture={take}
      onKeyDownCapture={take}
    >
      <canvas ref={back} className="raffle-rings" aria-hidden="true" />
      <header className="raffle-head">
        <h3>{T.title}</h3>
        <p>{T.guests(people.length)}</p>
      </header>
      <div className="raffle-tools">
        <button type="button" disabled={busy} onClick={() => setOver("list")}>
          {T.list}
        </button>
      </div>
      <button
        type="button"
        className="raffle-poster"
        disabled={busy || !won.flat().length}
        onClick={() => setOver("film")}
      >
        <Poster won={won} />
        <span>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M5 3.2v9.6l7.6-4.8z" />
          </svg>
          {T.film.name}
        </span>
      </button>

      <div className="raffle-disc">
        <svg viewBox="0 0 200 200" aria-hidden="true">
          <circle cx="100" cy="100" r="96.5" pathLength="288" />
          <circle cx="100" cy="100" r="96.5" pathLength="288" />
        </svg>
        <div aria-live="polite">
          {!busy && winners.length > 0 ? (
            <>
              <p>{T.congrats}</p>
              <ul data-count={winners.length}>
                {winners.map((name) => (
                  <li key={name} style={{ "--letters": lettersOf(name) } as CSSProperties}>
                    {name}
                  </li>
                ))}
              </ul>
              <p>
                <span>{PRIZES[prize]!.name}</span> <span>{PRIZES[prize]!.gift}</span>
              </p>
            </>
          ) : (
            <>
              <strong>{PRIZES[prize]!.name}</strong>
              <p>{busy ? T.turning : PRIZES[prize]!.gift}</p>
            </>
          )}
        </div>
      </div>
      <canvas ref={front} className="raffle-paper" aria-hidden="true" />

      <div ref={band} className="raffle-band">
        <div className="raffle-prizes" role="group">
          {PRIZES.map((each, n) => (
            <button
              key={each.name}
              type="button"
              aria-pressed={n === prize}
              disabled={busy && n !== prize}
              onClick={() => choose(n)}
            >
              <b>{each.name}</b>
              <span>{each.gift}</span>
              <small>{T.left(won[n]!.length, each.count)}</small>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="raffle-go"
          disabled={state === "slow"}
          onClick={() => (state === "race" ? stop() : race(prize))}
        >
          {state === "race" ? T.stop : state === "slow" ? T.turning : drawn ? T.again : T.draw}
        </button>
      </div>

      {over === "film" && (
        <Film won={won} moving={active} still={still} onClose={() => setOver(null)} />
      )}
      {over === "list" && (
        <List
          people={people}
          onSave={(names) => {
            setPeople(names);
            setWon(NONE);
            rings.current!.invite(names);
            rings.current!.settle([]);
            setPrize(2);
            setOver(null);
          }}
          onReset={() => {
            setWon(NONE);
            rings.current!.settle([]);
            setPrize(2);
            setOver(null);
          }}
          onClose={() => setOver(null)}
        />
      )}
    </div>
  );
}

/** About how wide a name is, in heights of its letters: the disc fits its size to it. */
const lettersOf = (name: string) => name.length * 0.56;

function List({
  people,
  onSave,
  onReset,
  onClose,
}: {
  people: string[];
  onSave: (names: string[]) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(() => people.join("\n"));
  const names = namesIn(text);
  const least = PRIZES.reduce((sum, { count }) => sum + count, 0);
  const few = names.length < least;
  return (
    <div
      className="raffle-over"
      role="dialog"
      aria-label={T.list}
      onKeyDown={(event) => event.key === "Escape" && onClose()}
    >
      <form
        className="raffle-list"
        onSubmit={(event) => {
          event.preventDefault();
          if (!few) onSave(names);
        }}
      >
        <label>
          <b>{T.list}</b>
          <span>{few ? T.tooFew(least) : T.guests(names.length)}</span>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-describedby="raffle-hint"
            spellCheck={false}
          />
        </label>
        <p id="raffle-hint">{T.listHint}</p>
        <div>
          <button type="button" onClick={onReset}>
            {T.reset}
          </button>
          <button type="button" onClick={onClose}>
            {T.close}
          </button>
          <button type="submit" disabled={few}>
            {T.save}
          </button>
        </div>
      </form>
    </div>
  );
}
