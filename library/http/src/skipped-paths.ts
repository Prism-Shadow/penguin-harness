/**
 * What a deletion left on disk, as an API answer carries it and as error_records keeps it.
 *
 * A deletion that removed its records but not every file of its folders has succeeded: what it
 * deleted is gone from every list. The entries it could not remove (`removeTree`) still need a
 * person — someone with the rights to remove them, or to stop the program holding them — so the
 * answer names them, and one error is recorded, classified by what refused them rather than as an
 * internal failure.
 */
import type { SkippedPath } from "./remove-tree.js";
import type { ErrorContext, ErrorSink, ErrorSource } from "./observability-ports.js";

/** At most this many paths travel in one answer; `skippedTotal` counts them all. */
export const SKIPPED_LIST_MAX = 50;

/** The part of a deletion's answer that names what stayed on disk. */
export interface SkippedPaths {
  /** Entries the deletion could not remove, the first {@link SKIPPED_LIST_MAX} of them. */
  skipped: SkippedPath[];
  /** How many there were in all: more than `skipped.length` when the list was cut. */
  skippedTotal: number;
}

/** The answer's part for `all`, its list cut to {@link SKIPPED_LIST_MAX}. */
export function skippedPaths(all: readonly SkippedPath[]): SkippedPaths {
  return { skipped: all.slice(0, SKIPPED_LIST_MAX), skippedTotal: all.length };
}

/**
 * The error code a leftover is recorded under: `permission_denied` when the OS refused for want
 * of rights (EACCES / EPERM), `file_busy` when everything left is held open by a program.
 */
export function skippedErrorCode(all: readonly SkippedPath[]): "permission_denied" | "file_busy" {
  return all.some((s) => s.code !== "EBUSY") ? "permission_denied" : "file_busy";
}

/**
 * Records one error for a deletion that left `all` behind (nothing when it is empty). It is
 * `unexpected`: the files stay until a person removes them.
 */
export function recordSkipped(
  errors: ErrorSink,
  args: { source: ErrorSource; what: string; ctx?: ErrorContext; skipped: readonly SkippedPath[] },
): void {
  const { skipped } = args;
  if (skipped.length === 0) return;
  const first = skipped[0]!;
  const more = skipped.length > 1 ? ` (and ${skipped.length - 1} more)` : "";
  errors.record({
    source: args.source,
    err: new Error(
      `${args.what} left ${skipped.length} ${skipped.length === 1 ? "entry" : "entries"} on disk: ${first.code}: ${first.path}${more}`,
    ),
    ...(args.ctx !== undefined ? { ctx: args.ctx } : {}),
    code: skippedErrorCode(skipped),
    kind: "unexpected",
  });
}
