/**
 * The app's version, written into a backup's manifest and compared with a backup's when it is
 * restored: the plugin's own, since a preinstalled plugin moves with the harness (release prep
 * raises its package.json to the release's version, scripts/lib/own-version-plugins.mjs). Core's
 * `VERSION` would bring the SDK's root entry into whatever bundles this.
 */
import pkg from "../package.json" with { type: "json" };

export const APP_VERSION: string = pkg.version;
