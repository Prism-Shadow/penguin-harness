/**
 * The machines account as the app's module publishes it, for a test that mounts a consumer by
 * hand: one reading goes to two stores, exactly as MachinesProvider publishes it.
 *
 * - The raw answer into the machines domain's own store (machines-account.tsx) — what the
 *   machine's covers, standings and away-words read (`useMachines`).
 * - Its projection into the servers seam (state/servers.tsx) — what every other surface reads
 *   (`useServers`), under the scope a consumer sees outside the app's providers: no user, no
 *   Project, which is what `useAuthIfAny`/`useProjectIfAny` return there.
 */
import type { MachinesResponse } from "@prismshadow/penguin-server/api";
import {
  fleetMachines,
  publishMachinesAccount,
  type MachinesAccount,
} from "@prismshadow/penguin-library-machine/web";
import {
  publishServersAccount,
  type FleetScope,
  type ServersAccount,
} from "../../src/state/servers";

/** The scope a consumer reads under when no provider wraps it (a test mounting by hand). */
export const TEST_FLEET_SCOPE: FleetScope = { userId: null, projectId: null };

/** The raw answer, as the machines domain's store holds it, with nothing to refresh by. */
function rawAccount(
  state: MachinesResponse | null,
  settled: boolean,
  error: MachinesAccount["error"],
): MachinesAccount {
  return {
    state,
    settled,
    listRead: settled,
    error,
    refresh: async () => {},
    accept: () => {},
  };
}

/** The projection, as the servers seam holds it for the same answer. */
export function fleetAccount(
  state: MachinesResponse | null,
  settled: boolean,
  error: ServersAccount["error"] = null,
): ServersAccount {
  return {
    machines: fleetMachines(state, settled),
    settled,
    listRead: settled,
    error,
    refresh: async () => {},
  };
}

/** Publishes one reading to both stores, as the machines module would. */
export function publishFleet(
  state: MachinesResponse | null,
  settled: boolean,
  error: ServersAccount["error"] = null,
): void {
  publishMachinesAccount(rawAccount(state, settled, error), TEST_FLEET_SCOPE);
  publishServersAccount(fleetAccount(state, settled, error), TEST_FLEET_SCOPE);
}

/**
 * Clears both stores — the account nothing has read: empty, waiting, no error. The state an
 * unmounted provider leaves behind, so a test's next mount starts from nothing.
 */
export function clearFleet(): void {
  publishFleet(null, false);
}
