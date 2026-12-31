/**
 * Whether the folder a conversation works in can still be used. A Session keeps its folder for
 * good, so when that is gone the line over the message box says so (body/folder-gone-line.tsx),
 * before anything is sent and for as long as it is true.
 *
 * The server is asked when the conversation opens, when a run starts or ends (a run may be what
 * deleted it), when the window comes back to the front, and every few seconds while the folder is
 * gone. No answer (the server or its machine out of reach) says nothing about the folder.
 */
import { useCallback, useEffect, useState } from "react";
import type { WorkspaceTrouble } from "@prismshadow/penguin-server/api";
import { ApiError, api } from "@prismshadow/penguin-web/internal";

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
  const [known, setKnown] = useState({ of: sessionId, ...THERE });
  const folder = known.of === sessionId ? known : THERE;
  const isGone = folder.trouble !== null;

  useEffect(() => {
    if (sessionId === null) return;
    let isOver = false;
    let isLooking = false;
    const look = async () => {
      // One look at a time: a drive that doesn't answer may take minutes to say so.
      if (isLooking || document.visibilityState !== "visible") return;
      isLooking = true;
      const answer = await api.statSessionFiles(sessionId, []).catch(() => null);
      isLooking = false;
      if (isOver || answer === null) return;
      const trouble = answer.workspaceTrouble ?? null;
      setKnown((was) => ({
        of: sessionId,
        trouble,
        refusals: was.of === sessionId && trouble !== null ? was.refusals : 0,
      }));
    };
    void look();
    window.addEventListener("focus", look);
    const timer = isGone ? setInterval(look, LOOK_AGAIN_MS) : undefined;
    return () => {
      isOver = true;
      window.removeEventListener("focus", look);
      clearInterval(timer);
    };
  }, [sessionId, running, isGone]);

  const refusedForFolder = useCallback(
    (err: unknown) => {
      const trouble = err instanceof ApiError ? err.details?.workspaceTrouble : undefined;
      if (trouble === undefined) return false;
      setKnown((was) => ({
        of: sessionId,
        trouble: trouble as WorkspaceTrouble,
        refusals: was.of === sessionId ? was.refusals + 1 : 1,
      }));
      return true;
    },
    [sessionId],
  );
  return { folder, refusedForFolder };
}
