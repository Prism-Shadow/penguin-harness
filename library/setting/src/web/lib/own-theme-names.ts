/** What a theme of the reader's own is called and known by, and how one is put on. */
import type { OwnTheme } from "@prismshadow/penguin-web/internal";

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

/**
 * Keeps `themes` and puts `next` of them on. False when the browser has no room for it: then
 * everything is as it was, so no theme is chosen that does not show.
 */
export function wearOwnTheme(
  set: {
    ownThemes: (themes: readonly OwnTheme[]) => void;
    ownTheme: (id: string | null) => void;
    themeId: (id: string) => void;
  },
  before: { ownThemes: readonly OwnTheme[]; ownTheme: string | null },
  themes: readonly OwnTheme[],
  next: OwnTheme,
): boolean {
  try {
    set.ownThemes(themes);
    set.ownTheme(next.id);
    set.themeId(next.base);
    return true;
  } catch {
    // What was there before took no more room than this.
    set.ownTheme(before.ownTheme);
    set.ownThemes(before.ownThemes);
    return false;
  }
}
