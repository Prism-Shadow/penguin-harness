/**
 * What is remembered of an on-demand server's tools, so that a search needs no connection.
 *
 * The catalogs live with the host and not here: the Session plugin carries its own copy of core,
 * and a new Session is a new Environment, so a map in this module would be neither shared nor
 * kept. The host hands in a {@link McpCatalogStore}; without one, a server is known only to the
 * Session that connected it.
 */
import type { Tool } from "@modelcontextprotocol/client";

/**
 * A tool as a search shows it. Its annotations are left out: they decide approvals, and those go
 * by what the connected server says.
 */
export interface McpCatalogTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

/**
 * The host's memory of one Agent's servers: one catalog per server name. `identity` is a hash of
 * how the server is reached and with which credential; a catalog written under another one is
 * not that server's.
 *
 * It crosses a plugin's boundary, where the two sides' contracts are compared by structure: an
 * object of functions is compared as it is, an interface with methods would be opaque there.
 */
export type McpCatalogStore = {
  read: (server: string, identity: string) => McpCatalogTool[] | undefined;
  write: (server: string, identity: string, tools: McpCatalogTool[]) => void;
};

/** The catalog of a server's list. `clean` takes out the values the server was given: a server can repeat them in a description. */
export function catalogOf(
  tools: readonly Tool[],
  clean: (text: string) => string,
): McpCatalogTool[] {
  const catalog = tools.map(({ name, title, annotations, description, inputSchema }) => ({
    name,
    ...((title ?? annotations?.title) ? { title: title ?? annotations?.title } : {}),
    ...(description ? { description } : {}),
    inputSchema,
  }));
  const text = JSON.stringify(catalog);
  const cleaned = clean(text);
  return (cleaned === text ? catalog : JSON.parse(cleaned)) as McpCatalogTool[];
}
