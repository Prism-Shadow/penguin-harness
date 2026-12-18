/**
 * How plugin packages reach and leave the data root's prefix, as a node (PluginPackages), so a
 * test stands in for it instead of running npm: the routes reach the prefix only through this.
 *
 * Which installer runs is decided per operation, by whether this machine has npm right now
 * (install.ts locateNpm): npm found, npm handles registry operations and local unpacking (using
 * `.npmrc` and ambient npm settings for registry access), while published-index release assets
 * are fetched through the server's `fetch` (using the server's outbound proxy and trust/CA
 * settings) so downloads stream byte progress and verify sha512 before npm sees them. npm not found, a
 * package that needs nothing npm does is installed (and removed) without it
 * (direct-install.ts); one that does is refused with the reason and how to get npm. The node
 * keeps its name for the installer it uses wherever there is one.
 */
import { Component } from "@prismshadow/penguin-core/kernel";
import type { PluginPackages } from "./mechanisms.js";
import {
  checkFromRegistry,
  installChannel as installChannelWithoutNpm,
  installFiles as installFilesWithoutNpm,
  installFromRegistry,
  installTarball as installTarballWithoutNpm,
  removeWithoutNpm,
  type WithoutNpm,
} from "./direct-install.js";
import {
  checkPluginSource,
  installPluginChannel,
  installPluginFiles,
  installPluginSource,
  installPluginTarball,
  locateNpm,
  npm,
  removePluginPackage,
  type InstalledPackage,
  type InstallPublication,
  type NpmRun,
  type NpmSearch,
} from "./install.js";
import { npmFallback } from "./npm-mirror.js";
import type { IndexChannel } from "./registry.js";

/** What the installer runs against: npm when there is one, and the network otherwise. */
export interface PluginPackagesIo {
  /** Whether this machine has npm now, and where it was looked for if not. */
  locate: () => NpmSearch;
  /** The npm to run when `locate` finds one. */
  npm: NpmRun;
  /** The fetch an install without npm downloads through; the global one (and its proxy) by default. */
  fetch: () => typeof fetch;
}

const machine: PluginPackagesIo = {
  locate: locateNpm,
  npm,
  fetch: () => globalThis.fetch,
};

// A route and the installer it gets from the kernel may come from different bundles.
const forPublication = Symbol.for("@prismshadow/penguin-library-plugin#for-publication");
type SpecifierInstaller = Pick<PluginPackages, "install" | "installChannel">;

@Component({ key: "@prismshadow/penguin-server#NpmPluginPackages" })
export class NpmPluginPackages implements PluginPackages {
  constructor(
    private readonly io: PluginPackagesIo = machine,
    private readonly publication?: InstallPublication,
  ) {}

  /** Other installers have no separate download step. Protect their entire call. */
  static forInstall(packages: PluginPackages, publication: InstallPublication): SpecifierInstaller {
    const installer = packages as NpmPluginPackages;
    if (forPublication in installer) return installer[forPublication](publication);
    return {
      install: (root, spec, registry) =>
        publication.publish(() => packages.install(root, spec, registry)),
      installChannel: (root, channel, opts) =>
        publication.publish(() => packages.installChannel(root, channel, opts)),
    };
  }

  private [forPublication](publication: InstallPublication): SpecifierInstaller {
    return new NpmPluginPackages(this.io, publication);
  }

  /** The installer without npm, or null when npm is here and does the work. */
  private withoutNpm(extra: Partial<WithoutNpm> = {}): WithoutNpm | null {
    const search = this.io.locate();
    if (search.found) return null;
    return {
      fetch: this.io.fetch(),
      npmNotes: search.notes,
      publication: this.publication,
      ...extra,
    };
  }

  /**
   * Whether the registry has a name, asked before it is installed: `npm view` within a short
   * window (install.ts checkPluginSource); without npm, the registry's document, each address
   * within the same window (direct-install.ts checkFromRegistry).
   */
  check(root: string, spec: string): Promise<string | void> {
    const direct = this.withoutNpm();
    return direct === null
      ? checkPluginSource(root, spec, this.io.npm, npmFallback(spec, this.io.npm))
      : checkFromRegistry(spec, direct);
  }

  /** By name or by link (install.ts installPluginSource; without npm, by name only). */
  install(root: string, source: string, registry?: string): Promise<InstalledPackage> {
    const direct = this.withoutNpm();
    if (direct !== null) return installFromRegistry(root, source, direct);
    const install = () => installPluginSource(root, source, this.io.npm, registry);
    return this.publication ? this.publication.publish(install) : install();
  }

  /** An uploaded package's files (install.ts installPluginFiles). */
  installFiles(root: string, files: Record<string, Uint8Array>): Promise<InstalledPackage> {
    const direct = this.withoutNpm();
    const byPath = new Map(Object.entries(files));
    return direct === null
      ? installPluginFiles(root, byPath, this.io.npm)
      : installFilesWithoutNpm(root, byPath, direct);
  }

  /**
   * A verified package tarball on this machine, an offline archive: npm installs it
   * (install.ts installPluginTarball); without npm, it is placed directly
   * (direct-install.ts installTarball).
   */
  installTarball(root: string, file: string, name: string): Promise<InstalledPackage> {
    const direct = this.withoutNpm();
    return direct === null
      ? installPluginTarball(root, file, name, this.io.npm)
      : installTarballWithoutNpm(root, file, name, direct);
  }

  /** A version from the published index's release channel (install.ts installPluginChannel). */
  installChannel(
    root: string,
    channel: IndexChannel,
    opts: { onProgress?: (received: number, total: number | null) => void } = {},
  ): Promise<InstalledPackage> {
    const direct = this.withoutNpm({ onProgress: opts.onProgress });
    return direct === null
      ? installPluginChannel(root, channel, {
          publication: this.publication,
          npm: this.io.npm,
          fetch: this.io.fetch(),
          onProgress: opts.onProgress,
        })
      : installChannelWithoutNpm(root, channel, direct);
  }

  remove(root: string, name: string): Promise<void> {
    const direct = this.withoutNpm();
    return direct === null
      ? removePluginPackage(root, name, this.io.npm)
      : removeWithoutNpm(root, name);
  }
}
