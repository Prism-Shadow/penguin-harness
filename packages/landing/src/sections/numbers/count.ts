/**
 * Counting a figure up from 1. The steps are multiplied, not added: the count passes through every
 * length of number (7, 80, 900, 12,000) and settles softly, where equal steps would be in the
 * thousands by the second frame.
 */
export interface Figure {
  to: number;
  /** A round figure is a floor: "1000+", written without a separator. */
  atLeast?: boolean;
}

export const COUNT_MS = 2000;

/** The figure as it reads `progress` of the way through the count, from 0 to 1. */
export function readingAt({ to, atLeast }: Figure, progress: number): string {
  if (progress >= 1) return atLeast ? `${to}+` : to.toLocaleString("en-US");
  const eased = 1 - (1 - Math.max(0, progress)) ** 3;
  const value = Math.min(to, Math.round(to ** eased));
  return atLeast ? String(value) : value.toLocaleString("en-US");
}
