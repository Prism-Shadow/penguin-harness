/**
 * The readable half of PRFC-0029's dual identity: a ResourceRef addresses a resource by the
 * path a human reads — its scope (the owning server plus the containers, slugs included) plus
 * one `<kind>/<id>` pair. It is the address URLs, CLI arguments and logs carry, and unlike the
 * Qid it answers to renames: retitling a container slug changes the ref and leaves the Qid
 * untouched. The two are companions, never substitutes — see `qid.ts` for the immutable
 * handle.
 */
import {
  formatScope,
  parseScope,
  SCOPE_ID_PATTERN,
  SCOPE_KIND_PATTERN,
  type Scope,
} from "./scope.js";
import { ScopeParseError } from "./errors.js";

/** The readable address of one resource: its scope plus the resource's kind and id. */
export interface ResourceRef {
  /** The scope the resource lives under — its canonical form leads the ref's text. */
  scope: Scope;
  /** The resource's kind — a session, a ticket, a page, a file, … as the owning domain names it. */
  kind: string;
  /** The resource's readable id, unique within the scope and kind by the owner's guarantee. */
  id: string;
}

/** Builds a ResourceRef from its parts. */
export function resourceRefOf(scope: Scope, kind: string, id: string): ResourceRef {
  return { scope, kind, id };
}

/**
 * The ResourceRef's canonical text: the scope's canonical text plus one `/<kind>/<id>` pair —
 * `@<serverId9>/project/penguin/agent/coder`, the resource segment of PRFC-0030's
 * `/api/scope/<scope>/res/<res>`. Throws on a ref that is not well-formed.
 */
export function formatResourceRef(ref: ResourceRef): string {
  if (typeof ref.kind !== "string" || !SCOPE_KIND_PATTERN.test(ref.kind)) {
    throw new ScopeParseError(`'${ref.kind}' is not a resource kind`);
  }
  if (typeof ref.id !== "string" || !SCOPE_ID_PATTERN.test(ref.id)) {
    throw new ScopeParseError(`'${ref.id}' is not a resource id`);
  }
  return `${formatScope(ref.scope)}/${ref.kind}/${ref.id}`;
}

/** The ResourceRef's canonical string — the key readable addresses key a resource by. Same text as {@link formatResourceRef}. */
export function resourceRefKey(ref: ResourceRef): string {
  return formatResourceRef(ref);
}

/**
 * Parses a canonical ResourceRef text (a scope address plus one `/<kind>/<id>` pair). Throws
 * {@link ScopeParseError} on any other shape.
 */
export function parseResourceRef(text: string): ResourceRef {
  if (typeof text !== "string") {
    throw new ScopeParseError(`a resource ref is text, got ${typeof text}`);
  }
  const segments = text.split("/");
  if (segments.length < 3) {
    throw new ScopeParseError(
      `a resource ref is <scope>/<kind>/<id>, but '${text}' does not end in a /<kind>/<id> pair`,
    );
  }
  const kind = segments[segments.length - 2]!;
  const id = segments[segments.length - 1]!;
  if (!SCOPE_KIND_PATTERN.test(kind)) {
    throw new ScopeParseError(`'${kind}' is not a resource kind`);
  }
  if (!SCOPE_ID_PATTERN.test(id)) {
    throw new ScopeParseError(`'${id}' is not a resource id`);
  }
  const scope = parseScope(segments.slice(0, segments.length - 2).join("/"));
  return { scope, kind, id };
}

/** The non-throwing {@link parseResourceRef}: null for any other text. */
export function tryParseResourceRef(text: string): ResourceRef | null {
  try {
    return parseResourceRef(text);
  } catch {
    return null;
  }
}

/** Whether two refs name the same resource by the same readable path (canonical text equality). */
export function resourceRefsEqual(a: ResourceRef, b: ResourceRef): boolean {
  return formatResourceRef(a) === formatResourceRef(b);
}
