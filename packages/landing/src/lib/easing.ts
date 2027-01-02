/** The arithmetic of movement: from one value to another, within bounds, and gently. */
export const mix = (from: number, to: number, t: number) => from + (to - from) * t;
export const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export const smooth = (t: number) => clamp(t) ** 2 * (3 - 2 * clamp(t));
