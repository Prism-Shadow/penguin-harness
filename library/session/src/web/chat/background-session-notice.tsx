/**
 * The line above the composer of a background conversation: one a program opened (`penguin run`, a
 * scheduled task, the API, a workbench) that is not in the sidebar. The conversation reads and
 * works like any other; the line says why the sidebar does not name it, and its action takes it
 * in for good.
 */
import { useState } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { Notice } from "@prismshadow/penguin-ui";
import { S, api, sessionCategory, toastApiError } from "@prismshadow/penguin-web/internal";

export function BackgroundSessionNotice({
  session,
  onKept,
}: {
  session: SessionInfo;
  /** The row the server answered with: one of the sidebar's now. */
  onKept: (session: SessionInfo) => void;
}) {
  const [busy, setBusy] = useState(false);
  if (sessionCategory(session) !== "background") return null;
  const keep = async () => {
    setBusy(true);
    try {
      onKept((await api.patchSession(session.sessionId, { archived: false })).session);
    } catch (err) {
      toastApiError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Notice
      tone="neutral"
      className="mb-2"
      action={{ label: S.chat.keepInSidebar, onClick: () => void keep(), disabled: busy }}
    >
      {S.chat.backgroundNotice}
    </Notice>
  );
}
