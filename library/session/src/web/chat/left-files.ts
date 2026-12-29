/**
 * What was attached in a conversation that has gone, for the page that says so
 * (gone-conversation.tsx): the tray of its composer, uploads in flight included, or after a reload
 * what this browser kept of it. Everything kept for the conversation itself is dropped with it, so
 * the page keeps the files under a name of its own (kept-files.ts `leftFilesDraft`).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AttachmentTray,
  forgetSessionFiles,
  keepFiles,
  leftFilesDraft,
  takeUpDraftUploads,
  useAuth,
} from "@prismshadow/penguin-web/internal";

export function useLeftFiles(goneSessionId: string | null): {
  /** Null while no conversation has gone. */
  tray: AttachmentTray | null;
  /** The composer of `sessionId` goes off the page: true when that conversation has gone. */
  take: (sessionId: string, tray: AttachmentTray) => boolean;
  /** Gives the files to the Project's new-chat draft. */
  passOn: (projectId: string) => void;
} {
  const userId = useAuth().user?.userId;
  const gone = useRef(goneSessionId);
  gone.current = goneSessionId;
  const held = useRef<{ sessionId: string; tray: AttachmentTray } | null>(null);
  const [tray, setTray] = useState<AttachmentTray | null>(null);

  const take = useCallback((sessionId: string, left: AttachmentTray) => {
    if (sessionId !== gone.current) return false;
    held.current = { sessionId, tray: left };
    return true;
  }, []);

  // The composer's own cleanup, which hands its tray over, has run by now: React runs those first.
  useEffect(() => {
    if (goneSessionId === null || userId === undefined) return undefined;
    if (held.current?.sessionId !== goneSessionId) {
      held.current = { sessionId: goneSessionId, tray: new AttachmentTray() };
    }
    const mine = held.current;
    setTray(mine.tray);
    // The deletion drops the conversation's files by their ids, which stay the same here.
    void forgetSessionFiles(goneSessionId).then(() => {
      if (held.current === mine) keepFiles(mine.tray, leftFilesDraft(userId, goneSessionId));
    });
    return () => {
      setTray(null);
      if (held.current !== mine) return;
      held.current = null;
      mine.tray.dispose();
    };
  }, [goneSessionId, userId]);

  const passOn = useCallback(
    (projectId: string) => {
      const left = held.current?.tray;
      if (left === undefined || left.isEmpty || userId === undefined) return;
      held.current = null;
      takeUpDraftUploads(userId, projectId, left);
    },
    [userId],
  );
  return useMemo(() => ({ tray, take, passOn }), [tray, take, passOn]);
}
