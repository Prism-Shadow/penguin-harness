/** The mark of a search result, in the sidebar's list and in the palette. */
import { DestinationIcon, PluginIcon, pageApp } from "@prismshadow/penguin-web/internal";
import { PageIconMark } from "./settings-kit";
import type { SearchRow } from "./settings-search";

/**
 * A plugin's result wears the plugin's icon, and a place outside Settings (Agents, Models, Machines)
 * its own drawing, as in the sidebar and the App Center; another the drawing of the page it opens.
 */
export function ResultMark({ row, line }: { row: SearchRow; line?: boolean }) {
  if (row.plugin !== undefined) return <PluginIcon plugin={row.plugin} size={16} />;
  const app = row.outside?.startsWith("/") ? pageApp(row.outside.slice(1)) : undefined;
  if (app !== undefined) return <DestinationIcon name={undefined} app={app} />;
  const name = row.outside === undefined ? (row.icon ?? row.category) : "appWindow";
  return <PageIconMark name={name} line={line ?? false} />;
}
