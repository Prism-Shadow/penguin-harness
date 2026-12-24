/** The mark of a search result, in the sidebar's list and in the palette. */
import { PluginIcon } from "@prismshadow/penguin-web/internal";
import { PageIconMark } from "./settings-kit";
import { iconOf, type SearchRow } from "./settings-search";

/** A plugin's result wears the plugin's icon; another the drawing of the page it opens. */
export function ResultMark({ row, line }: { row: SearchRow; line?: boolean }) {
  if (row.plugin !== undefined) return <PluginIcon plugin={row.plugin} size={16} />;
  const name = iconOf(row);
  return <PageIconMark name={name} line={line ?? false} />;
}
