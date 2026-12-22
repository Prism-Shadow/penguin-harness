/**
 * The Web App's light/dark choice, as the shell keeps it for the window. Pure path and file logic,
 * no Electron imports (unit-tested). It reads files, so the preload must not reach it: what the
 * preload shares is in window-material.ts.
 *
 * macOS draws a window's material, its native menus and its scroll bars in the app's appearance,
 * which is Electron's `nativeTheme.themeSource`: "system" (the default) follows the system's
 * Light/Dark setting. The page's own mode lives in its localStorage, which the shell cannot read,
 * so the page reports it over the window bridge (window-material.ts) and the shell sets
 * `themeSource` from it. With "light" or "dark" the window, and the page's own
 * `prefers-color-scheme`, take that mode whatever the system's; with "system" both follow the
 * system, as the page does.
 *
 * The last report is kept in `userData/window-appearance` so the next launch builds its windows
 * in the right appearance before any page has loaded. A missing or unreadable file reads as
 * "system", and a failed write is the caller's line in the log.
 */
import fs from "node:fs";
import path from "node:path";
import { windowAppearanceValue, type WindowAppearance } from "./window-material.js";

/** File name, inside the app's userData directory. */
export const WINDOW_APPEARANCE_FILE = "window-appearance";

export function readWindowAppearance(userDataDir: string): WindowAppearance {
  try {
    const text = fs.readFileSync(path.join(userDataDir, WINDOW_APPEARANCE_FILE), "utf8");
    return windowAppearanceValue(text.trim()) ?? "system";
  } catch {
    return "system";
  }
}

/** Writes the choice. Throws on failure: the caller decides how to report it. */
export function writeWindowAppearance(userDataDir: string, appearance: WindowAppearance): void {
  fs.mkdirSync(userDataDir, { recursive: true });
  const file = path.join(userDataDir, WINDOW_APPEARANCE_FILE);
  const staging = `${file}.tmp`;
  fs.writeFileSync(staging, `${appearance}\n`);
  try {
    fs.renameSync(staging, file);
  } catch (err) {
    fs.rmSync(staging, { force: true });
    throw err;
  }
}
