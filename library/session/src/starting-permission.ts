/**
 * The permission a new Session starts with, held to what its sender was shown. A page names only
 * what the person picked and leaves the rest to the server's defaults, which someone can loosen
 * between the page's read of them and the create: the request says what the page showed
 * (`SessionCreateRequest.noLooserThan`), and the stricter of the two holds.
 */
import type { ApprovalMode, SessionSandbox } from "./session.js";
import { aboveSandboxCeiling, type SandboxLevel } from "./sandbox-ceiling.js";

/** How much a mode lets the Agent do without a person: the higher, the more. */
const APPROVAL_RANK: Record<ApprovalMode, number> = {
  "deny-all": 0,
  "always-ask": 1,
  "read-only": 2,
  "allow-all": 3,
};

/** `mode`, or `limit` when that is stricter. */
export const stricterApproval = (mode: ApprovalMode, limit?: ApprovalMode): ApprovalMode =>
  limit !== undefined && APPROVAL_RANK[limit] < APPROVAL_RANK[mode] ? limit : mode;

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
