/**
 * A row's one action, by the plugin's state. `pending`: the server has not said yet, and Install
 * might be overturned. `busy`: shows the step, and opens the guide to watch. `open`: an Agent
 * carries it whole. `installed`: nothing to open. `install`: anything else; `held` says why it
 * can't be.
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
