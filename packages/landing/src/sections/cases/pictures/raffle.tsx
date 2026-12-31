/** A prize wheel that spins to the grand prize, and the video that congratulates its winner. */
import type { CSSProperties } from "react";
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import { useCasesCopy } from "../strings";
import {
  after,
  ProductWindow,
  Reveal,
  WindowBar,
} from "../../../components/product-window/product-window";
import "./raffle.css";

const GIFT =
  "M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7C9 7 7 6 7.5 4.500S11 4 12 7c1-3 4-4 4.5-2.500S15 7 12 7";
const MUG =
  "M5 8h11v9a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3zM16 10h2a2 2 0 0 1 0 6h-2M8 2.500v2.500M12 2.500v2.5";
const TROPHY =
  "M8 4h8v6a4 4 0 0 1-8 0zM8 5H4.500v1.500A3.5 3.5 0 0 0 8 10M16 5h3.500v1.500A3.5 3.5 0 0 1 16 10M12 14v4M8.5 20h7";
const DAY_OFF = "M5 6h14v14H5zM5 10h14M9 3v4M15 3v4M9.5 15l2 2 3.5-3.5";

/** The wheel's slices, clockwise from the top. The grand prize is there once. */
const SLICES = [TROPHY, GIFT, MUG, DAY_OFF, GIFT, DAY_OFF, MUG, GIFT];
const SLICE_DEG = 360 / SLICES.length;
/** Five slices short of whole turns, so the wheel starts away from the grand prize. */
const START_DEG = SLICE_DEG * 5;
const R = 100;

/** A slice of the wheel around the top, as a path from the hub. */
const SLICE_PATH = (() => {
  const half = ((SLICE_DEG / 2) * Math.PI) / 180;
  const x = (R * Math.sin(half)).toFixed(2);
  const y = (-R * Math.cos(half)).toFixed(2);
  return `M0 0L-${x} ${y}A${R} ${R} 0 0 1 ${x} ${y}Z`;
})();

/** Where each piece of confetti comes to rest, in percent of the video, and its turn. */
const CONFETTI = [
  [8, 22, 20],
  [18, 54, -35],
  [22, 12, 60],
  [27, 38, 10],
  [6, 86, 40],
  [94, 84, -20],
  [73, 34, 45],
  [79, 14, -50],
  [83, 50, 15],
  [92, 26, 70],
  [40, 8, -15],
  [60, 9, 30],
] as const;

export function RafflePicture({ step }: { step: number }) {
  const T = useCasesCopy().raffle.art;
  return (
    <div className="raffle">
      <Reveal on={step >= 1} className="raffle-app">
        <ProductWindow>
          <WindowBar>{T.app}</WindowBar>
          <div className="raffle-body">
            <svg className="raffle-wheel" viewBox="-112 -118 224 230">
              <circle r={R + 7} className="raffle-rim" />
              <g
                className="raffle-disc"
                style={{ transform: `rotate(${step >= 2 ? 1440 : START_DEG}deg)` }}
              >
                {SLICES.map((icon, i) => (
                  <g key={i} transform={`rotate(${i * SLICE_DEG})`}>
                    <g
                      className="raffle-slice"
                      data-on={step >= 1}
                      data-grand={icon === TROPHY}
                      style={after(300 + i * 70)}
                    >
                      <path d={SLICE_PATH} />
                      <path
                        className="raffle-icon"
                        transform="translate(-15 -86) scale(1.25)"
                        d={icon}
                      />
                    </g>
                  </g>
                ))}
              </g>
              <circle r="17" className="raffle-hub" />
              <path d="M-11 -116h22l-11 24z" className="raffle-needle" />
            </svg>
            <Reveal on={step >= 3} className="raffle-won">
              <SiteGlyph name="trophy" />
              {T.won}
            </Reveal>
          </div>
        </ProductWindow>
      </Reveal>
      <Reveal on={step >= 4} className="raffle-video">
        <ProductWindow>
          <WindowBar>{T.video}</WindowBar>
          <div className="raffle-screen">
            {CONFETTI.map(([x, y, turn], i) => (
              <i
                key={i}
                data-on={step >= 5}
                style={
                  {
                    "--x": `${x}%`,
                    "--y": `${y}%`,
                    "--turn": `${turn}deg`,
                    ...after(i * 30),
                  } as CSSProperties
                }
              />
            ))}
            <svg viewBox="0 0 24 24" className="raffle-cup" data-on={step >= 5}>
              <path d={TROPHY} />
            </svg>
            <Reveal on={step >= 5} delay={250} className="raffle-cheer">
              {T.cheer}
            </Reveal>
          </div>
          <div className="raffle-controls">
            <SiteGlyph name="play" />
            <span>
              <b data-on={step >= 5} />
            </span>
          </div>
        </ProductWindow>
      </Reveal>
    </div>
  );
}
