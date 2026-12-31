/**
 * How the palette looks for conversations beyond the ones the page has loaded: what it asks the
 * server for each Agent, and how many conversations there are where it looks.
 *
 * The server answers with one page an Agent, of rows holding one string (in the title, the
 * folder or an id). The palette's own match is finer: every word of the query, each in the title
 * or in the grey detail, which names the Agent. So the server is asked for one word, the most
 * telling one the Agent's name does not already hold, and the panel's match keeps the finds among
 * the rows that come back. A page that comes back full may leave some out: the count says so.
 */
import { workspaceGroupMachine } from "../session-grouping";
import { queryTokens } from "./palette-match";
import type { PalettePlace } from "./palette-types";

/** Rows asked for an Agent: as many as a tab lists. */
export const SEARCH_PAGE = 50;

/**
 * The word to ask one Agent's conversations for; undefined when `where` (what every row of the
 * Agent's shows in its detail: the Agent's name, another Project's) holds the whole query, so its
 * latest conversations are the finds.
 */
export function searchWord(text: string, where: string): string | undefined {
  const held = queryTokens(where).join(" ");
  const words = queryTokens(text).filter((word) => !held.includes(word));
  return words.reduce<string | undefined>(
    (longest, word) => (longest === undefined || word.length > longest.length ? word : longest),
    undefined,
  );
}

type WorkspaceCounts = Readonly<Record<string, { active: number }>>;

/** How many conversations there are on the machines searched, by every Agent's totals a folder. */
export function conversationTotal(
  byAgent: ReadonlyMap<string, WorkspaceCounts>,
  machine: PalettePlace["machine"],
): number {
  let total = 0;
  for (const counts of byAgent.values())
    for (const [key, { active }] of Object.entries(counts))
      if (machine === "all" || workspaceGroupMachine(key) === machine) total += active;
  return total;
}
