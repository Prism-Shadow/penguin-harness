/**
 * What MCP sign-ins yielded: one credential per Agent and server. The one place that reads and
 * writes them. Only a new sign-in replaces a credential; a refresh writes over the very tokens it
 * started from, or not at all.
 */
import { randomUUID } from "node:crypto";
import type { Db } from "@prismshadow/penguin-library-db";
import type {
  AuthorizationServerMetadata,
  OAuthClientInformationMixed,
} from "@modelcontextprotocol/client";

export interface McpCredentialKey {
  projectId: string;
  agentId: string;
  server: string;
}

export interface McpCredentialTokens {
  /** Null once the sign-in ended. */
  accessToken: string | null;
  refreshToken: string | null;
  /** Null when the authorization server named no lifetime. */
  accessExpiresAt: string | null;
  scope: string | null;
}

export interface McpCredentialRow extends McpCredentialKey, McpCredentialTokens {
  serverUrl: string;
  issuer: string;
  metadata: AuthorizationServerMetadata;
  client: OAuthClientInformationMixed;
  resource: string;
  wantedScope: string | null;
  /** When these tokens replaced others; null for those of the sign-in itself. */
  refreshedAt: string | null;
  /** Names this sign-in for good: the next one of the same server has another. */
  signInId: string;
  signedInBy: string | null;
  signedInAt: string;
}

type Row = Record<string, string | null>;

function toRow(row: Row): McpCredentialRow {
  return {
    projectId: row.project_id!,
    agentId: row.agent_id!,
    server: row.server_name!,
    serverUrl: row.server_url!,
    issuer: row.issuer!,
    metadata: JSON.parse(row.metadata!) as AuthorizationServerMetadata,
    client: JSON.parse(row.client!) as OAuthClientInformationMixed,
    resource: row.resource!,
    scope: row.scope!,
    wantedScope: row.wanted_scope!,
    accessToken: row.access_token!,
    refreshToken: row.refresh_token!,
    accessExpiresAt: row.access_expires_at!,
    refreshedAt: row.refreshed_at!,
    signInId: row.sign_in_id!,
    signedInBy: row.signed_in_by!,
    signedInAt: row.signed_in_at!,
  };
}

/** The very tokens that somebody read. */
const AS_READ = "WHERE sign_in_id = ? AND access_token IS ?";

export class McpCredentialsRepo {
  constructor(private readonly db: Db) {}

  get({ projectId, agentId, server }: McpCredentialKey): McpCredentialRow | undefined {
    return this.listByAgent(projectId, agentId).find((row) => row.server === server);
  }

  listByAgent(projectId: string, agentId: string): McpCredentialRow[] {
    const rows = this.db
      .prepare("SELECT * FROM mcp_credentials WHERE project_id = ? AND agent_id = ?")
      .all(projectId, agentId) as Row[];
    return rows.map(toRow);
  }

  /** Keeps a finished sign-in in place of whatever the entry had. */
  save(row: Omit<McpCredentialRow, "signInId" | "wantedScope" | "refreshedAt">): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO mcp_credentials
           (project_id, agent_id, server_name, server_url, issuer, metadata, client, resource, scope,
            access_token, refresh_token, access_expires_at, sign_in_id, signed_in_by, signed_in_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        row.projectId,
        row.agentId,
        row.server,
        row.serverUrl,
        row.issuer,
        JSON.stringify(row.metadata),
        JSON.stringify(row.client),
        row.resource,
        row.scope,
        row.accessToken,
        row.refreshToken,
        row.accessExpiresAt,
        randomUUID(),
        row.signedInBy,
        row.signedInAt,
      );
  }

  /** Throws when the database takes no writes: then nothing may be asked for that has to be stored. */
  requireWritable(row: McpCredentialRow): void {
    this.db
      .prepare("UPDATE mcp_credentials SET sign_in_id = sign_in_id WHERE sign_in_id = ?")
      .run(row.signInId);
  }

  /** Writes new tokens over those of `over`; false when these are no longer the stored ones. */
  replaceTokens(over: McpCredentialRow, tokens: McpCredentialTokens, now: string): boolean {
    const done = this.db
      .prepare(
        `UPDATE mcp_credentials
         SET access_token = ?, refresh_token = ?, access_expires_at = ?, scope = ?, refreshed_at = ?
         ${AS_READ}`,
      )
      .run(
        tokens.accessToken,
        tokens.refreshToken,
        tokens.accessExpiresAt,
        tokens.scope,
        now,
        over.signInId,
        over.accessToken,
      );
    return Number(done.changes) === 1;
  }

  /** Drops the tokens of a sign-in that is over; whose it was stays, for the person to read. */
  end(over: McpCredentialRow): void {
    this.db
      .prepare(`UPDATE mcp_credentials SET access_token = NULL, refresh_token = NULL ${AS_READ}`)
      .run(over.signInId, over.accessToken);
  }

  /** Remembers scopes that a call was refused for. */
  want(row: McpCredentialRow, scope: string): void {
    this.db
      .prepare("UPDATE mcp_credentials SET wanted_scope = ? WHERE sign_in_id = ?")
      .run(scope, row.signInId);
  }

  delete(row: McpCredentialRow): void {
    this.db.prepare("DELETE FROM mcp_credentials WHERE sign_in_id = ?").run(row.signInId);
  }
}
