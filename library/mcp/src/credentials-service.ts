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
import { isInClear, type AddressPolicy } from "./address-policy.js";
import { canonicalUrl, configuredClient, sameIssuer, type McpEntry } from "./entry.js";
import { GuardedFetch, REFRESH_TIMEOUT_MS, UnsafeAddressError } from "./guarded-fetch.js";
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
import {
  rememberSpent,
  sharedState,
  type Observation,
  type UnsavedTokens,
} from "./shared-state.js";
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

/** There is no token to use just now; the sign-in itself still stands. */
export class McpCredentialUnavailableError extends Error {
  readonly code = "mcp_credential_unavailable";
  override readonly name = "McpCredentialUnavailableError";
  constructor(reason = "The sign-in could not be renewed just now.") {
    super(`${reason} Try again in a moment.`);
  }
}

export interface McpCredentialsDeps {
  repo: McpCredentialsRepo;
  /** The Agent's saved http / sse entries, vault references filled in. */
  entries(projectId: string, agentId: string): Promise<McpEntry[]>;
  /** What is remembered of the tools a server offered: an account that is gone takes its list along. */
  catalogs: { forget(agent: { projectId: string; agentId: string }, server: string): void };
  /** The data root: tells apart the stores of two servers in one process. */
  root: string;
  fetch?: GuardedFetch;
  clock?: Clock;
  /** For tests: {@link PATIENCE_MS}. */
  patienceMs?: number;
}

type SignInKey = McpCredentialKey & Pick<McpCredentialRow, "signInId">;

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
  private readonly catalogs: McpCredentialsDeps["catalogs"];
  private readonly patienceMs: number;
  private readonly fetch: GuardedFetch;
  private readonly clock: Clock;

  constructor(deps: McpCredentialsDeps) {
    this.repo = deps.repo;
    this.root = deps.root;
    this.entries = deps.entries;
    this.catalogs = deps.catalogs;
    this.patienceMs = deps.patienceMs ?? PATIENCE_MS;
    this.fetch = deps.fetch ?? new GuardedFetch();
    this.clock = deps.clock ?? systemClock;
  }

  /** The key of a server in the state every generation shares. */
  id(key: McpCredentialKey): string {
    return JSON.stringify([this.root, key.projectId, key.agentId, key.server]);
  }

  /** The credential of exactly this server: same address and, when the entry names one, same issuer. */
  private bound(ref: McpServerRef): McpCredentialRow | undefined {
    const row = this.stored(ref);
    if (row === undefined || row.serverUrl !== canonicalUrl(ref.url)) return undefined;
    // No sign-in is made for such an address; should there be one, its token stays here.
    if (isInClear(row.serverUrl, row)) return undefined;
    return ref.issuer !== undefined && !sameIssuer(ref.issuer, row.issuer) ? undefined : row;
  }

  /** The key of one sign-in in the shared state: what an earlier one left there says nothing about it. */
  private mark(row: SignInKey): string {
    return JSON.stringify([this.id(row), row.signInId]);
  }

  /** Whether `now` is the very credential that `row` was read as. */
  private isStill(row: McpCredentialRow, now: McpCredentialRow | undefined): boolean {
    return (
      now !== undefined &&
      now.signInId === row.signInId &&
      now.version === row.version &&
      now.serverUrl === row.serverUrl &&
      now.issuer === row.issuer
    );
  }

  /** The credential as the database holds it, or as it will once it takes the last renewal's tokens. */
  stored(key: McpCredentialKey): McpCredentialRow | undefined {
    const row = this.repo.get(key);
    const waiting = row && sharedState().unsaved.get(this.mark(row));
    if (waiting === undefined) return row;
    if (this.isStill(waiting.over, row) && !this.store(waiting)) {
      return { ...row!, ...waiting.tokens, client: waiting.client };
    }
    this.settle(waiting);
    return this.repo.get(key);
  }

  /** Writes tokens over the credential they renew, if it is still there; false when the database takes no writes. */
  private store({ over, tokens, client }: UnsavedTokens): boolean {
    try {
      this.repo.replaceTokens(over, tokens, client, this.clock.now().toISOString());
      return true;
    } catch {
      return false;
    }
  }

  /** Ends the wait of unsaved tokens. They are given back if the credential they renew is gone. */
  private settle({ over, tokens, client }: UnsavedTokens): void {
    sharedState().unsaved.delete(this.mark(over));
    const row = this.repo.get(over);
    if (row?.signInId === over.signInId && row.accessToken === tokens.accessToken) return;
    rememberSpent(this.id(over), [tokens.accessToken, tokens.refreshToken]);
    this.giveBack({ ...over, client }, tokens);
  }

  /** Whether `marks` holds a moment for this sign-in that is no longer ago than `ms`. */
  private recently(marks: ReadonlyMap<string, number>, row: SignInKey, ms: number): boolean {
    const age = this.now() - (marks.get(this.mark(row)) ?? Number.NEGATIVE_INFINITY);
    // A clock that was set back has a mark lie ahead, which says nothing.
    return age >= 0 && age < ms;
  }

  private clearMarks(row: SignInKey): void {
    const { renewedAt, failedAt, clientRefusedAt } = sharedState();
    for (const marks of [renewedAt, failedAt, clientRefusedAt]) marks.delete(this.mark(row));
  }

  /** Whether the authorization server refused the client this credential was given to. */
  isClientRefused(row: SignInKey): boolean {
    return sharedState().clientRefusedAt.has(this.mark(row));
  }

  private now(): number {
    return this.clock.now().getTime();
  }

  private expiresIn(row: McpCredentialRow): number {
    return row.accessExpiresAt === null
      ? Number.POSITIVE_INFINITY
      : Date.parse(row.accessExpiresAt) - this.now();
  }

  identity(ref: McpServerRef): string {
    const last = sharedState().lastSignIn.get(this.id(ref));
    return this.bound(ref)?.signInId ?? (last !== undefined ? `nobody since ${last}` : "nobody");
  }

  async token(ref: McpServerRef): Promise<string | undefined> {
    const token = await this.fresh(ref);
    // Last, because a renewal takes its time and a name can be answered differently after it.
    if (token !== undefined && !(await this.fetch.isSafeToSend(ref.url))) {
      throw new McpCredentialUnavailableError(
        "The access token is not sent: the server's address is plain http, and its name doesn't lead to this machine or the private network just now.",
      );
    }
    return token;
  }

  private async fresh(ref: McpServerRef): Promise<string | undefined> {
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
    const now = this.bound(ref);
    if (now === undefined || this.isClientRefused(now)) return undefined;
    return now.accessToken ?? undefined;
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
      return this.expiresIn(row) > 0 || !this.isClientRefused(row);
    }
    const atOnce = this.recently(sharedState().renewedAt, row, REFUSED_AT_ONCE_MS);
    if (row.refreshToken === null || atOnce) {
      this.end(row);
      return false;
    }
    await this.renew(row);
    const now = this.bound(ref);
    return now !== undefined && now.accessToken !== null && !this.isClientRefused(now);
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
    if (row.ended || this.isClientRefused(row)) return "sign_in_again";
    if (this.expiresIn(row) > 0) return "connected";
    if (row.refreshToken === null) return "sign_in_again";
    return sharedState().failedAt.has(this.mark(row)) ? "unreachable" : "connected";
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
    this.catalogs.forget(key, key.server);
    const row = this.stored(key);
    if (row === undefined) return;
    this.repo.delete(row);
    this.replaced(row);
    // The next sign-in registers anew: the way out when a server has forgotten this client.
    this.repo.dropUnusedRegistrations();
    this.giveBack(row, row);
  }

  /** A sign-in that is over or makes room for another: its secrets stay known, its marks go. */
  replaced(row: McpCredentialRow): void {
    rememberSpent(this.id(row), [row.accessToken, row.refreshToken, row.client.client_secret]);
    sharedState().lastSignIn.set(this.id(row), row.signInId);
    sharedState().unsaved.delete(this.mark(row));
    this.clearMarks(row);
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
    this.clearMarks(row);
  }

  /** Renews a credential, or waits for whoever is renewing it. Rejects when that failed for now. */
  private renew(seen: McpCredentialRow): Promise<void> {
    const { refreshing } = sharedState();
    const mark = this.mark(seen);
    const running = refreshing.get(mark);
    if (running !== undefined) return running;
    const job = this.renewNow(seen).finally(() => refreshing.delete(mark));
    refreshing.set(mark, job);
    return job;
  }

  private async renewNow(seen: McpCredentialRow): Promise<void> {
    const { unsaved, clientRefusedAt, failedAt, renewedAt } = sharedState();
    if (this.recently(clientRefusedAt, seen, CLIENT_REFUSED_PAUSE_MS)) return;
    // Someone may have renewed it, signed in again or signed out since the caller read it.
    const row = this.stored(seen);
    if (row === undefined || row.refreshToken === null) return;
    if (!this.isStill(seen, row) || row.refreshToken !== seen.refreshToken) return;
    const id = this.id(row);
    const mark = this.mark(row);
    // An answer that comes late says nothing about the sign-in that took this one's place.
    const note = (marks: Map<string, number>) => {
      if (this.isStill(row, this.repo.get(row))) marks.set(mark, this.now());
    };
    let answer: Renewal;
    try {
      // The old refresh token may be spent by the answer, so nothing is asked that can't be kept.
      if (unsaved.has(mark)) throw new McpCredentialUnavailableError();
      if (!this.repo.touch(row, this.clock.now().toISOString())) return;
      answer = await this.refresh(row);
    } catch {
      note(failedAt);
      throw new McpCredentialUnavailableError();
    }
    if (answer === "grant_gone") {
      this.end(row);
      return;
    }
    if (answer === "client_refused") {
      note(clientRefusedAt);
      return;
    }
    const { tokens, client } = answer;
    let kept: boolean;
    try {
      kept = this.repo.replaceTokens(row, tokens, client, this.clock.now().toISOString());
    } catch {
      kept = this.isStill(row, this.repo.get(row));
      if (kept) {
        const waiting = { over: row, tokens, client };
        unsaved.set(mark, waiting);
        this.saveLater(waiting);
      }
    }
    if (kept) {
      rememberSpent(id, [row.accessToken, row.refreshToken, row.client.client_secret]);
      this.clearMarks(row);
      renewedAt.set(mark, this.now());
      return;
    }
    // Signed out, or signed in again, while the answer was on its way: these tokens are nobody's.
    rememberSpent(id, [tokens.accessToken, tokens.refreshToken]);
    if (tokens.refreshToken !== row.refreshToken) this.giveBack({ ...row, client }, tokens);
  }

  /**
   * {@link refreshFrom} where the server was when it was signed in to. An address outside of that
   * is asked for nothing; the server itself may answer from elsewhere now (another network, a
   * proxy that is off), so it is contacted once more, and what it shows holds for this renewal
   * alone: stored, one private answer of a public server would open the private network for good.
   */
  private async refresh(row: McpCredentialRow): Promise<Renewal> {
    try {
      return await this.refreshFrom(this.fetch.policy(row.serverUrl, row.reach), row);
    } catch (err) {
      if (!(err instanceof UnsafeAddressError)) throw err;
      const policy = this.fetch.policy(row.serverUrl);
      await this.fetch.for(policy, { probe: true })(row.serverUrl);
      if (policy.reach === row.reach) throw err;
      return this.refreshFrom(policy, row);
    }
  }

  /**
   * Asks for new tokens as the client the sign-in was made with and, where that one is refused, as
   * the client the entry names now: its secret may have been replaced. Throws what may pass.
   */
  private async refreshFrom(policy: AddressPolicy, row: McpCredentialRow): Promise<Renewal> {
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
  private saveLater(waiting: UnsavedTokens): void {
    setTimeout(() => {
      if (sharedState().unsaved.get(this.mark(waiting.over)) !== waiting) return;
      try {
        // Also for a credential that is gone, which nobody reads any more.
        if (this.isStill(waiting.over, this.repo.get(waiting.over)) && !this.store(waiting)) {
          this.saveLater(waiting);
        } else this.settle(waiting);
      } catch {
        // The database is closed.
      }
    }, SAVE_AGAIN_MS).unref();
  }
}
