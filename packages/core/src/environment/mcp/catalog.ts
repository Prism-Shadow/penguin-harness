/**
 * What is remembered of an on-demand server's tools, so that a search needs no connection.
 *
 * The catalogs live with the host and not here: the Session plugin carries its own copy of core,
 * and a new Session is a new Environment, so a map in this module would be neither shared nor
 * kept. The host hands in a {@link McpCatalogStore}; without one, a server is known only to the
 * Session that connected it.
 */
import type { Tool } from "@modelcontextprotocol/client";
import type { McpServerClient } from "./server.js";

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

/** How long a remembered list is good for: a server that isn't connected can't say that it changed. */
export const MCP_CATALOG_MAX_AGE_MS = 30 * 60_000;

/**
 * The host's memory of one Agent's servers: one catalog per server name. `identity` is a hash of
 * how the server is reached and with which credential; a catalog written under another one is
 * not that server's. It answers with nothing older than {@link MCP_CATALOG_MAX_AGE_MS}, and
 * keeps no empty list: writing one forgets the server, which may only not have been ready.
 *
 * It crosses a plugin's boundary, where the two sides' contracts are compared by structure: an
 * object of functions is compared as it is, an interface with methods would be opaque there.
 */
export type McpCatalogStore = {
  read: (server: string, identity: string) => McpCatalogTool[] | undefined;
  write: (server: string, identity: string, tools: McpCatalogTool[]) => void;
};

/** Takes the values a server was given out of what it says about a tool, as for a direct one. */
type Cleaner = Pick<McpServerClient, "withoutGiven" | "schemaWithoutGiven">;

/** The catalog of a server's list. */
export function catalogOf(tools: readonly Tool[], clean: Cleaner): McpCatalogTool[] {
  return tools.map(({ name, title: ownTitle, annotations, description, inputSchema }) => {
    const title = ownTitle ?? annotations?.title;
    return {
      name,
      ...(title ? { title: clean.withoutGiven(title) } : {}),
      ...(description ? { description: clean.withoutGiven(description) } : {}),
      inputSchema: clean.schemaWithoutGiven(inputSchema),
    };
  });
}
