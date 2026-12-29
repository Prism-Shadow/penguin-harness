/**
 * Which reply's choice or form takes input: the latest one, while nothing was said to the model
 * since, and in the main conversation. An older one was answered or overtaken, and is read-only.
 */
import type { ChatItem } from "@prismshadow/penguin-web/internal";

/** Anything the model got after a reply, from the person or from the harness. */
function isInput(item: ChatItem): boolean {
  return (
    item.kind === "user_text" ||
    item.kind === "user_image" ||
    item.kind === "user_steering" ||
    item.kind === "background_notice"
  );
}

/**
 * The index of that reply, or -1. From the end, so it costs as much as what follows the last reply.
 * `origin`: a subagent's conversation takes none.
 */
export function interactiveReplyIndex(
  items: readonly ChatItem[],
  origin: readonly string[],
): number {
  if (origin.length > 0) return -1;
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i]!;
    if (item.kind === "assistant_text") return i;
    if (isInput(item)) return -1;
  }
  return -1;
}
