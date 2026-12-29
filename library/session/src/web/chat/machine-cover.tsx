/**
 * What a conversation says while the machine it lives on is out of reach, laid over what cannot be
 * used meanwhile: its input box (the UI package's `AwayCover` on the card's `cover`) and the
 * panels of its dock (`place: "dock"`, over the panel bodies through dock-cover.tsx). The
 * transcript stays as it is, readable and scrollable. Both read the same machine at the same
 * moment and say the same thing; only the muted note is the surface's own — what it means for
 * sending, or that the panels resume.
 *
 * One line for what is happening — the machine by its alias and its state, from the same machines
 * account the Machines page shows — then, while the server brings it back or after it stopped,
 * the machine's own retry row (the attempt and the countdown, Retry now and Stop retrying while it
 * runs; Retry and Go to Machines once it stopped), or the presses that stand in for it: Go to
 * Machines for a machine nothing brings back on its own, a single Retry for a read that gave up on
 * a machine the list reads as connected. Then what it means for sending. A job working on the
 * machine (an update, a restart) is said as that job. Once the machine is back, the box says the
 * conversation is being read afresh, and is itself again once it is; the dock is uncovered the
 * moment the machine is back (its caller stops asking for the cover then).
 *
 * Go to Machines is offered to whoever can open that page — a person the account lists machines
 * for. Its own component, reading the machines account itself: a job's steps change the list
 * often, and the chat page does not re-render for them.
 *
 * The same cover stands over a folder on a machine wherever it is browsed while the machine is out
 * of reach (the Files panel outside a covered dock, the part-files browser, the Workspace picker;
 * machine-reach.ts decides it), with that surface's own note.
 */
import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import type { MachineJob } from "@prismshadow/penguin-library-machine/contract";
import { Spinner } from "@prismshadow/penguin-kit";
import { S, useMachines } from "@prismshadow/penguin-web/internal";
import { jobFor } from "@prismshadow/penguin-web/internal-hub";
import { HistoryMachineRetry } from "./history-machine-retry";
import { listedAway, machineAway } from "./machine-away";
import type { MachineAway, StoppedReason } from "./machine-away";
import { AwayCover, LineAction } from "./body/transcript-parts";

/** What the cover is told about the conversation's machine. */
export interface MachineCoverReading {
  /** The machine's alias, as far as it is known (its id when nothing names it). */
  alias: string;
  /** The machine is connected again and the conversation is being read afresh. */
  connected: boolean;
  /** The machines account's reading of the machine; null when the account has none. */
  away: MachineAway | null;
  /** A read gave up on a machine the account does not read as away: why, and its one Retry. */
  stopped: { reason: StoppedReason; onRetry: () => void } | null;
  /** The transcript shown is the copy kept from the last sync rather than one read live. */
  cached: boolean;
}

/** What a job does, as the cover names it. */
const JOB_WORDS: Record<MachineJob["kind"], keyof typeof S.chat.machineCover.working> = {
  use: "install",
  install: "install",
  restart: "restart",
  connect: "connect",
  stop: "stop",
  uninstall: "stop",
  sync: "sync",
};

/** The boxes it stands in are penguin-ui's until each of them comes to the kit. */
export function MachineCover(props: Parameters<typeof MachineCoverWords>[0]) {
  return (
    <div className="style-penguin contents">
      <MachineCoverWords {...props} />
    </div>
  );
}

function MachineCoverWords({
  projectId,
  reading,
  drafted = false,
  place = "composer",
  note: ownNote,
}: {
  projectId: string | null;
  reading: MachineCoverReading;
  /** Something is typed or staged in the box under the cover. */
  drafted?: boolean;
  /** Where the cover stands: over the input box, or over the dock's panels. */
  place?: "composer" | "dock";
  /**
   * What the wait means where the cover stands, for a surface that is neither the input box nor
   * the dock (a folder browser in a dialog); absent, the place's own note.
   */
  note?: string;
}) {
  const machines = useMachines();
  const navigate = useNavigate();
  const words = S.chat.machineCover;
  const { alias, away, stopped } = reading;
  const note = ownNote ?? (place === "dock" ? words.dockNote : words.note(drafted, reading.cached));

  if (reading.connected) {
    return (
      <AwayCover
        title={words.refreshing(alias)}
        status={
          // The title says what runs; the spinner adds no second announcement.
          <span aria-hidden="true" className="flex text-muted-foreground">
            <Spinner />
          </span>
        }
      />
    );
  }

  // Go to Machines is for whoever the account lists machines for; the page is theirs.
  const open = machines.state !== null && {
    label: S.chat.machineAway.openMachines,
    onClick: () => navigate("/machines"),
  };
  const presses = (...actions: ({ label: string; onClick: () => void } | false)[]) => {
    const shown = actions.filter((action) => action !== false);
    return shown.length === 0 ? null : (
      <span className="flex flex-wrap items-center justify-center gap-2">
        {shown.map((action) => (
          <LineAction key={action.label} onClick={action.onClick}>
            {action.label}
          </LineAction>
        ))}
      </span>
    );
  };

  const entry = away?.machine ?? null;
  const job =
    entry !== null && machines.state !== null ? jobFor(machines.state.jobs, entry.id) : null;
  if (job !== null && (job.queued || job.running)) {
    const step = job.queued
      ? S.machines.queued
      : job.phase !== null
        ? S.machines.phase[job.phase]
        : S.machines.working;
    return (
      <AwayCover
        title={words.working[JOB_WORDS[job.kind]](alias)}
        status={
          <span className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <Spinner aria-hidden />
              {step}
            </span>
            {presses(open)}
          </span>
        }
        note={note}
      />
    );
  }

  if (away !== null && away.retry !== null) {
    return (
      <AwayCover
        title={
          away.link === "reconnecting" ? words.reconnecting(alias) : words.stoppedTrying(alias)
        }
        status={
          <HistoryMachineRetry
            // Its presses are made again once the retries stop: a focused Stop retrying does not
            // turn into the Go to Machines in its place, focus goes back to the first press.
            key={away.retry.offers.stop ? "running" : "stopped"}
            projectId={projectId}
            away={away}
            rest={open || null}
            reason={false}
          />
        }
        note={note}
      />
    );
  }

  if (stopped !== null) {
    return (
      <AwayCover
        title={
          stopped.reason === "unreachable"
            ? words.noService(alias)
            : stopped.reason === "retrying"
              ? words.silent(alias)
              : words.reconnecting(alias)
        }
        status={presses({ label: S.common.retry, onClick: stopped.onRetry }, open)}
        note={note}
      />
    );
  }

  // A person the account lists no machines for has no state to read but "out of reach".
  const link = machines.state !== null ? (away?.link ?? null) : null;
  return (
    <AwayCover
      title={
        link === "stopped"
          ? words.stopped(alias)
          : link === "notConnected"
            ? words.notConnected(alias)
            : link === "missing"
              ? words.missing
              : words.reconnecting(alias)
      }
      status={presses(open)}
      note={note}
    />
  );
}

/**
 * The cover for a composer that writes to a machine's conversation with no read of its own to
 * judge by (the Agents panel's): the machines account's reading alone, while the account lists
 * the machine and reads it as away; null otherwise, and for a conversation on this server.
 */
export function useListedAwayCover(
  projectId: string | null,
  machineId: string | null,
): ((drafted: boolean) => ReactNode) | null {
  const machines = useMachines();
  if (machineId === null || !listedAway(machines.state, machines.settled, machineId)) return null;
  const away = machineAway(machines.state, machines.settled, machineId);
  const reading: MachineCoverReading = {
    alias: away?.machine?.alias ?? machineId,
    connected: false,
    away,
    stopped: null,
    cached: false,
  };
  return (drafted) => <MachineCover projectId={projectId} reading={reading} drafted={drafted} />;
}
