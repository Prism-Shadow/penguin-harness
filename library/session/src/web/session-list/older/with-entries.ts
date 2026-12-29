import type { RowActionItem } from "@prismshadow/penguin-ui";

/** The built-in menu items with the contributed ones after rename (at the end when there is no rename). */
export function withEntries(
  builtIn: readonly RowActionItem[],
  contributed: readonly RowActionItem[],
): RowActionItem[] {
  const at = builtIn.findIndex((item) => item.id === "rename");
  const cut = at < 0 ? builtIn.length : at + 1;
  return [...builtIn.slice(0, cut), ...contributed, ...builtIn.slice(cut)];
}
