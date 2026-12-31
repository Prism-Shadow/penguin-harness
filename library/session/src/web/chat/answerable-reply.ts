/**
 * Which reply a reader can answer from inside it: the conversation's latest one, while nothing has
 * been said to the model since. An answer goes into the main conversation's message box, so a
 * subagent's conversation has none.
 */
import type { ChatItem } from "@prismshadow/penguin-web/internal";

/**
 * Input to the model after a reply: anything the person sent (a prompt, an image, a steer
 * mid-run) and anything the harness fed in their place (a goal round, a background
 * completion). Either way the model is about to answer something else, so the reply above is
 * no longer the open question.
 */
function isInput(item: ChatItem): boolean {
  return (
    item.kind === "user_text" ||
    item.kind === "user_image" ||
    item.kind === "user_steering" ||
    item.kind === "background_notice"
  );
}

/** Its index, or -1; `origin` is empty in the main conversation. */
export function answerableReplyIndex(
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
