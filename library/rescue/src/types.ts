/**
 * Browser-safe wire DTOs for `@prismshadow/penguin-library-rescue`.
 */
import type {
  HarnessHistory,
  HarnessHistoryEntry,
  IfacesSummary,
  RollbackFailure,
} from "@prismshadow/penguin-core";
import type { IfaceChange, IfacesDiff, MemberChange, ModuleChange } from "@prismshadow/penguin-hmr";

export type {
  HarnessHistory,
  HarnessHistoryEntry,
  IfaceChange,
  IfacesDiff,
  IfacesSummary,
  MemberChange,
  ModuleChange,
  RollbackFailure,
};

/** `GET /api/version/history` response body. */
export type VersionHistoryResponse = HarnessHistory;

/** `GET /api/version/history/diff` response body. */
export type VersionHistoryDiffResponse = IfacesDiff;

/** `POST /api/version/history/rollback` 202 response body. */
export interface VersionRollbackResponse {
  started: true;
  id: string;
}
