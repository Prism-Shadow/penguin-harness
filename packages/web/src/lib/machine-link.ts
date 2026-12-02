/**
 * How a surface outside the Machines page words one machine's link: the resolved link the
 * servers seam publishes (state/servers.tsx) carries the judgement — this is only its sentences,
 * the new-chat composer's empty-answer words. The judgement itself (membership and link
 * derivation) lives in the machines domain, which publishes links resolved with the fleet.
 */
import type { MachineLink } from "@prismshadow/penguin-library-machine/web";
import { S } from "./strings";

export type { MachineLink };

/**
 * The new-chat composer's Agent picker while nothing is on offer: why, for a workspace on a
 * machine — the machine's state as the Machines page shows it, or that machine's own failure once
 * it is connected — and plain loading otherwise (`link` null: the workspace is on this server).
 */
export function remoteAgentsEmpty(link: MachineLink | null, failure: string | null): string {
  const c = S.machines.composer;
  switch (link) {
    case "reconnecting":
      return c.reconnecting;
    case "reconnectStopped":
      return c.reconnectStopped;
    case "signInRefused":
      return c.signInRefused;
    case "stopped":
      return c.stopped;
    case "notConnected":
      return c.notConnected;
    case "missing":
      return c.missing;
    case "connected":
      return failure === null ? S.common.loading : c.failed(failure);
    default:
      return S.common.loading;
  }
}
