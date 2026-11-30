/**
 * Closed protocol vocabularies shared by the protocol core, the store, and the HTTP edge.
 * Kept apart from `types.ts` so `./types` stays zero-runtime.
 */
import type {
  AccessLevel,
  ConnectionMode,
  DomainState,
  HarnessType,
  SessionStatus,
  SyncStateValue,
} from "./types.js";

export const HARNESS_TYPES: readonly HarnessType[] = [
  "codex",
  "claude_code",
  "opencode",
  "penguin",
  "custom",
];

export const ACCESS_LEVELS: readonly AccessLevel[] = ["white_box", "gray_box", "black_box"];

export const CONNECTION_MODES: readonly ConnectionMode[] = ["push", "pull"];

export const DOMAIN_STATES: readonly DomainState[] = [
  "available",
  "partial",
  "unavailable",
  "unknown",
];

export const SESSION_STATUSES: readonly SessionStatus[] = [
  "running",
  "idle",
  "completed",
  "interrupted",
  "unknown",
];

export const SYNC_STATE_VALUES: readonly SyncStateValue[] = ["synced", "pending", "stale"];
