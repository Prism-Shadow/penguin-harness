/**
 * When the Sandbox card offers to install sandbox backends: the switch was turned on, the machine
 * reports none for its OS and names packages, and nobody ticked "Don't ask again" for it in this
 * browser. That tick is about this person's prompts, so no server hears of it; storage that throws
 * reads as never ticked.
 */
import type { PluginConfigEntry } from "@prismshadow/penguin-library-plugin/types";

/** localStorage key: a JSON array of the machine keys whose prompt was dismissed for good. */
export const BACKEND_PROMPT_DISMISSED_KEY = "penguin.sandboxBackendPromptDismissed";

/**
 * The key for the server this page is served from, which has no machine id: the Plugins page's
 * machine-picker value for it too (a machine id is never this short).
 */
export const THIS_SERVER_KEY = "*";

/** The storage this reads and writes — localStorage, or a stub in tests. */
export type PromptStorage = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): PromptStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function dismissedIn(storage: PromptStorage | null): string[] {
  try {
    const raw = storage?.getItem(BACKEND_PROMPT_DISMISSED_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/** Whether "Don't ask again" was ticked for this machine in this browser. */
export function backendPromptDismissed(
  machine: string,
  storage: PromptStorage | null = defaultStorage(),
): boolean {
  return dismissedIn(storage).includes(machine);
}

/** Remembers "Don't ask again" for this machine; a storage that refuses the write is ignored. */
export function dismissBackendPrompt(
  machine: string,
  storage: PromptStorage | null = defaultStorage(),
): void {
  const list = dismissedIn(storage);
  if (list.includes(machine)) return;
  try {
    storage?.setItem(BACKEND_PROMPT_DISMISSED_KEY, JSON.stringify([...list, machine]));
  } catch {
    // Not remembered: the next switch-on asks again.
  }
}

/**
 * The packages to offer, installed together, when the switch is turned on for this entry on this
 * machine — or null when there is nothing to ask: a backend for the OS is installed, the OS has
 * no default, the server does not report it, or the prompt was dismissed for this machine.
 */
export function backendToOffer(
  entry: Pick<PluginConfigEntry, "backend">,
  machine: string,
  storage: PromptStorage | null = defaultStorage(),
): string[] | null {
  const missing = missingBackend(entry);
  return missing === null || backendPromptDismissed(machine, storage) ? null : missing;
}

/** The packages this system takes and has none of, or null: what a button that installs offers. */
export function missingBackend(entry: Pick<PluginConfigEntry, "backend">): string[] | null {
  const report = entry.backend;
  const recommended = recommendedOf(report?.recommended);
  return report === undefined || report.installed || recommended.length === 0 ? null : recommended;
}

/**
 * The report's packages as a list. TODO(recommended-string-compat): a remote machine running a
 * server from before the list form reports one package as a bare string, which spreading would
 * split into characters; remove once every machine runs a server with the list form.
 */
function recommendedOf(recommended: readonly string[] | string | undefined): string[] {
  if (recommended === undefined) return [];
  return typeof recommended === "string" ? [recommended] : [...recommended];
}
