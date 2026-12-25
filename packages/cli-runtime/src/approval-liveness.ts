import type { MessageOrigin } from "@prismshadow/penguin-core";
import type { SessionStatus, SubagentRuntimeInfo } from "@prismshadow/penguin-server/api";

import { normalizeOrigin } from "./transcript/shared.js";

/** Resolves the most specific runtime entry for an origin chain (leaf first, closest ancestor fallback). */
export function findSubagentRuntime(
  subagents: readonly SubagentRuntimeInfo[],
  origin: readonly MessageOrigin[],
): SubagentRuntimeInfo | undefined {
  for (let i = origin.length - 1; i >= 0; i -= 1) {
    const hop = origin[i];
    const match = subagents.find((s) => s.sessionId === hop);
    if (match !== undefined) return match;
  }
  return undefined;
}

/** Whether an approval for `origin` (undefined = main Session) is live under `(status, subagents)`. */
export function isApprovalOriginLive(
  status: SessionStatus,
  subagents: readonly SubagentRuntimeInfo[],
  origin: readonly MessageOrigin[] | undefined,
): boolean {
  const chain = normalizeOrigin(origin);
  if (chain === undefined) return status !== "idle";
  const runtime = findSubagentRuntime(subagents, chain);
  return status !== "idle" ? runtime === undefined || runtime.running : runtime?.running === true;
}
