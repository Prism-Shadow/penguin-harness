/**
 * Which of the files a conversation's replies name exist in its Workspace.
 *
 * The server says so beside the messages, so the file cards stand with them. The answers are kept
 * with the Session (session-ui-state): a page that shows the conversation again has its cards in the
 * first frame too, at their height, and asks the server behind it.
 * A file it did not say anything about (an older server, a slow disk) is asked for, and the messages
 * wait for that answer for `FILES_WAIT_MS` at most. What comes later joins its card off the screen.
 *
 * An answer holds for the replies that had ended when it was given. A Task may write or delete a
 * file that was named before, so the reply of one that ends later asks anew (`ended`).
 */
import { useEffect, useMemo, useState } from "react";
import { api, isFilePathLike, toWorkspaceRelative } from "@prismshadow/penguin-web/internal";
import type { ChatItem, NamedFilesReading } from "@prismshadow/penguin-web/internal";
import { ensureSessionUiSnapshot, readSessionUiSnapshot } from "./session-ui-state";

/** The longest the messages wait for the files their replies name. */
export const FILES_WAIT_MS = 600;
const PATHS_PER_REQUEST = 100;

export interface NamedFiles {
  /** The messages are on the screen: what a card learns from now on may not move them. */
  shown: boolean;
  /** Takes what the server said beside the messages, but not of a file that a later reply names. */
  told: (said: NamedFilesReading, items: readonly ChatItem[], workspace: string | null) => void;
  /** Forgets what was said before the newest of these replies ended about the files they name. */
  ended: (items: readonly ChatItem[], workspace: string | null) => void;
  /** Those of these that exist, as last answered. */
  existing: (paths: readonly string[]) => ReadonlySet<string>;
  /** Those of these nobody has answered for. */
  unknown: (paths: readonly string[]) => string[];
  /**
   * Asks the server, once per page, and again for a file that does not exist once a Task has ended
   * (it may have written it). Resolves once it has answered, or can't.
   */
  ask: (paths: readonly string[]) => Promise<void>;
}

/** The file paths in inline code of raw Markdown, each once, in order of appearance. */
export function extractFilePaths(markdown: string): string[] {
  const out = new Set<string>();
  for (const m of markdown.matchAll(/`([^`\n]+)`/g)) {
    const text = m[1]!.trim();
    if (isFilePathLike(text)) out.add(text);
  }
  return [...out];
}

/** The Workspace-relative paths a reply names, each once; a path outside the Workspace is left out. */
export function filesNamedIn(markdown: string, workspace: string | null): string[] {
  const out = new Set<string>();
  for (const raw of extractFilePaths(markdown)) {
    const path = toWorkspaceRelative(raw, workspace);
    if (path !== null) out.add(path);
  }
  return [...out];
}

/** One page's reading of a Session's files. Cards that ask in one commit share a request. */
export function createNamedFiles(scopeKey: string | null, sessionId: string | null): NamedFiles {
  const own = new Map<string, boolean>();
  const answers = (write: boolean) =>
    (write ? ensureSessionUiSnapshot : readSessionUiSnapshot)(scopeKey, sessionId)?.files ?? own;
  /** Being asked, or answered since the page opened. */
  const asked = new Map<string, Promise<void>>();
  let next: { paths: string[]; done: Promise<void> } | null = null;
  let ownUntil = -Infinity;
  let ownAsOf = -Infinity;

  /** Keeps what the server said of these, unless they are being asked anew; says whether it did. */
  const read = async (paths: string[], done: Promise<void>): Promise<boolean> => {
    if (sessionId === null) return false;
    try {
      const existing = new Set((await api.statSessionFiles(sessionId, paths)).existing);
      const held = answers(true);
      for (const p of paths) if (asked.get(p) === done) held.set(p, existing.has(p));
      return true;
    } catch {
      return false;
    }
  };
  const flush = async ({ paths, done }: { paths: string[]; done: Promise<void> }) => {
    const chunks: string[][] = [];
    for (let i = 0; i < paths.length; i += PATHS_PER_REQUEST)
      chunks.push(paths.slice(i, i + PATHS_PER_REQUEST));
    await Promise.all(
      chunks.map(async (chunk) => {
        if (await read(chunk, done)) return;
        for (const p of chunk) if (asked.get(p) === done) asked.delete(p);
      }),
    );
  };
  return {
    shown: false,
    existing: (paths) => {
      const held = answers(false);
      return new Set(paths.filter((p) => held.get(p)));
    },
    unknown: (paths) => {
      const held = answers(false);
      return paths.filter((p) => !held.has(p));
    },
    told: (said, items, workspace) => {
      // Once per reading: a page that shows the conversation again finds the one of the last visit.
      if (said.asOf <= (readSessionUiSnapshot(scopeKey, sessionId)?.filesAsOf ?? ownAsOf)) return;
      const snapshot = ensureSessionUiSnapshot(scopeKey, sessionId);
      if (snapshot) snapshot.filesAsOf = said.asOf;
      else ownAsOf = said.asOf;
      const later = items.filter((i) => i.kind === "task_stats" && (i.atMs ?? 0) > said.asOf);
      const changed = new Set(filesOfReplies(later, workspace));
      const take = (names: readonly string[], exists: boolean) => {
        for (const name of names) {
          const path = toWorkspaceRelative(name, workspace);
          if (path === null || changed.has(path)) continue;
          answers(true).set(path, exists);
          asked.set(path, Promise.resolve());
        }
      };
      take(said.existing, true);
      take(said.missing, false);
    },
    ended: (items, workspace) => {
      const until = readSessionUiSnapshot(scopeKey, sessionId)?.filesUntil ?? ownUntil;
      let newest = until;
      for (let i = items.length - 1; i >= 0; i -= 1) {
        const item = items[i]!;
        if (item.kind !== "task_stats" || item.atMs === undefined) continue;
        if (item.atMs <= until) break;
        newest = Math.max(newest, item.atMs);
        for (const p of filesNamedIn(item.assistantText, workspace)) {
          answers(false).delete(p);
          asked.delete(p);
        }
      }
      if (newest === until) return;
      for (const [p, exists] of answers(false)) if (!exists) asked.delete(p);
      const snapshot = ensureSessionUiSnapshot(scopeKey, sessionId);
      if (snapshot) snapshot.filesUntil = newest;
      else ownUntil = newest;
    },
    ask: async (paths) => {
      for (const p of paths) {
        if (asked.has(p)) continue;
        if (next === null) {
          const batch = { paths: [] as string[], done: Promise.resolve() };
          batch.done = Promise.resolve().then(() => {
            next = null;
            return flush(batch);
          });
          next = batch;
        }
        next.paths.push(p);
        asked.set(p, next.done);
      }
      // Asked anew meanwhile, as a Task ended: the newer answer is the one to wait for.
      let waited: (Promise<void> | undefined)[];
      do {
        waited = paths.map((p) => asked.get(p));
        await Promise.all(waited);
      } while (paths.some((p, i) => asked.has(p) && asked.get(p) !== waited[i]));
    },
  };
}

/** The files named by the finished replies among these items. */
function filesOfReplies(items: readonly ChatItem[], workspace: string | null): string[] {
  return [
    ...new Set(
      items.flatMap((item) =>
        item.kind === "task_stats" ? filesNamedIn(item.assistantText, workspace) : [],
      ),
    ),
  ];
}

/**
 * The files of the conversation on this page, and whether its messages may be shown: once the
 * files the first ones name are known. Older turns are asked about as they join.
 */
export function useNamedFiles({
  scopeKey,
  sessionId,
  workspace,
  arrived,
  items,
  older,
  said,
}: {
  scopeKey: string | null;
  sessionId: string | null;
  workspace: string | null;
  /** The first messages are here. */
  arrived: boolean;
  items: readonly ChatItem[];
  /** The turns read behind them; its identity changes as more join. */
  older: readonly ChatItem[];
  /** What the server said beside the messages it sent last. */
  said: NamedFilesReading | null;
}): { files: NamedFiles; settled: boolean } {
  const files = useMemo(() => createNamedFiles(scopeKey, sessionId), [scopeKey, sessionId]);
  // While rendering, and on every render: the items grow in place, and the card of a reply that
  // just ended is drawn in this commit.
  if (arrived) {
    files.ended(items, workspace);
    if (said !== null) files.told(said, items, workspace);
  }
  const [settledFor, setSettledFor] = useState<NamedFiles | null>(null);
  const opening = arrived && settledFor !== files;
  // Read once for an opening: later replies ask for their own files as they finish.
  const missing = useMemo(
    () => (opening ? files.unknown(filesOfReplies(items, workspace)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [opening, files, workspace],
  );
  useEffect(() => {
    if (!opening) return;
    let left = false;
    const settle = () => {
      if (!left) setSettledFor(files);
    };
    const limit = window.setTimeout(settle, FILES_WAIT_MS);
    void files.ask(missing).then(settle);
    return () => {
      left = true;
      window.clearTimeout(limit);
    };
  }, [opening, files, missing]);
  useEffect(() => {
    if (older.length > 0) void files.ask(filesOfReplies(older, workspace));
  }, [files, older, workspace]);
  const settled = settledFor === files || (arrived && missing.length === 0);
  useEffect(() => {
    files.shown = settled;
  }, [files, settled]);
  return { files, settled };
}
