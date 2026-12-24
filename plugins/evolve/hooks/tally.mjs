// When a program is better than another: counted on sealed trials, which neither chose it nor
// shaped it, and by a rule that was fixed on saved programs before any run used it. Two programs
// made apart differ both ways on some trials, so that one is lost says nothing by itself.
// Measured on 26 programs for one task and 134 trials: on 60 sealed ones the rule takes 5 of 100
// pairs that are not better for a gain, and finds 67 of 100 that are 10 points better or more.

/** How many sealed trials a gain is confirmed on, and the fewest that will do. */
export const SEALED = { asked: 60, least: 50 };
const AHEAD = 3;
const TIMES = 2;

/** Of the trials `ids`, how many `is` passes and `was` does not, and the other way round. */
export function tally(ids, was, is) {
  const count = (a, b) => ids.filter((id) => a[id] === true && b[id] !== true).length;
  return { won: count(is, was), lost: count(was, is), of: ids.length };
}

/** Whether that is a gain, and not the difference there is between any two. */
export const proven = ({ won, lost, of }) =>
  of >= SEALED.least && won - lost >= AHEAD && won >= TIMES * lost;
