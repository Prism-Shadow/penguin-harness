/**
 * The registry of absolute paths a data root's own files record: which files of a Project may
 * name a Workspace or a folder of the Project, and the Workspaces they name. Shared by the two
 * passes that move a data root's recorded paths — the layout migration (PRFC-0034, which moves
 * folders inside one data root) and a restore from a backup (PRFC-0049, which moves the whole
 * root, possibly onto another computer). A new file that records an absolute path is registered
 * here once, and both passes rewrite it.
 *
 * web.db's half of the registry is the db library's (`@prismshadow/penguin-library-db/recorded-paths`).
 * Not compatibility code: it stays when the layout migration is removed at 1.0.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { parse as parseToml } from "smol-toml";
import { parse as parseYaml } from "yaml";

async function childDirs(dir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory()).map((e) => path.join(dir, e.name));
  } catch {
    return [];
  }
}

async function filesIn(dir: string, ext: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries
      .filter((e) => e.isFile() && e.name.endsWith(ext))
      .map((e) => path.join(dir, e.name));
  } catch {
    return [];
  }
}

/** The files of the Project at `projectDir` that may record an absolute path of it. */
export async function projectPathFiles(projectDir: string): Promise<string[]> {
  const files = [path.join(projectDir, ".project_config.toml")];
  for (const org of await childDirs(path.join(projectDir, "organizations"))) {
    files.push(
      path.join(org, "org_config.toml"),
      path.join(org, "desks.toml"),
      path.join(org, "org_chart.yaml"),
    );
    for (const agent of await childDirs(path.join(org, "calendar"))) {
      files.push(...(await filesIn(agent, ".toml")));
    }
  }
  for (const agent of await childDirs(path.join(projectDir, "agents"))) {
    files.push(...(await filesIn(path.join(agent, "agent_state", "schedule"), ".toml")));
  }
  return files;
}

/** Every string a parsed document holds under a `workspace` key, at any depth. */
function workspaceValues(doc: unknown, into: string[]): void {
  if (Array.isArray(doc)) {
    for (const item of doc) workspaceValues(item, into);
    return;
  }
  if (doc === null || typeof doc !== "object") return;
  for (const [key, value] of Object.entries(doc)) {
    if (key === "workspace" && typeof value === "string" && path.isAbsolute(value)) {
      into.push(value);
    } else {
      workspaceValues(value, into);
    }
  }
}

/**
 * The absolute Workspaces the files record (`workspace` values in the TOML and YAML), so a moved
 * Workspace's Memory can be found under its old key. A file that does not parse names none.
 */
export async function recordedWorkspaces(files: readonly string[]): Promise<string[]> {
  const found: string[] = [];
  for (const file of files) {
    let text: string;
    try {
      text = await fs.readFile(file, "utf8");
    } catch {
      continue;
    }
    try {
      workspaceValues(file.endsWith(".yaml") ? parseYaml(text) : parseToml(text), found);
    } catch {
      // Not parseable: it is rewritten as text all the same, and names no Workspace here.
    }
  }
  return found;
}
