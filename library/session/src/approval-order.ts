/**
 * Which of two approval modes is the stricter one. A subagent's Session never runs looser than the
 * Session that spawned it, whatever its own row says (SessionRow.parentSessionId).
 */
import type { ApprovalMode } from "./session.js";

/** From the mode that lets everything through to the one that lets nothing. */
const LOOSEST_FIRST: readonly ApprovalMode[] = ["allow-all", "read-only", "always-ask", "deny-all"];

/** How strict a mode is; one only a newer version knows asks for everything (runtime/approvals.ts). */
const strictness = (mode: ApprovalMode): number =>
  LOOSEST_FIRST.indexOf(LOOSEST_FIRST.includes(mode) ? mode : "always-ask");

export function stricterMode(a: ApprovalMode, b: ApprovalMode): ApprovalMode {
  return strictness(a) >= strictness(b) ? a : b;
}
