/**
 * Where the machine a surface reads from stands, for a surface that keeps what it already showed
 * while the machine is out of reach (the Files panel, the folder browsers) — the reading the
 * machine's status (`MachineCover`) takes, decided from the machines account and from the typed
 * failures of the surface's own requests, never from an error's words.
 *
 * - The account lists the machine and reads it as away: away, and the status is the account's
 *   (the retry row, a job working on it, a stopped server).
 * - A request the surface sent never reached the machine (`outOfReach`): away too — the account
 *   may not have heard yet, and a person it lists no machines for has no account to read — with
 *   one Retry, which asks again.
 * - Back: the account reads the machine as connected again after reading it away. The surface is
 *   told (`onBack`) and reads afresh, and the status says so until a request is answered.
 *
 * Any answer from the machine, a refusal included, ends what its earlier failures said: a path
 * that is missing is the machine's own answer, and the surface says it as before. A surface on
 * this server (`machineId` null) has nothing to say here.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useMachines } from "../../state/machines";
import { listedAway, machineAway, outOfReach } from "./machine-away";
import type { StoppedReason } from "./machine-away";
import type { MachineCoverReading } from "./machine-cover";

export interface MachineReach {
  /** The machine's status for `MachineCover`; null while there is nothing to say. */
  reading: MachineCoverReading | null;
  /** Out of reach: what needs the machine waits, and what is on screen is from before. */
  away: boolean;
  /** The machine's alias (its id when nothing names it); null for this server. */
  alias: string | null;
  /**
   * Whether `err` says the request never reached the machine. When it does, the surface shows
   * the machine's status and says nothing of its own; otherwise the machine answered, and the
   * failure is the surface's to say.
   */
  caught: (err: unknown) => boolean;
  /** The machine answered a request: what its earlier failures said is over. */
  answered: () => void;
}

export function useMachineReach(machineId: string | null, onBack: () => void): MachineReach {
  const machines = useMachines();
  const listed = machineId !== null && listedAway(machines.state, machines.settled, machineId);
  /** A request that never reached the machine, and why; kept with the machine it is about. */
  const [failed, setFailed] = useState<{ machineId: string; reason: StoppedReason } | null>(null);
  /** The machine came back and the surface is reading afresh. */
  const [returning, setReturning] = useState<string | null>(null);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  const back = useCallback(() => onBackRef.current(), []);

  // The account reading the machine away and then not: it is back. The same machine only — a
  // surface moved to another machine starts with nothing to say.
  const was = useRef({ machineId, listed });
  useEffect(() => {
    const before = was.current;
    was.current = { machineId, listed };
    if (machineId === null || before.machineId !== machineId || !before.listed || listed) return;
    setFailed(null);
    setReturning(machineId);
    back();
  }, [machineId, listed, back]);

  const caught = useCallback(
    (err: unknown): boolean => {
      const reason = machineId === null ? null : outOfReach(err);
      if (reason === null || machineId === null) return false;
      setFailed({ machineId, reason });
      setReturning(null);
      return true;
    },
    [machineId],
  );

  const answered = useCallback(() => {
    setFailed((f) => (f === null ? f : null));
    setReturning((r) => (r === null ? r : null));
  }, []);

  if (machineId === null) {
    return { reading: null, away: false, alias: null, caught, answered };
  }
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
          // One attempt: the surface asks again, and an answer ends the wait.
          stopped: { reason: own, onRetry: back },
          cached: false,
        }
      : returning === machineId
        ? { alias, connected: true, away: null, stopped: null, cached: false }
        : null;
  return { reading, away: listed || own !== null, alias, caught, answered };
}
