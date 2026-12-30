/**
 * Signing an Agent in to an MCP server.
 *
 * `start` asks the server how it is signed in to, registers this installation there and builds the
 * page the person is sent to. The browser's way back only *deposits* what it carries (`deposit`):
 * that route has no session to check, so it contacts nobody and stores nothing. The code is
 * redeemed on the owner's own signed-in poll, or when the owner pastes the address the browser
 * ended on.
 *
 * Flows are kept in memory for ten minutes and are good for one answer. A restart drops them, which
 * costs a new sign-in. The PKCE verifier never leaves this process.
 */
import { randomBytes } from "node:crypto";
import {
  exchangeAuthorization,
  extractWWWAuthenticateParams,
  startAuthorization,
  validateAuthorizationResponseIssuer,
} from "@modelcontextprotocol/client";
import type { OAuthClientInformationMixed } from "@modelcontextprotocol/client";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { systemClock, type Clock } from "@prismshadow/penguin-library-sys";
import type { McpCredentialsDeps, McpCredentialsService } from "./credentials-service.js";
import { configuredClient, type McpEntry } from "./entry.js";
import { McpSignIn } from "./mcp.js";
import type { McpAuthorizationAnswer, McpFlowRef } from "./mcp.js";
import {
  discover,
  McpSignInError,
  missingScopes,
  register,
  signInError,
  splitScopes,
  storedTokens,
  type AuthorizationServer,
} from "./protocol.js";
import type { McpCredentialRow } from "./repos/mcp-credentials.js";
import { mayCarryToken, mayOpen, signInFetch } from "./sign-in-fetch.js";
import type {
  McpServerSignIn,
  McpSignInErrorCode,
  McpSignInFlowResponse,
  McpSignInStartResponse,
} from "./types.js";

export const FLOW_TTL_MS = 10 * 60_000;
/** Shorter than a sign-in's requests: the list waits for the slowest server. */
const PROBE_TIMEOUT_MS = 5_000;
/** Where every redirect lands. */
export const CALLBACK_PATH = "/api/mcp-oauth/callback";

interface Flow extends McpFlowRef {
  entry: McpEntry;
  authorization: AuthorizationServer;
  client: OAuthClientInformationMixed;
  redirectUri: string;
  scope: string | null;
  state: string;
  /** Dropped the moment the flow is spent. */
  verifier: string | null;
  answer: McpAuthorizationAnswer | null;
  expiresAt: number;
  outcome: McpSignInFlowResponse;
}

export interface McpSignInDeps extends McpCredentialsDeps {
  credentials: McpCredentialsService;
  /** This server on its own machine: where the browser is sent that can't come back to the page's origin. */
  localOrigin(): string;
}

const flowGone = () =>
  new HttpError(
    404,
    "mcp_oauth_flow_not_found",
    "This sign-in has expired or was already used. Start a new one.",
  );

const MESSAGES: Record<McpSignInErrorCode, string> = {
  not_supported:
    "The server offers no OAuth sign-in that PenguinHarness supports (PKCE with S256, and metadata about this very server).",
  client_id_needed:
    "The authorization server doesn't register PenguinHarness by itself. Register it there with the redirect address below and set oauth.client_id in the server's entry.",
  issuer_needed:
    "The entry has an oauth.client_secret but doesn't say which authorization server it is for. The MCP server names the one below. If the client is registered there, add it to the entry as oauth.issuer.",
  https_needed:
    "The server's address starts with http://, so the access token would travel unencrypted. Use its https:// address. Plain http works only for an IP address in the private network, or on this machine.",
  unsafe_address:
    "The sign-in leads into a private network, or to an address without https. An authorization server needs an https:// address, and one in a private network has to be named in the entry as oauth.issuer. Only on this machine does http:// work.",
  unreachable: "The server or its authorization server did not answer. Try again later.",
  denied: "Access was not approved.",
  refused: "The authorization server refused, or its answer could not be used. Start again.",
  entry_changed:
    "The server's entry was changed, or another sign-in was started, in the meantime. Start again.",
  failed: "PenguinHarness could not finish the sign-in. The reason is in the server's log.",
};

/**
 * A failure of our own, for the log. Its message may quote a config file or the vault; only the
 * database's is told, which names tables and columns and no value.
 */
function logFailure(err: unknown): void {
  const { name, code, message } = err as Partial<NodeJS.ErrnoException>;
  const said = [name, code, code === "ERR_SQLITE_ERROR" ? message : undefined];
  console.error(
    `[mcp-oauth] A sign-in was approved but not kept: ${said.filter(Boolean).join(" ")}`,
  );
}

/** Whether an authorization server may redirect a browser to this origin: https, or this very machine. */
function receivesRedirects(origin: string): boolean {
  return /^(?:https:\/\/|http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::|$))/.test(origin);
}

/** A credential as the owner sees it. */
function standing(row: McpCredentialRow): McpServerSignIn {
  const missing = missingScopes(row.wantedScope, row.scope);
  return {
    name: row.server,
    signedIn: row.accessToken !== null,
    account: {
      issuerHost: new URL(row.issuer).host,
      scopes: splitScopes(row.scope),
      ...(row.signedInBy !== null ? { signedInBy: row.signedInBy } : {}),
      signedInAt: row.signedInAt,
    },
    ...(missing.length > 0 ? { missingScopes: missing } : {}),
  };
}

export class McpSignInService implements McpSignIn {
  private readonly flows = new Map<string, Flow>();
  private readonly clock: Clock;

  constructor(private readonly deps: McpSignInDeps) {
    this.clock = deps.clock ?? systemClock;
  }

  private now(): number {
    return this.clock.now().getTime();
  }

  async list(projectId: string, agentId: string): Promise<McpServerSignIn[]> {
    // The file can be edited by hand, and a snapshot or a plugin replaces entries as well.
    await this.deps.credentials.prune(projectId, agentId);
    const { entries, waiting } = await this.deps.entries(projectId, agentId);
    const servers = entries.map(async (entry): Promise<McpServerSignIn[]> => {
      const { name } = entry;
      const row = this.deps.credentials.current({ projectId, agentId }, entry);
      if (row === undefined) {
        const asks = entry.declared || (await this.probe(entry))?.status === 401;
        return asks ? [{ name, signedIn: false }] : [];
      }
      return [standing(row)];
    });
    // An entry that lacks a vault key can't be asked, but its sign-in can be ended.
    const kept = this.deps.repo
      .listByAgent(projectId, agentId)
      .filter(({ server }) => waiting.includes(server));
    return [...(await Promise.all(servers)).flat(), ...kept.map(standing)];
  }

  /** The server's answer to something small without a credential; null when it doesn't answer. */
  private async probe({ url, transport, headers }: McpEntry): Promise<Response | null> {
    const isPost = transport === "http";
    try {
      const response = await fetch(url, {
        method: isPost ? "POST" : "GET",
        headers: {
          ...headers,
          accept: "application/json, text/event-stream",
          ...(isPost ? { "content-type": "application/json" } : {}),
        },
        ...(isPost ? { body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) } : {}),
        redirect: "manual",
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      });
      // It may be a stream that never ends.
      void response.body?.cancel().catch(() => undefined);
      return response;
    } catch {
      return null;
    }
  }

  async start(input: {
    projectId: string;
    agentId: string;
    server: string;
    userId: string;
    origin: string;
  }): Promise<McpSignInStartResponse> {
    const { entries } = await this.deps.entries(input.projectId, input.agentId);
    const entry = entries.find((e) => e.name === input.server);
    if (entry === undefined) {
      throw new HttpError(
        404,
        "mcp_server_not_found",
        "The Agent has no MCP server of this name that can be signed in to: an http or sse entry without an Authorization header of its own, with every vault key set.",
      );
    }
    try {
      return await this.open(entry, input);
    } catch (err) {
      const { code, value } = signInError(err, "not_supported");
      throw new HttpError(
        code === "unreachable" ? 502 : 422,
        `mcp_oauth_${code}`,
        `${MESSAGES[code]}${value !== undefined ? `\n${value}` : ""}`,
        undefined,
        value !== undefined ? { value } : undefined,
      );
    }
  }

  private async open(
    entry: McpEntry,
    { projectId, agentId, userId, origin }: Parameters<McpSignIn["start"]>[0],
  ): Promise<McpSignInStartResponse> {
    if (!mayCarryToken(entry.url)) throw new McpSignInError("https_needed");
    const asked = await this.probe(entry);
    if (asked === null) throw new McpSignInError("unreachable");
    const challenge = extractWWWAuthenticateParams(asked);
    const fetchFn = signInFetch(entry, this.deps);
    const authorization = await discover(entry, challenge.resourceMetadataUrl, fetchFn);
    const { metadata, resource } = authorization;
    // The MCP server says who its authorization server is, and could name one that collects secrets.
    if (entry.clientSecret !== undefined && entry.issuer === undefined) {
      throw new McpSignInError("issuer_needed", new URL(metadata.issuer).href);
    }

    const scopes = this.scopesToAsk(
      entry,
      challenge.scope !== undefined ? splitScopes(challenge.scope) : authorization.scopes,
      metadata.scopes_supported,
      this.deps.credentials.current({ projectId, agentId }, entry),
    );
    const scope = scopes.length > 0 ? scopes.join(" ") : undefined;
    const base = receivesRedirects(origin) ? origin : this.deps.localOrigin();
    const redirectUri = `${base}${CALLBACK_PATH}`;
    const client =
      configuredClient(entry) ?? (await register(metadata, redirectUri, scope, fetchFn));
    const state = randomBytes(32).toString("base64url");
    const { authorizationUrl, codeVerifier } = await startAuthorization(metadata.issuer, {
      metadata,
      clientInformation: client,
      redirectUrl: redirectUri,
      ...(scope !== undefined ? { scope } : {}),
      state,
      resource,
    });
    // The SDK sends no code over plain http, but says so only after the person has approved.
    if (![authorizationUrl, new URL(metadata.token_endpoint)].every((u) => mayOpen(u, entry.url))) {
      throw new McpSignInError("unsafe_address");
    }

    // One sign-in per server at a time: a late answer to another must not land in this one's place.
    this.dropFlows(projectId, agentId, entry.name);
    const flowId = randomBytes(32).toString("base64url");
    this.flows.set(flowId, {
      flowId,
      projectId,
      agentId,
      userId,
      entry,
      authorization,
      client,
      redirectUri,
      scope: scope ?? null,
      state,
      verifier: codeVerifier,
      answer: null,
      expiresAt: this.now() + FLOW_TTL_MS,
      outcome: { status: "pending" },
    });
    return {
      flowId,
      authorizeUrl: authorizationUrl.href,
      authorizationHost: authorizationUrl.host,
      serverHost: new URL(entry.url).host,
      chosenByServer:
        entry.issuer === undefined && authorizationUrl.host !== new URL(entry.url).host,
      scopes,
    };
  }

  /**
   * The entry's own list when it has one, because a person wrote it; else what the server asks for.
   * After a call that lacked a scope, that one and all that is granted already, so that nothing is
   * lost. `offline_access` where it is known: without it many issue no refresh token.
   */
  private scopesToAsk(
    entry: McpEntry,
    named: string[],
    supported: string[] | undefined,
    before: { scope: string | null; wantedScope: string | null } | undefined,
  ): string[] {
    const scopes = new Set(entry.scopes.length > 0 ? entry.scopes : named);
    const wanted = splitScopes(before?.wantedScope);
    if (wanted.length > 0) {
      for (const scope of [...splitScopes(before!.scope), ...wanted]) scopes.add(scope);
    }
    if (scopes.size > 0 && supported?.includes("offline_access")) scopes.add("offline_access");
    return [...scopes];
  }

  deposit(answer: McpAuthorizationAnswer): { projectId: string; agentId: string; server: string } {
    this.sweep();
    const flow = [...this.flows.values()].find((f) => f.state === answer.state);
    if (flow === undefined || flow.verifier === null || flow.answer !== null) throw flowGone();
    flow.answer = answer;
    return { projectId: flow.projectId, agentId: flow.agentId, server: flow.entry.name };
  }

  async poll(ref: McpFlowRef): Promise<McpSignInFlowResponse> {
    const flow = this.require(ref);
    const { answer, verifier } = flow;
    if (answer !== null && verifier !== null) {
      // Spent before anything is waited for: another poll finds nothing to redeem.
      flow.answer = null;
      flow.verifier = null;
      try {
        await this.redeem(flow, answer, verifier);
        flow.outcome = { status: "done" };
      } catch (err) {
        const { code } = signInError(err, "refused");
        flow.outcome = { status: "error", error: code, message: MESSAGES[code] };
      }
    }
    return flow.outcome;
  }

  async paste(ref: McpFlowRef, url: string): Promise<McpSignInFlowResponse> {
    const flow = this.require(ref);
    const pasted = URL.canParse(url) ? new URL(url) : null;
    const answer =
      pasted !== null && `${pasted.origin}${pasted.pathname}` === flow.redirectUri
        ? answerOf(pasted.searchParams)
        : null;
    if (answer?.state !== flow.state) {
      throw new HttpError(
        400,
        "mcp_oauth_wrong_address",
        "This is not the address the sign-in ended on. Copy the whole address from the browser's address bar.",
      );
    }
    this.deposit(answer);
    return this.poll(ref);
  }

  signOut(projectId: string, agentId: string, server: string): boolean {
    this.dropFlows(projectId, agentId, server);
    const row = this.deps.repo.get({ projectId, agentId, server });
    if (row !== undefined) this.deps.credentials.forget(row);
    return row !== undefined;
  }

  private async redeem(
    flow: Flow,
    answer: McpAuthorizationAnswer,
    verifier: string,
  ): Promise<void> {
    const { projectId, agentId, entry, client, authorization } = flow;
    const { metadata, resource } = authorization;
    // Before anything else of the answer is read: an error, too, may come from another server.
    validateAuthorizationResponseIssuer({
      iss: answer.iss,
      expectedIssuer: metadata.issuer,
      issParameterSupported: metadata.authorization_response_iss_parameter_supported === true,
    });
    if (answer.code === undefined) {
      throw new McpSignInError(answer.error === "access_denied" ? "denied" : "refused");
    }
    const answered = await exchangeAuthorization(metadata.issuer, {
      metadata,
      clientInformation: client,
      authorizationCode: answer.code,
      ...(answer.iss !== undefined ? { iss: answer.iss } : {}),
      codeVerifier: verifier,
      redirectUri: flow.redirectUri,
      resource,
      fetchFn: signInFetch(entry, this.deps),
    });
    const tokens = storedTokens(answered, flow.scope, this.clock.now());
    const issued = { serverUrl: entry.url, issuer: metadata.issuer, metadata, client };
    try {
      if (answered.token_type.toLowerCase() !== "bearer") throw new McpSignInError("refused");
      // Edited, signed out or started anew meanwhile: the tokens are for nobody.
      const { entries } = await this.deps.entries(projectId, agentId);
      const isUnchanged = entries.some(
        (e) => e.name === entry.name && e.url === entry.url && e.issuer === entry.issuer,
      );
      if (!isUnchanged || this.flows.get(flow.flowId) !== flow) {
        throw new McpSignInError("entry_changed");
      }
      const before = this.deps.repo.get({ projectId, agentId, server: entry.name });
      this.deps.repo.save({
        ...{ projectId, agentId, server: entry.name },
        ...issued,
        ...tokens,
        resource,
        signedInBy: flow.userId,
        signedInAt: this.clock.now().toISOString(),
      });
      // Not those of the same client: there, giving back one token may end the new sign-in too.
      if (before !== undefined && before.client.client_id !== client.client_id) {
        this.deps.credentials.giveBack(before, before);
      }
    } catch (err) {
      this.deps.credentials.giveBack(issued, tokens);
      if (err instanceof McpSignInError) throw err;
      logFailure(err);
      throw new McpSignInError("failed");
    }
  }

  private dropFlows(projectId: string, agentId: string, server: string): void {
    for (const [id, flow] of this.flows) {
      const isSame = flow.projectId === projectId && flow.agentId === agentId;
      if (isSame && flow.entry.name === server) this.flows.delete(id);
    }
  }

  /** The caller's own flow. 404 for anything else, so that a flow id tells nothing about what exists. */
  private require(ref: McpFlowRef): Flow {
    this.sweep();
    const flow = this.flows.get(ref.flowId);
    if (
      flow?.userId !== ref.userId ||
      flow.projectId !== ref.projectId ||
      flow.agentId !== ref.agentId
    ) {
      throw flowGone();
    }
    return flow;
  }

  private sweep(): void {
    for (const [id, flow] of this.flows) if (flow.expiresAt <= this.now()) this.flows.delete(id);
  }
}

/** An opaque value as an answer may hold it: bounded, and nothing a page or a log could trip over. */
const OPAQUE_RE = /^[\x21-\x7e]{1,4096}$/;

/** Reads an answer's query; null when it is not one. The authorization server's error text is not read at all. */
export function answerOf(query: URLSearchParams): McpAuthorizationAnswer | null {
  const read = (name: string) => {
    const value = query.get(name);
    return value !== null && OPAQUE_RE.test(value) ? value : undefined;
  };
  const state = read("state");
  const code = read("code");
  const error = read("error");
  // One that can't be read is another issuer's, not a missing one.
  const iss = query.has("iss") ? (read("iss") ?? "unreadable") : undefined;
  if (state === undefined || (code === undefined && error === undefined)) return null;
  return {
    state,
    ...(code !== undefined ? { code } : {}),
    ...(iss !== undefined ? { iss } : {}),
    ...(error !== undefined ? { error } : {}),
  };
}
