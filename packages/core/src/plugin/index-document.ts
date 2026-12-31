/**
 * The published plugin index's pure readers: what one row of an `index.json` document is, how a
 * document is checked, which release channel a row installs from, and which of a package's rows
 * is the newest. No Node dependency and no state, so the server's registries
 * (packages/server/src/plugin/registry.ts) and the website's build (packages/landing) read the
 * index by the same rules: a row the App would refuse never reaches the site's catalog.
 */

import { parsePenguinCompatibility, type PenguinCompatibility } from "./compatibility.js";

export {
  formatCompatibility,
  isCompatibleWithPenguin,
  isValidCompatibilityRange,
  parsePenguinCompatibility,
  type PenguinCompatibility,
} from "./compatibility.js";

/**
 * One place a version can be installed from, every channel serving the same bytes the row's
 * `integrity` pins. `github` is a release asset tarball at `url`; `npm` is the npm registry, which
 * needs no address and so carries none. Another kind is a tarball somewhere else, at its `url`.
 */
export interface IndexDocumentChannel {
  kind: string;
  url?: string;
}

/**
 * One row of an index document: a flat array of per-version entries, the schema of
 * typst/packages' `index.json`. Its icon, when it has one, is raw SVG text; only the index
 * embedded in the server keeps one (see parsePluginIndex).
 */
export interface IndexDocumentEntry {
  /** Package specifier — the string a Project's plugin list names. */
  name: string;
  title?: string;
  titleZh?: string;
  version: string;
  description: string;
  descriptionZh?: string;
  shortDescription?: string;
  shortDescriptionZh?: string;
  icon?: string;
  /** `sha512-<base64>` of the extracted `icon.svg` served at `icon`. */
  iconIntegrity?: string;
  /**
   * The served `icon.svg` paints with `currentColor` alone: a mark the host tints, drawn on the
   * app's tile rather than as a finished picture. Said by the publisher, which has read the file,
   * so a listing can draw the mark the right way before anyone has fetched it.
   */
  iconTint?: boolean;
  /** A separately published square app icon, paired with the SHA-512 of the image. */
  colorIcon?: string;
  colorIconIntegrity?: string;
  /** URL of the extracted `README.md` served by the index. */
  readme?: string;
  /** `sha512-<base64>` of the extracted `README.md` served at `readme`. */
  readmeIntegrity?: string;
  /** URL of the extracted `ifaces.json` served by the index for pre-install expansion (PRFC-0027). */
  ifaces?: string;
  /** `sha512-<base64>` of the extracted `ifaces.json` served at `ifaces` (PRFC-0027). */
  ifacesIntegrity?: string;
  authors: string[];
  /** SPDX license identifier. */
  license: string;
  repository?: string;
  homepage?: string;
  /** Keywords and flat atomic discovery labels (e.g. `"internal"`, `"target:x86_64-unknown-linux-gnu"`). Never boolean expressions. */
  keywords?: string[];
  categories?: string[];
  /**
   * For a sandbox backend: the platforms (`process.platform` names) it is a default backend for,
   * as its package declares them; absent, the default for none.
   */
  sandboxDefaultFor?: string[];
  /** The only platforms (`process.platform` names) it runs on, as npm's `os`; absent, all of them. */
  os?: string[];
  /** Host compatibility ranges (`package.json#penguin.compatible`, display filter only). */
  compatible?: PenguinCompatibility;
  /** Unix timestamp (seconds) of the entry's last update. */
  updatedAt?: number;
  /** `sha512-<base64>` of the tarball the row's channel serves. */
  integrity?: string;
  channels?: IndexDocumentChannel[];
}

const LEGACY_SHA512_RE = /^sha512-[A-Za-z0-9+/]+={0,2}$/;
const SHA512_RE = /^sha512-[A-Za-z0-9+/]{85}[AQgw]==$/;

function isValidSha512Integrity(value: unknown): value is string {
  return typeof value === "string" && SHA512_RE.test(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

/**
 * What is wrong with one raw entry, as a phrase naming the field ("channels[1] (github) has no
 * url"), or null when it is a well-formed row. A phrase rather than a throw, so the caller can
 * name the index position and the package, and whoever reads the failure can see which row of
 * which document to fix.
 */
function entryFault(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return "is not an object";
  }
  const e = value as Record<string, unknown>;
  for (const key of ["name", "version", "description", "license"] as const) {
    if (e[key] === undefined) return `has no "${key}"`;
    if (typeof e[key] !== "string") return `"${key}" is not a string`;
  }
  if (!isStringArray(e.authors)) return `"authors" is not a list of strings`;
  for (const key of [
    "title",
    "titleZh",
    "repository",
    "homepage",
    "descriptionZh",
    "shortDescription",
    "shortDescriptionZh",
    "icon",
    "readme",
    "ifaces",
  ] as const) {
    if (e[key] !== undefined && typeof e[key] !== "string") return `"${key}" is not a string`;
  }
  for (const key of ["keywords", "categories", "sandboxDefaultFor", "os"] as const) {
    if (e[key] !== undefined && !isStringArray(e[key])) return `"${key}" is not a list of strings`;
  }
  if (e.updatedAt !== undefined && typeof e.updatedAt !== "number") {
    return `"updatedAt" is not a number`;
  }
  // The release pin keeps its legacy sha512-<base64> shape rule; the new extracted asset pins
  // require a canonical 64-byte sha512-<base64> digest.
  if (
    e.integrity !== undefined &&
    (typeof e.integrity !== "string" || !LEGACY_SHA512_RE.test(e.integrity))
  ) {
    return `"integrity" is not sha512-<base64>`;
  }
  for (const key of ["iconIntegrity", "readmeIntegrity", "ifacesIntegrity"] as const) {
    if (e[key] !== undefined && !isValidSha512Integrity(e[key])) {
      return `"${key}" is not a valid 64-byte sha512-<base64>`;
    }
  }
  if (e.channels !== undefined) {
    if (!Array.isArray(e.channels)) return `"channels" is not a list`;
    for (const [i, channel] of e.channels.entries()) {
      if (typeof channel !== "object" || channel === null) return `channels[${i}] is not an object`;
      const c = channel as Record<string, unknown>;
      if (typeof c.kind !== "string" || c.kind === "") return `channels[${i}] has no "kind"`;
      if (c.url !== undefined && typeof c.url !== "string") {
        return `channels[${i}] (${c.kind}) has a "url" that is not a string`;
      }
      // Only the github channel is fetched here, so only its address is required: an npm
      // channel names the registry and carries none, and a kind this reader does not install
      // from is listed as written — a publisher's new kind must not cost every deployment
      // the whole document.
      if (c.kind === "github" && c.url === undefined) return `channels[${i}] (github) has no url`;
    }
  }
  return null;
}

/** A well-formed raw entry as a row, less what only the serving machine may say. */
function asIndexEntry(value: object, parsedCompat?: PenguinCompatibility): IndexDocumentEntry {
  const rec = value as Record<string, unknown>;
  let out: Record<string, unknown> = rec;
  // Only the serving machine can report an installed version and what it cannot run, even when
  // the index is self-hosted.
  if ("localInstall" in out || "onlyOn" in out) {
    const { localInstall: _localOnly, onlyOn: _judgedHere, ...entry } = out;
    out = entry;
  }
  // An optional preview cannot take a package (or the whole index) out of the market.
  if (
    ("colorIcon" in out || "colorIconIntegrity" in out) &&
    (typeof out.colorIcon !== "string" ||
      !out.colorIcon.trim() ||
      /[<>\s]/.test(out.colorIcon) ||
      !isValidSha512Integrity(out.colorIconIntegrity))
  ) {
    const { colorIcon: _url, colorIconIntegrity: _pin, ...entry } = out;
    out = entry;
  }
  // A drawing hint, not a fact a row stands on: one that is not a boolean is dropped.
  if ("iconTint" in out && typeof out.iconTint !== "boolean") {
    const { iconTint: _hint, ...entry } = out;
    out = entry;
  }
  if ("compatible" in out) {
    if (parsedCompat !== undefined) {
      out = { ...out, compatible: parsedCompat };
    } else {
      const { compatible: _dropped, ...entry } = out;
      out = entry;
    }
  }
  return out as unknown as IndexDocumentEntry;
}

/** The row a malformed entry claims to be, for its failure: ` (name@version)` when it says. */
function claimedRow(value: unknown): string {
  if (typeof value !== "object" || value === null) return "";
  const { name, version } = value as Record<string, unknown>;
  if (typeof name !== "string") return "";
  return typeof version === "string" ? ` (${name}@${version})` : ` (${name})`;
}

/**
 * Validates a whole index document. Strict, not per-entry-tolerant: an index is one
 * publisher's single artifact, so a malformed row means the artifact is broken —
 * unlike a Project's plugin list, whose entries are independent choices skipped one
 * by one.
 *
 * `icons: "drop"` is for a document from the network: the server would serve an entry's icon
 * as an image of its own, so a remote entry's is removed. Removed rather than refused — the
 * rest of the row still lists, under the puzzle piece.
 */
export function parsePluginIndex(
  data: unknown,
  source: string,
  { icons = "keep" }: { icons?: "keep" | "drop" } = {},
): IndexDocumentEntry[] {
  if (!Array.isArray(data)) {
    throw new Error(`plugin index from ${source} is not an array`);
  }
  return data.map((raw, i) => {
    const fault = entryFault(raw);
    if (fault !== null) {
      throw new Error(
        `plugin index from ${source} has a malformed entry at index ${i}${claimedRow(raw)}: ${fault}`,
      );
    }
    const rawCompatible = (raw as Record<string, unknown>).compatible;
    const parsedCompat =
      rawCompatible !== undefined ? parsePenguinCompatibility(rawCompatible).compatible : undefined;
    const entry = asIndexEntry(raw as object, parsedCompat);
    return icons === "drop" ? withoutIcon(entry) : entry;
  });
}

/** An index entry with no `icon`: what a remote source's entry becomes (see parsePluginIndex). */
export function withoutIcon(entry: IndexDocumentEntry): IndexDocumentEntry {
  if (!("icon" in entry) && !("colorIcon" in entry)) return entry;
  const {
    icon: _dropped,
    iconTint: _hint,
    colorIcon: _url,
    colorIconIntegrity: _pin,
    ...rest
  } = entry;
  return rest;
}

/** An index entry's github channel, as the install face installs it: pinned bytes at a URL. */
export interface IndexChannel {
  name: string;
  version: string;
  integrity: string;
  url: string;
  /**
   * The same asset behind this source's CDN mirrors, tried in order when `url` is
   * unreachable; absent when the deployment carries no rewrite rules for it.
   */
  mirrors?: string[];
}

/**
 * What an entry's github channel is worth for an install: the channel when the entry pins
 * its asset and the channel is one the install face fetches; a `fault` sentence when a
 * channel is listed but the row does not pin it (there is nothing to verify against —
 * the refusal says so rather than installing unverified bytes); channel null without a
 * fault when the entry simply has no github channel (the caller's npm error stands).
 */
export function indexChannelOf(entry: IndexDocumentEntry): {
  channel: IndexChannel | null;
  fault: string | null;
} {
  const listed = entry.channels?.find((c) => c.kind === "github");
  if (listed === undefined) return { channel: null, fault: null };
  // A parsed row's github channel always has its address (parsePluginIndex refuses one without);
  // a row built by hand may not, and there is nothing to fetch then.
  const url = listed.url;
  if (url === undefined) {
    return {
      channel: null,
      fault: `${entry.name}'s index entry lists a github release channel with no url; it is not installable.`,
    };
  }
  if (entry.integrity === undefined) {
    return {
      channel: null,
      fault: `${entry.name}'s index entry lists a github release channel but pins no sha512 integrity, so its bytes cannot be verified; it is not installable.`,
    };
  }
  // Plain http is refused everywhere but the loopback: a self-hosted index on this very
  // machine serves its assets locally too, and the sha512 the entry pins is what actually
  // guards the bytes — a man in the middle on any http hop cannot make a tampered tarball
  // match. Off the machine the channel is https, no exceptions.
  if (
    !url.startsWith("https://") &&
    !/^http:\/\/(127\.0\.0\.1|localhost|\[::1\])([:/]|$)/.test(url)
  ) {
    return {
      channel: null,
      fault: `${entry.name}'s github channel is not an https link; it is not installable.`,
    };
  }
  return {
    channel: {
      name: entry.name,
      version: entry.version,
      integrity: entry.integrity,
      url,
    },
    fault: null,
  };
}

/**
 * Where the published plugin index lives.
 *
 * A release asset, not the GitHub API and not a Pages URL. The API would cost a server two
 * requests against an unauthenticated 60/hour budget shared by every deployment behind one NAT,
 * for a document that changes four times a day; the asset is a plain file download with no such
 * budget, and the CDN in front of it is the same one that serves the installers.
 *
 * The tag is fixed and never re-pointed. What a six-hourly workbench in the index repository
 * replaces is the ASSET on that release, so this URL is stable for the life of the tag and
 * nothing here has to discover which release is newest — "latest nightly" is a name, resolved
 * by the publisher rather than by a search.
 */
export const NIGHTLY_INDEX_URL =
  "https://github.com/Prism-Shadow/penguin-harness-plugins/releases/download/nightly/index.json";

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

/** Whether version `a` outranks `b` for the same package: a semver outranks a non-semver, two non-semvers keep the first, two semvers go by precedence (equal keeps the first). */
function outranks(a: string, b: string): boolean {
  const parsedA = isSemver(a);
  const parsedB = isSemver(b);
  if (parsedA !== parsedB) return parsedA;
  if (!parsedA) return false;
  return compareSemver(a, b) > 0;
}

/**
 * The newest row per package name: of a document's several rows for one package — the format is
 * a flat array of per-version entries — the one a consumer would want. The winner is the highest
 * SemVer 2.0.0 precedence (see compareSemver for what that means for prereleases); a row whose
 * version does not parse as semver loses to any row that does, and keeps the document's first
 * among themselves; rows of equal precedence (a build-metadata difference) keep the first. The
 * survivors come back in the document's own order.
 */
export function newestPerName(entries: readonly IndexDocumentEntry[]): IndexDocumentEntry[] {
  const newest = new Map<string, IndexDocumentEntry>();
  for (const entry of entries) {
    const held = newest.get(entry.name);
    if (held === undefined || outranks(entry.version, held.version)) newest.set(entry.name, entry);
  }
  return entries.filter((entry) => newest.get(entry.name) === entry);
}
