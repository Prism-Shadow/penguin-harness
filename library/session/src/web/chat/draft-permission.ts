/**
 * A draft's permission defaults: what the server that will run its Session says a new Session
 * starts with. Each server keeps its own Sandbox switch, presets and default preset, so a draft
 * on a machine reads them from that machine's new-chat defaults, never from this server's; the
 * Project's own approval mode rides the same block, which every machine holds a copy of.
 *
 * A create request names an approval mode only when the person picked it. Otherwise it says which
 * default the button showed: the server starts the Session from the Project's mode, else its own
 * default preset, as they are by then, and never looser than what was shown. A page left open thus
 * follows a stricter setting, and starts nothing that asks less than its button says.
 */
import { useCallback, useEffect, useState } from "react";
import type {
  ApprovalMode,
  ChatDefaultsDto,
  SessionCreateRequest,
} from "@prismshadow/penguin-server/api";
import { api } from "@prismshadow/penguin-web/internal";

/** The waits before a failed read is tried again, ms. After the last try it has failed. */
const READ_AGAIN_MS = [1_000, 2_000, 4_000];

/**
 * One server's new-chat defaults, tried again a few times when the read fails, while `wanted`.
 * A rejection says they are not known, which is never the same as a Project without any.
 */
export async function readChatDefaults(
  projectId: string,
  machine: string | null,
  wanted: () => boolean,
): Promise<ChatDefaultsDto> {
  for (const wait of READ_AGAIN_MS) {
    try {
      return await api.getChatDefaults(projectId, machine);
    } catch (e) {
      await new Promise((resolve) => window.setTimeout(resolve, wait));
      if (!wanted()) throw e;
    }
  }
  return api.getChatDefaults(projectId, machine);
}

/** One server's new-chat defaults, as far as a draft knows them. */
export interface TargetDefaults {
  /** The server they are for: null for this one. */
  machine: string | null;
  /** Its answer; null while it is being asked, cannot be reached, or did not answer. */
  answer: ChatDefaultsDto | null;
}

const unanswered = (machine: string | null): TargetDefaults => ({ machine, answer: null });

/**
 * The new-chat defaults of `machine`, asked while `reachable` and again on `reload` (after a
 * save changed them). Only the answer for the machine asked for now is ever returned: one that
 * lands after the draft moved to another machine is dropped.
 */
export function useTargetDefaults(
  projectId: string,
  machine: string | null,
  reachable: boolean,
): { defaults: TargetDefaults; reload: () => void } {
  const [held, setHeld] = useState<TargetDefaults>(() => unanswered(machine));
  const [round, setRound] = useState(0);
  useEffect(() => {
    setHeld((prev) => (prev.machine === machine ? prev : unanswered(machine)));
    if (!reachable) return;
    let cancelled = false;
    // A failed read leaves what was known: nothing yet, or this machine's previous answer.
    readChatDefaults(projectId, machine, () => !cancelled).then(
      (answer) => {
        if (!cancelled) setHeld({ machine, answer });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [projectId, machine, reachable, round]);
  // Asked again because what it said changed: until it answers, the old answer is no longer it.
  const reload = useCallback(() => {
    setHeld((prev) => unanswered(prev.machine));
    setRound((n) => n + 1);
  }, []);
  // The render that changes the machine still holds the previous machine's answer.
  return { defaults: held.machine === machine ? held : unanswered(machine), reload };
}

/**
 * What a draft's create request says about the approval mode: the person's pick, else the default
 * the button showed. While the target has not answered the button shows none, and the Project's
 * mode as this server knows it stands in. A machine can run a version that takes no
 * `shownApprovalMode`, so a request to one names the mode itself; `allow-all` is left to it.
 */
export function requestedApproval(
  pick: ApprovalMode | null,
  target: TargetDefaults,
  localPin: ApprovalMode | undefined,
): Pick<SessionCreateRequest, "approvalMode" | "shownApprovalMode"> {
  if (pick !== null) return { approvalMode: pick };
  const shown = shownApproval(null, target) ?? localPin;
  if (shown === undefined) return {};
  if (target.machine === null) return { shownApprovalMode: shown };
  return shown === "allow-all" ? {} : { approvalMode: shown };
}

/**
 * The approval mode the permission button shows: the person's pick, else the Project's, else the
 * target's default preset's, else the server's own fallback. Null until the target has answered,
 * so the button never draws a mode borrowed from another server.
 */
export function shownApproval(
  pick: ApprovalMode | null,
  target: TargetDefaults,
): ApprovalMode | null {
  if (target.answer === null) return null;
  return (
    pick ?? target.answer.approvalMode ?? target.answer.sandbox?.defaultApprovalMode ?? "allow-all"
  );
}
