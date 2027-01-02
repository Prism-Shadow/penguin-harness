/**
 * Whether the app looks for releases on its own — on disk, and on the wire. Pure path, file,
 * environment and frame logic, no Electron imports (unit-tested).
 *
 * `userData/updates.json` holds one boolean, `autoCheck`: Settings › General's "Check for updates
 * automatically", relayed to the shell over the desktop link. `PENGUIN_UPDATE_CHECK=off` — the
 * server's own opt-out, under the same name — turns the automatic check off whatever the file
 * says. Off means the updater opens no connection on its own; a check the user asks for still runs.
 *
 * A missing or malformed file reads as on, and a failed write is the caller's line in the log.
 */
import fs from "node:fs";
import path from "node:path";
import type {
  DesktopUpdateAutoCheck,
  DesktopUpdateAutoCheckMessage,
} from "@prismshadow/penguin-library-setting/types";

/** Preference file name, inside the app's userData directory. */
export const UPDATE_PREFS_FILE = "updates.json";

/** What the switch is at: the environment's opt-out first, then the saved choice, then on. */
export function readAutoCheck(userDataDir: string, env: NodeJS.ProcessEnv): DesktopUpdateAutoCheck {
  if (env.PENGUIN_UPDATE_CHECK === "off") return "off-by-env";
  try {
    const saved: unknown = JSON.parse(
      fs.readFileSync(path.join(userDataDir, UPDATE_PREFS_FILE), "utf8"),
    );
    return (saved as { autoCheck?: unknown } | null)?.autoCheck === false ? "off" : "on";
  } catch {
    return "on";
  }
}

/** Saves the switch. Throws on failure: the caller decides how to report it. */
export function writeAutoCheck(userDataDir: string, enabled: boolean): void {
  fs.mkdirSync(userDataDir, { recursive: true });
  const file = path.join(userDataDir, UPDATE_PREFS_FILE);
  // Write-then-rename: a crash mid-write leaves the previous choice, not a truncated file that
  // would read as on.
  const staging = `${file}.tmp`;
  fs.writeFileSync(staging, `${JSON.stringify({ autoCheck: enabled }, null, 2)}\n`);
  fs.renameSync(staging, file);
}

/** Validates one server-relayed auto-check frame off the link; null when the frame is not one. */
export function parseAutoCheckCommand(data: unknown): boolean | null {
  if (typeof data !== "object" || data === null) return null;
  const msg = data as Partial<DesktopUpdateAutoCheckMessage>;
  return msg.type === "desktop-update-auto-check" && typeof msg.enabled === "boolean"
    ? msg.enabled
    : null;
}
