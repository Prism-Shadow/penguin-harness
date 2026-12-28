/**
 * McpCatalogs — what this server remembers of the tools that Agents' on-demand MCP servers offer,
 * so that a new Session searches them without starting or contacting them.
 *
 * Kept in memory: a restart costs one connect per server, and nothing a server said is left on
 * disk. One catalog per Agent and server name; a Session reads it only with the identity it was
 * written under (core hashes how the server is reached and with which credential), so an edited
 * address or a changed vault value finds nothing and writes its own over it.
 */
import type { McpCatalogStore, McpCatalogTool } from "@prismshadow/penguin-core";
import { Interface } from "@prismshadow/penguin-core/kernel";

/** The most catalogs kept; the one read longest ago goes first. */
const MAX_CATALOGS = 200;
/** The largest catalog kept, in characters of JSON. A larger one is read from its server every time. */
const MAX_CATALOG_CHARS = 2_000_000;

/** McpCatalogs: the mechanism McpCatalogsService implements. */
@Interface()
export abstract class McpCatalogs {
  /** The memory of one Agent's servers, as core reads and writes it. */
  abstract of(agent: { projectId: string; agentId: string }): McpCatalogStore;
  /** Drops what a server offered, once the account it was reached with is signed out. */
  abstract forget(agent: { projectId: string; agentId: string }, server: string): void;
}

export class McpCatalogsService implements McpCatalogs {
  /** In order of use, by Project, Agent and server; a catalog as JSON, so that nobody shares its objects. */
  private readonly catalogs = new Map<string, { identity: string; json: string }>();

  of(agent: { projectId: string; agentId: string }): McpCatalogStore {
    return {
      read: (server, identity) => {
        const key = keyOf(agent, server);
        const catalog = this.catalogs.get(key);
        if (catalog?.identity !== identity) return undefined;
        this.keep(key, catalog);
        return JSON.parse(catalog.json) as McpCatalogTool[];
      },
      write: (server, identity, tools) => {
        const key = keyOf(agent, server);
        const json = JSON.stringify(tools);
        if (json.length > MAX_CATALOG_CHARS) this.catalogs.delete(key);
        else this.keep(key, { identity, json });
      },
    };
  }

  forget(agent: { projectId: string; agentId: string }, server: string): void {
    this.catalogs.delete(keyOf(agent, server));
  }

  private keep(key: string, catalog: { identity: string; json: string }): void {
    this.catalogs.delete(key);
    this.catalogs.set(key, catalog);
    if (this.catalogs.size > MAX_CATALOGS) {
      this.catalogs.delete(this.catalogs.keys().next().value!);
    }
  }
}

function keyOf({ projectId, agentId }: { projectId: string; agentId: string }, server: string) {
  return JSON.stringify([projectId, agentId, server]);
}
