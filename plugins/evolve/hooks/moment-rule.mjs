// How a result that cannot be run is measured: by moments of its use. Others write them from the
// user's words and the Workspace before anybody has seen a result, each with the one thing that is
// right then. Readers who hold nothing but the result are put into them, and markers who do not
// know which version a sentence comes from say whether it is right. Everything a person has to
// decide about that way of measuring stands here: how many, when it is a gain, and what happens
// when the first result is good already.

/** Moments the first result is tried on; whoever works it over sees them afterwards. */
export const OPEN = { authors: [1, 2, 3], asked: 20 };
/** Moments that decide whether the new version is a gain. Nobody who works on it ever sees one. */
export const SEALED = { authors: [4, 5, 6, 7], asked: 20 };
/** With fewer than this many of the sealed ones nothing is claimed. */
export const LEAST_SEALED = 60;
/** Strangers who hold one version each; a version gets a moment right when most of them do. */
export const READERS = 3;
/** Each marks every sentence alone and in an order of his own; most of them decide. */
export const MARKERS = 5;
/** What a marker calls wrong is wrong only when most of these say so, too: markers are too strict. */
export const SECONDS = 3;
/** How many look for what is false in a result, or what the user ruled out. */
export const CHECKERS = 2;

/**
 * A lead of 5 of 80, with twice as many won as lost. Of 520 comparisons between a text and the same
 * text in other words, 2.1 in 100 would pass for a gain by it (5.8 with a lead of 4).
 */
export const AHEAD = 5;
const TIMES = 2;
export const isGain = ({ won, lost, of }) =>
  of >= LEAST_SEALED && won - lost >= AHEAD && won >= TIMES * lost;

/** Of 100 moments, how many a first result has to get right to count as good already. */
const GOOD = 90;
/**
 * What happens once the first result is measured, `{ right, of }`: "improve" has a second version
 * made; "correct" makes none and only puts right what is shown to be false. This is the one place
 * that decides it.
 */
export const afterFirst = ({ right, of }) => (right * 100 >= GOOD * of ? "correct" : "improve");

const most = (votes) => votes.filter(Boolean).length * 2 > votes.length;

/**
 * Which moments each version gets right: `{ [version]: { [id]: true or false } }`.
 * `sheets` has one entry for each marker, `(version, reader, id)` to whether he calls that sentence
 * wrong; `upheld` says of the same sentence whether the second look agreed.
 */
export function settleMarks({ versions, ids, sheets, upheld }) {
  const wrong = (sheet, ...of) => sheet(...of) && upheld(...of);
  const rightBy = (sheet, version, id) =>
    most(Array.from({ length: READERS }, (_, r) => !wrong(sheet, version, r + 1, id)));
  return Object.fromEntries(
    versions.map((version) => [
      version,
      Object.fromEntries(
        ids.map((id) => [id, most(sheets.map((sheet) => rightBy(sheet, version, id)))]),
      ),
    ]),
  );
}
