/**
 * Opens Settings in the shell's window, by address: the same in every UI language, and whatever the
 * window shows at that moment. A fresh instance starts under the "Connect a model provider first"
 * dialog, which keeps the sidebar out of reach; it belongs to the chat pages and goes with them.
 */
import type { HarnessInstance } from "./driver.js";

/** The pages of Settings, in sidebar order (`/settings/<page>`). */
export const SETTINGS_PAGES = [
  "appearance",
  "chat",
  "keyboard",
  "account",
  "access",
  "storage",
  "server",
  "general",
] as const;

/** A page of Settings, or the options of one plugin: `plugins/<package name>`. */
export type SettingsPage = (typeof SETTINGS_PAGES)[number] | `plugins/${string}`;

/**
 * Open Settings on `page`, or on the one it opens on by itself, and wait until the page's heading is
 * visible. The window loads anew, so what was typed and not saved is gone. Throws when Settings
 * has no such page: for a plugin, when it is not installed or has no options.
 */
export async function openSettings(
  { window }: Pick<HarnessInstance, "window">,
  { page }: { page?: SettingsPage } = {},
): Promise<void> {
  await window.goto(
    new URL(page === undefined ? "/settings" : `/settings/${page}`, window.url()).href,
  );
  // The options of a sandbox backend or the browser stand on Agent access: any page will do then.
  const shown =
    page === undefined || page.startsWith("plugins/")
      ? "[data-settings-page]"
      : `[data-settings-page="${page}"]`;
  const heading = window.locator(shown).getByRole("heading", { level: 1 }).first();
  await heading.waitFor({ state: "visible", timeout: 15_000 }).catch(() => {
    const at = new URL(window.url()).pathname;
    throw new Error(`openSettings: ${page ?? "Settings"} did not open; the window is at ${at}`);
  });
}
