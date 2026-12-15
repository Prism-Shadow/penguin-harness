/** Physical filesystem roots for a Scope (used by ScopeProvider and lifecycle cleanup). */
export interface ScopeLayout {
  dir: string;
  runDir?: string;
}
