/**
 * The Qid (PRFC-0029, "Dual identity"): the immutable handle a resource answers to — its
 * scope, its kind and its id, with the optional monotonic `vers` caches and streams key
 * versions by. Where the readable address may be renamed (an alias, a container slug), the
 * Qid survives the rename: it is what subscriptions, caches and cross-node routing compare.
 *
 * The canonical text is the scope's canonical text plus one more `/<kind>/<id>` pair — the
 * resource — with the version, when written, as a trailing `@<vers>`: the resource segment of
 * PRFC-0030's `/api/scope/<scope>/res/<res>`. Since kinds and ids keep to characters without
 * `/` or `@`, the text parses back without ambiguity.
 */
import {
  formatScope,
  parseScope,
  SCOPE_ID_PATTERN,
  SCOPE_KIND_PATTERN,
  type Scope,
} from "./scope.js";
import { ScopeParseError } from "./errors.js";

/** The qualified resource identity: where it lives, what it is, what it is called there. */
export interface Qid {
  scope: Scope;
  /** The resource's kind — a session, a ticket, a page, a file, … as the owning domain names it. */
  kind: string;
  /** The resource's id, unique within the scope and kind by the owner's guarantee. */
  id: string;
  /** The optional monotonic version caches and live streams key. */
  vers?: number;
}

/** Builds a Qid from its parts. */
export function qidOf(scope: Scope, kind: string, id: string, vers?: number): Qid {
  const qid: Qid = { scope, kind, id };
  if (vers !== undefined) qid.vers = vers;
  return qid;
}

/**
 * The Qid's canonical text: `<scope>/<kind>/<id>`, with the version appended as `@<vers>`
 * when it is set (or `options.withVers` forces the question). Throws on a Qid that is not
 * well-formed.
 */
export function formatQid(qid: Qid, options: { withVers?: boolean } = {}): string {
  if (typeof qid.kind !== "string" || !SCOPE_KIND_PATTERN.test(qid.kind)) {
    throw new ScopeParseError(`'${qid.kind}' is not a resource kind`);
  }
  if (typeof qid.id !== "string" || !SCOPE_ID_PATTERN.test(qid.id)) {
    throw new ScopeParseError(`'${qid.id}' is not a resource id`);
  }
  if (qid.vers !== undefined && (!Number.isSafeInteger(qid.vers) || qid.vers < 0)) {
    throw new ScopeParseError(`a Qid version is a non-negative integer, got ${qid.vers}`);
  }
  const base = `${formatScope(qid.scope)}/${qid.kind}/${qid.id}`;
  const withVers = options.withVers ?? qid.vers !== undefined;
  return withVers && qid.vers !== undefined ? `${base}@${qid.vers}` : base;
}

/** The Qid's canonical string — the key caches, subscriptions and stores key a resource by. Version included when set. */
export function qidKey(qid: Qid): string {
  return formatQid(qid);
}

/** Parses a canonical Qid text (a scope address plus one `/<kind>/<id>` pair, optional trailing `@<vers>`). */
export function parseQid(text: string): Qid {
  if (typeof text !== "string") {
    throw new ScopeParseError(`a Qid is text, got ${typeof text}`);
  }
  let body = text;
  let vers: number | undefined;
  const at = text.lastIndexOf("@");
  if (at > 0) {
    const digits = text.slice(at + 1);
    if (!/^\d+$/.test(digits)) {
      throw new ScopeParseError(`'@${digits}' is not a Qid version`);
    }
    vers = Number(digits);
    if (!Number.isSafeInteger(vers)) {
      throw new ScopeParseError(`a Qid version must fit a safe integer, got ${digits}`);
    }
    body = text.slice(0, at);
  }
  const segments = body.split("/");
  if (segments.length < 3 || segments.length % 2 !== 1) {
    throw new ScopeParseError(
      `a Qid is <scope>/<kind>/<id>, but '${text}' does not end in a /<kind>/<id> pair`,
    );
  }
  const scope = parseScope(segments.slice(0, segments.length - 2).join("/"));
  const kind = segments[segments.length - 2]!;
  const id = segments[segments.length - 1]!;
  if (!SCOPE_KIND_PATTERN.test(kind)) {
    throw new ScopeParseError(`'${kind}' is not a resource kind`);
  }
  if (!SCOPE_ID_PATTERN.test(id)) {
    throw new ScopeParseError(`'${id}' is not a resource id`);
  }
  return vers === undefined ? { scope, kind, id } : { scope, kind, id, vers };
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
  return (
    a.kind === b.kind &&
    a.id === b.id &&
    a.vers === b.vers &&
    formatScope(a.scope) === formatScope(b.scope)
  );
}
