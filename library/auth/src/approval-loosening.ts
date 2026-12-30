/**
 * Loosening an approval mode is the user's own act; an Agent may only tighten it.
 *
 * Every tool subprocess of a server-driven Session holds the local API token. Were the token
 * allowed to loosen, one command the user approves on `always-ask` could set its own
 * conversation to `allow-all`, and nothing would be asked after that. So a change to a looser
 * mode takes a person's sign-in (requireHuman, 403 `human_required`), while the token may tighten
 * a mode or write the one already set. Like every use of requireHuman this narrows the
 * credential an Agent is handed; it is not a boundary (see that module).
 *
 * The routes that change the mode of a conversation that exists ask here before they store
 * anything: a Session's PATCH (the server's http/routes/sessions.ts), the same PATCH on its way
 * to the machine holding the Session (library/machine/src/loosening-guard.ts), and an organization's
 * settings, which carry their mode onto its open Sessions (library/organization). The same rule for a
 * Session's sandbox and for the mode new chats start with is in library/project/src/loosening.ts.
 */
import type { ChatApprovalMode } from "@prismshadow/penguin-core";
import type { SessionVia } from "./auth.js";
import { requireHuman } from "./require-human.js";

/** The approval modes from the strictest to the loosest. */
const STRICT_TO_LOOSE: readonly ChatApprovalMode[] = [
  "deny-all",
  "always-ask",
  "read-only",
  "allow-all",
];

/** Whether changing `from` to `to` lets more tool calls run without a question. */
export function loosensApproval(from: ChatApprovalMode, to: ChatApprovalMode): boolean {
  return STRICT_TO_LOOSE.indexOf(to) > STRICT_TO_LOOSE.indexOf(from);
}

/** Refuses the local API token a change from `from` to a looser `to`. `what` names whose mode it is. */
export function requireHumanToLoosen(
  c: { var: { sessionVia: SessionVia } },
  from: ChatApprovalMode,
  to: ChatApprovalMode,
  what = "the approval mode",
): void {
  if (!loosensApproval(from, to)) return;
  // The reader is an Agent: the sentence says who can make the change.
  requireHuman(
    c,
    `Only the user can loosen ${what} (here from ${from} to ${to}): ask them to change it in the app.`,
  );
}
