/** Which of two approval modes is the stricter one. */
import type { ApprovalMode } from "./session.js";

/** From the mode that lets everything through to the one that lets nothing. */
const LOOSEST_FIRST: readonly ApprovalMode[] = ["allow-all", "read-only", "always-ask", "deny-all"];

export function stricterMode(a: ApprovalMode, b: ApprovalMode): ApprovalMode {
  return LOOSEST_FIRST.indexOf(a) >= LOOSEST_FIRST.indexOf(b) ? a : b;
}
