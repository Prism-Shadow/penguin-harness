/**
 * SDK version identity and version-string helpers.
 *
 * Kept as a leaf (its one import is the semver leaf) so core's own LLM clients, MCP provider,
 * and public barrel share one source of truth without importing the barrel circularly. The CLI's
 * `penguin update` command and the server's update-check endpoint reuse the comparison
 * helpers through the barrel re-exports.
 */
import { compareSemver, isSemver } from "./semver.js";

/** SDK version number. */
export const VERSION = "0.2.23";
/** Release build date (UTC yyyy-mm-dd), stamped by the release workflow next to VERSION; null in a dev/source build. */
export const BUILD_DATE: string | null = null;
/** Full commit sha the release was built from, stamped by the release workflow next to VERSION; null in a dev/source build. */
export const BUILD_COMMIT: string | null = null;

/**
 * How PenguinHarness names itself on the wire: `penguinharness/<VERSION>`, a product token in
 * the standard `product/version` form, carrying the release-stamped version above. Every HTTP
 * request the harness builds sends it as its User-Agent, and this is the one place the string
 * is spelled.
 */
export function userAgent(): string {
  return `penguinharness/${VERSION}`;
}

/** Strips a leading `v` so `v0.1.2` and `0.1.2` are the same input. */
export function normalizeVersion(tag: string): string {
  return tag.trim().replace(/^v/i, "");
}

/**
 * Compares two versions: -1 / 0 / 1. Both semver, as every release's is: SemVer precedence, so a
 * release candidate ranks below its release and `rc.10` above `rc.2`.
 *
 * Anything else is read as dotted numbers. Each component is read with `Number.parseInt`, which
 * takes the leading digits and ignores the rest; one with no leading digit, or one that is
 * missing, counts as 0. That is the property that matters: a malformed or truncated tag can
 * never make an upgrade look available.
 */
export function compareVersions(a: string, b: string): number {
  const [left, right] = [normalizeVersion(a), normalizeVersion(b)];
  if (isSemver(left) && isSemver(right)) return Math.sign(compareSemver(left, right));
  const parse = (v: string) => v.split(".").map((n) => Number.parseInt(n, 10));
  const [x, y] = [parse(left), parse(right)];
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    const l = Number.isFinite(x[i]) ? (x[i] as number) : 0;
    const r = Number.isFinite(y[i]) ? (y[i] as number) : 0;
    if (l !== r) return l < r ? -1 : 1;
  }
  return 0;
}
