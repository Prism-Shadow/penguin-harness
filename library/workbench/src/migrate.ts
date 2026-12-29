/**
 * One-time Workflow → Workbench conversion. Originals stay in .workbench-migration/backup;
 * only a fully prepared copy is published. The ready marker makes interrupted renames resumable.
 * Compatibility owner: the Workbench maintainers. Keep through 0.2.x; remove when the minimum
 * supported data version is 0.3 and upgrades from Workflow builds no longer need conversion.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs/promises";
import path from "node:path";
import type { GitEngine } from "@prismshadow/penguin-core/plugin";
import { migrateWorkbenchesIntoState } from "./migrate-state.js";
import { readFolder } from "./store.js";

/** An entry of a Workflow-era `versions.json`. */
interface LegacyVersion {
  revision: string;
  uiRev?: string | null;
  files?: string[];
}

const pairs = [
  ["workflows", "workbenches"],
  ["workflows-history", "workbenches-history"],
] as const;
const exists = async (file: string) =>
  fs.stat(file).then(
    () => true,
    (e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return false;
      throw e;
    },
  );

/** Rename the public contract, not arbitrary user data or workbench ids. */
function convert(text: string): string {
  return text
    .replace(/\bWorkflow(?=[A-Z]|\b)/g, "Workbench")
    .replace(/workflows-history\//g, "workbenches-history/")
    .replace(/workflows\//g, "workbenches/")
    .replace(/\/workflows(?=[/"'`?])/g, "/workbenches")
    .replace(/workflow-ui\.css/g, "workbench-ui.css")
    .replace(/--wf-/g, "--wb-")
    .replace(/\bwf-(primary|card|rows|row|muted)\b/g, "wb-$1");
}

async function convertTree(dir: string): Promise<void> {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isSymbolicLink() || entry.name === "node_modules" || entry.name === "state.json")
      continue;
    if (entry.name === ".build") {
      await fs.rm(file, { recursive: true, force: true });
    } else if (entry.isDirectory()) {
      await convertTree(file);
    } else if (
      /\.(?:[cm]?[jt]sx?|html?|css)$/.test(entry.name) ||
      entry.name === "package.json" ||
      (path.basename(dir) === ".harness" && entry.name === "ifaces.json")
    ) {
      const original = await fs.readFile(file, "utf8");
      const converted = convert(original);
      if (original !== converted) await fs.writeFile(file, converted);
    }
  }
}

async function convertHistory(base: string): Promise<void> {
  for (const entry of await fs.readdir(base, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(base, entry.name);
    const index = path.join(dir, "versions.json");
    if (!(await exists(index))) continue;
    const versions = JSON.parse(await fs.readFile(index, "utf8")) as LegacyVersion[];
    const updated: LegacyVersion[] = [];
    // Build beside the old revision directories: hashes can converge after the rename.
    const staged = path.join(dir, ".converted");
    await fs.mkdir(staged);
    for (const version of versions) {
      if (!/^[a-f0-9]{12}$/.test(version.revision))
        throw new Error(`Invalid workbench history revision: ${version.revision}`);
      const source = path.join(dir, version.revision);
      const folder = await readFolder(source, entry.name);
      if (!folder) throw new Error(`Missing workbench history: ${source}`);
      if (updated.some((v) => v.revision === folder.revision)) continue;
      await fs.cp(source, path.join(staged, folder.revision), { recursive: true });
      updated.push({
        ...version,
        revision: folder.revision,
        uiRev: folder.uiRev,
        files: folder.files,
      });
    }
    for (const version of versions)
      await fs.rm(path.join(dir, version.revision), { recursive: true, force: true });
    for (const revision of await fs.readdir(staged))
      await fs.rename(path.join(staged, revision), path.join(dir, revision));
    await fs.rmdir(staged);
    await fs.writeFile(index, JSON.stringify(updated, null, 2));
  }
}

const lookups = new Map<string, Promise<string>>();

/**
 * The on-disk path of an Agent's directory, answered in the order it was asked for. Every write
 * asks for it before it can take its place on the barrier below, and on a slow disk the later of
 * two reads can be the first one back: a switch thrown twice would then end the wrong way round.
 */
export function realpathInTurn(agentDir: string): Promise<string> {
  const place = path.resolve(agentDir).toLowerCase();
  const read = fs.realpath(agentDir).catch(() => path.resolve(agentDir));
  const turn = (lookups.get(place) ?? Promise.resolve()).then(() => read);
  lookups.set(place, turn);
  void turn.then(() => {
    if (lookups.get(place) === turn) lookups.delete(place);
  });
  return turn;
}

const agentMutations = new Map<string, Promise<unknown>>();
const activeAgentLocks = new AsyncLocalStorage<Set<string>>();

/**
 * Single reentrant per-Agent barrier serializing migrations, workbench filesystem mutations
 * (upload, rollback, delete, switches, settings), and Agent archive overwrites.
 */
export async function serializeAgentWorkbenches<T>(
  agentDir: string,
  run: () => Promise<T>,
): Promise<T> {
  // Resolve the on-disk canonical path so case-variant Agent IDs on macOS/Windows share one
  // barrier while distinct IDs on case-sensitive filesystems stay separate.
  const key = await realpathInTurn(agentDir);
  const held = activeAgentLocks.getStore();
  if (held?.has(key)) return run();
  const next = (agentMutations.get(key) ?? Promise.resolve())
    .catch(() => undefined)
    .then(() => {
      const nextHeld = new Set(held);
      nextHeld.add(key);
      return activeAgentLocks.run(nextHeld, run);
    });
  agentMutations.set(key, next);
  void next
    .finally(() => {
      if (agentMutations.get(key) === next) agentMutations.delete(key);
    })
    .catch(() => undefined);
  return next;
}

/** Whether both steps are over for this Agent, or were never needed: nothing is left to write. */
async function nothingToMigrate(agentDir: string): Promise<boolean> {
  const there = (...names: string[]) => exists(path.join(agentDir, ...names));
  if (!(await there(".workbench-migration", "complete"))) {
    const old = [[".workbench-migration", "ready"], ...pairs.map(([name]) => [name])];
    if ((await Promise.all(old.map((names) => there(...names)))).some(Boolean)) return false;
  }
  const place = await fs.lstat(path.join(agentDir, "workbenches")).catch((e) => {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  });
  return place === null || (place.isSymbolicLink() && (await there("agent_state", "workbenches")));
}

/**
 * Every one-time step an Agent's workbenches need, in order: the Workflow conversion, then the
 * move into Agent State (./migrate-state.ts). Serialized on the per-Agent barrier so it never
 * races Agent archive overwrites or folder mutations. Every reader comes through here first, so
 * once there is nothing to do it answers at once: a list never waits behind a write.
 */
export async function migrateWorkbenches(
  agentDir: string,
  engine?: GitEngine | (() => GitEngine),
): Promise<string[]> {
  if (await nothingToMigrate(agentDir)) return [];
  return serializeAgentWorkbenches(agentDir, async () => {
    // What the conversion has just published, the server wrote: no Agent is writing it.
    const converted = await convertWorkflows(agentDir);
    let settledBefore: number | undefined;
    if (!converted) {
      const completeStat = await fs
        .stat(path.join(agentDir, ".workbench-migration", "complete"))
        .catch(() => null);
      if (completeStat !== null) settledBefore = completeStat.mtimeMs + 1_000;
    }
    return migrateWorkbenchesIntoState(agentDir, { settled: converted, settledBefore, engine });
  });
}

/** True when this call published the converted folders. */
export async function convertWorkflows(agentDir: string): Promise<boolean> {
  const journal = path.join(agentDir, ".workbench-migration");
  if (await exists(path.join(journal, "complete"))) return false;
  const ready = path.join(journal, "ready");
  if (!(await exists(ready))) {
    if (!(await Promise.all(pairs.map(([old]) => exists(path.join(agentDir, old))))).some(Boolean))
      return false;
    // Never merge an independently created Workbench into a converted Workflow with the same id.
    for (const [, current] of pairs) {
      if (await exists(path.join(agentDir, current)))
        throw new Error(
          `Cannot migrate: ${current} already exists in ${agentDir}. Move it aside before retrying; the Workflow files are unchanged.`,
        );
    }
    // Only this conversion's own leftovers: the journal also keeps later steps' backups.
    await fs.rm(path.join(journal, "staged"), { recursive: true, force: true });
    await fs.mkdir(path.join(journal, "staged"), { recursive: true });
    for (const [old, current] of pairs) {
      const source = path.join(agentDir, old);
      if (!(await exists(source))) continue;
      const target = path.join(journal, "staged", current);
      await fs.cp(source, target, { recursive: true });
      await convertTree(target);
      if (current === "workbenches-history") await convertHistory(target);
    }
    await fs.writeFile(ready, "1\n");
  }
  await fs.mkdir(path.join(journal, "backup"), { recursive: true });
  for (const [old, current] of pairs) {
    const source = path.join(agentDir, old);
    const backup = path.join(journal, "backup", old);
    const staged = path.join(journal, "staged", current);
    const target = path.join(agentDir, current);
    if (await exists(source)) {
      if (await exists(backup)) throw new Error(`Migration backup already exists: ${backup}`);
      await fs.rename(source, backup);
    }
    if (await exists(staged)) {
      if (await exists(target)) throw new Error(`Migration destination already exists: ${target}`);
      await fs.rename(staged, target);
    }
  }
  await fs.writeFile(path.join(journal, "complete"), "1\n");
  return true;
}
