/**
 * A message on its way to the server, and the words that belong to it.
 *
 * While the server has not answered, a message still stands in the box it was sent from and in
 * the draft stored for that box. The page can be taken down meanwhile (the person switches the
 * Project) and opened again: the new composer starts from the same stored draft, shows the message
 * as if it had never been sent, and would send it a second time. So each composer knows which
 * message its box was opened with. Send waits while that one is on its way, and once it has gone
 * its words leave the box and the stored draft.
 *
 * Which words are the message's is decided by where they stand, never by how they read. The
 * message holds the beginning of its box from the moment it is sent, until a person changes
 * anything in it there. From then on, and in every other box and draft, the words are another
 * message, also when they are the same words or begin with them.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { textAfterSend } from "./composer-send";

/** One composer, and the key of the stored draft it shows. Made anew for each that is mounted. */
export interface ComposerBox {
  readonly draft: string;
}

interface Message {
  /** The composer that sent it; null for one that stores no draft. */
  readonly box: ComposerBox | null;
  /** The stored draft its words are in now (New chat can move them to one in the sidebar). */
  draft: string | null;
  text: string;
  /** Its words were changed where they stand: what is there now is another message. */
  changed: boolean;
  gone: boolean | null;
}

let onTheirWay: readonly Message[] = [];
const watching = new Set<() => void>();
const watch = (tell: () => void) => {
  watching.add(tell);
  return () => void watching.delete(tell);
};
function change(next: readonly Message[]): void {
  onTheirWay = next;
  for (const tell of [...watching]) tell();
}
const now = () => onTheirWay;
/** Whether a box that holds `text` still holds `message` at its beginning. */
const stands = (message: Message, text: string) =>
  !message.changed && (message.text === "" ? text === "" : text.startsWith(message.text));
const sentFrom = (box: ComposerBox | null) =>
  box === null ? undefined : onTheirWay.find((message) => message.box === box);

/** What stays of `text`, which holds `message`, once the message has gone. */
const left = (message: Message, text: string) =>
  message.changed ? text : textAfterSend(text, message.text);

/** A message this composer has sent. */
export interface Sending {
  /** What the box keeps when the message has gone. */
  left: () => string;
  /** The server has it, or it did not go. */
  end: (gone: boolean) => void;
}

/**
 * For the composer of `box`, whose `textarea` holds `text`. `onGone` runs when the message the box
 * was opened with has gone; it is given what the box keeps.
 */
export function useSending(
  box: ComposerBox | null,
  text: string,
  textarea: RefObject<HTMLTextAreaElement | null>,
  onGone: (left: string) => void,
): {
  /** The box was opened with a message that is still on its way: it must not be sent again. */
  waits: boolean;
  /** `sent`, which the box began with when it was sent, is on its way. */
  begin: (sent: string) => Sending;
} {
  useSyncExternalStore(watch, now);
  const [held] = useState(
    () =>
      new Set(box === null ? [] : onTheirWay.filter((m) => m.draft === box.draft && !m.changed)),
  );
  const latest = useRef(text);
  latest.current = text;

  // After every render, and again when a page that was hidden meanwhile is shown.
  useLayoutEffect(() => {
    for (const message of held) {
      message.changed = !stands(message, text);
      if (message.gone === null) continue;
      held.delete(message);
      if (message.gone && !message.changed) onGone(left(message, text));
    }
  });
  // Words written over the message can begin like it ("go", then "google it" pasted over it), so
  // where an edit begins counts too.
  useEffect(() => {
    const el = textarea.current;
    if (el === null) return;
    const onEdit = () => {
      for (const message of held)
        if (el.selectionStart < message.text.length) message.changed = true;
    };
    el.addEventListener("beforeinput", onEdit);
    return () => el.removeEventListener("beforeinput", onEdit);
  }, [textarea, held]);

  const begin = useCallback(
    (sent: string): Sending => {
      const message: Message = {
        box,
        draft: box?.draft ?? null,
        text: sent,
        changed: false,
        gone: null,
      };
      held.add(message);
      change([...onTheirWay, message]);
      return {
        left: () => left(message, latest.current),
        end: (gone) => {
          message.gone = gone;
          held.delete(message);
          change(onTheirWay.filter((other) => other !== message));
        },
      };
    },
    [box, held],
  );
  const waits = [...held].some((m) => m.box !== box && m.gone === null && stands(m, text));
  return { waits, begin };
}

/**
 * For whoever stores the draft of `box`, once the server has its message: the stored draft that
 * holds the message's words, and what stays of a text there. Null when they were changed since:
 * nothing that is stored belongs to the message any more.
 */
export function sentWords(
  box: ComposerBox | null,
): { draft: string; left: (text: string) => string } | null {
  const message = sentFrom(box);
  if (message === undefined || message.changed || message.draft === null) return null;
  return { draft: message.draft, left: (text) => left(message, text) };
}

/** Everything in `box`, which holds `text`, leaves it with the message; answers what is not of it. */
export function takeAll(box: ComposerBox | null, text: string): string {
  const message = sentFrom(box);
  if (message === undefined) return "";
  const rest = left(message, text);
  message.changed = false;
  message.text = text;
  return rest;
}

/** The words stored as the draft `from` are stored as `to` now, a message among them too. */
export function moveSentWords(from: string, to: string): void {
  for (const message of onTheirWay) if (message.draft === from) message.draft = to;
}
