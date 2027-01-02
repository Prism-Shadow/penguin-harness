/**
 * An Agent's `mcpServers` entries as the sign-in reads them: the address a credential is bound to,
 * and the overrides an `oauth` block may hold. Stdio entries have no sign-in and are left out.
 */
import {
  resolveMCPServer,
  resolveMCPServers,
  sendsAuthorization,
  substituteVaultRefs,
} from "@prismshadow/penguin-core";
import type { MCPServerConfig } from "@prismshadow/penguin-core";
import type { OAuthClientInformationMixed } from "@modelcontextprotocol/client";

export interface McpEntry {
  name: string;
  transport: "http" | "sse";
  /** The address with its vault values, in canonical form. */
  url: string;
  /** What stands for this server where another party reads it: the address without any vault value. */
  resourceUrl: string;
  /** The entry's own headers. Sent to the server's own origin only. */
  headers: Record<string, string>;
  /** The entry has an `oauth` block. */
  declared: boolean;
  clientId?: string;
  clientSecret?: string;
  scopes: string[];
  issuer?: string;
}

/** The form an address is bound and compared in: as a URL prints itself, without its fragment. */
export function canonicalUrl(url: string): string {
  const parsed = new URL(url);
  parsed.hash = "";
  return parsed.href;
}

/** Whether two spellings name one issuer: a single slash at the end apart, as in discovery. */
export function sameIssuer(a: string, b: string): boolean {
  return a.replace(/\/$/, "") === b.replace(/\/$/, "");
}

/** The client the entry names. Its secret is only for the issuer that the entry names itself, see `issuer_needed`. */
export function configuredClient({
  clientId,
  clientSecret,
}: McpEntry): OAuthClientInformationMixed | undefined {
  if (clientId === undefined) return undefined;
  return {
    client_id: clientId,
    ...(clientSecret !== undefined ? { client_secret: clientSecret } : {}),
  };
}

/** The address up to its first vault reference, without its user info. */
function publicUrl(written: string): string {
  const cut = written.indexOf("${");
  const parsed = new URL(cut === -1 ? written : written.slice(0, cut).replace(/[^/]*$/, ""));
  parsed.hash = "";
  parsed.username = "";
  parsed.password = "";
  return parsed.href;
}

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

/**
 * `entries`: those that can be signed in to, in their order: remote, and without an
 * `Authorization` header of their own, which would win over any sign-in. `waiting`: the names of
 * those whose address isn't known, because the vault lacks a key.
 */
export function readMcpEntries(
  entries: readonly MCPServerConfig[],
  vault: Readonly<Record<string, string>>,
): { entries: McpEntry[]; waiting: string[] } {
  const { servers, skipped } = resolveMCPServers([...entries], vault, { signIn: true });
  const read = servers.flatMap(({ name, transport }): McpEntry[] => {
    if (transport.kind === "stdio" || sendsAuthorization(transport.headers)) return [];
    const entry = entries.find((candidate) => candidate?.name === name)!;
    const written = resolveMCPServer(entry).transport as typeof transport;
    const filled = substituteVaultRefs(entry.config, vault);
    const oauth = ("config" in filled ? filled.config : entry.config)["oauth"];
    const {
      client_id: clientId,
      client_secret: clientSecret,
      issuer,
      scopes,
    } = (oauth ?? {}) as Record<string, unknown>;
    return [
      {
        name,
        transport: transport.kind,
        url: canonicalUrl(transport.url),
        resourceUrl: publicUrl(written.url),
        headers: transport.headers ?? {},
        declared: oauth !== undefined,
        scopes: Array.isArray(scopes) ? scopes.filter((s) => text(s) !== undefined) : [],
        ...(text(clientId) !== undefined ? { clientId: text(clientId)! } : {}),
        ...(text(clientSecret) !== undefined ? { clientSecret: text(clientSecret)! } : {}),
        ...(URL.canParse(text(issuer) ?? "") ? { issuer: text(issuer)! } : {}),
      },
    ];
  });
  return { entries: read, waiting: skipped.map(({ name }) => name) };
}
