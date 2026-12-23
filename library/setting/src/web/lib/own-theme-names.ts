/** What a new theme of the reader's own is called and known by. */

/** Eight letters and digits; the server takes another one for each theme. */
export const newThemeId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => (n % 36).toString(36)).join("");

/** The most characters a name has. */
const LONGEST = 40;

/** The first of `copy(1)`, `copy(2)`, … that no theme is called; a long name gives way before it. */
export function copyNameFor(
  name: string,
  taken: readonly string[],
  copy: (name: string, n: number) => string,
): string {
  for (let n = 1; ; n++) {
    const over = copy(name, n).length - LONGEST;
    const next = copy(over > 0 ? name.slice(0, name.length - over).trimEnd() : name, n);
    if (!taken.includes(next)) return next;
  }
}
