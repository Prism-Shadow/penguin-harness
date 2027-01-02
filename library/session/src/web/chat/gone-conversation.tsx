/**
 * The chat page's place when its conversation has gone: deleted in another window or on another
 * device while it was open here, or a link to one that does not exist. It says so and stays, so
 * nothing typed after that lands in another conversation. What was typed and not sent stays with
 * it, to copy or to start a new chat with.
 */
import { useEffect, useState } from "react";
import { Button, CopyButton, EmptyState, Textarea } from "@prismshadow/penguin-ui";
import { S, useAuth } from "@prismshadow/penguin-web/internal";
import {
  browserStorage,
  clearDraft,
  goneDraftKey,
  loadDraft,
  saveDraft,
  sessionDraftKey,
} from "./draft-cache";

export function GoneConversation({
  sessionId,
  deleted,
  onNewChat,
  onOverview,
}: {
  sessionId: string;
  /** This window heard that it was deleted; otherwise the server has no such conversation. */
  deleted: boolean;
  /** Starts a new chat with the text waiting in it; null in company mode, which has none. */
  onNewChat: ((text: string) => void) | null;
  onOverview: () => void;
}) {
  const userId = useAuth().user?.userId ?? "";
  const goneKey = goneDraftKey(userId, sessionId);
  const [text, setText] = useState("");
  // The composer stores what it held as it goes, before this runs. The account keeps no draft of a
  // conversation it does not have, so the text moves to where only this browser reads it.
  useEffect(() => {
    const key = sessionDraftKey(userId, sessionId);
    const { text: typed } = loadDraft(key);
    if (typed?.trim()) saveDraft(goneKey, { text: typed }, browserStorage);
    clearDraft(key);
    setText(loadDraft(goneKey, browserStorage).text ?? "");
  }, [userId, sessionId, goneKey]);
  return (
    // Measured against the pane: the empty state wraps its action tightly and does not shrink it.
    <div className="@container">
      <EmptyState
        // The box with the caret is gone: whoever cannot see that hears it.
        title={deleted ? <span role="alert">{S.chat.sessionDeleted}</span> : S.chat.sessionNotFound}
        {...(deleted ? {} : { description: S.chat.sessionNotFoundHint })}
        action={
          <div className="flex w-[min(28rem,100cqw)] flex-col items-center gap-4 px-4">
            {text && (
              <div className="w-full text-left">
                <Textarea label={S.chat.typedBefore} readOnly rows={4} value={text} />
              </div>
            )}
            <div className="flex items-center gap-2">
              {onNewChat ? (
                <Button
                  onClick={() => {
                    clearDraft(goneKey, browserStorage);
                    onNewChat(text);
                  }}
                >
                  {text ? S.chat.newChatWithTyped : S.nav.newChat}
                </Button>
              ) : (
                <Button onClick={onOverview}>{S.company.backToOverview}</Button>
              )}
              {text && <CopyButton text={text} label={S.common.copy} />}
            </div>
          </div>
        }
      />
    </div>
  );
}
