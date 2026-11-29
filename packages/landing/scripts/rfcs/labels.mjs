/**
 * The single existing label that marks a pull request editing an RFC document under `rfcs/`.
 * Per-RFC labels (`PRFC-NNNN`) are intentionally not created: each `request-for-comments` PR's
 * changed files already identify which RFC document(s) it touches (scripts/rfcs/pr-status.mjs).
 */

export const RFC_LABEL = "request-for-comments";

const DOC_PATH = /^rfcs\/(PRFC-\d{4})-[a-z0-9-]+(?:\.zh)?\.md$/;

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
 * The label(s) a pull request should carry, given the paths it changes: the existing
 * `request-for-comments` label whenever it touches an RFC document under `rfcs/`.
 */
export function rfcLabelsFor({ paths = [] } = {}) {
  return rfcNumbersInPaths(paths).length > 0 ? [RFC_LABEL] : [];
}
