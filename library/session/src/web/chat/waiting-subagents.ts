/**
 * Which subagents wait for the person, read off the conversation's pending approvals. Pure rules,
 * shared by the buttons that lead to the Agents panel, its tab, and the panel itself.
 */

/** One subagent whose calls wait for an approval. */
export interface WaitingSubagent {
  sessionId: string;
  /** Its chain of session ids, from the main conversation's child down to its own. */
  origin: string[];
  /** How many of its calls wait. */
  count: number;
}

/**
 * The subagents that wait, the one that asked first first. `keys` are the pending approvals'
 * (`approvalKey`: the chain joined by "/", a space, the call's id), in the order they were asked;
 * the main conversation's own begin with the space and are none of them.
 */
export function waitingSubagents(keys: Iterable<string>): WaitingSubagent[] {
  const found = new Map<string, WaitingSubagent>();
  for (const key of keys) {
    const chain = key.slice(0, key.indexOf(" "));
    if (chain === "") continue;
    const origin = chain.split("/");
    const known = found.get(chain);
    if (known) known.count += 1;
    else found.set(chain, { sessionId: origin[origin.length - 1]!, origin, count: 1 });
  }
  return [...found.values()];
}

/** What the ways to the Agents panel say while subagents wait, and where a press on them goes. */
export interface SubagentQuestions {
  /** How many calls wait. */
  count: number;
  /** Opens the panel on the subagent that has waited longest. */
  onShow: () => void;
}

/** How many calls wait in all of them. */
export function waitingCalls(waiting: readonly WaitingSubagent[]): number {
  return waiting.reduce((sum, subagent) => sum + subagent.count, 0);
}

/**
 * The panel's body is too low for the call graph and a conversation under it: the graph gives way
 * to a line that names the subagent and lists the others. Only the room decides, never a question
 * that arrives, so nothing moves while somebody reads.
 */
export const HIDDEN_WHEN_LOW = "[@container_agents_(height<40rem)]:hidden";
export const SHOWN_WHEN_LOW = "hidden [@container_agents_(height<40rem)]:flex";
/**
 * The conversation's end in a low panel stands closer to the message box, so a question at the end
 * shows its title too.
 */
export const STREAM_WHEN_LOW =
  "[@container_agents_(height<40rem)]:[&_[data-slot=message-scroller-content]]:pb-2";
/**
 * The message box in a low panel keeps its field and lets its details go; in one that has no room
 * for both, the conversation keeps the room, unless somebody is typing.
 */
export const COMPOSER_WHEN_LOW =
  "[@container_agents_(height<24rem)]:[&_[data-slot=prompt-input-details]]:hidden [@container_agents_(height<10rem)]:not-focus-within:hidden";
