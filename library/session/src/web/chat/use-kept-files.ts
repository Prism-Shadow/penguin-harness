import { useEffect } from "react";
import {
  keepFiles,
  sessionFilesDraft,
  useAuth,
  type AttachmentTray,
} from "@prismshadow/penguin-web/internal";

/**
 * Keeps what a conversation's composer has attached in this browser, beside the cached text
 * (use-session-draft.ts), and puts it back after a reload or a restart.
 */
export function useKeptFiles(tray: AttachmentTray, sessionId: string | undefined): void {
  const userId = useAuth().user?.userId;
  useEffect(() => {
    if (userId !== undefined && sessionId !== undefined) {
      keepFiles(tray, sessionFilesDraft(userId, sessionId));
    }
  }, [tray, userId, sessionId]);
}
