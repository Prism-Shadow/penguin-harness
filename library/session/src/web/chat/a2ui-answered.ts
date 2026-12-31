/**
 * What was answered to a reply's choice or form. The answer went out as an ordinary message, so it
 * is read back from the first message the person wrote after that reply, also after a reload. What
 * the harness sent is no answer.
 */
import { splitAttachments } from "@prismshadow/penguin-web/internal";
import type { A2uiActions, ChatItem } from "@prismshadow/penguin-web/internal";

import { parseUserMessageBody } from "./user-message-body";

/** The fill of every reply whose blocks do not take input, where picking is disabled anyway. */
const NO_FILL = (): void => {};

/** The words a person wrote in this item, or undefined when it is not a message of theirs. */
function writtenText(item: ChatItem): string | undefined {
  if (item.kind === "user_steering") return splitAttachments(item.text).text.trim();
  // An image the person sent with no text: their message, with no words to answer in.
  if (item.kind === "user_image") return "";
  if (item.kind !== "user_text" || item.sender === "harness") return undefined;
  const body = parseUserMessageBody(item.text);
  if (body === null || body.scheduled || body.orgTrigger === true || body.backgroundDone === true) {
    return undefined;
  }
  return body.body;
}

/** The text of that message, by the reply's item id. */
export function replyAnswers(items: readonly ChatItem[]): ReadonlyMap<number, string> {
  const out = new Map<number, string>();
  let next: string | undefined;
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i]!;
    if (item.kind === "assistant_text") {
      if (next !== undefined) out.set(item.id, next);
      continue;
    }
    // A prompt's images arrive behind its text, so going back the text is the one that stays.
    next = writtenText(item) ?? next;
  }
  return out;
}

/**
 * The read-only state of each reply. One that has not changed keeps its object of `previous`, or
 * every block would render with every chunk.
 */
export function readOnlyActions(
  previous: ReadonlyMap<number, A2uiActions>,
  items: readonly ChatItem[],
  lang: A2uiActions["lang"],
): ReadonlyMap<number, A2uiActions> {
  const answers = replyAnswers(items);
  const out = new Map<number, A2uiActions>();
  for (const item of items) {
    if (item.kind !== "assistant_text") continue;
    const answeredWith = answers.get(item.id);
    const kept = previous.get(item.id);
    out.set(
      item.id,
      kept !== undefined && kept.lang === lang && kept.answeredWith === answeredWith
        ? kept
        : {
            interactive: false,
            fill: NO_FILL,
            lang,
            ...(answeredWith !== undefined ? { answeredWith } : {}),
          },
    );
  }
  return out;
}
