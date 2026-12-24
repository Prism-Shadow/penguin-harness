/**
 * What an Agent may do in a new conversation, in the four things a person asks about: the
 * workspace, the other files on the computer, the network, and running a command. Worked out from
 * what the server says a conversation starts with (`GET …/chat-defaults`), which is what it
 * enforces:
 *
 * - The file mode and the network level hold a conversation's commands, its file tools, its hook
 *   scripts and the MCP servers it starts. An MCP server reached over HTTP is not among them, nor
 *   is the browser, whose pages the server opens.
 * - Any file can be read, whatever the mode, except the hidden paths; the temporary folders stay
 *   writable unless an administrator closed them.
 * - What no sandbox backend here can enforce is refused: every command and every file, not only
 *   what the level leaves out.
 */
import type { ApprovalMode, SessionSandbox } from "@prismshadow/penguin-server/api";
import {
  firstUnavailableBackend,
  matchPreset,
  networkBlock,
  fsModeBlock,
  presetsOf,
  sandboxSwitchOff,
  type LevelBlock,
} from "@prismshadow/penguin-web/internal";

export type Preset = ReturnType<typeof presetsOf>[number];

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
const confines = (level: Pick<Start, "mode" | "network">) =>
  level.mode !== "danger-full-access" || level.network !== "open";

/** What the server says new conversations start with, before a Project's own ask mode. */
export function startOf(sandbox: SessionSandbox): Start {
  const { mode, network } = sandbox;
  const hidesPaths = sandbox.masksPaths === true;
  return {
    mode,
    network,
    approval: sandbox.defaultApprovalMode ?? "allow-all",
    hidesPaths,
    closedTemp: sandbox.closedTemp === true,
    // A server too old to say is judged by the levels it reports.
    refused:
      sandbox.refusesCommands === true ||
      startBlock(sandbox, { mode, network }, hidesPaths) !== null,
  };
}

/** What new conversations would start with, were `preset` the default. */
export function startWith(
  sandbox: SessionSandbox,
  preset: Preset,
  extras: Pick<Start, "hidesPaths" | "closedTemp">,
): Start {
  const { mode, network, approvalMode: approval } = preset;
  const held = confines(preset);
  return {
    mode,
    network,
    approval,
    hidesPaths: held && extras.hidesPaths,
    closedTemp: held && mode !== "danger-full-access" && extras.closedTemp,
    refused: startBlock(sandbox, preset, extras.hidesPaths) !== null,
  };
}

/** Why nothing here could enforce a start, or null when it runs. */
export function startBlock(
  sandbox: SessionSandbox,
  level: Pick<Start, "mode" | "network">,
  hidesPaths: boolean,
): LevelBlock | null {
  if (!confines(level)) return null;
  // Whatever confines needs a backend that is there: full access with the network cut too.
  const mounted = fsModeBlock(sandbox, "read-only");
  if (mounted !== null) return mounted;
  if (hidesPaths && sandbox.maskPathsSupported === false) return "mask-unsupported";
  return networkBlock(sandbox, level.network);
}

export type AreaKey = "workspace" | "computer" | "network" | "run";
/**
 * How open an area is: at will beyond the workspace (`wide`), at will, by looking only, only after
 * asking, or not at all.
 */
export type Openness = "wide" | "free" | "look" | "asks" | "closed";
/** The words for an area (`T.says`). */
export type Says =
  | "write"
  | "writeAsksChanges"
  | "writeAsks"
  | "look"
  | "lookAsks"
  | "filesClosed"
  | "online"
  | "onlineAsks"
  | "local"
  | "offline"
  | "networkClosed"
  | "runs"
  | "runAsks"
  | "runClosed";
/** What else is true, in smaller words under the four (`T.also`). */
export type Also = "temp" | "hidden" | "policy" | "mcp" | "mcpAndBrowser";

export interface Area {
  key: AreaKey;
  open: Openness;
  says: Says;
}

export interface Areas {
  areas: Area[];
  also: Also[];
}

/** A folder's openness: written at will, after asking, or only read. */
function files(writable: boolean, approval: ApprovalMode): Pick<Area, "open" | "says"> {
  if (!writable) {
    return approval === "always-ask"
      ? { open: "asks", says: "lookAsks" }
      : { open: "look", says: "look" };
  }
  if (approval === "always-ask") return { open: "asks", says: "writeAsks" };
  if (approval === "read-only") return { open: "asks", says: "writeAsksChanges" };
  return { open: "free", says: "write" };
}

export function areasOf(start: Start): Areas {
  const { mode, network, approval } = start;
  if (start.refused || approval === "deny-all") {
    return {
      areas: [
        { key: "workspace", open: "closed", says: "filesClosed" },
        { key: "computer", open: "closed", says: "filesClosed" },
        { key: "network", open: "closed", says: "networkClosed" },
        { key: "run", open: "closed", says: "runClosed" },
      ],
      also: [],
    };
  }
  const everywhere = mode === "danger-full-access";
  const asks = approval === "always-ask";
  const computer = files(everywhere, approval);
  const online: Pick<Area, "open" | "says"> =
    network === "none"
      ? { open: "closed", says: "offline" }
      : network === "local"
        ? { open: "look", says: "local" }
        : { open: asks ? "asks" : "free", says: asks ? "onlineAsks" : "online" };
  return {
    areas: [
      { key: "workspace", ...files(mode !== "read-only", approval) },
      { key: "computer", ...computer, ...(computer.open === "free" ? { open: "wide" } : {}) },
      { key: "network", ...online },
      // A command nobody is asked about reaches as far as the files it may change.
      approval === "allow-all"
        ? { key: "run", open: everywhere ? "wide" : "free", says: "runs" }
        : { key: "run", open: "asks", says: "runAsks" },
    ],
    also: [
      ...(everywhere || start.closedTemp ? [] : (["temp"] as const)),
      ...(start.hidesPaths ? (["hidden"] as const) : []),
      ...(network === "none" ? (["mcp"] as const) : []),
      ...(network === "local" ? (["mcpAndBrowser"] as const) : []),
      ...(approval === "allow-all" ? (["policy"] as const) : []),
    ],
  };
}

/** A start in one line (`T.short`), under its card's name. */
export type Short = "nothing" | "asks" | "asksChanges" | "everywhere" | "workspace" | "look";

export function shortOf({ mode, approval }: Pick<Start, "mode" | "approval">): Short {
  if (approval === "deny-all") return "nothing";
  if (approval === "always-ask") return "asks";
  if (approval === "read-only") return "asksChanges";
  if (mode === "danger-full-access") return "everywhere";
  return mode === "workspace-write" ? "workspace" : "look";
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

/**
 * The preset new conversations start from: the stored default while the sandbox is on (`stored`,
 * else the row that matches what the server reports), and with it off the row that does the same,
 * full access without asking. Null when no row is what they start with.
 */
export function chosenPreset(sandbox: SessionSandbox, stored?: string): Preset | null {
  const presets = presetsOf(sandbox);
  const start = startOf(sandbox);
  if (stored !== undefined && !sandboxSwitchOff(sandbox)) {
    const row = presets.find((p) => p.id === stored);
    if (row !== undefined) return row;
  }
  return matchPreset(presets, start.approval, start);
}

/** The presets offered as cards: the pinned ones in the table's order, and the chosen one. */
export function cardPresets(sandbox: SessionSandbox, chosen: Preset | null): Preset[] {
  return presetsOf(sandbox).filter((p) => p.enabled || p.id === chosen?.id);
}

/** Why a card can't be chosen: a missing backend is no reason, choosing it offers to install one. */
export function cardBlock(
  sandbox: SessionSandbox,
  preset: Preset,
  hidesPaths: boolean,
): Exclude<LevelBlock, "no-backend"> | null {
  const block = startBlock(sandbox, preset, hidesPaths);
  return block === "no-backend" ? null : block;
}

/** Why every command is refused, for the page's warning. */
export function refusal(
  sandbox: SessionSandbox,
): { why: "none" } | { why: "failed"; name: string; reason: string } | { why: "short" } {
  if (sandbox.confinementSupported !== false) return { why: "short" };
  const failed = firstUnavailableBackend(sandbox);
  return failed === null ? { why: "none" } : { why: "failed", ...failed };
}
