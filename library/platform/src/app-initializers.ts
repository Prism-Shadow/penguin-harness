/**
 * The App's declarative startup initializer slots, modeled on Angular's `APP_INITIALIZER`
 * (`init`) and `APP_BOOTSTRAP_LISTENER` (`ready`), while teardown stays on each module's own DI
 * `ctx.effect` (Angular's `DestroyRef`) so `tree.dispose()` tears down in reverse DI creation
 * order.
 *
 * Modules and dynamic plugins contribute startup callbacks statically via kernel slots:
 * - `AppInitializersModule.init` — blocking initializers, awaited sequentially in DI topological
 *   order before any ready hook runs and before boot finishes.
 * - `AppInitializersModule.ready` — post-boot hooks, fired in DI topological order after all
 *   `init` hooks have settled; non-blocking (fire-and-forget) so slow background sweeps never
 *   stall serving requests.
 *
 * Capability isolation: `AppInitializersHostModule` wraps `AppInitializersModule` with
 * `exports: []`, so every module and plugin can contribute to `AppInitializersModule.init` /
 * `AppInitializersModule.ready` while NO module or plugin can `@Use()` `AppInitializers` or
 * trigger `run()`. Only the boot host (`hmr/platform.ts`) invokes `run()` via `tree.api` once
 * the whole tree (including dynamic plugin modules) is up.
 *
 * A failing initializer or ready hook must not block the boot: the runner catches it and logs
 * one line naming the contribution id. A domain that wants the failure on the error dashboard
 * records it itself inside its callback.
 */
import { Interface, Module, Provide } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx, Opaque, Slot } from "@prismshadow/penguin-core/kernel";

/** A startup callback contributed to `AppInitializersModule.init` or `AppInitializersModule.ready`. */
export type AppInitializerFn = () => unknown;

/**
 * Slots declared on `AppInitializersModule`:
 * - `init`: blocking initializers awaited sequentially in DI topological order.
 * - `ready`: non-blocking post-boot hooks fired in DI topological order after all `init` settle.
 */
export interface AppInitializersSlots {
  init: Slot<{}, Opaque<"AppInitializerFn", AppInitializerFn>>;
  ready: Slot<{}, Opaque<"AppInitializerFn", AppInitializerFn>>;
}

/**
 * Host-only startup runner surface. Kept inside `AppInitializersHostModule` (`exports: []`) so
 * no module or plugin can `@Use()` it; only the boot host reaches it through `tree.api`.
 */
@Interface()
export abstract class AppInitializers {
  /**
   * Run all contributed `init` hooks (awaited in DI topological order), then fire all `ready`
   * hooks (in DI topological order). Once: a second call is a no-op.
   */
  abstract run(): Promise<void>;
}

/** One collected initializer entry, named by its static contribution id. */
export interface AppInitializerEntry {
  id: string;
  run: AppInitializerFn;
}

/** Failed-initializer log prefix, so a scan can tell these from the App's own lines. */
const INITIALIZER_FAILED = "[startup] initializer";

/**
 * Builds the once-only runner over ordered `init` and `ready` entries. Catches and logs any
 * thrown error or rejection so one broken hook never blocks boot or later hooks.
 */
export function createAppInitializerRunner(
  inits: readonly AppInitializerEntry[],
  readies: readonly AppInitializerEntry[],
): AppInitializers {
  let ran = false;
  const logFailure = (id: string, err: unknown): void => {
    console.error(
      `${INITIALIZER_FAILED} '${id}' failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  };
  return {
    async run(): Promise<void> {
      if (ran) return;
      ran = true;
      for (const entry of inits) {
        await Promise.resolve()
          .then(() => entry.run())
          .catch((err: unknown) => logFailure(entry.id, err));
      }
      for (const entry of readies) {
        // Fire-and-forget: a slow or failing background sweep must not hold up the boot.
        void Promise.resolve()
          .then(() => entry.run())
          .catch((err: unknown) => logFailure(entry.id, err));
      }
    },
  };
}

@Module()
export class AppInitializersModule {
  @Provide() appInitializers!: AppInitializers;

  setup({ contributions }: ClassCtx) {
    const toEntry = (c: { id: string; code?: unknown }): AppInitializerEntry => ({
      id: c.id,
      run: c.code as AppInitializerFn,
    });
    const inits = (contributions.init ?? []).map(toEntry);
    const readies = (contributions.ready ?? []).map(toEntry);
    this.appInitializers = createAppInitializerRunner(inits, readies);
  }
}

/**
 * Encapsulates `AppInitializersModule` with `exports: []`: every module and dynamic plugin can
 * contribute to `AppInitializersModule.init` and `AppInitializersModule.ready`, while `run()` is
 * unreachable from DI (`@Use`) and reserved strictly for the boot host.
 */
@Module({
  children: [AppInitializersModule],
  exports: [],
})
export class AppInitializersHostModule {}
