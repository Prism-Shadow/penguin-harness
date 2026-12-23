/**
 * What the shell keeps of the page's look for the next window: the Web App's light/dark choice and
 * where the centre of its top row is, which the traffic lights sit on. Pure path and file logic,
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
 * The last reports are kept in `userData/window-appearance` and `userData/window-row`, so a window
 * is built in the right appearance, with its lights in place, before its page has loaded. A missing
 * or unreadable file reads as "system" and as no centre, and a failed write is the caller's line in
 * the log.
 */
import fs from "node:fs";
import path from "node:path";
import { rowCenterValue, windowAppearanceValue, type WindowAppearance } from "./window-material.js";

/** File names, inside the app's userData directory. */
export const WINDOW_APPEARANCE_FILE = "window-appearance";
export const WINDOW_ROW_FILE = "window-row";

export function readWindowAppearance(userDataDir: string): WindowAppearance {
  return windowAppearanceValue(read(userDataDir, WINDOW_APPEARANCE_FILE)) ?? "system";
}

/** The top row's centre in CSS pixels from the window's top; undefined when none is known. */
export function readWindowRow(userDataDir: string): number | undefined {
  return rowCenterValue(Number(read(userDataDir, WINDOW_ROW_FILE))) ?? undefined;
}

function read(userDataDir: string, name: string): string {
  try {
    return fs.readFileSync(path.join(userDataDir, name), "utf8").trim();
  } catch {
    return "";
  }
}

/** Writes the choice. Throws on failure, as writeWindowRow does: the caller decides how to report it. */
export function writeWindowAppearance(userDataDir: string, appearance: WindowAppearance): void {
  write(userDataDir, WINDOW_APPEARANCE_FILE, appearance);
}

export function writeWindowRow(userDataDir: string, centerY: number): void {
  write(userDataDir, WINDOW_ROW_FILE, String(centerY));
}

function write(userDataDir: string, name: string, value: string): void {
  fs.mkdirSync(userDataDir, { recursive: true });
  const file = path.join(userDataDir, name);
  const staging = `${file}.tmp`;
  fs.writeFileSync(staging, `${value}\n`);
  try {
    fs.renameSync(staging, file);
  } catch (err) {
    fs.rmSync(staging, { force: true });
    throw err;
  }
}
