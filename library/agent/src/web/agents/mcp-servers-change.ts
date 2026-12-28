/**
 * One change to an Agent's list of MCP servers, made to the list as it is at that moment. The
 * list is written as a whole, and another window, a plugin or a person with an editor may have
 * changed it since this one read it: what they did is kept, and an entry they changed is not
 * overwritten. No UI here; whoever calls says what a refusal means.
 */
import type { MCPServerConfig } from "@prismshadow/penguin-core/interfaces";
import { canonicalJson } from "../../canonical-json";

/** `was` is the entry as the person saw it when they started to edit or remove it. */
export type McpServerChange =
  | { kind: "add"; server: MCPServerConfig }
  | { kind: "replace"; was: MCPServerConfig; server: MCPServerConfig }
  | { kind: "remove"; was: MCPServerConfig };

/** Why a change no longer fits the list; nothing is written then. */
export type McpChangeRefusal =
  /** The entry to replace was removed elsewhere. */
  | "gone"
  /** The entry was changed elsewhere. */
  | "changed"
  /** Another entry has the new name. */
  | "name_taken";

export type McpChangeResult =
  /** `isDone`: the list held the change already, as after a save whose answer was lost. */
  | { ok: true; servers: MCPServerConfig[]; isDone?: true }
  | { ok: false; refusal: McpChangeRefusal };

/** The list with the change made, every other entry as it is and where it is. */
export function applyMcpChange(
  servers: readonly MCPServerConfig[],
  change: McpServerChange,
): McpChangeResult {
  const find = (wanted: MCPServerConfig) => {
    const same = canonicalJson(wanted);
    return servers.findIndex((entry) => canonicalJson(entry) === same);
  };
  const at = change.kind === "add" ? -1 : find(change.was);
  if (at === -1) {
    const isThere =
      change.kind !== "add" && servers.some((entry) => entry.name === change.was.name);
    if (change.kind === "remove" ? !isThere : find(change.server) !== -1) {
      return { ok: true, servers: [...servers], isDone: true };
    }
    if (change.kind !== "add") return { ok: false, refusal: isThere ? "changed" : "gone" };
  }
  if (change.kind === "remove") return { ok: true, servers: servers.filter((_, i) => i !== at) };
  const { server } = change;
  if (servers.some((entry, i) => i !== at && entry.name === server.name)) {
    return { ok: false, refusal: "name_taken" };
  }
  return {
    ok: true,
    servers:
      change.kind === "add"
        ? [...servers, server]
        : servers.map((entry, i) => (i === at ? server : entry)),
  };
}

/** Where the list is kept. */
export interface McpServerList {
  read(): Promise<MCPServerConfig[]>;
  /**
   * Replaces the list and answers it as stored; null, and nothing written, when it is not `was`
   * any more.
   */
  write(servers: MCPServerConfig[], was: MCPServerConfig[]): Promise<MCPServerConfig[] | null>;
}

/** How often a list that changes under the write is read again. */
const ATTEMPTS = 5;

/**
 * Reads the list, makes the change and writes it. `servers` is the list as it is afterwards, also
 * where the change was refused. Null: the list changed under every attempt. Rejects with what
 * reading or writing failed with.
 */
export async function saveMcpChange(
  list: McpServerList,
  change: McpServerChange,
): Promise<{ servers: MCPServerConfig[]; refusal?: McpChangeRefusal } | null> {
  for (let i = 0; i < ATTEMPTS; i++) {
    const servers = await list.read();
    const changed = applyMcpChange(servers, change);
    if (!changed.ok) return { servers, refusal: changed.refusal };
    if (changed.isDone) return { servers };
    const stored = await list.write(changed.servers, servers);
    if (stored !== null) return { servers: stored };
  }
  return null;
}
