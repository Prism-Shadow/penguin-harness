/**
 * The seam between an MCP server's connection and the host that holds its sign-in. Core stores no
 * token, renews none and starts no sign-in: it asks for a token before every request and tells
 * the host what the server refused.
 */

/** One sign-in at one server, as the host hands it out. It answers for that sign-in alone. */
export interface McpServerAuth {
  /** Names the sign-in without holding it, "nobody" included. A renewed token is the same sign-in. */
  identity: string;
  /** The token of the next request; undefined = send none. Rejects once somebody signed in or out. */
  token(): Promise<string | undefined>;
  /**
   * The server answered 401 to a request that carried `refused`. Resolves once {@link token} has
   * another one, and the request is sent once more. Rejects when it has none: with the `code`
   * {@link SIGN_IN_REQUIRED} if a person has to sign in, otherwise for a reason that may pass.
   */
  onUnauthorized(refused: string | undefined): Promise<void>;
  /** The server answered 403 `insufficient_scope`: that call fails, the connection stays. */
  onInsufficientScope(scope: string | undefined): void;
}

/**
 * Answers for whoever is signed in to a server now; asked before every use of it. Only for `http`
 * and `sse` entries that send no `Authorization` header of their own. `url` has its vault values
 * filled in, so it may hold a secret. `issuer` is the entry's `oauth.issuer`.
 */
export type McpAuthResolver = (server: {
  name: string;
  url: string;
  issuer?: string;
}) => McpServerAuth;

/** The `code` of an error, and of a connect result, that says a server waits for a sign-in. */
export const SIGN_IN_REQUIRED = "mcp_sign_in_required";
