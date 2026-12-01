/**
 * The Qid (PRFC-0029, "Dual identity"): the immutable handle a resource answers to — the
 * tuple `(serverId, scopeUid, kind, resourceUid)`, with the optional monotonic `vers` caches
 * and streams key versions by. Where the readable address may be renamed (an alias, a
 * container slug) or a resource recreated under the same name, the Qid survives both: it is
 * what subscriptions, caches and cross-node routing compare. The readable path counterpart is
 * the ResourceRef (`resource-ref.ts`); `qidFromRef` bridges the two.
 *
 * The canonical text is the tuple spelled out — `qid:<serverId9>/<scopeUid>/<kind>/<resourceUid>`,
 * with the version, when written, as a trailing `@<vers>` — so Qid text is always
 * distinguishable from a ResourceRef's path text at a glance. Since the uid fields keep to
 * characters without `/` or `@`, the text parses back without ambiguity.
 */
import { SCOPE_ID_PATTERN, SCOPE_KIND_PATTERN } from "./scope.js";
import { isValidServerIdText } from "./server-id.js";
import { ScopeParseError } from "./errors.js";
import type { ResourceRef } from "./resource-ref.js";

/** The qualified resource identity: who owns it, what it is, and what its owner minted for it. */
export interface Qid {
  /** The owning server's id, in its canonical 9-character Base58 form. */
  readonly serverId: string;
  /** The owner-minted uid of the scope the resource lives under — immutable where the scope's slugs are not. */
  readonly scopeUid: string;
  /** The resource's kind — a session, a ticket, a page, a file, … as the owning domain names it. */
  readonly kind: string;
  /** The owner-minted uid of the resource itself, unique within the scope and kind by the owner's guarantee. */
  readonly resourceUid: string;
  /** The optional monotonic version caches and live streams key. */
  readonly vers?: number;
}

/** Builds a Qid from its parts. */
export function qidOf(
  serverId: string,
  scopeUid: string,
  kind: string,
  resourceUid: string,
  vers?: number,
): Qid {
  return Object.freeze(
    vers === undefined
      ? { serverId, scopeUid, kind, resourceUid }
      : { serverId, scopeUid, kind, resourceUid, vers },
  );
}

/**
 * Bridges the two identities: takes a resource's readable address plus the owner-minted uids
 * and answers the immutable handle. The `serverId` comes from the ref's scope.
 */
export function qidFromRef(
  ref: ResourceRef,
  identity: { scopeUid: string; resourceUid: string; vers?: number },
): Qid {
  return qidOf(
    ref.scope.serverId,
    identity.scopeUid,
    ref.kind,
    identity.resourceUid,
    identity.vers,
  );
}

function assertValidQid(qid: Qid): void {
  if (typeof qid.serverId !== "string" || !isValidServerIdText(qid.serverId)) {
    throw new ScopeParseError(
      `'${qid.serverId}' is not a serverId (expected 9 Base58 characters carrying a 48-bit value)`,
    );
  }
  if (typeof qid.scopeUid !== "string" || !SCOPE_ID_PATTERN.test(qid.scopeUid)) {
    throw new ScopeParseError(`'${qid.scopeUid}' is not a scope uid`);
  }
  if (typeof qid.kind !== "string" || !SCOPE_KIND_PATTERN.test(qid.kind)) {
    throw new ScopeParseError(`'${qid.kind}' is not a resource kind`);
  }
  if (typeof qid.resourceUid !== "string" || !SCOPE_ID_PATTERN.test(qid.resourceUid)) {
    throw new ScopeParseError(`'${qid.resourceUid}' is not a resource uid`);
  }
  if (qid.vers !== undefined && (!Number.isSafeInteger(qid.vers) || qid.vers < 0)) {
    throw new ScopeParseError(`a Qid version is a non-negative integer, got ${qid.vers}`);
  }
}

/**
 * The Qid's canonical text: `qid:<serverId9>/<scopeUid>/<kind>/<resourceUid>`, with the
 * version appended as `@<vers>` when it is set (or `options.withVers` forces the question).
 * Throws on a Qid that is not well-formed.
 */
export function formatQid(qid: Qid, options: { withVers?: boolean } = {}): string {
  assertValidQid(qid);
  const base = `qid:${qid.serverId}/${qid.scopeUid}/${qid.kind}/${qid.resourceUid}`;
  const withVers = options.withVers ?? qid.vers !== undefined;
  return withVers && qid.vers !== undefined ? `${base}@${qid.vers}` : base;
}

/** The Qid's canonical string — the key caches, subscriptions and stores key a resource by. Version included when set. */
export function qidKey(qid: Qid): string {
  return formatQid(qid);
}

/**
 * Parses a canonical Qid text (`qid:` followed by the serverId, scope uid, kind and resource
 * uid, optional trailing `@<vers>`). Throws {@link ScopeParseError} on any other shape.
 */
export function parseQid(text: string): Qid {
  if (typeof text !== "string" || !text.startsWith("qid:")) {
    throw new ScopeParseError(`a Qid starts with 'qid:', got ${JSON.stringify(text)}`);
  }
  const body = text.slice("qid:".length);
  let rest = body;
  let vers: number | undefined;
  const at = body.lastIndexOf("@");
  if (at >= 0) {
    const digits = body.slice(at + 1);
    if (!/^\d+$/.test(digits)) {
      throw new ScopeParseError(`'@${digits}' is not a Qid version`);
    }
    vers = Number(digits);
    if (!Number.isSafeInteger(vers)) {
      throw new ScopeParseError(`a Qid version must fit a safe integer, got ${digits}`);
    }
    rest = body.slice(0, at);
  }
  const segments = rest.split("/");
  if (segments.length !== 4) {
    throw new ScopeParseError(
      `a Qid is qid:<serverId>/<scopeUid>/<kind>/<resourceUid>, but '${text}' has ${segments.length} segments`,
    );
  }
  const [serverId, scopeUid, kind, resourceUid] = segments;
  const qid: Qid = {
    serverId: serverId!,
    scopeUid: scopeUid!,
    kind: kind!,
    resourceUid: resourceUid!,
  };
  assertValidQid(qid);
  return Object.freeze(vers === undefined ? qid : { ...qid, vers });
}

/** The non-throwing {@link parseQid}: null for any other text. */
export function tryParseQid(text: string): Qid | null {
  try {
    return parseQid(text);
  } catch {
    return null;
  }
}

/** Whether two Qids name the same resource at the same version. */
export function qidsEqual(a: Qid, b: Qid): boolean {
  assertValidQid(a);
  assertValidQid(b);
  return (
    a.serverId === b.serverId &&
    a.scopeUid === b.scopeUid &&
    a.kind === b.kind &&
    a.resourceUid === b.resourceUid &&
    a.vers === b.vers
  );
}
