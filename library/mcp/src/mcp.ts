/**
 * The MCP sign-in mechanisms: what a node may require, declared apart from what implements it.
 *
 * `McpCredentials` is the host side a running Session reaches: the token for a request, what to do
 * about a refusal, and the values that must never be shown. `McpSignIn` is the person's side:
 * where each server stands, and the flows that start, finish and end a sign-in.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type {
  McpServerSignIn,
  McpSignInErrorCode,
  McpSignInFlowStatus,
  McpSignInMode,
  McpSignInState,
} from "./types.js";

/** Which server a request goes to, for which Agent. A credential of another address or issuer is not this one's. */
export interface McpServerRef {
  projectId: string;
  agentId: string;
  /** The entry's name. */
  server: string;
  /** The entry's address, vault references filled in. */
  url: string;
  /** The entry's `oauth.issuer`, when it sets one. */
  issuer?: string;
}

/** What a 401 or 403 answer said in its `WWW-Authenticate` header. */
export interface McpChallenge {
  /** The token the refused request carried; absent when it carried none. */
  token?: string;
  scope?: string;
  resourceMetadataUrl?: string;
}

/** McpCredentials: the mechanism McpCredentialsService implements. */
@Interface()
export abstract class McpCredentials {
  /**
   * Names the credential the Agent has for this server, without holding it. Having none has a name
   * as well, another one after each sign-in that is over: what was reached then is not reached now.
   */
  abstract identity(ref: McpServerRef): string;
  /**
   * The access token for the next request, renewed first when it is about to expire; undefined
   * when the Agent has none for this server. Rejects when the token has expired and could not be
   * renewed just now.
   */
  abstract token(ref: McpServerRef): Promise<string | undefined>;
  /** The server answered 401. True when another token is there now and the request may be sent once more. */
  abstract refused(ref: McpServerRef, challenge: McpChallenge): Promise<boolean>;
  /** The server answered 403 insufficient_scope: remembered, so that a new sign-in asks for it too. */
  abstract scopeRefused(ref: McpServerRef, challenge: McpChallenge): void;
  /** Every secret of this server that a result could repeat, the ones a renewal replaced included. */
  abstract secrets(ref: McpServerRef): string[];
  /** Where the entry stands, without asking the server. */
  abstract state(ref: McpServerRef): McpSignInState;
  abstract deleteByAgent(projectId: string, agentId: string): void;
}

/** A sign-in that was opened, as its owner's dialog needs it. */
export interface McpSignInStarted {
  flowId: string;
  authorizeUrl: string;
  mode: McpSignInMode;
  authorizationHost: string;
  serverHost: string;
  redirectUri: string;
  scopes: string[];
  expiresAt: string;
}

export interface McpSignInFlow {
  status: McpSignInFlowStatus;
  server: string;
  error?: McpSignInErrorCode;
}

/** The query a browser was sent back with. */
export interface McpAuthorizationAnswer {
  state: string;
  /** The path segment after `callback/`; absent on the shared path. */
  tag?: string;
  code?: string;
  iss?: string;
  error?: string;
}

/** Which server a sign-in is for, as the page the browser ends on names it. */
export interface McpSignInSubject {
  projectId: string;
  agentId: string;
  server: string;
}

/** Whose flow a poll or a paste is about. */
export interface McpFlowRef {
  flowId: string;
  userId: string;
  projectId: string;
  agentId: string;
}

/** The public description of this installation as an OAuth client (a Client ID Metadata Document). */
export interface McpClientDocument {
  client_id: string;
  client_name: string;
  client_uri: string;
  redirect_uris: string[];
  grant_types: string[];
  response_types: string[];
  token_endpoint_auth_method: string;
  application_type: string;
}

/** McpSignIn: the mechanism McpSignInService implements. */
@Interface()
export abstract class McpSignIn {
  /** Every http / sse entry of the Agent; `check` asks the servers that nothing is known about. */
  abstract list(projectId: string, agentId: string, check: boolean): Promise<McpServerSignIn[]>;
  abstract start(input: {
    projectId: string;
    agentId: string;
    server: string;
    userId: string;
    mode: McpSignInMode;
    /** The origin the person's browser is on. */
    origin: string;
  }): Promise<McpSignInStarted>;
  /** Keeps what a redirect brought until the owner's next poll; contacts nobody. Answers what it was for. */
  abstract deposit(answer: McpAuthorizationAnswer): McpSignInSubject;
  abstract poll(ref: McpFlowRef): Promise<McpSignInFlow>;
  /** Finishes a flow with the address the browser ended on. */
  abstract paste(ref: McpFlowRef, url: string): Promise<McpSignInFlow>;
  abstract signOut(projectId: string, agentId: string, server: string): boolean;
  /** The names of the servers the Agent has a working credential for, as far as this server knows. */
  abstract signedIn(projectId: string, agentId: string): string[];
  /**
   * After an edit of the named servers: signs out of those that are gone or moved to another
   * address. What the edit didn't touch keeps its sign-in, whatever the entries say by now.
   */
  abstract entriesEdited(
    projectId: string,
    agentId: string,
    names: readonly string[],
  ): Promise<void>;
  /** This installation's client document, served at `origin`. */
  abstract clientDocument(origin: string): McpClientDocument;
}
