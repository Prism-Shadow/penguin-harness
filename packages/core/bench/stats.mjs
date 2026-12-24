/** The statistics of the comparison: medians, their spread, and whether two trees differ at all. */

export function quantile(values, q) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.ceil(at)] - sorted[low]) * (at - low);
}

export const median = (values) => quantile(values, 0.5);

/**
 * How many of the sorted pairwise averages to leave out at each end for a 99 % interval: the
 * largest k with P(W < k) <= 0.005, W being Wilcoxon's signed-rank statistic of `n` differences,
 * whose distribution is counted out exactly. Zero when `n` differences cannot carry one (n < 8).
 */
function leftOut(n) {
  let ways = [1];
  for (let rank = 1; rank <= n; rank++) {
    const next = Array.from({ length: ways.length + rank }, () => 0);
    ways.forEach((count, sum) => {
      next[sum] += count;
      next[sum + rank] += count;
    });
    ways = next;
  }
  let k = 0;
  for (let below = ways[0]; below / 2 ** n <= 0.005; below += ways[k]) k += 1;
  return k;
}

/**
 * Compares a tree with the baseline round by round: both ran within the same minute, so the box's
 * load falls out of the difference. The change is the median of the pairwise averages of the
 * rounds' differences (Hodges and Lehmann), relative to the baseline's median, with its 99 %
 * interval. `differs` when that interval leaves zero out and the change is at least `floor`, below
 * which this benchmark claims nothing. One in a hundred still differs by chance, and a run has some
 * fifty metrics: a surprise is worth a second run.
 */
export function compare(baseline, other, floor) {
  const deltas = baseline.map((value, i) => other[i] - value);
  const n = deltas.length;
  const averages = deltas
    .flatMap((a, i) => deltas.slice(i).map((b) => (a + b) / 2))
    .sort((a, b) => a - b);
  const k = leftOut(n);
  const low = averages[Math.max(0, k - 1)];
  const high = averages[averages.length - Math.max(1, k)];
  const change = median(averages);
  const base = median(baseline);
  const relative = base === 0 ? null : change / base;
  const beyondFloor = relative === null ? change !== 0 : Math.abs(relative) >= floor;
  return {
    change,
    relative,
    low: base === 0 ? low : low / base,
    high: base === 0 ? high : high / base,
    differs: k > 0 && low * high > 0 && beyondFloor,
  };
}
