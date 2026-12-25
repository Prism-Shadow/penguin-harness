/**
 * How wide the table has to be for all that stands after a model's name to have room on its line.
 * Below that the smaller things (a discount, a key of its own) are counted, "+2", so the row takes
 * no second line for them, and doesn't grow as the sidebar opens beside the table.
 *
 * It is worked out from the words, not measured: a class then hides them at a width, a fold has them
 * right in its first frame, and a list of a hundred models reads nothing from the page.
 */

/** Widths of a letter in em, a little over the interface font's own. */
export function wordsWidth(text: string): number {
  let em = 0;
  for (const letter of text)
    em += /[\u2e80-\uffef]/.test(letter)
      ? 1
      : /[A-Z0-9%@&]/.test(letter)
        ? 0.62
        : /[\s.,:;'|()[\]ijlt/-]/.test(letter)
          ? 0.32
          : 0.52;
  return em;
}

/** The table's container steps: from there on the words show, below it their number does. */
const STEPS = [
  [24, "@max-sm/models:hidden", "@sm/models:hidden"],
  [28, "@max-md/models:hidden", "@md/models:hidden"],
  [32, "@max-lg/models:hidden", "@lg/models:hidden"],
  [36, "@max-xl/models:hidden", "@xl/models:hidden"],
  [42, "@max-2xl/models:hidden", "@2xl/models:hidden"],
  [48, "@max-3xl/models:hidden", "@3xl/models:hidden"],
  [56, "@max-4xl/models:hidden", "@4xl/models:hidden"],
  [64, "@max-5xl/models:hidden", "@5xl/models:hidden"],
] as const;

export interface TagRoom {
  /** On the words. */
  words: string;
  /** On their number. */
  count: string;
}

/**
 * @param columns what the row's other columns take in a table of so many rem, both in rem.
 * @param mark whether a logo stands before the name.
 */
export function tagRoom(
  name: string,
  tags: readonly string[],
  { columns, mark }: { columns: (rem: number) => number; mark: boolean },
): TagRoom {
  // Text of 0.875rem and tags of 0.75rem with their padding and edge; half a rem between them.
  const own =
    wordsWidth(name) * 0.875 +
    tags.reduce((sum, tag) => sum + 0.5 + wordsWidth(tag) * 0.75 + 1.125, 0);
  // The cell's own edges.
  const cell = own + 1.5 + (mark ? 1.5 : 0);
  // A wider table can have less room for it, by the column that comes back there.
  const short = STEPS.findLastIndex(([rem]) => rem < cell + columns(rem));
  const step = STEPS[Math.min(short + 1, STEPS.length - 1)]!;
  return { words: step[1], count: step[2] };
}
