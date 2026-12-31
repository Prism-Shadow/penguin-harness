/**
 * The orbit the penguin flies round the cards: the logo's, laid on the ice. Its far half is drawn
 * behind the cards and its near half in front of them, and the penguin changes sides with it. The
 * scroll sets everything here directly, by transforms and opacity.
 */
import { useImperativeHandle, useLayoutEffect, useRef } from "react";
import type { ReactNode, Ref } from "react";
import {
  band,
  legsAt,
  openAt,
  PERCH,
  poseAt,
  STOP_ANGLES,
  STOPS,
  turnAt,
} from "../../lib/loop-story";
import { FlyingPenguin, useFlightAnchor } from "../../lib/flight";

export interface OrbitHandle {
  /** The stage's scroll (lib/loop-story.ts, `staged`). */
  pose(scroll: number): void;
}

/** The way from each stop to the next, cut where it goes behind the cards or comes out again. */
const PARTS = Array.from({ length: STOPS }, (_, leg) => {
  const [from, to] = [STOP_ANGLES[leg]!, STOP_ANGLES[leg + 1]!];
  const cuts = [from, ...[180, 360].filter((cut) => cut > from && cut < to), to];
  return cuts.slice(1).map((end, i) => {
    const front = Math.sin((((cuts[i]! + end) / 2) * Math.PI) / 180) > 0;
    return { leg, front, d: band(cuts[i]!, end) };
  });
}).flat();

const HALVES = { back: [band(180, 360)], front: [band(0, 180)] };

const place = ({ x, y }: { x: number; y: number }) => ({
  left: `${50 + x * 50}%`,
  top: `${50 + y * 50}%`,
});

export function Orbit({
  handle,
  staged,
  children,
}: {
  handle: Ref<OrbitHandle>;
  staged: boolean;
  /** The cards it goes round. */
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const halves = useRef<Array<SVGGElement | null>>([]);
  const parts = useRef<Array<SVGPathElement | null>>([]);
  const penguin = useRef<HTMLSpanElement>(null);
  const perch = useFlightAnchor<HTMLSpanElement>("loop", { from: "hero", bow: 40, land: 0.9 });

  const pose = (scroll: number) => {
    const open = 0.3 + 0.7 * openAt(scroll);
    const turn = turnAt(scroll);
    const legs = legsAt(turn);
    // It opens from under the penguin, which waits at the first stop.
    halves.current.forEach((half) => {
      if (half) {
        half.style.transform = `translate(${PERCH.x}px, ${PERCH.y}px) scale(${open}) translate(${-PERCH.x}px, ${-PERCH.y}px)`;
      }
    });
    parts.current.forEach((part, i) => {
      if (part) part.style.opacity = String(legs[PARTS[i]!.leg]!);
    });
    if (penguin.current) {
      const radius = (box.current?.clientWidth ?? 0) / 2;
      const { x, y, face, bank, scale, front } = poseAt(turn);
      const [dx, dy] = [(x - PERCH.x) * radius, (y - PERCH.y) * radius];
      penguin.current.style.transform = `translate(${dx}px, ${dy}px) rotate(${bank}deg) scale(${scale * face}, ${scale})`;
      penguin.current.style.zIndex = front ? "5" : "1";
    }
  };
  useImperativeHandle(handle, () => ({ pose }));
  // Until the scroll says otherwise, and for good where nothing is staged: open, the lap flown.
  useLayoutEffect(() => {
    pose(staged ? -1 : 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `pose` reads refs only.
  }, [staged]);

  const half = (side: "back" | "front") => (
    <svg viewBox="-1 -1 2 2" className="orbit-half" data-side={side} aria-hidden="true">
      <g ref={(g) => void (halves.current[side === "back" ? 0 : 1] = g)}>
        {HALVES[side].map((d) => (
          <path key={d} className="orbit-way" d={d} />
        ))}
        {PARTS.map(
          (part, i) =>
            part.front === (side === "front") && (
              <path
                key={i}
                ref={(path) => void (parts.current[i] = path)}
                className="orbit-flown"
                d={part.d}
              />
            ),
        )}
      </g>
    </svg>
  );
  return (
    <>
      <div ref={box} className="orbit" data-side="back">
        {half("back")}
      </div>
      {children}
      <div className="orbit" data-side="front">
        {half("front")}
      </div>
      <div className="orbit orbit-birds" aria-hidden="true">
        <span ref={perch} className="orbit-penguin" style={place(PERCH)} />
        <span ref={penguin} className="orbit-penguin" style={place(PERCH)}>
          <FlyingPenguin />
        </span>
      </div>
    </>
  );
}
