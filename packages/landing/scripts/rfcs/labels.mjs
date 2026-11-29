/**
 * The labels that tie a pull request to the RFCs it concerns. They replace the hand-kept
 * `PRFC PR` / `Implementation PR` header bullets: an RFC page lists every pull request carrying
 * its label, and dates the document by them (scripts/rfcs/pr-status.mjs).
 *
 * - `request-for-comments` — the pull request edits an RFC document under `rfcs/`.
 * - `PRFC-NNNN` — the pull request concerns PRFC-NNNN: it edits that document, or its title
 *   names the RFC (an implementation pull request). A maintainer may add the label by hand too;
 *   nothing removes one.
 */

export const RFC_LABEL = "request-for-comments";
export const RFC_LABEL_COLOR = "1d76db";
export const RFC_NUMBER_LABEL_COLOR = "c5def5";

const DOC_PATH = /^rfcs\/(PRFC-\d{4})-[a-z0-9-]+(?:\.zh)?\.md$/;
const NUMBER_LABEL = /^PRFC-\d{4}$/;

/** Whether `name` is a per-RFC label (`PRFC-0003`). */
export function isRfcNumberLabel(name) {
  return NUMBER_LABEL.test(name);
}

/** The RFC numbers (`PRFC-0003`) of the documents under `rfcs/` among `paths`. */
export function rfcNumbersInPaths(paths) {
  const numbers = new Set();
  for (const path of paths) {
    const m = DOC_PATH.exec(path);
    if (m) numbers.add(m[1]);
  }
  return [...numbers].sort();
}

/**
 * The labels a pull request should carry, given its title and the paths it changes.
 * `knownNumbers` are the RFC numbers that exist (documents under `rfcs/` on the base branch, or
 * an open RFC pull request): a title naming any other number is not taken as a reference, so a
 * pull request quoting a number from the retired design repository's own numbering is left alone.
 */
export function rfcLabelsFor({ title = "", paths = [], knownNumbers = [] }) {
  const labels = new Set();
  const edited = rfcNumbersInPaths(paths);
  if (edited.length > 0) labels.add(RFC_LABEL);
  for (const number of edited) labels.add(number);
  const known = new Set([...knownNumbers, ...edited]);
  for (const m of title.matchAll(/\bPRFC-(\d{4})\b/g)) {
    const number = `PRFC-${m[1]}`;
    if (known.has(number)) labels.add(number);
  }
  return [...labels].sort();
}
