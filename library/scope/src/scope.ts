/** Absolute logical virtual filesystem address under a server root (`[]` is the root). */
export interface Scope {
  serverId: string;
  path: readonly string[];
}
