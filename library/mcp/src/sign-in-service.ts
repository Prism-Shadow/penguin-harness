/**
 * Signing an Agent in to an MCP server.
 *
 * `start` asks the server how it is signed in to, chooses a client identity and builds the page the
 * person is sent to. The browser's way back only *deposits* what it carries (`deposit`): that route
 * has no session to check, so it contacts nobody and stores nothing. The code is redeemed on the
 * owner's own signed-in poll, or when the owner pastes the address the browser ended on.
 *
 * Flows are kept in memory for ten minutes and are good for one answer. A restart drops them, which
 * costs a new sign-in. The PKCE verifier never leaves this process.
 *
 * A registration of this installation is kept once a sign-in with it has finished, and dropped
 * when a person was sent to the authorization server with it and never came back: a server that
 * has forgotten the client shows its error to that person only, and nothing here would learn of it.
 */
import { randomBytes } from "node:crypto";
import {
  exchangeAuthorization,
  extractWWWAuthenticateParams,
  startAuthorization,
  validateAuthorizationResponseIssuer,
} from "@modelcontextprotocol/client";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { systemClock, type Clock } from "@prismshadow/penguin-library-sys";
import { isInClear, zoneOfHost, type AddressPolicy } from "./address-policy.js";
import { storedTokens, type McpCredentialsService } from "./credentials-service.js";
import { configuredClient, entryTag, type McpEntry } from "./entry.js";
import { GuardedFetch, type FetchFn } from "./guarded-fetch.js";
import { McpSignIn } from "./mcp.js";
import type {
  McpAuthorizationAnswer,
  McpClientDocument,
  McpFlowRef,
  McpServerRef,
  McpSignInFlow,
  McpSignInStarted,
  McpSignInSubject,
} from "./mcp.js";
import {
  acceptsPublicClients,
  advertisesIss,
  clientDocument,
  discover,
  mayOpen,
  register,
  type AuthorizationServer,
  type OAuthClient,
} from "./protocol.js";
import type {
  McpCredentialsRepo,
  McpCredentialTokens,
  McpRegistration,
  McpRegistrationKey,
} from "./repos/mcp-credentials.js";
import { missingScopes, scopesToAsk, splitScopes } from "./scopes.js";
import type { Observation } from "./shared-state.js";
import { McpSignInError, signInError } from "./sign-in-error.js";
import type { McpServerSignIn, McpSignInMode } from "./types.js";

export const FLOW_TTL_MS = 10 * 60_000;
/** How long an answer to "does this server ask for a sign-in?" is believed. */
const OBSERVATION_TTL_MS = 5 * 60_000;
/** Where every redirect lands; one path, because a registered redirect address is compared as a whole. */
export const CALLBACK_PATH = "/api/mcp-oauth/callback";
export const CLIENT_DOCUMENT_PATH = "/api/mcp-oauth/client.json";

/** This installation as one sign-in uses it. */
interface Identity {
  client: OAuthClient;
  redirectUri: string;
  /** The callback path's own segment, when this sign-in has a path of its own. */
  tag: string | null;
  /** The registration `client` comes from; absent for the entry's own client and for our document. */
  registration?: { key: McpRegistrationKey } & McpRegistration;
}

interface Flow extends McpFlowRef, Identity {
  server: string;
  serverUrl: string;
  state: string;
  authorization: AuthorizationServer;
  /** What this sign-in may contact, as its first requests to the server settled it. */
  policy: AddressPolicy;
  scope: string | null;
  /** Dropped the moment the flow is spent. */
  verifier: string | null;
  answer: McpAuthorizationAnswer | null;
  expiresAt: number;
  outcome: Pick<McpSignInFlow, "status" | "error">;
}

export interface McpSignInDeps {
  repo: McpCredentialsRepo;
  credentials: McpCredentialsService;
  /** The Agent's saved http / sse entries, vault references filled in; 404 when there is no such Agent. */
  entries(projectId: string, agentId: string): Promise<McpEntry[]>;
  /** This server on its own machine: where a pasted sign-in's browser is sent. */
  localOrigin(): string;
  fetch?: GuardedFetch;
  clock?: Clock;
}

const flowGone = () =>
  new HttpError(
    404,
    "mcp_oauth_flow_not_found",
    "This sign-in has expired or does not exist. Start a new one.",
  );

/** Says which line is missing, without saying that this issuer is the right one: only a person knows. */
const issuerNeeded = (issuer: string) =>
  "The entry has an oauth.client_secret but doesn't say which authorization server it is for. " +
  `The MCP server names ${issuer}. If the client is registered there, add this line to the ` +
  `entry's oauth block: issuer: ${issuer}`;

const START_MESSAGES: Partial<Record<McpSignInError["code"], string>> = {
  not_supported: "The server does not offer an OAuth sign-in that this version can use.",
  no_pkce: "The authorization server does not say that it supports PKCE (S256), so it is not used.",
  resource_mismatch: "The server's sign-in metadata describes another server.",
  issuer_mismatch: "The authorization server's metadata names another issuer.",
  client_id_needed:
    "The authorization server registers no clients. Register one there and set oauth.client_id on the entry.",
  registration_refused: "The authorization server refused to register this installation.",
  https_needed:
    "The server's address starts with http://, so the access token would travel unencrypted. Use its https:// address in the entry; plain http is accepted only on this machine or in a private network, and behind an outbound proxy this server can't tell whether an address is private.",
  unsafe_address: "The sign-in leads to an address that this server may not contact.",
  unreachable: "The server could not be reached.",
};

/** Whether an authorization server may redirect a browser to this origin: https, or this very machine. */
function receivesRedirects(origin: string): boolean {
  if (!URL.canParse(origin)) return false;
  const url = new URL(origin);
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && zoneOfHost(url.hostname) === "loopback";
}

export class McpSignInService implements McpSignIn {
  private readonly flows = new Map<string, Flow>();
  /** Whether an origin was seen to serve this installation's client document to the internet. */
  private readonly publicOrigins = new Map<string, { served: boolean; at: number }>();
  private readonly fetch: GuardedFetch;
  private readonly clock: Clock;

  constructor(private readonly deps: McpSignInDeps) {
    this.fetch = deps.fetch ?? new GuardedFetch();
    this.clock = deps.clock ?? systemClock;
  }

  private now(): number {
    return this.clock.now().getTime();
  }

  private ref(projectId: string, agentId: string, entry: McpEntry): McpServerRef {
    return {
      projectId,
      agentId,
      server: entry.name,
      url: entry.url,
      ...(entry.issuer !== undefined ? { issuer: entry.issuer } : {}),
    };
  }

  async list(projectId: string, agentId: string, check: boolean): Promise<McpServerSignIn[]> {
    const entries = await this.deps.entries(projectId, agentId);
    return Promise.all(
      entries.map(async (entry): Promise<McpServerSignIn> => {
        if (entry.ownAuthorization) return { name: entry.name, state: "not_needed" };
        if (entry.missingKeys.length > 0) {
          return { name: entry.name, state: "unchecked", missingKeys: entry.missingKeys };
        }
        const { credentials } = this.deps;
        const ref = this.ref(projectId, agentId, entry);
        const row = credentials.current(ref);
        if (row === undefined) {
          const seen = credentials.observed(ref);
          const stale = seen === undefined || this.now() - seen.at > OBSERVATION_TTL_MS;
          if (check && stale) await this.probe(ref, entry, this.fetch.policy(entry.url));
          const state = credentials.state(ref);
          // An entry that declares a sign-in wants one, also where the server lets strangers in.
          const asks = entry.declared && (state === "unchecked" || state === "not_needed");
          return { name: entry.name, state: asks ? "sign_in" : state };
        }
        const wanted = missingScopes(row.wantedScope, row.scope);
        return {
          name: entry.name,
          state: credentials.state(ref),
          account: {
            issuerHost: new URL(row.issuer).host,
            scopes: splitScopes(row.scope),
            ...(row.signedInBy !== null ? { signedInBy: row.signedInBy } : {}),
            signedInAt: row.signedInAt,
          },
          ...(wanted.length > 0 ? { wantedScopes: wanted } : {}),
        };
      }),
    );
  }

  /** Asks the server something small without a credential, and remembers whether it wants one. */
  private async probe(
    ref: McpServerRef,
    entry: McpEntry,
    policy: AddressPolicy,
  ): Promise<Observation> {
    const at = this.now();
    let seen: Observation;
    try {
      const headers = new Headers(entry.headers);
      headers.set("accept", "application/json, text/event-stream");
      const post = entry.transport === "http";
      if (post) headers.set("content-type", "application/json");
      const response = await this.fetch.for(policy, { probe: true })(entry.url, {
        method: post ? "POST" : "GET",
        headers,
        ...(post ? { body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) } : {}),
      });
      if (response.status === 401) {
        const { scope, resourceMetadataUrl } = extractWWWAuthenticateParams(response);
        seen = {
          answer: "asks",
          at,
          ...(scope !== undefined ? { scope } : {}),
          ...(resourceMetadataUrl !== undefined
            ? { resourceMetadataUrl: resourceMetadataUrl.href }
            : {}),
        };
      } else {
        seen = { answer: response.status >= 500 ? "silent" : "open", at };
      }
    } catch {
      seen = { answer: "silent", at };
    }
    this.deps.credentials.observe(ref, seen);
    return seen;
  }

  async start(input: {
    projectId: string;
    agentId: string;
    server: string;
    userId: string;
    mode: McpSignInMode;
    origin: string;
  }): Promise<McpSignInStarted> {
    const { projectId, agentId, userId } = input;
    const entry = (await this.deps.entries(projectId, agentId)).find(
      (e) => e.name === input.server,
    );
    if (entry === undefined) {
      throw new HttpError(
        404,
        "mcp_server_not_found",
        "The Agent has no HTTP or SSE MCP server of this name.",
      );
    }
    if (entry.ownAuthorization) {
      throw new HttpError(
        409,
        "mcp_oauth_own_authorization",
        "This server sends an Authorization header of its own. Remove it to sign in instead.",
      );
    }
    if (entry.missingKeys.length > 0) {
      throw new HttpError(
        409,
        "mcp_oauth_needs_setup",
        `Set these vault keys first: ${entry.missingKeys.join(", ")}.`,
      );
    }
    const mode =
      input.mode === "callback" && receivesRedirects(input.origin) ? "callback" : "manual";
    const base = mode === "callback" ? input.origin : this.deps.localOrigin();
    try {
      return await this.open(entry, { projectId, agentId, userId }, mode, base);
    } catch (err) {
      const { code, issuer } = signInError(err, "refused");
      throw new HttpError(
        code === "unreachable" ? 502 : 422,
        `mcp_oauth_${code}`,
        issuer !== undefined
          ? issuerNeeded(issuer)
          : (START_MESSAGES[code] ?? "The sign-in could not be started."),
        undefined,
        issuer !== undefined
          ? { issuer }
          : // What the person has to enter where they register a client by hand.
            code === "client_id_needed"
            ? { redirectUri: `${base}${CALLBACK_PATH}` }
            : undefined,
      );
    }
  }

  private async open(
    entry: McpEntry,
    owner: { projectId: string; agentId: string; userId: string },
    mode: McpSignInMode,
    base: string,
  ): Promise<McpSignInStarted> {
    const ref = this.ref(owner.projectId, owner.agentId, entry);
    const policy = this.fetch.policy(entry.url);
    const seen = await this.probe(ref, entry, policy);
    if (seen.answer === "silent") throw new McpSignInError("unreachable");
    if (isInClear(entry.url, policy)) throw new McpSignInError("https_needed");
    const fetchFn = this.fetch.for(policy);
    const authorization = await discover(entry, seen.resourceMetadataUrl, fetchFn);
    const { metadata } = authorization;
    if (entry.clientSecret !== undefined && entry.issuer === undefined) {
      // Shown to a person, in a terminal too: a spelling with anything unprintable is escaped.
      const { issuer } = metadata;
      throw new McpSignInError(
        "issuer_needed",
        OPAQUE_RE.test(issuer) ? issuer : new URL(issuer).href,
      );
    }

    const before = this.deps.credentials.current(ref);
    const scopes = scopesToAsk({
      ...(entry.scopes !== undefined ? { configured: entry.scopes } : {}),
      ...(seen.scope !== undefined ? { challenged: seen.scope } : {}),
      ...(authorization.scopesSupported !== undefined
        ? { supported: authorization.scopesSupported }
        : {}),
      granted: before?.scope ?? null,
      wanted: before?.wantedScope ?? null,
      ...(metadata.scopes_supported !== undefined
        ? { serverScopes: metadata.scopes_supported }
        : {}),
    });
    const scope = scopes.length > 0 ? scopes.join(" ") : undefined;
    if (before !== undefined && this.deps.credentials.isClientRefused(before)) {
      this.deps.repo.dropRegistration(before.issuer, before.client.client_id);
    }
    this.sweep();
    // One sign-in per server at a time: an answer to an earlier one must not land in this one's place.
    this.dropFlows(owner.projectId, owner.agentId, entry.name);
    const identity = await this.identify(entry, authorization, base, scope, fetchFn);

    const state = randomBytes(32).toString("base64url");
    const { authorizationUrl, codeVerifier } = await startAuthorization(metadata.issuer, {
      metadata,
      clientInformation: identity.client,
      redirectUrl: identity.redirectUri,
      ...(scope !== undefined ? { scope } : {}),
      state,
      resource: authorization.resource,
    }).catch((err: unknown) => {
      throw signInError(err, "not_supported");
    });
    if (!mayOpen(authorizationUrl, policy)) throw new McpSignInError("unsafe_address");

    // Again, for one that was started beside this one.
    this.dropFlows(owner.projectId, owner.agentId, entry.name);
    const flowId = randomBytes(32).toString("base64url");
    const expiresAt = this.now() + FLOW_TTL_MS;
    this.flows.set(flowId, {
      ...owner,
      ...identity,
      flowId,
      server: entry.name,
      serverUrl: entry.url,
      state,
      authorization,
      policy,
      scope: scope ?? null,
      verifier: codeVerifier,
      answer: null,
      expiresAt,
      outcome: { status: "pending" },
    });
    return {
      flowId,
      authorizeUrl: authorizationUrl.href,
      mode,
      authorizationHost: authorizationUrl.host,
      serverHost: new URL(entry.url).host,
      redirectUri: identity.redirectUri,
      scopes,
      expiresAt: new Date(expiresAt).toISOString(),
    };
  }

  /**
   * Who this installation is to the authorization server: the entry's own client; else its public
   * document, where the server reads such documents and this origin serves one to the internet;
   * else a registration, made once and kept.
   *
   * An authorization server that doesn't name itself in its answers (`iss`) can't be told from
   * another by them. Its registration is this MCP server's alone, and its redirect gets a path of
   * its own unless the authorization server refuses to register one.
   */
  private async identify(
    entry: McpEntry,
    authorization: AuthorizationServer,
    base: string,
    scope: string | undefined,
    fetchFn: FetchFn,
  ): Promise<Identity> {
    const shared = `${base}${CALLBACK_PATH}`;
    const { metadata } = authorization;
    const own = configuredClient(entry, metadata.issuer);
    if (own !== undefined) return { client: own, redirectUri: shared, tag: null };
    if (advertisesIss(metadata)) {
      if (
        metadata.client_id_metadata_document_supported === true &&
        acceptsPublicClients(metadata) &&
        (await this.servesPublicly(base))
      ) {
        const { client_id } = this.clientDocument(base);
        const client = { client_id, token_endpoint_auth_method: "none" };
        return { client, redirectUri: shared, tag: null };
      }
      return this.registered(authorization, shared, "", null, scope, fetchFn);
    }
    const tag = entryTag(entry.url);
    const key = { issuer: metadata.issuer, redirectUri: shared, entry: tag };
    const known = this.deps.repo.registration(key, this.clock.now().toISOString()) !== undefined;
    if (!known) {
      try {
        const path = `${shared}/${tag}`;
        return await this.registered(authorization, path, tag, tag, scope, fetchFn);
      } catch (err) {
        if (!(err instanceof McpSignInError) || err.code !== "registration_refused") throw err;
      }
    }
    return this.registered(authorization, shared, tag, null, scope, fetchFn);
  }

  /** The kept registration, or a new one, which is kept once this sign-in has finished. */
  private async registered(
    authorization: AuthorizationServer,
    redirectUri: string,
    entry: string,
    tag: string | null,
    scope: string | undefined,
    fetchFn: FetchFn,
  ): Promise<Identity> {
    const key = { issuer: authorization.metadata.issuer, redirectUri, entry };
    const made =
      this.deps.repo.registration(key, this.clock.now().toISOString()) ??
      (await register(authorization, redirectUri, scope, this.now(), fetchFn));
    return { client: made.client, redirectUri, tag, registration: { key, ...made } };
  }

  /**
   * Whether this origin shows the internet our client document: an https origin whose public address
   * answers with it. An intranet name, or a relay that asks for a login first, does not, and an
   * authorization server could not read it either.
   */
  private async servesPublicly(origin: string): Promise<boolean> {
    if (!origin.startsWith("https://")) return false;
    const known = this.publicOrigins.get(origin);
    if (known !== undefined && this.now() - known.at < FLOW_TTL_MS) return known.served;
    const { client_id } = this.clientDocument(origin);
    const outside: AddressPolicy = {
      ownOrigin: "",
      reach: "public",
      literal: false,
      settled: true,
    };
    const served = await this.fetch
      .for(outside)(client_id)
      .then(async (response) => {
        const read = (await response.json()) as { client_id?: unknown };
        return response.status === 200 && read.client_id === client_id;
      })
      .catch(() => false);
    this.publicOrigins.set(origin, { served, at: this.now() });
    return served;
  }

  clientDocument(origin: string): McpClientDocument {
    return clientDocument(`${origin}${CLIENT_DOCUMENT_PATH}`, `${origin}${CALLBACK_PATH}`);
  }

  deposit(answer: McpAuthorizationAnswer): McpSignInSubject {
    this.sweep();
    const flow = [...this.flows.values()].find((f) => f.state === answer.state);
    // An answer on another sign-in's path came from another authorization server than the one asked.
    if (flow === undefined || flow.tag !== (answer.tag ?? null)) throw flowGone();
    if (flow.verifier === null || flow.answer !== null) {
      throw new HttpError(
        409,
        "mcp_oauth_flow_used",
        "This sign-in has already been answered. Start a new one in PenguinHarness.",
      );
    }
    flow.answer = answer;
    return { projectId: flow.projectId, agentId: flow.agentId, server: flow.server };
  }

  async poll(ref: McpFlowRef): Promise<McpSignInFlow> {
    const flow = this.require(ref);
    if (flow.answer !== null) {
      await this.finish(flow);
      if (this.flows.get(flow.flowId) !== flow) throw flowGone();
    }
    return { server: flow.server, ...flow.outcome };
  }

  async paste(ref: McpFlowRef, url: string): Promise<McpSignInFlow> {
    const flow = this.require(ref);
    const answer = readAnswer(url, flow.redirectUri);
    if (answer === null || answer.state !== flow.state) {
      throw new HttpError(
        400,
        "mcp_oauth_wrong_address",
        "This is not the address the sign-in ended on. Copy the whole address from the browser's address bar.",
      );
    }
    this.deposit({ ...answer, ...(flow.tag !== null ? { tag: flow.tag } : {}) });
    return this.poll(ref);
  }

  signOut(projectId: string, agentId: string, server: string): boolean {
    this.dropFlows(projectId, agentId, server);
    const key = { projectId, agentId, server };
    if (this.deps.repo.get(key) === undefined) {
      this.deps.repo.dropUnusedRegistrations();
      return false;
    }
    this.deps.credentials.forget(key);
    return true;
  }

  signedIn(projectId: string, agentId: string): string[] {
    const rows = this.deps.repo.listByAgent(projectId, agentId);
    return rows
      .filter((row) => !row.ended && !this.deps.credentials.isClientRefused(row))
      .map((row) => row.server);
  }

  /**
   * Before the named servers join the Agent's entries: each starts signed out. One that was
   * deleted in the file by hand left its sign-in here, and that isn't for whoever adds the name again.
   */
  entriesAdding(projectId: string, agentId: string, names: readonly string[]): void {
    for (const name of names) this.signOut(projectId, agentId, name);
  }

  /**
   * After an edit of the named servers: signs out of those that are gone or moved to another
   * address. What the edit didn't touch keeps its sign-in, whatever the entries say by now.
   */
  async entriesEdited(projectId: string, agentId: string, names: readonly string[]): Promise<void> {
    const rows = this.deps.repo
      .listByAgent(projectId, agentId)
      .filter((row) => names.includes(row.server));
    if (rows.length === 0) return;
    const entries = await this.deps.entries(projectId, agentId);
    for (const row of rows) {
      const entry = entries.find((e) => e.name === row.server);
      // With a vault key missing the address isn't known; the credential serves no other one anyway.
      if (entry !== undefined && (entry.missingKeys.length > 0 || entry.url === row.serverUrl)) {
        continue;
      }
      this.signOut(projectId, agentId, row.server);
    }
  }

  private dropFlows(projectId: string, agentId: string, server: string): void {
    for (const [id, flow] of this.flows) {
      if (flow.projectId === projectId && flow.agentId === agentId && flow.server === server) {
        this.drop(id, flow);
      }
    }
  }

  private drop(id: string, flow: Flow): void {
    this.flows.delete(id);
    if (flow.verifier !== null && flow.answer === null) this.dropRegistration(flow);
  }

  private dropRegistration({ registration, client }: Flow): void {
    if (registration !== undefined) {
      this.deps.repo.dropRegistration(registration.key.issuer, client.client_id);
    }
  }

  /** Redeems a flow's answer. Everything that spends the flow happens before the first await. */
  private async finish(flow: Flow): Promise<void> {
    const answer = flow.answer!;
    const verifier = flow.verifier!;
    flow.answer = null;
    flow.verifier = null;
    try {
      await this.redeem(flow, answer, verifier);
      flow.outcome = { status: "done" };
    } catch (err) {
      const { code } = signInError(err, "refused");
      flow.outcome = { status: "error", error: code };
      // It may be the client that is refused, and a new registration costs nothing.
      if (code === "refused") this.dropRegistration(flow);
    }
  }

  private async redeem(
    flow: Flow,
    answer: McpAuthorizationAnswer,
    verifier: string,
  ): Promise<void> {
    const { metadata, resource } = flow.authorization;
    // Before anything else of the answer is read: an error, too, may come from the wrong server.
    validateAuthorizationResponseIssuer({
      iss: answer.iss,
      expectedIssuer: metadata.issuer,
      issParameterSupported: advertisesIss(metadata),
    });
    if (answer.code === undefined) {
      throw new McpSignInError(answer.error === "access_denied" ? "denied" : "refused");
    }
    await this.requireUnchanged(flow);
    const answered = await exchangeAuthorization(metadata.issuer, {
      metadata,
      clientInformation: flow.client,
      authorizationCode: answer.code,
      ...(answer.iss !== undefined ? { iss: answer.iss } : {}),
      codeVerifier: verifier,
      redirectUri: flow.redirectUri,
      resource,
      fetchFn: this.fetch.for(flow.policy),
    });
    const tokens = storedTokens(answered, flow.scope, this.now());
    const issued = { ...flow, reach: flow.policy.reach, metadata };
    try {
      if (answered.token_type.toLowerCase() !== "bearer") throw new McpSignInError("refused");
      // Edited while the code was redeemed: the tokens are for an address the entry no longer has.
      await this.requireUnchanged(flow);
      // Signed out, or started anew, meanwhile: nobody waits for these any more.
      if (this.flows.get(flow.flowId) !== flow) throw new McpSignInError("entry_changed");
      this.keep(flow, tokens);
    } catch (err) {
      this.deps.credentials.giveBack(issued, tokens);
      throw err;
    }
  }

  /** Stores a finished sign-in in place of whatever the entry had, and the registration it proved good. */
  private keep(flow: Flow, tokens: McpCredentialTokens): void {
    const { metadata, resource } = flow.authorization;
    const key = { projectId: flow.projectId, agentId: flow.agentId, server: flow.server };
    const { credentials, repo } = this.deps;
    const before = credentials.stored(key);
    const now = this.clock.now().toISOString();
    if (flow.registration !== undefined) {
      repo.saveRegistration(flow.registration.key, flow.registration, now);
    }
    repo.save(
      {
        ...key,
        ...tokens,
        serverUrl: flow.serverUrl,
        reach: flow.policy.reach,
        issuer: metadata.issuer,
        metadata,
        client: flow.client,
        resource,
        signedInBy: flow.userId,
      },
      now,
    );
    if (before !== undefined) credentials.replaced(before);
  }

  /** The entry still names the server the person signed in to. */
  private async requireUnchanged(flow: Flow): Promise<void> {
    const entries = await this.deps.entries(flow.projectId, flow.agentId).catch(() => []);
    const entry = entries.find((e) => e.name === flow.server);
    if (entry?.url !== flow.serverUrl) throw new McpSignInError("entry_changed");
  }

  /** The caller's own flow. 404 for anything else, so that a flow id tells nothing about what exists. */
  private require(ref: McpFlowRef): Flow {
    this.sweep();
    const flow = this.flows.get(ref.flowId);
    if (
      flow === undefined ||
      flow.userId !== ref.userId ||
      flow.projectId !== ref.projectId ||
      flow.agentId !== ref.agentId
    ) {
      throw flowGone();
    }
    return flow;
  }

  private sweep(): void {
    const now = this.now();
    for (const [id, flow] of this.flows) {
      const redeeming = flow.verifier === null && flow.outcome.status === "pending";
      if (flow.expiresAt <= now && !redeeming) this.drop(id, flow);
    }
  }
}

/** The answer an address carries, or null when it is not one of `redirectUri`. */
function readAnswer(pasted: string, redirectUri: string): McpAuthorizationAnswer | null {
  if (!URL.canParse(pasted)) return null;
  const url = new URL(pasted);
  if (`${url.origin}${url.pathname}` !== redirectUri) return null;
  return answerOf(url.searchParams);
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
