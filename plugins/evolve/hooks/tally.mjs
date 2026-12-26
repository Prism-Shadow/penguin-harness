// When a program is better than another: counted on sealed trials, which neither chose it nor
// shaped it, and by a rule that was fixed on saved programs before any run used it. Two programs
// made apart differ both ways on some trials, so that one is lost says nothing by itself.
// Measured on 26 programs for one task and 134 trials: on 60 sealed ones the rule takes 5 of 100
// pairs that are not better for a gain, and finds 67 of 100 that are 10 points better or more.

/** The fewest sealed trials a gain is confirmed on. */
export const LEAST_SEALED = 50;
const AHEAD = 3;
const TIMES = 2;

/** Of the trials `ids`, how many `is` passes and `was` does not, and the other way round. */
export function tally(ids, was, is) {
  const count = (a, b) => ids.filter((id) => a[id] === true && b[id] !== true).length;
  return { won: count(is, was), lost: count(was, is), of: ids.length };
}

/** The same trials by the kind of input they are: how many were right before, and how many now. */
export function byKind(trials, was, is) {
  const kinds = {};
  for (const { id, hard = "plain" } of trials) {
    const row = (kinds[hard] ??= { of: 0, before: 0, after: 0 });
    row.of += 1;
    if (was[id] === true) row.before += 1;
    if (is[id] === true) row.after += 1;
  }
  return kinds;
}

/** Whether that is a gain, and not the difference there is between any two. */
export const proven = ({ won, lost, of }) =>
  of >= LEAST_SEALED && won - lost >= AHEAD && won >= TIMES * lost;
