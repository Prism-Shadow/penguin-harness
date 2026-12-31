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

/** How many wait in the subagent at `origin` and in those it has started; at `[]`, in all. */
export function waitingWithin(
  waiting: readonly WaitingSubagent[],
  origin: readonly string[],
): number {
  return waitingCalls(waiting.filter((one) => origin.every((id, i) => one.origin[i] === id)));
}
