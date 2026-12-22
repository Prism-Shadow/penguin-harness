/**
 * A Session's permission held to what the sender of a message was shown of it: the stricter of the
 * two, in each half (`SessionService.holdToShown`).
 */
import { stricterMode } from "./approval-order.js";
import type { ApprovalMode, SessionSandbox } from "./session.js";
import { aboveSandboxCeiling, type SandboxLevel } from "./sandbox-ceiling.js";

/** `mode`, or `limit` when that is stricter. */
export const stricterApproval = (mode: ApprovalMode, limit?: ApprovalMode): ApprovalMode =>
  limit === undefined ? mode : stricterMode(mode, limit);

/** The halves of `limit` that are stricter than `level`: what tightens it to `limit`. */
export function stricterSandbox(
  level: SandboxLevel,
  limit: Partial<SandboxLevel>,
): Partial<SessionSandbox> {
  const wider = (half: Partial<SandboxLevel>) =>
    aboveSandboxCeiling(level, { ...level, ...half }) !== null;
  const { mode, network } = limit;
  return {
    ...(mode !== undefined && wider({ mode }) ? { mode } : {}),
    ...(network !== undefined && wider({ network }) ? { network } : {}),
  };
}
