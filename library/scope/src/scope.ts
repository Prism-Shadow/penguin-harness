/** Minimal L1 Scope address: owning serverId plus outermost-first container chain. */
export interface ScopeContainer {
  kind: string;
  id: string;
}

export interface Scope {
  serverId: string;
  containers: ScopeContainer[];
}

export function scopeContainerOf(scope: Scope, kind: string): ScopeContainer | undefined {
  return scope.containers.find((c) => c.kind === kind);
}
