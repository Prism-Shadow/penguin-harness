/**
 * The process-scoped auth values a platform module reads, as a narrow local port: the
 * structural twin of the runtime's `@Interface() AuthState`
 * (packages/server/src/hmr/capabilities.ts), which this package cannot import — the server
 * imports the library, never the other way around. The runtime's provider satisfies this
 * port structurally (the kernel's iface match compares member sets, not declarations), so
 * the two fields must stay member-for-member identical to the server's declaration.
 */
import type { CodemodeWorkerPool } from "@prismshadow/penguin-core/codemode";
import { Interface, type Opaque, type Resources } from "@prismshadow/penguin-core/kernel";

@Interface()
export abstract class AuthState {
  /** The first-login link this boot printed, or null before one was minted. */
  abstract firstLoginToken: string | null;
  /**
   * This boot's local API token (auth/api-token.ts), installed by the startup assembly.
   * Null in constructions that never minted one — they simply never authenticate a Bearer
   * header.
   */
  abstract apiToken: string | null;
}

@Interface()
export abstract class CodemodePool {
  abstract readonly pool: Opaque<"CodemodeWorkerPool", CodemodeWorkerPool>;
  abstract dispose(): Promise<void>;
  abstract commit(resources: Opaque<"Resources", Resources>): void;
}
