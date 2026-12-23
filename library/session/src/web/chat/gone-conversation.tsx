/**
 * The chat page's place when its conversation has gone: deleted in another window or on another
 * device while it was open here, or a link to one that does not exist. It says so and stays, so
 * nothing typed after that lands in another conversation. What was typed and not sent stays with
 * it, to copy or to start a new chat with.
 */
import { useEffect, useId, useState } from "react";
import { Button, CopyButton, Label, Textarea } from "@prismshadow/penguin-kit";
import { SearchXIcon, Trash2Icon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";

import { PaneState } from "./body/transcript-parts";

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
  /** Stores that text again: whoever deleted the conversation has cleared it from this browser. */
  keep: () => void;
  /** Starts a new chat with the text waiting in it; null in company mode, which has none. */
  onNewChat: ((text: string) => void) | null;
  onOverview: () => void;
}) {
  const [text] = useState(() => (typed().trim() ? typed() : ""));
  useEffect(keep, [keep]);
  const id = useId();
  const next = onNewChat ? (
    <Button onClick={() => onNewChat(text)}>
      {text ? S.chat.newChatWithTyped : S.nav.newChat}
    </Button>
  ) : (
    <Button onClick={onOverview}>{S.company.backToOverview}</Button>
  );
  return (
    <PaneState
      icon={deleted ? <Trash2Icon /> : <SearchXIcon />}
      // The box with the caret is gone: whoever cannot see that hears it.
      title={deleted ? <span role="alert">{S.chat.sessionDeleted}</span> : S.chat.sessionNotFound}
      description={deleted ? null : S.chat.sessionNotFoundHint}
    >
      {text && (
        <div className="flex w-full flex-col gap-2">
          <Label htmlFor={id}>{S.chat.typedBefore}</Label>
          <Textarea id={id} readOnly value={text} className="max-h-60 resize-none text-wrap" />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {next}
        {text && (
          <CopyButton variant="outline" size="default" value={text}>
            {S.common.copy}
          </CopyButton>
        )}
      </div>
    </PaneState>
  );
}
