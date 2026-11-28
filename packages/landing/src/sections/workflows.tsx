/**
 * Apps wired into one automated workflow, the film's branching graph: Competitor Watch fans out to
 * three apps that work in parallel, they join at Weekly Report, which fans out to three more, and
 * those join at Project Board. The graph is laid out at the width it is shown at, left to right
 * on a wide screen and top to bottom on a phone, so its icons and labels keep the page's sizes. In
 * view a dot of work travels every line, stage after stage; reduced motion leaves the graph.
 */
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { Section } from "../components/section";
import { type AppKey } from "../components/application-diagrams";
import { StoryApp } from "../components/story-scene";
import { useVisibleActivity } from "../lib/visible-activity";
import { usePrefersReducedMotion } from "../lib/reduced-motion";
import { useWidth } from "../lib/use-width";

/** The workflow's apps: each one's stage (left to right) and lane (top to bottom). */
const NODES: ReadonlyArray<{ app: AppKey; stage: number; lane: number }> = [
  { app: "competitor", stage: 0, lane: 1 },
  { app: "monitor", stage: 1, lane: 0 },
  { app: "data", stage: 1, lane: 1 },
  { app: "sales", stage: 1, lane: 2 },
  { app: "weekly", stage: 2, lane: 1 },
  { app: "mail", stage: 3, lane: 0 },
  { app: "slides", stage: 3, lane: 1 },
  { app: "support", stage: 3, lane: 2 },
  { app: "board", stage: 4, lane: 1 },
];
const EDGES: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [0, 2],
  [0, 3],
  [1, 4],
  [2, 4],
  [3, 4],
  [4, 5],
  [4, 6],
  [4, 7],
  [5, 8],
  [6, 8],
  [7, 8],
];
const STAGES = 5;
const LANES = 3;

/** An app's icon, in px, and the room its name takes under it. */
const ICON = 48;
const LABEL = 40;
/** A lane's height on a wide screen, and a stage's on a phone, in px. */
const LANE_H = 116;
const STAGE_H = 128;
/** Below this width the graph runs top to bottom. */
const UPRIGHT_BELOW = 640;
/** How long a dot takes along one line, and how far behind the stage before it it sets out. */
const TRAVEL_S = 1.8;
const STAGE_DELAY_S = 0.45;

const px = (n: number) => Math.round(n * 2) / 2;

export function Workflows() {
  const c = S.workflows;
  const { ref, active } = useVisibleActivity<HTMLDivElement>();
  const reduced = usePrefersReducedMotion();
  const running = active && !reduced;
  const { ref: box, width } = useWidth<HTMLDivElement>(1100);
  const upright = width < UPRIGHT_BELOW;
  const height = upright ? STAGES * STAGE_H : LANES * LANE_H;
  // Where an app's icon centre sits.
  const at = ({ stage, lane }: { stage: number; lane: number }) =>
    upright
      ? { x: px((width * (lane + 0.5)) / LANES), y: px(STAGE_H * stage + ICON / 2 + 8) }
      : { x: px((width * (stage + 0.5)) / STAGES), y: px(LANE_H * lane + ICON / 2 + 8) };
  // A line leaves an icon's far side (or, upright, the bottom of its name) and reaches the next
  // icon's near side, level at both ends.
  const path = ([from, to]: readonly [number, number]) => {
    const a = at(NODES[from]!);
    const b = at(NODES[to]!);
    if (upright) {
      const y0 = a.y + ICON / 2 + LABEL;
      const y1 = b.y - ICON / 2 - 6;
      const m = px((y0 + y1) / 2);
      return `M${a.x},${y0} C${a.x},${m} ${b.x},${m} ${b.x},${y1}`;
    }
    const x0 = a.x + ICON / 2 + 6;
    const x1 = b.x - ICON / 2 - 6;
    const m = px((x0 + x1) / 2);
    return `M${x0},${a.y} C${m},${a.y} ${m},${b.y} ${x1},${b.y}`;
  };
  return (
    <Section id="workflows" title={c.title} subtitle={c.subtitle}>
      <div
        ref={ref}
        className="story-stage story-flow"
        data-story-diagram=""
        data-active={running}
        role="group"
        aria-label={c.tag}
      >
        <p className="story-tag">
          <SiteGlyph name="network" width={16} height={16} aria-hidden="true" />
          {c.tag}
        </p>
        <div ref={box} className="flow-graph" style={{ height }}>
          <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden="true">
            {EDGES.map((edge) => (
              <path key={edge.join("-")} d={path(edge)} className="flow-line" />
            ))}
            {running &&
              EDGES.map((edge) => (
                <circle key={`dot-${edge.join("-")}`} r="4" className="flow-dot">
                  <animateMotion
                    dur={`${TRAVEL_S}s`}
                    begin={`${NODES[edge[0]]!.stage * STAGE_DELAY_S}s`}
                    repeatCount="indefinite"
                    path={path(edge)}
                    calcMode="linear"
                  />
                </circle>
              ))}
          </svg>
          <ol>
            {NODES.map((node) => {
              const { x, y } = at(node);
              return (
                <li
                  key={node.app}
                  style={{ left: x, top: y - ICON / 2 }}
                  data-stage={node.stage}
                >
                  <StoryApp app={node.app} size={ICON} />
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </Section>
  );
}
