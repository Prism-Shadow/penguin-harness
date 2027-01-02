/**
 * Messages on their way to the server. Until it has answered, a message stays in the box it was
 * sent from and in the draft stored for that box. A page that was taken down meanwhile and opened
 * again (the person switched the Project) shows it as if it had never been sent, so a composer
 * knows which messages its box was opened with: Send waits for them, and once they have gone their
 * words leave the box. What was typed after them, or in their place, stays.
 */
import { useEffect, useState, useSyncExternalStore } from "react";

export interface Sending {
  /** The stored draft its words are in now; null for a composer that stores none. */
  draft: string | null;
  readonly text: string;
  /** Whether the server has it; undefined while it is on its way. */
  gone?: boolean;
  /** Its box was written over since: what is there now is another message, also if it begins alike. */
  replaced?: true;
}

let onTheirWay: readonly Sending[] = [];
const watching = new Set<() => void>();
function change(next: readonly Sending[]): void {
  onTheirWay = next;
  for (const tell of [...watching]) tell();
}
function watch(tell: () => void): () => void {
  watching.add(tell);
  return () => void watching.delete(tell);
}

/** `text` without the message sent from it. */
export function textAfterSend(text: string, sent: Sending): string {
  return !sent.replaced && text.startsWith(sent.text)
    ? text.slice(sent.text.length).trimStart()
    : text;
}

/** The message on its way that the stored draft `draft`, which reads `text`, still holds. */
export function sendingFrom(draft: string, text: string): Sending | undefined {
  return onTheirWay.find((m) => m.draft === draft && !m.replaced && text.startsWith(m.text));
}

/** The words stored as the draft `from` are stored as `to` now, a message on its way among them. */
export function moveSending(from: string, to: string): void {
  for (const message of onTheirWay) if (message.draft === from) message.draft = to;
}

/**
 * For a composer whose box holds `text` and was opened with the stored draft `draft`. `onGone` is
 * called once the server has a message that was on its way already when the box was opened.
 */
export function useSending(
  draft: string | null,
  text: string,
  onGone: (sent: Sending) => void,
): {
  /** The box holds a message that is on its way. */
  waits: boolean;
  /** The text of the box is on its way now, until `end` says whether the server has it. */
  begin: () => { message: Sending; end: (gone: boolean) => void };
} {
  useSyncExternalStore(watch, () => onTheirWay);
  /** The messages in the box, and whether this composer sent them. */
  const [held] = useState(
    () =>
      new Map(onTheirWay.filter((m) => draft !== null && m.draft === draft).map((m) => [m, false])),
  );
  // After every render, and when a page that was hidden meanwhile is shown again.
  useEffect(() => {
    for (const [message, own] of held) {
      if (!text.startsWith(message.text)) message.replaced = true;
      if (message.gone === undefined && !message.replaced) continue;
      held.delete(message);
      if (message.gone && !own) onGone(message);
    }
  });
  return {
    // One that has gone counts until `onGone` has taken its words out.
    waits: [...held].some(
      ([m, own]) => (m.gone ?? true) && !(own && m.gone) && text.startsWith(m.text),
    ),
    begin: () => {
      const message: Sending = { draft, text };
      held.set(message, true);
      change([...onTheirWay, message]);
      const end = (gone: boolean) => {
        message.gone = gone;
        change(onTheirWay.filter((other) => other !== message));
      };
      return { message, end };
    },
  };
}
