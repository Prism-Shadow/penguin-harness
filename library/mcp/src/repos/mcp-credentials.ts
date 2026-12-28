/**
 * What MCP sign-ins yielded: one credential per Agent and server, and this installation's own
 * registrations at authorization servers. The one place that reads and writes them.
 *
 * A credential is overwritten only by a new sign-in or, after a refresh, only while it is still
 * the one that was refreshed: same sign-in, same version and same refresh token (`replaceTokens`,
 * `end`).
 */
import { randomUUID } from "node:crypto";
import type { Db } from "@prismshadow/penguin-library-db";
import type { Reach } from "../address-policy.js";
import type { AuthorizationServerMetadata, OAuthClient } from "../protocol.js";

export interface McpCredentialKey {
  projectId: string;
  agentId: string;
  server: string;
}

/** Which sign-ins one registration serves. */
export interface McpRegistrationKey {
  issuer: string;
  redirectUri: string;
  /** The tag of the one server it is for; empty when any server of the issuer may use it. */
  entry: string;
}

/** A registration, and when its secret ends; null: never. */
export interface McpRegistration {
  client: OAuthClient;
  secretExpiresAt: string | null;
}

export interface McpCredentialTokens {
  accessToken: string;
  refreshToken: string | null;
  /** Null when the authorization server named no lifetime. */
  accessExpiresAt: string | null;
  scope: string | null;
}

export interface McpCredentialRow extends McpCredentialKey {
  serverUrl: string;
  /** Where the server was when it was signed in to: how far a later request may go. */
  reach: Reach;
  issuer: string;
  metadata: AuthorizationServerMetadata;
  client: OAuthClient;
  resource: string;
  scope: string | null;
  wantedScope: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  accessExpiresAt: string | null;
  ended: boolean;
  /** Names this sign-in for good: the next one of the same server has another. */
  signInId: string;
  version: number;
  signedInBy: string | null;
  signedInAt: string;
}

type Row = Record<string, unknown>;

function toRow(row: Row): McpCredentialRow {
  return {
    projectId: row.project_id as string,
    agentId: row.agent_id as string,
    server: row.server_name as string,
    serverUrl: row.server_url as string,
    reach: row.server_reach as Reach,
    issuer: row.issuer as string,
    metadata: JSON.parse(row.metadata as string) as AuthorizationServerMetadata,
    client: JSON.parse(row.client as string) as OAuthClient,
    resource: row.resource as string,
    scope: row.scope as string | null,
    wantedScope: row.wanted_scope as string | null,
    accessToken: row.access_token as string | null,
    refreshToken: row.refresh_token as string | null,
    accessExpiresAt: row.access_expires_at as string | null,
    ended: row.state !== "signed_in",
    signInId: row.sign_in_id as string,
    version: row.version as number,
    signedInBy: row.signed_in_by as string | null,
    signedInAt: row.signed_in_at as string,
  };
}

const KEY = "project_id = ? AND agent_id = ? AND server_name = ?";
/** The very state of a credential that somebody read, for {@link asRead}. */
const AS_READ = `${KEY} AND sign_in_id = ? AND version = ? AND refresh_token IS ?`;

const asRead = (row: McpCredentialRow) =>
  [row.projectId, row.agentId, row.server, row.signInId, row.version, row.refreshToken] as const;

export class McpCredentialsRepo {
  constructor(private readonly db: Db) {}

  get(key: McpCredentialKey): McpCredentialRow | undefined {
    const row = this.db
      .prepare(`SELECT * FROM mcp_credentials WHERE ${KEY}`)
      .get(key.projectId, key.agentId, key.server) as Row | undefined;
    return row === undefined ? undefined : toRow(row);
  }

  listByAgent(projectId: string, agentId: string): McpCredentialRow[] {
    const rows = this.db
      .prepare("SELECT * FROM mcp_credentials WHERE project_id = ? AND agent_id = ?")
      .all(projectId, agentId) as Row[];
    return rows.map(toRow);
  }

  /** Keeps a finished sign-in in place of whatever the entry had. */
  save(
    row: Omit<McpCredentialRow, "ended" | "signInId" | "version" | "signedInAt" | "wantedScope">,
    now: string,
  ): void {
    this.db
      .prepare(
        `INSERT INTO mcp_credentials
           (project_id, agent_id, server_name, server_url, server_reach, issuer, metadata, client, resource,
            scope, wanted_scope, access_token, refresh_token, access_expires_at, state,
            sign_in_id, signed_in_by, signed_in_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 'signed_in', ?, ?, ?, ?)
         ON CONFLICT(project_id, agent_id, server_name) DO UPDATE SET
           server_url = excluded.server_url,
           server_reach = excluded.server_reach,
           issuer = excluded.issuer,
           metadata = excluded.metadata,
           client = excluded.client,
           resource = excluded.resource,
           scope = excluded.scope,
           wanted_scope = NULL,
           access_token = excluded.access_token,
           refresh_token = excluded.refresh_token,
           access_expires_at = excluded.access_expires_at,
           state = excluded.state,
           sign_in_id = excluded.sign_in_id,
           version = version + 1,
           signed_in_by = excluded.signed_in_by,
           signed_in_at = excluded.signed_in_at,
           updated_at = excluded.updated_at`,
      )
      .run(
        row.projectId,
        row.agentId,
        row.server,
        row.serverUrl,
        row.reach,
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
        now,
        now,
      );
  }

  /**
   * Writes to a credential without changing it: whether its tokens could be stored now. False when
   * it is no longer the stored one; throws when the database takes no writes.
   */
  touch(row: McpCredentialRow, now: string): boolean {
    const done = this.db
      .prepare(`UPDATE mcp_credentials SET updated_at = ? WHERE ${AS_READ}`)
      .run(now, ...asRead(row));
    return Number(done.changes) === 1;
  }

  /** Notes that the server answers from elsewhere now. Not a new version: the refresh that found out goes on. */
  move(row: McpCredentialRow, reach: Reach): boolean {
    const done = this.db
      .prepare(`UPDATE mcp_credentials SET server_reach = ? WHERE ${AS_READ}`)
      .run(reach, ...asRead(row));
    return Number(done.changes) === 1;
  }

  /**
   * Writes a refresh's tokens, and the client that got them, over the credential it refreshed;
   * false when that is no longer the stored one.
   */
  replaceTokens(
    over: McpCredentialRow,
    tokens: McpCredentialTokens,
    client: OAuthClient,
    now: string,
  ): boolean {
    const done = this.db
      .prepare(
        `UPDATE mcp_credentials
         SET access_token = ?, refresh_token = ?, access_expires_at = ?, scope = ?, client = ?,
             version = version + 1, updated_at = ?
         WHERE ${AS_READ}`,
      )
      .run(
        tokens.accessToken,
        tokens.refreshToken,
        tokens.accessExpiresAt,
        tokens.scope,
        JSON.stringify(client),
        now,
        ...asRead(over),
      );
    return Number(done.changes) === 1;
  }

  /** Marks a sign-in as over and drops its tokens; what it was (issuer, client, scopes) stays for the next one. */
  end(over: McpCredentialRow, now: string): boolean {
    const done = this.db
      .prepare(
        `UPDATE mcp_credentials
         SET access_token = NULL, refresh_token = NULL, access_expires_at = NULL,
             state = 'ended', version = version + 1, updated_at = ?
         WHERE ${AS_READ}`,
      )
      .run(now, ...asRead(over));
    return Number(done.changes) === 1;
  }

  /** Remembers scopes a call was refused for. Not a new version: a refresh under way stays valid. */
  want(key: McpCredentialKey, scope: string): void {
    this.db
      .prepare(`UPDATE mcp_credentials SET wanted_scope = ? WHERE ${KEY}`)
      .run(scope, key.projectId, key.agentId, key.server);
  }

  delete(key: McpCredentialKey): void {
    this.db
      .prepare(`DELETE FROM mcp_credentials WHERE ${KEY}`)
      .run(key.projectId, key.agentId, key.server);
  }

  registration(key: McpRegistrationKey, now: string): McpRegistration | undefined {
    const row = this.db
      .prepare(
        `SELECT client, secret_expires_at FROM mcp_client_registrations
         WHERE issuer = ? AND redirect_uri = ? AND entry = ?
           AND (secret_expires_at IS NULL OR secret_expires_at > ?)`,
      )
      .get(key.issuer, key.redirectUri, key.entry, now) as Row | undefined;
    if (row === undefined) return undefined;
    return {
      client: JSON.parse(row.client as string) as OAuthClient,
      secretExpiresAt: row.secret_expires_at as string | null,
    };
  }

  saveRegistration(key: McpRegistrationKey, made: McpRegistration, now: string): void {
    this.db
      .prepare(
        `INSERT INTO mcp_client_registrations
           (issuer, redirect_uri, entry, client, secret_expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(issuer, redirect_uri, entry) DO UPDATE SET
           client = excluded.client,
           secret_expires_at = excluded.secret_expires_at,
           created_at = excluded.created_at`,
      )
      .run(
        key.issuer,
        key.redirectUri,
        key.entry,
        JSON.stringify(made.client),
        made.secretExpiresAt,
        now,
      );
  }

  /** Forgets a client the authorization server may not know any more, so that the next sign-in registers anew. */
  dropRegistration(issuer: string, clientId: string): void {
    this.db
      .prepare(
        `DELETE FROM mcp_client_registrations
         WHERE issuer = ? AND json_extract(client, '$.client_id') = ?`,
      )
      .run(issuer, clientId);
  }

  /** Forgets every registration that no credential was issued to. */
  dropUnusedRegistrations(): void {
    this.db.exec(
      `DELETE FROM mcp_client_registrations
       WHERE NOT EXISTS (
         SELECT 1 FROM mcp_credentials AS used
         WHERE used.issuer = mcp_client_registrations.issuer
           AND json_extract(used.client, '$.client_id') =
             json_extract(mcp_client_registrations.client, '$.client_id')
       )`,
    );
  }
}
