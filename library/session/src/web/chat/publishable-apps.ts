/**
 * The apps "Publish App" offers: one a person or an agent wrote here, whether it was written in
 * place or installed as a plugin linked from its author's directory. An app that came with a
 * plugin from the market is published already and is left out.
 */
import type { AppCenterShortcut } from "@prismshadow/penguin-library-workbench";

export function publishableApps(apps: readonly AppCenterShortcut[]): AppCenterShortcut[] {
  return apps.filter((app) => app.plugin === undefined || app.pluginLinked === true);
}
