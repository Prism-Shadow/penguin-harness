/**
 * The server's platform facts the plugin library package reads through ports, bound once here:
 * where a pushed bundle's assets are unpacked (hmr/asset-archives.ts), the platform's own
 * interface table (ifaces.json), and whether this process runs from a development checkout.
 * The startup fallback and each platform bundle call {@link ensurePluginPlatformPorts} before anything loads.
 */
import {
  bindPluginPlatformPorts,
  type PluginUninstallWorkbenches,
} from "@prismshadow/penguin-library-plugin/ports";
import { unpackedAssetsDir } from "../hmr/asset-archives.js";
import { profileFromEnv } from "@prismshadow/penguin-library-machine/profile";
import type { Workbenches } from "@prismshadow/penguin-library-workbench";
import type { WorkbenchFrameOrigin } from "@prismshadow/penguin-library-workbench/full";
import { WorkbenchNotFound } from "@prismshadow/penguin-library-workbench/errors";
import platformTable from "../ifaces.json" with { type: "json" };
import { Component, Use, type IfaceTable } from "@prismshadow/penguin-core/kernel";
import type { WorkbenchPlatformTable } from "@prismshadow/penguin-library-workbench/ports";
import { Config } from "../hmr/capabilities.js";
import { frameOrigin } from "../workbenches/frame-origin.js";

const ifaces = platformTable as unknown as IfaceTable;

@Component()
export class WorkbenchPlatformTableProvider implements WorkbenchPlatformTable {
  table(): IfaceTable {
    return ifaces;
  }
}

@Component()
export class WorkbenchFrameOriginProvider implements WorkbenchFrameOrigin {
  @Use() private readonly config!: Config;
  resolve(parentOrigin: string, partition: string): string | null {
    return frameOrigin(new URL(parentOrigin), partition, this.config);
  }
}

let bound = false;

/** Binds the plugin platform ports; safe to call again (it binds the same facts). */
export function ensurePluginPlatformPorts(): void {
  if (bound) return;
  bound = true;
  bindPluginPlatformPorts({
    unpackedAssetsDir,
    platformIfaceTable: ifaces,
    isDevProfile: () => profileFromEnv(process.env) === "dev",
  });
}

/** The workbench service behind the plugin routes' port: `notFound` tells its own 404 from a failure. */
export function pluginUninstallWorkbenches(
  workbenches: Pick<Workbenches, "remove">,
): PluginUninstallWorkbenches {
  return {
    remove: (projectId, agentId, workbenchId, options) =>
      workbenches.remove(projectId, agentId, workbenchId, undefined, options),
    notFound: (err) => err instanceof WorkbenchNotFound,
  };
}
