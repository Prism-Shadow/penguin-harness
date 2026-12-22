/**
 * A message on its way, known to every composer that shows it.
 *
 * A page that was left can be taken down while its message is still on its way to the server. The
 * page opened in its place starts from the same stored draft, so it shows the message as if it had
 * never been sent, and would send it a second time. Here its composer learns that the message is
 * on its way (Send waits), and when it has gone (its text leaves the box).
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

/** The conversation or the Project's New chat a message was sent from, and its text as typed. */
interface OnItsWay {
  from: string;
  text: string;
}

let onTheirWay: readonly OnItsWay[] = [];
const watching = new Set<(ended?: { message: OnItsWay; gone: boolean }) => void>();

function change(next: readonly OnItsWay[], ended?: { message: OnItsWay; gone: boolean }): void {
  onTheirWay = next;
  for (const tell of [...watching]) tell(ended);
}

/** Whether a box that holds `text` still holds the message `sent`, perhaps with more behind it. */
const holds = (text: string, sent: string) => (sent === "" ? text === "" : text.startsWith(sent));

/**
 * For a composer of `from` that holds `text`. `onGone` runs when a message that was sent from
 * another composer of `from`, and stands in this one as well, has gone; it is given what this box
 * holds beyond that message.
 */
export function useSending(
  from: string | null,
  text: string,
  onGone: (rest: string) => void,
): {
  /** A message this composer holds is on its way: it must not be sent again. */
  busy: boolean;
  /** Says that what the composer holds is on its way; the answer says that it went, or not. */
  begin: () => (gone: boolean) => void;
} {
  const [own, setOwn] = useState<OnItsWay | null>(null);
  const latest = useRef({ text, onGone });
  latest.current = { text, onGone };
  const mine = useRef<OnItsWay | null>(null);
  useEffect(() => {
    if (from === null) return undefined;
    const tell: Parameters<typeof watching.add>[0] = (ended) => {
      if (!ended?.gone || ended.message.from !== from || ended.message === mine.current) return;
      const { text, onGone } = latest.current;
      const sent = ended.message.text;
      if (holds(text, sent)) onGone(text.slice(sent.length).trimStart());
    };
    watching.add(tell);
    return () => void watching.delete(tell);
  }, [from]);
  const all = useSyncExternalStore(
    useCallback((changed: () => void) => {
      watching.add(changed);
      return () => void watching.delete(changed);
    }, []),
    () => onTheirWay,
  );
  const begin = useCallback(() => {
    const message = { from: from ?? "", text: latest.current.text };
    mine.current = message;
    setOwn(message);
    if (from !== null) change([...onTheirWay, message]);
    return (gone: boolean) => {
      setOwn(null);
      if (from !== null)
        change(
          onTheirWay.filter((m) => m !== message),
          { message, gone },
        );
    };
  }, [from]);
  return { busy: own !== null || all.some((m) => m.from === from && holds(text, m.text)), begin };
}
