/**
 * The OAuth steps of a sign-in, on the SDK's own functions, with the checks the MCP specification
 * asks of a client and the SDK leaves to its caller: PKCE must be advertised, the metadata must be
 * about this server, and the page a person is sent to must be https.
 *
 * Never the SDK's `auth()`: it starts a new authorization, or registers a client, where a refresh
 * merely failed.
 */
import {
  checkResourceAllowed,
  discoverAuthorizationServerMetadata,
  discoverOAuthProtectedResourceMetadata,
  discoverOAuthServerInfo,
  registerClient,
  resolveClientMetadata,
  selectClientAuthMethod,
} from "@modelcontextprotocol/client";
import type {
  AuthorizationServerMetadata,
  OAuthClientInformationMixed,
  OAuthClientProvider,
  OAuthProtectedResourceMetadata,
} from "@modelcontextprotocol/client";
import { APP_URL } from "@prismshadow/penguin-core";
import { zoneOfHost, type AddressPolicy } from "./address-policy.js";
import type { McpEntry } from "./entry.js";
import type { FetchFn } from "./guarded-fetch.js";
import type { McpClientDocument } from "./mcp.js";
import { McpSignInError, signInError } from "./sign-in-error.js";

export type { AuthorizationServerMetadata };

/** The longest lifetime believed. A date further away would be none at all. */
const MAX_LIFETIME_S = 10 * 365 * 24 * 60 * 60;

/** The end of a lifetime an authorization server named, as it is stored. */
export function endOfLifetime(now: number, seconds: number): string {
  return new Date(now + Math.min(Math.max(seconds, 0), MAX_LIFETIME_S) * 1000).toISOString();
}

/** This installation as one authorization server knows it. */
export interface OAuthClient {
  client_id: string;
  client_secret?: string;
  token_endpoint_auth_method?: string;
}

export const CLIENT_NAME = "PenguinHarness";

/** The authorization server of one MCP server, checked. */
export interface AuthorizationServer {
  metadata: AuthorizationServerMetadata;
  /** The RFC 8707 indicator, spelled as the server's own metadata spells it. */
  resource: string;
  scopesSupported?: string[];
}

/** A server that lists no methods accepts, by RFC 8414, secrets; public clients work with most of them all the same. */
export function acceptsPublicClients(metadata: AuthorizationServerMetadata): boolean {
  const methods = metadata.token_endpoint_auth_methods_supported;
  return methods === undefined || methods.includes("none");
}

export function advertisesIss(metadata: AuthorizationServerMetadata): boolean {
  return metadata.authorization_response_iss_parameter_supported === true;
}

export async function discover(
  entry: Pick<McpEntry, "url" | "resourceUrl" | "issuer">,
  resourceMetadataUrl: string | undefined,
  fetchFn: FetchFn,
): Promise<AuthorizationServer> {
  let metadata: AuthorizationServerMetadata | undefined;
  let described: OAuthProtectedResourceMetadata | undefined;
  try {
    if (entry.issuer !== undefined) {
      described = await discoverOAuthProtectedResourceMetadata(
        entry.url,
        resourceMetadataUrl !== undefined ? { resourceMetadataUrl } : undefined,
        fetchFn,
      ).catch((err: unknown) => {
        // As in the SDK's own discovery: a network failure ends it, a missing document doesn't.
        if (err instanceof TypeError) throw err;
        return undefined;
      });
      metadata = await discoverAuthorizationServerMetadata(entry.issuer, { fetchFn });
    } else {
      const found = await discoverOAuthServerInfo(entry.url, {
        ...(resourceMetadataUrl !== undefined
          ? { resourceMetadataUrl: new URL(resourceMetadataUrl) }
          : {}),
        fetchFn,
      });
      described = found.resourceMetadata;
      metadata = found.authorizationServerMetadata;
    }
  } catch (err) {
    throw signInError(err, "not_supported");
  }
  if (metadata === undefined) throw new McpSignInError("not_supported");
  if (
    described !== undefined &&
    !checkResourceAllowed({
      requestedResource: entry.url,
      configuredResource: described.resource,
    })
  ) {
    throw new McpSignInError("resource_mismatch");
  }
  if (metadata.code_challenge_methods_supported?.includes("S256") !== true) {
    throw new McpSignInError("no_pkce");
  }
  return {
    metadata,
    resource: described?.resource ?? entry.resourceUrl,
    ...(described?.scopes_supported !== undefined
      ? { scopesSupported: described.scopes_supported }
      : {}),
  };
}

/** What this installation says of itself to an authorization server. */
function clientMetadata(redirectUri: string, method: string) {
  const metadata = {
    client_name: CLIENT_NAME,
    client_uri: APP_URL,
    redirect_uris: [redirectUri],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: method,
  };
  // The SDK derives `application_type` from the redirect; it reads these two members and no other.
  return resolveClientMetadata({
    redirectUrl: redirectUri,
    clientMetadata: metadata,
  } as unknown as OAuthClientProvider);
}

/** The document an authorization server reads when the client id is this document's address. */
export function clientDocument(address: string, redirectUri: string): McpClientDocument {
  return {
    ...clientMetadata(redirectUri, "none"),
    client_id: address,
  } as McpClientDocument;
}

/** Registers this installation, with a secret only where the server takes no client without one. */
export async function register(
  server: AuthorizationServer,
  redirectUri: string,
  scope: string | undefined,
  now: number,
  fetchFn: FetchFn,
): Promise<{ client: OAuthClient; secretExpiresAt: string | null }> {
  if (server.metadata.registration_endpoint === undefined) {
    throw new McpSignInError("client_id_needed");
  }
  const methods = server.metadata.token_endpoint_auth_methods_supported ?? [];
  const method = acceptsPublicClients(server.metadata)
    ? "none"
    : (["client_secret_basic", "client_secret_post"].find((m) => methods.includes(m)) ?? "none");
  try {
    const made = await registerClient(server.metadata.issuer, {
      metadata: server.metadata,
      clientMetadata: clientMetadata(redirectUri, method),
      ...(scope !== undefined ? { scope } : {}),
      fetchFn,
    });
    const expires = made.client_secret_expires_at;
    return {
      client: {
        client_id: made.client_id,
        ...(made.client_secret !== undefined ? { client_secret: made.client_secret } : {}),
        ...(made.token_endpoint_auth_method !== undefined
          ? { token_endpoint_auth_method: made.token_endpoint_auth_method }
          : {}),
      },
      secretExpiresAt:
        expires !== undefined && expires > 0 ? endOfLifetime(now, expires - now / 1000) : null,
    };
  } catch (err) {
    throw signInError(err, "registration_refused");
  }
}

/**
 * Whether a person may be sent to this page: https, or plain http on this machine when the entry
 * itself is on it. A browser opens it, so nothing else of the address policy applies.
 */
export function mayOpen(page: URL, policy: AddressPolicy): boolean {
  if (page.protocol === "https:") return true;
  return (
    page.protocol === "http:" &&
    policy.reach === "loopback" &&
    zoneOfHost(page.hostname) === "loopback"
  );
}

/** Asks the authorization server to forget a token (RFC 7009). The SDK has no function for it. */
export async function revoke(
  metadata: AuthorizationServerMetadata,
  client: OAuthClient,
  token: { value: string; hint: "refresh_token" | "access_token" },
  fetchFn: FetchFn,
): Promise<void> {
  const endpoint = "revocation_endpoint" in metadata ? metadata.revocation_endpoint : undefined;
  if (typeof endpoint !== "string") return;
  const body = new URLSearchParams({ token: token.value, token_type_hint: token.hint });
  const headers = new Headers({ "content-type": "application/x-www-form-urlencoded" });
  const method = selectClientAuthMethod(
    client as OAuthClientInformationMixed,
    metadata.token_endpoint_auth_methods_supported ?? [],
  );
  if (method === "client_secret_basic") {
    const pair = `${client.client_id}:${client.client_secret ?? ""}`;
    headers.set("authorization", `Basic ${Buffer.from(pair, "utf8").toString("base64")}`);
  } else {
    body.set("client_id", client.client_id);
    if (method === "client_secret_post") body.set("client_secret", client.client_secret ?? "");
  }
  await fetchFn(endpoint, { method: "POST", headers, body: body.toString() });
}
