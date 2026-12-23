/**
 * Whether a conversation just opened may show its messages: once what its replies draw later than
 * their text is here, so that nothing moves the text a moment after it is shown.
 *
 * Later come: which of the files a reply names exist (its files card), which of the memories it
 * changed do (the memory card), its pictures and its diagrams. They are waited for together, for
 * `READY_WAIT_MS` at most. Of what is slower, a card joins off the screen; a picture and a diagram
 * take their full size as they come, for they are there to be looked at. A conversation shown
 * before has them all at hand and waits for nothing.
 */
import { useEffect, useMemo, useState } from "react";
import { markdownAhead } from "@prismshadow/penguin-kit";
import type { ChatItem } from "@prismshadow/penguin-web/internal";
import { filesOfReplies, type NamedFiles } from "./named-files";

/** The longest the messages are held back. */
export const READY_WAIT_MS = 600;
/** The first screen shows the end of a conversation: its last replies. */
const REPLIES_ON_SCREEN = 2;

/** What the messages no longer wait for. */
type Step = "fetched" | "waited";

export function useReplyReady({
  files,
  workspace,
  arrived,
  items,
  memoryUnknown,
}: {
  files: NamedFiles;
  workspace: string | null;
  /** The first messages are here. */
  arrived: boolean;
  items: readonly ChatItem[];
  /** The memory card can't tell yet which of its memories are still there. */
  memoryUnknown: boolean;
}): boolean {
  /** The conversation (by its files) that is shown, and how far the one being opened is. */
  const [shownFor, setShownFor] = useState<NamedFiles | null>(null);
  const [progress, setProgress] = useState<{ of: NamedFiles; done: Step[] } | null>(null);
  const done = (step: Step) => progress?.of === files && progress.done.includes(step);
  const opening = arrived && shownFor !== files;
  // Read once for an opening: a reply that finishes later brings its own.
  const missing = useMemo(() => {
    if (!opening) return [];
    const named = files.unknown(filesOfReplies(items, workspace));
    const replies = items.filter((item) => item.kind === "task_stats").slice(-REPLIES_ON_SCREEN);
    return [
      ...(named.length > 0 ? [() => files.ask(named)] : []),
      ...replies.flatMap((reply) => markdownAhead(reply.assistantText)),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opening, files, workspace]);
  const fetched = missing.length === 0 || done("fetched");
  const ready = arrived && ((fetched && !memoryUnknown) || done("waited"));
  if (ready && shownFor !== files) setShownFor(files);
  useEffect(() => {
    if (!opening) return;
    let left = false;
    const mark = (step: Step) => {
      if (left) return;
      setProgress((now) => ({ of: files, done: now?.of === files ? [...now.done, step] : [step] }));
    };
    void Promise.all(missing.map((fetch) => fetch())).then(() => mark("fetched"));
    const limit = window.setTimeout(mark, READY_WAIT_MS, "waited");
    return () => {
      left = true;
      window.clearTimeout(limit);
    };
  }, [opening, files, missing]);
  const shown = ready || shownFor === files;
  useEffect(() => {
    files.shown = shown;
  }, [files, shown]);
  return shown;
}
