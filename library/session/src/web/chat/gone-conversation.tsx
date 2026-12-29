/**
 * The chat page's place when its conversation has gone: deleted in another window or on another
 * device while it was open here, or a link to one that does not exist. It says so and stays, so
 * nothing typed after that lands in another conversation. What was typed and not sent stays with
 * it, to copy or to start a new chat with.
 */
import { useEffect, useState } from "react";
import { Button, CopyButton, EmptyState, Textarea } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";

export function GoneConversation({
  deleted,
  typed,
  keep,
  onNewChat,
  onOverview,
}: {
  /** It was open here, or this window knows that it was deleted; otherwise a dead link. */
  deleted: boolean;
  /** What was typed in it and not sent. */
  typed: () => string;
  /** Stores that text for a reload, in this browser only: the account has no such conversation. */
  keep: (text: string) => void;
  /** Starts a new chat with the text waiting in it; null in company mode, which has none. */
  onNewChat: ((text: string) => void) | null;
  onOverview: () => void;
}) {
  const [text] = useState(() => (typed().trim() ? typed() : ""));
  useEffect(() => keep(text), [keep, text]);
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
                <Button onClick={() => onNewChat(text)}>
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
