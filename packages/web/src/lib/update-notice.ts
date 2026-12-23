/**
 * The one-time notice after the app runs a newer version: whether it shows, and whether the
 * account's record of the version it last ran moves.
 *
 * The record is per account, in `ui_prefs` under {@link LAST_SEEN_VERSION_KEY}, for the reason
 * the to-do markers are (todo-dismissals.ts): what one person has been told says nothing about
 * another on a shared workstation, and the same person signing in on a second device must not be
 * told twice. The store is free-form JSON, so the key needs no schema change, and an account
 * without it simply has no record.
 *
 * - No record — a fresh install, a new account, or the first run after this notice shipped:
 *   record the running version and say nothing. An update the account cannot be shown to have
 *   come from is not announced.
 * - The record is older than the running version: show the notice, and record the version as it
 *   shows, so it appears once per version per account however the update was done.
 * - The same version: nothing to do. A downgrade, or a version that is not `x.y.z…`: record
 *   it quietly, so the next real update compares against what actually ran.
 *
 * Pure (vitest runs node-only here); `components/account/update-notice.tsx` reads the prefs and
 * writes the record.
 */
import { compareVersions } from "@prismshadow/penguin-core/version";

/** The `ui_prefs` key holding the version this account last ran. */
export const LAST_SEEN_VERSION_KEY = "lastSeenVersion";

export interface UpdateNoticeDecision {
  /** Show the notice for the running version. */
  show: boolean;
  /** Write the running version as the account's record. */
  record: boolean;
}

/** A dotted numeric core, which compareVersions can order. */
const COMPARABLE = /^\d+\.\d+\.\d+/;

export function updateNoticeDecision(stored: unknown, current: string): UpdateNoticeDecision {
  if (typeof stored !== "string" || stored === "") return { show: false, record: true };
  if (stored === current) return { show: false, record: false };
  if (!COMPARABLE.test(stored) || !COMPARABLE.test(current)) return { show: false, record: true };
  return { show: compareVersions(current, stored) > 0, record: true };
}
