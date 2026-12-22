/**
 * The one assembler behind `penguin version --json` and GET /api/version.
 *
 * The report has two halves that no single layer can produce. Core knows the artifact this
 * process is executing and nothing about data roots; the HMR store knows what harness was
 * pushed to a root and nothing about the process reading it. Joining them here — rather
 * than in each caller — is what makes "the CLI and the API report the same thing" a
 * structural fact instead of two spreads that have to be kept in step.
 *
 * It lives in the server package because that is where the harness.json format is owned
 * (see ./hmr/manifest.ts), and is exported as its own entry point so the CLI can reach it
 * without pulling in a server: the module graph here is core plus a `node:fs` read.
 */
import path from "node:path";
import { buildInfo } from "@prismshadow/penguin-core";
import type { VersionReport } from "@prismshadow/penguin-core";
import type { Hmr } from "./hmr/capabilities.js";
import { readHarnessInfo, readManifest } from "./hmr/manifest.js";

function relativeHmrPath(root: string, dir: string | null | undefined): string | null {
  if (typeof dir !== "string" || dir.length === 0) return null;
  const hmrDir = path.resolve(root, "hmr");
  const rel = path.relative(hmrDir, path.resolve(dir)).split(path.sep).join("/");
  if (rel === "" || rel === ".." || rel.startsWith("../") || path.isAbsolute(rel)) return null;
  return rel;
}

export type LiveVersionState = Pick<Hmr, "assetsDir" | "appPluginsDir">;

/**
 * The running build's identity plus the harness committed to `root`'s HMR store.
 *
 * Never throws: an unreadable or malformed store reports `harness: null`, which is also
 * what a root with nothing ever pushed to it reports. Version reporting degrades to fewer
 * facts, never to a failure.
 *
 * `harness.assets` preserves its public disk-committed meaning (`manifest.assets.dir`). When
 * `live` is passed by a running server (`HmrHost.assetsDir()` / `appPluginsDir()`) over a pushed
 * store (`harness !== null`), `loadedAssets` and `loadedAppPlugins` carry the process-loaded
 * pointers (`string | null`), distinct from `undefined` on offline CLI reports and older servers
 * that cannot report live loaded assets.
 */
export async function versionReport(root: string, live?: LiveVersionState): Promise<VersionReport> {
  const loadedAssets = live?.assetsDir();
  const loadedAppPlugins = live?.appPluginsDir?.();
  const [harness, manifest] = await Promise.all([readHarnessInfo(root), readManifest(root)]);
  const dir = manifest?.assets?.dir;
  return {
    ...buildInfo(),
    harness:
      harness === null
        ? null
        : { ...harness, assets: typeof dir === "string" && dir.length > 0 ? dir : null },
    ...(live !== undefined && harness !== null
      ? {
          loadedAssets: relativeHmrPath(root, loadedAssets),
          loadedAppPlugins: relativeHmrPath(root, loadedAppPlugins),
        }
      : {}),
  };
}
