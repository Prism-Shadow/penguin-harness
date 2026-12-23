/**
 * What came of the messages a person sent, for the blocks of earlier replies (`A2uiActions.later`):
 * the outputs of the tools that ran between a message and the person's next one. A report's undo
 * button looks up its own words here, so the report can say that the upgrade was taken back.
 *
 * What the harness feeds in between belongs to the turn. Outputs still arriving are left out.
 */
import type { LaterResults } from "@prismshadow/penguin-ui/a2ui";
import type { ChatItem } from "@prismshadow/penguin-web/internal";
import { writtenText } from "./a2ui-answered";

/** The outputs of the turns that messages starting with `text` opened, in order. */
export function resultsAfter(items: readonly ChatItem[], text: string): string | undefined {
  const outputs: string[] = [];
  let within = false;
  for (const item of items) {
    const written = writtenText(item);
    // An image comes behind the words of the same message.
    if (written !== undefined && item.kind !== "user_image") within = written.startsWith(text);
    else if (within && item.kind === "tool_call" && item.outputComplete) outputs.push(item.output);
  }
  return outputs.length > 0 ? outputs.join("\n") : undefined;
}

/** The store the transcript keeps for its blocks: `update` after every render. */
export function createLaterResults(): LaterResults & {
  update: (items: readonly ChatItem[]) => void;
} {
  let items: readonly ChatItem[] = [];
  const listeners = new Set<() => void>();
  return {
    subscribe: (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    resultOf: (text) => resultsAfter(items, text),
    update: (next) => {
      items = next;
      for (const changed of listeners) changed();
    },
  };
}
