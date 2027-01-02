/**
 * Authentication Methods References (RFC 8176) value object: validated against PenguinHarness's
 * tag grammar and exclusive host session-origin policy, immutable, deeply frozen, and interned
 * per module instance for cached small canonical tag sets.
 */

const AMR_TAG = /^[a-z0-9][a-z0-9._-]*$/;
/** Mutually exclusive host session origins: a session carries at most one of these. */
const EXCLUSIVE_SESSION_ORIGINS = new Set(["token", "remote", "desktop", "setup"]);
/** Bounds on module-local interning so large or unbounded tag sets never retain memory forever. */
const MAX_INTERN_ENTRIES = 256;
const MAX_INTERN_TAGS = 8;
const MAX_INTERN_KEY_CHARS = 128;

const CONSTRUCT = Symbol("Amr.construct");
const intern = new Map<string, Amr>();

export function isAmrTag(tag: unknown): tag is string {
  return typeof tag === "string" && AMR_TAG.test(tag);
}

export function assertValidAmrTag(tag: unknown): string {
  if (!isAmrTag(tag)) throw new Error("Invalid AMR identifier.");
  return tag;
}

/** True when `tags` mixes more than one distinct mutually exclusive host session origin. */
export function hasConflictingSessionOrigins(tags: readonly string[]): boolean {
  let firstOrigin: string | null = null;
  for (let i = 0; i < tags.length; i += 1) {
    if (!Object.prototype.hasOwnProperty.call(tags, i)) continue;
    const tag = tags[i]!;
    if (EXCLUSIVE_SESSION_ORIGINS.has(tag)) {
      if (firstOrigin === null) firstOrigin = tag;
      else if (firstOrigin !== tag) return true;
    }
  }
  return false;
}

function normalizeAmrTags(tags: readonly string[]): string[] {
  if (!Array.isArray(tags)) {
    throw new TypeError("Amr.from expects an array of AMR tags.");
  }
  const seen = new Set<string>();
  const len = tags.length;
  for (let i = 0; i < len; i += 1) {
    if (!Object.prototype.hasOwnProperty.call(tags, i)) {
      throw new Error("Invalid AMR identifier.");
    }
    seen.add(assertValidAmrTag(tags[i]));
  }
  const unique = [...seen].sort();
  if (hasConflictingSessionOrigins(unique)) {
    throw new Error("Conflicting session origin AMR tags.");
  }
  return unique;
}

/**
 * Immutable, deeply frozen, module-local interned set of Authentication Methods References (RFC 8176).
 *
 * Within one module evaluation, cached small tag sets (at most 8 tags, 128 key characters, up to
 * 256 cached entries — always including the built-in constants) resolve to the same frozen
 * instance regardless of order or duplicates. Uncached sets still return frozen `Amr` instances.
 * Across bundle boundaries, check predicates (`.isToken`, `.isHuman`, `.isDesktop`, `.isSetup`,
 * `.has(...)`) via `resolveRequestAmr` rather than `===`.
 */
export class Amr {
  /** Canonical sorted, deduplicated, frozen list of AMR tags. */
  readonly values: readonly string[];

  /** @internal Use {@link Amr.of} or {@link Amr.from}. */
  constructor(token: symbol, values: readonly string[]) {
    if (token !== CONSTRUCT) {
      throw new TypeError("Amr cannot be constructed directly; use Amr.of() or Amr.from().");
    }
    this.values = Object.freeze([...values]);
    Object.freeze(this);
  }

  /** Returns a frozen Amr for the given tags (validated, order- and duplicate-insensitive). */
  static of(...tags: readonly string[]): Amr {
    return Amr.from(tags);
  }

  /** Returns a frozen Amr for an array of AMR tags. */
  static from(tags: readonly string[]): Amr {
    const unique = normalizeAmrTags(tags);
    const key = unique.join("\0");
    const internable = unique.length <= MAX_INTERN_TAGS && key.length <= MAX_INTERN_KEY_CHARS;
    if (internable) {
      const existing = intern.get(key);
      if (existing !== undefined) return existing;
    }
    const created = new Amr(CONSTRUCT, unique);
    if (internable && intern.size < MAX_INTERN_ENTRIES) intern.set(key, created);
    return created;
  }

  has(method: string): boolean {
    return this.values.includes(method);
  }

  get isToken(): boolean {
    return this.has("token");
  }

  get isDesktop(): boolean {
    return this.has("desktop");
  }

  get isSetup(): boolean {
    return this.has("setup");
  }

  get isRemote(): boolean {
    return this.has("remote");
  }

  /** True when at least one non-token (interactive/human) authentication method is present. */
  get isHuman(): boolean {
    return this.values.length > 0 && !this.has("token");
  }

  static readonly PASSWORD: Amr;
  static readonly TOKEN: Amr;
  static readonly DESKTOP: Amr;
  static readonly REMOTE: Amr;
  static readonly HUMAN: Amr;
}

Object.defineProperties(Amr, {
  PASSWORD: { value: Amr.of("password"), enumerable: true },
  TOKEN: { value: Amr.of("token"), enumerable: true },
  DESKTOP: { value: Amr.of("desktop"), enumerable: true },
  REMOTE: { value: Amr.of("remote"), enumerable: true },
  HUMAN: { value: Amr.of("human"), enumerable: true },
});
Object.freeze(Amr.prototype);
Object.freeze(Amr);
