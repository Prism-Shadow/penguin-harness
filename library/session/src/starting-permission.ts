/**
 * The permission a new Session starts with, held to what its sender was shown. A page names only
 * what the person picked and leaves the rest to the server's defaults, which someone can loosen
 * between the page's read of them and the create: the request says what the page showed
 * (`SessionCreateRequest.noLooserThan`), and the stricter of the two holds.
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
