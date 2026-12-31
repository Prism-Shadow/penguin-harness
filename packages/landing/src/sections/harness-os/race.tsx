/**
 * The racing game in its frame, which it fills. It drives itself until somebody takes the wheel;
 * keys belong to it only while they have it, and a finger that moves up or down still scrolls the
 * page. Where the game cannot run, its photograph stands. Its styles are in race.css, which the
 * page brings; its words and its photograph come from outside.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import type { Features, Hands } from "./game/drive";
import type { Dials, Game } from "./game/play";
import { useSettled } from "./game/settled";

/** The words on the game. */
export interface RaceCopy {
  /** What the game is called. */
  game: string;
  take: string;
  /** How to drive, without and with the turbo. */
  keys: string;
  keysTurbo: string;
  swipe: string;
  turbo: string;
}

/** Nobody has touched the wheel for this long: the car drives itself again. */
const IDLE_MS = 9000;
/** How far a finger goes sideways before it steers, px, and how much road a full width is, m. */
const GRIP_PX = 6;
const ROAD = 17;

const KEYS: Record<string, "left" | "right" | "turbo"> = {
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
  Space: "turbo",
  ArrowUp: "turbo",
};

export function Race({
  version,
  features,
  photo,
  near,
  active,
  still,
  copy,
  keep,
  onTake,
}: {
  /** The number on the game; 0 before there is one. */
  version: number;
  features: Features;
  /** A photograph of this version: stands until the game does, and where it cannot. */
  photo?: string;
  /** Close enough to the screen for its code to be fetched. */
  near: boolean;
  /** On the screen, and to be played. */
  active: boolean;
  /** Nothing moves until the visitor starts it. */
  still: boolean;
  copy: RaceCopy;
  /** Under this name the race goes on where it was when the page is loaded anew. */
  keep?: string;
  onTake?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "over">("loading");
  const [yours, setYours] = useState(false);
  const [started, setStarted] = useState(false);
  const speed = useRef<HTMLSpanElement>(null);
  const charge = useRef<HTMLSpanElement>(null);
  const [rank, setRank] = useState<1 | 2>(1);
  const [burning, setBurning] = useState(false);
  const held = useRef({ left: false, right: false, turbo: false });
  const touch = useRef<{ id: number; x: number; from: number; steers: boolean } | null>(null);
  const idle = useRef(0);
  const over = state === "over";
  /** Asked for once, the game stays: a canvas gives its context only once. */
  const [wanted, setWanted] = useState(false);
  const settled = useSettled(box, () => game.current?.fluent === true);
  if (!wanted && settled && (!still || started)) setWanted(true);
  /** Counts the games made, so that a new one learns at once what the page knows already. */
  const [loaded, setLoaded] = useState(0);

  useEffect(() => {
    // A failure shows when the game is wanted.
    if (near) void import("./game/play").catch(() => {});
  }, [near]);
  useEffect(() => {
    if (!wanted || over) return;
    let gone = false;
    let made: Game | null = null;
    void import("./game/play")
      .then(({ Game }) => {
        if (gone) return;
        made = new Game(
          canvas.current!,
          {
            onReady: () => setState("ready"),
            onDials: ({ speed: kmh, charge: full, rank: place, burning: burns }: Dials) => {
              if (speed.current) speed.current.textContent = String(kmh);
              if (charge.current) charge.current.style.scale = `${full} 1`;
              setRank(place);
              setBurning(burns);
            },
            onGiveUp: () => setState("over"),
          },
          keep,
        );
        game.current = made;
        setLoaded((n) => n + 1);
      })
      .catch(() => {
        if (!gone) setState("over");
      });
    return () => {
      gone = true;
      made?.dispose();
      game.current = null;
    };
  }, [wanted, over, keep]);

  useEffect(() => {
    if (game.current) game.current.features = features;
  }, [features, loaded]);

  const running = active && (settled || yours) && version > 0 && (!still || started);
  useEffect(() => {
    if (!game.current) return;
    if (running) game.current.play();
    else game.current.pause();
  }, [running, loaded]);

  const letGo = useCallback(() => {
    window.clearTimeout(idle.current);
    held.current = { left: false, right: false, turbo: false };
    touch.current = null;
    if (game.current) game.current.hands = null;
    setYours(false);
  }, []);
  useEffect(() => {
    if (!running || over) letGo();
  }, [running, over, letGo]);
  useEffect(() => () => window.clearTimeout(idle.current), []);

  /** The visitor steers: `change` is what their hands do now. */
  const steer = (change: Partial<Hands> = {}) => {
    if (over) return;
    if (!yours) {
      setYours(true);
      setStarted(true);
      onTake?.();
    }
    if (game.current) {
      game.current.hands = { steer: 0, aim: null, turbo: false, ...game.current.hands, ...change };
    }
    window.clearTimeout(idle.current);
    idle.current = window.setTimeout(letGo, IDLE_MS);
  };
  const take = () => {
    steer();
    box.current?.focus({ preventScroll: true });
  };

  const onKey = (event: KeyboardEvent, down: boolean) => {
    if (!yours) return;
    if (event.code === "Escape") {
      if (down) letGo();
      return;
    }
    const key = KEYS[event.code];
    // A button inside the game keeps its own Space.
    if (!key || event.target !== box.current || event.metaKey || event.ctrlKey || event.altKey)
      return;
    event.preventDefault();
    held.current[key] = down;
    const { left, right, turbo } = held.current;
    steer({ steer: Number(right) - Number(left), aim: null, turbo });
  };

  const across = (event: PointerEvent) => {
    const { left, width } = box.current!.getBoundingClientRect();
    return ((event.clientX - left) / width) * 2 - 1;
  };
  const onDown = (event: PointerEvent) => {
    if ((event.target as Element).closest("button")) return;
    if (event.pointerType === "mouse") {
      take();
      steer({ aim: across(event) * 7, turbo: yours });
      return;
    }
    touch.current = {
      id: event.pointerId,
      x: event.clientX,
      from: game.current?.hands?.aim ?? game.current?.lane ?? 0,
      steers: false,
    };
  };
  const onMove = (event: PointerEvent) => {
    if (event.pointerType === "mouse") {
      if (yours) steer({ aim: across(event) * 7 });
      return;
    }
    const finger = touch.current;
    if (finger?.id !== event.pointerId) return;
    const way = event.clientX - finger.x;
    if (!finger.steers) {
      if (Math.abs(way) < GRIP_PX) return;
      finger.steers = true;
      box.current!.setPointerCapture(event.pointerId);
    }
    const aim = finger.from + (way / box.current!.clientWidth) * ROAD;
    steer({ aim: Math.max(-5.7, Math.min(5.7, aim)) });
  };
  const onUp = (event: PointerEvent) => {
    if (event.pointerType === "mouse") {
      if (yours) steer({ turbo: false });
    } else if (touch.current?.id === event.pointerId) touch.current = null;
  };

  const { rival, turbo } = features;
  return (
    <div
      ref={box}
      className="race"
      role="group"
      aria-label={copy.game}
      tabIndex={yours ? 0 : -1}
      data-yours={yours}
      onKeyDown={(event) => onKey(event, true)}
      onKeyUp={(event) => onKey(event, false)}
      onBlur={(event) => {
        if (yours && !box.current!.contains(event.relatedTarget)) letGo();
      }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onPointerLeave={(event) => {
        if (yours && event.pointerType === "mouse") steer({ aim: null, turbo: false });
      }}
    >
      {photo && <img src={photo} alt="" decoding="sync" />}
      {!over && <canvas ref={canvas} data-ready={state === "ready"} aria-hidden="true" />}
      <span className="race-version">
        {rival && state === "ready" && <b>{rank}/2</b>}
        <span key={version}>v{version}</span>
      </span>
      {state === "ready" && (
        <>
          <span className="race-speed" aria-hidden="true">
            <span ref={speed}>288</span> km/h
          </span>
          {turbo && (
            <button
              type="button"
              className="race-turbo"
              data-burning={burning}
              onPointerDown={() => steer({ turbo: true })}
              onPointerUp={() => steer({ turbo: false })}
              onPointerCancel={() => steer({ turbo: false })}
              onKeyDown={(event) => {
                if (event.code === "Enter" || event.code === "Space") steer({ turbo: true });
              }}
              onKeyUp={() => steer({ turbo: false })}
              onContextMenu={(event) => event.preventDefault()}
            >
              {copy.turbo}
              <i>
                <span ref={charge} />
              </i>
            </button>
          )}
        </>
      )}
      {!over &&
        (yours ? (
          <span className="race-hint" aria-hidden="true">
            <span className="race-hint-keys">{turbo ? copy.keysTurbo : copy.keys}</span>
            <span className="race-hint-swipe">{copy.swipe}</span>
          </span>
        ) : (
          <button type="button" className="race-take" onClick={take}>
            <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
              <g stroke="currentColor" strokeWidth="1.6">
                <circle cx="10" cy="10" r="7.6" />
                <circle cx="10" cy="10.4" r="1.9" />
                <path d="M2.700 9.200c4.500-1.200 10.100-1.200 14.600 0M10 12.300v5.200" />
              </g>
            </svg>
            {copy.take}
          </button>
        ))}
      {version > 1 && <span key={version} className="race-reload" aria-hidden="true" />}
    </div>
  );
}
