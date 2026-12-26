/**
 * A market row's one action, by the plugin's state (06 「插件库页」, 2026-12-08) — the app store's
 * rule: what is not installed offers Install, what is installed offers Open.
 *
 * - **pending**: this server has not said yet what its Agents (or, for a module, its tables) hold.
 *   The row shows a placeholder rather than Install, which the first answer might overturn.
 * - **busy**: the plugin is being installed, on the server or on an Agent; the action says its step
 *   and reopens the guide to watch it.
 * - **open**: a plugin with something for Agents that at least one Agent carries whole. The card
 *   offers Open only while one of those Agents can be reached, else the installed mark.
 * - **installed**: a plugin of server modules alone, running here: nothing to open, a quiet mark.
 * - **install**: everything else; it opens the install guide. `held` is why it cannot — a member
 *   facing a plugin of server modules alone that only an admin can put on the server.
 */
export type MarketAction =
  | { kind: "pending" }
  | { kind: "busy" }
  | { kind: "open" }
  | { kind: "installed" }
  | { kind: "install"; held: boolean };

export interface MarketActionInputs {
  /** The row's state is not known yet. */
  pending: boolean;
  /** The plugin is being installed, on the server or on an Agent. */
  busy: boolean;
  /** The plugin has Skills, hooks, MCP servers or workbenches for Agents. */
  agentContent: boolean;
  /** How many Agents carry the whole plugin. */
  usedBy: number;
  /** Its server module is listed for this Project and running (or starting). */
  moduleRunning: boolean;
  /** Installing needs an admin and the reader is not one, with nothing for Agents meanwhile. */
  memberHeld: boolean;
}

export function marketAction(inputs: MarketActionInputs): MarketAction {
  if (inputs.busy) return { kind: "busy" };
  if (inputs.pending) return { kind: "pending" };
  if (inputs.agentContent) {
    return inputs.usedBy > 0 ? { kind: "open" } : { kind: "install", held: false };
  }
  if (inputs.moduleRunning) return { kind: "installed" };
  return { kind: "install", held: inputs.memberHeld };
}
