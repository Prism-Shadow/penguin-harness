/**
 * The seam between an MCP server's connection and whoever holds its credentials. Core stores no
 * token, refreshes none and starts no sign-in: a host that can sign in hands the provider an
 * {@link McpAuthResolver}, and the connection asks it for a token before every request and tells
 * it what the server refused. Everything that crosses is plain data or a plain function, since
 * the Session plugin carries its own copy of core.
 */

/** What a server answered to a request it refused for its credentials: its `WWW-Authenticate`, taken apart. */
export interface McpAuthChallenge {
  /** 401: no token, or one the server doesn't accept. 403: the token lacks `scope`. */
  status: 401 | 403;
  scope?: string;
  resourceMetadataUrl?: string;
  error?: string;
  errorDescription?: string;
}

/** The credentials of one server, as its host hands them out. */
export interface McpServerAuth {
  /**
   * Names the credential without holding it. Part of the connection's identity: when it
   * changes, the next context connects anew, and an on-demand server at its next use. A
   * refreshed token is the same credential.
   */
  identity?: string;
  /** The token of the next request, asked before every one; undefined = send none. */
  token(): Promise<string | undefined>;
  /**
   * The server answered 401. Resolves once {@link token} has another token, and the refused
   * request is sent once more; rejects when it has none. A rejection whose `code` is
   * `"mcp_sign_in_required"` reports the server as waiting for a sign-in; any other is a
   * failure that may pass. `refused` is the token that request carried, undefined for none:
   * another request may have had the same answer, and a new token, before this one.
   */
  onUnauthorized(challenge: McpAuthChallenge, refused: string | undefined): Promise<void>;
  /** The server answered 403 `insufficient_scope`: that call fails, the connection stays. */
  onInsufficientScope?(challenge: McpAuthChallenge): void;
  /** What else belongs to this credential and must not be shown when the server repeats it. */
  secrets?(): readonly string[];
}

/**
 * Answers the credentials of an `http` / `sse` entry, or null when nobody can sign in to it. An
 * entry nobody signed in to yet gets an answer too, whose token is undefined: a later sign-in
 * then serves the next connect.
 * Asked for the entries that send no `Authorization` header of their own, each time a server
 * list is configured. `url` is the address as the connection uses it, vault values filled in: it
 * may hold a secret, so it is not for storing or logging as it is. `issuer` is the entry's
 * `oauth.issuer`: a credential of another authorization server is not this entry's.
 */
export type McpAuthResolver = (server: {
  name: string;
  url: string;
  issuer?: string;
}) => McpServerAuth | null;

/** The `code` of an error that says a server waits for a sign-in, see {@link McpServerAuth.onUnauthorized}. */
export const SIGN_IN_REQUIRED = "mcp_sign_in_required";
