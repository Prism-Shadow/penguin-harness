/**
 * The MCP sign-in mechanisms, declared apart from what implements them: `McpCredentials` is the
 * side a running Session reaches, `McpSignIn` the side of the person who signs in and out.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { McpServerAuth } from "@prismshadow/penguin-core";
import type { McpServerSignIn, McpSignInFlowResponse, McpSignInStartResponse } from "./types.js";

/** McpCredentials: the mechanism McpCredentialsService implements. */
@Interface()
export abstract class McpCredentials {
  /** The sign-in an Agent has at a server now, see core's `McpAuthResolver`. */
  abstract authFor(
    agent: { projectId: string; agentId: string },
    server: { name: string; url: string; issuer?: string },
  ): McpServerAuth;
  /** After a change to the Agent's entries: signs out of those that are gone, or have another address or issuer. */
  abstract prune(projectId: string, agentId: string): Promise<void>;
  abstract deleteByAgent(projectId: string, agentId: string): void;
}

/** The query a browser was sent back with. */
export interface McpAuthorizationAnswer {
  state: string;
  code?: string;
  iss?: string;
  error?: string;
}

/** How a sign-in ended, and what it was for. */
export interface McpFinishedSignIn {
  projectId: string;
  agentId: string;
  server: string;
  outcome: McpSignInFlowResponse;
}

/** Whose flow a poll or a paste is about. */
export interface McpFlowRef {
  flowId: string;
  userId: string;
  projectId: string;
  agentId: string;
}

/** McpSignIn: the mechanism McpSignInService implements. */
@Interface()
export abstract class McpSignIn {
  /** The servers that have a sign-in or ask for one; the others are asked whether they want one. */
  abstract list(projectId: string, agentId: string): Promise<McpServerSignIn[]>;
  abstract start(input: {
    projectId: string;
    agentId: string;
    server: string;
    userId: string;
    /** The origin the person's browser is on. */
    origin: string;
  }): Promise<McpSignInStartResponse>;
  /** Redeems what a redirect brought, for the flow its `state` names, and stores the tokens. */
  abstract finish(answer: McpAuthorizationAnswer): Promise<McpFinishedSignIn>;
  abstract poll(ref: McpFlowRef): McpSignInFlowResponse;
  /** Finishes a flow with the address the browser ended on. */
  abstract paste(ref: McpFlowRef, url: string): Promise<McpSignInFlowResponse>;
  abstract signOut(projectId: string, agentId: string, server: string): void;
}
