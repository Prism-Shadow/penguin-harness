/**
 * Server-side integrity verification for index-extracted plugin assets (`icon`, `readme`,
 * `ifaces`). Every extracted asset URL carried by an index entry MUST be pinned by a canonical
 * 64-byte `sha512-<base64>` digest, restricted to authorized publisher/mirror origins, and
 * verified on the server before bytes are consumed or served to any client.
 */
import { createHash } from "node:crypto";
import { sameDigest } from "./install.js";
import {
  AddressError,
  DOCUMENT_MAX_BYTES,
  DOCUMENT_TIMEOUT_MS,
  fetchFirst,
  WalkError,
} from "./registry-fetch.js";

/** Canonical 64-byte SHA-512 base64 digest (`85` chars + canonical final char `[AQgw]` + `==`). */
const CANONICAL_SHA512_RE = /^sha512-([A-Za-z0-9+/]{85}[AQgw]==)$/;

/** Extracts the base64 digest from a canonical 64-byte `sha512-<base64>` string, or `null`. */
export function canonicalSha512Digest(integrity: string | undefined): string | null {
  if (typeof integrity !== "string") return null;
  const match = CANONICAL_SHA512_RE.exec(integrity.trim());
  return match ? match[1]! : null;
}

/** Raised when an extracted asset has no readable sha512 pin, violates origin policy, or fails verification. */
export class AssetIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AssetIntegrityError";
  }
}

/**
 * Verifies `bytes` against a canonical 64-byte `sha512-<base64>` SRI digest in constant time.
 * Fails closed: an absent, short, or non-canonical integrity pin is always rejected.
 */
export function verifyAssetIntegrity(
  bytes: Uint8Array,
  expectedIntegrity: string | undefined,
  label: string,
): void {
  const expected = canonicalSha512Digest(expectedIntegrity);
  if (expected === null) {
    throw new AssetIntegrityError(`${label}: missing or invalid 64-byte sha512 integrity pin`);
  }
  const actual = createHash("sha512").update(bytes).digest("base64");
  if (!sameDigest(actual, expected)) {
    throw new AssetIntegrityError(
      `${label}: sha512 digest mismatch (expected ${expectedIntegrity}, got sha512-${actual})`,
    );
  }
}

/** Collects valid URL origins from a list of configured index/mirror URLs. */
export function allowedOriginsOf(urls: readonly string[]): Set<string> {
  const origins = new Set<string>();
  for (const raw of urls) {
    try {
      origins.add(new URL(raw).origin);
    } catch {
      // Skip unparseable base URLs.
    }
  }
  return origins;
}

/**
 * Resolves a relative or absolute asset URL against a list of index base URLs, deduplicating
 * while preserving order, optionally filtering to `allowedOrigins` and appending mirror rewrites.
 */
export function resolveAssetAddresses(
  assetUrl: string,
  baseUrls: readonly string[] = [],
  rewrite?: (url: string) => readonly string[],
  allowedOrigins?: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  const push = (url: string) => {
    if (allowedOrigins !== undefined) {
      try {
        if (!allowedOrigins.has(new URL(url).origin)) return;
      } catch {
        return;
      }
    }
    if (!out.includes(url)) out.push(url);
  };
  if (baseUrls.length === 0) {
    push(assetUrl);
  } else {
    for (const base of baseUrls) {
      try {
        push(new URL(assetUrl, base).href);
      } catch {
        // Ignore unparseable base/relative pairs.
      }
    }
  }
  if (rewrite !== undefined) {
    for (const canonical of [...out]) {
      for (const mirror of rewrite(canonical)) {
        if (!out.includes(mirror)) out.push(mirror);
      }
    }
  }
  return out;
}

/** Options for {@link fetchVerifiedAsset}. */
export interface FetchVerifiedAssetOptions {
  /** Human-readable description of the asset for error messages. */
  label: string;
  fetchImpl?: typeof fetch;
  /** Optional origin allowlist enforced on initial requests and every redirect hop. */
  allowedOrigins?: ReadonlySet<string>;
  timeoutMs?: number;
  /** Optional absolute epoch timestamp (ms) capping total time across all candidate mirrors. */
  deadlineMs?: number;
  maxBytes?: number;
}

/**
 * Fetches an extracted asset from `urls` (in order) and verifies its `sha512` digest against
 * `expectedIntegrity` before returning its bytes. Fails closed BEFORE issuing any network
 * request if `expectedIntegrity` is absent/invalid or no candidate passes origin policy.
 */
export async function fetchVerifiedAsset(
  urls: string | readonly string[],
  expectedIntegrity: string | undefined,
  options: FetchVerifiedAssetOptions,
): Promise<Uint8Array> {
  const expected = canonicalSha512Digest(expectedIntegrity);
  if (expected === null) {
    throw new AssetIntegrityError(
      `${options.label}: missing or invalid 64-byte sha512 integrity pin`,
    );
  }
  const rawList = Array.isArray(urls) ? [...urls] : [urls];
  const addresses: string[] = [];
  for (const url of rawList) {
    if (options.allowedOrigins !== undefined) {
      try {
        if (!options.allowedOrigins.has(new URL(url).origin)) continue;
      } catch {
        continue;
      }
    }
    if (!addresses.includes(url)) addresses.push(url);
  }
  if (addresses.length === 0) {
    throw new AssetIntegrityError(`${options.label}: no authorized fetchable asset address`);
  }
  try {
    return await fetchFirst(
      addresses,
      {
        fetch: options.fetchImpl ?? fetch,
        timeoutMs: options.timeoutMs ?? DOCUMENT_TIMEOUT_MS,
        ...(options.deadlineMs !== undefined ? { deadlineMs: options.deadlineMs } : {}),
        maxBytes: options.maxBytes ?? DOCUMENT_MAX_BYTES,
        ...(options.allowedOrigins !== undefined ? { allowedOrigins: options.allowedOrigins } : {}),
      },
      {
        take: (bytes) => {
          const actual = createHash("sha512").update(bytes).digest("base64");
          if (!sameDigest(actual, expected)) {
            throw new AddressError(
              `sha512 digest mismatch (expected ${expectedIntegrity}, got sha512-${actual})`,
            );
          }
          return bytes;
        },
      },
    );
  } catch (err) {
    if (err instanceof WalkError) {
      throw new AssetIntegrityError(
        `${options.label}: could not verify asset from ${addresses.join(", ")}: ${err.message}`,
      );
    }
    throw err;
  }
}
