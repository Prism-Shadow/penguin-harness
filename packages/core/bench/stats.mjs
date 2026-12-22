/** The statistics of the comparison: medians, their spread, and whether two trees differ at all. */

export function quantile(values, q) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.ceil(at)] - sorted[low]) * (at - low);
}

export const median = (values) => quantile(values, 0.5);

/** A small deterministic generator, so that the same samples always give the same verdict. */
function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Compares a tree with the baseline round by round: both ran within the same minute, so the box's
 * load falls out of the difference. Answers the median change, relative to the baseline's median,
 * with its 95 % bootstrap interval; `differs` when the interval leaves zero out and the change is
 * larger than `floor`, below which this benchmark claims nothing.
 */
export function compare(baseline, other, floor) {
  const rounds = Math.min(baseline.length, other.length);
  const base = median(baseline);
  const deltas = Array.from({ length: rounds }, (_, i) => other[i] - baseline[i]);
  const change = median(deltas);
  if (base === 0) return { change, relative: null, differs: change !== 0 };
  const random = mulberry32(rounds);
  const medians = Array.from({ length: 2000 }, () =>
    median(Array.from({ length: rounds }, () => deltas[Math.floor(random() * rounds)])),
  );
  const low = quantile(medians, 0.025) / base;
  const high = quantile(medians, 0.975) / base;
  const relative = change / base;
  return {
    change,
    relative,
    low,
    high,
    differs: rounds >= 5 && low * high > 0 && Math.abs(relative) >= floor,
  };
}
