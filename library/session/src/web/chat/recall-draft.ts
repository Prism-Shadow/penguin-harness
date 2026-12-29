/**
 * How a recalled queued message (#287) merges back into the composer's draft.
 *
 * Pulled out of ChatInput for the same reason as `midRunAction`: the restore makes two small
 * decisions whose reasons are invisible at the call site, and inline they are easy to break
 * one at a time.
 *
 * - The recalled text goes in FRONT of whatever is currently typed — it was composed first —
 *   and a newline joins the two only when both sides actually carry text (a whitespace-only
 *   draft counts as empty, so the restore never leaves a stray blank line behind it).
 * - A staged goal chip is released when the recall brings file attachments back. A goal
 *   draft cannot carry files: engaging the chip clears them and the server refuses them
 *   (see ChatInput's toggleGoal), so keeping the chip would park the restored files behind
 *   a Send that can never enable — and by the time the composer sees them, their scratchpad
 *   copies are already deleted server-side, making the chips the only copy left. Images
 *   never release the chip: a goal carries them on its round-1 message.
 *
 * Messages no run delivered come back on their own, and there can be several: a stopped run's
 * steering, or everything a stopped server had queued. Each goes in front of what is there, so
 * they are fetched newest first and end up in the order they were sent (nextReturned). One that cannot
 * be read at first keeps none of the others waiting, and goes below the older ones when it comes.
 * One that another page is taking holds up the older ones: they are for that page as well. After a
 * reload the draft brings back what it has of them, and the rest is put to it (notInTray).
 *
 * A stopped run's message put back by 「[修改]」 merges the same way, and brings the Skills it
 * was sent with into the selection (mergeRestoredSkills).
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
