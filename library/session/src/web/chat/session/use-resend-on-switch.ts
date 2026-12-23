/**
 * A model chosen on the card of a failed request: once the conversation is on that model, the
 * message goes to it by itself, so choosing is all there is to do. Given up as soon as anything
 * else happens (the switch was stopped, another message went out, another conversation came to
 * the front); the card's Retry is there in any case.
 */
import { useCallback, useEffect, useState } from "react";
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import { sameModelRef } from "@prismshadow/penguin-web/internal-hub";

import { runEnd } from "../run-end";
import type { SessionStreamState } from "../use-session-stream";

export function useResendOnSwitch(
  sessionId: string | null,
  stream: Pick<SessionStreamState, "model" | "version" | "taskState">,
  resend: () => Promise<void>,
): (to: ModelRefDto) => void {
  const { model, version, taskState } = stream;
  const [asked, setAsked] = useState<{
    sessionId: string | null;
    /** The line the failed run ended on. */
    failure: number | undefined;
    to: ModelRefDto;
  } | null>(null);
  useEffect(() => {
    if (asked === null || (asked.sessionId === sessionId && taskState !== "idle")) return;
    const { at, switchedTo } = runEnd(model.items, false);
    const stopped = model.items
      .slice(at + 1)
      .some((item) => item.kind === "compaction" && item.status === "aborted");
    if (asked.sessionId !== sessionId || model.items[at]?.id !== asked.failure || stopped) {
      setAsked(null);
      return;
    }
    if (switchedTo === undefined || !sameModelRef(switchedTo, asked.to)) return;
    setAsked(null);
    void resend().catch(() => undefined); // it has said why itself
    // The items are mutated in place; `version` is the change signal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, sessionId, version, model, taskState, resend]);
  return useCallback(
    (to) => setAsked({ sessionId, failure: model.items[runEnd(model.items, false).at]?.id, to }),
    [sessionId, model],
  );
}
