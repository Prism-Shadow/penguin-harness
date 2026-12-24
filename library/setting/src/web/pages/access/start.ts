/**
 * What a new conversation starts with, read from the server's report (`GET …/chat-defaults`), and
 * the presets one can choose for it: which is in use, which this machine can't hold, and why
 * everything is refused when it is.
 */
import type { SessionSandbox } from "@prismshadow/penguin-server/api";
import {
  firstUnavailableBackend,
  fsModeBlock,
  matchPreset,
  networkBlock,
  presetsOf,
  sandboxSwitchOff,
  type LevelBlock,
} from "@prismshadow/penguin-web/internal";
import { confines, type Start } from "./permissions";

export type Preset = ReturnType<typeof presetsOf>[number];

/** The machine's hidden paths and closed temporary folders, which every confining preset keeps. */
export type Extras = Pick<Start, "hidesPaths" | "closedTemp">;

/** The WSL backend, as the server names the backends in use. */
const WSL = "penguin-wsl";
const inWsl = (sandbox: SessionSandbox) => sandbox.backendsInUse?.includes(WSL) === true;

/** Why a preset can't be held here: the composer's reasons, and those only a default has. */
export type StartBlock = LevelBlock | "temp-unsupported" | "short";

/** What the server says new conversations start with, before a Project's own ask mode. */
export function startOf(sandbox: SessionSandbox): Start {
  const { mode, network } = sandbox;
  const hidesPaths = sandbox.masksPaths === true;
  const closedTemp = sandbox.closedTemp === true;
  return {
    mode,
    network,
    approval: sandbox.defaultApprovalMode ?? "allow-all",
    hidesPaths,
    closedTemp,
    // A server too old to say is judged by the levels it reports.
    refused:
      sandbox.refusesCommands === true ||
      startBlock(sandbox, { mode, network }, { hidesPaths, closedTemp }) !== null,
    wsl: inWsl(sandbox),
  };
}

/** What new conversations would start with, were `preset` the default. */
export function startWith(
  sandbox: SessionSandbox,
  preset: Pick<Preset, "mode" | "network" | "approvalMode">,
  extras: Extras,
): Start {
  const { mode, network, approvalMode: approval } = preset;
  const held = confines(preset);
  return {
    mode,
    network,
    approval,
    hidesPaths: held && extras.hidesPaths,
    closedTemp: held && mode !== "danger-full-access" && extras.closedTemp,
    refused: startBlock(sandbox, preset, extras) !== null,
    wsl: inWsl(sandbox),
  };
}

/**
 * The preset `id` once the table is saved with `presets` (as a Save sends it: the declared rows'
 * cells, and the added rows under a key of their own), or as it stands. Null when no row has it.
 */
export function rowOf(
  sandbox: SessionSandbox,
  id: unknown,
  presets: unknown,
): Pick<Preset, "mode" | "network" | "approvalMode"> | null {
  if (typeof id !== "string") return null;
  type Rows = Record<string, Pick<Preset, "mode" | "network" | "approvalMode"> | undefined>;
  const table = presets as (Rows & { $added?: Rows }) | undefined;
  return table?.[id] ?? table?.$added?.[id] ?? presetsOf(sandbox).find((p) => p.id === id) ?? null;
}

/** Why nothing here could enforce a start, or null when it runs. */
export function startBlock(
  sandbox: SessionSandbox,
  level: Pick<Start, "mode" | "network">,
  { hidesPaths, closedTemp }: Extras,
): StartBlock | null {
  if (!confines(level)) return null;
  // Whatever confines needs a backend that is there: full access with the network cut too.
  const mounted = fsModeBlock(sandbox, "read-only");
  if (mounted !== null) return mounted;
  if (hidesPaths && sandbox.maskPathsSupported === false) return "mask-unsupported";
  // Full access has no closed folder: the network alone is held there.
  if (closedTemp && level.mode !== "danger-full-access" && sandbox.closedTempSupported === false)
    return "temp-unsupported";
  return networkBlock(sandbox, level.network);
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

/** Why a preset can't be chosen: a missing backend is no reason, the warning offers to install one. */
export function cardBlock(
  sandbox: SessionSandbox,
  preset: Preset,
  extras: Extras,
): Exclude<StartBlock, "no-backend"> | null {
  const block = startBlock(sandbox, preset, extras);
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
