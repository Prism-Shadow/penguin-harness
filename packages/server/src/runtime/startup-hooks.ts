/**
 * The App's startup hook slot: the ordered lifecycle the old `Startup` component hard-wired,
 * opened up so every domain contributes its own first pass and its own stop.
 *
 * A hook is a named pair of callbacks — `start`, run as the App comes up, and `stop`, run
 * when it goes down. A domain registers its hooks from its own module setup, through the
 * `StartupHooks` capability this file provides; the platform's `Startup` step — the LAST node
 * the boot creates, after the plugin modules appended under the root (see platform.ts) —
 * calls `run()` once everything is created, and its own dispose, which the kernel drains
 * FIRST on the way down, stops the hooks before any consumer is torn down. `Startup`
 * therefore requires only this capability and has no direct `@Use()` dependency on any
 * business domain.
 *
 * Ordering: every hook carries a priority (lower runs first; ties keep registration order)
 * and an optional `blocking` flag — the boot waits for a blocking hook's start to settle
 * before the next one runs, while the rest are fire-and-forget exactly like the calls they
 * replaced. Stop hooks always run in the reverse of the start order, once — and only for
 * hooks the run actually reached: a boot that failed before a hook's first pass never
 * started it, and a stop that raced a still-running run closes what has started only. The
 * slot runs the stops from the `Startup` step's dispose, which is synchronous, so a stop
 * that returns a promise has it drained in the background.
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
  /** Whether the run has reached this hook: its start fired, or it had none — the only hooks a stop stops. */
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
  /** Run every stop hook in reverse start order, once. */
  abstract stop(): void;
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

  setup() {
    this.startupHooks = this;
    // The hooks are stopped by the platform's `Startup` step (platform.ts), whose dispose
    // the kernel drains before any consumer's — an effect on this provider would run last,
    // created as it is before every domain that registers on the slot.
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
      hook.started = true;
      if (hook.start === undefined) continue;
      // Fire-and-forget like the calls this slot replaced: a slow or broken pass must not
      // hold up the boot. Only a blocking hook is waited for.
      const settle = Promise.resolve()
        .then(hook.start)
        .catch((err: unknown) => this.logFailure(hook.name, err));
      if (hook.blocking) {
        await settle;
        // The wait is where a concurrent stop lands: past it, the run stops dispatching.
        if (this.stopped) return;
      }
    }
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    const order = this.order();
    for (let i = order.length - 1; i >= 0; i--) {
      const hook = order[i]!;
      // Only what started stops: a hook the run never reached has nothing to close — a
      // boot that failed before its first pass never started one.
      if (!hook.started || hook.stop === undefined) continue;
      try {
        const result = hook.stop();
        // A stop that returned a promise is drained in the background: the kernel's dispose
        // is synchronous, and a slow stop must not hold up shutting the process down.
        if (result instanceof Promise) {
          result.catch((err: unknown) => this.logFailure(hook.name, err));
        }
      } catch (err) {
        this.logFailure(hook.name, err);
      }
    }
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
    if (opts !== undefined) hook.blocking = opts.blocking === true;
  }

  private logFailure(name: string, err: unknown): void {
    console.error(
      `${HOOK_FAILED} '${name}' failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
