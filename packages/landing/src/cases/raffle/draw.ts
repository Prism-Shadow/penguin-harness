/** The draw itself: who can still win, and who does. */

/** Who won each prize, in the order of the prizes. */
export type Won = string[][];

/** Any of `n`, each as likely as the other, from the browser's own source of chance. */
function any(n: number): number {
  const limit = Math.floor(2 ** 32 / n) * n;
  const cell = new Uint32Array(1);
  do crypto.getRandomValues(cell);
  while (cell[0]! >= limit);
  return cell[0]! % n;
}

/** `count` different winners among those who have not won yet. */
export function pick(people: string[], won: Won, count: number): string[] {
  const taken = new Set(won.flat());
  const pool = people.filter((name) => !taken.has(name));
  return Array.from(
    { length: Math.min(count, pool.length) },
    () => pool.splice(any(pool.length), 1)[0]!,
  );
}

/** One name a line; empty lines and doubles go. */
export const namesIn = (text: string): string[] => [
  ...new Set(
    text
      .split(/[\n,，;；]/)
      .map((name) => name.trim())
      .filter(Boolean),
  ),
];
