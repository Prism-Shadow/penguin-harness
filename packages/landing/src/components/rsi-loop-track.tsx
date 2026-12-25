/**
 * The RSI Loop as a loop: five steps on a closed track, clockwise from the first. It is solid from
 * the first step to the last and dashed on the way back, because the next loop waits for the
 * person's next task. Inside stands what a loop changes, the Agent's version, as the two ways out
 * of the last step. For wide screens; a phone gets the list (rsi-loop-list.tsx).
 */
import type { ReactNode } from "react";
import { S } from "../lib/strings";
import type { LoopView } from "../lib/rsi-loop";

/** The track's height, and the radius of its two ends, px. */
const HEIGHT = 260;
const RADIUS = HEIGHT / 2;
/** Where the steps stand across the track: the middles of three columns. */
const [LEFT, MIDDLE, RIGHT] = ["16.667%", "50%", "83.333%"] as const;
/** Where the two ways out end. */
const [UP, STAY] = ["35%", "65%"] as const;
/** How far under the track's top they part, and where their arrows stop. */
const FORK = 184;
const EXIT = 134;

/** Each step's place on the track, and its words' place beside it. */
const PLACES = [
  { x: LEFT, y: 0, words: "col-start-1 row-start-1 self-end" },
  { x: MIDDLE, y: 0, words: "col-start-2 row-start-1 self-end" },
  { x: RIGHT, y: 0, words: "col-start-3 row-start-1 self-end" },
  { x: RIGHT, y: HEIGHT, words: "col-start-3 row-start-3" },
  { x: MIDDLE, y: HEIGHT, words: "col-start-2 row-start-3" },
] as const;

const WALKED = "stroke-brand-600 dark:stroke-brand-300";
const AHEAD = "stroke-gray-300 dark:stroke-gray-600";
const WAITS = "stroke-gray-400 dark:stroke-gray-500";
const fillOf = (stroke: string) => stroke.replaceAll("stroke-", "fill-");

/** An arrowhead with its middle on the line. */
function Head({ x, y, turn, tone }: { x: string; y: number; turn: number; tone: string }) {
  return (
    <svg x={x} y={y} className={`overflow-visible transition-colors duration-300 ${fillOf(tone)}`}>
      <path d="M-6-8 7 0-6 8z" transform={`rotate(${turn})`} />
    </svg>
  );
}

/** A curve that starts at a place given in percent. */
function End({ x, children }: { x: string; children: ReactNode }) {
  return (
    <svg x={x} className="overflow-visible">
      {children}
    </svg>
  );
}

export function RsiLoopTrack({ lines, versions, reached }: LoopView) {
  const T = S.rsiLoop;
  const last = T.steps.length;
  const tone = (step: number) => (reached > step ? WALKED : AHEAD);
  const done = reached >= last;
  // A run marks the way it took. Without one, both ways count the same.
  const exit = (way: "up" | "stay") =>
    !done ? AHEAD : (versions.took ?? way) === way ? WALKED : WAITS;
  return (
    <div className="grid grid-cols-3 text-center">
      <div aria-hidden="true" className="relative col-span-full row-start-2 my-5 h-[300px]">
        <svg
          className="absolute inset-x-0 top-5 w-full overflow-visible fill-none stroke-3"
          height={HEIGHT}
        >
          <g className={WAITS} strokeDasharray="9 7">
            <line x1={LEFT} x2={MIDDLE} y1={HEIGHT} y2={HEIGHT} />
            <End x={LEFT}>
              <path strokeDashoffset="9" d={`M0 ${HEIGHT}a${RADIUS} ${RADIUS} 0 0 1 0-${HEIGHT}`} />
            </End>
          </g>
          <g className="transition-colors duration-300">
            <line className={tone(1)} x1={LEFT} x2={MIDDLE} y1="0" y2="0" />
            <line className={tone(2)} x1={MIDDLE} x2={RIGHT} y1="0" y2="0" />
            <End x={RIGHT}>
              <path className={tone(3)} d={`M0 0a${RADIUS} ${RADIUS} 0 0 1 0 ${HEIGHT}`} />
            </End>
            <line className={tone(4)} x1={RIGHT} x2={MIDDLE} y1={HEIGHT} y2={HEIGHT} />
          </g>
          {(
            [
              [UP, exit("up")],
              [STAY, exit("stay")],
            ] as const
          ).map(([x, stroke]) => (
            <g key={x} className={stroke} strokeLinecap="square">
              <line x1={MIDDLE} x2={x} y1={FORK} y2={FORK} />
              <line x1={x} x2={x} y1={FORK} y2={EXIT + 8} />
              <g className="stroke-none">
                <Head x={x} y={EXIT + 4} turn={-90} tone={stroke} />
              </g>
            </g>
          ))}
          <line
            className={done ? WALKED : AHEAD}
            x1={MIDDLE}
            x2={MIDDLE}
            y1={HEIGHT - 20}
            y2={FORK}
          />
          <g className="stroke-none">
            <Head x="33.333%" y={0} turn={0} tone={tone(1)} />
            <Head x="66.667%" y={0} turn={0} tone={tone(2)} />
            <End x={RIGHT}>
              <Head x={`${RADIUS}`} y={RADIUS} turn={90} tone={tone(3)} />
            </End>
            <Head x="66.667%" y={HEIGHT} turn={180} tone={tone(4)} />
            <End x={LEFT}>
              <Head x={`${-RADIUS}`} y={RADIUS} turn={-90} tone={WAITS} />
            </End>
          </g>
        </svg>
        {PLACES.map(({ x, y }, i) => (
          <span
            key={i}
            style={{ left: x, top: y }}
            className={`absolute flex h-10 w-10 -translate-x-1/2 items-center justify-center rounded-full border-3 text-base font-semibold tabular-nums transition-colors duration-300 ${
              i < reached
                ? "border-brand-600 bg-brand-600 text-white dark:border-brand-300 dark:bg-brand-300 dark:text-gray-900"
                : "border-gray-300 bg-white text-gray-600 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-400"
            }`}
          >
            {i + 1}
          </span>
        ))}
      </div>

      <ol role="list" className="contents">
        {T.steps.map((step, i) => (
          <li key={step.name} className={`px-3 ${PLACES[i]!.words}`}>
            <p className="text-lg leading-7 font-semibold">{step.name}</p>
            {/* What the last step does is drawn: its two ways out. */}
            {i < last - 1 && (
              <p className="text-sm leading-6 text-balance text-gray-600 dark:text-gray-400">
                {step.note}
              </p>
            )}
            {lines && i < last - 1 && (
              <div
                className={`mt-1 text-base leading-7 font-medium text-balance break-keep tabular-nums transition-opacity duration-300 [overflow-wrap:break-word] ${i < reached ? "" : "opacity-0"}`}
              >
                {lines[i]!.map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
            )}
            {/* The way a run took is drawn, so it is said here. */}
            {lines && i === last - 1 && <p className="sr-only">{lines[i]!.join(" ")}</p>}
          </li>
        ))}
      </ol>
      <p className="col-start-1 row-start-3 px-3 text-sm leading-6 text-balance break-keep text-gray-600 [overflow-wrap:break-word] dark:text-gray-400">
        {T.next}
      </p>

      <div className="relative col-span-full row-start-2 my-5 h-[300px]">
        <p className="absolute inset-x-0 top-[168px] text-sm leading-6 text-gray-600 dark:text-gray-400">
          {T.exits.title}
        </p>
        {(
          [
            { x: UP, words: T.exits.passed, version: versions.up, taken: versions.took === "up" },
            {
              x: STAY,
              words: T.exits.failed,
              version: versions.stay,
              taken: versions.took === "stay",
            },
          ] as const
        ).map(({ x, words, version, taken }) => (
          <p key={x} style={{ left: x }} className="absolute top-[68px] w-60 -translate-x-1/2">
            <span
              className={`block text-3xl leading-10 font-semibold tracking-tight tabular-nums transition-colors duration-300 ${
                !done || !versions.took
                  ? ""
                  : taken
                    ? "text-brand-600 dark:text-brand-300"
                    : "text-gray-500 dark:text-gray-400"
              }`}
            >
              {version}
            </span>
            <span className="block text-sm leading-6 text-gray-600 dark:text-gray-400">
              {words}
            </span>
          </p>
        ))}
      </div>
    </div>
  );
}
