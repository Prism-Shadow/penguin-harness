/**
 * Where the machine a folder browser reads from stands, for a browser that keeps what it listed
 * while the machine is out of reach (the Files panel, the part-files browser): decided from the
 * machines account and from the typed failures of the browser's own reads, never from an error's
 * words. The browser lays the machine's cover (machine-cover.tsx) over itself while `reading` is
 * set, unless someone else's cover already stands over it (a remote conversation's dock).
 *
 * - The account lists the machine and reads it as away: away, and the cover reads the account.
 * - A read the browser sent never reached the machine (`outOfReach`): away too — the account may
 *   not have heard yet, and a person it lists no machines for has no account to read — with one
 *   Retry, which reads again.
 * - Back: nothing holds the browser any more — the account reads the machine as connected after
 *   reading it away, or the cover someone else held over the browser (`covered`) goes. The
 *   browser is told (`onBack`) and reads afresh what it shows, so a read that failed while it was
 *   away never stays on screen after.
 *
 * Any answer from the machine, a refusal included, ends what its earlier failures said: a path
 * that is missing is the machine's own answer, and the browser says it as before. A browser on
 * this server (`machineId` null) has nothing to wait for.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useMachines } from "@prismshadow/penguin-web/internal";
import { listedAway, machineAway, outOfReach } from "./machine-away";
import type { StoppedReason } from "./machine-away";
import type { MachineCoverReading } from "./machine-cover";

export interface MachineReach {
  /** The machine's state for its cover while it is out of reach; null while it is not. */
  reading: MachineCoverReading | null;
  /**
   * Whether `err` says the read never reached the machine. When it does, the browser says nothing
   * of its own (the cover says it) and reads again once the machine is back; otherwise the
   * machine answered, and the failure is the browser's to say.
   */
  caught: (err: unknown) => boolean;
  /** The machine answered a read: what its earlier failures said is over. */
  answered: () => void;
}

export function useMachineReach(
  machineId: string | null,
  covered: boolean,
  onBack: () => void,
): MachineReach {
  const machines = useMachines();
  const listed = machineId !== null && listedAway(machines.state, machines.settled, machineId);
  /** A read that never reached the machine, and why; kept with the machine it is about. */
  const [failed, setFailed] = useState<{ machineId: string; reason: StoppedReason } | null>(null);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  const back = useCallback(() => {
    setFailed(null);
    onBackRef.current();
  }, []);

  // Held by the account or by a cover over the browser, then by neither: it is back. The same
  // machine only — a browser moved to another machine starts with nothing to say.
  const held = listed || covered;
  const was = useRef({ machineId, held });
  useEffect(() => {
    const before = was.current;
    was.current = { machineId, held };
    if (machineId !== null && before.machineId === machineId && before.held && !held) back();
  }, [machineId, held, back]);

  const caught = useCallback(
    (err: unknown): boolean => {
      if (machineId === null) return false;
      const reason = outOfReach(err);
      if (reason === null) return false;
      setFailed({ machineId, reason });
      return true;
    },
    [machineId],
  );

  const answered = useCallback(() => {
    setFailed((f) => (f === null ? f : null));
  }, []);

  if (machineId === null) return { reading: null, caught, answered };
  const entry = machines.state?.machines.find((m) => !m.local && m.machineId === machineId);
  const alias = entry?.alias ?? machineId;
  const own = failed?.machineId === machineId ? failed.reason : null;
  const reading: MachineCoverReading | null = listed
    ? {
        alias,
        connected: false,
        away: machineAway(machines.state, machines.settled, machineId),
        stopped: null,
        cached: false,
      }
    : own !== null
      ? {
          alias,
          connected: false,
          away: null,
          // One attempt: the browser reads again, and an answer ends the wait.
          stopped: { reason: own, onRetry: back },
          cached: false,
        }
      : null;
  return { reading, caught, answered };
}
