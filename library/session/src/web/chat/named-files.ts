/**
 * Which of the files a conversation's replies name exist in its Workspace.
 *
 * The answers are kept with the Session (session-ui-state), so a page that shows the conversation
 * again draws its file cards in the first frame, at their height, and asks the server behind it.
 * On the first visit the answer comes with the messages: they are shown once the files their
 * replies name are known, or after `FILES_WAIT_MS`.
 */
import { useEffect, useMemo, useState } from "react";
import { api, isFilePathLike, toWorkspaceRelative } from "@prismshadow/penguin-web/internal";
import type { ChatItem } from "@prismshadow/penguin-web/internal";
import { ensureSessionUiSnapshot, readSessionUiSnapshot } from "./session-ui-state";

/** The longest the messages wait for the files their replies name. */
export const FILES_WAIT_MS = 600;
const PATHS_PER_REQUEST = 100;

export interface NamedFiles {
  /** Which of these exist, as last answered; null while one of them never was. */
  known: (paths: readonly string[]) => ReadonlySet<string> | null;
  /**
   * Asks the server, once per page for a file that exists and each time for one that does not (a
   * later Task may write it); null when it cannot say.
   */
  ask: (paths: readonly string[]) => Promise<ReadonlySet<string> | null>;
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
  /** Being asked, or answered with yes since the page opened. */
  const asked = new Map<string, Promise<void>>();
  let next: { paths: string[]; done: Promise<void> } | null = null;

  const known: NamedFiles["known"] = (paths) => {
    const held = answers(false);
    return paths.every((p) => held.has(p)) ? new Set(paths.filter((p) => held.get(p))) : null;
  };
  /** Keeps what the server said of these; says whether it did. */
  const read = async (paths: string[]): Promise<boolean> => {
    if (sessionId === null) return false;
    try {
      const existing = new Set((await api.statSessionFiles(sessionId, paths)).existing);
      const held = answers(true);
      for (const p of paths) held.set(p, existing.has(p));
      return true;
    } catch {
      return false;
    }
  };
  const flush = async (paths: string[]) => {
    const chunks: string[][] = [];
    for (let i = 0; i < paths.length; i += PATHS_PER_REQUEST)
      chunks.push(paths.slice(i, i + PATHS_PER_REQUEST));
    await Promise.all(
      chunks.map(async (chunk) => {
        const said = await read(chunk);
        const held = answers(false);
        for (const p of chunk) if (!said || !held.get(p)) asked.delete(p);
      }),
    );
  };
  return {
    known,
    ask: async (paths) => {
      for (const p of paths) {
        if (asked.has(p)) continue;
        if (next === null) {
          const batch = { paths: [] as string[], done: Promise.resolve() };
          batch.done = Promise.resolve().then(() => {
            next = null;
            return flush(batch.paths);
          });
          next = batch;
        }
        next.paths.push(p);
        asked.set(p, next.done);
      }
      await Promise.all(paths.map((p) => asked.get(p)));
      return known(paths);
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
}: {
  scopeKey: string | null;
  sessionId: string | null;
  workspace: string | null;
  /** The first messages are here. */
  arrived: boolean;
  items: readonly ChatItem[];
  /** The turns read behind them; its identity changes as more join. */
  older: readonly ChatItem[];
}): { files: NamedFiles; settled: boolean } {
  const files = useMemo(() => createNamedFiles(scopeKey, sessionId), [scopeKey, sessionId]);
  const [settledFor, setSettledFor] = useState<NamedFiles | null>(null);
  const opening = arrived && settledFor !== files;
  // Read once for an opening: later replies ask for their own files as they finish.
  const missing = useMemo(
    () =>
      opening ? filesOfReplies(items, workspace).filter((p) => files.known([p]) === null) : [],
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
  return { files, settled: settledFor === files || (arrived && missing.length === 0) };
}
