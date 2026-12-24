/**
 * Merging the Workspace Memory that linked Git worktrees kept on their own into the main
 * checkout's. Builds before #2144 keyed a linked worktree's Memory by the worktree's own path, so
 * every `git worktree add` checkout started empty; now a directory inside a linked worktree reads
 * and writes the Memory of the same directory in the main checkout (`mainWorktreePath`). This
 * pass carries what the old per-worktree scopes hold over, once:
 *
 * - A Workspace scope whose `.workspace` marker names a directory that now resolves to another
 *   one (the worktree still exists and still points at its main checkout) is merged into the
 *   scope of that directory, created if it is not there yet. A worktree that is gone, or whose
 *   pointer no longer leads to a main checkout, resolves to itself and is left alone.
 * - A memory (a topic file and the folder of its name, or a folder or file on its own) is copied,
 *   never written over: one the target already holds byte for byte is not copied again, and one
 *   whose name is taken is copied under `<name>-worktree` (then `-worktree-2`, …), with the
 *   topic's links into its folder renamed along. Links (symlinks, junctions) are not copied.
 * - The target index gains one line per copied topic: the old index's line for it, renamed with
 *   it, or a line made from its frontmatter when the old index had none.
 * - The old scope keeps everything it held and gains a `.merged-into` marker (the target key and
 *   path). A marked scope is never merged again and is left out of the Agent's scope listing and
 *   memory count; its files stay on disk.
 *
 * Who runs it: every process that opens a data root, once per root per process
 * ({@link ensureWorktreeMemoryMerged}) — the server at its start, the SDK's `createAgent`. A
 * scope another process is merging (its `.merging` lock is younger than ten minutes) is skipped;
 * the next start picks it up. A failure is reported through `log` and never stops the caller:
 * Memory is an enhancement.
 *
 * BACKWARD COMPATIBILITY. Kept until 1.0. Whoever prepares 1.0 removes this file, its calls in
 * `createAgent` (agent.ts) and the server's data-root migration (layout/migrate-data-root.ts),
 * the merged-scope filters in library/agent (memory-service.ts listScopes, agent-service.ts
 * memoryCount) and test/worktree-memory-merge.test.ts; see
 * changelog/0.2.23/2026-12-15-backward-compatibility.md.
 */
import type { Dirent } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { atomicWriteFile } from "../internal/atomic-write.js";
import { mainWorktreePath } from "./git-worktree.js";
import {
  MEMORY_INDEX_FILENAME,
  USER_SCOPE_KEY,
  ensureWorkspaceMemoryDir,
  parseMemoryFrontmatter,
  readWorkspaceMarker,
  workspaceMemoryKeyForRealPath,
} from "./memory.js";
import { hasEvolutionFreezeSeal } from "./evolution-freeze.js";
import { agentsDirFrom } from "./paths.js";
import { listProjectDirs } from "./project-dirs.js";

/** Marker in a merged worktree scope: the key and path of the scope its memories were copied to. */
export const MERGED_SCOPE_MARKER_FILENAME = ".merged-into";

/** Lock a process holds on an old scope while it merges it. */
const MERGE_LOCK_FILENAME = ".merging";

/** A lock older than this was left by a process that died mid-merge. */
const STALE_LOCK_MS = 10 * 60_000;

/** Whether a scope's memories were merged into a main checkout's scope (its files stay on disk). */
export async function isMergedWorktreeScope(scopeDir: string): Promise<boolean> {
  try {
    return (await fs.lstat(path.join(scopeDir, MERGED_SCOPE_MARKER_FILENAME))).isFile();
  } catch {
    return false;
  }
}

async function childDirNames(dir: string): Promise<string[]> {
  try {
    return (await fs.readdir(dir, { withFileTypes: true }))
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

async function exists(target: string): Promise<boolean> {
  try {
    await fs.lstat(target);
    return true;
  } catch {
    return false;
  }
}

/** The entries a merge carries: plain names only (no dotfiles), the index left to the merge. */
async function carriedEntries(dir: string): Promise<Dirent[]> {
  return (await fs.readdir(dir, { withFileTypes: true }))
    .filter((e) => !e.name.startsWith(".") && e.name.toLowerCase() !== "memory.md")
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** One memory to carry: a topic with the folder of its name, a folder alone, or a stray file. */
interface Unit {
  stem: string;
  topic: string | null;
  folder: string | null;
  /** A file that is neither a topic nor in a folder (kept, but not indexed). */
  file: string | null;
}

function unitsOf(entries: Dirent[]): Unit[] {
  const byStem = new Map<string, Unit>();
  const files: Unit[] = [];
  const unit = (stem: string) => {
    let u = byStem.get(stem);
    if (u === undefined) {
      u = { stem, topic: null, folder: null, file: null };
      byStem.set(stem, u);
    }
    return u;
  };
  for (const e of entries) {
    if (e.isFile() && e.name.toLowerCase().endsWith(".md"))
      unit(e.name.slice(0, -3)).topic = e.name;
    else if (e.isDirectory()) unit(e.name).folder = e.name;
    else if (e.isFile()) files.push({ stem: e.name, topic: null, folder: null, file: e.name });
  }
  return [...byStem.values(), ...files];
}

/** Regular files under a folder, relative to it (links and dotfiles stay out, as in a listing). */
async function treeFiles(dir: string, rel = ""): Promise<string[]> {
  const out: string[] = [];
  let entries: Dirent[];
  try {
    entries = await fs.readdir(path.join(dir, rel), { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    const child = rel === "" ? e.name : path.join(rel, e.name);
    if (e.isDirectory()) out.push(...(await treeFiles(dir, child)));
    else if (e.isFile()) out.push(child);
  }
  return out.sort();
}

async function sameBytes(a: string, b: string): Promise<boolean> {
  try {
    const [x, y] = await Promise.all([fs.readFile(a), fs.readFile(b)]);
    return x.equals(y);
  } catch {
    return false;
  }
}

async function sameTree(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([treeFiles(a), treeFiles(b)]);
  if (x.length !== y.length || x.some((f, i) => f !== y[i])) return false;
  for (const f of x) if (!(await sameBytes(path.join(a, f), path.join(b, f)))) return false;
  return true;
}

/** Whether the target already holds this memory exactly as the old scope does. */
async function alreadyThere(from: string, to: string, u: Unit): Promise<boolean> {
  if (u.file !== null) return sameBytes(path.join(from, u.file), path.join(to, u.file));
  if (u.topic !== null && !(await sameBytes(path.join(from, u.topic), path.join(to, u.topic)))) {
    return false;
  }
  if (u.topic === null && (await exists(path.join(to, `${u.stem}.md`)))) return false;
  const hasFolder = await exists(path.join(to, u.stem));
  if (u.folder === null) return !hasFolder;
  return hasFolder && sameTree(path.join(from, u.folder), path.join(to, u.stem));
}

/** Whether a name is taken in the target, by a topic or a folder of that stem. */
async function taken(to: string, u: Unit, stem: string): Promise<boolean> {
  if (u.file !== null) return exists(path.join(to, stem));
  return (await exists(path.join(to, `${stem}.md`))) || (await exists(path.join(to, stem)));
}

/** A stray file's name with the suffix before its extension: `notes.txt` → `notes-worktree.txt`. */
function suffixed(u: Unit, n: number): string {
  const tag = n === 1 ? "-worktree" : `-worktree-${n}`;
  if (u.file === null) return u.stem + tag;
  const ext = path.extname(u.file);
  return ext ? u.file.slice(0, -ext.length) + tag + ext : u.file + tag;
}

async function freeStem(to: string, u: Unit): Promise<string> {
  if (!(await taken(to, u, u.stem))) return u.stem;
  for (let n = 1; ; n++) {
    const stem = suffixed(u, n);
    if (!(await taken(to, u, stem))) return stem;
  }
}

/** Copies a folder's regular files, never writing over a file that is there. */
async function copyTree(from: string, to: string): Promise<void> {
  for (const rel of await treeFiles(from)) {
    const target = path.join(to, rel);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(path.join(from, rel), target, fs.constants.COPYFILE_EXCL);
  }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A Markdown link to `name` as an index or a topic writes it: `](name)`, `](./name)`, `](<name>)`. */
function linkTo(name: string, flags = ""): RegExp {
  return new RegExp(
    `(\\]\\(\\s*<?(?:\\./)?)${escapeRegExp(name)}(?=>?\\s*(?:"[^"]*"\\s*)?\\))`,
    flags,
  );
}

/** The topic's links into its folder, renamed with it: `](old/…` → `](new/…`. */
function renameFolderLinks(text: string, from: string, to: string): string {
  return text.replace(
    new RegExp(`(\\]\\(\\s*<?(?:\\./)?)${escapeRegExp(from)}/`, "g"),
    (_m, head: string) => `${head}${to}/`,
  );
}

async function readIndex(dir: string): Promise<string | null> {
  const file = path.join(dir, MEMORY_INDEX_FILENAME);
  try {
    if (!(await fs.lstat(file)).isFile()) return null;
    return await fs.readFile(file, "utf8");
  } catch {
    return null;
  }
}

/** The index line for a copied topic: the old index's, renamed with it, or one from its frontmatter. */
function indexLine(oldIndex: string, topic: string, copied: string, content: string): string {
  const pattern = linkTo(topic);
  const line = oldIndex.split("\n").find((l) => pattern.test(l));
  if (line !== undefined) return line.replace(pattern, (_m, head: string) => head + copied);
  const meta = parseMemoryFrontmatter(content, copied.slice(0, -3));
  const name = meta?.name ?? copied.slice(0, -3);
  return `- [${name}](${copied})${meta?.description ? ` — ${meta.description}` : ""}`;
}

/** Takes the scope's merge lock; false when a live process holds it. */
async function lock(dir: string): Promise<boolean> {
  const file = path.join(dir, MERGE_LOCK_FILENAME);
  try {
    await fs.writeFile(file, `${process.pid}\n`, { flag: "wx" });
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
  }
  const stat = await fs.lstat(file).catch(() => null);
  if (stat !== null && Date.now() - stat.mtimeMs < STALE_LOCK_MS) return false;
  await fs.writeFile(file, `${process.pid}\n`);
  return true;
}

interface ScopeRef {
  root: string;
  projectId: string;
  agentId: string;
  memory: string;
  key: string;
}

/** Merges one old worktree scope; true when it was merged by this call. */
async function mergeScope(ref: ScopeRef, log: (line: string) => void): Promise<boolean> {
  const from = path.join(ref.memory, ref.key);
  if (await isMergedWorktreeScope(from)) return false;
  const marker = await readWorkspaceMarker(from);
  if (marker === undefined || !path.isAbsolute(marker)) return false;
  const main = await mainWorktreePath(marker);
  const targetKey = workspaceMemoryKeyForRealPath(main);
  if (main === marker || targetKey === ref.key) return false;
  if (!(await lock(from))) return false;
  try {
    const to = await ensureWorkspaceMemoryDir({
      root: ref.root,
      projectId: ref.projectId,
      agentId: ref.agentId,
      workspaceKey: targetKey,
      workspacePath: main,
    });
    const oldIndex = (await readIndex(from)) ?? "";
    // Every topic that ends up in the target, copied now or already there from a run cut short
    // (or by hand): the index must link each of them.
    const topics: { topic: string; copied: string; content: string }[] = [];
    for (const u of unitsOf(await carriedEntries(from))) {
      if (await alreadyThere(from, to, u)) {
        if (u.topic !== null) {
          const content = await fs.readFile(path.join(to, u.topic), "utf8");
          topics.push({ topic: u.topic, copied: u.topic, content });
        }
        continue;
      }
      const stem = await freeStem(to, u);
      if (u.file !== null) {
        await fs.copyFile(path.join(from, u.file), path.join(to, stem), fs.constants.COPYFILE_EXCL);
        continue;
      }
      if (u.folder !== null) await copyTree(path.join(from, u.folder), path.join(to, stem));
      if (u.topic !== null) {
        const copied = `${stem}.md`;
        let content = await fs.readFile(path.join(from, u.topic), "utf8");
        if (stem !== u.stem && u.folder !== null)
          content = renameFolderLinks(content, u.stem, stem);
        await fs.writeFile(path.join(to, copied), content, { flag: "wx" });
        topics.push({ topic: u.topic, copied, content });
      }
      if (stem !== u.stem) {
        log(`[memory] ${ref.projectId}/${ref.agentId}: ${u.stem} from ${marker} kept as ${stem}`);
      }
    }
    const current = (await readIndex(to)) ?? "";
    const lines = topics
      .filter(({ copied }) => !linkTo(copied).test(current))
      .map(({ topic, copied, content }) => indexLine(oldIndex, topic, copied, content));
    if (lines.length > 0) {
      const head = current === "" || current.endsWith("\n") ? current : `${current}\n`;
      await atomicWriteFile(path.join(to, MEMORY_INDEX_FILENAME), `${head}${lines.join("\n")}\n`);
    }
    await fs.writeFile(
      path.join(from, MERGED_SCOPE_MARKER_FILENAME),
      `${targetKey}\n${main}\n`,
      "utf8",
    );
    log(`[memory] ${ref.projectId}/${ref.agentId}: merged the Memory of ${marker} into ${main}`);
    return true;
  } finally {
    await fs.rm(path.join(from, MERGE_LOCK_FILENAME), { force: true });
  }
}

/**
 * Merges every old linked-worktree scope of every Agent in the data root into its main checkout's
 * scope. Returns how many scopes it merged. A scope that fails is reported and left for the next
 * run; the others go on.
 */
export async function mergeWorktreeMemory(
  root: string,
  log: (line: string) => void = () => {},
): Promise<number> {
  let merged = 0;
  for (const { id: projectId, dir: projectDir } of await listProjectDirs(root)) {
    const agentsRoot = agentsDirFrom(projectDir);
    for (const agentId of await childDirNames(agentsRoot)) {
      if (await hasEvolutionFreezeSeal({ root, projectId, agentId })) continue;
      const memory = path.join(agentsRoot, agentId, "agent_state", "memory");
      for (const key of await childDirNames(memory)) {
        if (key === USER_SCOPE_KEY) continue;
        try {
          if (await mergeScope({ root, projectId, agentId, memory, key }, log)) merged++;
        } catch (err) {
          log(
            `[memory] ${projectId}/${agentId}: the worktree Memory in ${key} could not be merged ` +
              `(${err instanceof Error ? err.message : String(err)}); it stays where it is`,
          );
        }
      }
    }
  }
  return merged;
}

const runs = new Map<string, Promise<void>>();

/** {@link mergeWorktreeMemory}, once per data root per process; never rejects. */
export function ensureWorktreeMemoryMerged(
  root: string,
  log: (line: string) => void = () => {},
): Promise<void> {
  const key = path.resolve(root);
  let run = runs.get(key);
  if (run === undefined) {
    run = mergeWorktreeMemory(key, log).then(
      () => undefined,
      (err: unknown) => log(`[memory] worktree Memory merge skipped: ${String(err)}`),
    );
    runs.set(key, run);
  }
  return run;
}
