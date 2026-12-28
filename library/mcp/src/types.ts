/** The wire shapes of the MCP sign-in routes. Plain data: no field here ever holds a token, a code or a client secret. */

/**
 * Where an entry stands with its server's sign-in:
 * - `connected`: signed in, and the credential works as far as this server knows.
 * - `sign_in`: the server answered 401, or the entry declares a sign-in, and nobody signed in yet.
 * - `sign_in_again`: the sign-in ended (revoked, expired, refused); only a new one helps.
 * - `unreachable`: it could not be checked, or the credential could not be renewed just now.
 * - `not_needed`: the server answered without a sign-in, or the entry sends its own `Authorization`.
 * - `unchecked`: nothing has asked the server yet.
 */
export type McpSignInState =
  "connected" | "sign_in" | "sign_in_again" | "unreachable" | "not_needed" | "unchecked";

/** Whose sign-in an Agent uses at a server. */
export interface McpSignInAccount {
  /** The authorization server's host. */
  issuerHost: string;
  scopes: string[];
  /** The user who signed in; absent when that account was deleted. */
  signedInBy?: string;
  signedInAt: string;
}

/** One `http` / `sse` entry of the Agent's `mcpServers`. */
export interface McpServerSignIn {
  name: string;
  state: McpSignInState;
  /** Vault keys the entry references and the vault lacks: nothing is asked of the server before they are set. */
  missingKeys?: string[];
  account?: McpSignInAccount;
  /** Scopes a call was refused for (403 insufficient_scope) and a new sign-in would ask for. */
  wantedScopes?: string[];
}

export interface McpSignInsResponse {
  servers: McpServerSignIn[];
}

/** How the browser's answer travels back: `callback` lands on this server, `manual` is pasted. */
export type McpSignInMode = "callback" | "manual";

export interface McpSignInStartRequest {
  /** Defaults to `callback`; a redirect this origin cannot receive opens as `manual`. */
  mode?: McpSignInMode;
}

export interface McpSignInStartResponse {
  flowId: string;
  authorizeUrl: string;
  mode: McpSignInMode;
  /** The host the person is sent to; shown before the page is opened. */
  authorizationHost: string;
  /** The MCP server's own host. */
  serverHost: string;
  /** Where the browser is sent back to; a client registered by hand must list it. */
  redirectUri: string;
  scopes: string[];
  expiresAt: string;
}

/** Why a sign-in could not start or did not finish. */
export type McpSignInErrorCode =
  /** The server names no authorization server, or one whose metadata can't be used. */
  | "not_supported"
  /** The authorization server doesn't say that it supports PKCE with S256. */
  | "no_pkce"
  /** The server's metadata describes another resource. */
  | "resource_mismatch"
  /** An answer or a metadata document came from another issuer than the one asked. */
  | "issuer_mismatch"
  /** The authorization server registers no clients: the entry needs `oauth.client_id`. */
  | "client_id_needed"
  /** The entry has an `oauth.client_secret` and doesn't say in `oauth.issuer` who may get it. */
  | "issuer_needed"
  /** The authorization server refused to register this installation. */
  | "registration_refused"
  /** The entry's address is plain http and leads out of the private network: a token could be read on its way. */
  | "https_needed"
  /** An address in the flow is not one this server may contact. */
  | "unsafe_address"
  | "unreachable"
  /** The person, or the authorization server on their behalf, said no. */
  | "denied"
  /** The authorization server answered with another error, or refused the code. */
  | "refused"
  /** The entry was edited or removed while the sign-in was open. */
  | "entry_changed";

export type McpSignInFlowStatus = "pending" | "done" | "error";

export interface McpSignInFlowResponse {
  status: McpSignInFlowStatus;
  server: string;
  error?: McpSignInErrorCode;
}

/** The address the browser ended on, pasted whole. */
export interface McpSignInPasteRequest {
  url: string;
}

export interface McpSignOutResponse {
  /** False when there was nothing to sign out of. */
  signedOut: boolean;
}
