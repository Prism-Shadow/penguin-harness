/**
 * The App's startup hook slot: the ordered lifecycle the old `Startup` component hard-wired,
 * opened up so every domain contributes its own first pass and its own stop.
 *
 * A hook is a named pair of callbacks — `start`, run as the App comes up, and `stop`, run
 * when it goes down. A domain registers its hooks from its own module setup, through the
 * `StartupHooks` capability this file provides; nothing in the tree runs them on its own.
 * The boot calls `run()` explicitly once the whole tree is up — every declared module and
 * every dynamic plugin module mounted (hmr/platform.ts) — and the stops are awaited by the
 * two places that take an App down: the process-exit shutdown, before the session manager's
 * graceful drain, and the App's own disposal, before the tree tears down (their completion
 * is what `drained` reports to the kernel, so a successor never boots over stops still
 * running). No node's position in the tree is load-bearing for either.
 *
 * Ordering: every hook carries a priority (lower runs first; ties keep registration order)
 * and an optional `blocking` flag — the boot waits for a blocking hook's start to settle
 * before the next one runs, while the rest are fire-and-forget exactly like the calls they
 * replaced. Stop hooks run in the reverse of the start order, once — and only for hooks the
 * run actually reached: a boot that failed before a hook's first pass never started it, and
 * a stop that raced a still-running run closes what has started only. `stop()` is
 * idempotent: a second call — a shutdown that already stopped the hooks, then the disposal
 * — is handed back the same promise.
 *
 * A start failure must not block the boot: the slot catches it and logs one line naming the
 * hook. A domain that wants the failure on the error dashboard records it itself, inside
 * its own callback, the way the migrated hooks do.
 */
import { Interface, Module, Provide } from "@prismshadow/penguin-core/kernel";

/** How a hook is placed in the run order and whether the boot waits for it. */
export interface StartupHookOptions {
  /** Lower runs first; hooks of equal priority keep registration order. */
  priority?: number;
  /** The boot waits for this hook's start to settle before running the next one. */
  blocking?: boolean;
}

/** One registered hook: a name, what runs at start and at stop, and its placement. */
export interface StartupHook {
  name: string;
  start?: () => unknown;
  stop?: () => unknown;
  priority: number;
  blocking: boolean;
  /** Whether the run reached this hook: its start fired, or it had none — the only hooks a stop stops. */
  started: boolean;
}

/** The App's startup lifecycle, as every domain reads it. */
@Interface("@prismshadow/penguin-server#StartupHooks")
export abstract class StartupHooks {
  /** Register a hook's start callback. Registers before the hooks have run. */
  abstract onStart(name: string, start: () => unknown, opts?: StartupHookOptions): void;
  /** Register a hook's stop callback, alone or beside a start registered under the same name. */
  abstract onStop(name: string, stop: () => unknown, opts?: StartupHookOptions): void;
  /**
   * Run every start hook in priority order. Blocking hooks settle before the next one runs;
   * the rest are fired and left to run. Once: a second call changes nothing.
   */
  abstract run(): Promise<void>;
  /**
   * Run every stop hook in reverse start order, once, awaiting each — a hook that closes
   * what its start opened settles before the teardown that follows the stop. Once:
   * further calls are handed back the first run's promise.
   */
  abstract stop(): Promise<void>;
}

/** Failed-hook log prefix, so a scan can tell these from the App's own lines. */
const HOOK_FAILED = "[startup] hook";

@Module()
export class StartupHooksProvider implements StartupHooks {
  @Provide() startupHooks!: StartupHooks;
  /** Every registered hook, in registration order — the tie-break of the priority sort. */
  private readonly hooks: StartupHook[] = [];
  private ran = false;
  private stopped = false;
  /** The run of the stops, from the first `stop()` call to the last callback settled. */
  private stopping: Promise<void> | null = null;

  setup() {
    this.startupHooks = this;
    // Nothing here stops the hooks on dispose: the boot's own shutdown and disposal call
    // `stop()` explicitly, before the session drain and the tree teardown (hmr/platform.ts).
  }

  onStart(name: string, start: () => unknown, opts?: StartupHookOptions): void {
    const existing = this.hooks.find((hook) => hook.name === name);
    if (existing !== undefined) {
      existing.start = start;
      this.applyOptions(existing, opts);
      return;
    }
    this.hooks.push(this.hookOf(name, { start }, opts));
  }

  onStop(name: string, stop: () => unknown, opts?: StartupHookOptions): void {
    const existing = this.hooks.find((hook) => hook.name === name);
    if (existing !== undefined) {
      existing.stop = stop;
      this.applyOptions(existing, opts);
      return;
    }
    this.hooks.push(this.hookOf(name, { stop }, opts));
  }

  async run(): Promise<void> {
    if (this.ran) return;
    this.ran = true;
    for (const hook of this.order()) {
      // A stop that raced the run closes what has started only: past this line the hook
      // never did, and its stop must not run either.
      if (this.stopped) return;
      // Fire-and-forget like the calls this slot replaced: a slow or broken pass must not
      // hold up the boot. Only a blocking hook is waited for.
      const settle = Promise.resolve()
        .then(() => {
          // The queued callback is where the hook actually starts: a stop that landed in
          // the same turn is honored here — the hook never starts, and is never marked
          // started, so the stops have nothing to close for it.
          if (this.stopped) return;
          hook.started = true;
          return hook.start?.();
        })
        .catch((err: unknown) => this.logFailure(hook.name, err));
      if (hook.blocking) {
        await settle;
        // The wait is where a concurrent stop lands: past it, the run stops dispatching.
        if (this.stopped) return;
      }
    }
  }

  async stop(): Promise<void> {
    if (this.stopped) return this.stopping ?? Promise.resolve();
    this.stopped = true;
    const order = this.order();
    const runStop = async (hook: StartupHook): Promise<void> => {
      // Only what started stops: a hook the run never reached has nothing to close — a
      // boot that failed before its first pass never started one.
      if (!hook.started || hook.stop === undefined) return;
      try {
        await hook.stop();
      } catch (err) {
        this.logFailure(hook.name, err);
      }
    };
    this.stopping = (async () => {
      for (let i = order.length - 1; i >= 0; i--) await runStop(order[i]!);
    })();
    return this.stopping;
  }

  /** The hooks in run order: by priority, ties in registration order. Computed once. */
  private order(): StartupHook[] {
    return this.hooks
      .map((hook, at) => ({ hook, at }))
      .sort((a, b) => a.hook.priority - b.hook.priority || a.at - b.at)
      .map(({ hook }) => hook);
  }

  private hookOf(
    name: string,
    callbacks: { start?: () => unknown; stop?: () => unknown },
    opts: StartupHookOptions | undefined,
  ): StartupHook {
    return {
      name,
      priority: opts?.priority ?? 1000,
      blocking: opts?.blocking === true,
      started: false,
      ...(callbacks.start !== undefined ? { start: callbacks.start } : {}),
      ...(callbacks.stop !== undefined ? { stop: callbacks.stop } : {}),
    };
  }

  private applyOptions(hook: StartupHook, opts: StartupHookOptions | undefined): void {
    if (opts?.priority !== undefined) hook.priority = opts.priority;
    if (opts?.blocking !== undefined) hook.blocking = opts.blocking;
  }

  private logFailure(name: string, err: unknown): void {
    console.error(
      `${HOOK_FAILED} '${name}' failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
