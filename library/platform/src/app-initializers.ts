/**
 * The App's startup initializer slot: the ordered post-assembly boot pass that every domain
 * and dynamic plugin module can contribute to without hard-wiring a central `Startup` class.
 *
 * Modeled on Angular's split between `APP_INITIALIZER` (`onInit`) and `APP_BOOTSTRAP_LISTENER`
 * (`onReady`), while teardown stays on each module's own DI `ctx.effect` (Angular's `DestroyRef`)
 * so `tree.dispose()` always tears resources down in reverse DI creation order.
 *
 * Because the kernel instantiates modules in DI topological order (dependencies before
 * dependents), registration order already carries the DI dependency order. The boot calls
 * `run()` explicitly once the whole tree is up — every declared module and every dynamic plugin
 * module mounted (hmr/platform.ts).
 *
 * Ordering:
 * - `onInit(name, fn)` — blocking initializers, awaited sequentially in DI registration order
 *   before any ready hook runs and before boot finishes.
 * - `onReady(name, fn)` — post-boot hooks, fired in DI registration order after all `onInit`
 *   hooks have settled; non-blocking (fire-and-forget) so slow background sweeps never stall
 *   serving requests.
 *
 * A failing initializer or ready hook must not block the boot: the slot catches it and logs one
 * line naming the entry. A domain that wants the failure on the error dashboard records it
 * itself inside its callback.
 */
import { Interface, Module, Provide } from "@prismshadow/penguin-core/kernel";

/** One registered startup entry: a name, callback, and whether boot waits for it to settle. */
export interface AppInitializer {
  name: string;
  run: () => unknown;
  blocking: boolean;
}

/** The App's startup initializers, as every domain and plugin module reads them. */
@Interface()
export abstract class AppInitializers {
  /** Register a blocking initializer awaited in DI registration order before boot completes. */
  abstract onInit(name: string, init: () => unknown): void;
  /** Register a non-blocking post-boot hook fired in DI registration order after all `onInit` settle. */
  abstract onReady(name: string, ready: () => unknown): void;
  /**
   * Run all `onInit` hooks (awaited in DI registration order), then fire all `onReady` hooks
   * (in DI registration order). Once: a second call is a no-op.
   */
  abstract run(): Promise<void>;
}

/** Failed-initializer log prefix, so a scan can tell these from the App's own lines. */
const INITIALIZER_FAILED = "[startup] initializer";

@Module()
export class AppInitializersProvider implements AppInitializers {
  @Provide() appInitializers!: AppInitializers;
  /** Every registered initializer, in DI creation/registration order. */
  private readonly entries: AppInitializer[] = [];
  private ran = false;

  setup() {
    this.appInitializers = this;
  }

  onInit(name: string, init: () => unknown): void {
    this.register(name, init, true);
  }

  onReady(name: string, ready: () => unknown): void {
    this.register(name, ready, false);
  }

  async run(): Promise<void> {
    if (this.ran) return;
    this.ran = true;
    const inits = this.entries.filter((entry) => entry.blocking);
    const readies = this.entries.filter((entry) => !entry.blocking);
    for (const entry of inits) {
      await Promise.resolve()
        .then(() => entry.run())
        .catch((err: unknown) => this.logFailure(entry.name, err));
    }
    for (const entry of readies) {
      // Fire-and-forget: a slow or failing background sweep must not hold up the boot.
      void Promise.resolve()
        .then(() => entry.run())
        .catch((err: unknown) => this.logFailure(entry.name, err));
    }
  }

  private register(name: string, run: () => unknown, blocking: boolean): void {
    const existing = this.entries.find((entry) => entry.name === name);
    if (existing !== undefined) {
      existing.run = run;
      existing.blocking = blocking;
      return;
    }
    this.entries.push({ name, run, blocking });
  }

  private logFailure(name: string, err: unknown): void {
    console.error(
      `${INITIALIZER_FAILED} '${name}' failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
