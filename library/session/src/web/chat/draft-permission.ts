/**
 * A draft's new-chat defaults, and the permission it takes from them: what the server that will
 * run its Session says a new Session starts with. Each server keeps its own Sandbox switch,
 * presets and default preset, so a draft on a machine reads them from that machine's new-chat
 * defaults, never from this server's; the Project's own approval mode rides the same block, which
 * every machine holds a copy of.
 *
 * A create request names what the person picked and leaves the rest to the server, which applies the
 * Project's mode and its own default preset as they are by then. Sending the defaults back would
 * pin whatever this page last read over a stricter setting made since. A looser one made since is
 * the other way round: nobody at this page has seen it, so the request names what the button
 * showed (requestedPermission).
 *
 * A block that is late or could not be read is not known, which is never the same as a block with
 * nothing in it: nobody can say then that the Project has no approval mode of its own.
 */
import { useCallback, useEffect, useState } from "react";
import type {
  ApprovalMode,
  ChatDefaultsDto,
  SessionSandbox,
} from "@prismshadow/penguin-server/api";
import { UNCONFINED, api, useReadAgainOnReturn } from "@prismshadow/penguin-web/internal";

/** The waits before a failed read is tried again, ms. After the last try it has failed. */
const READ_AGAIN_MS = [1_000, 2_000, 4_000];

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
 * another machine is dropped. When the person comes back to the page it is asked again too, the
 * old answer standing until then. `adopt` takes a block a save just answered with, which is fresher than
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
          if (!cancelled) setHeld({ machine, answer, failed: false, last: answer });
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
  const readAgain = useCallback(() => setRound((n) => n + 1), []);
  useReadAgainOnReturn(readAgain, reachable);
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

/** What a Session may do on its own, in the two halves the permission button shows. */
export interface DraftPermission {
  approvalMode: ApprovalMode;
  sandbox: Pick<SessionSandbox, "mode" | "network">;
}

/** What the person picked of it: the approval mode null, the sandbox empty while nobody has. */
export interface PermissionPicked {
  approvalMode: ApprovalMode | null;
  sandbox: Partial<SessionSandbox>;
}

/** The loosest value first: a value that is not listed counts as looser still. */
const APPROVALS: readonly ApprovalMode[] = ["allow-all", "read-only", "always-ask", "deny-all"];
const FILES: readonly SessionSandbox["mode"][] = [
  "danger-full-access",
  "workspace-write",
  "read-only",
];
const NETWORKS: readonly SessionSandbox["network"][] = ["open", "local", "none"];

/** `shown` when `now` is looser than it, else nothing: what a request has to hold a server to. */
const heldTo = <T>(looseFirst: readonly T[], now: T, shown: T | undefined): T | undefined =>
  shown !== undefined && looseFirst.indexOf(now) < looseFirst.indexOf(shown) ? shown : undefined;

/** What `server` starts a Session with that names nothing, in a Project whose mode is `mode`. */
const startsWith = (mode: ApprovalMode | undefined, server: ChatDefaultsDto): DraftPermission => ({
  approvalMode: mode ?? server.sandbox?.defaultApprovalMode ?? "allow-all",
  sandbox: server.sandbox ?? UNCONFINED,
});

/**
 * What the permission button shows: the person's pick, else what the target server would start the
 * Session with. `project` is this server's block, which the machines' copies come from: a copy made
 * before the mode was last changed does not bring the old one back. Null until the target and the
 * Project's own block have answered, so the button never draws a level borrowed from another
 * server.
 */
export function shownPermission(
  picked: PermissionPicked,
  target: TargetDefaults,
  project: ChatDefaultsDto | null,
): DraftPermission | null {
  if (target.answer === null || project === null) return null;
  const start = startsWith(project.approvalMode ?? target.answer.approvalMode, target.answer);
  return {
    approvalMode: picked.approvalMode ?? start.approvalMode,
    sandbox: { ...start.sandbox, ...picked.sandbox },
  };
}

/**
 * What a draft's create request names: the person's pick, and nothing else while the server would
 * start the Session as strict as `shown`, the button when the message was sent. Someone may have
 * changed the defaults since this page read them, so they are read again: whatever is looser now is
 * named as it was shown, and whatever is stricter is the server's to apply. A machine applies its
 * own copy of the Project's mode, which can be older, so there the mode is always named.
 */
export async function requestedPermission(
  projectId: string,
  machine: string | null,
  picked: PermissionPicked,
  shown: DraftPermission | null,
): Promise<{ approvalMode?: ApprovalMode; sandbox?: Partial<SessionSandbox> }> {
  const [project, there] = await Promise.all([
    api.getChatDefaults(projectId, null),
    // A machine that has not said what it starts with showed nothing to hold it to.
    machine === null || shown === null ? null : api.getChatDefaults(projectId, machine),
  ]);
  const now = startsWith(project.approvalMode ?? there?.approvalMode, there ?? project);
  const approvalMode =
    picked.approvalMode ??
    heldTo(APPROVALS, now.approvalMode, shown?.approvalMode) ??
    (machine === null ? undefined : project.approvalMode);
  const mode = heldTo(FILES, now.sandbox.mode, shown?.sandbox.mode);
  const network = heldTo(NETWORKS, now.sandbox.network, shown?.sandbox.network);
  const sandbox = {
    ...(mode === undefined ? {} : { mode }),
    ...(network === undefined ? {} : { network }),
    ...picked.sandbox,
  };
  return {
    ...(approvalMode === undefined ? {} : { approvalMode }),
    ...(Object.keys(sandbox).length === 0 ? {} : { sandbox }),
  };
}
