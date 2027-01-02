/**
 * A name for each reply that stays the same over a reload and while the reply arrives, for what a
 * plugin keeps of it: the time of the message its turn began with, and its place in the turn.
 * History windows are cut at turns, so the place does not depend on what is loaded.
 */
import type { ChatItem } from "@prismshadow/penguin-web/internal";

export function replyKeys(items: readonly ChatItem[], conversation: string): Map<number, string> {
  const keys = new Map<number, string>();
  let turn: number | undefined;
  let place = 0;
  let previous: ChatItem["kind"] | undefined;
  for (const item of items) {
    if (item.kind === "user_text" || item.kind === "user_image") {
      // A prompt's images are items of their own behind its text.
      if (previous !== "user_text" && previous !== "user_image") {
        turn = item.atMs;
        place = 0;
      }
    } else if (item.kind === "assistant_text") {
      keys.set(item.id, `${conversation}:${turn ?? 0}:${place}`);
      place += 1;
    }
    previous = item.kind;
  }
  return keys;
}
