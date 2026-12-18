/**
 * Edits of one Project's plugin tables (the `[plugins]` key of `.project_config.toml`: the shared
 * table and each machine's own), shared by the administrator's installed-plugins routes and the
 * plugin-modules service (PRFC-0031).
 *
 * Every table edit waits for earlier edits to this Project, including a pending rollback.
 * An edit that changes what THIS server runs for the Project is a re-assembly change: read and
 * written inside the re-assembly's queue, so two edits never interleave, and undone — the tables
 * as they were — when the new tree fails to boot. An edit that only concerns other machines is
 * written as it is: re-assembling would rebuild the App for a tree that stays the same.
 *
 * An edit that would take a module behind a system app out of what this server runs for the
 * Project is refused whole, before anything is written: 409 `system_app_module_locked`
 * (plugin/system-app-modules.ts).
 */
import {
  effectivePluginTable,
  type PluginRequirement,
  type PluginTables,
} from "@prismshadow/penguin-core";
import type { ProjectConfigStore } from "@prismshadow/penguin-library-project";
import type { ReassemblyChange } from "./ports.js";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { withPluginTables } from "./plugin-writes.js";
import { PLUGINS_FILE } from "./loader.js";

export interface PluginTablesDeps {
  root: string;
  /** This server's own machine id: the `[plugins.<machineId>]` table that is its own. */
  machineId: string;
  projectConfig: Pick<ProjectConfigStore, "getPluginTables" | "setPluginTables">;
  /**
   * Writes the change and re-assembles the App on it. Answers whether the running tree is the
   * new one; false when its boot failed (the change is then undone and the previous App
   * restored) or when the runtime cannot re-assemble at all (the change stays written, for the
   * restart that will read it).
   */
  apply: (change: ReassemblyChange) => Promise<boolean>;
  /** Whether `pkg` is a module behind a system app on this server, which no edit may drop. */
  isLocked: (pkg: string) => Promise<boolean>;
}

export interface PluginTableEdits {
  /** The Project's tables; 400 `invalid_plugins_file` when its config will not parse. */
  tablesOf(projectId: string): Promise<PluginTables>;
  /** Writes `next` of the Project's tables; answers whether the App took it (always, when this server's tree is unchanged). */
  edit(projectId: string, next: (tables: PluginTables) => PluginTables): Promise<boolean>;
  /** Lists `name` in the Project's shared table, or — with `machineId` — in that machine's own. */
  list(
    projectId: string,
    name: string,
    requirement: PluginRequirement,
    machineId: string | null,
  ): Promise<boolean>;
}

export function pluginTableEdits(deps: PluginTablesDeps): PluginTableEdits {
  const tablesOf = (projectId: string): Promise<PluginTables> =>
    deps.projectConfig.getPluginTables(projectId).catch((err: unknown) => {
      // A Project whose config will not parse cannot be answered for — its models are just
      // as unreadable — and saying "no plugins" would read as a healthy empty deployment.
      throw new HttpError(
        400,
        "invalid_plugins_file",
        `${projectId}: ${PLUGINS_FILE} could not be read: ${err instanceof Error ? err.message : String(err)}`,
      );
    });

  /** 409 when `after` no longer has this server run a locked module that `before` did. */
  const refuseLockedDrop = async (before: PluginTables, after: PluginTables): Promise<void> => {
    const kept = effectivePluginTable(after, deps.machineId);
    for (const pkg of Object.keys(effectivePluginTable(before, deps.machineId))) {
      if (pkg in kept || !(await deps.isLocked(pkg))) continue;
      throw new HttpError(
        409,
        "system_app_module_locked",
        `${pkg} provides a system app, so it cannot be removed from this Project's plugins on this server.`,
      );
    }
  };

  const edit = (
    projectId: string,
    next: (tables: PluginTables) => PluginTables,
  ): Promise<boolean> =>
    withPluginTables(deps.root, [projectId], async () => {
      const current = await tablesOf(projectId);
      const updated = next(current);
      await refuseLockedDrop(current, updated);
      const same = (a: PluginTables, b: PluginTables) =>
        JSON.stringify(effectivePluginTable(a, deps.machineId)) ===
        JSON.stringify(effectivePluginTable(b, deps.machineId));
      if (same(current, updated)) {
        await deps.projectConfig.setPluginTables(projectId, updated);
        return true;
      }
      let previous: PluginTables | null = null;
      return deps.apply({
        write: async () => {
          previous = await deps.projectConfig.getPluginTables(projectId);
          await deps.projectConfig.setPluginTables(projectId, next(previous));
        },
        undo: async () => {
          if (previous !== null) await deps.projectConfig.setPluginTables(projectId, previous);
        },
      });
    });

  const list = (
    projectId: string,
    name: string,
    requirement: PluginRequirement,
    machineId: string | null,
  ) =>
    edit(projectId, (tables) => {
      const mergeRequirement = (existing: PluginRequirement | undefined): PluginRequirement =>
        requirement.features === undefined && existing?.features !== undefined
          ? { ...requirement, features: existing.features }
          : requirement;
      return machineId === null
        ? { ...tables, all: { ...tables.all, [name]: mergeRequirement(tables.all[name]) } }
        : {
            ...tables,
            machines: {
              ...tables.machines,
              [machineId]: {
                ...tables.machines[machineId],
                [name]: mergeRequirement(tables.machines[machineId]?.[name] ?? tables.all[name]),
              },
            },
          };
    });

  return { tablesOf, edit, list };
}

/** `packages` added to `machineId`'s own table, each as an administrator's entry reads: any version. */
export function withOwnListing(
  tables: PluginTables,
  machineId: string,
  packages: readonly string[],
): PluginTables {
  const own = { ...tables.machines[machineId] };
  for (const pkg of packages) {
    const existing = own[pkg] ?? tables.all[pkg];
    own[pkg] = existing?.features !== undefined ? { features: existing.features } : {};
  }
  return { ...tables, machines: { ...tables.machines, [machineId]: own } };
}
