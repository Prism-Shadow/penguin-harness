/**
 * What an Agent may do in a new conversation, in questions a person can answer with yes or no: read
 * and change files, in the workspace and elsewhere, go online, run a command. Worked out from what the server says a conversation starts with (`GET …/chat-defaults`), which is what it
 * enforces:
 *
 * - The file mode and the network level hold a conversation's commands, its file tools, its hook
 *   scripts and the MCP servers it starts. An MCP server reached over HTTP is not among them, nor
 *   is the browser, whose pages the server opens.
 * - Any file can be read, whatever the mode, except the hidden paths; the temporary folders stay
 *   writable unless an administrator closed them.
 * - What no sandbox backend here can enforce is refused: every command and every file, not only
 *   what the level leaves out.
 *
 * It needs nothing of the app, so that a server test holds each answer against the code that
 * decides (packages/server/test/agent-permissions.test.ts).
 */
import type { ApprovalMode, SessionSandbox } from "@prismshadow/penguin-server/api";

/** What a new conversation starts with. */
export interface Start {
  mode: SessionSandbox["mode"];
  network: SessionSandbox["network"];
  approval: ApprovalMode;
  /** Some paths are hidden from it. */
  hidesPaths: boolean;
  /** The temporary folders are closed too. */
  closedTemp: boolean;
  /** Nothing here can enforce it: each command and file is refused. */
  refused: boolean;
}

/** Full access with an open network confines nothing: the hidden paths don't hold it either. */
export const confines = (level: Pick<Start, "mode" | "network">) =>
  level.mode !== "danger-full-access" || level.network !== "open";

/** What a person can ask about, each with a yes, a no, or that it asks first. */
export type PermissionKey =
  | "readWorkspace"
  | "changeWorkspace"
  | "readComputer"
  | "changeComputer"
  | "online"
  | "local"
  | "run";
export type Answer = "yes" | "no" | "ask";
export type Permissions = Readonly<Record<PermissionKey, Answer>>;

/**
 * What a start answers to each of them. It is what the permission means: that nothing here can hold
 * it yet, so that all is refused, is for the page to say beside it.
 */
export function permissionsOf({
  mode,
  network,
  approval,
}: Pick<Start, "mode" | "network" | "approval">): Permissions {
  /** Reads, a web address among them, pass unasked in every mode but always-ask. */
  const read: Answer = approval === "always-ask" ? "ask" : "yes";
  const act: Answer = approval === "allow-all" ? "yes" : "ask";
  const closed = approval === "deny-all";
  const when = (open: boolean, answer: Answer): Answer => (closed || !open ? "no" : answer);
  return {
    readWorkspace: when(true, read),
    changeWorkspace: when(mode !== "read-only", act),
    readComputer: when(true, read),
    changeComputer: when(mode === "danger-full-access", act),
    online: when(network === "open", read),
    local: when(network !== "none", read),
    run: when(true, act),
  };
}

const KEYS: readonly PermissionKey[] = [
  "readWorkspace",
  "changeWorkspace",
  "readComputer",
  "changeComputer",
  "online",
  "local",
  "run",
];

/** The rows a list needs: this computer's own addresses only where a column tells them apart. */
export function permissionKeys(columns: readonly Permissions[]): PermissionKey[] {
  return KEYS.filter((key) => key !== "local" || columns.some((may) => may.local !== may.online));
}

/** What the answers leave out, a line each under the list (`T.also`). */
export type Also = "commands" | "commandsTemp" | "hidden" | "mcp" | "mcpAndBrowser" | "policy";

/** The lines a list of these starts needs: each only where one of its columns calls for it. */
export function alsoOf(starts: readonly Start[]): Also[] {
  const open = starts.filter((s) => s.approval !== "deny-all");
  const held = open.filter((s) => s.mode !== "danger-full-access");
  return [
    ...(held.length === 0
      ? []
      : held.some((s) => !s.closedTemp)
        ? (["commandsTemp"] as const)
        : (["commands"] as const)),
    ...(open.some((s) => s.hidesPaths) ? (["hidden"] as const) : []),
    ...(open.some((s) => s.network === "none") ? (["mcp"] as const) : []),
    ...(open.some((s) => s.network === "local") ? (["mcpAndBrowser"] as const) : []),
    ...(open.some((s) => s.approval === "allow-all") ? (["policy"] as const) : []),
  ];
}

/** What a new default lets through that the old one held. */
export type Loosened = "files" | "network" | "asks" | "hidden";

const MODES: readonly Start["mode"][] = ["read-only", "workspace-write", "danger-full-access"];
const NETWORKS: readonly Start["network"][] = ["none", "local", "open"];
const APPROVALS: readonly ApprovalMode[] = ["deny-all", "always-ask", "read-only", "allow-all"];

export function loosened(from: Start, to: Start): Loosened[] {
  const more = <V>(order: readonly V[], a: V, b: V) => order.indexOf(b) > order.indexOf(a);
  return [
    ...(more(MODES, from.mode, to.mode) ? (["files"] as const) : []),
    ...(more(NETWORKS, from.network, to.network) ? (["network"] as const) : []),
    ...(more(APPROVALS, from.approval, to.approval) ? (["asks"] as const) : []),
    ...(from.hidesPaths && !to.hidesPaths ? (["hidden"] as const) : []),
  ];
}
