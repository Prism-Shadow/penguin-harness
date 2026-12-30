/**
 * The OAuth steps of a sign-in. Discovery, registration, PKCE, the check of `iss`, the exchange and
 * the refresh are the SDK's functions. What stands here is what they leave to their caller: PKCE
 * must be advertised, the metadata must be about this server, and tokens are given back at a
 * sign-out (RFC 7009).
 *
 * Never the SDK's `auth()`, which runs all of it: it starts a new authorization where a refresh
 * failed for a moment, sends a refused code a second time, and logs the server's error text.
 */
import {
  checkResourceAllowed,
  discoverAuthorizationServerMetadata,
  discoverOAuthProtectedResourceMetadata,
  registerClient,
  selectClientAuthMethod,
} from "@modelcontextprotocol/client";
import type {
  AuthorizationServerMetadata,
  OAuthClientInformationMixed,
  OAuthTokens,
} from "@modelcontextprotocol/client";
import { APP_URL } from "@prismshadow/penguin-core";
import type { McpEntry } from "./entry.js";
import type { McpCredentialRow, McpCredentialTokens } from "./repos/mcp-credentials.js";
import { SignInFetchError, type FetchFn } from "./sign-in-fetch.js";
import type { McpSignInErrorCode } from "./types.js";

/** A sign-in that cannot go on, by the reason the person is told. Holds no text a remote server wrote. */
export class McpSignInError extends Error {
  constructor(
    readonly code: McpSignInErrorCode,
    /** What the person needs to put it right: the issuer that was found, the address to register. */
    readonly value?: string,
  ) {
    super(code);
  }
}

/** Whatever a step threw, as the reason shown for it; `otherwise` names the step's own refusal. */
export function signInError(err: unknown, otherwise: McpSignInErrorCode): McpSignInError {
  if (err instanceof McpSignInError) return err;
  return new McpSignInError(err instanceof SignInFetchError ? err.code : otherwise);
}

export interface AuthorizationServer {
  metadata: AuthorizationServerMetadata;
  /** The RFC 8707 indicator, spelled as the server's own metadata spells it. */
  resource: string;
  /** The scopes the MCP server lists. */
  scopes: string[];
}

/** The authorization server of an MCP server: the one the entry names, else the one the server names. */
export async function discover(
  entry: Pick<McpEntry, "url" | "resourceUrl" | "issuer">,
  resourceMetadataUrl: URL | undefined,
  fetchFn: FetchFn,
): Promise<AuthorizationServer> {
  const described = await discoverOAuthProtectedResourceMetadata(
    entry.url,
    { ...(resourceMetadataUrl !== undefined ? { resourceMetadataUrl } : {}) },
    fetchFn,
  ).catch((err: unknown) => {
    // As in the SDK's own discovery: a network failure ends it, a missing document doesn't.
    if (err instanceof TypeError) throw err;
    return undefined;
  });
  const issuer =
    entry.issuer ?? described?.authorization_servers?.[0] ?? new URL("/", entry.url).href;
  const metadata = await discoverAuthorizationServerMetadata(issuer, { fetchFn });
  const isAboutThisServer =
    described === undefined ||
    checkResourceAllowed({
      requestedResource: entry.url,
      configuredResource: described.resource,
    });
  if (
    !isAboutThisServer ||
    metadata?.code_challenge_methods_supported?.includes("S256") !== true ||
    !metadata.response_types_supported.includes("code")
  ) {
    throw new McpSignInError("not_supported");
  }
  return {
    metadata,
    resource: described?.resource ?? entry.resourceUrl,
    scopes: described?.scopes_supported ?? [],
  };
}

/** Registers this installation, with a secret only where the server takes no client without one. */
export async function register(
  metadata: AuthorizationServerMetadata,
  redirectUri: string,
  scope: string | undefined,
  fetchFn: FetchFn,
): Promise<OAuthClientInformationMixed> {
  const methods = metadata.token_endpoint_auth_methods_supported ?? ["none"];
  const method = ["none", "client_secret_basic", "client_secret_post"].find((m) =>
    methods.includes(m),
  );
  try {
    return await registerClient(metadata.issuer, {
      metadata,
      clientMetadata: {
        client_name: "PenguinHarness",
        client_uri: APP_URL,
        redirect_uris: [redirectUri],
        application_type: redirectUri.startsWith("https:") ? "web" : "native",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        ...(method !== undefined ? { token_endpoint_auth_method: method } : {}),
      },
      ...(scope !== undefined ? { scope } : {}),
      fetchFn,
    });
  } catch (err) {
    if (err instanceof SignInFetchError) throw err;
    throw new McpSignInError("client_id_needed", redirectUri);
  }
}

/** The longest lifetime believed. A date further away would be none at all. */
const MAX_LIFETIME_S = 10 * 365 * 24 * 60 * 60;

/** A token response in the form it is stored in. */
export function storedTokens(
  tokens: OAuthTokens,
  asked: string | null,
  now: Date,
): McpCredentialTokens {
  const { expires_in: seconds } = tokens;
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? null,
    accessExpiresAt:
      seconds !== undefined
        ? new Date(now.getTime() + Math.min(seconds, MAX_LIFETIME_S) * 1000).toISOString()
        : null,
    // An authorization server may leave the scope out when it granted what was asked.
    scope: tokens.scope ?? asked,
  };
}

/** Asks the authorization server to forget a token. The SDK has no function for it. */
export async function revoke(
  { metadata, client }: Pick<McpCredentialRow, "metadata" | "client">,
  { accessToken, refreshToken }: McpCredentialTokens,
  fetchFn: FetchFn,
): Promise<void> {
  const token = refreshToken ?? accessToken;
  const endpoint = (metadata as { revocation_endpoint?: unknown }).revocation_endpoint;
  if (token === null || typeof endpoint !== "string") return;
  const body = new URLSearchParams({
    token,
    token_type_hint: refreshToken !== null ? "refresh_token" : "access_token",
  });
  const headers = new Headers({ "content-type": "application/x-www-form-urlencoded" });
  const { client_id: id, client_secret: secret = "" } = client;
  const supported = metadata.token_endpoint_auth_methods_supported ?? [];
  const method = selectClientAuthMethod(client, supported);
  if (method === "client_secret_basic") {
    headers.set("authorization", `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`);
  } else {
    body.set("client_id", id);
    if (method === "client_secret_post") body.set("client_secret", secret);
  }
  await fetchFn(endpoint, { method: "POST", headers, body: body.toString() });
}

/** A scope list travels as one space separated string. */
export function splitScopes(scope: string | null | undefined): string[] {
  return [...new Set((scope ?? "").split(/\s+/).filter((s) => s !== ""))];
}

/** The scopes of `wanted` that `granted` lacks. */
export function missingScopes(
  wanted: string | null | undefined,
  granted: string | null | undefined,
): string[] {
  const have = splitScopes(granted);
  return splitScopes(wanted).filter((s) => !have.includes(s));
}
