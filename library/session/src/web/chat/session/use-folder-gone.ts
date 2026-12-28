/**
 * Whether the folder a conversation works in can still be used. A Session keeps its folder for
 * good, so a conversation whose folder was deleted, may not be read or is on a drive that isn't
 * connected cannot go on: the line over its message box says which (body/folder-gone-line.tsx)
 * before anything is sent, and for as long as it is true.
 *
 * It is asked for when the conversation opens, when a run starts or ends (a run may be what
 * deleted it), when the window comes back to the front, which is where somebody who moved the
 * folder or put it back comes from, and when the server is back; and every few seconds while it is
 * gone.
 * One look at a time: a drive that doesn't answer may take minutes to say so.
 * An answer that never came (the server or its machine out of reach) says nothing about the folder.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { WorkspaceTrouble } from "@prismshadow/penguin-server/api";
import { ApiError, api, useServerReach } from "@prismshadow/penguin-web/internal";

/** How often a folder that is gone is looked for again. */
const LOOK_AGAIN_MS = 5_000;

export interface FolderGone {
  /** What is wrong with it; null while nothing is, or nobody can say. */
  trouble: WorkspaceTrouble | null;
  /** How many messages went nowhere for it: each one points at the way on. */
  refusals: number;
}

const THERE: FolderGone = { trouble: null, refusals: 0 };

export function useFolderGone(
  /** The Session to ask about; null for none, or while its machine is known to be away. */
  sessionId: string | null,
  /** Whether a run of the conversation is going on. */
  running: boolean,
): {
  folder: FolderGone;
  /** Takes in a refusal: true when it was for the folder, which the line then says. */
  refusedForFolder: (err: unknown) => boolean;
} {
  const [answer, setAnswer] = useState<{ of: string | null; folder: FolderGone }>({
    of: null,
    folder: THERE,
  });
  const folder = answer.of === sessionId ? answer.folder : THERE;
  const current = useRef(sessionId);
  current.current = sessionId;

  const settle = useCallback((of: string, next: (now: FolderGone) => FolderGone) => {
    if (current.current !== of) return;
    setAnswer((prev) => {
      const now = prev.of === of ? prev.folder : THERE;
      const then = next(now);
      const same = then.trouble === now.trouble && then.refusals === now.refusals;
      // Nothing wrong, and nothing was: the first answer about a conversation draws nothing.
      return same && (prev.of === of || (prev.folder === THERE && then === THERE))
        ? prev
        : { of, folder: then };
    });
  }, []);

  /** The look under way, and whether something happened since that it may have missed. */
  const underWay = useRef<{ of: string; again: boolean } | null>(null);
  const look = useCallback(
    async (again = true) => {
      const of = current.current;
      if (of === null) return;
      if (underWay.current?.of === of) {
        underWay.current.again ||= again;
        return;
      }
      const mine = { of, again: false };
      underWay.current = mine;
      try {
        const { workspaceTrouble: trouble } = await api.statSessionFiles(of, []);
        settle(of, (now) => (trouble === undefined ? THERE : { ...now, trouble }));
      } catch {
        // Not an answer: what was known stands.
      }
      if (underWay.current !== mine) return;
      underWay.current = null;
      if (mine.again) void look();
    },
    [settle],
  );

  const here = useServerReach() === "here";
  useEffect(() => {
    if (sessionId !== null && here) void look();
  }, [sessionId, running, here, look]);

  useEffect(() => {
    if (sessionId === null) return;
    const onFront = () => {
      if (document.visibilityState === "visible") void look();
    };
    window.addEventListener("focus", onFront);
    return () => window.removeEventListener("focus", onFront);
  }, [sessionId, look]);

  const gone = folder.trouble !== null;
  useEffect(() => {
    if (!gone) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void look(false);
    }, LOOK_AGAIN_MS);
    return () => clearInterval(id);
  }, [gone, look]);

  const refusedForFolder = useCallback(
    (err: unknown) => {
      const of = current.current;
      const trouble = err instanceof ApiError ? err.details?.workspaceTrouble : undefined;
      if (of === null || trouble === undefined) return false;
      settle(of, (now) => ({
        trouble: trouble as WorkspaceTrouble,
        refusals: now.refusals + 1,
      }));
      return true;
    },
    [settle],
  );

  return { folder, refusedForFolder };
}
