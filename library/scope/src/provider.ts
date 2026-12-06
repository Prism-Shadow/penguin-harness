/** One scope dimension's upward registration into ScopeModule.providers. */
import type { ScopeLayout } from "./layout.js";
import type { ScopeContainer } from "./scope.js";

export interface ScopeProvider {
  readonly kind: string;
  resolveLayout?(container: ScopeContainer): Promise<ScopeLayout | null> | ScopeLayout | null;
}
