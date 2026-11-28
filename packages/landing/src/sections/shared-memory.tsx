/**
 * Memory and Traces shared between apps, the film's pool: six apps around one pool that holds
 * what each has learned (a memory) and what each has run (a Trace), and under it the two numbers
 * that sharing moves, the cost of a run falling and the self-evolution score rising. On a wide
 * screen a line joins every app to the pool; on a phone the apps sit in a grid above it. In view
 * the pool fills row by row, then the numbers move version by version and the finished picture
 * rests; reduced motion shows the finished picture.
 */
import type { CSSProperties, ReactNode } from "react";
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { Section } from "../components/section";
import { AppMark, appName, type AppKey } from "../components/application-diagrams";
import { StoryApp, useStoryScene } from "../components/story-scene";
import { useWidth } from "../lib/use-width";

const LEFT: readonly AppKey[] = ["competitor", "monitor", "data"];
const RIGHT: readonly AppKey[] = ["weekly", "mail", "support"];

/** The film's two numbers across seven versions. */
const COST = [0.42, 0.36, 0.31, 0.27, 0.23, 0.19, 0.16];
const SCORE = [46, 53, 59, 65, 70, 75, 79];

/** One step a row, then one step a version. */
const ROWS = 5;
const LAST_STEP = ROWS + COST.length - 1;
const TICK_MS = 600;
const REST_TICKS = 8;

/** Below this width the apps sit above the pool, without lines. */
const LINES_FROM = 768;
/** Where the apps stand on a wide screen: their column's centre from the edge, their rows' centres. */
const APP_X = 64;
const APP_ROWS = [52, 172, 292];
const POOL_MAX = 560;
const POOL_GAP = 120;

function Sparkline({
  points,
  upto,
  low,
  high,
}: {
  points: number[];
  upto: number;
  low: number;
  high: number;
}) {
  const W = 200;
  const H = 44;
  const xy = (v: number, i: number) =>
    `${((i / (points.length - 1)) * (W - 8) + 4).toFixed(1)},${(H - 4 - ((v - low) / (high - low)) * (H - 8)).toFixed(1)}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <polyline points={points.map(xy).join(" ")} className="memory-spark-track" />
      <polyline
        points={points
          .slice(0, upto + 1)
          .map(xy)
          .join(" ")}
        className="memory-spark-line"
      />
    </svg>
  );
}

function Metric({
  label,
  value,
  tone,
  children,
}: {
  label: string;
  value: string;
  tone: string;
  children: ReactNode;
}) {
  return (
    <div className={`memory-metric memory-metric-${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {children}
    </div>
  );
}

export function SharedMemory() {
  const c = S.sharedMemory;
  const { ref, running, step } = useStoryScene<HTMLDivElement>(LAST_STEP, TICK_MS, REST_TICKS);
  const { ref: box, width } = useWidth<HTMLDivElement>(1100);
  const wide = width >= LINES_FROM;
  const version = Math.max(0, step - ROWS);
  const poolLeft = Math.max(APP_X + POOL_GAP, Math.round((width - POOL_MAX) / 2));
  const rows: ReadonlyArray<{ memory: boolean; app: AppKey; text: string }> = [
    { memory: true, app: "competitor", text: c.rivals },
    { memory: false, app: "competitor", text: `${appName("competitor")} ${c.run(128)}` },
    { memory: true, app: "support", text: c.leadTime },
    { memory: false, app: "weekly", text: `${appName("weekly")} ${c.run(64)}` },
    { memory: true, app: "monitor", text: c.badPress },
  ];
  const line = (index: number, right: boolean) => {
    const y = APP_ROWS[index]!;
    return right
      ? `M${width - APP_X - 30},${y} L${width - poolLeft},${y}`
      : `M${APP_X + 30},${y} L${poolLeft},${y}`;
  };
  return (
    <Section id="shared-memory" title={c.title} subtitle={c.subtitle}>
      <div
        ref={ref}
        className="story-stage story-memory"
        data-story-diagram=""
        data-active={running}
        data-wide={wide || undefined}
        role="group"
        aria-label={c.pool}
      >
        <div
          ref={box}
          className="memory-field"
          style={{ "--pool-left": `${poolLeft}px` } as CSSProperties}
        >
          {wide && (
            <svg
              viewBox={`0 0 ${width} 340`}
              width={width}
              height={340}
              aria-hidden="true"
              className="memory-lines"
            >
              {[0, 1, 2].map((i) => (
                <g key={i}>
                  <path d={line(i, false)} />
                  <path d={line(i, true)} />
                </g>
              ))}
              {running &&
                step > 0 &&
                [0, 1, 2].flatMap((i) =>
                  [false, true].map((right) => (
                    <circle key={`${i}${right}`} r="4" className="memory-dot">
                      <animateMotion
                        dur="1.6s"
                        begin={`${(i * 2 + (right ? 1 : 0)) * 0.27}s`}
                        repeatCount="indefinite"
                        path={line(i, right)}
                        keyPoints={right ? "1;0" : "0;1"}
                        keyTimes="0;1"
                        calcMode="linear"
                      />
                    </circle>
                  )),
                )}
            </svg>
          )}
          <ul className="memory-apps">
            {[...LEFT, ...RIGHT].map((app, i) => (
              <li
                key={app}
                data-side={i < LEFT.length ? "left" : "right"}
                data-row={i % LEFT.length}
              >
                <StoryApp app={app} size={48} />
              </li>
            ))}
          </ul>
          <div className="memory-center">
            <div className="product-scene memory-pool">
              <p className="memory-pool-head">
                <SiteGlyph name="database" width={18} height={18} aria-hidden="true" />
                {c.pool}
              </p>
              <ol>
                {rows.map((row, i) => (
                  <li key={row.text} data-shown={step > i || undefined}>
                    <span className={`memory-tag ${row.memory ? "memory-tag-memory" : ""}`}>
                      {row.memory ? c.memoryTag : "Trace"}
                    </span>
                    <span className="memory-row-text">{row.text}</span>
                    <AppMark app={row.app} size={22} />
                  </li>
                ))}
              </ol>
            </div>
            <div className="memory-metrics">
              <Metric label={c.cost} value={`$${COST[version]!.toFixed(2)}`} tone="cost">
                <Sparkline points={COST} upto={version} low={0.1} high={0.45} />
              </Metric>
              <Metric label={c.score} value={SCORE[version]!.toFixed(1)} tone="score">
                <Sparkline points={SCORE} upto={version} low={40} high={85} />
              </Metric>
            </div>
          </div>
        </div>
      </div>
    </Section>
  );
}
