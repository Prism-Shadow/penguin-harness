/**
 * The Scope model (PRFC-0029, "Identity grammar and resolution"): at minimum a `serverId` —
 * the owning server, written in its 9-character Base58 form — plus zero or more container
 * dimensions, each a `(kind, id)` pair whose kind a domain plugin registers (`project`,
 * `org`, …), never a closed enum. The minimum scope, `{ serverId }` alone, is the server root:
 * an L1 headless deployment addresses everything through it.
 *
 * The canonical string form is `@<serverId9>` followed by `/<kind>/<id>` per container —
 * `@1A4pnjsR1/project/penguin` — which is the same chain the canonical API routes spell
 * (PRFC-0030): the scope's segment of a route is exactly this text. Ids keep to characters a
 * URL path segment survives untouched; kinds keep to the lowercase word-with-hyphens shape
 * the instance ids use. A scope descends through at most one container per kind — two
 * `project` entries in one scope would resolve inconsistently, so a scope like that is
 * malformed, not a deeper address.
 */
import { encodeServerId, isValidServerIdText, tryDecodeServerId } from "./server-id.js";
import { ScopeParseError } from "./errors.js";

/** One container dimension: who registers the kind resolves and authorizes it. */
export interface ScopeContainer {
  kind: string;
  id: string;
}

/** A scope: the owning server plus the containers the address descends through. */
export interface Scope {
  /** The owning server's id, in its canonical 9-character Base58 form. */
  serverId: string;
  /**
   * The containers, outermost first — `[]` for the bare server root. Always present, never
   * sparse, and at most one container per kind: two containers of one kind in a single scope
   * would resolve inconsistently, so that shape is malformed rather than a deeper address.
   */
  containers: ScopeContainer[];
}

/** The shape a dimension kind takes (the same one instance kinds take). */
export const SCOPE_KIND_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*$/;
/** The shape a container id takes inside a canonical scope text. */
export const SCOPE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]*$/;

/** Whether `container` is a well-formed container (kind and id shapes). */
export function isValidScopeContainer(container: unknown): container is ScopeContainer {
  if (typeof container !== "object" || container === null) return false;
  const { kind, id } = container as Record<string, unknown>;
  return (
    typeof kind === "string" &&
    SCOPE_KIND_PATTERN.test(kind) &&
    typeof id === "string" &&
    SCOPE_ID_PATTERN.test(id)
  );
}

/**
 * Whether `scope` is structurally a well-formed Scope: a decodable serverId, a present and
 * dense `containers` array (an omitted or sparse array is malformed, not an empty one), at
 * most one container per kind, and every container well-formed.
 */
export function isValidScope(scope: unknown): scope is Scope {
  if (typeof scope !== "object" || scope === null) return false;
  const { serverId, containers } = scope as Record<string, unknown>;
  if (typeof serverId !== "string" || !isValidServerIdText(serverId)) return false;
  if (!Array.isArray(containers)) return false;
  const list = containers as unknown[];
  for (let i = 0; i < list.length; i++) {
    if (!(i in list)) return false; // a sparse array is a broken scope, not a small one
    const container = list[i];
    if (!isValidScopeContainer(container)) return false;
    for (let j = 0; j < i; j++) {
      const prior = list[j];
      if (isValidScopeContainer(prior) && prior.kind === container.kind) {
        return false; // one dimension may appear once in a scope
      }
    }
  }
  return true;
}

/**
 * Builds a Scope, normalizing `serverId` to its canonical encoded text: a 9-character Base58
 * string passes through, a number or bigint (or their decimal text) is encoded. Throws on a
 * serverId this package cannot encode, or a container that is not well-formed.
 */
export function scopeOf(
  serverId: string | number | bigint,
  containers: readonly ScopeContainer[] = [],
): Scope {
  let text: string;
  if (typeof serverId === "string") {
    if (isValidServerIdText(serverId)) {
      text = serverId;
    } else {
      const decoded = tryDecodeServerId(serverId);
      if (decoded === null) {
        throw new ScopeParseError(`'${serverId}' is not a serverId this package can encode`);
      }
      text = encodeServerId(decoded);
    }
  } else {
    text = encodeServerId(serverId);
  }
  const list = [...containers];
  const seenKinds = new Set<string>();
  for (const container of list) {
    if (!isValidScopeContainer(container)) {
      throw new ScopeParseError(
        `a scope container needs a lowercase kind and a URL-safe id, got ${JSON.stringify(container)}`,
      );
    }
    if (seenKinds.has(container.kind)) {
      throw new ScopeParseError(
        `a scope cannot carry duplicate container kind '${container.kind}'`,
      );
    }
    seenKinds.add(container.kind);
  }
  return { serverId: text, containers: list };
}

/**
 * The scope's canonical text: `@<serverId9>` followed by `/<kind>/<id>` per container. Throws
 * on a scope that is not well-formed — a canonical form for a malformed scope would be a lie.
 */
export function formatScope(scope: Scope): string {
  if (!isValidScope(scope)) {
    throw new ScopeParseError(`not a well-formed scope: ${JSON.stringify(scope)}`);
  }
  const containers = scope.containers.map((container) => `/${container.kind}/${container.id}`);
  return `@${scope.serverId}${containers.join("")}`;
}

/** The scope's canonical string — the key caches and stores key a scope by. Same text as {@link formatScope}. */
export function scopeKey(scope: Scope): string {
  return formatScope(scope);
}

/** Parses a canonical scope text. Throws {@link ScopeParseError} on any other shape. */
export function parseScope(text: string): Scope {
  if (typeof text !== "string" || !text.startsWith("@")) {
    throw new ScopeParseError(`a scope starts with '@', got ${JSON.stringify(text)}`);
  }
  const segments = text.slice(1).split("/");
  const serverId = segments[0]!;
  if (!isValidServerIdText(serverId)) {
    throw new ScopeParseError(
      `'${serverId}' is not a serverId (expected 9 Base58 characters carrying a 48-bit value)`,
    );
  }
  const rest = segments.slice(1);
  if (rest.length % 2 !== 0) {
    throw new ScopeParseError(
      `a scope's containers are /<kind>/<id> pairs, but '${text}' has ${rest.length} segments after the serverId`,
    );
  }
  const containers: ScopeContainer[] = [];
  const seenKinds = new Set<string>();
  for (let i = 0; i < rest.length; i += 2) {
    const kind = rest[i]!;
    const id = rest[i + 1]!;
    const container = { kind, id };
    if (!isValidScopeContainer(container)) {
      throw new ScopeParseError(`'/${kind}/${id}' is not a /<kind>/<id> pair`);
    }
    if (seenKinds.has(kind)) {
      throw new ScopeParseError(
        `a scope cannot carry duplicate container kind '${kind}' in '${text}'`,
      );
    }
    seenKinds.add(kind);
    containers.push(container);
  }
  return { serverId, containers };
}

/** The non-throwing {@link parseScope}: null for any other text. */
export function tryParseScope(text: string): Scope | null {
  try {
    return parseScope(text);
  } catch {
    return null;
  }
}

/** Whether two scopes address the same server through the same containers (canonical text equality). */
export function scopesEqual(a: Scope, b: Scope): boolean {
  return formatScope(a) === formatScope(b);
}
