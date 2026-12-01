/**
 * The transcript's place when a conversation's history could not be read.
 *
 * The read's own failure is the headline: what failed, the error in words under it, and a Retry.
 * When a contributor knows better — for a conversation on a machine the server cannot reach right
 * now, the machine's state rather than the transport's error — its contributed standing
 * (ChatModule.offlineHistory) says so instead: its sentence is the headline, its own hint the
 * sentence under it, its own recovery press beside it, and its retry row (the attempt and the
 * countdown to it, or where it stopped with Retry) in the notice's body. The read's error is
 * never lost: it waits in the fold the standing names. The history loads again on its own once
 * the standing's subject is back — the link the seam resolves says when.
 *
 * Both are the UI package's one "could not load" notice (`LoadFailed`), so the two states, which
 * replace each other in the same place, read as one surface.
 */
import { useEffect, useRef } from "react";
import { ICONS, LoadFailed, exceptionReport, isReportable } from "@prismshadow/penguin-ui";
import { S, machineForSession, useServerLink } from "@prismshadow/penguin-web/internal";
import { conversationViews } from "./conversation-views";

export function HistoryLoadFailed({
  projectId,
  sessionId,
  error,
  cause,
  onRetry,
}: {
  projectId: string | null;
  sessionId: string;
  /** The read's error, in words. */
  error: string;
  /** What the read threw: a defect (not the person's to fix) offers 「[报告问题]」. */
  cause?: unknown;
  /** Reads the history again. */
  onRetry: () => void;
}) {
  const machineId = machineForSession(sessionId);
  const link = useServerLink(machineId);
  // The contributor's half of the notice — its sentence, its hint, its recovery press and its
  // retry row — is the contributed standing's (ChatModule.offlineHistory); null while nothing
  // is known to be wrong with the subject, in which case the read's own failure is the notice.
  const standing = conversationViews().useStanding(projectId, machineId);

  // Back from being away: read the history again, once per return. A failure while the subject
  // still reads as connected waits for a Retry — nothing about it is known to have changed.
  const wasAway = useRef(false);
  useEffect(() => {
    if (link === null || link === "unknown") return;
    if (link !== "connected") {
      wasAway.current = true;
      return;
    }
    if (!wasAway.current) return;
    wasAway.current = false;
    onRetry();
  }, [link, onRetry]);

  if (standing === null) {
    return (
      <LoadFailed
        title={S.chat.historyLoadFailed}
        description={error}
        action={{ label: S.common.retry, onClick: onRetry }}
        report={
          isReportable(cause)
            ? () =>
                exceptionReport(cause, { what: "the conversation's history could not be loaded" })
            : null
        }
      />
    );
  }

  return (
    <LoadFailed
      glyph={ICONS.server}
      title={standing.headline}
      description={standing.hint ?? error}
      action={standing.action ?? { label: S.common.retry, onClick: onRetry }}
      details={{ title: standing.details ?? S.chat.historyLoadFailed, text: error }}
    >
      {standing.retry}
    </LoadFailed>
  );
}
