/**
 * The App Center's search: the apps whose name holds the query, in either language, wherever they
 * sit — on the grid, inside a folder, or (once the "Remote machine apps" folder has loaded them) on a
 * machine. Pure, so the rule holds without a DOM. Typing never asks a machine anything: the
 * caller passes only the machines' apps it already holds.
 */
import type { GridApp, GridItem } from "./arrangement";

/** The query as compared: trimmed, lower-cased; empty means no search. */
export const normalizeQuery = (query: string): string => query.trim().toLocaleLowerCase();

/** The matching apps: the grid's in grid order (folders opened in place), then `more`'s. */
export function searchApps(
  grid: readonly GridItem[],
  more: readonly GridApp[],
  query: string,
): GridApp[] {
  const q = normalizeQuery(query);
  if (q === "") return [];
  const matches = ({ shortcut }: GridApp) =>
    [shortcut.title, shortcut.titleZh].some((t) => t?.toLocaleLowerCase().includes(q));
  const seen = new Set<string>();
  const out: GridApp[] = [];
  for (const app of [
    ...grid.flatMap((item) => (item.type === "app" ? [item] : item.apps)),
    ...more,
  ])
    if (!seen.has(app.id) && matches(app)) {
      seen.add(app.id);
      out.push(app);
    }
  return out;
}
