/**
 * How the total runs over the scored results: the best one so far as a line that never falls, and
 * every result that did not carry it as a quiet point of its own. Pure, so it is tested without a
 * DOM.
 *
 * The line ends at the result that is in use: what was tried after it led nowhere, so no line leads
 * there. A result that scored above that one was not taken, so it is never "the best so far": it
 * stands above the line as a quiet point.
 */

/**
 * The share the line stands at in each column; null where it has not begun or has ended. `aside`
 * names results that never carry it: refused ones that no later round was made from.
 */
export function bestSoFar(
  shares: readonly (number | null)[],
  inUse: number,
  aside: readonly boolean[] = [],
): (number | null)[] {
  const limit = shares[inUse] ?? shares[0] ?? null;
  let best: number | null = null;
  return shares.map((share, i) => {
    const counts = share !== null && !aside[i] && (i === 0 || limit === null || share <= limit);
    if (counts && (best === null || share > best)) best = share;
    return i > inUse ? null : best;
  });
}

/** The steps the axis of a count may go by; the largest that still leaves four or five of them. */
const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500];

/**
 * Where the axis of a count from 0 to `max` is marked: at round numbers and at `max` itself, which
 * takes the place of a round number that stands too close to it.
 */
export function countTicks(max: number): number[] {
  const step = STEPS.find((size) => max / size <= 5) ?? max;
  const round = Array.from({ length: Math.ceil(max / step) }, (_, i) => i * step);
  return [...round.filter((tick) => tick === 0 || max - tick >= step / 2), max];
}

export type LabelPlace = "above" | "under" | "beside";

/**
 * Where the value of a result between the first and the last stands, clear of the line: under a
 * point below it, over a point on or above it. A line that goes on rising from the point would run
 * through a value over it, which then stands to the side the line came from.
 */
export function placeOf(
  share: number,
  line: number | null,
  next: number | null | undefined,
): LabelPlace {
  if (line !== null && share < line) return "under";
  return line !== null && share === line && typeof next === "number" && next > line
    ? "beside"
    : "above";
}
