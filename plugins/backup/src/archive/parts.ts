/**
 * What part of the install a backed-up file belongs to, for the list the backup dialog shows
 * before it starts (Settings › Backup & move): conversations and their Traces, the Agent State
 * (with its version history and snapshots), temporary Workspaces, scratchpads, app data, the
 * installed plugins, logs when they are included, and everything else — accounts and settings,
 * the Projects' configuration, organizations, themes.
 *
 * Every place is built from the host's layout (the same `BackupLayout` the walk reads), never
 * joined by name, so a folder that moves moves here with its helper. A file's part is its nearest
 * folder's that has one; folders are looked up once and remembered, so a walk of many files in
 * few folders costs one lookup per folder.
 */
import path from "node:path";
import type { BackupLayout } from "./layout.js";

export type BackupPart =
  | "traces"
  | "agentState"
  | "workspaces"
  | "scratchpads"
  | "appData"
  | "plugins"
  | "logs"
  | "settings";

/** The parts, in the order the dialog lists them. */
export const BACKUP_PARTS: readonly BackupPart[] = [
  "traces",
  "agentState",
  "workspaces",
  "scratchpads",
  "appData",
  "plugins",
  "logs",
  "settings",
];

export type BackupParts = Record<BackupPart, number>;

export function emptyParts(): BackupParts {
  return {
    traces: 0,
    agentState: 0,
    workspaces: 0,
    scratchpads: 0,
    appData: 0,
    plugins: 0,
    logs: 0,
    settings: 0,
  };
}

/** Which part a file of the data root belongs to, by its absolute path. */
export type PartOf = (abs: string) => BackupPart;

/** The classifier for the data root of `layout`, whose Projects hold these Agents. */
export function partsOf(
  layout: BackupLayout,
  projects: ReadonlyArray<{ projectId: string; agents: readonly string[] }>,
): PartOf {
  const root = path.resolve(layout.root());
  const known = new Map<string, BackupPart>([
    [path.resolve(layout.pluginsDir()), "plugins"],
    [path.join(root, "app", "data"), "appData"],
    [path.join(root, "logs"), "logs"],
  ]);
  for (const { projectId: p, agents } of projects) {
    for (const a of agents) {
      known.set(path.resolve(layout.tracesDir(p, a)), "traces");
      known.set(path.resolve(layout.agentStateDir(p, a)), "agentState");
      known.set(path.resolve(layout.agentStateRepoDir(p, a)), "agentState");
      known.set(path.resolve(layout.snapshotsDir(p, a)), "agentState");
      known.set(path.resolve(layout.workspacesDir(p, a)), "workspaces");
      known.set(path.resolve(layout.scratchpadDir(p, a)), "scratchpads");
      // The workbenches' kept files sit beside their caches (`app/data/` beside `app/cache/`).
      known.set(
        path.join(path.dirname(path.resolve(layout.workbenchCachesDir(p, a))), "data"),
        "appData",
      );
    }
  }
  const byDir = new Map<string, BackupPart>();
  const partOfDir = (dir: string): BackupPart => {
    const seen: string[] = [];
    let at = dir;
    let part: BackupPart = "settings";
    for (;;) {
      const cached = byDir.get(at) ?? known.get(at);
      if (cached !== undefined) {
        part = cached;
        break;
      }
      seen.push(at);
      const up = path.dirname(at);
      if (at === root || up === at) break;
      at = up;
    }
    for (const d of seen) byDir.set(d, part);
    return part;
  };
  return (abs) => {
    const resolved = path.resolve(abs);
    return known.get(resolved) ?? partOfDir(path.dirname(resolved));
  };
}
