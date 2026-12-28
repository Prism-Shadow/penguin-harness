/**
 * The credentials a running Session's MCP requests use. The host keeps them; what crosses into a
 * Session is one access token at a time.
 *
 * A token is renewed half a minute before it expires, or when the server refuses it. A refresh
 * token is often good for one use, so a renewal runs once per credential however many Sessions
 * ask: they wait for the same one, in this process (shared-state.ts), and its result is written
 * only over the credential it started from. A renewal that was sent is never cancelled. It is sent
 * only while the database takes writes, and its tokens are stored before anyone uses them; should
 * the database fail in between, they are kept in the shared state until it works again.
 *
 * Only an answer that the grant is gone ends the sign-in and drops its tokens. Where the client is
 * refused, the person is asked to sign in again but the tokens stay: the client may be put right.
 * Anything else may pass, and the next request tries again.
 */
import { computeScopeUnion, refreshAuthorization } from "@modelcontextprotocol/client";
import type { OAuthTokens } from "@modelcontextprotocol/client";
import { systemClock, type Clock } from "@prismshadow/penguin-library-sys";
import { canonicalUrl, configuredClient, sameIssuer, type McpEntry } from "./entry.js";
import { GuardedFetch, REFRESH_TIMEOUT_MS } from "./guarded-fetch.js";
import { McpCredentials } from "./mcp.js";
import type { McpChallenge, McpServerRef } from "./mcp.js";
import { endOfLifetime, revoke, type OAuthClient } from "./protocol.js";
import type {
  McpCredentialKey,
  McpCredentialRow,
  McpCredentialsRepo,
  McpCredentialTokens,
} from "./repos/mcp-credentials.js";
import { missingScopes } from "./scopes.js";
import { rememberSpent, sharedState, type Observation } from "./shared-state.js";
import { isGrantGone, isUnknownClient } from "./sign-in-error.js";
import type { McpSignInState } from "./types.js";

const RENEW_BEFORE_MS = 30_000;
/** How long a request that still holds a valid token waits for the new one. */
const PATIENCE_MS = 2_000;
/** After a refused client, a renewal is tried again at the earliest after this time. */
const CLIENT_REFUSED_PAUSE_MS = 60_000;
const SAVE_AGAIN_MS = 5_000;
/** A renewed token refused within this time was refused on its own account, not because it is old. */
const REFUSED_AT_ONCE_MS = 60_000;

/** An expired token could not be renewed just now; the sign-in itself still stands. */
export class McpCredentialUnavailableError extends Error {
  readonly code = "mcp_credential_unavailable";
  override readonly name = "McpCredentialUnavailableError";
  constructor() {
    super("The sign-in could not be renewed just now. Try again in a moment.");
  }
}

export interface McpCredentialsDeps {
  repo: McpCredentialsRepo;
  /** The Agent's saved http / sse entries, vault references filled in. */
  entries(projectId: string, agentId: string): Promise<McpEntry[]>;
  /** The data root: tells apart the stores of two servers in one process. */
  root: string;
  fetch?: GuardedFetch;
  clock?: Clock;
  /** For tests: {@link PATIENCE_MS}. */
  patienceMs?: number;
}

type Renewal =
  { tokens: McpCredentialTokens; client: OAuthClient } | "grant_gone" | "client_refused";

/** Waits for `work`, whatever becomes of it, but no longer than `ms`. */
async function atMost(work: Promise<void>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const enough = new Promise<void>((done) => (timer = setTimeout(done, ms)));
  await Promise.race([work.catch(() => undefined), enough]);
  clearTimeout(timer);
}

/** A token response in the form it is stored in. */
export function storedTokens(
  tokens: OAuthTokens,
  asked: string | null,
  now: number,
): McpCredentialTokens {
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? null,
    accessExpiresAt: tokens.expires_in !== undefined ? endOfLifetime(now, tokens.expires_in) : null,
    // An authorization server may leave the scope out when it granted what was asked.
    scope: tokens.scope ?? asked,
  };
}

export class McpCredentialsService implements McpCredentials {
  private readonly repo: McpCredentialsRepo;
  private readonly root: string;
  private readonly entries: McpCredentialsDeps["entries"];
  private readonly patienceMs: number;
  private readonly fetch: GuardedFetch;
  private readonly clock: Clock;

  constructor(deps: McpCredentialsDeps) {
    this.repo = deps.repo;
    this.root = deps.root;
    this.entries = deps.entries;
    this.patienceMs = deps.patienceMs ?? PATIENCE_MS;
    this.fetch = deps.fetch ?? new GuardedFetch();
    this.clock = deps.clock ?? systemClock;
  }

  /** The key of a credential in the state every generation shares. */
  id(key: McpCredentialKey): string {
    return JSON.stringify([this.root, key.projectId, key.agentId, key.server]);
  }

  /** The credential of exactly this server: same address and, when the entry names one, same issuer. */
  private bound(ref: McpServerRef): McpCredentialRow | undefined {
    const row = this.stored(ref);
    if (row === undefined || row.serverUrl !== canonicalUrl(ref.url)) return undefined;
    return ref.issuer !== undefined && !sameIssuer(ref.issuer, row.issuer) ? undefined : row;
  }

  /** The credential as the database holds it, or as it will once it takes the last renewal's tokens. */
  stored(key: McpCredentialKey): McpCredentialRow | undefined {
    const id = this.id(key);
    const { unsaved } = sharedState();
    const row = this.repo.get(key);
    const waiting = unsaved.get(id);
    if (waiting === undefined) return row;
    const { over, tokens, client } = waiting;
    if (row !== undefined && row.version === over.version) {
      try {
        this.repo.replaceTokens(over, tokens, client, this.clock.now().toISOString());
      } catch {
        return { ...row, ...tokens, client };
      }
      unsaved.delete(id);
      return this.repo.get(key);
    }
    // Signed out or in again meanwhile.
    unsaved.delete(id);
    rememberSpent(id, [tokens.accessToken, tokens.refreshToken]);
    this.giveBack({ ...over, client }, tokens);
    return row;
  }

  /** Whether `marks` holds a moment for this credential that is no longer ago than `ms`. */
  private recently(marks: ReadonlyMap<string, number>, id: string, ms: number): boolean {
    const age = this.now() - (marks.get(id) ?? Number.NEGATIVE_INFINITY);
    // A clock that was set back has a mark lie ahead, which says nothing.
    return age >= 0 && age < ms;
  }

  private clearMarks(id: string): void {
    const { renewedAt, failedAt, clientRefusedAt } = sharedState();
    for (const marks of [renewedAt, failedAt, clientRefusedAt]) marks.delete(id);
  }

  /** Whether the authorization server refused the client this credential was given to. */
  isClientRefused(key: McpCredentialKey): boolean {
    return sharedState().clientRefusedAt.has(this.id(key));
  }

  private now(): number {
    return this.clock.now().getTime();
  }

  private expiresIn(row: McpCredentialRow): number {
    return row.accessExpiresAt === null
      ? Number.POSITIVE_INFINITY
      : Date.parse(row.accessExpiresAt) - this.now();
  }

  identity(ref: McpServerRef): string | undefined {
    return this.bound(ref)?.signedInAt;
  }

  async token(ref: McpServerRef): Promise<string | undefined> {
    const row = this.bound(ref);
    if (row === undefined || row.accessToken === null) return undefined;
    if (this.expiresIn(row) > RENEW_BEFORE_MS) return row.accessToken;
    if (row.refreshToken === null) {
      if (this.expiresIn(row) > 0) return row.accessToken;
      this.end(row);
      return undefined;
    }
    const renewal = this.renew(row);
    if (this.expiresIn(row) > 0) {
      // The token at hand serves this request, whether the renewal fails or takes its time.
      await atMost(renewal, this.patienceMs);
      return this.bound(ref)?.accessToken ?? undefined;
    }
    await renewal;
    if (this.isClientRefused(ref)) return undefined;
    return this.bound(ref)?.accessToken ?? undefined;
  }

  async refused(ref: McpServerRef, challenge: McpChallenge): Promise<boolean> {
    const row = this.bound(ref);
    if (row === undefined || row.accessToken === null) {
      this.observe(ref, {
        answer: "asks",
        at: this.now(),
        ...(challenge.scope !== undefined ? { scope: challenge.scope } : {}),
        ...(challenge.resourceMetadataUrl !== undefined
          ? { resourceMetadataUrl: challenge.resourceMetadataUrl }
          : {}),
      });
      return false;
    }
    // Another request had this answer first and the token was replaced meanwhile; or none was sent,
    // because the one here has expired and its client is refused.
    if (challenge.token !== row.accessToken) {
      return this.expiresIn(row) > 0 || !this.isClientRefused(ref);
    }
    const atOnce = this.recently(sharedState().renewedAt, this.id(ref), REFUSED_AT_ONCE_MS);
    if (row.refreshToken === null || atOnce) {
      this.end(row);
      return false;
    }
    await this.renew(row);
    return this.bound(ref)?.accessToken != null && !this.isClientRefused(ref);
  }

  scopeRefused(ref: McpServerRef, challenge: McpChallenge): void {
    const row = this.bound(ref);
    if (row === undefined || missingScopes(challenge.scope, row.scope).length === 0) return;
    const wanted = computeScopeUnion(row.wantedScope ?? undefined, challenge.scope);
    if (wanted === undefined || wanted === row.wantedScope) return;
    try {
      this.repo.want(ref, wanted);
    } catch {
      // Only a hint for the next sign-in; the call at hand must not fail over it.
    }
  }

  secrets(ref: McpServerRef): string[] {
    const row = this.stored(ref);
    const current = [row?.accessToken, row?.refreshToken, row?.client.client_secret];
    const spent = sharedState().spent.get(this.id(ref)) ?? [];
    return [...new Set([...current, ...spent])].filter((s): s is string => Boolean(s));
  }

  state(ref: McpServerRef): McpSignInState {
    const row = this.bound(ref);
    if (row === undefined) {
      const seen = this.observed(ref);
      if (seen === undefined) return "unchecked";
      return seen.answer === "asks"
        ? "sign_in"
        : seen.answer === "open"
          ? "not_needed"
          : "unreachable";
    }
    if (row.ended || this.isClientRefused(ref)) return "sign_in_again";
    if (this.expiresIn(row) > 0) return "connected";
    if (row.refreshToken === null) return "sign_in_again";
    return sharedState().failedAt.has(this.id(ref)) ? "unreachable" : "connected";
  }

  /** The stored credential behind {@link state}, for what the person is shown of it. */
  current(ref: McpServerRef): McpCredentialRow | undefined {
    return this.bound(ref);
  }

  /** What the server was last seen to answer without a credential, at this very address. */
  observed(ref: McpServerRef): Observation | undefined {
    return sharedState().observed.get(this.observationId(ref));
  }

  observe(ref: McpServerRef, seen: Observation): void {
    sharedState().observed.set(this.observationId(ref), seen);
  }

  private observationId(ref: McpServerRef): string {
    return JSON.stringify([this.id(ref), canonicalUrl(ref.url)]);
  }

  deleteByAgent(projectId: string, agentId: string): void {
    for (const row of this.repo.listByAgent(projectId, agentId)) this.forget(row);
  }

  /** Signs out: gone from here at once, and the authorization server is told after that. */
  forget(key: McpCredentialKey): void {
    const row = this.stored(key);
    if (row === undefined) return;
    const id = this.id(row);
    rememberSpent(id, [row.accessToken, row.refreshToken, row.client.client_secret]);
    this.repo.delete(row);
    sharedState().unsaved.delete(id);
    this.clearMarks(id);
    // The next sign-in registers anew: the way out when a server has forgotten this client.
    this.repo.dropUnusedRegistrations();
    this.giveBack(row, row);
  }

  /** What a finished sign-in replaces leaves the record of renewals clean. */
  renewedBySignIn(key: McpCredentialKey): void {
    sharedState().unsaved.delete(this.id(key));
    this.clearMarks(this.id(key));
  }

  /** Tells the authorization server that tokens are no longer wanted. Not waited for. */
  giveBack(
    row: Pick<McpCredentialRow, "serverUrl" | "reach" | "metadata" | "client">,
    tokens: Pick<McpCredentialTokens, "refreshToken"> & { accessToken: string | null },
  ): void {
    const token =
      tokens.refreshToken !== null
        ? ({ value: tokens.refreshToken, hint: "refresh_token" } as const)
        : tokens.accessToken !== null
          ? ({ value: tokens.accessToken, hint: "access_token" } as const)
          : null;
    if (token === null) return;
    const fetchFn = this.fetch.for(this.fetch.policy(row.serverUrl, row.reach));
    void revoke(row.metadata, row.client, token, fetchFn).catch(() => {
      // Best effort: the tokens are gone from here whatever the authorization server says.
    });
  }

  private end(row: McpCredentialRow): void {
    try {
      if (!this.repo.end(row, this.clock.now().toISOString())) return;
    } catch {
      return; // The database takes no writes; the next request finds out again.
    }
    rememberSpent(this.id(row), [row.accessToken, row.refreshToken]);
    this.clearMarks(this.id(row));
  }

  /** Renews a credential, or waits for whoever is renewing it. Rejects when that failed for now. */
  private renew(seen: McpCredentialRow): Promise<void> {
    const { refreshing } = sharedState();
    const id = this.id(seen);
    const running = refreshing.get(id);
    if (running !== undefined) return running;
    const job = this.renewNow(id, seen).finally(() => refreshing.delete(id));
    refreshing.set(id, job);
    return job;
  }

  private async renewNow(id: string, seen: McpCredentialRow): Promise<void> {
    if (this.recently(sharedState().clientRefusedAt, id, CLIENT_REFUSED_PAUSE_MS)) return;
    // Someone may have renewed it, signed in again or signed out since the caller read it.
    const row = this.stored(seen);
    if (row === undefined || row.refreshToken === null) return;
    if (row.version !== seen.version || row.refreshToken !== seen.refreshToken) return;
    let answer: Renewal;
    try {
      // The old refresh token may be spent by the answer, so nothing is asked that can't be kept.
      if (sharedState().unsaved.has(id)) throw new McpCredentialUnavailableError();
      if (!this.repo.touch(row, this.clock.now().toISOString())) return;
      answer = await this.refresh(row);
    } catch {
      sharedState().failedAt.set(id, this.now());
      throw new McpCredentialUnavailableError();
    }
    if (answer === "grant_gone") {
      this.end(row);
      return;
    }
    if (answer === "client_refused") {
      sharedState().clientRefusedAt.set(id, this.now());
      return;
    }
    const { tokens, client } = answer;
    let kept: boolean;
    try {
      kept = this.repo.replaceTokens(row, tokens, client, this.clock.now().toISOString());
    } catch {
      sharedState().unsaved.set(id, { over: row, tokens, client });
      this.saveLater(id, row);
      kept = true;
    }
    if (kept) {
      rememberSpent(id, [row.accessToken, row.refreshToken, row.client.client_secret]);
      this.clearMarks(id);
      sharedState().renewedAt.set(id, this.now());
      return;
    }
    // Signed out, or signed in again, while the answer was on its way: these tokens are nobody's.
    rememberSpent(id, [tokens.accessToken, tokens.refreshToken]);
    if (tokens.refreshToken !== row.refreshToken) this.giveBack({ ...row, client }, tokens);
  }

  /**
   * Asks for new tokens as the client the sign-in was made with and, where that one is refused, as
   * the client the entry names now: its secret may have been replaced. Throws what may pass.
   */
  private async refresh(row: McpCredentialRow): Promise<Renewal> {
    const policy = this.fetch.policy(row.serverUrl, row.reach);
    const ask = async (client: OAuthClient) => {
      const answer = await refreshAuthorization(row.issuer, {
        metadata: row.metadata,
        clientInformation: client,
        refreshToken: row.refreshToken!,
        resource: row.resource,
        fetchFn: this.fetch.for(policy, { timeoutMs: REFRESH_TIMEOUT_MS }),
      });
      return { client, tokens: storedTokens(answer, row.scope, this.now()) };
    };
    try {
      return await ask(row.client);
    } catch (err) {
      if (isGrantGone(err)) return "grant_gone";
      if (!isUnknownClient(err)) throw err;
    }
    const client = await this.clientNow(row);
    const { client_id, client_secret } = row.client;
    const isSame = client?.client_id === client_id;
    if (client === undefined || (isSame && client.client_secret === client_secret)) {
      return "client_refused";
    }
    try {
      return await ask(client);
    } catch (err) {
      // A grant given to one client is none for another, which says nothing about the grant.
      if (isGrantGone(err)) return isSame ? "grant_gone" : "client_refused";
      if (isUnknownClient(err)) return "client_refused";
      throw err;
    }
  }

  private async clientNow(row: McpCredentialRow): Promise<OAuthClient | undefined> {
    const entries = await this.entries(row.projectId, row.agentId).catch(() => []);
    const entry = entries.find((e) => e.name === row.server && e.url === row.serverUrl);
    return entry === undefined ? undefined : configuredClient(entry, row.issuer);
  }

  /** Tries until the database takes the unsaved tokens; every reader of the credential tries as well. */
  private saveLater(id: string, key: McpCredentialKey): void {
    setTimeout(() => {
      try {
        this.stored(key);
      } catch {
        return; // The database is closed.
      }
      if (sharedState().unsaved.has(id)) this.saveLater(id, key);
    }, SAVE_AGAIN_MS).unref();
  }
}
