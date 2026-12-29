/**
 * How a message that comes back joins the composer's draft: a recalled one (#287), what a stopped
 * run or server left, or a stopped run's message under 「[修改]」.
 *
 * - Its text goes in front of what is typed, which was written later. Several are fetched newest
 *   first, so that they end up in the order they were sent (nextReturned).
 * - Files that come back release a goal: a goal can't carry them, and the server no longer has
 *   them, so they would be stuck behind a Send that can't be pressed. Pictures don't.
 */
import type { RecalledMessageResponse } from "@prismshadow/penguin-server/api";
import type { TraySnapshot } from "@prismshadow/penguin-web/internal";

export interface RecalledDraftMerge {
  /** The new draft body: recalled text in front, the current draft behind. */
  text: string;
  /** Release the staged goal chip (the recall restored file attachments, which a goal draft cannot carry). */
  dropGoal: boolean;
}

export function mergeRecalledDraft(args: {
  /** The withdrawn message's text, as the server handed it back. */
  recalledText: string;
  /** What is currently typed (the composer's live value, not a stale render's). */
  currentText: string;
  /**
   * The words of messages that were sent before it and are in the draft already. While the draft
   * still begins with them, the recalled text goes below them.
   */
  above?: string;
  /** Number of file attachments the recall brought back. */
  recalledFiles: number;
  /** Whether the goal chip is currently staged. */
  goalOn: boolean;
}): RecalledDraftMerge {
  const { above = "" } = args;
  if (above !== "" && args.currentText.startsWith(above)) {
    // To the end of that line: something may have been typed right behind the words.
    const end = args.currentText.indexOf("\n", above.length);
    const cut = end < 0 ? args.currentText.length : end;
    const { text, dropGoal } = mergeRecalledDraft({
      ...args,
      above: "",
      currentText: args.currentText.slice(cut + 1),
    });
    const before = args.currentText.slice(0, cut);
    return { text: text === "" ? before : `${before}\n${text}`, dropGoal };
  }
  const current = args.currentText;
  const text = current.trim()
    ? args.recalledText
      ? `${args.recalledText}\n${current}`
      : current
    : args.recalledText;
  return { text, dropGoal: args.goalOn && args.recalledFiles > 0 };
}

/**
 * The returned message to fetch next, given the list oldest first as the server has it: the newest
 * one not asked for yet; none while a newer one is `awaited` from another page.
 */
export function nextReturned<M extends { id: string }>(
  returned: readonly M[],
  known: ReadonlyMap<string, { asked: boolean; awaited: boolean }>,
): M | undefined {
  const next = returned.findLast(({ id }) => known.get(id)?.awaited || !known.get(id)?.asked);
  return next !== undefined && known.get(next.id)?.awaited ? undefined : next;
}

/**
 * What was attached to a returned message and is not in the box. A page can have the files already: it
 * read the message before a reload, or a page beside a tool did, which stores its files and not its words.
 */
export function notInTray(
  message: RecalledMessageResponse,
  tray: TraySnapshot,
): Pick<RecalledMessageResponse, "images" | "audio" | "files"> {
  return {
    images: message.images.filter((url) => !tray.images.some((image) => image.url === url)),
    audio: (message.audio ?? []).filter((url) => !tray.audio.some((clip) => clip.url === url)),
    files: message.files.filter(
      ({ fileName, dataUrl }) =>
        !tray.files.some((file) => file.name === fileName && file.url === dataUrl),
    ),
  };
}

/**
 * The Skill selection once a message sent with Skills comes back to the composer (「[修改]」 on
 * a stopped run): the current picks stay, and the message's Skills join them — only those the
 * Agent still has installed, each once, in the order the message named them.
 */
export function mergeRestoredSkills(args: {
  /** The composer's current selection. */
  selected: readonly string[];
  /** The Skills the message was sent with. */
  restored: readonly string[];
  /** The Skills the current Agent has installed. */
  installed: readonly string[];
}): string[] {
  const added = args.restored.filter(
    (name, i) =>
      args.installed.includes(name) &&
      !args.selected.includes(name) &&
      args.restored.indexOf(name) === i,
  );
  return [...args.selected, ...added];
}
