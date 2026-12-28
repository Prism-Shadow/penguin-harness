/** The list of on-demand servers in the description of `mcp_search`. */
import { clip } from "./schema-compaction.js";

/** The longest line of one server, and the longest list, in characters. */
export const ROSTER_LINE_LIMIT = 250;
export const ROSTER_LIMIT = 4096;

/**
 * One line per server, in the order given: its name and what its operator says about it. A list
 * that is too long shortens the long descriptions first, all to the same length, and leaves out
 * names only when they alone are too long; a last line then counts those.
 */
export function rosterText(
  servers: readonly { name: string; description?: string }[],
  limit = ROSTER_LIMIT,
): string {
  const line = (server: { name: string; description?: string }, room: number): string => {
    const head = `- ${server.name}`;
    const text = clip(
      server.description ?? "",
      Math.min(room, ROSTER_LINE_LIMIT - head.length - 2),
    );
    // A cut that leaves the ellipsis alone says nothing.
    return text.length > 1 ? `${head}: ${text}` : head;
  };
  const list = (room: number) => servers.map((server) => line(server, room)).join("\n");
  if (list(ROSTER_LINE_LIMIT).length <= limit) return list(ROSTER_LINE_LIMIT);
  if (list(0).length <= limit) {
    // The largest length of a description, common to all, that still fits.
    let fits = 0;
    let tooLong = ROSTER_LINE_LIMIT;
    while (tooLong - fits > 1) {
      const middle = Math.floor((fits + tooLong) / 2);
      if (list(middle).length <= limit) fits = middle;
      else tooLong = middle;
    }
    return list(fits);
  }
  const names = servers.map((server) => line(server, 0));
  const rest = (count: number) => `- and ${count} more, found by a search without \`server\``;
  let kept = names.length;
  while (
    kept > 0 &&
    [...names.slice(0, kept), rest(names.length - kept)].join("\n").length > limit
  ) {
    kept -= 1;
  }
  return [...names.slice(0, kept), rest(names.length - kept)].join("\n");
}
