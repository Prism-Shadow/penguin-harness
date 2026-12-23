/**
 * How the total runs over the scored results: the best one so far as a line that never falls, and
 * every result that did not carry it as a quiet point of its own. Pure, so it is tested without a
 * DOM.
 *
 * The line ends at the result that is in use. A result that scored above that one was not taken,
 * so it is never "the best so far": it stands above the line as a quiet point.
 */

/** The share the line stands at in each column; null before the first known score. */
export function bestSoFar(shares: readonly (number | null)[], inUse: number): (number | null)[] {
  const limit = shares[inUse] ?? shares[0] ?? null;
  let best: number | null = null;
  return shares.map((share, i) => {
    const counts = share !== null && (i === 0 || limit === null || share <= limit);
    if (counts && (best === null || share > best)) best = share;
    return best;
  });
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
