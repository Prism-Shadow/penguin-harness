/**
 * TLS 1.3 + PQ-KEX bootstrap configuration and pre-auth request gate for `/api/v1/sys/*`.
 *
 * Pure Node (`node:crypto`, `node:https`, `node:tls`) with zero HTTP-framework or WebSocket
 * imports so the server's thin pre-bind entry point can validate one-shot stdin credentials
 * and bind HTTPS before loading the product graph.
 *
 * Pre-auth boundary:
 * - Pure TCP TLS 1.3 with PQ-hybrid KEX (`SecP384r1MLKEM1024:MLKEM1024:MLKEM768`) and
 *   `TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256`, positive leaf allowlist
 *   (`ECDSA P-384` or `ML-DSA-65`).
 * - Bearer token (>= 32 printable ASCII chars) read once from `stdin` and retained only inside
 *   the authorizer closure (never placed in `argv`, `process.env`, URLs, or child env).
 * - Hard-rejects any `Origin` header (including `null`) with `403`, enforces a fail-closed
 *   `Host` authority allowlist (defaults to loopback) with `403`, and compares the Bearer token
 *   with `crypto.timingSafeEqual` (`401`).
 */
import crypto from "node:crypto";
import type { ServerOptions as HttpsServerOptions } from "node:https";
import tls from "node:tls";

export const SYS_TLS_GROUPS = "SecP384r1MLKEM1024:MLKEM1024:MLKEM768";
export const SYS_TLS_CIPHERS = "TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256";

const MAX_BOOTSTRAP_BYTES = 256 * 1024;
const DEFAULT_ALLOWED_HOSTS = ["127.0.0.1", "localhost", "[::1]"] as const;

export interface SysBootstrapConfig {
  keyPem: string;
  certPem: string;
  token: string;
  allowedHosts?: string[];
}

export interface SysAuthHeaders {
  origin: string | null | undefined;
  host: string | null | undefined;
  authorization: string | null | undefined;
}

export type SysAuthResult = { ok: true } | { ok: false; status: 401 | 403; code: string };

export type SysAuthorizer = (headers: SysAuthHeaders) => SysAuthResult;

/** Node `https.createServer` options enforcing TLS 1.3 + PQ KEX (`SYS_TLS_GROUPS`) + `SYS_TLS_CIPHERS`. */
export function sysHttpsServerOptions(
  bootstrap: Pick<SysBootstrapConfig, "keyPem" | "certPem">,
): HttpsServerOptions {
  return {
    key: bootstrap.keyPem,
    cert: bootstrap.certPem,
    minVersion: "TLSv1.3",
    maxVersion: "TLSv1.3",
    ecdhCurve: SYS_TLS_GROUPS,
    ciphers: SYS_TLS_CIPHERS,
  };
}

function parseAuthority(raw: string): { host: string; hostname: string; hasPort: boolean } | null {
  const trimmed = raw.trim();
  if (
    trimmed === "" ||
    trimmed.includes("@") ||
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("?") ||
    trimmed.includes("#") ||
    trimmed.includes("\t") ||
    trimmed.includes("\r") ||
    trimmed.includes("\n") ||
    trimmed.includes(" ")
  ) {
    return null;
  }
  const hasPort = trimmed.startsWith("[") ? trimmed.includes("]:") : trimmed.includes(":");
  let url: URL;
  try {
    url = new URL(`https://${trimmed}`);
  } catch {
    return null;
  }
  if (url.username !== "" || url.password !== "" || url.pathname !== "/") return null;
  if (hasPort && (trimmed.endsWith(":") || trimmed.endsWith("]:"))) return null;
  const hostname = url.hostname.toLowerCase();
  const port = url.port || (hasPort ? "443" : "");
  return { host: port ? `${hostname}:${port}` : hostname, hostname, hasPort };
}

export function normalizeAllowedHosts(raw: unknown): string[] {
  if (raw === undefined) return [...DEFAULT_ALLOWED_HOSTS];
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error("Bootstrap allowedHosts must be a non-empty array of valid authorities");
  }
  return raw.map((entry) => {
    const parsed = typeof entry === "string" ? parseAuthority(entry) : null;
    if (parsed === null) throw new Error("Bootstrap allowedHosts contains invalid authority");
    return parsed.host;
  });
}

/** Validates token, allowlists P-384 / ML-DSA-65 leaf cert, and checks OpenSSL secure context. */
export function validateSysBootstrap(config: Partial<SysBootstrapConfig>): SysBootstrapConfig {
  if (typeof config.keyPem !== "string" || typeof config.certPem !== "string") {
    throw new Error("Bootstrap requires PEM keyPem and certPem");
  }
  if (typeof config.token !== "string" || !/^[\x21-\x7e]{32,}$/.test(config.token)) {
    throw new Error("Bootstrap token must be printable ASCII (no whitespace), at least 32 chars");
  }
  const x509 = new crypto.X509Certificate(config.certPem);
  const keyType = x509.publicKey.asymmetricKeyType;
  const curve = x509.publicKey.asymmetricKeyDetails?.namedCurve?.toLowerCase();
  const isP384 = keyType === "ec" && (curve === "secp384r1" || curve === "p-384");
  const isMlDsa65 = (keyType as string | undefined)?.toLowerCase() === "ml-dsa-65";
  if (!isP384 && !isMlDsa65) {
    throw new Error(
      `Bootstrap requires an ECDSA P-384 or ML-DSA-65 certificate (got ${keyType ?? "unknown"}${curve ? `/${curve}` : ""})`,
    );
  }
  const normalized: SysBootstrapConfig = {
    keyPem: config.keyPem,
    certPem: config.certPem,
    token: config.token,
    allowedHosts: normalizeAllowedHosts(config.allowedHosts),
  };
  tls.createSecureContext(sysHttpsServerOptions(normalized));
  return normalized;
}

/** Reads one-shot `{ keyPem, certPem, token, allowedHosts? }` JSON from `stdin`. */
export async function readSysBootstrapStdin(
  stream: NodeJS.ReadableStream = process.stdin,
): Promise<SysBootstrapConfig> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > MAX_BOOTSTRAP_BYTES) {
      throw new Error("Bootstrap stdin payload exceeds 256 KiB limit");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (raw === "") throw new Error("--bootstrap-stdin set but stdin was empty");
  return validateSysBootstrap(JSON.parse(raw) as Partial<SysBootstrapConfig>);
}

function timingEqualStrings(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/**
 * Builds a closure-scoped pre-auth gate (`Origin` rejection, `Host` allowlist, constant-time
 * `Bearer` check) so callers can discard the raw `SysBootstrapConfig` immediately after bind.
 */
export function createSysAuthorizer(
  bootstrap: Pick<SysBootstrapConfig, "token" | "allowedHosts">,
): SysAuthorizer {
  const token = bootstrap.token;
  const allowedHosts = new Set(normalizeAllowedHosts(bootstrap.allowedHosts));
  return (headers: SysAuthHeaders): SysAuthResult => {
    if (headers.origin !== null && headers.origin !== undefined) {
      return { ok: false, status: 403, code: "origin_forbidden" };
    }
    const authority = parseAuthority(headers.host ?? "");
    const allowed =
      authority !== null &&
      (allowedHosts.has(authority.host) ||
        allowedHosts.has(authority.hostname) ||
        (!authority.hasPort && allowedHosts.has(`${authority.hostname}:443`)));
    if (!allowed) {
      return { ok: false, status: 403, code: "host_forbidden" };
    }
    const auth = headers.authorization ?? "";
    if (!auth.startsWith("Bearer ") || !timingEqualStrings(auth.slice(7), token)) {
      return { ok: false, status: 401, code: "unauthorized" };
    }
    return { ok: true };
  };
}
