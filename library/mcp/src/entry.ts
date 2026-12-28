/**
 * An Agent's `mcpServers` entries as the sign-in reads them: the address a credential is bound to,
 * and the overrides an `oauth` block may hold. Stdio entries have no sign-in and are left out.
 */
import { createHash } from "node:crypto";
import { collectVaultRefs, resolveMCPServer, substituteVaultRefs } from "@prismshadow/penguin-core";
import type { MCPServerConfig } from "@prismshadow/penguin-core";
import type { OAuthClient } from "./protocol.js";

export interface McpEntry {
  name: string;
  transport: "http" | "sse";
  /** The address with its vault values, in canonical form. */
  url: string;
  /** What stands for this server where another party reads it: the address without any vault value. */
  resourceUrl: string;
  /** The entry's own headers. Sent to the server's own origin only. */
  headers: Record<string, string>;
  /** The entry sends an `Authorization` header of its own, which wins over any sign-in. */
  ownAuthorization: boolean;
  /** The entry has an `oauth` block. */
  declared: boolean;
  clientId?: string;
  clientSecret?: string;
  scopes?: string[];
  issuer?: string;
  missingKeys: string[];
}

/** The form an address is bound and compared in: as a URL prints itself, without its fragment. */
export function canonicalUrl(url: string): string {
  const parsed = new URL(url);
  parsed.hash = "";
  return parsed.href;
}

/** Whether two spellings name one issuer: a single slash at the end apart, as in discovery. */
export function sameIssuer(a: string, b: string): boolean {
  const plain = (issuer: string) => issuer.replace(/\/$/, "");
  return plain(a) === plain(b);
}

/**
 * The client the entry names, as `issuer` may know it. Its secret is given to nobody but the issuer
 * that the entry names itself: the MCP server says who its authorization server is, and could
 * name one of its own.
 */
export function configuredClient(entry: McpEntry, issuer: string): OAuthClient | undefined {
  if (entry.clientId === undefined) return undefined;
  const isNamed = entry.issuer !== undefined && sameIssuer(entry.issuer, issuer);
  return {
    client_id: entry.clientId,
    ...(entry.clientSecret !== undefined && isNamed ? { client_secret: entry.clientSecret } : {}),
  };
}

/** A short name for an address, for a callback path that only this server's sign-in uses. */
export function entryTag(url: string): string {
  return createHash("sha256").update(url, "utf8").digest().subarray(0, 9).toString("base64url");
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

function text(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

/** One entry, or null for one that has no sign-in: stdio, or not a valid entry. */
export function readMcpEntry(
  entry: MCPServerConfig,
  vault: Readonly<Record<string, string>>,
): McpEntry | null {
  let written;
  try {
    written = resolveMCPServer(entry);
  } catch {
    return null;
  }
  if (written.transport.kind === "stdio") return null;
  const substituted = substituteVaultRefs(entry.config, vault);
  const missingKeys = "missing" in substituted ? substituted.missing : [];
  const config = "missing" in substituted ? entry.config : substituted.config;
  let resolved = written;
  if (missingKeys.length === 0 && collectVaultRefs(entry.config).length > 0) {
    try {
      resolved = resolveMCPServer({ ...entry, config });
    } catch {
      return null;
    }
  }
  const transport = resolved.transport as Exclude<typeof resolved.transport, { kind: "stdio" }>;
  const headers = transport.headers ?? {};
  const oauth =
    config["oauth"] !== null && typeof config["oauth"] === "object"
      ? (config["oauth"] as Record<string, unknown>)
      : undefined;
  const clientId = text(oauth?.["client_id"]);
  const clientSecret = text(oauth?.["client_secret"]);
  const issuer = text(oauth?.["issuer"]);
  const scopes = Array.isArray(oauth?.["scopes"])
    ? oauth["scopes"].filter((s): s is string => text(s) !== undefined)
    : [];
  return {
    name: entry.name,
    transport: transport.kind,
    url: canonicalUrl(transport.url),
    resourceUrl: publicUrl(written.transport.url),
    headers,
    ownAuthorization: Object.keys(headers).some((key) => key.toLowerCase() === "authorization"),
    declared: config["oauth"] !== undefined,
    ...(clientId !== undefined ? { clientId } : {}),
    ...(clientSecret !== undefined ? { clientSecret } : {}),
    ...(issuer !== undefined ? { issuer } : {}),
    ...(scopes.length > 0 ? { scopes } : {}),
    missingKeys,
  };
}

/** The Agent's entries that a sign-in can concern, first of each name, in their order. */
export function readMcpEntries(
  entries: readonly MCPServerConfig[],
  vault: Readonly<Record<string, string>>,
): McpEntry[] {
  const byName = new Map<string, McpEntry>();
  for (const entry of entries) {
    // A file edited by hand may hold an empty entry.
    if (typeof entry?.name !== "string" || byName.has(entry.name)) continue;
    const read = readMcpEntry(entry, vault);
    if (read !== null) byName.set(read.name, read);
  }
  return [...byName.values()];
}
