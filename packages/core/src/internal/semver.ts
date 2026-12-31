/**
 * SemVer 2.0.0 precedence: the one ordering of versions in this repository. The harness's own
 * release checks (version.ts, release-offer.ts) and the plugin index (plugin/index-document.ts)
 * both rank with it. A leaf without imports, so a browser bundle can take it.
 */

/** A parsed semver: the numeric core and the prerelease identifiers, `null` when there are none. */
interface ParsedSemver {
  core: [number, number, number];
  pre: string[] | null;
}

const SEMVER =
  /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

function parseSemver(version: string): ParsedSemver | null {
  const match = SEMVER.exec(version);
  if (match === null) return null;
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    pre: match[4] === undefined ? null : match[4].split("."),
  };
}

/** Whether the version parses as a semver at all (a row whose version does not is unranked). */
export function isSemver(version: string): boolean {
  return parseSemver(version) !== null;
}

/**
 * SemVer 2.0.0 precedence (semver.org §11), negative when `a` ranks below `b`, positive above,
 * zero when equivalent: the numeric core first; then a prerelease ranks BELOW the release it
 * belongs to (`0.0.1-alpha.2 < 0.0.1`), its dot-separated identifiers compare left to right —
 * numeric identifiers by value (`alpha.2 < alpha.10`, the trap a string compare falls into),
 * alphanumeric by ASCII (`alpha < beta`), numeric below alphanumeric — and a shorter prerelease
 * that matches so far ranks lower (`alpha < alpha.1`). Build metadata never takes part:
 * `1.0.0+x` and `1.0.0+y` are equivalent. Both versions must parse (`isSemver`); one that does
 * not throws — the caller gates on `isSemver` first.
 */
export function compareSemver(a: string, b: string): number {
  const left = parseSemver(a);
  const right = parseSemver(b);
  if (left === null) throw new Error(`not a semver: ${a}`);
  if (right === null) throw new Error(`not a semver: ${b}`);
  for (let i = 0; i < 3; i += 1) {
    if (left.core[i] !== right.core[i]) return left.core[i]! - right.core[i]!;
  }
  if (left.pre === null && right.pre === null) return 0;
  if (left.pre === null) return 1;
  if (right.pre === null) return -1;
  const shared = Math.min(left.pre.length, right.pre.length);
  for (let i = 0; i < shared; i += 1) {
    const x = left.pre[i]!;
    const y = right.pre[i]!;
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) {
      if (x !== y) {
        if (x.length !== y.length) return x.length - y.length;
        return x < y ? -1 : 1;
      }
    } else if (xn !== yn) {
      return xn ? -1 : 1;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return left.pre.length - right.pre.length;
}
