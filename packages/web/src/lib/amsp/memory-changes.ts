/**
 * Memory-change rows for the Task summary card and the side panel's memory view: classifies
 * structured file-tool writes (`write_file` / `edit_file`) against the Session's Memory root
 * (`<agent_state>/memory/`, see core's state/memory.ts for the on-disk layout) and merges
 * repeated changes of one topic file into a single row — the minimal record the displays
 * need: which file, in which scope, what kind of change, and when it last happened.
 *
 * Like the card of edited files, this only sees the structured signal: memory files touched
 * through an opaque `exec_command` shell (including deletions — no builtin delete tool
 * exists) are invisible here, so the rows are a summary of tool-recorded changes, not an
 * audit trail.
 */

/** How a memory file was changed: `write` = full-content write (write_file, which also creates), `edit` = in-place edit (edit_file). */
export type MemoryChangeOp = "write" | "edit";

/** One merged row: a memory file that was changed — a topic, or a file a topic keeps in its folder. */
export interface MemoryChangeRow {
  /** Memory scope the file belongs to: the Agent-wide User scope or one Workspace scope. */
  scope: "user" | "workspace";
  /** The Workspace scope's directory key (`memory/<key>/`); absent for the User scope. */
  scopeKey?: string;
  /** Path relative to the scope directory: `<topic>.md`, or `<topic>/<path>` for a file the topic keeps. */
  file: string;
  /** Merged summary op: `write` when any call wrote the whole file, else `edit`. */
  op: MemoryChangeOp;
  /** Execution start (message time) of the file's latest qualifying call. */
  atMs?: number;
}

/** A classified memory path (no op yet — the caller derives that from the tool name). */
export type MemoryPathClass = Omit<MemoryChangeRow, "op" | "atMs">;

/** A single change before merging. */
export type MemoryChangeEntry = MemoryPathClass & { op: MemoryChangeOp; atMs?: number };

/** Row identity used by "locate this row in the memory view" requests. */
export interface MemoryLocateTarget {
  scope: "user" | "workspace";
  scopeKey?: string;
  file: string;
}

/** The locate key of a row or target: one file within one scope. */
export function memoryRowKey(row: MemoryLocateTarget): string {
  return `${row.scope} ${row.scopeKey ?? ""} ${row.file}`;
}

/** Whether a scope-relative memory path names a file kept in a folder (`<folder>/<path>`) rather than a topic file directly in the scope. */
export function isFolderFilePath(file: string): boolean {
  return file.includes("/");
}

/**
 * The rows in display order: a file a topic keeps follows that topic's row when the topic is
 * among the rows too — wherever either was first seen — so a script written beside its memory
 * reads under it; everything else keeps its first-seen order.
 */
export function orderUnderTopics(rows: readonly MemoryChangeRow[]): MemoryChangeRow[] {
  const scopeOf = (row: MemoryChangeRow): string => `${row.scope} ${row.scopeKey ?? ""}`;
  const folderKey = (row: MemoryChangeRow): string =>
    isFolderFilePath(row.file)
      ? `${scopeOf(row)} ${row.file.split("/")[0]}`
      : `${scopeOf(row)} ${row.file.slice(0, -".md".length)}`;
  const topics = new Map<string, MemoryChangeRow>();
  for (const row of rows) if (!isFolderFilePath(row.file)) topics.set(folderKey(row), row);
  const ordered: MemoryChangeRow[] = [];
  const placed = new Set<MemoryChangeRow>();
  const place = (row: MemoryChangeRow): void => {
    if (placed.has(row)) return;
    placed.add(row);
    ordered.push(row);
  };
  for (const row of rows) {
    const topic = topics.get(folderKey(row));
    if (topic === undefined || placed.has(topic)) {
      place(row);
      continue;
    }
    place(topic);
    for (const other of rows) {
      if (isFolderFilePath(other.file) && folderKey(other) === folderKey(topic)) place(other);
    }
  }
  return ordered;
}

/**
 * Splits an absolute path into non-empty segments, tolerating either separator (server paths
 * may be Windows-style) and resolving `.` and `..` lexically; `..` never climbs above a drive.
 */
function segments(p: string): string[] {
  const out: string[] = [];
  for (const seg of p.split(/[\\/]/)) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (out.length > (out[0]?.endsWith(":") ? 1 : 0)) out.pop();
    } else out.push(seg);
  }
  return out;
}

/**
 * Classifies one file-tool path against the Memory root. Returns null when the path is not a
 * display-worthy memory change: outside `<agent_state>/memory/`, the scope directory itself,
 * a scope's `MEMORY.md` index under any casing (rewritten alongside almost every topic change —
 * listing it would double every row), or any dotfile or dot-directory (the `.workspace` marker,
 * temporary writes). A Windows-style Memory root is compared case-insensitively.
 */
export function classifyMemoryPath(filePath: string, agentState: string): MemoryPathClass | null {
  const root = [...segments(agentState), "memory"];
  const parts = segments(filePath);
  if (parts.length <= root.length + 1) return null;
  const win = /^(?:[A-Za-z]:|[\\/]{2})/.test(agentState) || agentState.includes("\\");
  for (let i = 0; i < root.length; i++) {
    const a = parts[i]!;
    const b = root[i]!;
    if (win ? a.toLowerCase() !== b.toLowerCase() : a !== b) return null;
  }
  const scope = parts[root.length]!;
  const scopeSeg = win ? scope.toLowerCase() : scope;
  if (scopeSeg.startsWith(".")) return null;
  const rel = parts.slice(root.length + 1);
  if (rel.some((s) => s.startsWith("."))) return null;
  if (rel.length === 1 && rel[0]!.toLowerCase() === "memory.md") return null;
  const file = rel.join("/");
  return scopeSeg === "user"
    ? { scope: "user", file }
    : { scope: "workspace", scopeKey: scopeSeg, file };
}

/**
 * Content equality of two aggregated row lists. The chat page re-derives rows from the
 * stream on every streamed message; consumers key effects (listing refetch, detail refetch)
 * and memos on the rows' identity, so the page keeps the previous array whenever this says
 * nothing actually changed — a streaming tick must not re-fire those effects.
 */
export function sameMemoryChanges(
  a: readonly MemoryChangeRow[],
  b: readonly MemoryChangeRow[],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ra = a[i]!;
    const rb = b[i]!;
    if (
      ra.scope !== rb.scope ||
      ra.scopeKey !== rb.scopeKey ||
      ra.file !== rb.file ||
      ra.op !== rb.op ||
      ra.atMs !== rb.atMs
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Merges the Task's classified changes into one row per file, preserving first-seen order.
 * A `write` dominates regardless of order — "wrote the file, then tweaked it" still
 * summarizes as a write, and "edited, then rewrote" even more so; `atMs` follows the
 * latest call.
 */
export function mergeMemoryChanges(entries: readonly MemoryChangeEntry[]): MemoryChangeRow[] {
  const rows = new Map<string, MemoryChangeRow>();
  for (const e of entries) {
    const k = memoryRowKey(e);
    const prev = rows.get(k);
    if (prev === undefined) {
      const row: MemoryChangeRow = { scope: e.scope, file: e.file, op: e.op };
      if (e.scopeKey !== undefined) row.scopeKey = e.scopeKey;
      if (e.atMs !== undefined) row.atMs = e.atMs;
      rows.set(k, row);
    } else {
      if (e.op === "write") prev.op = "write";
      if (e.atMs !== undefined) prev.atMs = e.atMs;
    }
  }
  return [...rows.values()];
}

/**
 * Merges several Tasks' row lists (in Task order) into one per-file list for the side
 * panel: the summary op stays write-dominant, `atMs` follows the latest Task's, order is
 * first appearance across the whole session.
 */
export function aggregateMemoryChanges(
  rowLists: readonly (readonly MemoryChangeRow[])[],
): MemoryChangeRow[] {
  const entries: MemoryChangeEntry[] = [];
  for (const rows of rowLists) {
    for (const row of rows) {
      const entry: MemoryChangeEntry = { scope: row.scope, file: row.file, op: row.op };
      if (row.scopeKey !== undefined) entry.scopeKey = row.scopeKey;
      if (row.atMs !== undefined) entry.atMs = row.atMs;
      entries.push(entry);
    }
  }
  return mergeMemoryChanges(entries);
}
