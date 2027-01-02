/**
 * The Projects part: each Project's `.project_config.toml` (its models and settings) without its
 * API keys and plugin tables, and the facts a restore needs to create it (id, name, owner).
 *
 * - Writing reads the file as it is on disk (./strip-config.ts takes the keys out).
 * - The plan: a Project already here is `replace` (kept unless the person chose Replace); one that
 *   is not is `add` when an admin may create its id, else skipped — a member's Project
 *   (`<username>-<suffix>`) is its owner's to create first.
 * - The restore writes the config of a Project the client has just created through the host's
 *   own `POST /api/projects`, or of one already here. The config goes through core's own reading
 *   of the file first (the same parse, migration and narrowing the host's config store applies),
 *   so a config this build cannot read is refused and nothing is written. Kept from the config it
 *   replaces: every API key whose provider group or model row the restored config also has, and
 *   the plugin tables. A default Workspace that is not a folder on this computer is dropped.
 */
import fs from "node:fs/promises";
import {
  RESERVED_PROJECT_IDS,
  migrateProjectConfigTable,
  parseProjectConfigToml,
  projectConfigFromTable,
} from "@prismshadow/penguin-core/project-config";
import { isNewSemanticId } from "@prismshadow/penguin-library-http/ids";
import { HttpError } from "@prismshadow/penguin-server/plugin";
import type { DataLayout, ProjectConfigStore, Projects } from "@prismshadow/penguin-server/plugin";
import type {
  BackedUpProject,
  BackupSummary,
  PlannedProject,
  RestoreOutcome,
  RestorePlanRequest,
  RestoreProjectRequest,
  RestoreTodo,
} from "../types.js";
import { entryName } from "../format/format.js";
import type { TarGzWriter } from "../format/tar-write.js";
import { keyPlaces, stripConfig } from "./strip-config.js";

export interface ProjectsPartDeps {
  layout: DataLayout;
  projects: Pick<Projects, "listAll" | "findById">;
  projectConfig: Pick<ProjectConfigStore, "getName" | "readRaw" | "writeRaw">;
}

type Table = Record<string, unknown>;

const isTable = (v: unknown): v is Table =>
  v !== null && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date);
const rows = (v: unknown): Table[] => (Array.isArray(v) ? v.filter(isTable) : []);
const hasKey = (t: Table | undefined) =>
  t !== undefined && typeof t.api_key === "string" && t.api_key.trim() !== "";

export async function writeProjects(
  deps: ProjectsPartDeps,
  tar: TarGzWriter,
  summary: BackupSummary,
): Promise<void> {
  let count = 0;
  const all = [...deps.projects.listAll()].sort((a, b) => a.projectId.localeCompare(b.projectId));
  for (const row of all) {
    const id = row.projectId;
    const text = await fs.readFile(deps.layout.projectConfigPath(id), "utf8").catch(() => null);
    const stripped = text === null ? null : stripConfig(text);
    if (stripped === null) {
      summary.leftOut.push({ part: "projects", projectId: id, reason: "config_unreadable" });
      continue;
    }
    const project: BackedUpProject = {
      id,
      name: (await deps.projectConfig.getName(id).catch(() => undefined)) ?? id,
      ownerId: row.ownerUserId,
      keys: stripped.keys,
    };
    await tar.addJson(entryName.project(id), project);
    await tar.addBuffer(entryName.projectConfig(id), new TextEncoder().encode(stripped.text));
    count += 1;
  }
  summary.counts.projects = count;
}

/** Whether an admin may create a Project under `id` (the host's own rule for an admin). */
function adminMayCreate(id: string): boolean {
  return isNewSemanticId(id) && !RESERVED_PROJECT_IDS.includes(id);
}

export function planProjects(
  deps: ProjectsPartDeps,
  wanted: NonNullable<RestorePlanRequest["projects"]>,
): PlannedProject[] {
  return wanted.map(({ id, name }) => {
    if (deps.projects.findById(id) !== null) return { id, name, action: "replace" };
    if (adminMayCreate(id)) return { id, name, action: "add" };
    // The hyphen is the user namespace's separator: `<username>-<suffix>` is a member's.
    return { id, name, action: "skip", reason: id.includes("-") ? "other_owner" : "invalid_id" };
  });
}

const invalidConfig = (detail: string) =>
  new HttpError(400, "invalid_config", `The backup's Project config cannot be used: ${detail}`);

/** The restored config, read as the host reads the file; refused when it cannot be. */
function readConfig(deps: ProjectsPartDeps, projectId: string, text: string): Table {
  let table: Table;
  try {
    table = parseProjectConfigToml(text);
  } catch (err) {
    throw invalidConfig(err instanceof Error ? err.message : String(err));
  }
  migrateProjectConfigTable(table);
  try {
    projectConfigFromTable(deps.layout.projectConfigPath(projectId), table);
  } catch (err) {
    throw invalidConfig(err instanceof Error ? err.message : String(err));
  }
  return table;
}

/** Copies onto `next` the keys `current` holds for a group or a model row `next` also has. */
function keepKeys(next: Table, current: Table): void {
  const copy = (to: Table, from: Table) => {
    to.api_key = from.api_key;
    if (from.created_at !== undefined) to.created_at = from.created_at;
  };
  const before = isTable(current.providers) ? current.providers : {};
  const after = isTable(next.providers) ? next.providers : {};
  for (const [id, table] of Object.entries(after)) {
    const old = before[id];
    if (isTable(table) && isTable(old) && hasKey(old) && !hasKey(table)) copy(table, old);
  }
  const oldRows = rows(current.models);
  for (const row of rows(next.models)) {
    const old = oldRows.find((r) => r.provider === row.provider && r.model_id === row.model_id);
    if (hasKey(old) && !hasKey(row)) copy(row, old!);
  }
}

async function isFolder(p: string): Promise<boolean> {
  return (await fs.stat(p).catch(() => null))?.isDirectory() === true;
}

export async function restoreProject(
  deps: ProjectsPartDeps,
  req: RestoreProjectRequest,
): Promise<RestoreOutcome> {
  const { project } = req;
  if (deps.projects.findById(project.id) === null) {
    return { result: "skipped", reason: "project_missing", todo: [] };
  }
  const table = readConfig(deps, project.id, req.config);
  const current = await deps.projectConfig.readRaw(project.id);
  keepKeys(table, current);
  delete table.plugins;
  if (current.plugins !== undefined) table.plugins = current.plugins;
  const todo: RestoreTodo[] = [];
  const chat = isTable(table.default_chat) ? table.default_chat : null;
  if (chat !== null && typeof chat.workspace === "string" && !(await isFolder(chat.workspace))) {
    delete chat.workspace;
    todo.push({ kind: "default_workspace", projectId: project.id });
  }
  await deps.projectConfig.writeRaw(project.id, table);
  const keyed = new Set(keyPlaces(table));
  const missing = project.keys.filter((place) => !keyed.has(place));
  if (missing.length > 0) todo.unshift({ kind: "api_keys", projectId: project.id, keys: missing });
  return { result: "replaced", todo };
}
