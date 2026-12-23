/**
 * Which release a running version is offered, and what the GitHub release list says of the two
 * lines there are: releases (`v0.3.0`) and release candidates (`v0.3.0-rc.1`).
 *
 * There is no channel setting. A candidate is offered only to someone who runs one, which they
 * did by installing it; running a release means never hearing of a candidate. A candidate's user
 * is offered the release as soon as it is newer, and from then on is on releases again.
 *
 * Pure: `penguin update`, the server's update check and the desktop shell each fetch what they
 * need from their own source and ask here.
 */
import { compareVersions, normalizeVersion } from "./version.js";

const RELEASE = /^\d+\.\d+\.\d+$/;
const CANDIDATE = /^\d+\.\d+\.\d+-rc\.\d+$/;

/** Whether `version` (with or without the `v`) is a release candidate. */
export function isCandidateVersion(version: string): boolean {
  return CANDIDATE.test(normalizeVersion(version));
}

/** The newest published version of each line; null for a line with none, or one not known. */
export interface NewestVersions {
  release: string | null;
  candidate: string | null;
}

/**
 * The version `current` should move to, or `current` itself when nothing newer is for it: the
 * newest release first, then, for a candidate alone, the newest candidate.
 */
export function offeredVersion(current: string, newest: NewestVersions): string {
  const running = normalizeVersion(current);
  const offers = isCandidateVersion(running)
    ? [newest.release, newest.candidate]
    : [newest.release];
  const found = offers.find((v) => v !== null && compareVersions(v, running) > 0);
  return found === undefined || found === null ? running : normalizeVersion(found);
}

/** The newest of each line that two sources know of: one may have heard later than the other. */
export function newestOf(a: NewestVersions, b: NewestVersions): NewestVersions {
  const later = (x: string | null, y: string | null): string | null =>
    x === null || (y !== null && compareVersions(y, x) > 0) ? y : x;
  return {
    release: later(a.release, b.release),
    candidate: later(a.candidate, b.candidate),
  };
}

/** One published release, as the GitHub API lists it. */
export interface ListedRelease {
  version: string;
  url: string | null;
  publishedAt: string | null;
}

/**
 * The newest of each line in the answer to `GET /repos/…/releases`; null when that is no list.
 * Chosen by version, not by place in the list, which is ordered by commit date. Drafts and the
 * repository's other releases (the plugins') are passed over, and so is a candidate's tag on a
 * release that is not marked as a pre-release, or the reverse.
 */
export function readReleaseList(
  body: unknown,
): { release: ListedRelease | null; candidate: ListedRelease | null } | null {
  if (!Array.isArray(body)) return null;
  const found: { release: ListedRelease | null; candidate: ListedRelease | null } = {
    release: null,
    candidate: null,
  };
  for (const row of body as unknown[]) {
    if (typeof row !== "object" || row === null) continue;
    const { tag_name, prerelease, draft, html_url, published_at } = row as Record<string, unknown>;
    if (typeof tag_name !== "string" || !tag_name.startsWith("v") || draft === true) continue;
    const version = normalizeVersion(tag_name);
    const line =
      RELEASE.test(version) && prerelease !== true
        ? "release"
        : CANDIDATE.test(version) && prerelease === true
          ? "candidate"
          : null;
    if (line === null) continue;
    const held = found[line];
    if (held !== null && compareVersions(version, held.version) <= 0) continue;
    found[line] = {
      version,
      url: typeof html_url === "string" ? html_url : null,
      publishedAt: typeof published_at === "string" ? published_at : null,
    };
  }
  return found;
}
