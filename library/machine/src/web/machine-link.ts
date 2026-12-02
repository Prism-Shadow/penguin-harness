/**
 * How a surface outside the Machines page reads one machine by its own id: whether it can be
 * asked anything right now, and if not, why — derived from the one raw machines answer, here in
 * the machines domain. The app-wide surfaces read the same judgement resolved (the servers seam
 * publishes each machine's link with the list, `fleetMachines`); nothing outside this package
 * derives a machine's standing from the wire shape itself.
 */
import type { MachinesResponse } from "@prismshadow/penguin-server/api";

export type MachineLink =
  /** Connected, and nothing is being brought back: its API answers. */
  | "connected"
  /** The server is bringing it back: ask again once it is connected. */
  | "reconnecting"
  /** The server stopped bringing it back: a Retry on the Machines page starts again. */
  | "reconnectStopped"
  /** Its stored password was refused: nothing brings it back until its SSH settings change. */
  | "signInRefused"
  /** Installed, and its server stopped — or never connected since. */
  | "stopped"
  /** On the list with nothing installed there yet. */
  | "notConnected"
  /** Not on this Project's machine list at all: an id left from before, or not this user's to see. */
  | "missing"
  /** The list has not answered yet. */
  | "unknown";

export function machineLink(
  state: MachinesResponse | null,
  settled: boolean,
  machineId: string,
): MachineLink {
  if (state === null) return settled ? "missing" : "unknown";
  const machine = state.machines.find((entry) => !entry.local && entry.machineId === machineId);
  if (machine === undefined) return "missing";
  if (machine.reconnect?.waitsForPassword === true) return "signInRefused";
  if (machine.reconnect?.gaveUp !== undefined) return "reconnectStopped";
  if (machine.reconnect !== undefined) return "reconnecting";
  if (machine.connection !== null) return "connected";
  return machine.installed === null ? "notConnected" : "stopped";
}
