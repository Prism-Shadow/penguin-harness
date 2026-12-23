/**
 * What a Trace writer says while records it could not write are waiting in memory: why the last
 * attempt failed, since when, and how many records wait. A host shows it, and holds on to the
 * Session until it is gone (Session.unsavedTrace / onUnsavedTrace).
 */

/** `disk_full`: no space or quota left. `no_permission`: the folder cannot be written. `other`: any other failure. */
export type UnsavedReason = "disk_full" | "no_permission" | "other";

export interface UnsavedTrace {
  reason: UnsavedReason;
  /** When the first record that is still waiting could not be written (ISO 8601). */
  since: string;
  /** Records waiting, oldest first in the order they will be written. */
  records: number;
}

const REASONS: Readonly<Record<string, UnsavedReason>> = {
  ENOSPC: "disk_full",
  EDQUOT: "disk_full",
  EACCES: "no_permission",
  EPERM: "no_permission",
  EROFS: "no_permission",
};

/** The reason a failed file operation gives, by its error code. */
export function unsavedReasonOf(err: unknown): UnsavedReason {
  return REASONS[(err as NodeJS.ErrnoException | null)?.code ?? ""] ?? "other";
}
