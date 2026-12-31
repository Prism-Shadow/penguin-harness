/** The next card's place in that direction from here, however far a hand has pushed the row. */
export function nextStop(stops: readonly number[], at: number, direction: -1 | 1): number {
  const beyond = stops.filter((stop) => (direction > 0 ? stop > at + 2 : stop < at - 2));
  if (beyond.length === 0) return at;
  return direction > 0 ? Math.min(...beyond) : Math.max(...beyond);
}
