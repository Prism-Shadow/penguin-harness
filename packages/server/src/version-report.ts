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
import { buildInfo } from "@prismshadow/penguin-core";
import type { VersionReport } from "@prismshadow/penguin-core";
import { harnessInfoOf, readManifest, sameStoreSelection, type Manifest } from "./hmr/manifest.js";

/**
 * The running build's identity plus the harness committed to `root`'s HMR store.
 *
 * Never throws: an unreadable or malformed store reports `harness: null`, which is also
 * what a root with nothing ever pushed to it reports. Version reporting degrades to fewer
 * facts, never to a failure.
 *
 * `harness.assets` is read here rather than by the mechanism's readHarnessInfo, which the
 * runtime layer owns: the report adds the pointer, the reader stays as it is.
 */
export async function versionReport(
  root: string,
  live?: Pick<VersionReport, "loadedAssets" | "resident"> & { manifest?: Manifest | null },
): Promise<VersionReport> {
  const disk = await readManifest(root);
  const { manifest, resident, loadedAssets } = live ?? {};
  // The CLI and older hosts have no live answer. Null means packaged; as in
  // HmrHost.restore, a CLI-only record names no platform or web to resume.
  const cliOnly = disk?.platform === undefined && disk?.web === undefined;
  const current = manifest === undefined || (manifest === null && cliOnly) ? disk : manifest;
  const harness = harnessInfoOf(current);
  const dir = current?.assets?.dir;
  const persisted =
    manifest !== undefined &&
    (disk === null ? manifest === null : sameStoreSelection(manifest, disk));
  return {
    ...buildInfo(),
    ...(resident ? { resident } : {}),
    ...(resident && manifest && !persisted && loadedAssets !== undefined
      ? { persisted: false }
      : {}),
    ...(persisted && loadedAssets !== undefined && (harness || resident) ? { loadedAssets } : {}),
    harness:
      harness === null
        ? null
        : { ...harness, assets: typeof dir === "string" && dir.length > 0 ? dir : null },
  };
}
