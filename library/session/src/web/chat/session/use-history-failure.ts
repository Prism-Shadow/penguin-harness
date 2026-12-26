/**
 * Why the conversation in front could not be read, held while it is read again: a message that went
 * with every try and came back with the next refusal would only flicker. `asking` says that a try is
 * under way; the message goes once the messages are there.
 */
import { useRef } from "react";
import { ApiError, mayPass } from "@prismshadow/penguin-web/internal";

export interface HistoryFailure {
  error: string;
  cause: unknown;
  asking: boolean;
}

/**
 * Whether the page asks for it again by itself. A read of a conversation on a machine that gave up
 * waits for the machine's return instead (HistoryLoadFailed), unless this server answered with an
 * error of its own, which has a status and says nothing about the machine.
 */
export function asksAgain(cause: unknown, onMachine: boolean): boolean {
  return mayPass(cause) && (!onMachine || (cause instanceof ApiError && cause.status !== 0));
}

export function useHistoryFailure(
  sessionId: string | null,
  stream: { loading: boolean; error: string | null; errorCause: unknown },
): HistoryFailure | null {
  const held = useRef<{ sessionId: string | null; error: string; cause: unknown } | null>(null);
  if (stream.error !== null)
    held.current = { sessionId, error: stream.error, cause: stream.errorCause };
  else if (!stream.loading || held.current?.sessionId !== sessionId) held.current = null;
  const now = held.current;
  return now === null
    ? null
    : { error: now.error, cause: now.cause, asking: stream.error === null };
}
