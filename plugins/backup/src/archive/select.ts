/**
 * What of the data root goes into a backup (PRFC-0049 «包含与排除»), as a walk that yields each
 * entry in the order it is written: every Project, Agent by Agent, then the server's own folders.
 * web.db is not walked: it is copied last, consistently (web-db.ts).
 *
 * Left out, because they can be made again or belong to this computer's running instance:
 * - each Agent's tool environments (`shared_env/`) and workbench caches (`app/cache/`); each
 *   workbench's emitted code and installed packages (`.build/`, `node_modules/` in the Agent
 *   State); `node_modules/`, `.venv/` and `__pycache__/` in temporary Workspaces and in the
 *   Workspaces outside the data root the user includes;
 * - the folders a deleted Agent waits in (`agents/.deleting/`), import and install staging
 *   (`.import-*`, the plugin prefix's `.staging/`), `*.penguin-tmp*` leftovers;
 * - the server's `logs/` (unless asked for), `.cache/`, `app/cache/`, `run/`, `hmr/`, `bin/`,
 *   `uploads/`, `shell-startup/`, `machines/` (its caches and scripts; the SSH passwords in it are
 *   secrets), `server.lock`, `api-token`, `install-id`, `initial-admin-password`,
 *   `.layout-migration.*`, the last restore's report.
 *
 * Secrets are found here and handed on, not packed: each Agent's `.vault.toml` and the SSH
 * passwords are whole-file secrets; a Project's `.project_config.toml` is packed without its keys.
 * A link is recorded (`links.json`), never followed. A name with a control character cannot be
 * restored on every system, so it is left out and listed.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { BackupLayout } from "./layout.js";
import { SSH_PASSWORDS_DIR, VAULT_FILE } from "./secret-locations.js";

/** How the writer treats an entry beyond packing it as it is. */
export type Treatment = "vault" | "ssh-password" | "project-config";

export interface BackupItem {
  abs: string;
  /** Relative to the walk's base (the data root, or an outside Workspace), `/`-separated. */
  rel: string;
  kind: "file" | "dir" | "link";
  size: number;
  mode: number;
  mtime: Date;
  treat?: Treatment;
  /** The Project it belongs to, for the progress. */
  projectId?: string;
}

const CONTROL_CHARACTER = /[\u0000-\u001f\u007f-\u009f]/;

/** The data root's own entries that never go into a backup, by name. */
const ROOT_LEFT_OUT = new Set([
  ".cache",
  "run",
  "hmr",
  "bin",
  "uploads",
  "shell-startup",
  "server.lock",
  "api-token",
  "install-id",
  "initial-admin-password",
  "web.db",
  "web.db-wal",
  "web.db-shm",
  "web.db-journal",
  "restore-report.json",
]);

/** Dependency folders a Workspace can install again. */
export const WORKSPACE_DEPENDENCY_DIRS = new Set(["node_modules", ".venv", "__pycache__"]);
/** A workbench's emitted code and installed packages, inside the Agent State. */
const AGENT_STATE_BUILD_DIRS = new Set([".build", "node_modules"]);

function isLeftover(name: string): boolean {
  return name.includes(".penguin-tmp") || name.startsWith(".import-");
}

interface Rules {
  /** Folders left out, by absolute path. */
  skip: ReadonlySet<string>;
  /** Folder names left out anywhere below. */
  skipNames?: ReadonlySet<string>;
  /** Rules for the folders below these, by absolute path. */
  zones?: ReadonlyMap<string, Rules>;
  /** Files with a treatment, by absolute path. */
  treat?: ReadonlyMap<string, Treatment>;
  /** Every file below gets this treatment. */
  treatAll?: Treatment;
}

export interface Walk {
  /** Names left out because no system could restore them. */
  skipped: string[];
}

async function* walk(
  dir: string,
  rel: string,
  rules: Rules,
  w: Walk,
  projectId?: string,
): AsyncGenerator<BackupItem> {
  let names: string[];
  try {
    names = (await fs.readdir(dir)).sort();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
    throw err;
  }
  for (const name of names) {
    const abs = path.join(dir, name);
    const r = rel === "" ? name : `${rel}/${name}`;
    if (isLeftover(name) || rules.skip.has(abs)) continue;
    if (CONTROL_CHARACTER.test(name)) {
      w.skipped.push(r);
      continue;
    }
    let st;
    try {
      st = await fs.lstat(abs);
    } catch {
      continue;
    }
    const base = { abs, rel: r, size: 0, mode: st.mode & 0o7777, mtime: st.mtime, projectId };
    if (st.isSymbolicLink()) {
      yield { ...base, kind: "link" };
    } else if (st.isDirectory()) {
      if (rules.skipNames?.has(name)) continue;
      yield { ...base, kind: "dir" };
      yield* walk(abs, r, rules.zones?.get(abs) ?? rules, w, projectId);
    } else if (st.isFile()) {
      const treat = rules.treat?.get(abs) ?? rules.treatAll;
      yield { ...base, kind: "file", size: st.size, ...(treat !== undefined ? { treat } : {}) };
    }
  }
}

async function dirNames(dir: string): Promise<string[]> {
  try {
    return (await fs.readdir(dir, { withFileTypes: true }))
      .filter((e) => e.isDirectory() && !e.name.startsWith("."))
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

/** The Projects of the data root and their Agents. */
export async function projectsOf(
  layout: BackupLayout,
): Promise<Array<{ projectId: string; agents: string[] }>> {
  const out: Array<{ projectId: string; agents: string[] }> = [];
  for (const projectId of await dirNames(layout.projectsDir())) {
    out.push({ projectId, agents: await dirNames(layout.agentsDir(projectId)) });
  }
  return out;
}

function projectRules(layout: BackupLayout, projectId: string, agents: readonly string[]): Rules {
  const skip = new Set([layout.deletingDir(projectId)]);
  const zones = new Map<string, Rules>();
  const treat = new Map<string, Treatment>([
    [layout.projectConfigPath(projectId), "project-config"],
  ]);
  for (const agentId of agents) {
    skip.add(layout.sharedEnvDir(projectId, agentId));
    skip.add(layout.workbenchCachesDir(projectId, agentId));
    const state = layout.agentStateDir(projectId, agentId);
    treat.set(path.join(state, VAULT_FILE), "vault");
    zones.set(state, { skip, skipNames: AGENT_STATE_BUILD_DIRS, treat });
    zones.set(layout.workspacesDir(projectId, agentId), {
      skip,
      skipNames: WORKSPACE_DEPENDENCY_DIRS,
      treat,
    });
  }
  return { skip, zones, treat };
}

export interface SelectOptions {
  includeLogs: boolean;
}

/** Every entry of the data root a backup packs, in order, web.db aside. */
export async function* selectDataRoot(
  layout: BackupLayout,
  opts: SelectOptions,
  w: Walk,
): AsyncGenerator<BackupItem> {
  const root = layout.root();
  const projectsDir = layout.projectsDir();
  const projectsRel = path.relative(root, projectsDir).split(path.sep).join("/");
  const st = await fs.lstat(projectsDir).catch(() => null);
  if (st?.isDirectory()) {
    yield {
      abs: projectsDir,
      rel: projectsRel,
      kind: "dir",
      size: 0,
      mode: st.mode & 0o7777,
      mtime: st.mtime,
    };
    for (const { projectId, agents } of await projectsOf(layout)) {
      const dir = layout.projectDir(projectId);
      const pst = await fs.lstat(dir);
      yield {
        abs: dir,
        rel: `${projectsRel}/${projectId}`,
        kind: "dir",
        size: 0,
        mode: pst.mode & 0o7777,
        mtime: pst.mtime,
        projectId,
      };
      yield* walk(
        dir,
        `${projectsRel}/${projectId}`,
        projectRules(layout, projectId, agents),
        w,
        projectId,
      );
    }
  }
  const machines = path.join(root, SSH_PASSWORDS_DIR[0]);
  const skip = new Set<string>([
    projectsDir,
    machines,
    path.join(root, "app", "cache"),
    path.join(layout.pluginsDir(), ".staging"),
  ]);
  for (const name of ROOT_LEFT_OUT) skip.add(path.join(root, name));
  if (!opts.includeLogs) skip.add(path.join(root, "logs"));
  for await (const item of walk(root, "", { skip }, w)) {
    if (item.rel.startsWith(".layout-migration")) continue;
    yield item;
  }
  // Of `machines/` (caches, release and image downloads, askpass scripts), only the SSH
  // passwords, and only as secrets.
  const passwordsRel = SSH_PASSWORDS_DIR.join("/");
  yield* walk(
    path.join(machines, SSH_PASSWORDS_DIR[1]),
    passwordsRel,
    { skip: new Set(), treatAll: "ssh-password" },
    w,
  );
}

/** Every entry of a Workspace outside the data root, its dependency folders left out. */
export function selectExternal(dir: string, w: Walk): AsyncGenerator<BackupItem> {
  return walk(dir, "", { skip: new Set(), skipNames: WORKSPACE_DEPENDENCY_DIRS }, w);
}
