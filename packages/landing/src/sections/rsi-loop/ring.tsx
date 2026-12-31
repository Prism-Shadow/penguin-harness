/**
 * The loop: a ring of five stops round the agent's version. It begins as the narrow orbit of the
 * logo and opens as it comes into place, with the penguin on it. The names stand still from the
 * start; only the ring, its dots and the penguin move, by transforms the scroll sets directly.
 */
import { useImperativeHandle, useLayoutEffect, useRef } from "react";
import type { Ref } from "react";
import { S } from "../../lib/strings";
import { flightPose, onRing, openAt, ringTransform, STOPS, turnAt } from "../../lib/loop-story";
import { FlyingPenguin, useFlightAnchor } from "../../lib/flight";

const STEPS = ["try", "score", "improve", "retest", "better"] as const;

export interface RingHandle {
  /** The stage's scroll (lib/loop-story.ts, `staged`). */
  pose(scroll: number): void;
}

/** Where the flight from the hero ends: the penguin's place on the ring before it opens. */
const PERCH = onRing(0, 0);

/** One fifth of the ring, from a stop to the next, in units of the radius. */
function arc(stop: number): string {
  const [from, to] = [onRing(stop / STOPS, 1), onRing((stop + 1) / STOPS, 1)];
  return `M${from.x} ${from.y}A1 1 0 0 1 ${to.x} ${to.y}`;
}

export function Ring({
  handle,
  staged,
  stop,
  version,
}: {
  handle: Ref<RingHandle>;
  staged: boolean;
  stop: number;
  version: number;
}) {
  const T = S.rsiLoop;
  const box = useRef<HTMLDivElement>(null);
  const circle = useRef<SVGGElement>(null);
  const dots = useRef<Array<HTMLSpanElement | null>>([]);
  const penguin = useRef<HTMLSpanElement>(null);

  const perch = useFlightAnchor<HTMLSpanElement>("loop", { from: "hero", bow: 120, land: 0.75 });

  const pose = (scroll: number) => {
    const radius = (box.current?.clientWidth ?? 0) / 2;
    const open = openAt(scroll);
    const at = (turn: number) => {
      const { x, y } = onRing(turn, open);
      return `translate(${x * radius}px, ${y * radius}px)`;
    };
    if (circle.current) circle.current.style.transform = ringTransform(open);
    dots.current.forEach((dot, i) => {
      if (dot) dot.style.transform = at(i / STOPS);
    });
    if (penguin.current) {
      const turn = turnAt(scroll);
      const { face, bank } = flightPose(turn);
      penguin.current.style.transform = `${at(turn)} rotate(${bank}deg) scaleX(${face})`;
    }
  };
  useImperativeHandle(handle, () => ({ pose }));
  // Until the scroll says otherwise, and for good where nothing is staged: open, the lap flown.
  useLayoutEffect(() => {
    const still = () => pose(staged ? -1 : 1);
    still();
    if (staged) return;
    window.addEventListener("resize", still);
    return () => window.removeEventListener("resize", still);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `pose` reads refs only.
  }, [staged]);

  return (
    <div className="loop-ring">
      <div ref={box} className="loop-circle" aria-hidden="true">
        <svg viewBox="-1 -1 2 2" className="loop-svg">
          <g ref={circle}>
            <circle className="loop-line" r="1" />
            {STEPS.map((id, i) => (
              <path key={id} className="loop-line loop-done" data-on={i <= stop - 1} d={arc(i)} />
            ))}
            <path className="loop-line loop-done" data-on={version === 2} d={arc(STOPS - 1)} />
          </g>
        </svg>
        {STEPS.map((id, i) => (
          <span
            key={id}
            ref={(dot) => {
              dots.current[i] = dot;
            }}
            className="loop-dot"
            data-on={i <= stop}
          />
        ))}
        <span className="loop-version" data-new={version === 2}>
          <span className="text-sm text-gray-600 dark:text-gray-400">{T.agent}</span>
          <span className="loop-versions">
            <span>v1</span>
            <span>v2</span>
          </span>
        </span>
        <span
          ref={perch}
          className="loop-penguin"
          style={{ left: `${50 + PERCH.x * 50}%`, top: `${50 + PERCH.y * 50}%` }}
        />
        <span ref={penguin} className="loop-penguin">
          <FlyingPenguin />
        </span>
      </div>
      <ol className="loop-steps">
        {STEPS.map((id, i) => (
          <li key={id} className="loop-step" data-stop={i} data-here={i === stop}>
            <strong className="font-semibold">{T.steps[id].name}</strong>
            <span>{T.steps[id].note}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
