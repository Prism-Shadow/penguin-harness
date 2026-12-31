/**
 * Vibe Coding on the Harness OS, happening: a sentence makes a small game, the game opens and is
 * played, the next sentence changes it in place. The game is real and can be played here, and the
 * suggested sentence can be sent; the first touch hands the demo over for good. Off screen it
 * waits. Under reduced motion it opens on the finished picture and moves only when played.
 */
import { useEffect, useReducer, useState } from "react";
import type { CSSProperties } from "react";
import { S } from "../lib/strings";
import { FINISHED_DEMO, HOLES, isGolden, NEW_DEMO, nextAsk, play } from "../lib/vibe-demo";
import type { Demo } from "../lib/vibe-demo";
import { usePrefersReducedMotion } from "../lib/reduced-motion";
import { useVisibleActivity } from "../lib/visible-activity";
import { AppMark, MadeAppMark } from "../components/app-mark";
import { CheckIcon, SpinnerIcon } from "../components/icons";
import { Section } from "../components/section";
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import { UserMessage } from "../components/product-window/product-window";
import "./harness-os.css";

/** The apps already on the desktop, by their App Center ids. */
const DOCK = ["models", "plugins", "terminal", "builtin-browser", "machines", "usage"];

/** The demo's own pace: a pause before the first sentence, the making, a catch, the next sentence. */
const FIRST_ASK_MS = 700;
const BUILD_MS = { first: 1600, next: 1200 };
const REACH_MS = 620;
const CATCH_MS = 420;
/** Catches before the second sentence, and before the demo leaves the game to the visitor. */
const CATCHES = { beforeChange: 4, all: 9 };
/** How long a fish waits to be caught once the game is the visitor's. */
const SWIM_MS = 1700;

function FishGlyph({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="white" aria-hidden="true">
      <path d="M2.5 12c2.6-4 6-5.8 9.4-5.8 3 0 5.3 1.4 6.8 3.4L22 7.2v9.6l-3.3-2.4c-1.5 2-3.8 3.4-6.8 3.4C8.5 17.8 5.1 16 2.5 12Zm5.2-.2a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6Z" />
    </svg>
  );
}

/** One ice hole. The fish stands behind the hole's front rim and slides up from under it. */
function Hole({ index, up, golden }: { index: number; up: boolean; golden: boolean }) {
  const clip = `ice-hole-${index}`;
  return (
    <svg viewBox="0 0 120 88" className="ice-hole" aria-hidden="true">
      <clipPath id={clip}>
        <path d="M0 -20H120V62H104A44 15 0 0 1 16 62H0Z" />
      </clipPath>
      <ellipse className="ice-rim" cx="60" cy="63" rx="50" ry="19" />
      <ellipse className="ice-water" cx="60" cy="62" rx="44" ry="15" />
      <g clipPath={`url(#${clip})`}>
        <g className="ice-fish" data-up={up} data-golden={golden}>
          <g transform="translate(60 30) rotate(-64)">
            <path className="ice-fin" d="M-30 0-52-15q6 15 0 30ZM-8-15Q0-31 14-27L12-14Z" />
            <path className="ice-body" d="M-36 0C-22-20 14-23 35 0 14 23-22 20-36 0Z" />
            <path className="ice-belly" d="M-31 5C-14 21 14 20 34 2 16 9-12 11-31 5Z" />
            <path className="ice-gill" d="M9-11q-6 11 0 21" />
            <circle cx="20" cy="-4" r="4.6" fill="white" />
            <circle cx="21" cy="-4" r="2.5" fill="#14233a" />
          </g>
        </g>
      </g>
    </svg>
  );
}

const centre = (hole: number): CSSProperties => ({
  left: `${(((hole % 3) + 0.5) / 3) * 100}%`,
  top: `${((Math.floor(hole / 3) + 0.5) / 2) * 100}%`,
});

/** The game itself. `pointer` is the hole the demo's own hand is at, null once it has let go. */
function Game({
  demo,
  pointer,
  onCatch,
}: {
  demo: Demo;
  pointer: number | null;
  onCatch: (hole: number) => void;
}) {
  const T = S.harnessOs.demo;
  const golden = isGolden(demo);
  return (
    <div className="ice" data-night={demo.night}>
      <div className="ice-board">
        {Array.from({ length: HOLES }, (_, hole) => {
          const up = demo.fish.hole === hole;
          const name = up
            ? `${T.hole(hole + 1)}, ${golden ? T.goldFish : T.fish}`
            : T.hole(hole + 1);
          return (
            <button key={hole} type="button" aria-label={name} onClick={() => onCatch(hole)}>
              <Hole index={hole} up={up} golden={up && golden} />
            </button>
          );
        })}
        {demo.caught && (
          <span
            key={demo.caught.count}
            className="ice-points"
            data-golden={demo.caught.points > 1}
            style={centre(demo.caught.hole)}
            aria-hidden="true"
          >
            +{demo.caught.points}
          </span>
        )}
        {pointer !== null && (
          <svg
            viewBox="0 0 24 24"
            className="ice-pointer"
            style={centre(pointer)}
            aria-hidden="true"
          >
            <path d="M5 3l14 8.2-6.2 1.300L9.6 18.500Z" />
          </svg>
        )}
      </div>
    </div>
  );
}

/** The desktop the app stands on: the ice at dawn, in flat shapes. */
function Wallpaper() {
  return (
    <svg
      className="os-wallpaper"
      viewBox="0 0 800 480"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
    >
      <circle className="wall-sun" cx="610" cy="250" r="120" />
      <path
        className="wall-far"
        d="M0 330 90 236 150 276 250 170 330 262 390 236 500 330 610 262 690 300 800 212V480H0Z"
      />
      <path className="wall-near" d="M0 372 130 330 280 366 440 338 620 372 800 326V480H0Z" />
      <path className="wall-ice" d="M0 420 210 396 430 418 640 392 800 410V480H0Z" />
    </svg>
  );
}

export function HarnessOs() {
  const T = S.harnessOs;
  const D = T.demo;
  const { ref, active } = useVisibleActivity<HTMLDivElement>();
  const reduced = usePrefersReducedMotion();
  const [demo, move] = useReducer(play, reduced ? FINISHED_DEMO : NEW_DEMO);
  /** The visitor has the demo: they touched it, or it has played itself through. */
  const [yours, setYours] = useState(reduced);
  const [pointer, setPointer] = useState<number | null>(null);
  const caught = demo.caught?.count ?? 0;
  const made = demo.version > 0;
  const auto = active && !yours && !reduced;

  // Nothing plays any more (the page is being printed, say): go to where it would have ended.
  useEffect(() => {
    if (!reduced || yours) return;
    move({ type: "finish" });
    setYours(true);
  }, [reduced, yours]);

  // A sentence takes a moment, whoever sent it.
  useEffect(() => {
    if (demo.building === null || !active) return;
    const wait = made ? BUILD_MS.next : BUILD_MS.first;
    const timer = window.setTimeout(() => move({ type: "built" }), wait);
    return () => window.clearTimeout(timer);
  }, [demo.building, active, made]);

  // The demo's own hand: it sends the two sentences, and catches fish in between.
  useEffect(() => {
    if (!auto) return;
    if (demo.asked.length === 0) {
      const timer = window.setTimeout(() => move({ type: "ask" }), FIRST_ASK_MS);
      return () => window.clearTimeout(timer);
    }
    if (!made) return;
    if (caught >= CATCHES.all) {
      setYours(true);
      return;
    }
    if (demo.asked.length === 1 && caught >= CATCHES.beforeChange) move({ type: "ask" });
    const { hole } = demo.fish;
    const reach = window.setTimeout(() => setPointer(hole), CATCH_MS);
    const grab = window.setTimeout(() => move({ type: "catch", hole }), CATCH_MS + REACH_MS);
    return () => {
      window.clearTimeout(reach);
      window.clearTimeout(grab);
    };
  }, [auto, made, demo.asked.length, demo.fish, caught]);

  // In the visitor's hands a fish does not wait for ever.
  useEffect(() => {
    if (!yours || !active || reduced || !made) return;
    const timer = window.setTimeout(
      () => move({ type: "swim", by: Math.floor(Math.random() * HOLES) }),
      SWIM_MS,
    );
    return () => window.clearTimeout(timer);
  }, [yours, active, reduced, made, demo.fish]);

  const first = Math.max(0, demo.asked.length - 2);
  return (
    <Section id="harness-os" title={T.title} lead={T.lead}>
      <div ref={ref} className="os pw-scope" role="group" aria-label={`${D.label}: ${D.game}`}>
        <div className="os-chat">
          <ol className="os-messages" aria-live={yours ? "polite" : "off"}>
            {demo.asked.slice(first).map((ask, offset) => {
              const index = first + offset;
              const building = demo.building !== null && index === demo.asked.length - 1;
              return (
                <li key={index} className="anim-rise">
                  <UserMessage>{D.asks[ask]}</UserMessage>
                  <p className="os-answer">
                    {building ? (
                      <SpinnerIcon className="h-4 w-4 animate-spin text-gray-400" />
                    ) : (
                      <CheckIcon className="h-4 w-4 text-green-600 dark:text-green-400" />
                    )}
                    {building
                      ? index === 0
                        ? D.building.first
                        : D.building.next
                      : index === 0
                        ? D.built
                        : D.reloaded(index + 1)}
                  </p>
                </li>
              );
            })}
          </ol>
          <button
            type="button"
            className="os-composer"
            disabled={demo.building !== null}
            onClick={() => {
              setYours(true);
              setPointer(null);
              move({ type: "ask" });
            }}
          >
            <span className="min-w-0 flex-1">{D.asks[nextAsk(demo)]}</span>
            <span className="os-send">
              <SiteGlyph name="arrowUp" width={16} height={16} />
              <span className="sr-only">{D.send}</span>
            </span>
          </button>
        </div>

        <div className="os-desktop">
          <Wallpaper />
          <span className="os-demo">{D.label}</span>
          <div className="os-stage">
            {made ? (
              <div className="os-window anim-rise">
                <div className="os-window-bar">
                  <MadeAppMark tile="sky" size={24}>
                    <FishGlyph size={15} />
                  </MadeAppMark>
                  <span className="font-semibold">{D.game}</span>
                  <span className="os-version tabular-nums">v{demo.version}</span>
                  <span className="ml-auto text-gray-600 tabular-nums dark:text-gray-400">
                    {D.score}{" "}
                    <strong className="text-gray-900 dark:text-white">{demo.score}</strong>
                  </span>
                </div>
                <Game
                  demo={demo}
                  pointer={auto ? pointer : null}
                  onCatch={(hole) => {
                    setYours(true);
                    setPointer(null);
                    move({ type: "catch", hole });
                  }}
                />
                {demo.version > 1 && (
                  <span key={demo.version} className="os-reload" aria-hidden="true" />
                )}
              </div>
            ) : (
              <p className="os-empty">{D.empty}</p>
            )}
          </div>
          <div className="os-dock" aria-hidden="true">
            {DOCK.map((app) => (
              <AppMark key={app} app={app} size={38} />
            ))}
            <span className="os-dock-new" data-made={made}>
              <MadeAppMark tile="sky" size={38}>
                <FishGlyph size={24} />
              </MadeAppMark>
            </span>
          </div>
        </div>
      </div>
    </Section>
  );
}
