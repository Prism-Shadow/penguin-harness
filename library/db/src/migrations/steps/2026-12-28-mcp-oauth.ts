import type { Migration } from "../migration.js";

export const mcpOauth: Migration = {
  name: "2026-12-28-mcp-oauth",
  // Additive: two new tables, nothing existing touched. A predecessor build never reads them and
  // skips a server that needs a sign-in, as it did before, so a rollback survives it.
  swapSafe: true,
  up(db) {
    // Frozen copy of the DDL as of the MCP sign-ins; do not re-derive from schema.ts. IF NOT
    // EXISTS because the declarative track may already have created them (RE-RUNNABLE in index.ts).
    db.exec(`
      CREATE TABLE IF NOT EXISTS mcp_credentials ( -- NOT a cache: the only copy of what an Agent's MCP server sign-ins yielded. Never returned by an API, never written into Agent State, a Trace, a snapshot or an export; lost rows cost a new sign-in
        project_id        TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
        agent_id          TEXT NOT NULL,
        server_name       TEXT NOT NULL,               -- the entry's name in system_config.yaml
        server_url        TEXT NOT NULL,               -- canonical entry URL the tokens were issued for; an entry with another URL gets none of them
        server_reach      TEXT NOT NULL,               -- public | private | itself | loopback: where that server was at the sign-in; bounds the addresses a refresh may go to
        issuer            TEXT NOT NULL,               -- authorization server's issuer identifier, as its metadata spells it
        metadata          TEXT NOT NULL,               -- JSON: the authorization server metadata the refresh and the revocation go by
        client            TEXT NOT NULL,               -- JSON: client id, secret when there is one, and its authentication method
        resource          TEXT NOT NULL,               -- RFC 8707 resource indicator, sent verbatim
        scope             TEXT,                        -- granted scopes, space separated
        wanted_scope      TEXT,                        -- scopes a 403 insufficient_scope asked for beyond the grant; null once granted
        access_token      TEXT,                        -- null once the sign-in ended
        refresh_token     TEXT,
        access_expires_at TEXT,                        -- null: the authorization server named no lifetime
        state             TEXT NOT NULL,               -- signed_in | ended (only a new sign-in helps)
        sign_in_id        TEXT NOT NULL,               -- random, new with every sign-in: nothing that began under an earlier one may touch this one
        version           INTEGER NOT NULL DEFAULT 1,  -- raised by every write of tokens or state; a refresh writes only over the version it read
        signed_in_by      TEXT,                        -- user_id whose account the Agent uses
        signed_in_at      TEXT NOT NULL,
        updated_at        TEXT NOT NULL,
        PRIMARY KEY (project_id, agent_id, server_name)
      );
      CREATE TABLE IF NOT EXISTS mcp_client_registrations ( -- this installation as a client of an authorization server, kept so that the next sign-in there does not register again
        issuer            TEXT NOT NULL,
        redirect_uri      TEXT NOT NULL,
        entry             TEXT NOT NULL DEFAULT '',    -- hash of the one server address the registration is for; empty: any server of this issuer
        client            TEXT NOT NULL,               -- JSON, as in mcp_credentials
        secret_expires_at TEXT,                        -- null: does not expire
        created_at        TEXT NOT NULL,
        PRIMARY KEY (issuer, redirect_uri, entry)
      );
    `);
  },
  // LOSES every MCP server sign-in: no file holds a copy, so each server is signed in to again.
  down(db) {
    db.exec("DROP TABLE IF EXISTS mcp_credentials; DROP TABLE IF EXISTS mcp_client_registrations;");
  },
};
