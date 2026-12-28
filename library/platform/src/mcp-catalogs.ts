/**
 * McpCatalogs — what this server remembers of the tools that Agents' on-demand MCP servers offer,
 * so that a new Session searches them without starting or contacting them.
 *
 * Kept in memory: a restart costs one connect per server, and nothing a server said is left on
 * disk. One catalog per Agent and server name; a Session reads it only with the identity it was
 * written under (core hashes how the server is reached and with which credential), so an edited
 * address or a changed vault value finds nothing and writes its own over it. A catalog ages from
 * the moment it was written: nobody hears of a change while no Session is connected.
 */
import { MCP_CATALOG_MAX_AGE_MS } from "@prismshadow/penguin-core";
import type { McpCatalogStore, McpCatalogTool } from "@prismshadow/penguin-core";
import { Interface, Module, Provide } from "@prismshadow/penguin-core/kernel";

/** The most catalogs kept; the one read longest ago goes first. */
const MAX_CATALOGS = 200;
/** The largest catalog kept, in characters of JSON. A larger one is read from its server every time. */
const MAX_CATALOG_CHARS = 2_000_000;
/** The most kept of all Agents together, some 32 MB. */
const MAX_TOTAL_CHARS = 32_000_000;

interface Kept {
  identity: string;
  json: string;
  writtenAt: number;
}

/** McpCatalogs: the mechanism McpCatalogsService implements. */
@Interface()
export abstract class McpCatalogs {
  /** The memory of one Agent's servers, as core reads and writes it. */
  abstract of(agent: { projectId: string; agentId: string }): McpCatalogStore;
  /** Drops what a server offered: it was just asked again, or the account it was reached with is signed out. */
  abstract forget(agent: { projectId: string; agentId: string }, server: string): void;
}

export class McpCatalogsService implements McpCatalogs {
  /** In order of use, by Project, Agent and server; a catalog as JSON, so that nobody shares its objects. */
  private readonly catalogs = new Map<string, Kept>();
  private total = 0;

  of(agent: { projectId: string; agentId: string }): McpCatalogStore {
    return {
      read: (server, identity) => {
        const key = keyOf(agent, server);
        const catalog = this.catalogs.get(key);
        if (catalog?.identity !== identity) return undefined;
        this.drop(key);
        if (Date.now() - catalog.writtenAt >= MCP_CATALOG_MAX_AGE_MS) return undefined;
        this.keep(key, catalog);
        return JSON.parse(catalog.json) as McpCatalogTool[];
      },
      write: (server, identity, tools) => {
        const key = keyOf(agent, server);
        this.drop(key);
        if (tools.length === 0) return;
        const json = JSON.stringify(tools);
        if (json.length <= MAX_CATALOG_CHARS) {
          this.keep(key, { identity, json, writtenAt: Date.now() });
        }
      },
    };
  }

  forget(agent: { projectId: string; agentId: string }, server: string): void {
    this.drop(keyOf(agent, server));
  }

  private keep(key: string, catalog: Kept): void {
    this.catalogs.set(key, catalog);
    this.total += catalog.json.length;
    while (this.catalogs.size > MAX_CATALOGS || this.total > MAX_TOTAL_CHARS) {
      this.drop(this.catalogs.keys().next().value!);
    }
  }

  private drop(key: string): void {
    this.total -= this.catalogs.get(key)?.json.length ?? 0;
    this.catalogs.delete(key);
  }
}

function keyOf({ projectId, agentId }: { projectId: string; agentId: string }, server: string) {
  return JSON.stringify([projectId, agentId, server]);
}

/** A module of its own: the Sessions read the catalogs, and the sign-ins, which the Sessions use, drop them. */
@Module()
export class McpCatalogsProvider {
  @Provide() catalogs!: McpCatalogs;
  setup() {
    this.catalogs = new McpCatalogsService();
  }
}
