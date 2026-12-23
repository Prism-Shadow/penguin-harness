/**
 * A draft's new-chat defaults, and the permission it takes from them: what the server that will
 * run its Session says a new Session starts with. Each server keeps its own Sandbox switch,
 * presets and default preset, so a draft on a machine reads them from that machine's new-chat
 * defaults, never from this server's; the Project's own approval mode rides the same block, which
 * every machine holds a copy of.
 *
 * A create request names an approval mode only when it is a choice — the person's pick, or the
 * Project's — and leaves it out otherwise: the server then starts the Session from its own
 * default preset, which is exactly the default the menu shows here. Sending that default back
 * would pin whatever this page last read, from whichever server it read it, over the default of
 * the server the Session actually runs on.
 *
 * A block that is late or could not be read is not known, which is never the same as a block with
 * nothing in it: nobody can say then that the Project has no approval mode of its own.
 */
import { useCallback, useEffect, useState } from "react";
import type { ApprovalMode, ChatDefaultsDto } from "@prismshadow/penguin-server/api";
import { api } from "@prismshadow/penguin-web/internal";

/** The waits before a failed read is tried again, ms. After the last try it has failed. */
const READ_AGAIN_MS = [1_000, 2_000, 4_000];

/** This server's last answer for each Project. */
const seen = new Map<string, ChatDefaultsDto>();

/**
 * What a draft of the Project can be drawn from until its own answer is in, so that its chips stand
 * where they will stay. Nothing is sent from it: it may be out of date.
 */
export const lastSeenDefaults = (projectId: string) => seen.get(projectId) ?? null;

/** One server's new-chat defaults, as far as a draft knows them. */
export interface TargetDefaults {
  /** The server they are for: null for this one. */
  machine: string | null;
  /** Its answer; null while it is being asked, cannot be reached, or did not answer. */
  answer: ChatDefaultsDto | null;
  /** Every try failed: nothing more is on its way until it is asked again. */
  failed: boolean;
  /** Its last answer, kept while it is asked again; null while it never answered. */
  last: ChatDefaultsDto | null;
}

const unanswered = (machine: string | null): TargetDefaults => ({
  machine,
  answer: null,
  failed: false,
  last: null,
});

/**
 * The new-chat defaults of `machine`, asked while `reachable`, again after a failed try, and again
 * on `reload` (after a save changed them, or when someone wants them tried once more). Only the
 * answer for the machine asked for now is ever returned: one that lands after the draft moved to
 * another machine is dropped. `adopt` takes a block a save just answered with, which is fresher than
 * any read started before it, and asks again for what a save does not say (the sandbox view).
 */
export function useTargetDefaults(
  projectId: string,
  machine: string | null,
  reachable: boolean,
): { defaults: TargetDefaults; reload: () => void; adopt: (saved: ChatDefaultsDto) => void } {
  const [held, setHeld] = useState<TargetDefaults>(() => unanswered(machine));
  const [round, setRound] = useState(0);
  useEffect(() => {
    setHeld((prev) => (prev.machine === machine ? prev : unanswered(machine)));
    if (!reachable) return;
    let cancelled = false;
    let timer: number | undefined;
    const ask = (failures: number) => {
      api.getChatDefaults(projectId, machine).then(
        (answer) => {
          if (cancelled) return;
          if (machine === null) seen.set(projectId, answer);
          setHeld({ machine, answer, failed: false, last: answer });
        },
        () => {
          if (cancelled) return;
          const wait = READ_AGAIN_MS[failures];
          // What was known stays: nothing yet, or this machine's previous answer.
          if (wait === undefined) setHeld((prev) => ({ ...prev, failed: true }));
          else timer = window.setTimeout(() => ask(failures + 1), wait);
        },
      );
    };
    ask(0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [projectId, machine, reachable, round]);
  // Asked again because what it said changed: until it answers, the old answer is no longer it.
  const reload = useCallback(() => {
    setHeld((prev) => ({ ...unanswered(prev.machine), last: prev.last }));
    setRound((n) => n + 1);
  }, []);
  const adopt = useCallback((saved: ChatDefaultsDto) => {
    setHeld((prev) => ({ ...unanswered(prev.machine), last: saved }));
    setRound((n) => n + 1);
  }, []);
  // The render that changes the machine still holds the previous machine's answer.
  return { defaults: held.machine === machine ? held : unanswered(machine), reload, adopt };
}

/**
 * The approval mode a draft's create request names: the person's pick, else the Project's.
 * `project` is this server's block, which the machines' copies come from: a copy made before the
 * mode was last changed does not bring the old one back. Undefined lets the server running the
 * Session start it from its own default preset.
 */
export function requestedApproval(
  pick: ApprovalMode | null,
  target: TargetDefaults,
  project: ChatDefaultsDto | null,
): ApprovalMode | undefined {
  if (pick !== null) return pick;
  return project?.approvalMode ?? target.answer?.approvalMode;
}

/**
 * The approval mode the permission button shows: the request's, else the target's default
 * preset's, else the server's own fallback. Null until the target and the Project's own block have
 * answered, so the button never draws a mode borrowed from another server.
 */
export function shownApproval(
  pick: ApprovalMode | null,
  target: TargetDefaults,
  project: ChatDefaultsDto | null,
): ApprovalMode | null {
  if (target.answer === null || project === null) return null;
  return (
    requestedApproval(pick, target, project) ??
    target.answer.sandbox?.defaultApprovalMode ??
    "allow-all"
  );
}
