/**
 * The first-run notice of the desktop app's window: on an install that holds no conversation yet,
 * an admin is offered to restore from a backup, until one dismisses it. The dismissal is kept in
 * the server's settings, so it holds for every admin and every window of this install.
 */
import { existingRoot } from "../restore/plan.js";

/** The server setting that records when the first-run notice was dismissed. */
export const FIRST_RUN_DISMISSED_KEY = "backup:first-run-dismissed";

/** The part of the server's settings this reads and writes. */
export interface FirstRunSettings {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

/** Whether the data root at `root` holds no conversation yet: a restore would replace nothing. */
export async function holdsNoConversation(root: string): Promise<boolean> {
  return (await existingRoot(root)) !== "in_use";
}

export function firstRunDismissed(settings: FirstRunSettings): boolean {
  const at = settings.get(FIRST_RUN_DISMISSED_KEY);
  return at !== null && at !== "";
}

export function dismissFirstRun(settings: FirstRunSettings, at: Date): void {
  if (!firstRunDismissed(settings)) settings.set(FIRST_RUN_DISMISSED_KEY, at.toISOString());
}
