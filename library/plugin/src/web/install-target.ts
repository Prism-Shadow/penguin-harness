/** The Agents a library plugin can go on, as the market's rows and dialogs name them. */
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import { S, agentDisplayName } from "@prismshadow/penguin-web/internal";

/**
 * An Agent of this server or a machine's own. `key` is what the page's install map and a usage's
 * lists name it by (lib/agent-location.ts `agentKey`), so two machines' `default_agent`s are two.
 */
export interface InstallTarget {
  key: string;
  agent: AgentSummary;
  /** The machine the Agent lives on, where installing on it runs; null for this server. */
  machine: InstallMachine | null;
}

export interface InstallMachine {
  machineId: string;
  /** Its ssh alias, written after the Agent's name. */
  label: string;
  /** Connected, and its list answered in this page load. Absent reads as live. */
  live?: boolean;
  /** Why it is not live; null while a connected machine's first answer is awaited. */
  reason?: string | null;
}

/** The target's name, its machine after it; with `tellTwins`, its id where another shares it. */
export function targetName(
  targets: readonly InstallTarget[],
  key: string,
  tellTwins = false,
): string {
  const target = targets.find((t) => t.key === key);
  if (target === undefined) return key;
  const { agent, machine } = target;
  const name = agentDisplayName(agent);
  const twin =
    tellTwins &&
    targets.some(
      (t) =>
        t !== target &&
        t.machine?.machineId === machine?.machineId &&
        agentDisplayName(t.agent) === name,
    );
  const label = twin ? `${name} (${agent.agentId})` : name;
  return machine === null ? label : S.plugins.onMachine(label, machine.label);
}

/** Where an install on these targets runs commands: the one machine they share, or this server. */
export function sharedMachine(
  targets: readonly InstallTarget[],
  keys: readonly string[],
): string | undefined {
  const labels = new Set(
    keys.map((key) => targets.find((t) => t.key === key)?.machine?.label ?? null),
  );
  const [only] = labels;
  return labels.size === 1 ? (only ?? undefined) : undefined;
}

/** Why the target cannot be acted on right now, or null when it can. */
export function heldReason(
  { key, machine }: InstallTarget,
  unknown: ReadonlySet<string> | undefined,
  failed: ReadonlyMap<string, string> | undefined,
): string | null {
  if (machine?.live === false) return machine.reason ?? S.plugins.waitingFor(machine.label);
  if (unknown?.has(key) !== true) return null;
  return (
    failed?.get(key) ?? (machine === null ? S.common.loading : S.plugins.waitingFor(machine.label))
  );
}
