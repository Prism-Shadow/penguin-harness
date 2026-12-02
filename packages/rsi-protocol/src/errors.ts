import type { RsiErrorCode, RsiErrorEnvelope, RsiErrorPhase } from "./types.js";

interface ErrorMeta {
  status: number;
  retryable: boolean;
  repair_hint: string;
}

/** PRFC-0028's error table: HTTP status, retryability and the default recovery of each code. */
export const RSI_ERROR_META: Readonly<Record<RsiErrorCode, ErrorMeta>> = {
  invalid_request: {
    status: 400,
    retryable: false,
    repair_hint: "Fix the missing or malformed request fields.",
  },
  protocol_version_unsupported: {
    status: 400,
    retryable: false,
    repair_hint: 'Send protocol_version "v1".',
  },
  unauthorized: {
    status: 401,
    retryable: false,
    repair_hint: "Authorize again with a valid Bearer token.",
  },
  permission_denied: {
    status: 403,
    retryable: false,
    repair_hint: "Grant the token the missing scope.",
  },
  unsupported_capability: {
    status: 501,
    retryable: false,
    repair_hint: "Accept the degradation: the source does not offer this operation.",
  },
  payload_too_large: {
    status: 413,
    retryable: false,
    repair_hint: "Stay within 50,000 records or 64 MB per session and 16 MB per push.",
  },
  skill_too_large: {
    status: 413,
    retryable: false,
    repair_hint: "Stay within 14 MB decoded, 200 files and 5 MB per file.",
  },
  session_not_found: {
    status: 404,
    retryable: false,
    repair_hint: "Pull again later or accept that the session is gone from the source.",
  },
  revision_not_found: {
    status: 404,
    retryable: false,
    repair_hint: "Pull the latest revision or accept that this one is gone.",
  },
  hook_not_found: {
    status: 404,
    retryable: false,
    repair_hint: "List the installed hooks and use an existing hook_id.",
  },
  job_not_found: {
    status: 404,
    retryable: false,
    repair_hint: "Use the job_id returned by the asynchronous eval.run.",
  },
  backup_not_found: {
    status: 404,
    retryable: false,
    repair_hint: "Use a backup_id from a previous skills.push response.",
  },
  session_unreadable: {
    status: 403,
    retryable: false,
    repair_hint: "The source forbids reading this session; accept the gap.",
  },
  hook_trust_pending: {
    status: 409,
    retryable: true,
    repair_hint: "Confirm the hook as trusted in the host harness (/hooks).",
  },
  hook_write_denied: {
    status: 403,
    retryable: false,
    repair_hint: "The host policy forbids hooks; accept the degradation.",
  },
  hook_config_corrupted: {
    status: 500,
    retryable: true,
    repair_hint: "Repair the host hook configuration file, then retry.",
  },
  source_unavailable: {
    status: 503,
    retryable: true,
    repair_hint: "Pull the history again once the source is reachable.",
  },
  normalization_failed: {
    status: 422,
    retryable: true,
    repair_hint: "Fix the format mapping, then pull again.",
  },
  not_synced_yet: {
    status: 409,
    retryable: true,
    repair_hint: "Pull the history from the source; the push has not arrived yet.",
  },
  revision_gap: {
    status: 409,
    retryable: true,
    repair_hint: "Push a full snapshot instead of a delta.",
  },
  revision_conflict: {
    status: 409,
    retryable: false,
    repair_hint: "Same revision, different content: merge by hand.",
  },
  snapshot_stale: {
    status: 409,
    retryable: false,
    repair_hint: "Refresh from stored_revision and push a higher revision.",
  },
  revision_pinned: {
    status: 409,
    retryable: false,
    repair_hint: "Release the Benchmark pin before purging this revision.",
  },
  verification_gate_failed: {
    status: 422,
    retryable: false,
    repair_hint: "Repair the VerificationProof or approve it by hand with override_by_user.",
  },
  skill_invalid_format: {
    status: 422,
    retryable: false,
    repair_hint: "Repair the Skill bundle layout.",
  },
  unsupported_data: {
    status: 422,
    retryable: false,
    repair_hint: "Remove the data the source cannot represent.",
  },
  skill_conflict_detected: {
    status: 409,
    retryable: true,
    repair_hint: "Skill changed under you: skills.pull and merge the diff by hand.",
  },
  request_id_conflict: {
    status: 409,
    retryable: false,
    repair_hint: "Use a new request_id for a different payload.",
  },
  target_write_denied: {
    status: 403,
    retryable: false,
    repair_hint: "The target is read-only; accept it.",
  },
  rollback_failed: {
    status: 500,
    retryable: true,
    repair_hint: "Restore the backup by hand or accept the degradation.",
  },
};

export interface RsiErrorOptions {
  phase: RsiErrorPhase;
  details?: Record<string, unknown>;
  /** Defaults to the code's table entry. */
  retryable?: boolean;
  repair_hint?: string;
}

/** A protocol failure. The HTTP status comes from the code, never from the call site. */
export class RsiError extends Error {
  readonly code: RsiErrorCode;
  readonly phase: RsiErrorPhase;
  readonly retryable: boolean;
  readonly repair_hint: string;
  readonly details: Record<string, unknown> | undefined;
  readonly status: number;

  constructor(code: RsiErrorCode, message: string, options: RsiErrorOptions) {
    super(message);
    const meta = RSI_ERROR_META[code];
    this.name = "RsiError";
    this.code = code;
    this.phase = options.phase;
    this.retryable = options.retryable ?? meta.retryable;
    this.repair_hint = options.repair_hint ?? meta.repair_hint;
    this.details = options.details;
    this.status = meta.status;
  }
}

/**
 * The envelope for any thrown value. A foreign exception becomes an `internal`-phase
 * `source_unavailable` (the closed code list has no generic server error) with a fixed message:
 * its own text may hold paths or rubric fragments the protocol must not send.
 */
export function toRsiErrorEnvelope(error: unknown): RsiErrorEnvelope {
  if (error instanceof RsiError) {
    return {
      error: {
        code: error.code,
        message: error.message,
        phase: error.phase,
        retryable: error.retryable,
        repair_hint: error.repair_hint,
        ...(error.details === undefined ? {} : { details: error.details }),
      },
    };
  }
  const meta = RSI_ERROR_META.source_unavailable;
  return {
    error: {
      code: "source_unavailable",
      message: "Internal error.",
      phase: "internal",
      retryable: meta.retryable,
      repair_hint: meta.repair_hint,
    },
  };
}
