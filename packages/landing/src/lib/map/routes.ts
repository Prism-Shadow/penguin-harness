/**
 * The ways of the lines between the features and the trees, from the places measured on the page.
 * A line runs level out of a name, bends in the channel between two columns and arrives level.
 */
export interface Port {
  x: number;
  y: number;
}

/** A level start, one bend, a level end. */
export function bend(from: Port, to: Port): string {
  const middle = Math.round((from.x + to.x) / 2);
  return `C${middle} ${from.y} ${middle} ${to.y} ${to.x} ${to.y}`;
}

/** A feature on the page: where its name ends on both sides, and where its column does. */
export interface FeatureBox {
  y: number;
  name: [left: number, right: number];
  column: [left: number, right: number];
}

export type Side = "left" | "right";

/** How far apart the lines of one feature leave it, and beside how many others at most. */
const STEP = 2.5;
const ABREAST = 5;

/**
 * Lines that leave a feature on one side, in the order of where they go and spread a little, so
 * that each can be told from the next. Where there are many, neighbours start as one.
 */
export function leave<T extends Port>(
  feature: FeatureBox,
  side: Side,
  targets: readonly T[],
): { path: string; target: T }[] {
  const count = targets.length;
  const abreast = Math.min(count, ABREAST);
  const at = side === "left" ? 0 : 1;
  return [...targets]
    .sort((a, b) => a.y - b.y)
    .map((target, index) => {
      const lane = Math.floor((index * abreast) / count);
      const y = feature.y + (lane - (abreast - 1) / 2) * STEP;
      const out = { x: feature.column[at], y };
      return { path: `M${feature.name[at]} ${y}H${out.x}${bend(out, target)}`, target };
    });
}

/** Lanes of a cable: lines of several features side by side through a narrow gap. */
export const LANE = 4;
export const cableHeight = (lanes: number) => (lanes === 0 ? 18 : lanes * LANE + 24);
