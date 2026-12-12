/**
 * Shared protected-path checks for secret stores and data-root credentials.
 *
 * Used by both `read_file` and the `penguin codemode` CLI (`--file` / `--input-file`) so that
 * neither direct reads nor symlinked / NTFS-aliased paths can exfiltrate secrets:
 * - `.vault.toml` (per-Agent secret vault)
 * - `.project_config.toml` (Project-level model & provider API keys)
 * - `<dataRoot>/api-token` (local server daemon bearer token)
 * - `<dataRoot>/cli-session.json` (authenticated CLI session cookie/token)
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { resolveRoot } from "../state/paths.js";

/** Secret-store file basenames forbidden in any directory (case-insensitive). */
export const SECRET_BASENAMES = new Set([".vault.toml", ".project_config.toml"]);

/** Credential files at the top level of the Penguin data root (case-insensitive). */
export const DATA_ROOT_CREDENTIAL_FILES = new Set(["api-token", "cli-session.json"]);

export interface ProtectedPathOptions {
  /** Override the Penguin data root directory; defaults to `resolveRoot()`. */
  dataRoot?: string;
}

/**
 * Normalizes a single path segment against Windows NTFS alias tricks:
 * 1. Strips NTFS Alternate Data Stream suffixes (`file.toml::$DATA`, `file.toml:stream`).
 * 2. Strips trailing dots and spaces (`file.toml. .` -> `file.toml`), except pure `.` or `..`.
 */
export function normalizeNtfsSegment(segment: string): string {
  const colonIdx = segment.indexOf(":");
  const withoutAds = colonIdx >= 0 ? segment.slice(0, colonIdx) : segment;
  if (withoutAds === "." || withoutAds === "..") return withoutAds;
  const trimmed = withoutAds.replace(/[. ]+$/g, "");
  return trimmed.length > 0 ? trimmed : withoutAds;
}

/**
 * Normalizes every non-root segment of a path for NTFS ADS and trailing dot/space tricks.
 */
export function normalizePathForProtectedCheck(rawPath: string): string {
  const resolved = path.resolve(rawPath);
  const parsed = path.parse(resolved);
  const relativePart = resolved.slice(parsed.root.length);
  if (!relativePart) return resolved;
  const segments = relativePart
    .split(/[\\/]+/)
    .filter((s) => s.length > 0)
    .map(normalizeNtfsSegment);
  return path.join(parsed.root, ...segments);
}

function comparablePath(p: string): string {
  return path.resolve(p).replace(/\\/g, "/").replace(/\/+$/g, "").toLowerCase();
}

async function resolveCandidatePaths(targetPath: string): Promise<string[]> {
  const normalized = normalizePathForProtectedCheck(targetPath);
  const candidates = new Set<string>([path.resolve(targetPath), normalized]);

  for (const base of [targetPath, normalized]) {
    try {
      const real = await fs.realpath(base);
      candidates.add(real);
      candidates.add(normalizePathForProtectedCheck(real));
    } catch {
      // If the leaf does not exist or has an ADS suffix rejected by realpath,
      // resolve the parent directory's realpath and re-attach the normalized leaf.
      try {
        const parentReal = await fs.realpath(path.dirname(base));
        const leaf = normalizeNtfsSegment(path.basename(base));
        candidates.add(path.join(parentReal, leaf));
      } catch {
        // Parent also does not exist; lexical candidates are still checked below.
      }
    }
  }
  return [...candidates];
}

async function resolveDataRootCandidates(dataRootRaw: string): Promise<string[]> {
  const normalized = normalizePathForProtectedCheck(dataRootRaw);
  const roots = new Set<string>([comparablePath(dataRootRaw), comparablePath(normalized)]);
  try {
    const real = await fs.realpath(normalized);
    roots.add(comparablePath(real));
  } catch {
    // Data root may not exist on disk yet.
  }
  return [...roots];
}

/**
 * If `resolvedPath` (or its symlink / NTFS-normalized target) names a protected secret or
 * credential file, returns the canonical protected file name; otherwise returns `null`.
 */
export async function protectedPathHit(
  resolvedPath: string,
  opts?: ProtectedPathOptions,
): Promise<string | null> {
  const candidates = await resolveCandidatePaths(resolvedPath);
  for (const candidate of candidates) {
    const base = normalizeNtfsSegment(path.basename(candidate)).toLowerCase();
    if (SECRET_BASENAMES.has(base)) {
      return base;
    }
  }

  const rawDataRoot = opts?.dataRoot ?? resolveRoot();
  if (rawDataRoot) {
    const rootCandidates = await resolveDataRootCandidates(rawDataRoot);
    for (const candidate of candidates) {
      const normalizedCandidate = normalizePathForProtectedCheck(candidate);
      const base = normalizeNtfsSegment(path.basename(normalizedCandidate)).toLowerCase();
      if (!DATA_ROOT_CREDENTIAL_FILES.has(base)) continue;
      const parentComparable = comparablePath(path.dirname(normalizedCandidate));
      if (rootCandidates.includes(parentComparable)) {
        return base;
      }
    }
  }

  return null;
}

/** Backwards-compatible alias for `protectedPathHit`. */
export const secretStoreHit = protectedPathHit;
