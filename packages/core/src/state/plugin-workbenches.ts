/** Workbench payloads use the same plugin install path as Skills; runtime state is never payload. */
import fs from "node:fs/promises";
import path from "node:path";
import type { LibraryPlugin } from "../plugin/library-reader.js";
import { atomicWriteFile } from "../internal/atomic-write.js";
import { InstalledReads, readFileNow } from "./installed-reads.js";
import { workbenchesDir } from "./paths.js";
import { isWindowsReservedName, WINDOWS_RESERVED_RULE } from "./reserved-names.js";
import { fileHolds } from "./same-files.js";
import { currentWorkbenchOwner } from "./workbench-owner-renames.js";

export interface InstalledWorkbench {
  name: string;
  plugin: string;
  version: string;
  /** The plugin's npm version the install recorded in the receipt: display only. Absent on a receipt written before the field. */
  pluginVersion?: string;
}
interface Receipt extends InstalledWorkbench {
  files: string[];
}
const receiptFile = ".plugin.json";
const safeSource = (rel: string): boolean =>
  rel !== "state.json" &&
  !path.isAbsolute(rel) &&
  !rel.includes("\\") &&
  rel.split("/").every((part) => part !== "" && !part.startsWith(".") && part !== "node_modules");
/** The install receipt in a workbench folder; null when there is none that reads. A small file, read at once. */
function receipt(dir: string): Receipt | null {
  try {
    const data = JSON.parse(readFileNow(path.join(dir, receiptFile)));
    if (
      data === null ||
      typeof data !== "object" ||
      typeof data.plugin !== "string" ||
      typeof data.version !== "string" ||
      !Array.isArray(data.files) ||
      !data.files.every((file: unknown) => typeof file === "string" && safeSource(file))
    )
      return null;
    return { ...data, plugin: currentWorkbenchOwner(data.plugin, path.basename(dir)) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT" || error instanceof SyntaxError)
      return null;
    throw error;
  }
}
/**
 * The plugin that installed the workbench folder `dir`, from its install receipt; null for a
 * workbench made in place. The receipt is written by the install, inside the Agent State, which
 * a sandboxed command cannot write.
 */
export async function installedPlugin(dir: string): Promise<string | null> {
  return receipt(dir)?.plugin ?? null;
}
export async function listInstalledWorkbenches(
  root: string,
  project: string,
  agent: string,
): Promise<InstalledWorkbench[]> {
  const installed = await installedWorkbenches.list(workbenchesDir(root, project, agent));
  return installed.map((item) => ({ ...item })).sort((a, b) => a.name.localeCompare(b.name));
}

/** The Agents' installed workbenches as last read (./installed-reads.ts). */
const installedWorkbenches = new InstalledReads<InstalledWorkbench>(
  (dir) => {
    const item = receipt(dir);
    if (!item) return null;
    try {
      const pkg = JSON.parse(readFileNow(path.join(dir, "package.json")));
      // Rollback restores package.json, but ownership stays with the plugin. Read the code's
      // version so an older restored revision can be offered the current library update.
      const version =
        item.version === ""
          ? ""
          : typeof pkg.penguin?.version === "string"
            ? pkg.penguin.version
            : "";
      return {
        name: path.basename(dir),
        plugin: item.plugin,
        version,
        ...(typeof item.pluginVersion === "string" && item.pluginVersion !== ""
          ? { pluginVersion: item.pluginVersion }
          : {}),
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" && !(error instanceof SyntaxError))
        throw error;
      return null;
    }
  },
  (err) => err.code === "ENOENT",
);

export class WorkbenchNameTakenError extends Error {
  constructor(name: string) {
    super(
      `Workbench '${name}' already exists and belongs to another plugin or was created by hand. Rename or remove it first. Nothing was installed.`,
    );
    this.name = "WorkbenchNameTakenError";
  }
}
/** Check the whole request before writing any Skill, config or workbench. */
export async function assertPluginWorkbenchesInstallable(
  root: string,
  project: string,
  agent: string,
  plugins: readonly LibraryPlugin[],
): Promise<void> {
  const seen = new Map<string, string>();
  for (const plugin of plugins)
    for (const workbench of plugin.workbenches ?? []) {
      if (
        !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(workbench.name) ||
        Object.keys(workbench.files).some((file) => !safeSource(file)) ||
        Object.keys(workbench.assets ?? {}).some(
          (file) =>
            !file.startsWith("ui/") || !safeSource(file) || Object.hasOwn(workbench.files, file),
        )
      )
        throw new Error("Invalid workbench payload");
      const dir = path.join(workbenchesDir(root, project, agent), workbench.name);
      const owner = seen.get(workbench.name);
      if (owner && owner !== plugin.name) throw new WorkbenchNameTakenError(workbench.name);
      seen.set(workbench.name, plugin.name);
      const existing = await fs.lstat(dir).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      // A new folder takes no name Windows refuses; one already on disk is updated as it is.
      if (existing === null && isWindowsReservedName(workbench.name)) {
        throw new Error(
          `Invalid workbench name ${JSON.stringify(workbench.name)}: ${WINDOWS_RESERVED_RULE}.`,
        );
      }
      if (existing) {
        if (!existing.isDirectory()) throw new WorkbenchNameTakenError(workbench.name);
        const current = receipt(dir);
        // A folder holding only state can precede provisioning (restored data); source is never adopted silently.
        const contents = await fs.readdir(dir);
        if (current?.plugin !== plugin.name && contents.some((name) => name !== "state.json"))
          throw new WorkbenchNameTakenError(workbench.name);
      }
    }
}
/**
 * Writes source atomically per file, with the receipt last; state and history stay in place.
 * Only the files whose bytes differ are written. An install that would change nothing (every
 * source file and the final receipt already as they would be written, no retired file left)
 * writes no file; it still clears `.harness/`, as every install does.
 */
export async function installPluginWorkbenches(
  root: string,
  project: string,
  agent: string,
  plugin: LibraryPlugin,
): Promise<void> {
  for (const workbench of plugin.workbenches ?? []) {
    const dir = path.join(workbenchesDir(root, project, agent), workbench.name);
    const previous = receipt(dir);
    const files = { ...workbench.files, ...workbench.assets };
    const paths = Object.keys(files);
    const finalReceipt = JSON.stringify({
      name: workbench.name,
      plugin: plugin.name,
      version: workbench.version,
      ...(plugin.version !== "" ? { pluginVersion: plugin.version } : {}),
      files: paths,
    } satisfies Receipt);
    // Refuse symlink parents: an editable workbench must not redirect an update outside its
    // folder. Checked for every file, changed or not, before anything is written.
    for (const rel of paths) await assertNoLinkedParent(dir, rel);
    const sources = Object.entries(files);
    const same = await Promise.all(
      sources.map(([rel, content]) => fileHolds(path.join(dir, rel), content)),
    );
    const changed = sources.filter((_, i) => !same[i]);
    const retired = (previous?.files ?? []).filter((rel) => !Object.hasOwn(files, rel));
    // A reader can load the new source as soon as it is published. Drop the old authoring types
    // first so a compile against the previous contract cannot be cached for the new revision;
    // an install that changes no file still moves the workbench onto the running harness.
    const dropAuthoringTypes = () =>
      fs.rm(path.join(dir, ".harness"), { recursive: true, force: true });
    if (
      changed.length === 0 &&
      retired.length === 0 &&
      (await fileHolds(path.join(dir, receiptFile), finalReceipt))
    ) {
      await dropAuthoringTypes();
      continue;
    }
    await fs.mkdir(dir, { recursive: true });
    // Claim before writing source so a failed first install can be retried. Empty version stays outdated.
    await atomicWriteFile(
      path.join(dir, receiptFile),
      JSON.stringify({
        name: workbench.name,
        plugin: plugin.name,
        version: "",
        files: [...new Set([...(previous?.files ?? []), ...paths])],
      } satisfies Receipt),
    );
    await dropAuthoringTypes();
    // One file at a time: each write is flushed to disk before its rename, and flushes issued
    // together contend for the same journal and finish later, not sooner.
    for (const [rel, content] of changed) {
      await makeParents(dir, rel);
      await atomicWriteFile(path.join(dir, rel), content);
    }
    for (const rel of retired) {
      await assertNoLinkedParent(dir, rel);
      await fs.rm(path.join(dir, rel), { force: true });
    }
    await atomicWriteFile(path.join(dir, receiptFile), finalReceipt);
  }
}

/** Creates the folders above `rel` inside `dir`, refusing one that is a symlink. */
async function makeParents(dir: string, rel: string): Promise<void> {
  let parent = dir;
  for (const part of rel.split("/").slice(0, -1)) {
    parent = path.join(parent, part);
    await fs.mkdir(parent, { recursive: true });
    if ((await fs.lstat(parent)).isSymbolicLink())
      throw new Error(`Workbench source directory is a symlink: ${rel}`);
  }
}

/** Refuses a symlink among the folders above `rel` inside `dir`; a missing folder is fine. */
async function assertNoLinkedParent(dir: string, rel: string): Promise<void> {
  let parent = dir;
  for (const part of rel.split("/").slice(0, -1)) {
    parent = path.join(parent, part);
    if ((await fs.lstat(parent).catch(() => null))?.isSymbolicLink())
      throw new Error(`Workbench source directory is a symlink: ${rel}`);
  }
}
