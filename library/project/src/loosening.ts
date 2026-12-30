/**
 * What an Agent may not loosen with the local API token, beside a conversation's approval mode
 * (@prismshadow/penguin-library-auth/approval-loosening, whose rule this is): the sandbox of a
 * Session, and the approval mode the Project's new chats start with. A looser value takes a
 * person's sign-in (403 `human_required`); the token may set a stricter one or the current one.
 *
 * Each field has one order from strict to loose: the approval modes' in the module named above,
 * the sandbox's in @prismshadow/penguin-library-session/sandbox-ceiling, which also bounds a
 * non-admin's pick. The routes ask here before they store anything, and so does a request on its
 * way to a machine (library/machine/src/loosening-guard.ts).
 */
import type { SandboxSettings } from "@prismshadow/penguin-core/plugin";
import { requireHumanToLoosen } from "@prismshadow/penguin-library-auth/approval-loosening";
import { requireHuman } from "@prismshadow/penguin-library-auth/require-human";
import type { SessionVia } from "@prismshadow/penguin-library-auth";
import type { ApprovalMode } from "@prismshadow/penguin-library-session";
import { aboveSandboxCeiling } from "@prismshadow/penguin-library-session/sandbox-ceiling";
import type { SandboxLevel } from "@prismshadow/penguin-library-session/sandbox-ceiling";
import type { ChatDefaultsDto } from "./types.js";

type Caller = { var: { sessionVia: SessionVia } };

/** A sandbox's file mode and network; a stored policy that names no network leaves it open. */
type Sandbox = Pick<SandboxSettings, "mode" | "network">;
const levelOf = ({ mode, network = "open" }: Sandbox): SandboxLevel => ({ mode, network });
const named = ({ mode, network }: SandboxLevel) => `${mode} with network ${network}`;

/**
 * Refuses the local API token a change of a Session's sandbox from `from` to a looser `to`: more
 * file access or more network, whatever the other of the two does.
 */
export function requireHumanToLoosenSandbox(c: Caller, from: Sandbox, to: Sandbox): void {
  const [present, asked] = [levelOf(from), levelOf(to)];
  if (aboveSandboxCeiling(asked, present) === null) return;
  requireHuman(
    c,
    `Only the user can loosen the sandbox (here from ${named(present)} to ${named(asked)}): ask them to change it in the app.`,
  );
}

/**
 * The approval mode a new chat starts with under these defaults. A block that names none leaves
 * it to the default preset of the server's Sandbox card, and without one to `allow-all`.
 */
const approvalOf = (defaults: ChatDefaultsDto): ApprovalMode =>
  defaults.approvalMode ?? defaults.sandbox?.defaultApprovalMode ?? "allow-all";

/**
 * Refuses the local API token new-chat defaults whose approval mode is looser than the present
 * one's. `current` is the block as GET serves it, with the server's `sandbox` beside it; `next`
 * is the whole block to be stored, so one that leaves the mode out clears it.
 */
export function requireHumanToLoosenDefaults(
  c: Caller,
  current: ChatDefaultsDto,
  next: ChatDefaultsDto,
): void {
  const { sandbox } = current;
  requireHumanToLoosen(
    c,
    approvalOf(current),
    approvalOf({ ...next, ...(sandbox !== undefined ? { sandbox } : {}) }),
    "the approval mode of new chats",
  );
}
