/**
 * What the pointer's moves over the session list come to: which conversation is asked for, and
 * when what was asked is dropped (ask-ahead.tsx has the list and the request).
 */

/** How long the pointer rests on a row before its conversation is asked for. */
export const REST_MS = 80;
/** A visit follows its press within this; the answer to a press that led nowhere is dropped. */
export const PRESSED_MS = 3_000;
/** How long an answer is kept while the pointer goes on resting. */
export const RESTING_MS = 30_000;

export interface AskAheadPointer {
  /** The pointer moved, and is on this row now (null: on none). */
  over: (sessionId: string | null) => void;
  /** The pointer went down on this row: its click opens the conversation. */
  press: (sessionId: string) => void;
  /** The list scrolled under the pointer, or the pointer left it. */
  leave: () => void;
  /** The press turned into something else: a drag, a scroll by touch. */
  cancel: () => void;
}

/** What was asked: `waiting` until its visit takes it over, `close` drops it if none did. */
interface Asked {
  waiting: () => boolean;
  close: () => void;
}

/** What the pointer's moves come to; `open` asks for a conversation. */
export function createAskAhead(open: (sessionId: string) => Asked): AskAheadPointer {
  let on: string | null = null;
  let asked: (Asked & { sessionId: string; pressed: boolean }) | null = null;
  let rest: ReturnType<typeof setTimeout> | undefined;
  let late: ReturnType<typeof setTimeout> | undefined;

  const drop = (): void => {
    clearTimeout(late);
    asked?.close();
    asked = null;
  };
  /** A press is its visit's until it is taken: moving on to another row does not drop it. */
  const visitComing = (): boolean => asked !== null && asked.pressed && asked.waiting();
  const ask = (sessionId: string, pressed: boolean): void => {
    if (asked?.sessionId === sessionId && asked.waiting()) asked.pressed ||= pressed;
    else {
      drop();
      asked = { ...open(sessionId), sessionId, pressed };
    }
    clearTimeout(late);
    late = setTimeout(drop, pressed ? PRESSED_MS : RESTING_MS);
  };
  const leave = (): void => {
    on = null;
    clearTimeout(rest);
    if (!visitComing()) drop();
  };
  return {
    over: (sessionId) => {
      if (sessionId === on) return;
      leave();
      on = sessionId;
      if (sessionId === null) return;
      rest = setTimeout(() => {
        if (!visitComing()) ask(sessionId, false);
      }, REST_MS);
    },
    press: (sessionId) => {
      clearTimeout(rest);
      ask(sessionId, true);
    },
    leave,
    cancel: () => {
      leave();
      drop();
    },
  };
}
