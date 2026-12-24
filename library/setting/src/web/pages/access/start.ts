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
