/**
 * The ways of the lines from the features to the entries of a tree, from the places measured on
 * the page. A line leaves its feature level, bends in the channel between them and arrives level.
 */
export interface Port {
  x: number;
  y: number;
}

/** How far apart the lines of one feature leave it, and beside how many others at most. */
const STEP = 3;
const ABREAST = 5;

/**
 * Lines that leave one feature, in the order of where they go and spread a little, so that each
 * can be told from the next, up to `edge`, where the tree begins. Where there are many, neighbours
 * start as one.
 */
export function leave<T extends Pick<Port, "y">>(
  from: Port,
  edge: number,
  targets: readonly T[],
): { path: string; target: T }[] {
  const count = targets.length;
  const abreast = Math.min(count, ABREAST);
  const middle = Math.round((from.x + edge) / 2);
  return [...targets]
    .sort((a, b) => a.y - b.y)
    .map((target, index) => {
      const lane = Math.floor((index * abreast) / count);
      const y = from.y + (lane - (abreast - 1) / 2) * STEP;
      const path = `M${from.x} ${y}C${middle} ${y} ${middle} ${target.y} ${edge} ${target.y}`;
      return { path, target };
    });
}
