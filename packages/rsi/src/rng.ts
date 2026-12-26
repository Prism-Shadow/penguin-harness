/**
 * mulberry32: the seeded PRNG both SDKs implement bit-for-bit, so a seed names the same
 * trajectory in TypeScript and Python. 32-bit ops only; Math.imul and >>> keep the
 * intermediate products exact where Python masks with 0xFFFFFFFF.
 */
export function mulberry32(seed: number): () => number {
  if (typeof seed !== "number" || !Number.isFinite(seed)) {
    throw new Error("seed must be a finite number");
  }
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One uniform integer in [0, n) from a mulberry32 stream. */
export function randInt(rng: () => number, n: number): number {
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1) {
    throw new Error("n must be a positive integer");
  }
  return Math.floor(rng() * n);
}
