/**
 * The scope domain's own errors. They carry a stable `code` so a route layer can map
 * them onto answers without matching on messages (the vocabulary the HTTP library's
 * HttpError uses, declared here so L1a keeps no dependency on it).
 */
export class ScopeError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** A scope or scope segment is not well-formed (bad serverId text, bad kind, bad id, odd segments). */
export class ScopeParseError extends ScopeError {
  constructor(message: string) {
    super("scope_parse_invalid", message);
  }
}

/** A scope names a container dimension no registered ScopeProvider owns. */
export class UnknownScopeDimensionError extends ScopeError {
  constructor(readonly dimension: string) {
    super(
      "scope_dimension_unknown",
      `no ScopeProvider is registered for the dimension '${dimension}'`,
    );
  }
}

/** A scope's container does not resolve to a live entity. */
export class UnresolvedScopeError extends ScopeError {
  constructor(readonly container: { kind: string; id: string }) {
    super(
      "scope_unresolved",
      `the ${container.kind} '${container.id}' does not resolve in this scope`,
    );
  }
}
