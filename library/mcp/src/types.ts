/** The wire shapes of the MCP sign-in routes. No field here ever holds a token, a code or a client secret. */

/** An `http` / `sse` entry of the Agent that has a sign-in or asks for one. */
export interface McpServerSignIn {
  name: string;
  /** False: only a person's sign-in makes the server work, the first one or, with an `account`, a new one. */
  signedIn: boolean;
  /** Whose sign-in the Agent uses, or used until it ended. */
  account?: {
    /** The authorization server's host. */
    issuerHost: string;
    scopes: string[];
    /** The user who signed in; absent when that account was deleted. */
    signedInBy?: string;
    signedInAt: string;
  };
  /** Scopes a call was refused for (403 insufficient_scope); the next sign-in asks for them too. */
  missingScopes?: string[];
}

export interface McpSignInsResponse {
  servers: McpServerSignIn[];
}

export interface McpSignInStartResponse {
  flowId: string;
  authorizeUrl: string;
  /** The host the person is sent to; shown before the page is opened. */
  authorizationHost: string;
  /** The MCP server's own host. */
  serverHost: string;
  /** The MCP server named that host, and neither the entry nor its own address did. */
  chosenByServer: boolean;
  scopes: string[];
}

/** Why a sign-in could not start or did not finish. */
export type McpSignInErrorCode =
  /** No authorization server, or one that lacks what the MCP specification requires (PKCE, matching metadata). */
  | "not_supported"
  /** The authorization server doesn't register this installation: the entry needs `oauth.client_id`. */
  | "client_id_needed"
  /** The entry has an `oauth.client_secret` and doesn't say in `oauth.issuer` who may get it. */
  | "issuer_needed"
  /** The entry's address is plain http: a token could be read on its way. */
  | "https_needed"
  /** The sign-in leads into the private network, and the entry doesn't name that host. */
  | "unsafe_address"
  | "unreachable"
  /** The person said no. */
  | "denied"
  /** The authorization server refused, or the answer is not one of its own. */
  | "refused"
  /** The entry was edited, or another sign-in was started, while this one was open. */
  | "entry_changed"
  /** This server could not keep what it was given; its log says why. */
  | "failed";

export interface McpSignInFlowResponse {
  status: "pending" | "done" | "error";
  error?: McpSignInErrorCode;
  /** The error in words. */
  message?: string;
}

export interface McpSignOutResponse {
  /** False when there was nothing to sign out of. */
  signedOut: boolean;
}
