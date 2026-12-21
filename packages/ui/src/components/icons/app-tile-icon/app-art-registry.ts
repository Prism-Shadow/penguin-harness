/**
 * The one registry of app icon artwork: an app's icon by its app id, a plugin's by its package
 * name. Every surface that draws an app or a plugin reads it here, so one app is one drawing on
 * the App Center's tile, the sidebar's round mark, the plugin market's row and card and an Agent's
 * plugin list; nothing else maps an app to colours or shapes.
 *
 * An app id is what the Web App names an app entry by: a session tool by its dock panel's kind
 * (`terminal`), a system app by its page key (`models`), a plugin's workbench by
 * `<plugin>/<workbench id>`, the plugin being the short name that installed it. A name the
 * registry does not know — a third party's app or plugin, one an Agent wrote — has no artwork
 * here, and its surface draws the default app icon (`DEFAULT_APP_ART`).
 */
import {
  AGENTS_ART,
  APP_CENTER_ART,
  BENCHMARK_ART,
  BROWSER_ART,
  IMAGES_ART,
  MACHINES_ART,
  MEMORY_ART,
  MODELS_ART,
  PLUGINS_ART,
  REMOTE_CONTROL_ART,
  SCHEDULES_ART,
  SLIDES_ART,
  STORAGE_ART,
  SUPPORT_ART,
  TASKS_ART,
  TERMINAL_ART,
  TRACE_ART,
  USAGE_ART,
  WORKSPACE_ART,
} from "./app-art-apps";
import { PLUGIN_ART } from "./app-art-plugins";
import type { AppArt } from "./app-art";

/** The artwork of every app entry we ship, by app id, in the order the App Center lists them. */
export const APP_ART: ReadonlyMap<string, AppArt> = new Map<string, AppArt>([
  // The session tools, in the dock's order.
  ["app-center", APP_CENTER_ART],
  ["agents", AGENTS_ART],
  ["terminal", TERMINAL_ART],
  ["workspace", WORKSPACE_ART],
  ["memory", MEMORY_ART],
  ["trace", TRACE_ART],
  ["world", REMOTE_CONTROL_ART],
  ["schedules", SCHEDULES_ART],
  ["builtin-browser", BROWSER_ART],
  // The system apps.
  ["models", MODELS_ART],
  ["plugins", PLUGINS_ART],
  ["machines", MACHINES_ART],
  ["usage", USAGE_ART],
  ["tasks", TASKS_ART],
  ["storage", STORAGE_ART],
  // The workbenches our plugins ship.
  ["use-bento-slides/slides", SLIDES_ART],
  ["multimodal-tools/images", IMAGES_ART],
  ["penguin-support/support", SUPPORT_ART],
  ["rsi-workbench/benchmark", BENCHMARK_ART],
]);

/** The scope our plugins are published under. */
const OWN_SCOPE = "@penguinharness/";

/** An app entry's artwork by its app id, or undefined for an app we do not ship. */
export function appArtOf(appId: string): AppArt | undefined {
  return APP_ART.get(appId);
}

/**
 * A plugin's artwork by its package name — scoped (`@penguinharness/goal`) or short (`goal`) — or
 * undefined for a plugin we do not ship. Another scope never matches, whatever its short name.
 */
export function pluginArtOf(name: string): AppArt | undefined {
  if (name.startsWith("@") && !name.startsWith(OWN_SCOPE)) return undefined;
  return PLUGIN_ART.get(name.startsWith(OWN_SCOPE) ? name.slice(OWN_SCOPE.length) : name);
}

/** Every plugin the registry draws, by short name: the gallery's contact sheet lists them. */
export function pluginArtNames(): readonly string[] {
  return [...PLUGIN_ART.keys()];
}
