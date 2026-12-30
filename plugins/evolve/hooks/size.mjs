// How long a result may get for a user who asked for something short. Lines can be squeezed: blank
// ones taken out, two statements put into one. So its characters are counted, white space left out,
// comments included. A number of lines he named himself is read as that many ordinary lines.

/** How many times as long as what it is held against, where he named no number. */
const TIMES = { of: 5, by: 4 };
/** From here on he is told by how much a better result grew. */
const FELT = { of: 11, by: 10 };

/** What a wish without a number is counted in, and one for so many lines beside them. */
export const SIZE = "characters";

/** Whether `now` is more than `times` of `before`; in whole numbers, so that the limit itself is none. */
const exceeds = (now, before, { of, by }) => now * by > before * of;
export const grew = (now, before) => exceeds(now, before, FELT);
/** The same for two averages, each `{ sum, n }`. */
export const tooMuch = (now, before) => exceeds(now.sum * before.n, before.sum * now.n, TIMES);
export const mostOf = (before) => Math.floor((before * TIMES.of) / TIMES.by);

/** The characters that so many lines have when they are written like those of `{ characters, lines }`. */
export const inOrdinary = (most, { characters, lines }) => Math.floor((most * characters) / lines);

/** By how many percent something is longer. */
export const percent = (now, before) => Math.round((now / before - 1) * 100);
